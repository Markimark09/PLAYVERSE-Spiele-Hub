/* PLAYVERSE – Block-Shooter 3D (2–6 Spieler, Ego-Perspektive, Blöckchen-Optik)
   Jeder Spieler steuert sich selbst und meldet seinen Zustand ~12x pro Sekunde (fp/<spieler>). Schüsse sind Trefferscans (Hitscan):
   der Schütze prüft Treffer gegen die (weich nachgezeichneten) Gegner und meldet sie als Ereignis (ht/<id>); der Getroffene zieht sich die Lebenspunkte
   selbst ab und meldet Abschüsse (kl/<id>). Die Karte entsteht bei allen aus demselben Zufallswert (seed). Wer zuerst 15 Abschüsse hat, gewinnt.
   Steuerung: Maus (Klick auf das Bild fängt die Maus), WASD, Leertaste springen, Klick schießen, R nachladen, 1/2/3 Waffe, Shift rennen, Z zoomen. Am Handy: Knöpfe + Wischen. */
(function(){
    const B = window.boards;
    if(!B || !window.gl3d) return;
    const $ = id => document.getElementById(id);
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const nameOf = (d, p) => (d.players && d.players[p]) || p;
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    const COLS = { p1: [0.25, 0.75, 1], p2: [1, 0.42, 0.65], p3: [0.7, 0.95, 0.4], p4: [1, 0.83, 0.42], p5: [0.78, 0.63, 1], p6: [1, 0.62, 0.3] };
    const CSS = { p1: '#66e3ff', p2: '#ff6fa5', p3: '#b8f36b', p4: '#ffd36b', p5: '#c9a0ff', p6: '#ff9f43' };

    // ======================================================  Regeln (rein, testbar)
    const H = 30, PW = 0.3, PH = 1.8, EYE = 1.6, GRAV = 24, JUMP = 8.2, SPEED = 6.2, SPRINT = 9.2, STEP = 0.55, HP = 100, KILL_LIMIT = 15, RESPAWN = 3000, INV = 2000;
    const WEAPONS = [
        { id: 'ar', name: 'Sturmgewehr', dmg: 12, head: 20, rate: 0.11, mag: 30, reload: 1.6, pellets: 1, spread: 0.01, range: 90, auto: true },
        { id: 'sg', name: 'Schrotflinte', dmg: 9, head: 14, rate: 0.9, mag: 6, reload: 2.2, pellets: 8, spread: 0.075, range: 28, auto: false },
        { id: 'sn', name: 'Scharfschütze', dmg: 70, head: 110, rate: 1.1, mag: 4, reload: 2.0, pellets: 1, spread: 0.0008, range: 220, auto: false, zoom: true }
    ];
    function rngf(seed){ let s = (seed >>> 0) || 1; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
    const bx = (x0, y0, z0, x1, y1, z1, c, t) => ({ x0, y0, z0, x1, y1, z1, c: c || 0, t: t || 'b' });
    function mapGen(seed){
        const r = rngf(seed), boxes = [];
        boxes.push(bx(-H - 2, 0, -H - 2, H + 2, 10, -H, 0, 'w'), bx(-H - 2, 0, H, H + 2, 10, H + 2, 0, 'w'), bx(-H - 2, 0, -H, -H, 10, H, 0, 'w'), bx(H, 0, -H, H + 2, 10, H, 0, 'w'));   // Außenwände
        const spawns = []; for(let k = 0; k < 8; k++){ const a = k * Math.PI / 4 + 0.2, x = Math.sin(a) * 23, z = Math.cos(a) * 23; spawns.push({ x, z, yaw: Math.atan2(-x, -z) }); }
        const free = (x0, z0, x1, z1) => !boxes.some(o => o.t !== 'w' && x0 < o.x1 + 2 && x1 > o.x0 - 2 && z0 < o.z1 + 2 && z1 > o.z0 - 2) && !spawns.some(s => s.x > x0 - 3.5 && s.x < x1 + 3.5 && s.z > z0 - 3.5 && s.z < z1 + 3.5);
        for(let tries = 0; tries < 300 && boxes.length < 34; tries++){
            const kind = r(), gx = Math.round((r() * 2 - 1) * 12) * 2, gz = Math.round((r() * 2 - 1) * 12) * 2;
            if(gx < -H + 2 || gz < -H + 2) continue;
            if(kind < 0.4){                                   // Kiste (ggf. mit zweiter Lage)
                const w = r() < 0.5 ? 2 : 4, d = r() < 0.5 ? 2 : 4; if(gx + w > H - 2 || gz + d > H - 2 || !free(gx, gz, gx + w, gz + d)) continue;
                boxes.push(bx(gx, 0, gz, gx + w, 2, gz + d, 1)); if(r() < 0.35) boxes.push(bx(gx, 2, gz, gx + 2, 4, gz + 2, 1));
            } else if(kind < 0.7){                            // Mauer
                const long = r() < 0.5 ? 8 : 10, ns = r() < 0.5; const x1 = ns ? gx + 2 : gx + long, z1 = ns ? gz + long : gz + 2; if(x1 > H - 2 || z1 > H - 2 || !free(gx, gz, x1, z1)) continue;
                boxes.push(bx(gx, 0, gz, x1, 4, z1, 2));
            } else {                                          // Plattform mit Treppe (Stufen 0,5 hoch, per Schritt begehbar)
                if(gx - 3 < -H + 2 || gx + 6 > H - 2 || gz + 6 > H - 2 || !free(gx - 4, gz, gx + 6, gz + 6)) continue;
                boxes.push(bx(gx, 0, gz, gx + 6, 2, gz + 6, 3)); for(let k = 1; k <= 3; k++) boxes.push(bx(gx - k, 0, gz + 1, gx - k + 1, 2 - 0.5 * k, gz + 5, 3, 's'));
            }
        }
        return { boxes, spawns, H, seed };
    }
    const overlaps = (x, y, z, b) => x + PW > b.x0 && x - PW < b.x1 && y + PH > b.y0 && y < b.y1 && z + PW > b.z0 && z - PW < b.z1;
    const hits = (x, y, z, map) => map.boxes.some(b => overlaps(x, y, z, b));
    function newPlayer(sp){ return { x: sp.x, y: 0, z: sp.z, vy: 0, yaw: sp.yaw, pitch: 0, hp: HP, al: 1, on: true, w: 0, ammo: WEAPONS.map(w => w.mag), cd: 0, rl: 0, inv: INV / 1000, respawnAt: 0, bob: 0 }; }
    // Bewegung mit Wandkollision, Treppenstufen, Springen und Schwerkraft. inp: {fw:-1..1, st:-1..1 (rechts +), jump, sprint}
    function movePlayer(p, inp, dt, map){
        if(!p.al) return p;
        const sy = Math.sin(p.yaw), cy = Math.cos(p.yaw), sp = (inp.sprint ? SPRINT : SPEED) * (inp.fw < 0 ? 0.75 : 1);
        let ax = (inp.fw || 0) * sy + (inp.st || 0) * -cy, az = (inp.fw || 0) * cy + (inp.st || 0) * sy; const l = Math.hypot(ax, az); if(l > 1){ ax /= l; az /= l; }
        const dx = ax * sp * dt, dz = az * sp * dt;
        for(const ax2 of ['x', 'z']){
            const nx = ax2 === 'x' ? p.x + dx : p.x, nz = ax2 === 'z' ? p.z + dz : p.z;
            if(!hits(nx, p.y, nz, map)){ p.x = nx; p.z = nz; }
            else if(p.on && !hits(nx, p.y + STEP, nz, map)){ p.x = nx; p.z = nz; p.y += STEP; }              // Stufe hochsteigen
        }
        if(inp.jump && p.on){ p.vy = JUMP; p.on = false; }
        p.vy -= GRAV * dt; let ny = p.y + p.vy * dt; p.on = false;
        if(p.vy <= 0){                                       // fallen: auf Boden oder Kistendach landen
            let top = 0; for(const b of map.boxes){ if(p.x + PW > b.x0 && p.x - PW < b.x1 && p.z + PW > b.z0 && p.z - PW < b.z1 && b.y1 <= p.y + 0.001 + STEP && b.y1 > top) top = b.y1; }
            if(ny <= top){ ny = top; p.vy = 0; p.on = true; }
        } else if(hits(p.x, ny, p.z, map)){ p.vy = 0; ny = p.y; }                                          // Kopf stößt an
        p.y = ny;
        pushOutAll(p, map);
        if(p.cd > 0) p.cd -= dt; if(p.inv > 0) p.inv -= dt;
        if(p.rl > 0){ p.rl -= dt; if(p.rl <= 0){ p.rl = 0; p.ammo[p.w] = WEAPONS[p.w].mag; } }
        return p;
    }
    function pushOutAll(p, map){                           // falls doch in einer Kiste (z. B. Gegner-Sprung, Spawn): sanft nach außen schieben
        for(let i = 0; i < 4; i++){ const b = map.boxes.find(o => overlaps(p.x, p.y, p.z, o)); if(!b) return;
            const l = p.x + PW - b.x0, r = b.x1 - (p.x - PW), t = p.z + PW - b.z0, f = b.z1 - (p.z - PW), m = Math.min(l, r, t, f);
            if(m === l) p.x = b.x0 - PW - 0.001; else if(m === r) p.x = b.x1 + PW + 0.001; else if(m === t) p.z = b.z0 - PW - 0.001; else p.z = b.z1 + PW + 0.001; }
    }
    // Strahl gegen Quader (Slab-Methode): Abstand t oder -1
    function rayBox(o, d, b){
        let t0 = 0, t1 = 1e9;
        for(const [oo, dd, lo, hi] of [[o[0], d[0], b.x0, b.x1], [o[1], d[1], b.y0, b.y1], [o[2], d[2], b.z0, b.z1]]){
            if(Math.abs(dd) < 1e-9){ if(oo < lo || oo > hi) return -1; }
            else { let a = (lo - oo) / dd, c = (hi - oo) / dd; if(a > c){ const s = a; a = c; c = s; } t0 = Math.max(t0, a); t1 = Math.min(t1, c); if(t0 > t1) return -1; }
        }
        return t0;
    }
    function rayWorld(o, d, map, max){
        let best = max; for(const b of map.boxes){ const t = rayBox(o, d, b); if(t >= 0 && t < best) best = t; }
        if(d[1] < -1e-6){ const t = -o[1] / d[1]; if(t >= 0 && t < best) best = t; }
        return best;
    }
    const bodyBox = (x, y, z) => ({ x0: x - 0.3, x1: x + 0.3, y0: y, y1: y + 1.35, z0: z - 0.3, z1: z + 0.3 });
    const headBox = (x, y, z) => ({ x0: x - 0.25, x1: x + 0.25, y0: y + 1.35, y1: y + 1.85, z0: z - 0.25, z1: z + 0.25 });
    const dirOf = (yaw, pitch) => [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
    // Ein Schuss (alle Schrotkugeln): liefert {rays:[{t, hit:{v,head}|null}], dmg:{spieler:{d,hs}}}
    function shoot(o, yaw, pitch, wi, map, targets, rnd){
        const w = WEAPONS[wi], rays = [], dmg = {};
        for(let k = 0; k < w.pellets; k++){
            const jy = (rnd() * 2 - 1) * w.spread, jp = (rnd() * 2 - 1) * w.spread, d = dirOf(yaw + jy, pitch + jp), tw = rayWorld(o, d, map, w.range);
            let best = tw, who = null, head = false;
            Object.keys(targets).forEach(p => { const t = targets[p]; if(!t.al) return; const th = rayBox(o, d, headBox(t.x, t.y, t.z)), tb = rayBox(o, d, bodyBox(t.x, t.y, t.z)); if(th >= 0 && th < best){ best = th; who = p; head = true; } if(tb >= 0 && tb < best){ best = tb; who = p; head = false; } });
            rays.push({ t: best, d, who, head });
            if(who){ const e = dmg[who] || (dmg[who] = { d: 0, hs: false }); e.d += head ? w.head : w.dmg; if(head) e.hs = true; }
        }
        return { rays, dmg };
    }
    function scoresOf(kl){ const kills = {}, deaths = {}; Object.keys(kl || {}).forEach(id => { const e = kl[id] || {}; if(e.k) kills[e.k] = (kills[e.k] || 0) + 1; if(e.v) deaths[e.v] = (deaths[e.v] || 0) + 1; }); return { kills, deaths }; }
    const pickSpawn = (map, enemies, rnd) => { let best = null, bd = -1; map.spawns.forEach(s => { const d = enemies.length ? Math.min(...enemies.map(e => Math.hypot(e.x - s.x, e.z - s.z))) : rnd() * 10; if(d > bd){ bd = d; best = s; } }); return best; };

    // ======================================================  Anzeige & Netzwerk
    const fp = { R: null, M: null, map: null, seed: null, mesh: null, me: null, vis: {}, keys: {}, last: 0, lastSend: 0, raf: 0, bound: false, locked: false, tracers: [], hitMark: 0, flash: 0, dmgFlash: 0, zoom: false, done: new Set(), lastWin: 0, over: false, warn: '', mx: 0, my: 0, fireHeld: false };
    const palette = [[0.62, 0.64, 0.7], [0.72, 0.52, 0.34], [0.55, 0.58, 0.66], [0.82, 0.62, 0.3]];
    function buildMap(R, map){
        const meshes = []; let b = gl3d.builder();
        const flush = () => { if(b.count()) meshes.push(R.mesh(b.done())); b = gl3d.builder(); };
        const hash = (x, y, z) => { let h = (x * 73856093) ^ (y * 19349663) ^ (z * 83492791); h = (h ^ (h >>> 13)) >>> 0; return (h % 1000) / 1000; };
        map.boxes.forEach(o => {
            const base = o.t === 'w' ? [0.43, 0.46, 0.56] : palette[o.c % palette.length], cs = 2;
            const nx = Math.max(1, Math.round((o.x1 - o.x0) / cs)), ny = Math.max(1, Math.round((o.y1 - o.y0) / cs)), nz = Math.max(1, Math.round((o.z1 - o.z0) / cs)), sx = (o.x1 - o.x0) / nx, sy = (o.y1 - o.y0) / ny, sz = (o.z1 - o.z0) / nz;
            for(let i = 0; i < nx; i++) for(let j = 0; j < ny; j++) for(let k = 0; k < nz; k++){
                const edge = i === 0 || j === 0 || k === 0 || i === nx - 1 || j === ny - 1 || k === nz - 1; if(!edge && o.t !== 'w') continue; if(o.t === 'w' && !(i === 0 || i === nx - 1 || k === 0 || k === nz - 1 || j === ny - 1)) continue;
                const v = 0.86 + hash(Math.round(o.x0 + i * sx), j, Math.round(o.z0 + k * sz)) * 0.22, c = [base[0] * v, base[1] * v, base[2] * v];
                gl3d.addBox(b, o.x0 + (i + 0.5) * sx, o.y0 + (j + 0.5) * sy, o.z0 + (k + 0.5) * sz, sx * 0.985, sy * 0.985, sz * 0.985, j === ny - 1 && o.t === 'b' ? [c[0] * 0.9, c[1] * 1.05, c[2] * 0.85] : c);
                if(b.count() > 60000) flush();
            }
        });
        flush();
        const g = gl3d.make, ground = g.ground(R, H * 2 + 8, 32, [0.33, 0.5, 0.36], [0.37, 0.55, 0.4]);
        const M = { world: meshes, ground, player: {}, gun: [], tracer: g.box(R, 0.04, 0.04, 1, [1, 0.95, 0.6]), flash: g.sphere(R, 0.16, 6, [1, 0.9, 0.5]) };
        Object.keys(COLS).forEach(p => {
            const c = COLS[p], d = gl3d.shade(c, 0.7);
            M.player[p] = g.compound(R, [['box', -0.14, 0.35, 0, 0.26, 0.7, 0.3, [0.2, 0.22, 0.4]], ['box', 0.14, 0.35, 0, 0.26, 0.7, 0.3, [0.2, 0.22, 0.4]], ['box', 0, 1.03, 0, 0.58, 0.7, 0.34, c], ['box', -0.4, 1.05, 0, 0.2, 0.62, 0.24, d], ['box', 0.4, 1.05, 0.1, 0.2, 0.24, 0.5, d],
                ['box', 0, 1.6, 0, 0.5, 0.5, 0.5, [0.95, 0.8, 0.65]], ['box', -0.12, 1.64, 0.26, 0.1, 0.1, 0.04, [0.1, 0.1, 0.12]], ['box', 0.12, 1.64, 0.26, 0.1, 0.1, 0.04, [0.1, 0.1, 0.12]], ['box', 0, 1.88, 0, 0.54, 0.1, 0.54, d], ['box', 0.4, 1.12, 0.5, 0.08, 0.1, 0.5, [0.15, 0.15, 0.17]]]);
        });
        M.gun = [g.compound(R, [['box', 0, 0, 0, 0.09, 0.12, 0.7, [0.18, 0.18, 0.2]], ['box', 0, -0.11, -0.12, 0.08, 0.14, 0.12, [0.3, 0.22, 0.16]]]),
            g.compound(R, [['box', 0, 0, 0, 0.12, 0.13, 0.62, [0.3, 0.2, 0.12]], ['box', 0, 0.06, 0.18, 0.08, 0.08, 0.5, [0.15, 0.15, 0.17]]]),
            g.compound(R, [['box', 0, 0, 0, 0.07, 0.1, 1.0, [0.14, 0.2, 0.14]], ['box', 0, 0.09, 0, 0.05, 0.05, 0.26, [0.1, 0.1, 0.12]]])];
        return M;
    }
    function setup(d){
        fp.seed = d.seed; fp.map = mapGen(d.seed); fp.mesh = fp.R ? buildMap(fp.R, fp.map) : null;
        const order = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'].filter(p => d.players && d.players[p]), idx = Math.max(0, order.indexOf(fp.M.player));
        fp.me = newPlayer(fp.map.spawns[idx % 8]); fp.vis = {}; fp.tracers = []; fp.done = new Set(); fp.over = false; fp.cam = null; fp.zoom = false;
    }
    function inputNow(){ const k = fp.keys; return { fw: (k.w ? 1 : 0) - (k.s ? 1 : 0), st: (k.d ? 1 : 0) - (k.a ? 1 : 0), jump: !!k.jump, sprint: !!k.sprint }; }
    function fireNow(now){
        const me = fp.me, M = fp.M, w = WEAPONS[me.w]; if(!me.al || me.cd > 0 || me.rl > 0 || fp.over) return false;
        if(me.ammo[me.w] <= 0){ startReload(); return false; }
        me.ammo[me.w]--; me.cd = w.rate; const o = [me.x, me.y + EYE, me.z], res = shoot(o, me.yaw, me.pitch, me.w, fp.map, fp.vis, Math.random);
        fp.flash = 0.07; fp.kick = 1;
        res.rays.forEach(r => fp.tracers.push({ o: [o[0] + Math.sin(me.yaw) * 0.6, o[1] - 0.15, o[2] + Math.cos(me.yaw) * 0.6], d: r.d, t: r.t, life: 0.09 }));
        const ref = M.roomRef.child('sh').push({ p: M.player, o, y: me.yaw, pi: me.pitch, w: me.w, t: +(res.rays[0].t).toFixed(1), t0: now }); const id = ref.key; if(id) setTimeout(() => { try { M.roomRef.child('sh/' + id).remove(); } catch(e) {} }, 900);
        Object.keys(res.dmg).forEach(v => { M.roomRef.child('ht').push({ s: M.player, v, d: Math.round(res.dmg[v].d), hs: res.dmg[v].hs ? 1 : 0, ts: now }); fp.hitMark = 0.25; fp.hitHead = res.dmg[v].hs; });
        if(me.ammo[me.w] <= 0) startReload();
        if(window.app && app.sfx) app.sfx(res.dmg && Object.keys(res.dmg).length ? 'ping' : 'click');
        return true;
    }
    function startReload(){ const me = fp.me; if(!me || !me.al || me.rl > 0 || me.ammo[me.w] >= WEAPONS[me.w].mag) return; me.rl = WEAPONS[me.w].reload; }
    function switchWeapon(i){ const me = fp.me; if(!me || !me.al || me.w === i) return; me.w = i; me.rl = 0; me.cd = 0.25; fp.zoom = false; }
    function processHits(d, now){
        const me = fp.me, M = fp.M, ht = d.ht || {};
        Object.keys(ht).forEach(id => {
            const e = ht[id]; if(!e || e.v !== M.player || fp.done.has(id)) return; fp.done.add(id);
            try { M.roomRef.child('ht/' + id).remove(); } catch(x) {}
            if(!me.al || me.inv > 0 || fp.over) return;
            me.hp -= Math.max(0, Math.min(150, Number(e.d) || 0)); fp.dmgFlash = 0.35; if(window.app && app.sfx) app.sfx('err');
            if(me.hp <= 0){ me.hp = 0; me.al = 0; me.respawnAt = now + RESPAWN; M.roomRef.child('kl').push({ k: e.s, v: M.player, hs: e.hs ? 1 : 0, ts: now }); }
        });
    }
    function frame(ts){
        if(!fp.raf) return; const cv = $('fpGL');
        if(!cv || !document.body.contains(cv)){ fp.raf = 0; if(document.pointerLockElement) document.exitPointerLock(); return; }
        fp.raf = requestAnimationFrame(frame);
        const d = window.td; if(!d || !fp.M || !fp.R) return;
        if(fp.R.lost){ const h = $('fpHud'), c = h.getContext('2d'); c.clearRect(0, 0, h.width, h.height); c.fillStyle = '#05060fcc'; c.fillRect(0, h.height / 2 - 30, h.width, 60); c.fillStyle = '#fff'; c.font = 'bold 18px sans-serif'; c.textAlign = 'center'; c.fillText('Grafik wird vom Gerät neu gestartet …', h.width / 2, h.height / 2 + 6); c.textAlign = 'start'; return; }
        if(fp.R.restored){ fp.R.restored = false; const nr = gl3d.create(cv); if(nr){ fp.R = nr; if(fp.map) fp.mesh = buildMap(nr, fp.map); } }
        if(!d.started && fp.map){ fp.map = null; fp.seed = null; fp.me = null; fp.over = false; fp.cam = null; }
        if(d.started && d.seed && fp.seed !== d.seed) setup(d);
        const app = window.app, now = app ? app.now() : Date.now(), dt = Math.min(0.05, ((ts || performance.now()) - (fp.last || ts || 0)) / 1000) || 0.016; fp.last = ts || performance.now();
        const over = /gewinnt/.test(d.status || '');
        if(d.started && fp.map && fp.me){
            fp.over = over; const me = fp.me;
            const live = {}; Object.keys(d.fp || {}).forEach(p => { if(p === fp.M.player) return; const s = d.fp[p]; if(!s || now - Number(s.ts) > 6000) return; live[p] = 1; const v = fp.vis[p] || (fp.vis[p] = { x: s.x, y: s.y, z: s.z, yaw: s.yaw, pitch: s.pitch }); v.tx = s.x; v.ty = s.y; v.tz = s.z; v.tyaw = s.yaw; v.tpitch = s.pitch; v.hp = s.hp; v.al = s.al; v.w = s.w; });
            Object.keys(fp.vis).forEach(p => { if(!live[p]) delete fp.vis[p]; });
            Object.keys(fp.vis).forEach(p => { const v = fp.vis[p], k = Math.min(1, dt * 14); v.x += (v.tx - v.x) * k; v.y += (v.ty - v.y) * k; v.z += (v.tz - v.z) * k; let dy = v.tyaw - v.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); v.yaw += dy * k; v.pitch += (v.tpitch - v.pitch) * k; });
            // fremde Schüsse als Leuchtspur
            const sh = d.sh || {}; Object.keys(sh).forEach(id => { const s = sh[id]; if(!s || s.p === fp.M.player || fp.done.has('s' + id)) return; fp.done.add('s' + id); if(Math.abs(now - Number(s.t0)) > 1500) return; const dd = dirOf(s.y, s.pi); fp.tracers.push({ o: [s.o[0] + Math.sin(s.y) * 0.6, s.o[1] - 0.15, s.o[2] + Math.cos(s.y) * 0.6], d: dd, t: Number(s.t) || 40, life: 0.09 }); });
            if(me.al && !over){
                movePlayer(me, inputNow(), dt, fp.map);
                if(fp.keys.fire && WEAPONS[me.w].auto) fireNow(now); else if(fp.fireClick){ fireNow(now); }
                fp.fireClick = false;
                const lk = fp.keys; if(lk.lleft) me.yaw += 2.2 * dt; if(lk.lright) me.yaw -= 2.2 * dt; if(lk.lup) me.pitch = clamp(me.pitch + 1.6 * dt, -1.45, 1.45); if(lk.ldown) me.pitch = clamp(me.pitch - 1.6 * dt, -1.45, 1.45);
            } else if(!me.al && !over && now >= me.respawnAt){ const sp = pickSpawn(fp.map, Object.keys(fp.vis).map(p => fp.vis[p]), Math.random); const keepW = me.w; Object.assign(me, newPlayer(sp)); me.w = keepW; }
            processHits(d, now);
            if(me.hp > 0 && me.al){ /* nichts */ }
            if(now - fp.lastSend > 80){ fp.lastSend = now; const r2 = n => +n.toFixed(2); fp.M.roomRef.child('fp/' + fp.M.player).set({ x: r2(me.x), y: r2(me.y), z: r2(me.z), yaw: +me.yaw.toFixed(3), pitch: +me.pitch.toFixed(3), hp: me.hp, al: me.al, w: me.w, ts: now }).catch(() => {}); }
            if(fp.M.player === 'p1' && !over && now - fp.lastWin > 400){ fp.lastWin = now; const sc = scoresOf(d.kl), w = Object.keys(sc.kills).find(p => sc.kills[p] >= KILL_LIMIT); if(w) fp.M.roomRef.update({ status: nameOf(d, w) + ' gewinnt!', winner: w }).catch(() => {}); }
            fp.tracers.forEach(t => { t.life -= dt; }); fp.tracers = fp.tracers.filter(t => t.life > 0);
            if(fp.flash > 0) fp.flash -= dt; if(fp.hitMark > 0) fp.hitMark -= dt; if(fp.dmgFlash > 0) fp.dmgFlash -= dt; if(fp.kick > 0) fp.kick = Math.max(0, fp.kick - dt * 8);
        }
        draw(d, now);
    }
    function draw(d, now){
        const R = fp.R, g = gl3d.M, hud = $('fpHud'), c = hud.getContext('2d'), W = hud.width, Hh = hud.height; c.clearRect(0, 0, W, Hh);
        if(!(d.started && fp.map && fp.me)){ R.setWorld({ fog: [0.55, 0.78, 0.96] }); R.setCamera([0, 30, 50], [0, 0, 0], 55); R.begin(); c.fillStyle = '#05060fb0'; c.fillRect(0, Hh / 2 - 28, W, 56); c.fillStyle = '#fff'; c.font = 'bold 22px sans-serif'; c.textAlign = 'center'; c.fillText('Warte auf den Start …', W / 2, Hh / 2 + 8); c.textAlign = 'start'; return; }
        const me = fp.me, M = fp.mesh, w = WEAPONS[me.w], eye = [me.x, me.y + EYE + (me.al ? 0 : -1.2), me.z], zoom = fp.zoom && w.zoom;
        const fwd = dirOf(me.yaw, me.pitch);
        R.setWorld({ fog: [0.62, 0.8, 0.96], fogNear: 60, fogFar: 150 }); R.setCamera(eye, [eye[0] + fwd[0], eye[1] + fwd[1], eye[2] + fwd[2]], zoom ? 22 : 74); R.begin();
        R.draw(M.ground, g.identity()); M.world.forEach(m => R.draw(m, g.identity()));
        Object.keys(fp.vis).forEach(p => { const v = fp.vis[p]; if(!v.al) return; R.draw(M.player[p], g.trs(v.x, v.y, v.z, v.yaw)); const q = R.project([v.x, v.y + 2.15, v.z]); if(q.ok && q.w < 70){ const wd = 40; c.fillStyle = '#000a'; c.fillRect(q.x - wd / 2, q.y - 5, wd, 5); c.fillStyle = v.hp > 50 ? '#b8f36b' : v.hp > 25 ? '#ffd36b' : '#ff5d73'; c.fillRect(q.x - wd / 2, q.y - 5, wd * clamp(v.hp / HP, 0, 1), 5); c.fillStyle = CSS[p]; c.font = 'bold 11px sans-serif'; c.textAlign = 'center'; c.fillText(nameOf(d, p), q.x, q.y - 9); c.textAlign = 'start'; } });
        fp.tracers.forEach(t => { const len = Math.max(0.5, Math.min(t.t, 80)); const m = [t.o[0] + t.d[0] * len / 2, t.o[1] + t.d[1] * len / 2, t.o[2] + t.d[2] * len / 2], yaw = Math.atan2(t.d[0], t.d[2]), pit = -Math.asin(clamp(t.d[1], -1, 1)); R.draw(M.tracer, g.trs(m[0], m[1], m[2], yaw, len, pit)); });
        if(me.al){            // Waffe in Ego-Ansicht
            R.clearDepth(); const right = [-Math.cos(me.yaw), 0, Math.sin(me.yaw)], kick = (fp.kick || 0) * 0.06, bob = Math.sin(now / 120) * 0.006 * (fp.keys.w || fp.keys.s || fp.keys.a || fp.keys.d ? 1 : 0);
            if(!zoom){ const gp = [eye[0] + fwd[0] * (0.55 - kick) + right[0] * 0.26, eye[1] + fwd[1] * (0.55 - kick) - 0.24 + bob, eye[2] + fwd[2] * (0.55 - kick) + right[2] * 0.26]; R.draw(M.gun[me.w], g.trs(gp[0], gp[1], gp[2], me.yaw, 1, -me.pitch)); if(fp.flash > 0){ const fpos = [gp[0] + fwd[0] * (me.w === 2 ? 0.6 : 0.45), gp[1] + fwd[1] * 0.45, gp[2] + fwd[2] * (me.w === 2 ? 0.6 : 0.45)]; R.draw(M.flash, g.trs(fpos[0], fpos[1], fpos[2], 0, 1.2 + Math.random() * 0.6)); } }
        }
        // --- Anzeige
        const names = {}; ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'].forEach(p => { if(d.players && d.players[p]) names[p] = d.players[p]; });
        if(fp.dmgFlash > 0){ c.fillStyle = 'rgba(255,40,60,' + (fp.dmgFlash * 1.1) + ')'; c.fillRect(0, 0, W, Hh); }
        if(zoom){ c.fillStyle = '#000'; c.beginPath(); c.rect(0, 0, W, Hh); c.moveTo(W / 2 + Hh * 0.44, Hh / 2); c.arc(W / 2, Hh / 2, Hh * 0.44, 0, Math.PI * 2, true); c.closePath(); c.fill('evenodd'); c.strokeStyle = '#000'; c.lineWidth = 2; c.beginPath(); c.moveTo(W / 2, Hh / 2 - Hh * 0.44); c.lineTo(W / 2, Hh / 2 + Hh * 0.44); c.moveTo(W / 2 - Hh * 0.44, Hh / 2); c.lineTo(W / 2 + Hh * 0.44, Hh / 2); c.stroke(); }
        else if(me.al){ c.strokeStyle = fp.hitMark > 0 ? (fp.hitHead ? '#ff5d73' : '#ffd36b') : '#ffffffdd'; c.lineWidth = 2; const gap = fp.hitMark > 0 ? 9 : 6 + (fp.kick || 0) * 4; c.beginPath(); c.moveTo(W / 2 - gap - 8, Hh / 2); c.lineTo(W / 2 - gap, Hh / 2); c.moveTo(W / 2 + gap, Hh / 2); c.lineTo(W / 2 + gap + 8, Hh / 2); c.moveTo(W / 2, Hh / 2 - gap - 8); c.lineTo(W / 2, Hh / 2 - gap); c.moveTo(W / 2, Hh / 2 + gap); c.lineTo(W / 2, Hh / 2 + gap + 8); c.stroke(); }
        const sc = scoresOf(d.kl); c.font = 'bold 13px sans-serif';
        Object.keys(names).forEach((p, i) => { c.fillStyle = '#000a'; c.fillRect(8, 8 + i * 20, 150, 18); c.fillStyle = CSS[p]; c.fillText((names[p] + '').slice(0, 12) + ': ' + (sc.kills[p] || 0) + ' ✕ / ' + (sc.deaths[p] || 0) + ' ☠', 14, 22 + i * 20); });
        c.fillStyle = '#000a'; c.fillRect(8, Hh - 62, 176, 54); c.fillStyle = me.hp > 50 ? '#b8f36b' : me.hp > 25 ? '#ffd36b' : '#ff5d73'; c.fillRect(12, Hh - 58, 168 * clamp(me.hp / HP, 0, 1), 14); c.fillStyle = '#fff'; c.font = 'bold 11px sans-serif'; c.fillText('HP ' + Math.max(0, me.hp), 16, Hh - 47);
        c.font = 'bold 15px sans-serif'; c.fillText(w.name + '  ' + (me.rl > 0 ? 'lädt nach …' : me.ammo[me.w] + ' / ' + w.mag), 14, Hh - 20); if(me.rl > 0){ c.fillStyle = '#ffffff55'; c.fillRect(12, Hh - 14, 168, 4); c.fillStyle = '#fff'; c.fillRect(12, Hh - 14, 168 * (1 - me.rl / w.reload), 4); }
        c.textAlign = 'right'; c.font = 'bold 13px sans-serif'; WEAPONS.forEach((x, i) => { c.fillStyle = i === me.w ? '#000c' : '#0006'; c.fillRect(W - 150, Hh - 82 + i * 24, 142, 21); c.fillStyle = i === me.w ? '#ffd36b' : '#aeb9e8'; c.fillText((i + 1) + '  ' + x.name, W - 14, Hh - 66 + i * 24); });
        const feed = Object.keys(d.kl || {}).map(id => d.kl[id]).filter(e => e && now - Number(e.ts) < 6000).slice(-4); feed.forEach((e, i) => { c.fillStyle = '#000a'; c.fillRect(W - 200, 8 + i * 20, 192, 18); c.fillStyle = '#fff'; c.fillText((names[e.k] || e.k) + (e.hs ? ' 🎯 ' : ' ✕ ') + (names[e.v] || e.v), W - 14, 22 + i * 20); });
        c.textAlign = 'center'; c.font = 'bold 26px sans-serif';
        if(fp.over){ c.fillStyle = '#05060fcc'; c.fillRect(0, Hh / 2 - 34, W, 68); c.fillStyle = '#ffd36b'; c.fillText(d.status || 'Spiel vorbei', W / 2, Hh / 2 + 9); }
        else if(!me.al){ c.fillStyle = '#05060f99'; c.fillRect(0, Hh / 2 - 30, W, 60); c.fillStyle = '#fff'; c.fillText('Ausgeschaltet! Rückkehr in ' + Math.max(0, Math.ceil((me.respawnAt - now) / 1000)) + ' …', W / 2, Hh / 2 + 9); }
        else if(!fp.locked && !('ontouchstart' in window) && !fp.clicked){ c.font = 'bold 15px sans-serif'; c.fillStyle = '#000a'; c.fillRect(W / 2 - 150, Hh - 52, 300, 30); c.fillStyle = '#fff'; c.fillText('Klick ins Bild = Maus steuern (Esc = lösen)', W / 2, Hh - 32); }
        c.textAlign = 'start';
    }
    function bindInput(cv){
        if(fp.bound) return; fp.bound = true;
        const map = { w: 'w', W: 'w', ArrowUp: 'w', s: 's', S: 's', ArrowDown: 's', a: 'a', A: 'a', d: 'd', D: 'd', ArrowLeft: 'lleft', ArrowRight: 'lright', ' ': 'jump', Shift: 'sprint', PageUp: 'lup', PageDown: 'ldown' };
        const alive = () => !!$('fpGL');
        const kd = e => { if(!alive()){ cleanup(); return; } if(/INPUT|TEXTAREA|SELECT/.test((e.target && e.target.tagName) || '')) return; const k = map[e.key]; if(k){ fp.keys[k] = true; e.preventDefault(); } if(e.key === 'r' || e.key === 'R') startReload(); if(e.key === '1') switchWeapon(0); if(e.key === '2') switchWeapon(1); if(e.key === '3') switchWeapon(2); if(e.key === 'z' || e.key === 'Z') fp.zoom = !fp.zoom; };
        const ku = e => { const k = map[e.key]; if(k) fp.keys[k] = false; };
        const mm = e => { if(!alive()) return; if(fp.locked && fp.me && fp.me.al){ fp.me.yaw -= e.movementX * 0.0024; fp.me.pitch = clamp(fp.me.pitch - e.movementY * 0.0024, -1.45, 1.45); } };
        const md = e => { if(e.target !== cv && e.target !== $('fpHud')) return; if(e.button === 2){ fp.zoom = !fp.zoom; return; } if(e.pointerType === 'mouse' || !e.pointerType){ fp.clicked = true; if(!fp.locked && cv.requestPointerLock){ try { cv.requestPointerLock(); } catch(x) {} } fp.keys.fire = true; fp.fireClick = true; } };
        const mu = e => { fp.keys.fire = false; };
        const pl = () => { fp.locked = document.pointerLockElement === cv; };
        const cleanup = () => { document.removeEventListener('keydown', kd); document.removeEventListener('keyup', ku); document.removeEventListener('mousemove', mm); document.removeEventListener('mouseup', mu); document.removeEventListener('pointerlockchange', pl); fp.bound = false; };
        document.addEventListener('keydown', kd); document.addEventListener('keyup', ku); document.addEventListener('mousemove', mm); document.addEventListener('mouseup', mu); document.addEventListener('pointerlockchange', pl);
        cv.addEventListener('mousedown', md); cv.addEventListener('contextmenu', e => e.preventDefault());
        // Wischen zum Umschauen (Touch)
        let last = null; cv.addEventListener('touchstart', e => { const t = e.touches[0]; last = { x: t.clientX, y: t.clientY }; }, { passive: true });
        cv.addEventListener('touchmove', e => { if(!last || !fp.me) return; const t = e.touches[0]; fp.me.yaw -= (t.clientX - last.x) * 0.006; fp.me.pitch = clamp(fp.me.pitch - (t.clientY - last.y) * 0.006, -1.45, 1.45); last = { x: t.clientX, y: t.clientY }; e.preventDefault(); }, { passive: false });
    }
    B.fpKey = (k, v) => { fp.keys[k] = !!v; if(k === 'fire' && v) fp.fireClick = true; };
    B.fpAct = a => { if(a === 'reload') startReload(); else if(a === 'weapon' && fp.me) switchWeapon((fp.me.w + 1) % WEAPONS.length); else if(a === 'zoom') fp.zoom = !fp.zoom; };

    B.fpshooter = {
        resetStatus: 'Warte auf Mitspieler (2–6) – der Host startet das Gefecht',
        maxP: 6,
        init(){ return { started: false, turn: 'p1', seed: 0, fp: null, sh: null, ht: null, kl: null, winner: '' }; },
        canJoin(d){ return d.started && !/gewinnt/.test(d.status || '') ? 'Das Gefecht läuft bereits.' : null; },
        render(d, M, og){
            let cv = $('fpGL');
            if(!cv){
                og.innerHTML = `<div style="text-align:center"><div id="fpInfo" style="margin-bottom:8px"></div>
          <div class="wrap3d" style="position:relative;display:inline-block;max-width:100%;line-height:0"><canvas id="fpGL" width="720" height="450" style="display:block;margin:0;max-width:100%;border-radius:12px;border:1px solid #2a3560;touch-action:none;cursor:crosshair"></canvas><canvas id="fpHud" width="720" height="450" style="position:absolute;left:0;top:0;width:100%;height:100%;margin:0;border:0;border-radius:12px;background:transparent;pointer-events:none"></canvas></div>
          <div class="row" style="justify-content:center;gap:6px;margin-top:8px;flex-wrap:wrap">
            ${[['a', '⬅️'], ['w', '⬆️'], ['s', '⬇️'], ['d', '➡️'], ['lleft', '↶'], ['lright', '↷'], ['lup', '🔼'], ['ldown', '🔽'], ['jump', '⤴ Sprung']].map(([k, l]) => `<button type="button" class="btn" onpointerdown="boards.fpKey('${k}',true)" onpointerup="boards.fpKey('${k}',false)" onpointerleave="boards.fpKey('${k}',false)">${l}</button>`).join('')}
            <button type="button" class="btn primary" onpointerdown="boards.fpKey('fire',true)" onpointerup="boards.fpKey('fire',false)" onpointerleave="boards.fpKey('fire',false)">🔫 Feuer</button>
            <button type="button" class="btn" onclick="boards.fpAct('reload')">🔄 Nachladen</button><button type="button" class="btn" onclick="boards.fpAct('weapon')">🔁 Waffe</button><button type="button" class="btn" onclick="boards.fpAct('zoom')">🔍 Zoom</button></div>
          <div id="fpCtl" style="margin-top:10px;min-height:40px"></div>
          <div class="muted" style="font-size:12px;margin-top:6px">Klick ins Bild = Maus steuert (Esc löst). WASD laufen, Leertaste springen, Shift rennen, Klick schießen, R nachladen, 1/2/3 Waffe, Rechtsklick/Z zoomen. Kopftreffer machen mehr Schaden. Wer zuerst ${KILL_LIMIT} Abschüsse hat, gewinnt!</div></div>`;
                cv = $('fpGL');
                try { fp.R = gl3d.create(cv); } catch(e) { fp.R = null; }
                fp.warn = fp.R ? '' : '<div style="color:#ffb347;font-size:13px;margin-bottom:6px">⚠️ Dieses Spiel braucht 3D-Grafik (WebGL), die auf diesem Gerät nicht verfügbar ist.<details style="font-size:11px;color:#aeb9e8"><summary>Diagnose anzeigen</summary><pre style="white-space:pre-wrap;text-align:left">' + esc(gl3d.diagnose()) + '</pre></details></div>';
                fp.seed = null; fp.map = null; fp.me = null; fp.cam = null; fp.locked = false; fp.clicked = false; bindInput(cv);
            }
            fp.M = M;
            if(fp.R && !fp.raf) fp.raf = requestAnimationFrame(frame);
            const keys = Object.keys(d.players || {}).sort(), over = /gewinnt/.test(d.status || '');
            $('fpInfo').innerHTML = (fp.warn || '') + keys.map(p => `<span style="color:${CSS[p]};margin:0 6px">● ${esc(nameOf(d, p))}${p === M.player ? ' (du)' : ''}</span>`).join('');
            const running = d.started && !over;
            $('fpCtl').innerHTML = running ? '' : (M.player === 'p1'
                ? (keys.length >= 2 ? `<button class="btn primary" onclick="multi.po('b_fp_start')">▶ ${over ? 'Neues Gefecht' : 'Gefecht starten'} (${keys.length} Spieler)</button>` : `<div class="muted">Warte auf mindestens einen Mitspieler … Code: <b>${esc(M.roomCode)}</b></div>`)
                : '<div class="muted">Warte, bis der Host das Gefecht startet …</div>');
            const rs = $('rstatus'); if(rs && !over) rs.textContent = d.status || '';
        },
        act(act, val, M, d){
            if(act !== 'b_fp_start' || M.player !== 'p1') return;
            if((d.players ? Object.keys(d.players).length : 0) < 2) return;
            if(d.started && !/gewinnt/.test(d.status || '')) return;
            return M.roomRef.update({ started: true, seed: 1 + Math.floor(Math.random() * 2147483000), fp: null, sh: null, ht: null, kl: null, winner: '', status: 'Gefecht läuft' });
        }
    };
    B._test4 = Object.assign(B._test4 || {}, { fpState: () => fp, fps: { mapGen, movePlayer, newPlayer, rayBox, rayWorld, shoot, scoresOf, pickSpawn, bodyBox, headBox, dirOf, rngf, hits, WEAPONS, HP, PH, EYE, PW, H, KILL_LIMIT } });
})();