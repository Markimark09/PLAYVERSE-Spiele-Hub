/* PLAYVERSE – Parkour-Rennen 3D (2–6 Spieler, Ego-Perspektive)
   Alle laufen und springen über denselben Parcours aus schwebenden Plattformen (entsteht bei allen aus demselben Zufallswert). Wer herunterfällt, startet am letzten
   Checkpoint neu. Wer zuerst die Zielplattform erreicht, gewinnt. Jeder meldet seine Position (pk/<spieler>); der Host stellt den Sieger fest.
   Bewegung und Physik kommen aus dem Block-Shooter (fps3d.js). Steuerung: WASD, Leertaste springen, Shift rennen, Maus (Klick ins Bild), R = zurück zum Checkpoint. */
(function(){
    const B = window.boards;
    if(!B || !window.gl3d || !B.fpsCore) return;
    const F = B.fpsCore;
    const $ = id => document.getElementById(id);
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const nameOf = (d, p) => (d.players && d.players[p]) || p;
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    const COLS = F.COLS, CSS = F.CSS;

    // ======================================================  Parcours (rein, testbar)
    const N_PLAT = 28, KILL_Y = -14, COUNTDOWN = 4000;
    function courseGen(seed){
        const r = F.rngf(seed), plats = [];
        let top = 0, cx = 0, z1 = 4;
        plats.push({ x0: -4, x1: 4, z0: -4, z1: 4, y0: top - 1.2, y1: top, c: 0, kind: 'start' });
        for(let i = 1; i <= N_PLAT; i++){
            const beam = i % 7 === 0, w = beam ? 1.8 : 3.6 + r() * 3.2, d = beam ? 4 + r() * 3 : 3 + r() * 3.2, gap = 1.6 + r() * 1.9;
            const dy = clamp((r() * 2 - 1) * 1.1 - 0.15, -1.5, 0.8);           // meist etwas abwärts, höchstens 0,8 aufwärts (springbar)
            const dx = clamp((r() * 2 - 1) * 3.4, -3.4, 3.4); cx = clamp(cx + dx, -13, 13);
            const z0 = z1 + gap; z1 = z0 + d; top += dy;
            plats.push({ x0: cx - w / 2, x1: cx + w / 2, z0, z1, y0: top - 1.2, y1: top, c: 1 + (i % 4), kind: beam ? 'beam' : 'plat', idx: i });
        }
        const last = plats[plats.length - 1], lx = (last.x0 + last.x1) / 2, fin = { x0: lx - 6, x1: lx + 6, z0: last.z1 + 2.2, z1: last.z1 + 12, y0: 0, y1: 0, c: 5, kind: 'finish', idx: N_PLAT + 1 };     // Ziel mittig vor der letzten Plattform (immer erreichbar)
        fin.y1 = last.y1 - 0.2; fin.y0 = fin.y1 - 1.4; plats.push(fin);
        const cps = [6, 12, 18, 24].map(i => { const p = plats[i]; return { i, x: (p.x0 + p.x1) / 2, y: p.y1, z: (p.z0 + p.z1) / 2, yaw: 0 }; });
        return { plats, cps, start: { x: 0, y: 0, z: 0, yaw: 0 }, fin, seed, minY: Math.min(...plats.map(p => p.y0)) };
    }
    const boxesOf = course => course.plats.map(p => ({ x0: p.x0, x1: p.x1, z0: p.z0, z1: p.z1, y0: p.y0, y1: p.y1, t: 'b', c: p.c }));
    // Spieler erreicht die Zielplattform?
    const atFinish = (p, course) => { const f = course.fin; return p.x > f.x0 && p.x < f.x1 && p.z > f.z0 && p.z < f.z1 && Math.abs(p.y - f.y1) < 0.6; };
    // Fortschritt für die Rangliste: weitester Punkt entlang der Strecke (z)
    const progressOf = (z, course) => clamp((z - 0) / (course.fin.z1 - 0), 0, 1);

    // ======================================================  Anzeige & Netzwerk
    const pk = { R: null, M: null, course: null, seed: null, mesh: null, me: null, vis: {}, keys: {}, last: 0, lastSend: 0, raf: 0, bound: false, locked: false, over: false, lastWin: 0, cp: -1, fin: 0, t0: 0, falls: 0, warn: '', clicked: false, key: '' };
    function buildCourse(R, course){
        const g = gl3d.make, palette = [[0.62, 0.64, 0.7], [0.84, 0.5, 0.36], [0.38, 0.62, 0.85], [0.52, 0.78, 0.42], [0.9, 0.74, 0.32], [0.95, 0.8, 0.2]];
        const b = gl3d.builder(); course.plats.forEach(p => { const c = palette[p.c % palette.length], w = p.x1 - p.x0, h = p.y1 - p.y0, d = p.z1 - p.z0; gl3d.addBox(b, (p.x0 + p.x1) / 2, (p.y0 + p.y1) / 2, (p.z0 + p.z1) / 2, w, h, d, c);
            gl3d.addBox(b, (p.x0 + p.x1) / 2, p.y1 + 0.02, (p.z0 + p.z1) / 2, w * 0.94, 0.06, d * 0.94, [Math.min(1, c[0] * 1.18), Math.min(1, c[1] * 1.18), Math.min(1, c[2] * 1.18)]); });
        const marks = []; course.cps.forEach(c => { marks.push(['box', c.x, c.y + 1.2, c.z, 0.2, 2.4, 0.2, [0.9, 0.9, 0.95]], ['box', c.x + 0.5, c.y + 2.1, c.z, 1.0, 0.6, 0.06, [0.3, 0.9, 0.4]]); });
        const f = course.fin, fx = (f.x0 + f.x1) / 2, fz = (f.z0 + f.z1) / 2; marks.push(['box', f.x0 + 0.4, f.y1 + 2.5, fz, 0.5, 5, 0.5, [1, 0.85, 0.3]], ['box', f.x1 - 0.4, f.y1 + 2.5, fz, 0.5, 5, 0.5, [1, 0.85, 0.3]], ['box', fx, f.y1 + 5.2, fz, 12, 0.8, 0.6, [0.95, 0.25, 0.3]]);
        for(let i = 0; i < 14; i++){ const rr = F.rngf(course.seed + i * 31), cz = rr() * f.z1, cxx = (rr() * 2 - 1) * 40, cy = 10 + rr() * 18; marks.push(['box', cxx, cy, cz, 5 + rr() * 6, 1.2, 3 + rr() * 3, [1, 1, 1]]); }          // Wolken
        const M = { world: R.mesh(b.done()), marks: g.compound(R, marks), lava: g.ground(R, 400, 20, [0.8, 0.22, 0.1], [0.95, 0.4, 0.12]), player: {} };
        Object.keys(COLS).forEach(p => { const c = COLS[p], d = gl3d.shade(c, 0.7);
            M.player[p] = g.compound(R, [['box', -0.14, 0.35, 0, 0.26, 0.7, 0.3, [0.2, 0.22, 0.4]], ['box', 0.14, 0.35, 0, 0.26, 0.7, 0.3, [0.2, 0.22, 0.4]], ['box', 0, 1.03, 0, 0.58, 0.7, 0.34, c], ['box', -0.4, 1.05, 0, 0.2, 0.62, 0.24, d], ['box', 0.4, 1.05, 0, 0.2, 0.62, 0.24, d], ['box', 0, 1.6, 0, 0.5, 0.5, 0.5, [0.95, 0.8, 0.65]], ['box', -0.12, 1.64, 0.26, 0.1, 0.1, 0.04, [0.1, 0.1, 0.12]], ['box', 0.12, 1.64, 0.26, 0.1, 0.1, 0.04, [0.1, 0.1, 0.12]], ['box', 0, 1.88, 0, 0.54, 0.1, 0.54, d]]); });
        return M;
    }
    function setup(d){
        pk.seed = d.seed; pk.course = courseGen(d.seed); pk.mesh = pk.R ? buildCourse(pk.R, pk.course) : null;
        const p = F.newPlayer(pk.course.start); p.y = 0; p.yaw = 0; pk.me = p; pk.vis = {}; pk.cp = -1; pk.fin = 0; pk.t0 = Number(d.t0) || 0; pk.over = false; pk.falls = 0; pk.map = { boxes: boxesOf(pk.course), noFloor: true };
    }
    function respawn(){
        const c = pk.cp >= 0 ? pk.course.cps[pk.cp] : pk.course.start, me = pk.me; me.x = c.x; me.y = c.y + 0.05; me.z = c.z; me.vy = 0; me.on = false; me.yaw = 0; me.pitch = 0; pk.falls++;
    }
    function inputNow(){ const k = pk.keys; return { fw: (k.w ? 1 : 0) - (k.s ? 1 : 0), st: (k.d ? 1 : 0) - (k.a ? 1 : 0), jump: !!k.jump, sprint: !!k.sprint }; }
    function frame(ts){
        if(!pk.raf) return; const cv = $('pkGL');
        if(!cv || !document.body.contains(cv)){ pk.raf = 0; if(document.pointerLockElement) document.exitPointerLock(); return; }
        pk.raf = requestAnimationFrame(frame);
        const d = window.td; if(!d || !pk.M || !pk.R) return;
        if(pk.R.lost){ const h = $('pkHud'), c = h.getContext('2d'); c.clearRect(0, 0, h.width, h.height); c.fillStyle = '#05060fcc'; c.fillRect(0, h.height / 2 - 30, h.width, 60); c.fillStyle = '#fff'; c.font = 'bold 18px sans-serif'; c.textAlign = 'center'; c.fillText('Grafik wird vom Gerät neu gestartet …', h.width / 2, h.height / 2 + 6); c.textAlign = 'start'; return; }
        if(pk.R.restored){ pk.R.restored = false; const nr = gl3d.create(cv); if(nr){ pk.R = nr; if(pk.course) pk.mesh = buildCourse(nr, pk.course); } }
        if(!d.started && pk.course){ pk.course = null; pk.seed = null; pk.me = null; pk.over = false; }
        if(d.started && d.seed && pk.seed !== d.seed) setup(d);
        const app = window.app, now = app ? app.now() : Date.now(), dt = Math.min(0.05, ((ts || performance.now()) - (pk.last || ts || 0)) / 1000) || 0.016; pk.last = ts || performance.now();
        const over = /gewinnt/.test(d.status || '');
        if(d.started && pk.course && pk.me){
            pk.over = over; const me = pk.me, go = now >= pk.t0;
            const live = {}; Object.keys(d.pk || {}).forEach(p => { if(p === pk.M.player) return; const s = d.pk[p]; if(!s || now - Number(s.ts) > 6000) return; live[p] = 1; const v = pk.vis[p] || (pk.vis[p] = { x: s.x, y: s.y, z: s.z, yaw: s.yaw }); v.tx = s.x; v.ty = s.y; v.tz = s.z; v.tyaw = s.yaw; v.cp = s.cp; v.fin = s.fin; });
            Object.keys(pk.vis).forEach(p => { if(!live[p]) delete pk.vis[p]; });
            Object.keys(pk.vis).forEach(p => { const v = pk.vis[p], k = Math.min(1, dt * 14); v.x += (v.tx - v.x) * k; v.y += (v.ty - v.y) * k; v.z += (v.tz - v.z) * k; let dy = v.tyaw - v.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); v.yaw += dy * k; });
            if(go && !pk.fin && !over){
                F.movePlayer(me, inputNow(), dt, pk.map);
                const lk = pk.keys; if(lk.lleft) me.yaw += 2.2 * dt; if(lk.lright) me.yaw -= 2.2 * dt;
                // Checkpoints: sobald man auf der Plattform steht
                pk.course.cps.forEach((c, i) => { if(i > pk.cp && Math.hypot(me.x - c.x, me.z - c.z) < 3.2 && Math.abs(me.y - c.y) < 0.8){ pk.cp = i; pk.flash = 1.2; if(window.app && app.sfx) app.sfx('ping'); } });
                if(me.y < KILL_Y) respawn();
                if(atFinish(me, pk.course)){ pk.fin = Math.max(1, Math.round(now - pk.t0)); if(window.app && app.sfx) app.sfx('win'); }
            } else if(!go){ me.vy = 0; }
            if(pk.flash > 0) pk.flash -= dt;
            if(now - pk.lastSend > 80){ pk.lastSend = now; const r2 = n => +n.toFixed(2); pk.M.roomRef.child('pk/' + pk.M.player).set({ x: r2(me.x), y: r2(me.y), z: r2(me.z), yaw: +me.yaw.toFixed(3), cp: pk.cp, fin: pk.fin, ts: now }).catch(() => {}); }
            if(pk.M.player === 'p1' && !over && now - pk.lastWin > 400){ pk.lastWin = now; const fins = Object.keys(d.pk || {}).filter(p => d.pk[p] && d.pk[p].fin).sort((a, b) => d.pk[a].fin - d.pk[b].fin); if(fins.length) pk.M.roomRef.update({ status: nameOf(d, fins[0]) + ' gewinnt!', winner: fins[0] }).catch(() => {}); }
        }
        draw(d, now);
    }
    function draw(d, now){
        const R = pk.R, g = gl3d.M, hud = $('pkHud'), c = hud.getContext('2d'), W = hud.width, Hh = hud.height; c.clearRect(0, 0, W, Hh);
        const SKY = [0.55, 0.78, 0.96];
        if(!(d.started && pk.course && pk.me)){ R.setWorld({ fog: SKY, fogNear: 80, fogFar: 220 }); R.setCamera([0, 30, -30], [0, 0, 30], 60); R.begin(SKY); c.fillStyle = '#05060fb0'; c.fillRect(0, Hh / 2 - 28, W, 56); c.fillStyle = '#fff'; c.font = 'bold 22px sans-serif'; c.textAlign = 'center'; c.fillText('Warte auf den Start …', W / 2, Hh / 2 + 8); c.textAlign = 'start'; return; }
        const me = pk.me, M = pk.mesh, f = F.dirOf(me.yaw, me.pitch), eye = [me.x, me.y + F.EYE, me.z];
        R.setWorld({ fog: SKY, fogNear: 70, fogFar: 200, light: [-0.4, -1, -0.3], amb: 0.62 }); R.setCamera(eye, [eye[0] + f[0], eye[1] + f[1], eye[2] + f[2]], 78); R.begin(SKY);
        R.draw(M.lava, g.trs(0, pk.course.minY - 18, me.z)); R.draw(M.world, g.identity()); R.draw(M.marks, g.identity());
        Object.keys(pk.vis).forEach(p => { const v = pk.vis[p]; R.draw(M.player[p], g.trs(v.x, v.y, v.z, v.yaw)); const q = R.project([v.x, v.y + 2.15, v.z]); if(q.ok && q.w < 90){ c.fillStyle = CSS[p]; c.font = 'bold 12px sans-serif'; c.textAlign = 'center'; c.fillText(nameOf(d, p), q.x, q.y - 4); c.textAlign = 'start'; } });
        const names = {}; ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'].forEach(p => { if(d.players && d.players[p]) names[p] = d.players[p]; });
        // Fortschrittsleiste mit allen Läufern
        const bx = 176, bw = W - 176 - 120, by = 22; c.fillStyle = '#000a'; c.fillRect(bx - 8, by - 12, bw + 16, 26); c.fillStyle = '#ffffff33'; c.fillRect(bx, by, bw, 3);
        c.fillStyle = '#ffd36b'; c.fillRect(bx + bw - 2, by - 8, 4, 18); pk.course.cps.forEach(cp => { const x = bx + progressOf(cp.z, pk.course) * bw; c.fillStyle = '#6fe08a'; c.fillRect(x - 1, by - 5, 2, 12); });
        const dot = (p, z) => { c.fillStyle = CSS[p]; c.beginPath(); c.arc(bx + progressOf(z, pk.course) * bw, by + 1.5, p === pk.M.player ? 6 : 4.5, 0, 7); c.fill(); if(p === pk.M.player){ c.strokeStyle = '#fff'; c.lineWidth = 2; c.stroke(); } };
        Object.keys(pk.vis).forEach(p => dot(p, pk.vis[p].z)); dot(pk.M.player, me.z);
        const left = pk.t0 - now, time = pk.fin || Math.max(0, now - pk.t0);
        c.fillStyle = '#000a'; c.fillRect(8, 8, 150, 62); c.fillStyle = '#fff'; c.font = 'bold 22px monospace'; c.fillText((time / 1000).toFixed(1) + ' s', 16, 34); c.font = 'bold 12px sans-serif'; c.fillText('Checkpoint ' + (pk.cp + 1) + ' / ' + pk.course.cps.length + ' · Stürze ' + pk.falls, 16, 56);
        const order = Object.keys(names).map(p => ({ p, v: p === pk.M.player ? { fin: pk.fin, z: me.z } : { fin: (pk.vis[p] || {}).fin || 0, z: (pk.vis[p] || { z: -1e9 }).z } })).sort((a, b) => (b.v.fin ? 1 : 0) - (a.v.fin ? 1 : 0) || (a.v.fin && b.v.fin ? a.v.fin - b.v.fin : b.v.z - a.v.z)); const rank = order.findIndex(o => o.p === pk.M.player) + 1;
        c.fillStyle = '#000a'; c.fillRect(W - 98, 8, 90, 36); c.fillStyle = '#ffd36b'; c.font = 'bold 22px sans-serif'; c.textAlign = 'center'; c.fillText(rank + '. / ' + order.length, W - 53, 34);
        c.textAlign = 'center';
        if(pk.flash > 0){ c.fillStyle = '#b8f36b'; c.font = 'bold 22px sans-serif'; c.fillText('✔ Checkpoint!', W / 2, 70); }
        if(left > 0){ c.fillStyle = '#05060f88'; c.fillRect(0, Hh / 2 - 50, W, 90); c.fillStyle = '#ffd36b'; c.font = 'bold 64px sans-serif'; c.fillText(String(Math.ceil(left / 1000)), W / 2, Hh / 2 + 22); }
        else if(left > -900){ c.fillStyle = '#b8f36b'; c.font = 'bold 54px sans-serif'; c.fillText('LOS!', W / 2, Hh / 2 + 12); }
        if(pk.fin && !pk.over){ c.fillStyle = '#05060fcc'; c.fillRect(0, Hh / 2 - 34, W, 68); c.fillStyle = '#ffd36b'; c.font = 'bold 26px sans-serif'; c.fillText('Ziel! ' + (pk.fin / 1000).toFixed(2) + ' s', W / 2, Hh / 2 + 9); }
        if(pk.over){ c.fillStyle = '#05060fcc'; c.fillRect(0, Hh / 2 - 34, W, 68); c.fillStyle = '#ffd36b'; c.font = 'bold 26px sans-serif'; c.fillText(d.status || 'Spiel vorbei', W / 2, Hh / 2 + 9); }
        else if(!pk.locked && !('ontouchstart' in window) && !pk.clicked && left <= 0){ c.font = 'bold 15px sans-serif'; c.fillStyle = '#000a'; c.fillRect(W / 2 - 150, Hh - 52, 300, 30); c.fillStyle = '#fff'; c.fillText('Klick ins Bild = Maus steuern (Esc = lösen)', W / 2, Hh - 32); }
        c.textAlign = 'start';
    }
    function bindInput(cv){
        if(pk.bound) return; pk.bound = true;
        const map = { w: 'w', W: 'w', ArrowUp: 'w', s: 's', S: 's', ArrowDown: 's', a: 'a', A: 'a', d: 'd', D: 'd', ArrowLeft: 'lleft', ArrowRight: 'lright', ' ': 'jump', Shift: 'sprint' };
        const alive = () => !!$('pkGL');
        const kd = e => { if(!alive()){ cleanup(); return; } if(/INPUT|TEXTAREA|SELECT/.test((e.target && e.target.tagName) || '')) return; const k = map[e.key]; if(k){ pk.keys[k] = true; e.preventDefault(); } if((e.key === 'r' || e.key === 'R') && pk.me && !pk.fin) respawn(); };
        const ku = e => { const k = map[e.key]; if(k) pk.keys[k] = false; };
        const mm = e => { if(!alive()) return; if(pk.locked && pk.me){ const sn = (window.app && app.getSens) ? app.getSens() : 1; pk.me.yaw -= e.movementX * 0.0024 * sn; pk.me.pitch = clamp(pk.me.pitch - e.movementY * 0.0024 * sn, -1.45, 1.45); } };
        const md = e => { if(e.pointerType && e.pointerType !== 'mouse') return; pk.clicked = true; if(!pk.locked && cv.requestPointerLock){ try { cv.requestPointerLock(); } catch(x) {} } };
        const pl = () => { pk.locked = document.pointerLockElement === cv; };
        const cleanup = () => { document.removeEventListener('keydown', kd); document.removeEventListener('keyup', ku); document.removeEventListener('mousemove', mm); document.removeEventListener('pointerlockchange', pl); pk.bound = false; };
        document.addEventListener('keydown', kd); document.addEventListener('keyup', ku); document.addEventListener('mousemove', mm); document.addEventListener('pointerlockchange', pl); cv.addEventListener('mousedown', md); cv.addEventListener('contextmenu', e => e.preventDefault());
        let last = null; cv.addEventListener('touchstart', e => { const t = e.touches[0]; last = { x: t.clientX, y: t.clientY }; }, { passive: true });
        cv.addEventListener('touchmove', e => { if(!last || !pk.me) return; const t = e.touches[0], sn = (window.app && app.getSens) ? app.getSens() : 1; pk.me.yaw -= (t.clientX - last.x) * 0.006 * sn; pk.me.pitch = clamp(pk.me.pitch - (t.clientY - last.y) * 0.006 * sn, -1.45, 1.45); last = { x: t.clientX, y: t.clientY }; e.preventDefault(); }, { passive: false });
    }
    B.pkKey = (k, v) => { pk.keys[k] = !!v; };
    B.pkRespawn = () => { if(pk.me && !pk.fin && !pk.over) respawn(); };

    B.parkour = {
        resetStatus: 'Warte auf Mitspieler (2–6) – der Host startet das Rennen',
        maxP: 6,
        init(){ return { started: false, turn: 'p1', seed: 0, t0: 0, pk: null, winner: '' }; },
        canJoin(d){ return d.started && !/gewinnt/.test(d.status || '') ? 'Das Rennen läuft bereits.' : null; },
        render(d, M, og){
            let cv = $('pkGL');
            if(!cv){
                og.innerHTML = `<div style="text-align:center"><div id="pkInfo" style="margin-bottom:8px"></div>
          <div class="wrap3d" style="position:relative;display:inline-block;max-width:100%;line-height:0"><canvas id="pkGL" width="720" height="450" style="display:block;margin:0;max-width:100%;border-radius:12px;border:1px solid #2a3560;touch-action:none;cursor:crosshair"></canvas><canvas id="pkHud" width="720" height="450" style="position:absolute;left:0;top:0;width:100%;height:100%;margin:0;border:0;border-radius:12px;background:transparent;pointer-events:none"></canvas></div>
          <div class="row" style="justify-content:center;gap:6px;margin-top:8px;flex-wrap:wrap">
            ${[['a', '⬅️'], ['w', '⬆️'], ['s', '⬇️'], ['d', '➡️'], ['lleft', '↶'], ['lright', '↷'], ['sprint', '💨 Rennen']].map(([k, l]) => `<button type="button" class="btn" onpointerdown="boards.pkKey('${k}',true)" onpointerup="boards.pkKey('${k}',false)" onpointerleave="boards.pkKey('${k}',false)">${l}</button>`).join('')}
            <button type="button" class="btn primary" onpointerdown="boards.pkKey('jump',true)" onpointerup="boards.pkKey('jump',false)" onpointerleave="boards.pkKey('jump',false)">⤴ Sprung</button><button type="button" class="btn" onclick="boards.pkRespawn()">↩ Checkpoint</button></div>
          ${window.app && app.sensControlHtml ? app.sensControlHtml() : ''}
          <div id="pkCtl" style="margin-top:10px;min-height:40px"></div>
          <div class="muted" style="font-size:12px;margin-top:6px">Klick ins Bild = Maus steuert (Esc löst). WASD laufen, Leertaste springen, Shift rennen (weiter springen), R zurück zum Checkpoint. Grüne Fahnen sind Checkpoints – fällst du, geht es dort weiter. Wer zuerst im Ziel ist, gewinnt!</div></div>`;
                cv = $('pkGL');
                try { pk.R = gl3d.create(cv); } catch(e) { pk.R = null; }
                pk.warn = pk.R ? '' : '<div style="color:#ffb347;font-size:13px;margin-bottom:6px">⚠️ Dieses Spiel braucht 3D-Grafik (WebGL), die auf diesem Gerät nicht verfügbar ist.<details style="font-size:11px;color:#aeb9e8"><summary>Diagnose anzeigen</summary><pre style="white-space:pre-wrap;text-align:left">' + esc(gl3d.diagnose()) + '</pre></details></div>';
                pk.seed = null; pk.course = null; pk.me = null; pk.locked = false; pk.clicked = false; bindInput(cv);
            }
            pk.M = M;
            if(pk.R && !pk.raf) pk.raf = requestAnimationFrame(frame);
            const keys = Object.keys(d.players || {}).sort(), over = /gewinnt/.test(d.status || '');
            $('pkInfo').innerHTML = (pk.warn || '') + keys.map(p => `<span style="color:${CSS[p]};margin:0 6px">● ${esc(nameOf(d, p))}${p === M.player ? ' (du)' : ''}</span>`).join('');
            const running = d.started && !over;
            $('pkCtl').innerHTML = running ? '' : (M.player === 'p1'
                ? (keys.length >= 2 ? `<button class="btn primary" onclick="multi.po('b_pk_start')">▶ ${over ? 'Neues Rennen' : 'Rennen starten'} (${keys.length} Spieler)</button>` : `<div class="muted">Warte auf mindestens einen Mitspieler … Code: <b>${esc(M.roomCode)}</b></div>`)
                : '<div class="muted">Warte, bis der Host das Rennen startet …</div>');
            const rs = $('rstatus'); if(rs && !over) rs.textContent = d.status || '';
        },
        act(act, val, M, d){
            if(act !== 'b_pk_start' || M.player !== 'p1') return;
            if((d.players ? Object.keys(d.players).length : 0) < 2) return;
            if(d.started && !/gewinnt/.test(d.status || '')) return;
            const now = window.app ? window.app.now() : Date.now();
            return M.roomRef.update({ started: true, seed: 1 + Math.floor(Math.random() * 2147483000), t0: now + COUNTDOWN, pk: null, winner: '', status: 'Rennen läuft' });
        }
    };
    B._test4 = Object.assign(B._test4 || {}, { parkourState: () => pk, parkour: { courseGen, boxesOf, atFinish, progressOf, N_PLAT, KILL_Y } });
})();