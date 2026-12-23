/* PLAYVERSE – Turbo-Kicker 3D (2–6 Spieler, Teams Blau gegen Orange, Auto-Fußball)
   Jeder fährt sein eigenes Auto (cr/<spieler>). Der Ball wird vom Host (Spieler 1) berechnet und ~15x pro Sekunde gemeldet (bl); die anderen zeichnen ihn weich nach.
   Tore, Spielstand und Anstoß verwaltet der Host (rd). Wer zuerst 5 Tore hat – oder nach 4 Minuten vorne liegt – gewinnt. Bei Gleichstand gibt es ein Golden Goal.
   Teams: Spieler 1, 3, 5 = Blau (verteidigen die Seite hinten), Spieler 2, 4, 6 = Orange. Steuerung: W/S Gas/Rückwärts, A/D lenken, Shift Boost, C Ball-Kamera. */
(function(){
  const B = window.boards;
  if(!B || !window.gl3d) return;
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nameOf = (d, p) => (d.players && d.players[p]) || p;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const TEAM = { a: { name: 'Team Blau', col: [0.25, 0.6, 1], css: '#5aa9ff' }, b: { name: 'Team Orange', col: [1, 0.6, 0.2], css: '#ff9f43' } };

  // ======================================================  Regeln (rein, testbar)
  const FL = 40, FW = 25, GW = 7, GH = 6, GD = 6, BR = 1.6, CR = 1.7, GOALS = 5, TIME = 240000, COUNT = 3500, VMAX = 28, VBOOST = 44;
  const teamOf = p => (parseInt(String(p).slice(1), 10) - 1) % 2 === 0 ? 'a' : 'b';
  function spawnOf(p, players){
    const t = teamOf(p), mates = players.filter(q => teamOf(q) === t).sort(), k = Math.max(0, mates.indexOf(p)), n = mates.length;
    return { x: (k - (n - 1) / 2) * 9, z: t === 'a' ? -24 : 24, yaw: t === 'a' ? 0 : Math.PI };
  }
  const newCar = sp => ({ x: sp.x, z: sp.z, yaw: sp.yaw, v: 0, boost: 100, boosting: false });
  function stepCar(c, inp, dt){
    const fw = inp.fw || 0, st = inp.st || 0, want = inp.boost && c.boost > 0 && fw >= 0;
    c.boosting = !!want && (fw > 0 || c.v > 5);
    if(fw > 0) c.v += (c.boosting ? 46 : 24) * dt; else if(fw < 0) c.v -= (c.v > 0 ? 38 : 18) * dt; else c.v -= Math.sign(c.v) * Math.min(Math.abs(c.v), 9 * dt);
    const top = c.boosting ? VBOOST : VMAX; if(c.v > top) c.v = Math.max(top, c.v - 40 * dt); c.v = Math.max(-12, c.v);
    c.boost = c.boosting ? Math.max(0, c.boost - 38 * dt) : Math.min(100, c.boost + 9 * dt);
    c.yaw += st * 2.4 * clamp(Math.abs(c.v) / 9, 0, 1) * Math.sign(c.v || 1) * dt;
    c.x += Math.sin(c.yaw) * c.v * dt; c.z += Math.cos(c.yaw) * c.v * dt;
    // Spielfeld: seitliche Wände, Torräume nur in der Toröffnung
    c.x = clamp(c.x, -(FW - CR), FW - CR); const inMouth = Math.abs(c.x) < GW - CR; const zl = inMouth ? FL + GD - CR : FL - CR;
    if(c.z > zl){ c.z = zl; c.v *= 0.5; } if(c.z < -zl){ c.z = -zl; c.v *= 0.5; }
    if(Math.abs(c.z) > FL - CR && !inMouth){ c.z = Math.sign(c.z) * (FL - CR); }
    if(Math.abs(c.z) > FL - 0.2) c.x = clamp(c.x, -(GW - CR), GW - CR);
    return c;
  }
  const newBall = () => ({ x: 0, y: BR, z: 0, vx: 0, vy: 0, vz: 0 });
  // Ball: Schwerkraft, Boden- und Wandabpraller, Tor-Öffnung, Stoß mit Autos (cars: [{x,z,vx,vz}])
  function ballStep(b, dt, cars){
    const speed = Math.hypot(b.vx, b.vy, b.vz), n = Math.max(1, Math.ceil(speed * dt / 0.5)), h = dt / n;
    for(let i = 0; i < n; i++){
      b.vy -= 22 * h; b.x += b.vx * h; b.y += b.vy * h; b.z += b.vz * h;
      if(b.y < BR){ b.y = BR; if(b.vy < 0){ b.vy = -b.vy * 0.6; if(b.vy < 2.2) b.vy = 0; } const f = Math.max(0, 1 - 0.5 * h); b.vx *= f; b.vz *= f; }
      if(b.x > FW - BR){ b.x = FW - BR; b.vx = -Math.abs(b.vx) * 0.8; } if(b.x < -(FW - BR)){ b.x = -(FW - BR); b.vx = Math.abs(b.vx) * 0.8; }
      const az = Math.abs(b.z), mouth = Math.abs(b.x) < GW - 0.1 && b.y < GH - BR * 0.2;
      if(az > FL - BR){
        if(az < FL + 0.3 && !mouth){ b.z = Math.sign(b.z) * (FL - BR); b.vz = -Math.sign(b.z) * Math.abs(b.vz) * 0.8; }      // Wand oder Querlatte
        else if(az >= FL - BR && az >= FL + 0.3){                                                                       // im Torraum
          if(Math.abs(b.x) > GW - BR){ b.x = Math.sign(b.x) * (GW - BR); b.vx = -Math.sign(b.x) * Math.abs(b.vx) * 0.6; }
          if(az > FL + GD - BR){ b.z = Math.sign(b.z) * (FL + GD - BR); b.vz = -Math.sign(b.z) * Math.abs(b.vz) * 0.5; }
        }
      }
      for(const c of cars || []){
        const dx = b.x - c.x, dy = b.y - 0.9, dz = b.z - c.z, d = Math.hypot(dx, dy, dz), lim = BR + CR;
        if(d < lim && d > 1e-6){
          const nx = dx / d, ny = dy / d, nz = dz / d, rv = (b.vx - (c.vx || 0)) * nx + b.vy * ny + (b.vz - (c.vz || 0)) * nz;
          if(rv < 0){ const j = -(1 + 0.8) * rv; b.vx += nx * j + (c.vx || 0) * 0.12; b.vy += ny * j + 1.5 + Math.hypot(c.vx || 0, c.vz || 0) * 0.05; b.vz += nz * j + (c.vz || 0) * 0.12; }
          b.x = c.x + nx * lim; b.y = Math.max(BR, 0.9 + ny * lim); b.z = c.z + nz * lim;
        }
      }
      const sp = Math.hypot(b.vx, b.vy, b.vz); if(sp > 62){ const k = 62 / sp; b.vx *= k; b.vy *= k; b.vz *= k; }
    }
    return b;
  }
  // Tor? Gibt das Team zurück, das trifft ('a' = Blau trifft ins +z-Tor), sonst ''
  const goalCheck = b => (Math.abs(b.x) < GW && b.y < GH && Math.abs(b.z) > FL + 0.6) ? (b.z > 0 ? 'a' : 'b') : '';

  // ======================================================  Anzeige & Netzwerk
  const kk = { R: null, M: null, d: null, me: null, vis: {}, ball: newBall(), vball: { x: 0, y: BR, z: 0 }, keys: {}, last: 0, lastSend: 0, lastBall: 0, raf: 0, bound: false, mesh: null, cam: null, ballcam: true, rn: 0, warn: '', lastHost: 0, goalT: 0 };
  function buildStatic(R){
    const g = gl3d.make, wall = [0.68, 0.72, 0.84], post = [0.95, 0.95, 0.98], parts = [];
    parts.push(['box', -(FW + 0.6), 2, 0, 1.2, 4, FL * 2 + 2, wall], ['box', FW + 0.6, 2, 0, 1.2, 4, FL * 2 + 2, wall]);
    [-1, 1].forEach(s => { const zc = s * (FL + 0.6), segW = FW - GW; parts.push(['box', -(GW + segW / 2), 2, zc, segW, 4, 1.2, wall], ['box', GW + segW / 2, 2, zc, segW, 4, 1.2, wall], ['box', 0, GH + 1, zc, GW * 2, 2, 1.2, post],
      ['box', -GW, GH / 2, zc, 0.6, GH, 0.6, post], ['box', GW, GH / 2, zc, 0.6, GH, 0.6, post], ['box', 0, GH / 2, s * (FL + GD + 0.4), GW * 2, GH, 0.8, s > 0 ? [0.5, 0.35, 0.2] : [0.2, 0.35, 0.6]],
      ['box', -GW - 0.4, GH / 2, s * (FL + GD / 2), 0.8, GH, GD, wall], ['box', GW + 0.4, GH / 2, s * (FL + GD / 2), 0.8, GH, GD, wall]); });
    const stripes = []; for(let i = 0; i < 8; i++) stripes.push(['box', 0, 0.03, -FL + 5 + i * 10, FW * 2, 0.04, 5, [0.3, 0.62, 0.34]]);
    stripes.push(['box', 0, 0.05, 0, FW * 2, 0.04, 0.5, [0.95, 0.95, 0.95]], ['box', 0, 0.05, -FL, GW * 2 + 2, 0.04, 0.5, [0.95, 0.95, 0.95]], ['box', 0, 0.05, FL, GW * 2 + 2, 0.04, 0.5, [0.95, 0.95, 0.95]]);
    const car = t => { const c = TEAM[t].col, d = gl3d.shade(c, 0.6); return g.compound(R, [['box', 0, 0.55, 0, 1.9, 0.6, 3.4, c], ['box', 0, 1.05, -0.2, 1.5, 0.5, 1.7, [0.8, 0.92, 1]], ['box', 0, 0.45, 1.75, 1.7, 0.3, 0.3, d], ['box', 0, 1.0, -1.7, 1.9, 0.14, 0.5, d],
      ['cyl', -1.0, 0.4, 1.15, 0.4, 0.4, 10, [0.1, 0.1, 0.12], 'x'], ['cyl', 1.0, 0.4, 1.15, 0.4, 0.4, 10, [0.1, 0.1, 0.12], 'x'], ['cyl', -1.0, 0.4, -1.1, 0.42, 0.44, 10, [0.1, 0.1, 0.12], 'x'], ['cyl', 1.0, 0.4, -1.1, 0.42, 0.44, 10, [0.1, 0.1, 0.12], 'x']]); };
    return { ground: g.ground(R, 110, 22, [0.26, 0.55, 0.3], [0.3, 0.6, 0.34]), walls: g.compound(R, parts), stripes: g.compound(R, stripes), ball: g.sphere(R, BR, 12, [0.96, 0.96, 0.98]), ballDark: g.sphere(R, BR * 1.02, 8, [0.12, 0.12, 0.14]), car: { a: car('a'), b: car('b') } };
  }
  const playersOf = d => ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'].filter(p => d.players && d.players[p]);
  function kickoff(d){
    const me = kk.M.player, sp = spawnOf(me, playersOf(d)); kk.me = newCar(sp); kk.rn = d.rd.n; kk.cam = null; kk.ball = newBall(); kk.vball = { x: 0, y: BR, z: 0 };
    kk.vis = {}; kk.goalT = 0;
  }
  const carsForBall = (d, now) => {
    const out = []; const me = kk.me; if(me) out.push({ x: me.x, z: me.z, vx: Math.sin(me.yaw) * me.v, vz: Math.cos(me.yaw) * me.v });
    Object.keys(d.cr || {}).forEach(p => { if(p === kk.M.player) return; const s = d.cr[p]; if(!s || now - Number(s.ts) > 3000) return; const age = clamp((now - s.ts) / 1000, 0, 0.25), vx = Math.sin(s.yaw) * s.v, vz = Math.cos(s.yaw) * s.v; out.push({ x: s.x + vx * age, z: s.z + vz * age, vx, vz }); });
    return out;
  };
  function frame(ts){
    if(!kk.raf) return; const cv = $('kkGL');
    if(!cv || !document.body.contains(cv)){ kk.raf = 0; return; }
    kk.raf = requestAnimationFrame(frame);
    const d = window.td; if(!d || !kk.M || !kk.R) return;
    if(kk.R.lost){ const h = $('kkHud'), c = h.getContext('2d'); c.clearRect(0, 0, h.width, h.height); c.fillStyle = '#05060fcc'; c.fillRect(0, h.height / 2 - 30, h.width, 60); c.fillStyle = '#fff'; c.font = 'bold 18px sans-serif'; c.textAlign = 'center'; c.fillText('Grafik wird vom Gerät neu gestartet …', h.width / 2, h.height / 2 + 6); c.textAlign = 'start'; return; }
    if(kk.R.restored){ kk.R.restored = false; const nr = gl3d.create(cv); if(nr){ kk.R = nr; kk.mesh = buildStatic(nr); } }
    const app = window.app, now = app ? app.now() : Date.now(), dt = Math.min(0.05, ((ts || performance.now()) - (kk.last || ts || 0)) / 1000) || 0.016; kk.last = ts || performance.now();
    if(!d.started){ kk.me = null; kk.rn = 0; }
    if(d.started && d.rd && d.rd.n !== kk.rn) kickoff(d);
    const over = /gewinnt/.test(d.status || '');
    if(d.started && kk.me && d.rd){
      const me = kk.me, rd = d.rd, go = now >= rd.t0 && !over, host = kk.M.player === 'p1';
      Object.keys(d.cr || {}).forEach(p => { if(p === kk.M.player) return; const s = d.cr[p]; if(!s || now - Number(s.ts) > 6000){ delete kk.vis[p]; return; } const v = kk.vis[p] || (kk.vis[p] = { x: s.x, z: s.z, yaw: s.yaw }); v.tx = s.x; v.tz = s.z; v.tyaw = s.yaw; v.v = s.v; });
      Object.keys(kk.vis).forEach(p => { const v = kk.vis[p], k = Math.min(1, dt * 14); v.x += (v.tx - v.x) * k; v.z += (v.tz - v.z) * k; let dy = v.tyaw - v.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); v.yaw += dy * k; });
      if(go){ const k = kk.keys; stepCar(me, { fw: (k.w ? 1 : 0) - (k.s ? 1 : 0), st: (k.a ? 1 : 0) - (k.d ? 1 : 0), boost: !!k.boost }, dt); } else { me.v = 0; }
      if(now - kk.lastSend > 70){ kk.lastSend = now; kk.M.roomRef.child('cr/' + kk.M.player).set({ x: +me.x.toFixed(2), z: +me.z.toFixed(2), yaw: +me.yaw.toFixed(3), v: +me.v.toFixed(1), ts: now }).catch(() => {}); }
      if(host){
        if(!go){ kk.ball = newBall(); }
        else { ballStep(kk.ball, dt, carsForBall(d, now)); const g = goalCheck(kk.ball); if(g) onGoal(d, g, now); }
        if(now - kk.lastBall > 65){ kk.lastBall = now; const b = kk.ball, r2 = n => +n.toFixed(2); kk.M.roomRef.child('bl').set({ x: r2(b.x), y: r2(b.y), z: r2(b.z), vx: r2(b.vx), vy: r2(b.vy), vz: r2(b.vz), ts: now }).catch(() => {}); }
        if(go && !rd.over) hostClock(d, now);
        kk.vball.x = kk.ball.x; kk.vball.y = kk.ball.y; kk.vball.z = kk.ball.z;
      } else if(d.bl){
        const s = d.bl, age = clamp((now - s.ts) / 1000, 0, 0.3), tx = s.x + s.vx * age, ty = Math.max(BR, s.y + s.vy * age - 11 * age * age), tz = s.z + s.vz * age, k = Math.min(1, dt * 16);
        kk.vball.x += (tx - kk.vball.x) * k; kk.vball.y += (ty - kk.vball.y) * k; kk.vball.z += (tz - kk.vball.z) * k; kk.ball = { x: tx, y: ty, z: tz, vx: s.vx, vy: s.vy, vz: s.vz };
      }
    }
    draw(d, now);
  }
  function onGoal(d, team, now){
    const rd = d.rd, key = (rd.m || 0) + ':' + rd.n; if(rd.over || kk.goalLock === key) return; kk.goalLock = key;                // Sperre gegen doppelte Tore je Spiel (rd.m) und Anstoß (rd.n)
    const sc = Object.assign({ a: 0, b: 0 }, rd.sc || {}); sc[team]++;
    const upd = { 'rd/sc': sc, 'rd/goal': team, 'rd/n': rd.n + 1, 'rd/t0': now + COUNT };
    if(sc[team] >= GOALS || rd.golden){ upd.status = TEAM[team].name + ' gewinnt!'; upd['rd/over'] = true; upd.winner = team; } else upd.status = 'Tor für ' + TEAM[team].name + '!';   // „gewinnt“ nur beim Spielende
    kk.M.roomRef.update(upd).catch(() => {});
  }
  function hostClock(d, now){
    const rd = d.rd, key = (rd.m || 0) + ':' + rd.n; if(now < rd.end || rd.golden || kk.clockLock === key) return; const sc = Object.assign({ a: 0, b: 0 }, rd.sc || {});
    kk.clockLock = key;
    if(sc.a === sc.b) kk.M.roomRef.update({ 'rd/golden': true, status: 'Verlängerung – Golden Goal entscheidet!' }).catch(() => {});
    else { const w = sc.a > sc.b ? 'a' : 'b'; kk.M.roomRef.update({ status: TEAM[w].name + ' gewinnt!', winner: w, 'rd/over': true }).catch(() => {}); }
  }
  function draw(d, now){
    const R = kk.R, g = gl3d.M, hud = $('kkHud'), c = hud.getContext('2d'), W = hud.width, Hh = hud.height; c.clearRect(0, 0, W, Hh);
    const SKY = [0.55, 0.78, 0.96], me = kk.me, rd = d.rd;
    if(!(d.started && me && rd)){ R.setWorld({ fog: SKY, fogNear: 100, fogFar: 260 }); R.setCamera([0, 45, -70], [0, 0, 0], 60); R.begin(SKY); const M0 = kk.mesh; if(M0){ R.draw(M0.ground, g.identity()); R.draw(M0.walls, g.identity()); R.draw(M0.stripes, g.identity()); } c.fillStyle = '#05060fb0'; c.fillRect(0, Hh / 2 - 28, W, 56); c.fillStyle = '#fff'; c.font = 'bold 22px sans-serif'; c.textAlign = 'center'; c.fillText('Warte auf den Start …', W / 2, Hh / 2 + 8); c.textAlign = 'start'; return; }
    const M = kk.mesh, fx = Math.sin(me.yaw), fz = Math.cos(me.yaw), b = kk.vball;
    // Kamera hinter dem Auto, bei Ball-Kamera mit Blick auf den Ball
    let lx = me.x + fx * 20, lz = me.z + fz * 20, ly = 1.5; if(kk.ballcam){ lx = b.x; lz = b.z; ly = Math.max(1.2, b.y * 0.6); }
    let dx = lx - me.x, dz = lz - me.z, dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl; if(!kk.ballcam || dl < 3){ dx = fx; dz = fz; }
    const cx = me.x - dx * 12, cz = me.z - dz * 12, cy = 6.2; kk.cam = kk.cam || [cx, cy, cz]; const k = Math.min(1, (kk.last ? 0.16 : 1)); kk.cam[0] += (cx - kk.cam[0]) * k; kk.cam[1] += (cy - kk.cam[1]) * k; kk.cam[2] += (cz - kk.cam[2]) * k;
    R.setWorld({ fog: SKY, fogNear: 90, fogFar: 240, light: [-0.4, -1, -0.3], amb: 0.6 }); R.setCamera(kk.cam, [lx, ly, lz], 72); R.begin(SKY);
    R.draw(M.ground, g.identity()); R.draw(M.stripes, g.identity()); R.draw(M.walls, g.identity());
    const mt = teamOf(kk.M.player); R.draw(M.car[mt], g.trs(me.x, 0, me.z, me.yaw));
    Object.keys(kk.vis).forEach(p => { const v = kk.vis[p]; R.draw(M.car[teamOf(p)], g.trs(v.x, 0, v.z, v.yaw)); const q = R.project([v.x, 2.6, v.z]); if(q.ok && q.w < 80){ c.fillStyle = TEAM[teamOf(p)].css; c.font = 'bold 11px sans-serif'; c.textAlign = 'center'; c.fillText(nameOf(d, p), q.x, q.y); c.textAlign = 'start'; } });
    R.draw(M.ball, g.trs(b.x, b.y, b.z, now / 700)); R.draw(M.ballDark, g.trs(b.x, b.y, b.z, 0, 0.6), [0.35, 0.35, 0.38]);
    // --- Anzeige
    const sc = rd.sc || { a: 0, b: 0 }, left = Math.max(0, rd.end - now), mm = Math.floor(left / 60000), ss = Math.floor(left / 1000) % 60;
    c.fillStyle = '#000b'; c.fillRect(W / 2 - 130, 6, 260, 34); c.font = 'bold 22px sans-serif'; c.textAlign = 'center'; c.fillStyle = TEAM.a.css; c.fillText('Blau ' + (sc.a || 0), W / 2 - 64, 31); c.fillStyle = '#fff'; c.fillText(':', W / 2, 30); c.fillStyle = TEAM.b.css; c.fillText((sc.b || 0) + ' Orange', W / 2 + 66, 31);
    c.fillStyle = '#000a'; c.fillRect(W / 2 - 42, 42, 84, 20); c.fillStyle = rd.golden ? '#ff5d73' : '#fff'; c.font = 'bold 13px sans-serif'; c.fillText(rd.golden ? 'GOLDEN GOAL' : mm + ':' + String(ss).padStart(2, '0'), W / 2, 57);
    c.fillStyle = '#000a'; c.fillRect(8, Hh - 30, 150, 22); c.fillStyle = me.boosting ? '#ffd36b' : '#66e3ff'; c.fillRect(10, Hh - 28, 146 * clamp(me.boost / 100, 0, 1), 18); c.fillStyle = '#000'; c.font = 'bold 11px sans-serif'; c.textAlign = 'start'; c.fillText('BOOST', 16, Hh - 14);
    c.fillStyle = '#000a'; c.fillRect(8, 8, 150, 38); c.fillStyle = TEAM[mt].css; c.font = 'bold 14px sans-serif'; c.fillText(TEAM[mt].name, 16, 24); c.fillStyle = '#fff'; c.font = '12px sans-serif'; c.fillText(Math.round(Math.abs(me.v) * 3.6) + ' km/h · Ball-Kamera ' + (kk.ballcam ? 'an' : 'aus'), 16, 40);
    // Minikarte (von oben)
    const mx = W - 78, my = 8, S = 0.9; c.fillStyle = '#0a2a14aa'; c.fillRect(mx - 28, my, 56 + 20, 112); const X = x => mx + 10 + x * S * 0.8, Y = z => my + 56 - z * S * 1.2 * 0.5 * 1.0; c.strokeStyle = '#ffffff88'; c.strokeRect(X(-FW), Y(FL), FW * 2 * S * 0.8, FL * 2 * S * 0.6);
    const dot = (x, z, col, r) => { c.fillStyle = col; c.beginPath(); c.arc(X(x), Y(z), r, 0, 7); c.fill(); }; Object.keys(kk.vis).forEach(p => dot(kk.vis[p].x, kk.vis[p].z, TEAM[teamOf(p)].css, 3)); dot(me.x, me.z, '#fff', 4); dot(b.x, b.z, '#ffe680', 3);
    c.textAlign = 'center'; const cd = rd.t0 - now;
    if(cd > 0){ c.fillStyle = '#05060f88'; c.fillRect(0, Hh / 2 - 50, W, 90); c.fillStyle = '#ffd36b'; c.font = 'bold 64px sans-serif'; c.fillText(rd.goal && cd > 0 && rd.n > 1 ? '' : String(Math.ceil(cd / 1000)), W / 2, Hh / 2 + 22); if(rd.goal && rd.n > 1){ c.font = 'bold 40px sans-serif'; c.fillStyle = TEAM[rd.goal].css; c.fillText('TOR! ' + TEAM[rd.goal].name, W / 2, Hh / 2 + 4); c.fillStyle = '#fff'; c.font = 'bold 20px sans-serif'; c.fillText('Anstoß in ' + Math.ceil(cd / 1000), W / 2, Hh / 2 + 32); } }
    else if(cd > -800){ c.fillStyle = '#b8f36b'; c.font = 'bold 54px sans-serif'; c.fillText('LOS!', W / 2, Hh / 2 + 12); }
    if(/gewinnt/.test(d.status || '')){ c.fillStyle = '#05060fcc'; c.fillRect(0, Hh / 2 - 34, W, 68); c.fillStyle = '#ffd36b'; c.font = 'bold 26px sans-serif'; c.fillText(d.status, W / 2, Hh / 2 + 9); }
    c.textAlign = 'start';
  }
  function bindInput(){
    if(kk.bound) return; kk.bound = true;
    const map = { w: 'w', W: 'w', ArrowUp: 'w', s: 's', S: 's', ArrowDown: 's', a: 'a', A: 'a', ArrowLeft: 'a', d: 'd', D: 'd', ArrowRight: 'd', Shift: 'boost', ' ': 'boost' };
    const alive = () => !!$('kkGL');
    const kd = e => { if(!alive()){ cleanup(); return; } if(/INPUT|TEXTAREA|SELECT/.test((e.target && e.target.tagName) || '')) return; const k = map[e.key]; if(k){ kk.keys[k] = true; e.preventDefault(); } if((e.key === 'c' || e.key === 'C') && !e.repeat) kk.ballcam = !kk.ballcam; };
    const ku = e => { const k = map[e.key]; if(k) kk.keys[k] = false; };
    const cleanup = () => { document.removeEventListener('keydown', kd); document.removeEventListener('keyup', ku); kk.bound = false; };
    document.addEventListener('keydown', kd); document.addEventListener('keyup', ku);
  }
  B.kkKey = (k, v) => { kk.keys[k] = !!v; };
  B.kkCam = () => { kk.ballcam = !kk.ballcam; };

  B.kicker = {
    resetStatus: 'Warte auf Mitspieler (2–6) – der Host startet das Spiel',
    maxP: 6,
    init(){ return { started: false, turn: 'p1', rd: null, cr: null, bl: null, winner: '' }; },
    canJoin(d){ return d.started && !/gewinnt/.test(d.status || '') ? 'Das Spiel läuft bereits.' : null; },
    render(d, M, og){
      let cv = $('kkGL');
      if(!cv){
        og.innerHTML = `<div style="text-align:center"><div id="kkInfo" style="margin-bottom:8px"></div>
          <div class="wrap3d" style="position:relative;display:inline-block;max-width:100%;line-height:0"><canvas id="kkGL" width="720" height="450" style="display:block;margin:0;max-width:100%;border-radius:12px;border:1px solid #2a3560;touch-action:none"></canvas><canvas id="kkHud" width="720" height="450" style="position:absolute;left:0;top:0;width:100%;height:100%;margin:0;border:0;border-radius:12px;background:transparent;pointer-events:none"></canvas></div>
          <div class="row" style="justify-content:center;gap:6px;margin-top:8px;flex-wrap:wrap">
            ${[['a', '⬅️'], ['w', '⬆️ Gas'], ['s', '⬇️ Rück'], ['d', '➡️']].map(([k, l]) => `<button type="button" class="btn" style="min-width:64px" onpointerdown="boards.kkKey('${k}',true)" onpointerup="boards.kkKey('${k}',false)" onpointerleave="boards.kkKey('${k}',false)">${l}</button>`).join('')}
            <button type="button" class="btn primary" onpointerdown="boards.kkKey('boost',true)" onpointerup="boards.kkKey('boost',false)" onpointerleave="boards.kkKey('boost',false)">🚀 Boost</button><button type="button" class="btn" onclick="boards.kkCam()">🎥 Ball-Kamera</button></div>
          <div id="kkCtl" style="margin-top:10px;min-height:40px"></div>
          <div class="muted" style="font-size:12px;margin-top:6px">W/S Gas und Rückwärts, A/D lenken, Shift/Leertaste Boost, C Ball-Kamera. Schieße den Ball ins gegnerische Tor! Teams: Spieler 1, 3, 5 = Blau, Spieler 2, 4, 6 = Orange. Wer zuerst ${GOALS} Tore hat (oder nach 4 Minuten führt), gewinnt.</div></div>`;
        cv = $('kkGL');
        try { kk.R = gl3d.create(cv); } catch(e) { kk.R = null; }
        kk.warn = kk.R ? '' : '<div style="color:#ffb347;font-size:13px;margin-bottom:6px">⚠️ Dieses Spiel braucht 3D-Grafik (WebGL), die auf diesem Gerät nicht verfügbar ist.<details style="font-size:11px;color:#aeb9e8"><summary>Diagnose anzeigen</summary><pre style="white-space:pre-wrap;text-align:left">' + esc(gl3d.diagnose()) + '</pre></details></div>';
        if(kk.R) kk.mesh = buildStatic(kk.R); kk.me = null; kk.rn = 0; kk.ballcam = true; bindInput();
      }
      kk.M = M; kk.d = d;
      if(kk.R && !kk.raf) kk.raf = requestAnimationFrame(frame);
      const keys = Object.keys(d.players || {}).sort(), over = /gewinnt/.test(d.status || '');
      $('kkInfo').innerHTML = (kk.warn || '') + keys.map(p => `<span style="color:${TEAM[teamOf(p)].css};margin:0 6px">● ${esc(nameOf(d, p))}${p === M.player ? ' (du)' : ''}</span>`).join('');
      const running = d.started && !over;
      $('kkCtl').innerHTML = running ? '' : (M.player === 'p1'
        ? (keys.length >= 2 ? `<button class="btn primary" onclick="multi.po('b_kk_start')">▶ ${over ? 'Neues Spiel' : 'Anstoß'} (${keys.length} Spieler)</button>` : `<div class="muted">Warte auf mindestens einen Mitspieler … Code: <b>${esc(M.roomCode)}</b></div>`)
        : '<div class="muted">Warte, bis der Host das Spiel anstößt …</div>');
      const rs = $('rstatus'); if(rs && !over) rs.textContent = d.status || '';
    },
    act(act, val, M, d){
      if(act !== 'b_kk_start' || M.player !== 'p1') return;
      if((d.players ? Object.keys(d.players).length : 0) < 2) return;
      if(d.started && !/gewinnt/.test(d.status || '')) return;
      const now = window.app ? window.app.now() : Date.now();
      return M.roomRef.update({ started: true, cr: null, bl: null, winner: '', status: 'Anstoß!', rd: { m: 1 + Math.floor(Math.random() * 2147483000), n: 1, t0: now + COUNT, end: now + COUNT + TIME, sc: { a: 0, b: 0 }, goal: '', golden: false, over: false } });
    }
  };
  B._test4 = Object.assign(B._test4 || {}, { kickerState: () => kk, kicker: { stepCar, ballStep, newBall, newCar, goalCheck, teamOf, spawnOf, FL, FW, GW, GH, GD, BR, CR, GOALS } });
})();
