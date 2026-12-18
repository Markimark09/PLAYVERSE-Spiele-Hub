/* PLAYVERSE – Lichtband-Arena 3D (2–6 Spieler, Runden, 3D-Ansicht hinter dem Fahrzeug)
   Jedes Fahrzeug fährt immer geradeaus und zieht eine Lichtwand hinter sich her. Mit Links/Rechts biegt man um 90° ab. Wer eine Wand (auch die eigene)
   oder den Rand berührt, scheidet aus. Wer zuletzt übrig ist, gewinnt die Runde – wer zuerst 3 Runden gewonnen hat, gewinnt das Spiel.
   Jeder meldet seine Ecken und seine Position (lc/<spieler>) und prüft selbst, ob er eine fremde Wand berührt. Der Host zählt die Runden (rd). */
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
  const HALF = 50, SPEED0 = 16, SPEEDMAX = 27, ACC = 0.35, GAP = 0.12, STEP = 0.3, RAD = 0.55, WINS = 3, COUNTDOWN = 3500;
  const DIRS = [[0, 1], [1, 0], [0, -1], [-1, 0]];                 // 0: +z, 1: +x, 2: -z, 3: -x
  const SPAWNS = [{ x: -40, z: -20, h: 1 }, { x: 40, z: 20, h: 3 }, { x: 20, z: -40, h: 0 }, { x: -20, z: 40, h: 2 }, { x: -40, z: 22, h: 1 }, { x: 40, z: -22, h: 3 }];
  const newBike = s => ({ x: s.x, z: s.z, h: s.h, al: 1, pts: [s.x, s.z], sp: SPEED0, t: 0, lastTurn: -1 });
  // dir: +1 = links, -1 = rechts (aus Sicht des Fahrers)
  function turnBike(b, dir){
    if(!b.al || b.t - b.lastTurn < GAP) return false;
    b.pts.push(+b.x.toFixed(2), +b.z.toFixed(2)); b.h = (b.h + (dir > 0 ? 1 : 3)) % 4; b.lastTurn = b.t; return true;
  }
  function segsOf(pts, hx, hz){
    const s = []; for(let i = 0; i + 3 < pts.length; i += 2) s.push({ x0: pts[i], z0: pts[i + 1], x1: pts[i + 2], z1: pts[i + 3] });
    if(pts.length >= 2) s.push({ x0: pts[pts.length - 2], z0: pts[pts.length - 1], x1: hx, z1: hz }); return s;
  }
  function distSeg(px, pz, s){
    const minx = Math.min(s.x0, s.x1), maxx = Math.max(s.x0, s.x1), minz = Math.min(s.z0, s.z1), maxz = Math.max(s.z0, s.z1);
    return Math.hypot(px - clamp(px, minx, maxx), pz - clamp(pz, minz, maxz));
  }
  // others: [{p, segs}] – Prüfung der Kopfposition gegen Wand, eigene und fremde Wände
  function hitCheck(b, others){
    if(Math.abs(b.x) >= HALF - 0.2 || Math.abs(b.z) >= HALF - 0.2) return { by: '', kind: 'wall' };
    const own = segsOf(b.pts, b.x, b.z);
    for(let i = 0; i < own.length - 2; i++) if(distSeg(b.x, b.z, own[i]) < RAD) return { by: '', kind: 'self' };
    for(const o of others) for(const s of o.segs) if(distSeg(b.x, b.z, s) < RAD) return { by: o.p, kind: 'trail' };
    return null;
  }
  // Ein Zeitschritt in kleinen Teilschritten (kein Durchtunneln). Gibt den Treffer zurück oder null.
  function stepBike(b, dt, others){
    if(!b.al) return null; b.t += dt; b.sp = Math.min(SPEEDMAX, b.sp + ACC * dt);
    let remain = b.sp * dt; const dir = DIRS[b.h];
    while(remain > 1e-6){ const st = Math.min(STEP, remain); b.x += dir[0] * st; b.z += dir[1] * st; remain -= st; const hit = hitCheck(b, others); if(hit){ b.al = 0; return hit; } }
    return null;
  }

  // ======================================================  Anzeige & Netzwerk
  const bk = { R: null, M: null, d: null, me: null, vis: {}, keys: {}, last: 0, lastSend: 0, raf: 0, bound: false, key: null, mesh: null, trails: {}, trailKey: {}, cam: null, lastHost: 0, camYaw: 0, warn: '', deathT: 0, over: false, rdKey: '' };
  const yawOf = h => [0, Math.PI / 2, Math.PI, -Math.PI / 2][h];
  function buildStatic(R){
    const g = gl3d.make, wallC = [0.2, 0.55, 0.95];
    return { ground: g.ground(R, HALF * 2 + 4, 25, [0.045, 0.06, 0.14], [0.06, 0.085, 0.18]),
      walls: g.compound(R, [['box', 0, 1.5, -HALF - 0.4, HALF * 2 + 1.6, 3, 0.8, wallC], ['box', 0, 1.5, HALF + 0.4, HALF * 2 + 1.6, 3, 0.8, wallC], ['box', -HALF - 0.4, 1.5, 0, 0.8, 3, HALF * 2, wallC], ['box', HALF + 0.4, 1.5, 0, 0.8, 3, HALF * 2, wallC]]),
      bike: Object.keys(COLS).reduce((o, p) => { const c = COLS[p], d = gl3d.shade(c, 0.6); o[p] = g.compound(R, [['box', 0, 0.55, 0, 0.9, 0.5, 2.8, c], ['box', 0, 0.95, -0.2, 0.7, 0.4, 1.2, [0.85, 0.95, 1]], ['cyl', 0, 0.45, 1.1, 0.45, 0.35, 10, [0.1, 0.1, 0.12], 'x'], ['cyl', 0, 0.45, -1.1, 0.5, 0.4, 10, [0.1, 0.1, 0.12], 'x'], ['box', 0, 0.55, -1.5, 0.5, 0.3, 0.2, [1, 0.4, 0.3]], ['box', 0, 0.28, 0, 1.1, 0.1, 3.0, d]]); return o; }, {}) };
  }
  function trailGeo(p, pts, hx, hz){
    const b = gl3d.builder(), c = COLS[p], col = [c[0] * 1.15, c[1] * 1.15, c[2] * 1.15], segs = segsOf(pts, hx, hz);
    segs.forEach(s => { const len = Math.hypot(s.x1 - s.x0, s.z1 - s.z0); if(len < 0.01) return; const horiz = Math.abs(s.x1 - s.x0) >= Math.abs(s.z1 - s.z0); gl3d.addBox(b, (s.x0 + s.x1) / 2, 1.1, (s.z0 + s.z1) / 2, horiz ? len + 0.5 : 0.5, 2.2, horiz ? 0.5 : len + 0.5, col); });
    return b.done();
  }
  function startRound(d){
    const order = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'].filter(p => d.players && d.players[p]), idx = Math.max(0, order.indexOf(bk.M.player));
    bk.me = newBike(SPAWNS[idx % 6]); bk.vis = {}; bk.cam = null; bk.camYaw = yawOf(bk.me.h); bk.dispYaw = bk.camYaw; bk.rn = d.rd.n; bk.deathT = 0; bk.dead = false; bk.over = false; bk.lastHostRound = 0;
    sendState(true);
  }
  function sendState(force){
    const me = bk.me, M = bk.M; if(!me || !M) return; const now = window.app ? app.now() : Date.now(); if(!force && now - bk.lastSend < 80) return; bk.lastSend = now;
    M.roomRef.child('lc/' + M.player).set({ pts: me.pts.slice(), x: +me.x.toFixed(2), z: +me.z.toFixed(2), h: me.h, al: me.al, rn: bk.rn, sp: +me.sp.toFixed(1), ts: now }).catch(() => {});
  }
  function othersOf(d, now){
    const out = []; Object.keys(d.lc || {}).forEach(p => { if(p === bk.M.player) return; const s = d.lc[p]; if(!s || s.rn !== bk.rn || !s.pts) return; const pts = Array.isArray(s.pts) ? s.pts : Object.keys(s.pts).map(k => s.pts[k]);
      let hx = s.x, hz = s.z; if(s.al && now - s.ts < 400){ const dir = DIRS[s.h], ex = clamp((now - s.ts) / 1000, 0, 0.35) * (s.sp || SPEED0); hx += dir[0] * ex; hz += dir[1] * ex; } out.push({ p, segs: segsOf(pts, hx, hz), pts, hx, hz, al: s.al, h: s.h }); }); return out;
  }
  function frame(ts){
    if(!bk.raf) return; const cv = $('bkGL');
    if(!cv || !document.body.contains(cv)){ bk.raf = 0; return; }
    bk.raf = requestAnimationFrame(frame);
    const d = window.td; if(!d || !bk.M || !bk.R) return;
    if(bk.R.lost){ const h = $('bkHud'), c = h.getContext('2d'); c.clearRect(0, 0, h.width, h.height); c.fillStyle = '#05060fcc'; c.fillRect(0, h.height / 2 - 30, h.width, 60); c.fillStyle = '#fff'; c.font = 'bold 18px sans-serif'; c.textAlign = 'center'; c.fillText('Grafik wird vom Gerät neu gestartet …', h.width / 2, h.height / 2 + 6); c.textAlign = 'start'; return; }
    if(bk.R.restored){ bk.R.restored = false; const nr = gl3d.create(cv); if(nr){ bk.R = nr; bk.mesh = buildStatic(nr); bk.trails = {}; bk.trailKey = {}; } }
    const app = window.app, now = app ? app.now() : Date.now(), dt = Math.min(0.05, ((ts || performance.now()) - (bk.last || ts || 0)) / 1000) || 0.016; bk.last = ts || performance.now();
    if(!d.started){ bk.me = null; bk.rn = null; bk.rdKey = ''; }
    const key = d.started && d.rd ? d.rd.m + ':' + d.rd.n : ''; if(key && key !== bk.rdKey){ bk.rdKey = key; startRound(d); }
    const over = /gewinnt/.test(d.status || ''); bk.over = over;
    if(d.started && bk.me && d.rd){
      const me = bk.me, others = othersOf(d, now), go = now >= d.rd.t0;
      if(go && me.al && !d.rd.over && !over){
        // Eingaben merken sich kurz, damit ein Abbiegen direkt nach einem anderen (Mindestabstand) nicht verloren geht
        const pend = k => bk.keys[k] && now - bk.keys[k] < 350; let turn = 0; if(pend('left')) turn = 1; else if(pend('right')) turn = -1;
        if(turn){ if(turnBike(me, turn)){ bk.keys.left = 0; bk.keys.right = 0; sendState(true); } } else { bk.keys.left = 0; bk.keys.right = 0; }
        const hit = stepBike(me, dt, others);
        if(hit){ bk.deathT = now; sendState(true); bk.M.roomRef.child('kl').push({ k: hit.by || '', v: bk.M.player, ts: now }).catch(() => {}); if(window.app && app.sfx) app.sfx('err'); }
        else sendState(false);
      } else { bk.keys.left = 0; bk.keys.right = 0; sendState(false); }      // auch im Countdown/zwischen den Runden weiter „Ich bin da“ melden
      // Host zählt die Runden
      if(bk.M.player === 'p1' && !over && now - bk.lastHost > 400){ bk.lastHost = now; hostTick(d, now); }
      draw(d, now, dt, others);
    } else draw(d, now, dt, []);
  }
  function hostTick(d, now){
    const rd = d.rd, M = bk.M, players = Object.keys(d.players || {}); if(!rd) return;
    const gap = now - (bk.lastHostRun || now); bk.lastHostRun = now;
    if(gap > 1500) return;                      // Die Seite des Hosts hat selbst gestockt (Tab im Hintergrund, Ruckler): Zustände wirken dann zu alt – diesen Moment nicht auswerten
    if(rd.over){ if(now - rd.overAt > 2600){ const w = Object.keys(rd.wins || {}).find(p => rd.wins[p] >= WINS); if(!w) M.roomRef.update({ 'rd/n': rd.n + 1, 'rd/t0': now + COUNTDOWN, 'rd/over': false, 'rd/win': '' }).catch(() => {}); } return; }
    if(now < rd.t0 + 500) return;
    const alive = [], missing = []; players.forEach(p => { const s = (d.lc || {})[p]; if(!s || s.rn !== rd.n){ missing.push(p); return; } if(s.al && now - s.ts < 6000) alive.push(p); });
    if(missing.length && now < rd.t0 + 3500) return;
    if(alive.length <= 1 && players.length >= 2){
      const win = alive[0] || '', wins = Object.assign({}, rd.wins || {}); if(win) wins[win] = (wins[win] || 0) + 1;
      const upd = { 'rd/over': true, 'rd/overAt': now, 'rd/win': win, 'rd/wins': wins };
      const champ = Object.keys(wins).find(p => wins[p] >= WINS); if(champ){ upd.status = nameOf(d, champ) + ' gewinnt!'; upd.winner = champ; } else upd.status = win ? 'Rundensieg für ' + nameOf(d, win) + ' (Runde ' + rd.n + ')' : 'Runde ' + rd.n + ': Unentschieden';   // kein „gewinnt“ – das bedeutet Spielende
      M.roomRef.update(upd).catch(() => {});
    }
  }
  function draw(d, now, dt, others){
    const R = bk.R, g = gl3d.M, hud = $('bkHud'), c = hud.getContext('2d'), W = hud.width, Hh = hud.height; c.clearRect(0, 0, W, Hh);
    const SKY = [0.02, 0.03, 0.09], me = bk.me;
    if(!(d.started && me && d.rd)){ R.setWorld({ fog: SKY, fogNear: 80, fogFar: 200 }); R.setCamera([0, 50, 70], [0, 0, 0], 60); R.begin(SKY); c.fillStyle = '#05060fb0'; c.fillRect(0, Hh / 2 - 28, W, 56); c.fillStyle = '#fff'; c.font = 'bold 22px sans-serif'; c.textAlign = 'center'; c.fillText('Warte auf den Start …', W / 2, Hh / 2 + 8); c.textAlign = 'start'; return; }
    const M = bk.mesh, mine = bk.M.player, rd = d.rd;
    // Kamera
    let ty = yawOf(me.h), dy = ty - bk.dispYaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); bk.dispYaw += dy * Math.min(1, dt * 9);
    const fx = Math.sin(bk.dispYaw), fz = Math.cos(bk.dispYaw); const cx = me.x - fx * 15, cz = me.z - fz * 15; bk.cam = bk.cam || [cx, 8, cz]; bk.cam[0] += (cx - bk.cam[0]) * Math.min(1, dt * 7); bk.cam[1] = 8 + (me.al ? 0 : 6); bk.cam[2] += (cz - bk.cam[2]) * Math.min(1, dt * 7);
    R.setWorld({ fog: SKY, fogNear: 60, fogFar: 190, light: [-0.3, -1, -0.4], amb: 0.7 }); R.setCamera(bk.cam, [me.x + fx * 10, 1.2, me.z + fz * 10], 70); R.begin(SKY);
    R.draw(M.ground, g.identity()); R.draw(M.walls, g.identity());
    // Wände aktualisieren (nur wenn verändert) und zeichnen
    const trail = (p, pts, hx, hz) => { const k = pts.length + ':' + hx.toFixed(1) + ':' + hz.toFixed(1); if(!bk.trails[p]) bk.trails[p] = R.dynMesh(15000, 24000); if(bk.trailKey[p] !== k){ bk.trailKey[p] = k; R.setMesh(bk.trails[p], trailGeo(p, pts, hx, hz)); } R.draw(bk.trails[p], g.identity()); };
    trail(mine, me.pts, me.x, me.z);
    others.forEach(o => trail(o.p, o.pts, o.hx, o.hz));
    const bike = (p, x, z, h, al) => { if(!al) return; R.draw(M.bike[p], g.trs(x, 0, z, yawOf(h))); };
    bike(mine, me.x, me.z, me.h, me.al); others.forEach(o => bike(o.p, o.hx, o.hz, o.h, o.al));
    // --- Anzeige
    const names = {}; ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'].forEach(p => { if(d.players && d.players[p]) names[p] = d.players[p]; });
    const alive = Object.keys(names).filter(p => p === mine ? me.al : others.some(o => o.p === p && o.al));
    c.font = 'bold 13px sans-serif'; Object.keys(names).forEach((p, i) => { const isAlive = alive.includes(p); c.fillStyle = '#000a'; c.fillRect(8, 8 + i * 20, 176, 18); c.fillStyle = isAlive ? CSS[p] : '#6b7396'; c.fillText((names[p] + '').slice(0, 11) + ': ' + ((rd.wins || {})[p] || 0) + ' / ' + WINS + (isAlive ? '' : ' ✕'), 14, 22 + i * 20); });
    c.fillStyle = '#000a'; c.fillRect(W / 2 - 60, 8, 120, 22); c.fillStyle = '#fff'; c.textAlign = 'center'; c.fillText('Runde ' + rd.n + '  ·  ' + Math.round(me.sp * 3.6) + ' km/h', W / 2, 24); c.textAlign = 'start';
    // Minikarte
    const mx = W - 138, my = 8, S = 126 / (HALF * 2); c.fillStyle = '#050a1a99'; c.fillRect(mx - 4, my - 4, 134, 134); c.strokeStyle = '#3d7bd6'; c.lineWidth = 2; c.strokeRect(mx, my, 126, 126);
    const drawTrail = (p, pts, hx, hz, al) => { c.strokeStyle = CSS[p]; c.lineWidth = 2; c.beginPath(); for(let i = 0; i < pts.length; i += 2){ const X = mx + (pts[i] + HALF) * S, Y = my + (HALF - pts[i + 1]) * S; i ? c.lineTo(X, Y) : c.moveTo(X, Y); } c.lineTo(mx + (hx + HALF) * S, my + (HALF - hz) * S); c.stroke(); if(al){ c.fillStyle = '#fff'; c.beginPath(); c.arc(mx + (hx + HALF) * S, my + (HALF - hz) * S, 3, 0, 7); c.fill(); } };
    others.forEach(o => drawTrail(o.p, o.pts, o.hx, o.hz, o.al)); drawTrail(mine, me.pts, me.x, me.z, me.al);
    c.textAlign = 'center'; const left = rd.t0 - now;
    if(left > 0){ c.fillStyle = '#05060f88'; c.fillRect(0, Hh / 2 - 50, W, 90); c.fillStyle = '#ffd36b'; c.font = 'bold 64px sans-serif'; c.fillText(String(Math.ceil(left / 1000)), W / 2, Hh / 2 + 22); c.font = 'bold 14px sans-serif'; c.fillStyle = '#fff'; c.fillText('Links/Rechts = abbiegen · Hinterlasse Wände, weiche den anderen aus!', W / 2, Hh / 2 + 36); }
    else if(left > -700){ c.fillStyle = '#b8f36b'; c.font = 'bold 54px sans-serif'; c.fillText('LOS!', W / 2, Hh / 2 + 12); }
    if(bk.over){ c.fillStyle = '#05060fcc'; c.fillRect(0, Hh / 2 - 34, W, 68); c.fillStyle = '#ffd36b'; c.font = 'bold 26px sans-serif'; c.fillText(d.status || 'Spiel vorbei', W / 2, Hh / 2 + 9); }
    else if(rd.over){ c.fillStyle = '#05060fb0'; c.fillRect(0, Hh / 2 - 30, W, 60); c.fillStyle = '#ffd36b'; c.font = 'bold 22px sans-serif'; c.fillText(rd.win ? (names[rd.win] || rd.win) + ' gewinnt die Runde!' : 'Unentschieden!', W / 2, Hh / 2 + 8); }
    else if(!me.al){ c.fillStyle = '#05060f99'; c.fillRect(0, Hh - 54, W, 32); c.fillStyle = '#fff'; c.font = 'bold 16px sans-serif'; c.fillText('Du bist raus – schau zu, bis die Runde endet …', W / 2, Hh - 33); }
    c.textAlign = 'start';
  }
  function bindInput(cv){
    if(bk.bound) return; bk.bound = true;
    const alive = () => !!$('bkGL');
    const kd = e => { if(!alive()){ cleanup(); return; } if(/INPUT|TEXTAREA|SELECT/.test((e.target && e.target.tagName) || '')) return; if(e.repeat) return; const tn = () => (window.app ? app.now() : Date.now()); if(['a', 'A', 'ArrowLeft', 'q', 'Q'].includes(e.key)){ bk.keys.left = tn(); e.preventDefault(); } if(['d', 'D', 'ArrowRight', 'e', 'E'].includes(e.key)){ bk.keys.right = tn(); e.preventDefault(); } };
    const cleanup = () => { document.removeEventListener('keydown', kd); bk.bound = false; };
    document.addEventListener('keydown', kd);
    let sx = null; cv.addEventListener('touchstart', e => { sx = e.touches[0].clientX; }, { passive: true });
    cv.addEventListener('touchend', e => { if(sx === null) return; const dx = e.changedTouches[0].clientX - sx; sx = null; const tn = window.app ? app.now() : Date.now(); if(Math.abs(dx) > 30) bk.keys[dx < 0 ? 'left' : 'right'] = tn; else { const r = cv.getBoundingClientRect(), x = e.changedTouches[0].clientX - r.left; bk.keys[x < r.width / 2 ? 'left' : 'right'] = tn; } }, { passive: true });
  }
  B.bkTurn = dir => { bk.keys[dir] = window.app ? app.now() : Date.now(); };

  B.bikearena = {
    resetStatus: 'Warte auf Mitspieler (2–6) – der Host startet die Arena',
    maxP: 6,
    init(){ return { started: false, turn: 'p1', rd: null, lc: null, kl: null, winner: '' }; },
    canJoin(d){ return d.started && !/gewinnt/.test(d.status || '') ? 'Die Arena läuft bereits.' : null; },
    render(d, M, og){
      let cv = $('bkGL');
      if(!cv){
        og.innerHTML = `<div style="text-align:center"><div id="bkInfo" style="margin-bottom:8px"></div>
          <div class="wrap3d" style="position:relative;display:inline-block;max-width:100%;line-height:0"><canvas id="bkGL" width="720" height="450" style="display:block;margin:0;max-width:100%;border-radius:12px;border:1px solid #2a3560;touch-action:pan-y"></canvas><canvas id="bkHud" width="720" height="450" style="position:absolute;left:0;top:0;width:100%;height:100%;margin:0;border:0;border-radius:12px;background:transparent;pointer-events:none"></canvas></div>
          <div class="row" style="justify-content:center;gap:10px;margin-top:10px"><button type="button" class="btn primary" style="min-width:140px;min-height:54px;font-size:18px" onpointerdown="boards.bkTurn('left')">⬅️ Links</button><button type="button" class="btn primary" style="min-width:140px;min-height:54px;font-size:18px" onpointerdown="boards.bkTurn('right')">Rechts ➡️</button></div>
          <div id="bkCtl" style="margin-top:10px;min-height:40px"></div>
          <div class="muted" style="font-size:12px;margin-top:6px">A/← = links abbiegen, D/→ = rechts abbiegen (am Handy: tippen oder wischen). Du fährst immer geradeaus und ziehst eine Wand hinter dir her – berühre keine Wand! Wer zuletzt übrig ist, gewinnt die Runde, drei Rundensiege gewinnen das Spiel.</div></div>`;
        cv = $('bkGL');
        try { bk.R = gl3d.create(cv); } catch(e) { bk.R = null; }
        bk.warn = bk.R ? '' : '<div style="color:#ffb347;font-size:13px;margin-bottom:6px">⚠️ Dieses Spiel braucht 3D-Grafik (WebGL), die auf diesem Gerät nicht verfügbar ist.<details style="font-size:11px;color:#aeb9e8"><summary>Diagnose anzeigen</summary><pre style="white-space:pre-wrap;text-align:left">' + esc(gl3d.diagnose()) + '</pre></details></div>';
        if(bk.R) bk.mesh = buildStatic(bk.R); bk.trails = {}; bk.trailKey = {}; bk.me = null; bk.rdKey = ''; bk.rn = null; bindInput(cv);
      }
      bk.M = M; bk.d = d;
      if(bk.R && !bk.raf) bk.raf = requestAnimationFrame(frame);
      const keys = Object.keys(d.players || {}).sort(), over = /gewinnt/.test(d.status || '');
      $('bkInfo').innerHTML = (bk.warn || '') + keys.map(p => `<span style="color:${CSS[p]};margin:0 6px">● ${esc(nameOf(d, p))}${p === M.player ? ' (du)' : ''}</span>`).join('');
      const running = d.started && !over;
      $('bkCtl').innerHTML = running ? '' : (M.player === 'p1'
        ? (keys.length >= 2 ? `<button class="btn primary" onclick="multi.po('b_bk_start')">▶ ${over ? 'Neue Arena' : 'Arena starten'} (${keys.length} Spieler)</button>` : `<div class="muted">Warte auf mindestens einen Mitspieler … Code: <b>${esc(M.roomCode)}</b></div>`)
        : '<div class="muted">Warte, bis der Host die Arena startet …</div>');
      const rs = $('rstatus'); if(rs && !(over)) rs.textContent = d.status || '';
    },
    act(act, val, M, d){
      if(act !== 'b_bk_start' || M.player !== 'p1') return;
      if((d.players ? Object.keys(d.players).length : 0) < 2) return;
      if(d.started && !/gewinnt/.test(d.status || '')) return;
      const now = window.app ? window.app.now() : Date.now();
      return M.roomRef.update({ started: true, lc: null, kl: null, winner: '', status: 'Runde 1', rd: { m: 1 + Math.floor(Math.random() * 2147483000), n: 1, t0: now + COUNTDOWN, over: false, win: '', wins: {} } });
    }
  };
  B._test4 = Object.assign(B._test4 || {}, { bikeState: () => bk, bike: { newBike, turnBike, stepBike, hitCheck, segsOf, distSeg, DIRS, SPAWNS, HALF, SPEED0, SPEEDMAX, RAD, WINS } });
})();
