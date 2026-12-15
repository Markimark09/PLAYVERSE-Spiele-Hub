/* PLAYVERSE – Panzer-Arena 3D (2–6 Spieler)
   Jeder Spieler steuert seinen eigenen Panzer und meldet ihn ~12x pro Sekunde (Pfad tk/<spieler>). Schüsse sind Ereignisse (sh/<id>) und werden
   bei allen Spielern aus Startpunkt, Richtung und Zeit gleich berechnet. Getroffene melden den Treffer selbst (ht/<id>) und Abschüsse (kl/<id>).
   Die Arena (Hindernisse) entsteht bei allen aus demselben Zufallswert (seed). Wer zuerst 8 Abschüsse hat, gewinnt. */
(function(){
  const B = window.boards;
  if(!B || !window.gl3d) return;
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nameOf = (d, p) => (d.players && d.players[p]) || p;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const COLS = { p1: [0.25, 0.75, 1], p2: [1, 0.42, 0.65], p3: [0.7, 0.95, 0.4], p4: [1, 0.83, 0.42], p5: [0.78, 0.63, 1], p6: [1, 0.62, 0.3] };
  const CSS = { p1: '#66e3ff', p2: '#ff6fa5', p3: '#b8f36b', p4: '#ffd36b', p5: '#c9a0ff', p6: '#ff9f43' };

  // ======================================================  Spielregeln (rein, testbar)
  const HALF = 40, TR = 1.5, HP = 100, DMG = 25, KILL_LIMIT = 8, SPEED = 9, BACK = 5, TURN = 2.2, TT = 2.8, CD = 0.7, SHOT_V = 38, SHOT_MAX = 1700, RESPAWN = 3000, INV = 1500;
  function rngf(seed){ let s = (seed >>> 0) || 1; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function arenaGen(seed){
    const r = rngf(seed), spawns = [];
    for(let k = 0; k < 6; k++){ const ang = k * Math.PI / 3 + 0.3, x = Math.sin(ang) * 31, z = Math.cos(ang) * 31; spawns.push({ x, z, a: Math.atan2(-x, -z) }); }
    const obs = [];
    for(let tries = 0; tries < 400 && obs.length < 16; tries++){
      const hx = 1.5 + r() * 3, hz = 1.5 + r() * 3, x = (r() * 2 - 1) * 33, z = (r() * 2 - 1) * 33;
      if(spawns.some(s => Math.hypot(s.x - x, s.z - z) < 9 + Math.max(hx, hz))) continue;
      if(Math.hypot(x, z) < 5 + Math.max(hx, hz) && obs.length > 0 && r() < 0.5) continue;
      if(obs.some(o => Math.abs(o.x - x) < o.hx + hx + 4 && Math.abs(o.z - z) < o.hz + hz + 4)) continue;
      obs.push({ x, z, hx, hz, h: 2 + r() * 3, c: r() });
    }
    return { obs, spawns, seed };
  }
  // Kreis (Mitte p, Radius rad) aus Hindernissen und Arenawänden herausschieben
  function pushOut(p, rad, arena){
    for(const o of arena.obs){
      const cx = clamp(p.x, o.x - o.hx, o.x + o.hx), cz = clamp(p.z, o.z - o.hz, o.z + o.hz); let dx = p.x - cx, dz = p.z - cz, dist = Math.hypot(dx, dz);
      if(dist < rad){
        if(dist < 1e-6){ const l = p.x - (o.x - o.hx), rr = (o.x + o.hx) - p.x, t = p.z - (o.z - o.hz), b = (o.z + o.hz) - p.z, m = Math.min(l, rr, t, b); if(m === l) p.x = o.x - o.hx - rad; else if(m === rr) p.x = o.x + o.hx + rad; else if(m === t) p.z = o.z - o.hz - rad; else p.z = o.z + o.hz + rad; }
        else { p.x = cx + dx / dist * rad; p.z = cz + dz / dist * rad; }
      }
    }
    p.x = clamp(p.x, -HALF + rad, HALF - rad); p.z = clamp(p.z, -HALF + rad, HALF - rad);
  }
  const inObs = (x, z, arena) => Math.abs(x) > HALF || Math.abs(z) > HALF || arena.obs.some(o => Math.abs(x - o.x) < o.hx && Math.abs(z - o.z) < o.hz);
  function newTank(sp){ return { x: sp.x, z: sp.z, a: sp.a, t: 0, hp: HP, al: 1, cd: 0, inv: INV / 1000, respawnAt: 0 }; }
  // Ein Zeitschritt für den eigenen Panzer. inp: {fw:-1..1, turn:+1 links/-1 rechts, tt:+1 links/-1 rechts}; others: Liste {x,z}
  function stepTank(st, inp, dt, arena, others){
    if(!st.al) return st;
    st.a += (inp.turn || 0) * TURN * dt; st.t += (inp.tt || 0) * TT * dt;
    const v = inp.fw > 0 ? SPEED : inp.fw < 0 ? -BACK : 0;
    st.x += Math.sin(st.a) * v * dt; st.z += Math.cos(st.a) * v * dt;
    pushOut(st, TR, arena);
    (others || []).forEach(o => { const dx = st.x - o.x, dz = st.z - o.z, d = Math.hypot(dx, dz); if(d < TR * 2 && d > 1e-6){ st.x = o.x + dx / d * TR * 2; st.z = o.z + dz / d * TR * 2; } });
    pushOut(st, TR, arena);
    if(st.cd > 0) st.cd -= dt; if(st.inv > 0) st.inv -= dt;
    return st;
  }
  // Lebensdauer eines Schusses in ms (bis zum ersten Hindernis, zur Wand oder zur Höchstreichweite)
  function shotLife(sh, arena){
    if(sh._life !== undefined) return sh._life;
    const dx = Math.sin(sh.a), dz = Math.cos(sh.a); let life = SHOT_MAX;
    for(let d = 0.5; d <= SHOT_V * SHOT_MAX / 1000; d += 0.4){ if(inObs(sh.x + dx * d, sh.z + dz * d, arena)){ life = d / SHOT_V * 1000; break; } }
    return (sh._life = life);
  }
  const shotAt = (sh, now) => { const d = SHOT_V * (now - sh.t0) / 1000; return { x: sh.x + Math.sin(sh.a) * d, z: sh.z + Math.cos(sh.a) * d }; };
  const shotAlive = (sh, now, arena) => now >= sh.t0 - 50 && now - sh.t0 <= shotLife(sh, arena);
  // Wird mein Panzer getroffen? Gibt die ID des treffenden Schusses zurück (oder null).
  function findHit(me, shots, now, arena, consumed){
    if(!me.al || me.inv > 0) return null;
    for(const id of Object.keys(shots)){
      const s = shots[id]; if(consumed.has(id) || !shotAlive(s, now, arena)) continue;
      const p = shotAt(s, now); if(Math.hypot(p.x - me.x, p.z - me.z) < TR + 0.5) return id;
    }
    return null;
  }
  function scoresOf(kl){
    const kills = {}, deaths = {};
    Object.keys(kl || {}).forEach(id => { const e = kl[id] || {}; if(e.k) kills[e.k] = (kills[e.k] || 0) + 1; if(e.v) deaths[e.v] = (deaths[e.v] || 0) + 1; });
    return { kills, deaths };
  }
  const pickSpawn = (arena, enemies, rnd) => {
    let best = null, bd = -1; arena.spawns.forEach(s => { const d = enemies.length ? Math.min(...enemies.map(e => Math.hypot(e.x - s.x, e.z - s.z))) : rnd() * 10; if(d > bd){ bd = d; best = s; } }); return best;
  };

  // ======================================================  Anzeige & Netzwerk
  const ta = { R: null, M: null, d: null, arena: null, seed: null, meshes: null, me: null, vis: {}, shots: {}, consumed: new Set(), keys: {}, last: 0, lastSend: 0, raf: 0, over: false, fx: [], myHits: 0, sentKills: new Set(), shotTimers: {} };
  function destroyLoop(){ ta.raf = 0; }
  function build(R, arena){
    const g = gl3d.make, M = {};
    M.ground = g.ground(R, HALF * 2, 20, [0.30, 0.52, 0.32], [0.34, 0.58, 0.36]);
    const wallC = [0.62, 0.64, 0.72];
    M.walls = g.compound(R, [['box', 0, 1.5, -HALF - 0.5, HALF * 2 + 2, 3, 1, wallC], ['box', 0, 1.5, HALF + 0.5, HALF * 2 + 2, 3, 1, wallC], ['box', -HALF - 0.5, 1.5, 0, 1, 3, HALF * 2, wallC], ['box', HALF + 0.5, 1.5, 0, 1, 3, HALF * 2, wallC]]);
    M.obs = g.compound(R, arena.obs.map(o => ['box', o.x, o.h / 2, o.z, o.hx * 2, o.h, o.hz * 2, o.c < 0.5 ? [0.72, 0.5, 0.36] : [0.55, 0.58, 0.68]]));
    M.shot = g.sphere(R, 0.38, 8, [1, 0.9, 0.4]);
    M.hull = {}; M.turret = {}; M.wreck = null;
    Object.keys(COLS).forEach(p => {
      const c = COLS[p], dark = gl3d.shade(c, 0.6);
      M.hull[p] = g.compound(R, [['box', 0, 0.55, 0, 2.2, 0.8, 3.2, c], ['box', -1.25, 0.4, 0, 0.5, 0.7, 3.4, [0.2, 0.2, 0.24]], ['box', 1.25, 0.4, 0, 0.5, 0.7, 3.4, [0.2, 0.2, 0.24]]]);
      M.turret[p] = g.compound(R, [['box', 0, 1.3, 0, 1.5, 0.7, 1.7, dark], ['cyl', 0, 1.3, 1.7, 0.18, 2.2, 8, [0.18, 0.18, 0.2], 'z']]);
    });
    M.wreckHull = g.compound(R, [['box', 0, 0.45, 0, 2.2, 0.6, 3.2, [0.15, 0.15, 0.16]], ['box', 0.3, 0.9, 0.2, 1.1, 0.5, 1.1, [0.1, 0.1, 0.1]]]);
    return M;
  }
  function setupArena(d){
    ta.seed = d.seed; ta.arena = arenaGen(d.seed); ta.meshes = ta.R ? build(ta.R, ta.arena) : null;
    const order = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'].filter(p => d.players && d.players[p]), idx = Math.max(0, order.indexOf(ta.M.player));
    ta.me = newTank(ta.arena.spawns[idx % 6]); ta.me.name = nameOf(d, ta.M.player);
    ta.vis = {}; ta.shots = {}; ta.consumed = new Set(); ta.sentKills = new Set(); ta.over = false; ta.fx = [];
  }
  function inputNow(){
    const k = ta.keys; return { fw: (k.up ? 1 : 0) - (k.down ? 1 : 0), turn: (k.left ? 1 : 0) - (k.right ? 1 : 0), tt: (k.tl ? 1 : 0) - (k.tr ? 1 : 0) };
  }
  function fire(now){
    const me = ta.me, M = ta.M; if(!me || !me.al || me.cd > 0 || ta.over) return false;
    me.cd = CD; const ang = me.a + me.t, ox = me.x + Math.sin(ang) * 2.4, oz = me.z + Math.cos(ang) * 2.4;
    const data = { p: M.player, x: ox, z: oz, a: ang, t0: now };
    const ref = M.roomRef.child('sh').push(data), id = ref.key || ('l' + Math.random().toString(36).slice(2));
    ta.shots[id] = Object.assign({}, data, { id });
    const tm = setTimeout(() => { try { M.roomRef.child('sh/' + id).remove(); } catch(e) {} }, SHOT_MAX + 400); ta.shotTimers[id] = tm;
    if(window.app && app.sfx) app.sfx('power');
    return true;
  }
  function netSync(d, now){
    // fremde Panzer
    const live = {};
    Object.keys(d.tk || {}).forEach(p => {
      if(p === ta.M.player) return; const s = d.tk[p]; if(!s || now - Number(s.ts) > 6000) return; live[p] = 1;
      const v = ta.vis[p] || (ta.vis[p] = { x: s.x, z: s.z, a: s.a, t: s.t }); v.tx = s.x; v.tz = s.z; v.ta = s.a; v.tt = s.t; v.hp = s.hp; v.al = s.al;
    });
    Object.keys(ta.vis).forEach(p => { if(!live[p]) delete ta.vis[p]; });
    // Schüsse (aus der Datenbank; eigene lokale bleiben bis Ablauf)
    const sh = d.sh || {}, ht = d.ht || {};
    Object.keys(sh).forEach(id => { const s = sh[id]; if(s && s.p && !ta.shots[id]) ta.shots[id] = Object.assign({}, s, { id }); });
    Object.keys(ta.shots).forEach(id => { const q = ta.shots[id]; if(ht[id]) ta.consumed.add(id); if(now - q.t0 > shotLife(q, ta.arena) + 400 || now - q.t0 > SHOT_MAX + 1500){ delete ta.shots[id]; ta.consumed.delete(id); } });
  }
  function frame(ts){
    if(!ta.raf) return; const cv = $('tkGL');
    if(!cv || !document.body.contains(cv)){ ta.raf = 0; return; }
    ta.raf = requestAnimationFrame(frame);
    const d = window.td; if(!d || !ta.M) return;
    if(ta.R && ta.R.lost){ const h = $('tkHud'), c = h.getContext('2d'); c.clearRect(0, 0, h.width, h.height); c.fillStyle = '#05060fcc'; c.fillRect(0, h.height / 2 - 30, h.width, 60); c.fillStyle = '#fff'; c.font = 'bold 18px sans-serif'; c.textAlign = 'center'; c.fillText('Grafik wird vom Gerät neu gestartet …', h.width / 2, h.height / 2 + 6); c.textAlign = 'start'; return; }
    if(ta.R && ta.R.restored){ ta.R.restored = false; const nr = gl3d.create($('tkGL')); if(nr){ ta.R = nr; if(ta.arena) ta.meshes = build(nr, ta.arena); } else { ta.R = null; ta.meshes = null; } }
    if(!d.started && ta.arena){ ta.arena = null; ta.seed = null; ta.me = null; ta.over = false; ta.cam = null; }
    if(d.started && d.seed && ta.seed !== d.seed) setupArena(d);
    const app = window.app, now = app ? app.now() : Date.now(), dt = Math.min(0.05, ((ts || performance.now()) - (ta.last || ts || 0)) / 1000) || 0.016; ta.last = ts || performance.now();
    const over = /gewinnt/.test(d.status || '');
    if(d.started && ta.arena && ta.me){
      if(over) ta.over = true;
      netSync(d, now);
      const me = ta.me;
      for(const p of Object.keys(ta.vis)){ const v = ta.vis[p], k = Math.min(1, dt * 12); v.x += (v.tx - v.x) * k; v.z += (v.tz - v.z) * k; let da = v.ta - v.a; da = Math.atan2(Math.sin(da), Math.cos(da)); v.a += da * k; v.t += (v.tt - v.t) * k; }
      if(me.al && !ta.over){
        const others = Object.keys(ta.vis).filter(p => ta.vis[p].al).map(p => ta.vis[p]);
        stepTank(me, inputNow(), dt, ta.arena, others);
        if(ta.keys.fire) fire(now);
        const hid = findHit(me, ta.shots, now, ta.arena, ta.consumed);
        if(hid){
          const s = ta.shots[hid]; ta.consumed.add(hid); me.hp -= DMG; me.hitFlash = 0.25;
          ta.M.roomRef.child('ht/' + hid).set({ v: ta.M.player, s: s.p, ts: now }).catch(() => {});
          if(window.app && app.sfx) app.sfx('err');
          if(me.hp <= 0){ me.al = 0; me.hp = 0; me.respawnAt = now + RESPAWN; ta.M.roomRef.child('kl').push({ k: s.p, v: ta.M.player, ts: now }).catch(() => {}); }
        }
      } else if(!me.al && !ta.over && now >= me.respawnAt){
        const en = Object.keys(ta.vis).map(p => ta.vis[p]), sp = pickSpawn(ta.arena, en, Math.random); Object.assign(me, newTank(sp));
      }
      if(me.hitFlash > 0) me.hitFlash -= dt;
      if(now - ta.lastSend > 80){ ta.lastSend = now; ta.M.roomRef.child('tk/' + ta.M.player).set({ x: +me.x.toFixed(2), z: +me.z.toFixed(2), a: +me.a.toFixed(3), t: +me.t.toFixed(3), hp: me.hp, al: me.al, ts: now }).catch(() => {}); }
      // Gewinner feststellen (Host)
      if(ta.M.player === 'p1' && !over && now - (ta.lastWin || 0) > 400){
        ta.lastWin = now; const sc = scoresOf(d.kl), w = Object.keys(sc.kills).find(p => sc.kills[p] >= KILL_LIMIT);
        if(w) ta.M.roomRef.update({ status: nameOf(d, w) + ' gewinnt!', winner: w }).catch(() => {});
      }
    }
    draw(d, now);
  }
  // gemeinsame Anzeige (Punktestand, Lebenspunkte, Abschussliste, Hinweise) – für 3D- und 2D-Ansicht
  function hudBase(c, hud, d, now, me, names){
    const sc = scoresOf(d.kl); c.font = 'bold 13px sans-serif';
    Object.keys(names).forEach((p, i) => { c.fillStyle = '#000a'; c.fillRect(8, 8 + i * 20, 150, 18); c.fillStyle = CSS[p]; c.fillText((names[p] + '').slice(0, 12) + ': ' + (sc.kills[p] || 0) + ' ✕ / ' + (sc.deaths[p] || 0) + ' ☠', 14, 22 + i * 20); });
    c.fillStyle = '#000a'; c.fillRect(8, hud.height - 30, 160, 22); c.fillStyle = me.hp > 50 ? '#b8f36b' : me.hp > 25 ? '#ffd36b' : '#ff5d73'; c.fillRect(10, hud.height - 28, 156 * clamp(me.hp / HP, 0, 1), 18); c.fillStyle = '#fff'; c.fillText('HP ' + Math.max(0, me.hp), 14, hud.height - 14);
    const feed = Object.keys(d.kl || {}).map(id => d.kl[id]).filter(e => e && now - Number(e.ts) < 6000).slice(-4); c.textAlign = 'right'; feed.forEach((e, i) => { c.fillStyle = '#000a'; c.fillRect(hud.width - 190, 8 + i * 20, 182, 18); c.fillStyle = '#fff'; c.fillText((names[e.k] || e.k) + ' ✕ ' + (names[e.v] || e.v), hud.width - 14, 22 + i * 20); }); c.textAlign = 'start';
    c.textAlign = 'center'; c.font = 'bold 26px sans-serif';
    if(ta.over){ c.fillStyle = '#05060fcc'; c.fillRect(0, hud.height / 2 - 34, hud.width, 68); c.fillStyle = '#ffd36b'; c.fillText(d.status || 'Spiel vorbei', hud.width / 2, hud.height / 2 + 9); }
    else if(!me.al){ c.fillStyle = '#05060f99'; c.fillRect(0, hud.height / 2 - 30, hud.width, 60); c.fillStyle = '#fff'; c.fillText('Zerstört! Rückkehr in ' + Math.max(0, Math.ceil((me.respawnAt - now) / 1000)) + ' …', hud.width / 2, hud.height / 2 + 9); }
    c.textAlign = 'start';
  }
  // Einfache 2D-Ansicht von oben, wenn das Gerät kein WebGL kann – das Spiel bleibt voll spielbar
  function drawFlat(d, now){
    const hud = $('tkHud'), c = hud.getContext('2d'), W = hud.width, H = hud.height; c.clearRect(0, 0, W, H);
    c.fillStyle = '#16351f'; c.fillRect(0, 0, W, H);
    const started = d.started && ta.arena && ta.me;
    if(!started){ c.fillStyle = '#05060fb0'; c.fillRect(0, H / 2 - 28, W, 56); c.fillStyle = '#fff'; c.font = 'bold 22px sans-serif'; c.textAlign = 'center'; c.fillText('Warte auf den Start …', W / 2, H / 2 + 8); c.textAlign = 'start'; return; }
    const S = H / (HALF * 2 + 6), X = x => W / 2 + x * S, Y = z => H / 2 - z * S, me = ta.me;
    c.fillStyle = '#2b5a36'; c.fillRect(X(-HALF), Y(HALF), HALF * 2 * S, HALF * 2 * S); c.strokeStyle = '#9aa1b8'; c.lineWidth = 4; c.strokeRect(X(-HALF), Y(HALF), HALF * 2 * S, HALF * 2 * S);
    ta.arena.obs.forEach(o => { c.fillStyle = o.c < 0.5 ? '#b5815c' : '#8b93ab'; c.fillRect(X(o.x - o.hx), Y(o.z + o.hz), o.hx * 2 * S, o.hz * 2 * S); });
    const names = {}; ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'].forEach(p => { if(d.players && d.players[p]) names[p] = d.players[p]; });
    Object.keys(ta.shots).forEach(id => { if(ta.consumed.has(id)) return; const s2 = ta.shots[id]; if(!shotAlive(s2, now, ta.arena)) return; const q = shotAt(s2, now); c.fillStyle = '#ffe680'; c.beginPath(); c.arc(X(q.x), Y(q.z), 3.5, 0, 7); c.fill(); });
    const tank = (p, x, z, a, t, alive, hp) => {
      c.save(); c.translate(X(x), Y(z));
      if(!alive){ c.strokeStyle = '#222'; c.lineWidth = 3; c.beginPath(); c.moveTo(-8, -8); c.lineTo(8, 8); c.moveTo(8, -8); c.lineTo(-8, 8); c.stroke(); c.restore(); return; }
      c.rotate(a); c.fillStyle = CSS[p]; c.fillRect(-1.1 * S, -1.6 * S, 2.2 * S, 3.2 * S); c.fillStyle = '#1c1f2a'; c.fillRect(-1.45 * S, -1.7 * S, 0.45 * S, 3.4 * S); c.fillRect(1.0 * S, -1.7 * S, 0.45 * S, 3.4 * S); c.rotate(-a);
      c.rotate(a + t); c.strokeStyle = '#111'; c.lineWidth = 4; c.beginPath(); c.moveTo(0, 0); c.lineTo(0, -3.4 * S); c.stroke(); c.restore();
      c.fillStyle = '#000a'; c.fillRect(X(x) - 16, Y(z) - 3 * S - 6, 32, 5); c.fillStyle = hp > 50 ? '#b8f36b' : hp > 25 ? '#ffd36b' : '#ff5d73'; c.fillRect(X(x) - 16, Y(z) - 3 * S - 6, 32 * clamp(hp / HP, 0, 1), 5);
      c.fillStyle = CSS[p]; c.font = 'bold 11px sans-serif'; c.textAlign = 'center'; c.fillText(names[p] || p, X(x), Y(z) - 3 * S - 10); c.textAlign = 'start';
    };
    Object.keys(ta.vis).forEach(p => { const v = ta.vis[p]; tank(p, v.x, v.z, v.a, v.t, v.al, v.hp); });
    if(me.al ? (me.inv <= 0 || Math.floor(now / 90) % 2) : true) tank(ta.M.player, me.x, me.z, me.a, me.t, me.al, me.hp);
    hudBase(c, hud, d, now, me, names);
  }
  function draw(d, now){
    if(!ta.R){ drawFlat(d, now); return; }
    const R = ta.R, M = ta.meshes, g = gl3d.M, hud = $('tkHud'), c = hud.getContext('2d'); c.clearRect(0, 0, hud.width, hud.height);
    const started = d.started && ta.arena && ta.me;
    if(!started){ R.setCamera([0, 40, 50], [0, 0, 0], 55); R.begin([0.5, 0.74, 0.95]); c.fillStyle = '#05060fb0'; c.fillRect(0, hud.height / 2 - 28, hud.width, 56); c.fillStyle = '#fff'; c.font = 'bold 22px sans-serif'; c.textAlign = 'center'; c.fillText('Warte auf den Start …', hud.width / 2, hud.height / 2 + 8); c.textAlign = 'start'; return; }
    const me = ta.me, ang = me.a + me.t * 0.35;
    const cx = me.x - Math.sin(ang) * 14, cz = me.z - Math.cos(ang) * 14;
    ta.cam = ta.cam || [cx, 8.5, cz]; ta.cam[0] += (cx - ta.cam[0]) * 0.15; ta.cam[1] = 8.5; ta.cam[2] += (cz - ta.cam[2]) * 0.15;
    R.setCamera(ta.cam, [me.x + Math.sin(ang) * 7, 1, me.z + Math.cos(ang) * 7], 62);
    R.begin([0.52, 0.76, 0.96]);
    R.draw(M.ground, g.identity()); R.draw(M.walls, g.identity()); R.draw(M.obs, g.identity());
    const tank = (p, x, z, a, t, alive, hit) => { const tint = hit ? [1.6, 1.6, 1.6] : [1, 1, 1]; if(!alive){ R.draw(M.wreckHull, g.trs(x, 0, z, a)); return; } R.draw(M.hull[p], g.trs(x, 0, z, a), tint); R.draw(M.turret[p], g.trs(x, 0, z, a + t), tint); };
    const mine = ta.M.player;
    if(me.al ? (me.inv <= 0 || Math.floor(now / 90) % 2) : true) tank(mine, me.x, me.z, me.a, me.t, me.al, me.hitFlash > 0);
    Object.keys(ta.vis).forEach(p => { const v = ta.vis[p]; tank(p, v.x, v.z, v.a, v.t, v.al, false); });
    Object.keys(ta.shots).forEach(id => { if(ta.consumed.has(id)) return; const s = ta.shots[id]; if(!shotAlive(s, now, ta.arena)) return; const q = shotAt(s, now); R.draw(M.shot, g.trs(q.x, 1.35, q.z, 0)); });
    // --- HUD
    const names = {}; ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'].forEach(p => { if(d.players && d.players[p]) names[p] = d.players[p]; });
    const tag = (p, x, z, hp, alive) => { if(!alive) return; const q = R.project([x, 3.4, z]); if(!q.ok) return; const w = 44; c.fillStyle = '#000a'; c.fillRect(q.x - w / 2, q.y - 6, w, 6); c.fillStyle = hp > 50 ? '#b8f36b' : hp > 25 ? '#ffd36b' : '#ff5d73'; c.fillRect(q.x - w / 2, q.y - 6, w * clamp(hp / HP, 0, 1), 6); c.fillStyle = CSS[p]; c.font = 'bold 11px sans-serif'; c.textAlign = 'center'; c.fillText(names[p] || p, q.x, q.y - 10); c.textAlign = 'start'; };
    Object.keys(ta.vis).forEach(p => tag(p, ta.vis[p].x, ta.vis[p].z, ta.vis[p].hp, ta.vis[p].al));
    // Fadenkreuz in Zielrichtung
    const aim = R.project([me.x + Math.sin(me.a + me.t) * 22, 1.2, me.z + Math.cos(me.a + me.t) * 22]); if(aim.ok && me.al){ c.strokeStyle = '#ffffffcc'; c.lineWidth = 2; c.beginPath(); c.arc(aim.x, aim.y, 9, 0, 7); c.moveTo(aim.x - 14, aim.y); c.lineTo(aim.x + 14, aim.y); c.moveTo(aim.x, aim.y - 14); c.lineTo(aim.x, aim.y + 14); c.stroke(); }
    hudBase(c, hud, d, now, me, names);
  }
  function bindInput(){
    if(ta.bound) return; ta.bound = true;
    const map = { ArrowUp: 'up', w: 'up', W: 'up', ArrowDown: 'down', s: 'down', S: 'down', ArrowLeft: 'left', a: 'left', A: 'left', ArrowRight: 'right', d: 'right', D: 'right', q: 'tl', Q: 'tl', e: 'tr', E: 'tr', ' ': 'fire', Enter: 'fire' };
    const kd = e => { if(!$('tkGL')){ document.removeEventListener('keydown', kd); document.removeEventListener('keyup', ku); ta.bound = false; return; } const k = map[e.key]; if(k){ ta.keys[k] = true; e.preventDefault(); } };
    const ku = e => { const k = map[e.key]; if(k) ta.keys[k] = false; };
    document.addEventListener('keydown', kd); document.addEventListener('keyup', ku);
  }
  B.tkKey = (k, v) => { ta.keys[k] = !!v; };

  B.tankarena = {
    resetStatus: 'Warte auf Mitspieler (2–6) – der Host startet das Gefecht',
    maxP: 6,
    init(){ return { started: false, turn: 'p1', seed: 0, tk: null, sh: null, ht: null, kl: null, winner: '' }; },
    canJoin(d){ return d.started && !/gewinnt/.test(d.status || '') ? 'Das Gefecht läuft bereits.' : null; },
    render(d, M, og){
      let cv = $('tkGL');
      if(!cv){
        og.innerHTML = `<div style="text-align:center"><div id="tkInfo" style="margin-bottom:8px"></div>
          <div class="wrap3d" style="position:relative;display:inline-block;max-width:100%;line-height:0"><canvas id="tkGL" width="640" height="400" style="display:block;margin:0;max-width:100%;border-radius:12px;border:1px solid #2a3560;touch-action:none"></canvas><canvas id="tkHud" width="640" height="400" style="position:absolute;left:0;top:0;width:100%;height:100%;margin:0;border:0;border-radius:12px;background:transparent;pointer-events:none"></canvas></div>
          <div class="row" style="justify-content:center;gap:6px;margin-top:8px;flex-wrap:wrap">
            ${[['left', '⬅️'], ['up', '⬆️'], ['down', '⬇️'], ['right', '➡️'], ['tl', '↺ Turm'], ['tr', 'Turm ↻']].map(([k, l]) => `<button type="button" class="btn" onpointerdown="boards.tkKey('${k}',true)" onpointerup="boards.tkKey('${k}',false)" onpointerleave="boards.tkKey('${k}',false)">${l}</button>`).join('')}
            <button type="button" class="btn primary" onpointerdown="boards.tkKey('fire',true)" onpointerup="boards.tkKey('fire',false)" onpointerleave="boards.tkKey('fire',false)">🔥 Feuer</button></div>
          <div id="tkCtl" style="margin-top:10px;min-height:40px"></div>
          <div class="muted" style="font-size:12px;margin-top:6px">W/S fahren, A/D lenken, Q/E Turm drehen, Leertaste feuert. Wer zuerst ${KILL_LIMIT} Abschüsse hat, gewinnt. Deckung hinter den Blöcken hilft!</div></div>`;
        cv = $('tkGL');
        try { ta.R = gl3d.create(cv); } catch(e) { ta.R = null; console.warn('[PLAYVERSE] WebGL:', e); }
        ta.warn = ta.R ? '' : '<div style="color:#ffb347;font-size:13px;margin-bottom:6px">⚠️ 3D-Grafik (WebGL) ist auf diesem Gerät nicht verfügbar – du spielst die einfache 2D-Ansicht von oben.<details style="font-size:11px;color:#aeb9e8"><summary>Diagnose anzeigen</summary><pre style="white-space:pre-wrap;text-align:left">' + esc(gl3d.diagnose()) + '</pre></details></div>';
        ta.seed = null; ta.arena = null; ta.me = null; ta.cam = null;
        ta.meshes = null;
      }
      ta.M = M; ta.d = d; bindInput();
      if(!ta.raf) ta.raf = requestAnimationFrame(frame);
      const keys = Object.keys(d.players || {}).sort(), over = /gewinnt/.test(d.status || '');
      $('tkInfo').innerHTML = (ta.warn || '') + keys.map(p => `<span style="color:${CSS[p]};margin:0 6px">● ${esc(nameOf(d, p))}${p === M.player ? ' (du)' : ''}</span>`).join('');
      const running = d.started && !over;
      $('tkCtl').innerHTML = running ? '' : (M.player === 'p1'
        ? (keys.length >= 2 ? `<button class="btn primary" onclick="multi.po('b_tank_start')">▶ ${over ? 'Neues Gefecht' : 'Gefecht starten'} (${keys.length} Spieler)</button>` : `<div class="muted">Warte auf mindestens einen Mitspieler … Code: <b>${esc(M.roomCode)}</b></div>`)
        : '<div class="muted">Warte, bis der Host das Gefecht startet …</div>');
      const rs = $('rstatus'); if(rs && !over) rs.textContent = d.status || '';
    },
    act(act, val, M, d){
      if(act !== 'b_tank_start' || M.player !== 'p1') return;
      if((d.players ? Object.keys(d.players).length : 0) < 2) return;
      if(d.started && !/gewinnt/.test(d.status || '')) return;
      const now = window.app ? window.app.now() : Date.now();
      return M.roomRef.update({ started: true, seed: 1 + Math.floor(Math.random() * 2147483000), tk: null, sh: null, ht: null, kl: null, winner: '', status: 'Gefecht läuft', t0: now });
    }
  };
  B._test4 = Object.assign(B._test4 || {}, { tankState: () => ta, tank: { arenaGen, pushOut, newTank, stepTank, shotLife, shotAt, shotAlive, findHit, scoresOf, pickSpawn, rngf, HALF, TR, HP, DMG, KILL_LIMIT, SHOT_V, SHOT_MAX, CD, SPEED } });
})();
