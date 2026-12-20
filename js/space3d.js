/* PLAYVERSE – Sternenjäger 3D (2–6 Spieler, freier Flug im Weltraum)
   Jeder Pilot steuert sein Schiff selbst und meldet es ~12x pro Sekunde (sp/<spieler>). Laser sind Trefferscans: der Schütze prüft Treffer gegen die
   (weich nachgezeichneten) Gegner und meldet sie als Ereignis (ht/<id>); der Getroffene zieht sich die Lebenspunkte selbst ab und meldet Abschüsse (kl/<id>).
   Das Kampfgebiet (Asteroiden) entsteht bei allen aus demselben Zufallswert (seed). Wer zuerst 10 Abschüsse hat, gewinnt. */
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
  const R_ARENA = 150, SHIP_R = 2.4, HP = 100, KILL_LIMIT = 10, RESPAWN = 3000, INV = 2500, DMG = 9, RATE = 0.085, RANGE = 280, VMIN = 12, VMAX = 34, BOOST = 16;
  function rngf(seed){ let s = (seed >>> 0) || 1; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  const fwdOf = (yaw, pitch) => [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
  function mapGen(seed){
    const r = rngf(seed), spawns = [], rocks = [];
    for(let k = 0; k < 6; k++){ const a = k * Math.PI / 3 + 0.4, y = (k % 2 ? 1 : -1) * (12 + r() * 22), rad = 100, x = Math.sin(a) * rad, z = Math.cos(a) * rad, l = Math.hypot(x, y, z); spawns.push({ x, y, z, yaw: Math.atan2(-x, -z), pitch: Math.asin(-y / l) }); }
    for(let tries = 0; tries < 400 && rocks.length < 18; tries++){
      const rad = 4 + r() * 8, u = r() * 2 - 1, th = r() * Math.PI * 2, rr = 22 + Math.cbrt(r()) * 95, s = Math.sqrt(1 - u * u), x = rr * s * Math.cos(th), y = rr * u * 0.7, z = rr * s * Math.sin(th);
      if(spawns.some(sp => Math.hypot(sp.x - x, sp.y - y, sp.z - z) < rad + 26)) continue;
      if(rocks.some(o => Math.hypot(o.x - x, o.y - y, o.z - z) < o.r + rad + 7)) continue;
      rocks.push({ x, y, z, r: rad, c: r() });
    }
    return { rocks, spawns, seed };
  }
  function newShip(sp){ return { x: sp.x, y: sp.y, z: sp.z, yaw: sp.yaw, pitch: sp.pitch, roll: 0, thr: 0.4, spd: 18, hp: HP, al: 1, heat: 0, energy: 100, cd: 0, inv: INV / 1000, respawnAt: 0, bump: 0, out: 0, yawRate: 0 }; }
  // Ein Zeitschritt. inp: {thr:-1..1, yaw:-1..1, pitch:-1..1, boost:bool}
  function stepShip(s, inp, dt, map){
    if(!s.al) return s;
    s.yawRate = (inp.yaw || 0) * 1.5; s.yaw += s.yawRate * dt; s.pitch = clamp(s.pitch + (inp.pitch || 0) * 1.2 * dt, -1.4, 1.4);
    s.thr = clamp(s.thr + (inp.thr || 0) * 0.6 * dt, 0, 1);
    let want = VMIN + (VMAX - VMIN) * s.thr; if(inp.boost && s.energy > 0){ want += BOOST; s.energy = Math.max(0, s.energy - 38 * dt); } else s.energy = Math.min(100, s.energy + 14 * dt);
    s.spd += (want - s.spd) * Math.min(1, 2.2 * dt);
    const f = fwdOf(s.yaw, s.pitch); s.x += f[0] * s.spd * dt; s.y += f[1] * s.spd * dt; s.z += f[2] * s.spd * dt;
    s.roll += ((-s.yawRate * 0.55) - s.roll) * Math.min(1, 6 * dt);
    // Asteroiden: wegstoßen, Schaden
    let hit = false;
    for(const o of map.rocks){ const dx = s.x - o.x, dy = s.y - o.y, dz = s.z - o.z, d = Math.hypot(dx, dy, dz), lim = o.r + SHIP_R; if(d < lim && d > 1e-6){ s.x = o.x + dx / d * lim; s.y = o.y + dy / d * lim; s.z = o.z + dz / d * lim; hit = true; } }
    if(hit){ s.spd *= 0.5; if(s.bump <= 0){ s.bump = 0.6; s.crash = true; } }
    if(s.bump > 0) s.bump -= dt;
    // Kampfgebiet-Grenze
    const dist = Math.hypot(s.x, s.y, s.z);
    if(dist > R_ARENA){ s.out = (s.out || 0) + dt; const k = (dist - R_ARENA) / dist, pull = Math.min(1, dt * 1.5); s.x -= s.x * k * pull; s.y -= s.y * k * pull; s.z -= s.z * k * pull; const tgt = Math.atan2(-s.x, -s.z); let dy = tgt - s.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); s.yaw += dy * Math.min(1, dt * 1.2); } else s.out = 0;
    if(s.cd > 0) s.cd -= dt; if(s.inv > 0) s.inv -= dt; if(s.heat > 0) s.heat = Math.max(0, s.heat - 0.45 * dt); if(s.heat < 0.35) s.over = false;
    return s;
  }
  // Strahl gegen Kugel: Abstand oder -1
  function raySphere(o, d, c, r){ const ox = o[0] - c[0], oy = o[1] - c[1], oz = o[2] - c[2], b = ox * d[0] + oy * d[1] + oz * d[2], cc = ox * ox + oy * oy + oz * oz - r * r, disc = b * b - cc; if(disc < 0) return -1; const t = -b - Math.sqrt(disc); return t >= 0 ? t : (-b + Math.sqrt(disc) >= 0 ? 0 : -1); }
  // Laserschuss: nächstes Ziel (Schiff oder Asteroid)
  function shootLaser(o, yaw, pitch, map, targets, rnd){
    const d = fwdOf(yaw + (rnd() * 2 - 1) * 0.004, pitch + (rnd() * 2 - 1) * 0.004); let best = RANGE, who = null;
    for(const a of map.rocks){ const t = raySphere(o, d, [a.x, a.y, a.z], a.r); if(t >= 0 && t < best) best = t; }
    Object.keys(targets).forEach(p => { const s = targets[p]; if(!s.al) return; const t = raySphere(o, d, [s.x, s.y, s.z], SHIP_R); if(t >= 0 && t < best){ best = t; who = p; } });
    return { t: best, d, who };
  }
  function scoresOf(kl){ const kills = {}, deaths = {}; Object.keys(kl || {}).forEach(id => { const e = kl[id] || {}; if(e.k) kills[e.k] = (kills[e.k] || 0) + 1; if(e.v) deaths[e.v] = (deaths[e.v] || 0) + 1; }); return { kills, deaths }; }
  const pickSpawn = (map, enemies, rnd) => { let best = null, bd = -1; map.spawns.forEach(s => { const d = enemies.length ? Math.min(...enemies.map(e => Math.hypot(e.x - s.x, e.y - s.y, e.z - s.z))) : rnd() * 10; if(d > bd){ bd = d; best = s; } }); return best; };

  // ======================================================  Anzeige & Netzwerk
  const sp = { R: null, M: null, map: null, seed: null, mesh: null, me: null, vis: {}, keys: {}, last: 0, lastSend: 0, raf: 0, bound: false, locked: false, tracers: [], hitMark: 0, dmgFlash: 0, done: new Set(), lastWin: 0, over: false, warn: '', cam: null, stars: null, lastShot: 0 };
  function buildAll(R, map){
    const g = gl3d.make, rr = rngf(map.seed + 5), rockParts = map.rocks.map(o => { const c = 0.38 + o.c * 0.22; return ['sphere', o.x, o.y, o.z, o.r, 8, [c * 1.05, c * 0.92, c * 0.8]]; });
    const stars = []; for(let i = 0; i < 260; i++){ const u = rr() * 2 - 1, th = rr() * 6.283, s = Math.sqrt(1 - u * u), rad = 380 + rr() * 60, b = 0.6 + rr() * 0.4, sz = 0.7 + rr() * 1.3; stars.push(['box', rad * s * Math.cos(th), rad * u, rad * s * Math.sin(th), sz, sz, sz, [b, b, b * 1.05]]); }
    const M = { rocks: g.compound(R, rockParts), stars: g.compound(R, stars), sun: g.sphere(R, 70, 12, [1, 0.78, 0.35]), planet: g.sphere(R, 40, 12, [0.3, 0.55, 0.9]), ship: {}, laser: g.box(R, 0.18, 0.18, 1, [1, 1, 1]) };
    Object.keys(COLS).forEach(p => {
      const c = COLS[p], d = gl3d.shade(c, 0.65);
      M.ship[p] = g.compound(R, [['box', 0, 0, 0, 1.0, 0.7, 4.4, c], ['box', 0, -0.05, 2.5, 0.55, 0.45, 1.3, d], ['box', 0, 0.55, -0.4, 0.6, 0.45, 1.3, [0.75, 0.9, 1]], ['box', -1.9, -0.1, -0.5, 2.6, 0.12, 1.7, d], ['box', 1.9, -0.1, -0.5, 2.6, 0.12, 1.7, d],
        ['box', 0, 0.8, -1.6, 0.12, 1.1, 1.0, d], ['box', -0.45, 0, -2.3, 0.4, 0.4, 0.5, [1, 0.6, 0.2]], ['box', 0.45, 0, -2.3, 0.4, 0.4, 0.5, [1, 0.6, 0.2]], ['box', -3.1, -0.1, 0.1, 0.16, 0.2, 1.0, [0.95, 0.95, 0.95]], ['box', 3.1, -0.1, 0.1, 0.16, 0.2, 1.0, [0.95, 0.95, 0.95]]]);
    });
    return M;
  }
  function setup(d){
    sp.seed = d.seed; sp.map = mapGen(d.seed); sp.mesh = sp.R ? buildAll(sp.R, sp.map) : null;
    const order = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'].filter(p => d.players && d.players[p]), idx = Math.max(0, order.indexOf(sp.M.player));
    sp.me = newShip(sp.map.spawns[idx % 6]); sp.vis = {}; sp.tracers = []; sp.done = new Set(); sp.over = false; sp.cam = null;
  }
  function inputNow(){ const k = sp.keys; return { thr: (k.w ? 1 : 0) - (k.s ? 1 : 0), yaw: (k.a ? 1 : 0) - (k.d ? 1 : 0), pitch: (k.up ? 1 : 0) - (k.down ? 1 : 0), boost: !!k.boost }; }
  function fireNow(now){
    const me = sp.me, M = sp.M; if(!me.al || me.cd > 0 || sp.over || me.over) return false;
    me.cd = RATE; me.heat += 0.075; if(me.heat >= 1){ me.heat = 1; me.over = true; }
    const o = [me.x, me.y, me.z], res = shootLaser(o, me.yaw, me.pitch, sp.map, sp.vis, Math.random);
    sp.tracers.push({ o: [o[0] + res.d[0] * 2.6, o[1] + res.d[1] * 2.6, o[2] + res.d[2] * 2.6], d: res.d, t: res.t, life: 0.1, c: COLS[M.player] });
    if(now - sp.lastShot > 100){ sp.lastShot = now; const ref = M.roomRef.child('sh').push({ p: M.player, o: [+o[0].toFixed(1), +o[1].toFixed(1), +o[2].toFixed(1)], y: +me.yaw.toFixed(3), pi: +me.pitch.toFixed(3), t: +res.t.toFixed(1), t0: now }); const id = ref.key; if(id) setTimeout(() => { try { M.roomRef.child('sh/' + id).remove(); } catch(e) {} }, 900); }
    if(res.who){ M.roomRef.child('ht').push({ s: M.player, v: res.who, d: DMG, ts: now }); sp.hitMark = 0.2; }
    return true;
  }
  function processHits(d, now){
    const me = sp.me, M = sp.M, ht = d.ht || {};
    Object.keys(ht).forEach(id => {
      const e = ht[id]; if(!e || e.v !== M.player || sp.done.has(id)) return; sp.done.add(id); try { M.roomRef.child('ht/' + id).remove(); } catch(x) {}
      if(!me.al || me.inv > 0 || sp.over) return; me.hp -= Math.max(0, Math.min(60, Number(e.d) || 0)); sp.dmgFlash = 0.25;
      if(me.hp <= 0) die(e.s, now);
    });
  }
  function die(killer, now){ const me = sp.me; me.hp = 0; me.al = 0; me.respawnAt = now + RESPAWN; sp.M.roomRef.child('kl').push({ k: killer || '', v: sp.M.player, ts: now }); if(window.app && app.sfx) app.sfx('err'); }
  function frame(ts){
    if(!sp.raf) return; const cv = $('spGL');
    if(!cv || !document.body.contains(cv)){ sp.raf = 0; if(document.pointerLockElement) document.exitPointerLock(); return; }
    sp.raf = requestAnimationFrame(frame);
    const d = window.td; if(!d || !sp.M || !sp.R) return;
    if(sp.R.lost){ const h = $('spHud'), c = h.getContext('2d'); c.clearRect(0, 0, h.width, h.height); c.fillStyle = '#05060fcc'; c.fillRect(0, h.height / 2 - 30, h.width, 60); c.fillStyle = '#fff'; c.font = 'bold 18px sans-serif'; c.textAlign = 'center'; c.fillText('Grafik wird vom Gerät neu gestartet …', h.width / 2, h.height / 2 + 6); c.textAlign = 'start'; return; }
    if(sp.R.restored){ sp.R.restored = false; const nr = gl3d.create(cv); if(nr){ sp.R = nr; if(sp.map) sp.mesh = buildAll(nr, sp.map); } }
    if(!d.started && sp.map){ sp.map = null; sp.seed = null; sp.me = null; sp.over = false; sp.cam = null; }
    if(d.started && d.seed && sp.seed !== d.seed) setup(d);
    const app = window.app, now = app ? app.now() : Date.now(), dt = Math.min(0.05, ((ts || performance.now()) - (sp.last || ts || 0)) / 1000) || 0.016; sp.last = ts || performance.now();
    const over = /gewinnt/.test(d.status || '');
    if(d.started && sp.map && sp.me){
      sp.over = over; const me = sp.me;
      const live = {}; Object.keys(d.sp || {}).forEach(p => { if(p === sp.M.player) return; const s = d.sp[p]; if(!s || now - Number(s.ts) > 6000) return; live[p] = 1; const v = sp.vis[p] || (sp.vis[p] = { x: s.x, y: s.y, z: s.z, yaw: s.yaw, pitch: s.pitch, roll: s.roll || 0 }); v.tx = s.x; v.ty = s.y; v.tz = s.z; v.tyaw = s.yaw; v.tpitch = s.pitch; v.troll = s.roll || 0; v.hp = s.hp; v.al = s.al; v.spd = s.spd; });
      Object.keys(sp.vis).forEach(p => { if(!live[p]) delete sp.vis[p]; });
      Object.keys(sp.vis).forEach(p => { const v = sp.vis[p], k = Math.min(1, dt * 14); v.x += (v.tx - v.x) * k; v.y += (v.ty - v.y) * k; v.z += (v.tz - v.z) * k; let dy = v.tyaw - v.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); v.yaw += dy * k; v.pitch += (v.tpitch - v.pitch) * k; v.roll += (v.troll - v.roll) * k; });
      const sh = d.sh || {}; Object.keys(sh).forEach(id => { const s = sh[id]; if(!s || s.p === sp.M.player || sp.done.has('s' + id)) return; sp.done.add('s' + id); if(Math.abs(now - Number(s.t0)) > 1500) return; const dd = fwdOf(s.y, s.pi); sp.tracers.push({ o: [s.o[0] + dd[0] * 2.6, s.o[1] + dd[1] * 2.6, s.o[2] + dd[2] * 2.6], d: dd, t: Number(s.t) || 100, life: 0.1, c: COLS[s.p] || [1, 1, 1] }); });
      if(me.al && !over){
        stepShip(me, inputNow(), dt, sp.map); if(me.crash){ me.crash = false; me.hp -= 25; sp.dmgFlash = 0.3; if(window.app && app.sfx) app.sfx('err'); if(me.hp <= 0) die('', now); }
        if(me.out > 3){ me.hp -= 14 * dt; if(me.hp <= 0 && me.al) die('', now); }
        if(sp.keys.fire) fireNow(now);
      } else if(!me.al && !over && now >= me.respawnAt){ const s2 = pickSpawn(sp.map, Object.keys(sp.vis).map(p => sp.vis[p]), Math.random); Object.assign(me, newShip(s2)); }
      processHits(d, now);
      if(now - sp.lastSend > 80){ sp.lastSend = now; const r2 = n => +n.toFixed(2); sp.M.roomRef.child('sp/' + sp.M.player).set({ x: r2(me.x), y: r2(me.y), z: r2(me.z), yaw: +me.yaw.toFixed(3), pitch: +me.pitch.toFixed(3), roll: +me.roll.toFixed(2), spd: +me.spd.toFixed(1), hp: Math.round(me.hp), al: me.al, ts: now }).catch(() => {}); }
      if(sp.M.player === 'p1' && !over && now - sp.lastWin > 400){ sp.lastWin = now; const sc = scoresOf(d.kl), w = Object.keys(sc.kills).find(p => sc.kills[p] >= KILL_LIMIT); if(w) sp.M.roomRef.update({ status: nameOf(d, w) + ' gewinnt!', winner: w }).catch(() => {}); }
      sp.tracers.forEach(t => { t.life -= dt; }); sp.tracers = sp.tracers.filter(t => t.life > 0);
      if(sp.hitMark > 0) sp.hitMark -= dt; if(sp.dmgFlash > 0) sp.dmgFlash -= dt;
    }
    draw(d, now);
  }
  // Pfeil/Markierung für Gegner relativ zur Kamera
  function camSpace(me, p){ const f = fwdOf(me.yaw, me.pitch), right = [-Math.cos(me.yaw), 0, Math.sin(me.yaw)], up = [f[1] * right[2] - f[2] * right[1], f[2] * right[0] - f[0] * right[2], f[0] * right[1] - f[1] * right[0]], r = [p.x - me.x, p.y - me.y, p.z - me.z]; return { x: r[0] * right[0] + r[1] * right[1] + r[2] * right[2], y: -(r[0] * up[0] + r[1] * up[1] + r[2] * up[2]), z: r[0] * f[0] + r[1] * f[1] + r[2] * f[2], dist: Math.hypot(r[0], r[1], r[2]), fh: [Math.sin(me.yaw), Math.cos(me.yaw)] }; }
  function draw(d, now){
    const R = sp.R, g = gl3d.M, hud = $('spHud'), c = hud.getContext('2d'), W = hud.width, Hh = hud.height; c.clearRect(0, 0, W, Hh);
    const SKY = [0.02, 0.03, 0.08];
    if(!(d.started && sp.map && sp.me)){ R.setWorld({ fog: SKY, fogNear: 400, fogFar: 900 }); R.setCamera([0, 40, 90], [0, 0, 0], 60); R.begin(SKY); c.fillStyle = '#05060fb0'; c.fillRect(0, Hh / 2 - 28, W, 56); c.fillStyle = '#fff'; c.font = 'bold 22px sans-serif'; c.textAlign = 'center'; c.fillText('Warte auf den Start …', W / 2, Hh / 2 + 8); c.textAlign = 'start'; return; }
    const me = sp.me, M = sp.mesh, f = fwdOf(me.yaw, me.pitch);
    const ex = me.x - f[0] * 13, ey = me.y - f[1] * 13 + 3.5, ez = me.z - f[2] * 13; sp.cam = sp.cam || [ex, ey, ez]; for(let i = 0; i < 3; i++) sp.cam[i] += ([ex, ey, ez][i] - sp.cam[i]) * 0.22;
    R.setWorld({ fog: SKY, fogNear: 330, fogFar: 700, light: [-0.4, -0.5, -0.75], amb: 0.45 }); R.setCamera(sp.cam, [me.x + f[0] * 25, me.y + f[1] * 25, me.z + f[2] * 25], 70 + clamp((me.spd - VMIN) / 40, 0, 0.6) * 12); R.begin(SKY);
    R.draw(M.stars, g.identity()); R.draw(M.sun, g.trs(300, 130, -420, 0)); R.draw(M.planet, g.trs(-380, -90, 260, 0)); R.draw(M.rocks, g.identity());
    const ship = (p, s, mine) => { if(!s.al) return; if(mine && me.inv > 0 && Math.floor(now / 90) % 2) return; R.draw(M.ship[p], g.trs(s.x, s.y, s.z, s.yaw, 1, -s.pitch, s.roll || 0)); };
    ship(sp.M.player, me, true); Object.keys(sp.vis).forEach(p => ship(p, sp.vis[p], false));
    sp.tracers.forEach(t => { const len = Math.max(1, Math.min(t.t, 220)), m = [t.o[0] + t.d[0] * len / 2, t.o[1] + t.d[1] * len / 2, t.o[2] + t.d[2] * len / 2], yaw = Math.atan2(t.d[0], t.d[2]), pit = -Math.asin(clamp(t.d[1], -1, 1)); R.draw(M.laser, g.trs(m[0], m[1], m[2], yaw, [1, 1, len], pit), [t.c[0] * 1.6, t.c[1] * 1.6, t.c[2] * 1.6]); });
    // --- Anzeige
    const names = {}; ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'].forEach(p => { if(d.players && d.players[p]) names[p] = d.players[p]; });
    if(sp.dmgFlash > 0){ c.fillStyle = 'rgba(255,40,60,' + sp.dmgFlash * 1.2 + ')'; c.fillRect(0, 0, W, Hh); }
    Object.keys(sp.vis).forEach(p => {
      const v = sp.vis[p]; if(!v.al) return; const cs = camSpace(me, v), q = R.project([v.x, v.y, v.z]);
      if(q.ok && q.x > 20 && q.x < W - 20 && q.y > 20 && q.y < Hh - 20){ c.strokeStyle = CSS[p]; c.lineWidth = 2; c.strokeRect(q.x - 14, q.y - 14, 28, 28); c.fillStyle = CSS[p]; c.font = 'bold 11px sans-serif'; c.textAlign = 'center'; c.fillText((names[p] || p) + ' · ' + Math.round(cs.dist) + 'm', q.x, q.y - 20); const wd = 34; c.fillStyle = '#000a'; c.fillRect(q.x - wd / 2, q.y + 18, wd, 4); c.fillStyle = v.hp > 50 ? '#b8f36b' : v.hp > 25 ? '#ffd36b' : '#ff5d73'; c.fillRect(q.x - wd / 2, q.y + 18, wd * clamp(v.hp / HP, 0, 1), 4); c.textAlign = 'start'; }
      else { const ang = Math.atan2(cs.y, cs.x), ax = W / 2 + Math.cos(ang) * (Hh / 2 - 34), ay = Hh / 2 + Math.sin(ang) * (Hh / 2 - 34); c.save(); c.translate(clamp(ax, 24, W - 24), clamp(ay, 24, Hh - 24)); c.rotate(ang); c.fillStyle = CSS[p]; c.beginPath(); c.moveTo(14, 0); c.lineTo(-8, -9); c.lineTo(-8, 9); c.closePath(); c.fill(); c.restore(); }
    });
    if(me.al){ c.strokeStyle = sp.hitMark > 0 ? '#ff5d73' : '#ffffffcc'; c.lineWidth = 2; const gp = sp.hitMark > 0 ? 6 : 9; c.beginPath(); c.arc(W / 2, Hh / 2, gp + 6, 0, 7); c.moveTo(W / 2 - gp - 14, Hh / 2); c.lineTo(W / 2 - gp, Hh / 2); c.moveTo(W / 2 + gp, Hh / 2); c.lineTo(W / 2 + gp + 14, Hh / 2); c.stroke(); }
    // Radar (von oben, Blickrichtung = oben)
    const rx = W - 78, ry = Hh - 78, rr = 66; c.fillStyle = '#05102099'; c.beginPath(); c.arc(rx, ry, rr, 0, 7); c.fill(); c.strokeStyle = '#66e3ff66'; c.lineWidth = 1.5; c.beginPath(); c.arc(rx, ry, rr, 0, 7); c.arc(rx, ry, rr / 2, 0, 7); c.moveTo(rx - rr, ry); c.lineTo(rx + rr, ry); c.moveTo(rx, ry - rr); c.lineTo(rx, ry + rr); c.stroke();
    Object.keys(sp.vis).forEach(p => { const v = sp.vis[p]; if(!v.al) return; const cs = camSpace(me, v), dxh = (v.x - me.x), dzh = (v.z - me.z), fx = Math.sin(me.yaw), fz = Math.cos(me.yaw), px = dxh * -fz + dzh * fx, py = -(dxh * fx + dzh * fz), sc = rr / 260, X = rx + clamp(px * sc, -rr + 5, rr - 5), Y = ry + clamp(py * sc, -rr + 5, rr - 5); c.fillStyle = CSS[p]; c.beginPath(); c.arc(X, Y, 4, 0, 7); c.fill(); c.strokeStyle = CSS[p]; c.beginPath(); c.moveTo(X, Y); c.lineTo(X, Y - clamp((v.y - me.y) * 0.18, -16, 16)); c.stroke(); });
    c.fillStyle = '#fff'; c.beginPath(); c.moveTo(rx, ry - 6); c.lineTo(rx - 4, ry + 4); c.lineTo(rx + 4, ry + 4); c.closePath(); c.fill();
    const sc = scoresOf(d.kl); c.font = 'bold 13px sans-serif';
    Object.keys(names).forEach((p, i) => { c.fillStyle = '#000a'; c.fillRect(8, 8 + i * 20, 150, 18); c.fillStyle = CSS[p]; c.fillText((names[p] + '').slice(0, 12) + ': ' + (sc.kills[p] || 0) + ' ✕ / ' + (sc.deaths[p] || 0) + ' ☠', 14, 22 + i * 20); });
    const bar = (x, y, w, h, v, col, label) => { c.fillStyle = '#000a'; c.fillRect(x, y, w, h); c.fillStyle = col; c.fillRect(x + 2, y + 2, (w - 4) * clamp(v, 0, 1), h - 4); c.fillStyle = '#fff'; c.font = 'bold 10px sans-serif'; c.fillText(label, x + 6, y + h - 4); };
    bar(8, Hh - 76, 170, 16, me.hp / HP, me.hp > 50 ? '#b8f36b' : me.hp > 25 ? '#ffd36b' : '#ff5d73', 'HÜLLE ' + Math.max(0, Math.round(me.hp))); bar(8, Hh - 56, 170, 16, me.heat, me.over ? '#ff5d73' : '#ff9f43', me.over ? 'ÜBERHITZT' : 'LASER-HITZE'); bar(8, Hh - 36, 170, 16, me.energy / 100, '#66e3ff', 'BOOST'); bar(8, Hh - 16, 170, 12, me.thr, '#c9a0ff', Math.round(me.spd * 4.2) + ' km/h');
    const feed = Object.keys(d.kl || {}).map(id => d.kl[id]).filter(e => e && now - Number(e.ts) < 6000).slice(-4); c.textAlign = 'right'; c.font = 'bold 13px sans-serif'; feed.forEach((e, i) => { c.fillStyle = '#000a'; c.fillRect(W - 200, 8 + i * 20, 192, 18); c.fillStyle = '#fff'; c.fillText((e.k ? names[e.k] || e.k : 'Asteroid') + ' ✕ ' + (names[e.v] || e.v), W - 14, 22 + i * 20); });
    c.textAlign = 'center'; c.font = 'bold 26px sans-serif';
    if(sp.over){ c.fillStyle = '#05060fcc'; c.fillRect(0, Hh / 2 - 34, W, 68); c.fillStyle = '#ffd36b'; c.fillText(d.status || 'Spiel vorbei', W / 2, Hh / 2 + 9); }
    else if(!me.al){ c.fillStyle = '#05060f99'; c.fillRect(0, Hh / 2 - 30, W, 60); c.fillStyle = '#fff'; c.fillText('Schiff zerstört! Rückkehr in ' + Math.max(0, Math.ceil((me.respawnAt - now) / 1000)) + ' …', W / 2, Hh / 2 + 9); }
    else if(me.out > 0.2){ c.fillStyle = '#ff5d73'; c.font = 'bold 20px sans-serif'; c.fillText('⚠ Kampfgebiet verlassen – kehre um!', W / 2, 60); }
    else if(!sp.locked && !('ontouchstart' in window) && !sp.clicked){ c.font = 'bold 15px sans-serif'; c.fillStyle = '#000a'; c.fillRect(W / 2 - 160, Hh - 50, 320, 28); c.fillStyle = '#fff'; c.fillText('Klick ins Bild = Maus steuert das Schiff (Esc löst)', W / 2, Hh - 31); }
    c.textAlign = 'start';
  }
  function bindInput(cv){
    if(sp.bound) return; sp.bound = true;
    const map = { w: 'w', W: 'w', s: 's', S: 's', a: 'a', A: 'a', d: 'd', D: 'd', ArrowLeft: 'a', ArrowRight: 'd', ArrowUp: 'up', ArrowDown: 'down', ' ': 'fire', Shift: 'boost' };
    const alive = () => !!$('spGL');
    const kd = e => { if(!alive()){ cleanup(); return; } if(/INPUT|TEXTAREA|SELECT/.test((e.target && e.target.tagName) || '')) return; const k = map[e.key]; if(k){ sp.keys[k] = true; e.preventDefault(); } };
    const ku = e => { const k = map[e.key]; if(k) sp.keys[k] = false; };
    const mm = e => { if(!alive()) return; if(sp.locked && sp.me && sp.me.al){ const sn = (window.app && app.getSens) ? app.getSens() : 1; sp.me.yaw -= e.movementX * 0.0022 * sn; sp.me.pitch = clamp(sp.me.pitch - e.movementY * 0.0022 * sn, -1.4, 1.4); sp.me.mouseYaw = -e.movementX; } };
    const md = e => { if(e.pointerType && e.pointerType !== 'mouse') return; sp.clicked = true; if(!sp.locked && cv.requestPointerLock){ try { cv.requestPointerLock(); } catch(x) {} } sp.keys.fire = true; };
    const mu = () => { sp.keys.fire = false; };
    const pl = () => { sp.locked = document.pointerLockElement === cv; };
    const cleanup = () => { document.removeEventListener('keydown', kd); document.removeEventListener('keyup', ku); document.removeEventListener('mousemove', mm); document.removeEventListener('mouseup', mu); document.removeEventListener('pointerlockchange', pl); sp.bound = false; };
    document.addEventListener('keydown', kd); document.addEventListener('keyup', ku); document.addEventListener('mousemove', mm); document.addEventListener('mouseup', mu); document.addEventListener('pointerlockchange', pl);
    cv.addEventListener('mousedown', md); cv.addEventListener('contextmenu', e => e.preventDefault());
    let last = null; cv.addEventListener('touchstart', e => { const t = e.touches[0]; last = { x: t.clientX, y: t.clientY }; }, { passive: true });
    cv.addEventListener('touchmove', e => { if(!last || !sp.me) return; const t = e.touches[0]; const sn = (window.app && app.getSens) ? app.getSens() : 1; sp.me.yaw -= (t.clientX - last.x) * 0.006 * sn; sp.me.pitch = clamp(sp.me.pitch - (t.clientY - last.y) * 0.006 * sn, -1.4, 1.4); last = { x: t.clientX, y: t.clientY }; e.preventDefault(); }, { passive: false });
  }
  B.spKey = (k, v) => { sp.keys[k] = !!v; };

  B.spacefight = {
    resetStatus: 'Warte auf Mitspieler (2–6) – der Host startet den Kampf',
    maxP: 6,
    init(){ return { started: false, turn: 'p1', seed: 0, sp: null, sh: null, ht: null, kl: null, winner: '' }; },
    canJoin(d){ return d.started && !/gewinnt/.test(d.status || '') ? 'Der Kampf läuft bereits.' : null; },
    render(d, M, og){
      let cv = $('spGL');
      if(!cv){
        og.innerHTML = `<div style="text-align:center"><div id="spInfo" style="margin-bottom:8px"></div>
          <div class="wrap3d" style="position:relative;display:inline-block;max-width:100%;line-height:0"><canvas id="spGL" width="720" height="450" style="display:block;margin:0;max-width:100%;border-radius:12px;border:1px solid #2a3560;touch-action:none;cursor:crosshair"></canvas><canvas id="spHud" width="720" height="450" style="position:absolute;left:0;top:0;width:100%;height:100%;margin:0;border:0;border-radius:12px;background:transparent;pointer-events:none"></canvas></div>
          <div class="row" style="justify-content:center;gap:6px;margin-top:8px;flex-wrap:wrap">
            ${[['a', '⬅️ Links'], ['d', 'Rechts ➡️'], ['up', '🔼 Hoch'], ['down', '🔽 Runter'], ['w', '➕ Schub'], ['s', '➖ Bremse'], ['boost', '🚀 Boost']].map(([k, l]) => `<button type="button" class="btn" onpointerdown="boards.spKey('${k}',true)" onpointerup="boards.spKey('${k}',false)" onpointerleave="boards.spKey('${k}',false)">${l}</button>`).join('')}
            <button type="button" class="btn primary" onpointerdown="boards.spKey('fire',true)" onpointerup="boards.spKey('fire',false)" onpointerleave="boards.spKey('fire',false)">🔫 Laser</button></div>
          ${window.app && app.sensControlHtml ? app.sensControlHtml() : ''}
          <div id="spCtl" style="margin-top:10px;min-height:40px"></div>
          <div class="muted" style="font-size:12px;margin-top:6px">Klick ins Bild = Maus lenkt (Esc löst). W/S Schub, A/D drehen, ↑/↓ nach oben/unten, Leertaste/Klick Laser, Shift Boost. Der Radar unten rechts zeigt Gegner von oben, Pfeile am Rand zeigen, wo sie sind. Wer zuerst ${KILL_LIMIT} Abschüsse hat, gewinnt!</div></div>`;
        cv = $('spGL');
        try { sp.R = gl3d.create(cv); } catch(e) { sp.R = null; }
        sp.warn = sp.R ? '' : '<div style="color:#ffb347;font-size:13px;margin-bottom:6px">⚠️ Dieses Spiel braucht 3D-Grafik (WebGL), die auf diesem Gerät nicht verfügbar ist.<details style="font-size:11px;color:#aeb9e8"><summary>Diagnose anzeigen</summary><pre style="white-space:pre-wrap;text-align:left">' + esc(gl3d.diagnose()) + '</pre></details></div>';
        sp.seed = null; sp.map = null; sp.me = null; sp.cam = null; sp.locked = false; sp.clicked = false; bindInput(cv);
      }
      sp.M = M;
      if(sp.R && !sp.raf) sp.raf = requestAnimationFrame(frame);
      const keys = Object.keys(d.players || {}).sort(), over = /gewinnt/.test(d.status || '');
      $('spInfo').innerHTML = (sp.warn || '') + keys.map(p => `<span style="color:${CSS[p]};margin:0 6px">● ${esc(nameOf(d, p))}${p === M.player ? ' (du)' : ''}</span>`).join('');
      const running = d.started && !over;
      $('spCtl').innerHTML = running ? '' : (M.player === 'p1'
          ? (keys.length >= 2 ? `<button class="btn primary" onclick="multi.po('b_sp_start')">▶ ${over ? 'Neuer Kampf' : 'Kampf starten'} (${keys.length} Spieler)</button>` : `<div class="muted">Warte auf mindestens einen Mitspieler … Code: <b>${esc(M.roomCode)}</b></div>`)
          : '<div class="muted">Warte, bis der Host den Kampf startet …</div>');
      const rs = $('rstatus'); if(rs && !over) rs.textContent = d.status || '';
    },
    act(act, val, M, d){
      if(act !== 'b_sp_start' || M.player !== 'p1') return;
      if((d.players ? Object.keys(d.players).length : 0) < 2) return;
      if(d.started && !/gewinnt/.test(d.status || '')) return;
      return M.roomRef.update({ started: true, seed: 1 + Math.floor(Math.random() * 2147483000), sp: null, sh: null, ht: null, kl: null, winner: '', status: 'Kampf läuft' });
    }
  };
  B._test4 = Object.assign(B._test4 || {}, { spaceState: () => sp, space: { mapGen, stepShip, newShip, shootLaser, raySphere, scoresOf, pickSpawn, fwdOf, rngf, R_ARENA, SHIP_R, HP, VMIN, VMAX, KILL_LIMIT } });
})();