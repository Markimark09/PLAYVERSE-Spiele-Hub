/* PLAYVERSE – Kart-Rennen 3D (2–6 Spieler)
   Die Strecke entsteht bei allen Spielern aus demselben Zufallswert (seed). Jeder fährt sein eigenes Kart und meldet es ~12x pro Sekunde (Pfad rc/<spieler>);
   andere Karts werden weich nachgezeichnet. 3 Runden, Boost-Felder, Minikarte. Wer zuerst die Ziellinie nach 3 Runden überfährt, gewinnt. */
(function(){
  const B = window.boards;
  if(!B || !window.gl3d) return;
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nameOf = (d, p) => (d.players && d.players[p]) || p;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const COLS = { p1: [0.25, 0.75, 1], p2: [1, 0.42, 0.65], p3: [0.7, 0.95, 0.4], p4: [1, 0.83, 0.42], p5: [0.78, 0.63, 1], p6: [1, 0.62, 0.3] };
  const CSS = { p1: '#66e3ff', p2: '#ff6fa5', p3: '#b8f36b', p4: '#ffd36b', p5: '#c9a0ff', p6: '#ff9f43' };

  // ======================================================  Strecke und Fahrphysik (rein, testbar)
  const N = 300, WIDTH = 16, LAPS = 3, VMAX = 38, ACC = 22, BRK = 40, COAST = 8, KR = 1.7;
  function rngf(seed){ let s = (seed >>> 0) || 1; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function kcTrack(seed){
    const r = rngf(seed), k1 = 2 + Math.floor(r() * 2), k2 = 3 + Math.floor(r() * 3), p1 = r() * 6.283, p2 = r() * 6.283, R0 = 100 + r() * 20, a1 = 0.10 + r() * 0.07, a2 = 0.03 + r() * 0.03;
    const pts = [];
    for(let i = 0; i < N; i++){ const th = i / N * Math.PI * 2, rad = R0 * (1 + a1 * Math.sin(k1 * th + p1) + a2 * Math.sin(k2 * th + p2)); pts.push({ x: Math.cos(th) * rad, z: Math.sin(th) * rad }); }
    const tan = [], nor = [];
    for(let i = 0; i < N; i++){ const a = pts[(i + N - 1) % N], b = pts[(i + 1) % N]; let tx = b.x - a.x, tz = b.z - a.z; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l; tan.push({ x: tx, z: tz }); nor.push({ x: -tz, z: tx }); }
    const pads = [Math.floor(N * 0.25), Math.floor(N * 0.62)].map(i => i + Math.floor(r() * 10));
    return { pts, tan, nor, seed, pads, width: WIDTH };
  }
  const heading = t => Math.atan2(t.x, t.z);                       // Richtung (sin a, cos a) = (x, z)
  // Nächster Streckenpunkt (Suche rund um den letzten Index) + seitlicher Abstand (links positiv)
  function kcNearest(tr, x, z, hint){
    let best = hint, bd = 1e18;
    const lo = hint === undefined ? 0 : -30, hi = hint === undefined ? N - 1 : 30;
    for(let o = lo; o <= hi; o++){ const i = hint === undefined ? o : (hint + o + N) % N, dx = tr.pts[i].x - x, dz = tr.pts[i].z - z, d = dx * dx + dz * dz; if(d < bd){ bd = d; best = i; } }
    const dx = x - tr.pts[best].x, dz = z - tr.pts[best].z;
    return { i: best, lat: dx * tr.nor[best].x + dz * tr.nor[best].z, dist: Math.sqrt(bd) };
  }
  function kcGrid(tr, slot){
    const row = Math.floor(slot / 2), side = (slot % 2 ? 1 : -1) * 3.6, back = 7 + row * 7;
    let i0 = 0, acc = 0;                                                      // so viele Streckenpunkte zurückgehen, bis die Strecke 'back' Einheiten lang ist
    while(acc < back && i0 > -N / 2){ const a = tr.pts[((i0 % N) + N) % N], b = tr.pts[(((i0 - 1) % N) + N) % N]; acc += Math.hypot(a.x - b.x, a.z - b.z); i0--; }
    const ii = ((i0 % N) + N) % N, t = tr.tan[ii], n = tr.nor[ii], k = newKart(tr.pts[ii].x + n.x * side, tr.pts[ii].z + n.z * side, heading(t), ii);
    k.prog = k.maxProg = i0;                                                  // negativ = noch vor der Startlinie
    return k;
  }
  function newKart(x, z, a, i){ return { x, z, a, v: 0, i, lap: 0, prog: 0, maxProg: 0, fin: 0, bst: 0, lat: 0, hit: 0 }; }
  // Ein Zeitschritt. inp: {gas, brake, steer(+1 links, -1 rechts)}; others: [{x,z}]; elapsed: Millisekunden seit Rennstart (für die Zielzeit)
  function kcStep(k, inp, dt, tr, others, elapsed){
    if(k.fin){ k.v = Math.max(0, k.v - 14 * dt); }
    const ne = kcNearest(tr, k.x, k.z, k.i), off = Math.abs(ne.lat) > WIDTH / 2;
    let vmax = VMAX * (k.bst > 0 ? 1.35 : 1) * (off ? 0.45 : 1);
    if(!k.fin){
      if(inp.brake) k.v -= BRK * dt; else if(inp.gas) k.v += ACC * (k.bst > 0 ? 1.8 : 1) * dt; else k.v -= COAST * dt;
    }
    if(k.v > vmax) k.v = Math.max(vmax, k.v - (off ? 45 : 30) * dt);
    k.v = clamp(k.v, -9, VMAX * 1.4);
    k.a += (inp.steer || 0) * 1.9 * clamp(Math.abs(k.v) / 12, 0, 1) * Math.sign(k.v || 1) * dt;
    k.x += Math.sin(k.a) * k.v * dt; k.z += Math.cos(k.a) * k.v * dt;
    // Leitplanke
    const n2 = kcNearest(tr, k.x, k.z, ne.i), lim = WIDTH / 2 + 6;
    if(Math.abs(n2.lat) > lim){ const s = Math.sign(n2.lat), push = Math.abs(n2.lat) - lim; k.x -= tr.nor[n2.i].x * s * push; k.z -= tr.nor[n2.i].z * s * push; k.v *= 0.6; k.hit = 0.25; }
    // Boost-Felder
    if(tr.pads.some(pi => { const dx = tr.pts[pi].x - k.x, dz = tr.pts[pi].z - k.z; return dx * dx + dz * dz < 30; })) k.bst = 1.3;
    if(k.bst > 0) k.bst -= dt; if(k.hit > 0) k.hit -= dt;
    // Kart-Kart-Kontakt: nur den eigenen Wagen wegschieben
    (others || []).forEach(o => { const dx = k.x - o.x, dz = k.z - o.z, d = Math.hypot(dx, dz); if(d < KR * 2 && d > 1e-6){ k.x = o.x + dx / d * KR * 2; k.z = o.z + dz / d * KR * 2; k.v *= 0.97; } });
    // Rundenzählung über den zurückgelegten Weg entlang der Strecke: Hin-und-her-Rollen oder Rückwärtsfahren bringt nichts,
    // die Startlinie vor dem Rennen zählt nicht als Runde.
    const nn = kcNearest(tr, k.x, k.z, ne.i); let dl = nn.i - k.i; if(dl > N / 2) dl -= N; else if(dl < -N / 2) dl += N;
    k.i = nn.i; k.lat = nn.lat; k.prog += dl;
    if(k.prog > k.maxProg) k.maxProg = k.prog;
    k.lap = clamp(Math.floor(k.maxProg / N), 0, LAPS);
    if(!k.fin && k.maxProg >= LAPS * N) k.fin = Math.max(1, Math.round(elapsed || 1));
    return k;
  }
  const progOf = k => (k.fin ? 1e7 - k.fin : (k.maxProg !== undefined ? k.maxProg : k.lap * N + k.i));
  // Reihenfolge: Ziel erreicht (nach Zeit), sonst nach Fortschritt
  function kcRank(list){ return list.slice().sort((a, b) => (b.fin ? 1 : 0) - (a.fin ? 1 : 0) || (a.fin && b.fin ? a.fin - b.fin : progOf(b) - progOf(a))); }

  // ======================================================  Anzeige & Netzwerk
  const kc = { R: null, M: null, d: null, tr: null, seed: null, mesh: null, me: null, vis: {}, keys: {}, last: 0, lastSend: 0, raf: 0, cam: null, autoGas: true, bound: false, lastWin: 0 };
  function build(R, tr){
    const g = gl3d.make, b = gl3d.builder(), up = [0, 1, 0], road = [[0.3, 0.32, 0.38], [0.36, 0.38, 0.45]];
    const quad = (a, bb, c, dd, col, y) => { b.quad(b.v([a.x, y, a.z], up, col), b.v([bb.x, y, bb.z], up, col), b.v([c.x, y, c.z], up, col), b.v([dd.x, y, dd.z], up, col)); };
    const edge = (i, off) => ({ x: tr.pts[i % N].x + tr.nor[i % N].x * off, z: tr.pts[i % N].z + tr.nor[i % N].z * off });
    for(let i = 0; i < N; i++){
      const j = i + 1, W = WIDTH / 2, col = road[Math.floor(i / 3) % 2];
      quad(edge(i, W), edge(i, -W), edge(j, -W), edge(j, W), col, 0.04);
      const cc = Math.floor(i / 2) % 2 ? [0.95, 0.95, 0.95] : [0.9, 0.2, 0.25];
      quad(edge(i, W + 1.4), edge(i, W), edge(j, W), edge(j, W + 1.4), cc, 0.05);
      quad(edge(i, -W), edge(i, -W - 1.4), edge(j, -W - 1.4), edge(j, -W), cc, 0.05);
      if(i % 6 < 3){ const lc = [0.9, 0.9, 0.7]; quad(edge(i, 0.25), edge(i, -0.25), edge(j, -0.25), edge(j, 0.25), lc, 0.06); }
    }
    for(let k = 0; k < 16; k++){ const c = k % 2 ? [0.1, 0.1, 0.1] : [0.95, 0.95, 0.95], o = -WIDTH / 2 + k * (WIDTH / 16); for(let r = 0; r < 2; r++){ const cc2 = (k + r) % 2 ? [0.1, 0.1, 0.1] : [0.95, 0.95, 0.95]; quad(edge(r, o + WIDTH / 16), edge(r, o), edge(r + 1, o), edge(r + 1, o + WIDTH / 16), cc2, 0.07); } }
    tr.pads.forEach(pi => { for(let i = 0; i < 6; i++){ const yel = i % 2 ? [1, 0.85, 0.2] : [1, 0.55, 0.1]; quad(edge(pi + i, 3.4), edge(pi + i, -3.4), edge(pi + i + 1, -3.4), edge(pi + i + 1, 3.4), yel, 0.08); } });
    const M = { road: R.mesh(b.done()) };
    // Leitplanken-Pfosten und Bäume
    const posts = [], r = rngf(tr.seed + 77), trees = [];
    for(let i = 0; i < N; i += 3){ [1, -1].forEach(s => { const e = edge(i, s * (WIDTH / 2 + 6)); posts.push(['box', e.x, 0.6, e.z, 0.6, 1.2, 0.6, i % 6 ? [0.85, 0.85, 0.9] : [0.9, 0.25, 0.3]]); }); }
    M.posts = g.compound(R, posts);
    for(let t = 0; t < 70; t++){
      const i = Math.floor(r() * N), side = r() < 0.5 ? 1 : -1, off = side * (WIDTH / 2 + 14 + r() * 40), e = edge(i, off);
      let ok = true; for(let q = 0; q < N; q += 2){ if(Math.hypot(tr.pts[q].x - e.x, tr.pts[q].z - e.z) < WIDTH / 2 + 12){ ok = false; break; } } if(!ok) continue;
      const h = 3 + r() * 3; trees.push(['cyl', e.x, h * 0.25, e.z, 0.45, h * 0.5, 6, [0.45, 0.3, 0.15]], ['cone', e.x, h * 0.4, e.z, 2.1 + r(), h, 8, [0.15 + r() * 0.1, 0.5 + r() * 0.15, 0.22]]);
    }
    M.trees = g.compound(R, trees);
    M.ground = g.ground(R, 600, 30, [0.26, 0.5, 0.28], [0.3, 0.56, 0.32]);
    // Torbogen an der Ziellinie
    const s0 = edge(0, WIDTH / 2 + 2.5), s1 = edge(0, -WIDTH / 2 - 2.5);
    M.gate = g.compound(R, [['box', s0.x, 3, s0.z, 1, 6, 1, [0.9, 0.9, 0.95]], ['box', s1.x, 3, s1.z, 1, 6, 1, [0.9, 0.9, 0.95]], ['box', (s0.x + s1.x) / 2, 6.2, (s0.z + s1.z) / 2, Math.hypot(s0.x - s1.x, s0.z - s1.z), 1.4, 1, [0.9, 0.2, 0.3]]]);
    M.gateAng = Math.atan2(tr.tan[0].x, tr.tan[0].z);
    M.kart = {}; Object.keys(COLS).forEach(p => { const c = COLS[p]; M.kart[p] = g.compound(R, [['box', 0, 0.55, 0, 1.9, 0.55, 3.5, c], ['box', 0, 1.0, -0.2, 1.2, 0.5, 1.4, gl3d.shade(c, 0.75)], ['box', 0, 1.15, -1.55, 2.0, 0.12, 0.7, gl3d.shade(c, 0.6)],
      ['cyl', -1.05, 0.38, 1.15, 0.38, 0.4, 10, [0.12, 0.12, 0.14], 'x'], ['cyl', 1.05, 0.38, 1.15, 0.38, 0.4, 10, [0.12, 0.12, 0.14], 'x'], ['cyl', -1.05, 0.4, -1.15, 0.42, 0.45, 10, [0.12, 0.12, 0.14], 'x'], ['cyl', 1.05, 0.4, -1.15, 0.42, 0.45, 10, [0.12, 0.12, 0.14], 'x'], ['sphere', 0, 1.5, -0.2, 0.34, 8, [1, 0.85, 0.7]]]); });
    return M;
  }
  function setupRace(d){
    kc.seed = d.seed; kc.tr = kcTrack(d.seed); kc.mesh = kc.R ? build(kc.R, kc.tr) : null;
    const order = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'].filter(p => d.players && d.players[p]), slot = Math.max(0, order.indexOf(kc.M.player));
    kc.me = kcGrid(kc.tr, slot); kc.vis = {}; kc.cam = null; kc.t0 = Number(d.t0) || 0; kc.over = false;
  }
  function frame(ts){
    if(!kc.raf) return; const cv = $('kcGL');
    if(!cv || !document.body.contains(cv)){ kc.raf = 0; return; }
    kc.raf = requestAnimationFrame(frame);
    const d = window.td; if(!d || !kc.M) return;
    if(kc.R && kc.R.lost){ const h = $('kcHud'), c = h.getContext('2d'); c.clearRect(0, 0, h.width, h.height); c.fillStyle = '#05060fcc'; c.fillRect(0, h.height / 2 - 30, h.width, 60); c.fillStyle = '#fff'; c.font = 'bold 18px sans-serif'; c.textAlign = 'center'; c.fillText('Grafik wird vom Gerät neu gestartet …', h.width / 2, h.height / 2 + 6); c.textAlign = 'start'; return; }
    if(kc.R && kc.R.restored){ kc.R.restored = false; const nr = gl3d.create($('kcGL')); if(nr){ kc.R = nr; if(kc.tr) kc.mesh = build(nr, kc.tr); } else { kc.R = null; kc.mesh = null; } }
    if(!d.started && kc.tr){ kc.tr = null; kc.seed = null; kc.me = null; kc.cam = null; kc.over = false; }
    if(d.started && d.seed && kc.seed !== d.seed) setupRace(d);
    const app = window.app, now = app ? app.now() : Date.now(), dt = Math.min(0.05, ((ts || performance.now()) - (kc.last || ts || 0)) / 1000) || 0.016; kc.last = ts || performance.now();
    if(d.started && kc.tr && kc.me){
      const me = kc.me, over = /gewinnt/.test(d.status || ''), go = now >= kc.t0;
      Object.keys(d.rc || {}).forEach(p => {
        if(p === kc.M.player) return; const s = d.rc[p]; if(!s || now - Number(s.ts) > 6000) { delete kc.vis[p]; return; }
        const v = kc.vis[p] || (kc.vis[p] = { x: s.x, z: s.z, a: s.a }); v.tx = s.x; v.tz = s.z; v.ta = s.a; v.v = s.v; v.lap = s.lap; v.i = s.i; v.fin = s.fin; v.pg = s.pg;
      });
      Object.keys(kc.vis).forEach(p => { if(!d.rc || !d.rc[p]) delete kc.vis[p]; });
      Object.keys(kc.vis).forEach(p => { const v = kc.vis[p], k = Math.min(1, dt * 12); v.x += (v.tx - v.x) * k; v.z += (v.tz - v.z) * k; let da = v.ta - v.a; da = Math.atan2(Math.sin(da), Math.cos(da)); v.a += da * k; });
      if(go){
        const kk = kc.keys, inp = { gas: kk.gas || (kc.autoGas && !kk.brake), brake: kk.brake, steer: (kk.left ? 1 : 0) - (kk.right ? 1 : 0) };
        kcStep(me, inp, dt, kc.tr, Object.keys(kc.vis).map(p => kc.vis[p]), now - kc.t0);
      }
      if(now - kc.lastSend > 80){ kc.lastSend = now; kc.M.roomRef.child('rc/' + kc.M.player).set({ x: +me.x.toFixed(2), z: +me.z.toFixed(2), a: +me.a.toFixed(3), v: +me.v.toFixed(1), lap: me.lap, i: me.i, pg: Math.round(me.maxProg), fin: me.fin, ts: now }).catch(() => {}); }
      if(kc.M.player === 'p1' && !over && now - kc.lastWin > 400){
        kc.lastWin = now; const fins = Object.keys(d.rc || {}).filter(p => d.rc[p] && d.rc[p].fin).sort((a, b) => d.rc[a].fin - d.rc[b].fin);
        if(fins.length) kc.M.roomRef.update({ status: nameOf(d, fins[0]) + ' gewinnt!', winner: fins[0] }).catch(() => {});
      }
      kc.over = over;
    }
    draw(d, now);
  }
  // gemeinsame Anzeige (Platz, Runde, Tempo, Minikarte, Countdown, Ziel) – für 3D- und 2D-Ansicht
  function hudBase(c, hud, d, now, me, tr, f, mine){
    // --- HUD
    const all = [{ p: mine, k: me }].concat(Object.keys(kc.vis).map(p => ({ p, k: { lap: kc.vis[p].lap || 0, i: kc.vis[p].i || 0, maxProg: kc.vis[p].pg, fin: kc.vis[p].fin || 0 } })));
    const rank = kcRank(all.map(o => Object.assign({ p: o.p }, o.k))), pos = rank.findIndex(o => o.p === mine) + 1;
    c.fillStyle = '#000a'; c.fillRect(8, 8, 150, 62); c.fillStyle = '#fff'; c.font = 'bold 22px sans-serif'; c.fillText(pos + '. / ' + all.length, 16, 34); c.font = 'bold 13px sans-serif'; c.fillText('Runde ' + Math.min(LAPS, me.lap + 1) + ' / ' + LAPS, 16, 56);
    c.fillStyle = '#000a'; c.fillRect(8, hud.height - 40, 130, 32); c.fillStyle = me.bst > 0 ? '#ffd36b' : '#fff'; c.font = 'bold 18px monospace'; c.fillText(Math.round(Math.abs(me.v) * 4.5) + ' km/h', 16, hud.height - 17);
    // Minikarte
    const mx = hud.width - 126, my = 8, S = 0.34; c.fillStyle = '#000a'; c.fillRect(mx - 4, my - 4, 126, 126); c.strokeStyle = '#8890b8'; c.lineWidth = 3; c.beginPath(); tr.pts.forEach((q, i) => { const X = mx + 59 + q.x * S * 0.5, Y = my + 59 + q.z * S * 0.5; i ? c.lineTo(X, Y) : c.moveTo(X, Y); }); c.closePath(); c.stroke();
    const dot = (x, z, col, r) => { c.fillStyle = col; c.beginPath(); c.arc(mx + 59 + x * S * 0.5, my + 59 + z * S * 0.5, r, 0, 7); c.fill(); };
    Object.keys(kc.vis).forEach(p => dot(kc.vis[p].x, kc.vis[p].z, CSS[p], 3)); dot(me.x, me.z, CSS[mine], 4.5);
    c.textAlign = 'center';
    const left = kc.t0 - now;
    if(left > 0){ c.fillStyle = '#05060f88'; c.fillRect(0, hud.height / 2 - 50, hud.width, 90); c.fillStyle = '#ffd36b'; c.font = 'bold 64px sans-serif'; c.fillText(String(Math.ceil(left / 1000)), hud.width / 2, hud.height / 2 + 22); }
    else if(left > -900){ c.fillStyle = '#b8f36b'; c.font = 'bold 56px sans-serif'; c.fillText('LOS!', hud.width / 2, hud.height / 2 + 12); }
    const tdot = tr.tan[me.i].x * f[0] + tr.tan[me.i].z * f[1]; if(left <= 0 && tdot < -0.3 && me.v > 4 && !me.fin){ c.fillStyle = '#ff5d73'; c.font = 'bold 24px sans-serif'; c.fillText('⚠ FALSCHE RICHTUNG', hud.width / 2, 110); }
    if(me.fin){ c.fillStyle = '#05060fcc'; c.fillRect(0, hud.height / 2 - 40, hud.width, 80); c.fillStyle = '#ffd36b'; c.font = 'bold 26px sans-serif'; c.fillText('Ziel! ' + pos + '. Platz · ' + (me.fin / 1000).toFixed(2) + ' s', hud.width / 2, hud.height / 2 + 9); }
    else if(kc.over){ c.fillStyle = '#05060fb0'; c.fillRect(0, hud.height / 2 - 34, hud.width, 68); c.fillStyle = '#ffd36b'; c.font = 'bold 24px sans-serif'; c.fillText(d.status || '', hud.width / 2, hud.height / 2 + 9); }
    c.textAlign = 'start';
  }
  // Einfache 2D-Ansicht von oben (mit dem eigenen Kart in der Mitte), wenn das Gerät kein WebGL kann
  function drawFlat(d, now){
    const hud = $('kcHud'), c = hud.getContext('2d'), W = hud.width, H = hud.height; c.clearRect(0, 0, W, H);
    c.fillStyle = '#1d4a2b'; c.fillRect(0, 0, W, H);
    if(!(d.started && kc.tr && kc.me)){ c.fillStyle = '#05060fb0'; c.fillRect(0, H / 2 - 28, W, 56); c.fillStyle = '#fff'; c.font = 'bold 22px sans-serif'; c.textAlign = 'center'; c.fillText('Warte auf den Start …', W / 2, H / 2 + 8); c.textAlign = 'start'; return; }
    const me = kc.me, tr = kc.tr, S = 3.4, X = x => W / 2 + (x - me.x) * S, Y = z => H / 2 - (z - me.z) * S, mine = kc.M.player, f = [Math.sin(me.a), Math.cos(me.a)];
    const path = () => { c.beginPath(); tr.pts.forEach((q, i) => { i ? c.lineTo(X(q.x), Y(q.z)) : c.moveTo(X(q.x), Y(q.z)); }); c.closePath(); };
    c.lineJoin = 'round'; path(); c.lineWidth = (WIDTH + 3.2) * S; c.strokeStyle = '#e8e8ee'; c.stroke(); path(); c.lineWidth = WIDTH * S; c.strokeStyle = '#3c4157'; c.stroke();
    path(); c.lineWidth = 2; c.setLineDash([14, 16]); c.strokeStyle = '#e8e0b0'; c.stroke(); c.setLineDash([]);
    tr.pads.forEach(pi => { const q = tr.pts[pi]; c.fillStyle = '#ffd42a'; c.beginPath(); c.arc(X(q.x), Y(q.z), 6 * S, 0, 7); c.fill(); });
    const s0 = tr.pts[0], n0 = tr.nor[0]; c.strokeStyle = '#fff'; c.lineWidth = 6; c.setLineDash([8, 8]); c.beginPath(); c.moveTo(X(s0.x + n0.x * WIDTH / 2), Y(s0.z + n0.z * WIDTH / 2)); c.lineTo(X(s0.x - n0.x * WIDTH / 2), Y(s0.z - n0.z * WIDTH / 2)); c.stroke(); c.setLineDash([]);
    const names = {}; ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'].forEach(p => { if(d.players && d.players[p]) names[p] = d.players[p]; });
    const kart = (p, x, z, a, mark) => { c.save(); c.translate(X(x), Y(z)); c.rotate(a); c.fillStyle = CSS[p]; c.fillRect(-1.1 * S, -2 * S, 2.2 * S, 4 * S); c.fillStyle = '#111'; c.fillRect(-1.4 * S, -1.6 * S, 0.5 * S, 1.2 * S); c.fillRect(0.9 * S, -1.6 * S, 0.5 * S, 1.2 * S); c.fillRect(-1.4 * S, 0.8 * S, 0.5 * S, 1.2 * S); c.fillRect(0.9 * S, 0.8 * S, 0.5 * S, 1.2 * S); c.restore(); if(!mark){ c.fillStyle = CSS[p]; c.font = 'bold 11px sans-serif'; c.textAlign = 'center'; c.fillText(names[p] || p, X(x), Y(z) - 3 * S); c.textAlign = 'start'; } };
    Object.keys(kc.vis).forEach(p => kart(p, kc.vis[p].x, kc.vis[p].z, kc.vis[p].a, false)); kart(mine, me.x, me.z, me.a, true);
    hudBase(c, hud, d, now, me, tr, f, mine);
  }
  function draw(d, now){
    if(!kc.R){ drawFlat(d, now); return; }
    const R = kc.R, g = gl3d.M, hud = $('kcHud'), c = hud.getContext('2d'); c.clearRect(0, 0, hud.width, hud.height);
    if(!(d.started && kc.tr && kc.me)){ R.setWorld({ fog: [0.55, 0.78, 0.96] }); R.setCamera([0, 60, 80], [0, 0, 0], 55); R.begin(); c.fillStyle = '#05060fb0'; c.fillRect(0, hud.height / 2 - 28, hud.width, 56); c.fillStyle = '#fff'; c.font = 'bold 22px sans-serif'; c.textAlign = 'center'; c.fillText('Warte auf den Start …', hud.width / 2, hud.height / 2 + 8); c.textAlign = 'start'; return; }
    const me = kc.me, tr = kc.tr, M = kc.mesh, f = [Math.sin(me.a), Math.cos(me.a)];
    const cam = [me.x - f[0] * 11, 5.2 + me.v * 0.02, me.z - f[1] * 11]; kc.cam = kc.cam || cam.slice(); for(let i = 0; i < 3; i++) kc.cam[i] += (cam[i] - kc.cam[i]) * 0.18;
    R.setWorld({ fog: [0.62, 0.8, 0.96], fogNear: 90, fogFar: 260 }); R.setCamera(kc.cam, [me.x + f[0] * 8, 1.5, me.z + f[1] * 8], 66 + clamp(me.v / VMAX, 0, 1.4) * 8); R.begin();
    R.draw(M.ground, g.trs(0, -0.05, 0, 0)); R.draw(M.road, g.identity()); R.draw(M.posts, g.identity()); R.draw(M.trees, g.identity()); R.draw(M.gate, g.identity());
    const names = {}; ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'].forEach(p => { if(d.players && d.players[p]) names[p] = d.players[p]; });
    const mine = kc.M.player;
    R.draw(M.kart[mine], g.trs(me.x, 0, me.z, me.a, 1, me.hit > 0 ? 0.08 : 0), me.bst > 0 ? [1.5, 1.4, 1] : [1, 1, 1]);
    Object.keys(kc.vis).forEach(p => { const v = kc.vis[p]; R.draw(M.kart[p], g.trs(v.x, 0, v.z, v.a)); const q = R.project([v.x, 2.8, v.z]); if(q.ok && q.w < 90){ c.fillStyle = CSS[p]; c.font = 'bold 11px sans-serif'; c.textAlign = 'center'; c.fillText(names[p] || p, q.x, q.y); c.textAlign = 'start'; } });
    hudBase(c, hud, d, now, me, tr, f, mine);
  }
  function bindInput(){
    if(kc.bound) return; kc.bound = true;
    const map = { ArrowUp: 'gas', w: 'gas', W: 'gas', ArrowDown: 'brake', s: 'brake', S: 'brake', ArrowLeft: 'left', a: 'left', A: 'left', ArrowRight: 'right', d: 'right', D: 'right', ' ': 'brake' };
    const kd = e => { if(!$('kcGL')){ document.removeEventListener('keydown', kd); document.removeEventListener('keyup', ku); kc.bound = false; return; } const k = map[e.key]; if(k){ kc.keys[k] = true; e.preventDefault(); } };
    const ku = e => { const k = map[e.key]; if(k) kc.keys[k] = false; };
    document.addEventListener('keydown', kd); document.addEventListener('keyup', ku);
  }
  B.kcKey = (k, v) => { kc.keys[k] = !!v; };
  B.kcAuto = () => { kc.autoGas = !kc.autoGas; const b = $('kcAuto'); if(b) b.textContent = kc.autoGas ? '⚙️ Auto-Gas: an' : '⚙️ Auto-Gas: aus'; };

  B.kartrace = {
    resetStatus: 'Warte auf Mitspieler (2–6) – der Host startet das Rennen',
    maxP: 6,
    init(){ return { started: false, turn: 'p1', seed: 0, t0: 0, rc: null, winner: '' }; },
    canJoin(d){ return d.started && !/gewinnt/.test(d.status || '') ? 'Das Rennen läuft bereits.' : null; },
    render(d, M, og){
      let cv = $('kcGL');
      if(!cv){
        og.innerHTML = `<div style="text-align:center"><div id="kcInfo" style="margin-bottom:8px"></div>
          <div class="wrap3d" style="position:relative;display:inline-block;max-width:100%;line-height:0"><canvas id="kcGL" width="640" height="400" style="display:block;margin:0;max-width:100%;border-radius:12px;border:1px solid #2a3560;touch-action:none"></canvas><canvas id="kcHud" width="640" height="400" style="position:absolute;left:0;top:0;width:100%;height:100%;margin:0;border:0;border-radius:12px;background:transparent;pointer-events:none"></canvas></div>
          <div class="row" style="justify-content:center;gap:6px;margin-top:8px;flex-wrap:wrap">
            ${[['left', '⬅️ Links'], ['gas', '⬆️ Gas'], ['brake', '⬇️ Bremse'], ['right', 'Rechts ➡️']].map(([k, l]) => `<button type="button" class="btn" onpointerdown="boards.kcKey('${k}',true)" onpointerup="boards.kcKey('${k}',false)" onpointerleave="boards.kcKey('${k}',false)">${l}</button>`).join('')}
            <button type="button" class="btn" id="kcAuto" onclick="boards.kcAuto()">⚙️ Auto-Gas: an</button></div>
          <div id="kcCtl" style="margin-top:10px;min-height:40px"></div>
          <div class="muted" style="font-size:12px;margin-top:6px">←/→ (A/D) lenken, ↑/W Gas, ↓/S Bremse. Gelbe Felder geben Boost, neben der Straße bremst das Gras. ${LAPS} Runden – wer zuerst im Ziel ist, gewinnt!</div></div>`;
        cv = $('kcGL');
        try { kc.R = gl3d.create(cv); } catch(e) { kc.R = null; console.warn('[PLAYVERSE] WebGL:', e); }
        kc.warn = kc.R ? '' : '<div style="color:#ffb347;font-size:13px;margin-bottom:6px">⚠️ 3D-Grafik (WebGL) ist auf diesem Gerät nicht verfügbar – du fährst in der einfachen 2D-Ansicht von oben.<details style="font-size:11px;color:#aeb9e8"><summary>Diagnose anzeigen</summary><pre style="white-space:pre-wrap;text-align:left">' + esc(gl3d.diagnose()) + '</pre></details></div>';
        kc.seed = null; kc.tr = null; kc.me = null; kc.cam = null; kc.autoGas = true;
      }
      kc.M = M; kc.d = d; bindInput();
      if(!kc.raf) kc.raf = requestAnimationFrame(frame);
      const keys = Object.keys(d.players || {}).sort(), over = /gewinnt/.test(d.status || '');
      $('kcInfo').innerHTML = (kc.warn || '') + keys.map(p => `<span style="color:${CSS[p]};margin:0 6px">● ${esc(nameOf(d, p))}${p === M.player ? ' (du)' : ''}</span>`).join('');
      const running = d.started && !over;
      $('kcCtl').innerHTML = running ? '' : (M.player === 'p1'
        ? (keys.length >= 2 ? `<button class="btn primary" onclick="multi.po('b_kart_start')">▶ ${over ? 'Neues Rennen' : 'Rennen starten'} (${keys.length} Spieler)</button>` : `<div class="muted">Warte auf mindestens einen Mitspieler … Code: <b>${esc(M.roomCode)}</b></div>`)
        : '<div class="muted">Warte, bis der Host das Rennen startet …</div>');
      const rs = $('rstatus'); if(rs && !over) rs.textContent = d.status || '';
    },
    act(act, val, M, d){
      if(act !== 'b_kart_start' || M.player !== 'p1') return;
      if((d.players ? Object.keys(d.players).length : 0) < 2) return;
      if(d.started && !/gewinnt/.test(d.status || '')) return;
      const now = window.app ? window.app.now() : Date.now();
      return M.roomRef.update({ started: true, seed: 1 + Math.floor(Math.random() * 2147483000), t0: now + 4500, rc: null, winner: '', status: 'Rennen läuft' });
    }
  };
  B._test4 = Object.assign(B._test4 || {}, { kartState: () => kc, kart: { kcTrack, kcNearest, kcGrid, kcStep, kcRank, newKart, N, WIDTH, LAPS, VMAX, rngf } });
})();
