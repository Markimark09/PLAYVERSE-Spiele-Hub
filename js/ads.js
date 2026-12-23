/* PLAYVERSE – eigenes Werbe-System
   Der Admin legt im Dashboard (Reiter „📣 Werbung“) Anzeigen an: Titel, Text, Bild, Link, Platz, Zeitraum, Gewichtung. Sie werden als klar gekennzeichnete „Anzeige“
   auf der Startseite, in der Online-Lobby, in der Fußzeile oder als Pop-up nach einem Spiel gezeigt. Aufrufe und Klicks werden gezählt.
   Datenpfade: playverseAds/<id>  playverseAdStats/<id> = {v: Aufrufe, c: Klicks}  playverseAdsConfig = {enabled, vipFree, popupMinutes}
   Sicherheit: Links nur http/https (kein javascript:), Bilder nur https, alle Texte werden maskiert, Links öffnen mit rel="noopener noreferrer sponsored". */
(function(){
  const app = window.app;
  if(!app) return;
  const $ = id => document.getElementById(id), esc = s => app.escapeHtml(s);
  const PLACES = { home: 'Startseite (über den Spielen)', lobby: 'Online-Lobby', footer: 'Unten auf jeder Seite (Fußzeile)', popup: 'Pop-up nach einem Spiel' };
  const SLOT = { home: 'adSlotHome', lobby: 'adSlotLobby', footer: 'adSlotFooter' };
  const DEF = { enabled: true, vipFree: true, popupMinutes: 10 };
  const ID = /^[A-Za-z0-9_-]{1,40}$/;
  const A = app.ads = { list: {}, cfg: Object.assign({}, DEF), chosen: {}, loaded: false, PLACES };
  const safeUrl = (u, httpsOnly) => { try { const x = new URL(String(u || '').trim()); if(x.protocol !== 'https:' && (httpsOnly || x.protocol !== 'http:')) return ''; return x.href; } catch(e) { return ''; } };
  A.safeUrl = safeUrl;
  const now = () => (app.now ? app.now() : Date.now());
  const isActive = (ad, t) => !!ad && ad.on !== false && !!ad.title && !!safeUrl(ad.url) && !!PLACES[ad.place] && (!ad.from || t >= ad.from) && (!ad.until || t <= ad.until);
  const statusOf = (ad, t) => ad.on === false ? 'pausiert' : (ad.from && t < ad.from) ? 'geplant' : (ad.until && t > ad.until) ? 'abgelaufen' : 'aktiv';
  const blocked = () => !A.cfg.enabled || (A.cfg.vipFree && !!app.currentUser && app.isVipKey && app.isVipKey(app.currentUser));
  A.isActive = isActive; A.statusOf = statusOf; A.blocked = blocked;

  // gewichtete Auswahl (bleibt stabil, solange die Anzeige gültig ist)
  function pick(place){
    const t = now(), ids = Object.keys(A.list).filter(id => ID.test(id) && A.list[id].place === place && isActive(A.list[id], t));
    if(!ids.length){ delete A.chosen[place]; return null; }
    if(A.chosen[place] && ids.includes(A.chosen[place])) return A.chosen[place];
    const wts = ids.map(id => Math.max(1, Math.min(5, Number(A.list[id].weight) || 1))), sum = wts.reduce((a, b) => a + b, 0); let r = Math.random() * sum, k = 0;
    while(k < ids.length - 1 && r >= wts[k]){ r -= wts[k]; k++; }
    return (A.chosen[place] = ids[k]);
  }
  A.pick = pick;
  function cardHtml(id, ad, preview){
    const url = safeUrl(ad.url), img = ad.img ? safeUrl(ad.img, true) : '';
    return `<div class="ad-card" data-ad="${esc(id)}"><span class="ad-tag">Anzeige</span>${img ? `<img class="ad-img" src="${esc(img)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}` +
      `<div class="ad-body"><div class="ad-title">${esc(ad.title)}</div>${ad.text ? `<div class="ad-text">${esc(ad.text)}</div>` : ''}</div>` +
      `<a class="btn primary ad-cta" href="${esc(url)}" target="_blank" rel="noopener noreferrer sponsored"${preview ? '' : ` onclick="app.adClick('${esc(id)}')"`}>${esc(ad.cta || 'Mehr erfahren')} ↗</a></div>`;
  }
  A.cardHtml = cardHtml;
  const pendingView = {};
  // Aufruf zählen: erst nach ~1 Sekunde Sichtbarkeit, nur außerhalb des Admin-Kontos, einmal je Sitzung und Anzeige
  function countView(id){
    if(typeof db === 'undefined' || !db || !ID.test(id)) return; const k = 'pv_adv_' + id;
    try { if(sessionStorage.getItem(k) || pendingView[id]) return; } catch(e) { if(pendingView[id]) return; }
    pendingView[id] = 1;
    setTimeout(() => {
      delete pendingView[id]; if(app.isAdmin || blocked() || !document.querySelector('[data-ad="' + id + '"]')) return;
      try { if(sessionStorage.getItem(k)) return; sessionStorage.setItem(k, '1'); } catch(e) {}
      db.ref('playverseAdStats/' + id + '/v').transaction(n => (Number(n) || 0) + 1).catch(() => {});
    }, 1200);
  }
  app.adClick = function(id){ if(typeof db === 'undefined' || !db || !ID.test(id) || app.isAdmin) return; db.ref('playverseAdStats/' + id + '/c').transaction(n => (Number(n) || 0) + 1).catch(() => {}); };
  function renderSlots(){
    Object.keys(SLOT).forEach(place => {
      const el = $(SLOT[place]); if(!el) return;
      if(blocked()){ el.innerHTML = ''; el.removeAttribute('data-cur'); return; }
      const id = pick(place); const cur = el.getAttribute('data-cur') || '';
      if(!id){ el.innerHTML = ''; el.removeAttribute('data-cur'); return; }
      const sig = id + ':' + JSON.stringify(A.list[id]); if(cur === sig){ countView(id); return; }            // nur neu zeichnen, wenn sich etwas geändert hat (der Aufruf wird trotzdem – einmal je Sitzung – gezählt)
      el.innerHTML = cardHtml(id, A.list[id], false); el.setAttribute('data-cur', sig); countView(id);
    });
  }
  A.render = renderSlots;
  // Pop-up nach einem Spiel (höchstens alle X Minuten)
  function showPopup(){
    if(blocked() || document.querySelector('.ad-popup')) return;
    const id = pick('popup'); if(!id) return;
    const mins = Math.max(1, Number(A.cfg.popupMinutes) || 10); let last = 0; try { last = Number(localStorage.getItem('pv_ad_pop')) || 0; } catch(e) {}
    if(Date.now() - last < mins * 60000) return;
    try { localStorage.setItem('pv_ad_pop', String(Date.now())); } catch(e) {}
    const box = document.createElement('div'); box.className = 'ad-popup'; box.innerHTML = `<button type="button" class="ad-close" aria-label="Schließen" onclick="this.parentNode.remove()">✕</button>` + cardHtml(id, A.list[id], false);
    document.body.appendChild(box); countView(id); setTimeout(() => { try { box.remove(); } catch(e) {} }, 18000);
  }
  A.showPopup = showPopup;
  ['startSolo', 'startMulti'].forEach(fn => { const o = app[fn]; if(o) app[fn] = function(){ this._played = true; return o.apply(this, arguments); }; });
  const _home = app.home; app.home = function(){ const r = _home.apply(this, arguments); renderSlots(); if(this._played){ this._played = false; setTimeout(showPopup, 700); } return r; };
  const _sync = app.syncPublicProfile; app.syncPublicProfile = function(d){ _sync.call(this, d); try { renderSlots(); } catch(e) {} };
  const _lo = app.logout; app.logout = function(){ const r = _lo.apply(this, arguments); try { renderSlots(); } catch(e) {} return r; };
  function listen(){
    if(typeof db === 'undefined' || !db) return;
    db.ref('playverseAds').on('value', s => { A.list = s.val() || {}; A.loaded = true; renderSlots(); }, () => {});
    db.ref('playverseAdsConfig').on('value', s => { A.cfg = Object.assign({}, DEF, s.val() || {}); renderSlots(); }, () => {});
    setInterval(renderSlots, 60000);                                   // Zeitplan: geplante/abgelaufene Anzeigen automatisch ein-/ausblenden
  }
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', listen); else listen();

  // ======================================================  Admin: Reiter „Werbung“
  const fmtT = ts => ts ? new Date(Number(ts)).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) : '–';
  const toInput = ts => { if(!ts) return ''; const d = new Date(Number(ts)); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
  const fromInput = v => { if(!v) return 0; const t = new Date(v).getTime(); return isFinite(t) ? t : 0; };
  const val = id => ($(id) || {}).value || '';
  app.admRender_ads = function(){
    const body = $('admBody'); if(!body) return;
    body.innerHTML = '<div class="muted">Lade …</div>';
    Promise.all([db.ref('playverseAds').once('value'), db.ref('playverseAdStats').once('value')]).then(([as, ss]) => {
      const ads = as.val() || {}, st = ss.val() || {}, t = now(), ids = Object.keys(ads).filter(id => ID.test(id)).sort((a, b) => (ads[b].created || 0) - (ads[a].created || 0)), cfg = A.cfg;
      const card = (title, inner) => `<div class="adm-card"><div class="adm-card-t">${title}</div>${inner}</div>`;
      const row = id => { const ad = ads[id], s = st[id] || {}, v = Number(s.v) || 0, c = Number(s.c) || 0, stat = statusOf(ad, t);
        return `<div class="ad-row"><div class="ad-row-main"><b>${esc(ad.title)}</b> <span class="ad-badge ${stat}">${stat}</span><div class="muted" style="font-size:12px">${esc(PLACES[ad.place] || ad.place)} · Gewicht ${Number(ad.weight) || 1} · ${fmtT(ad.from)} → ${ad.until ? fmtT(ad.until) : 'unbegrenzt'}</div>
          <div class="muted" style="font-size:12px">👁 ${v} Aufruf${v === 1 ? '' : 'e'} · 🖱 ${c} Klick${c === 1 ? '' : 's'} · CTR ${v ? (c / v * 100).toFixed(1) : '0.0'} % · <a href="${esc(safeUrl(ad.url) || '#')}" target="_blank" rel="noopener noreferrer" style="color:var(--cyan)">${esc((ad.url || '').slice(0, 48))}</a></div></div>
          <div class="ad-row-btns"><button class="btn" onclick="app.admAdEdit('${id}')">✏️ Bearbeiten</button><button class="btn" onclick="app.admAdToggle('${id}')">${ad.on === false ? '▶ Aktivieren' : '⏸ Pausieren'}</button><button class="btn" onclick="app.admAdCopy('${id}')">⧉ Kopie</button><button class="btn danger" onclick="app.admAdDelete('${id}')">🗑️</button></div></div>`; };
      body.innerHTML = card('⚙️ Einstellungen für alle Anzeigen', `<label class="ad-opt"><input type="checkbox" id="adCfgOn" ${cfg.enabled ? 'checked' : ''}> Werbung auf der Seite anzeigen</label><label class="ad-opt"><input type="checkbox" id="adCfgVip" ${cfg.vipFree ? 'checked' : ''}> VIP-Mitglieder sehen keine Werbung (Vorteil für VIP)</label>
          <label class="ad-opt">Pop-up höchstens alle <input type="number" id="adCfgPop" min="1" max="1440" value="${Number(cfg.popupMinutes) || 10}" style="width:80px"> Minuten</label><button class="btn primary" onclick="app.admAdCfgSave()">💾 Einstellungen speichern</button>`) +
        card('➕ Anzeige anlegen / bearbeiten', `<input type="hidden" id="adId"><div class="ad-form">
          <div class="field"><label>Titel * (max. 60 Zeichen)</label><input id="adTitle" maxlength="60" placeholder="z. B. Neu im Shop!"></div>
          <div class="field"><label>Text (max. 220 Zeichen)</label><textarea id="adText" maxlength="220" rows="2" placeholder="Kurzer Werbetext"></textarea></div>
          <div class="field"><label>Link * (https://…)</label><input id="adUrl" placeholder="https://example.com/angebot"></div>
          <div class="field"><label>Bild-Adresse (https://…, optional)</label><input id="adImg" placeholder="https://example.com/banner.png"></div>
          <div class="field"><label>Knopf-Text (optional)</label><input id="adCta" maxlength="24" placeholder="Mehr erfahren"></div>
          <div class="field"><label>Platz</label><select id="adPlace">${Object.keys(PLACES).map(k => `<option value="${k}">${esc(PLACES[k])}</option>`).join('')}</select></div>
          <div class="field"><label>Start (leer = sofort)</label><input type="datetime-local" id="adFrom"></div><div class="field"><label>Ende (leer = unbegrenzt)</label><input type="datetime-local" id="adUntil"></div>
          <div class="field"><label>Gewichtung (1 = selten … 5 = oft)</label><select id="adWeight">${[1, 2, 3, 4, 5].map(n => `<option value="${n}" ${n === 3 ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
          <label class="ad-opt"><input type="checkbox" id="adOn" checked> Aktiv</label></div>
          <div class="row" style="justify-content:flex-start"><button class="btn primary" onclick="app.admAdSave()">💾 Speichern</button><button class="btn" onclick="app.admAdPreview()">👁 Vorschau</button><button class="btn" onclick="app.admAdReset()">Neu</button></div><div id="adMsg" class="muted" style="font-size:13px;margin-top:6px"></div><div id="adPreview" style="margin-top:10px"></div>
          <div class="muted" style="font-size:12px;margin-top:8px">Jede Anzeige wird automatisch mit „Anzeige“ gekennzeichnet. Externe Links öffnen in einem neuen Tab.</div>`) +
        card('📋 Deine Anzeigen (' + ids.length + ')', ids.length ? ids.map(row).join('') : '<div class="muted" style="font-size:13px">Noch keine Anzeigen angelegt.</div>');
    }).catch(e => { body.innerHTML = '<div style="color:var(--red,#ff526f)">Werbung nicht ladbar.</div>'; app.dbErr('Werbung', e); });
  };
  const formAd = () => ({ title: val('adTitle').trim().slice(0, 60), text: val('adText').trim().slice(0, 220), url: val('adUrl').trim(), img: val('adImg').trim(), cta: val('adCta').trim().slice(0, 24), place: val('adPlace'), from: fromInput(val('adFrom')), until: fromInput(val('adUntil')), weight: Math.max(1, Math.min(5, Number(val('adWeight')) || 3)), on: !!($('adOn') && $('adOn').checked) });
  const msg = (t, bad) => { const m = $('adMsg'); if(m){ m.textContent = t; m.style.color = bad ? '#ff7b8f' : '#b8f36b'; } };
  function validate(ad){
    if(!ad.title) return 'Bitte einen Titel eingeben.';
    if(!safeUrl(ad.url)) return 'Der Link ist ungültig. Er muss mit https:// (oder http://) beginnen.';
    if(ad.img && !safeUrl(ad.img, true)) return 'Die Bild-Adresse muss mit https:// beginnen.';
    if(!PLACES[ad.place]) return 'Bitte einen Platz wählen.';
    if(ad.from && ad.until && ad.until <= ad.from) return 'Das Ende muss nach dem Start liegen.';
    return '';
  }
  app.admAdPreview = function(){ const ad = formAd(), err = validate(ad), p = $('adPreview'); if(!p) return; if(err){ p.innerHTML = ''; msg(err, true); return; } msg(''); p.innerHTML = '<div class="muted" style="font-size:12px;margin-bottom:4px">Vorschau:</div>' + cardHtml('preview', ad, true); };
  app.admAdSave = function(){
    if(!this.admOk()) return; const ad = formAd(), err = validate(ad); if(err){ msg(err, true); return; }
    const id = ID.test(val('adId')) ? val('adId') : db.ref('playverseAds').push().key; const old = A.list[id];
    ad.created = (old && old.created) || Date.now(); ad.by = this.currentUser; ad.img = ad.img ? safeUrl(ad.img, true) : ''; ad.url = safeUrl(ad.url);
    db.ref('playverseAds/' + id).set(ad).then(() => { this.toast('📣 Anzeige gespeichert'); this.admLog(old ? 'werbung-ändern' : 'werbung-neu', id, ad.title); this.admRender_ads(); }).catch(e => this.dbErr('Werbung speichern', e));
  };
  app.admAdEdit = function(id){
    if(!this.admOk() || !ID.test(id)) return; const ad = A.list[id]; if(!ad) return;
    const set = (k, v) => { const e = $(k); if(e) e.value = v; };
    set('adId', id); set('adTitle', ad.title || ''); set('adText', ad.text || ''); set('adUrl', ad.url || ''); set('adImg', ad.img || ''); set('adCta', ad.cta || ''); set('adPlace', ad.place || 'home'); set('adFrom', toInput(ad.from)); set('adUntil', toInput(ad.until)); set('adWeight', String(Number(ad.weight) || 3));
    if($('adOn')) $('adOn').checked = ad.on !== false; msg('Du bearbeitest: „' + ad.title + '“'); this.admAdPreview(); const f = $('adTitle'); if(f && f.scrollIntoView) f.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };
  app.admAdReset = function(){ ['adId', 'adTitle', 'adText', 'adUrl', 'adImg', 'adCta', 'adFrom', 'adUntil'].forEach(k => { const e = $(k); if(e) e.value = ''; }); if($('adPlace')) $('adPlace').value = 'home'; if($('adWeight')) $('adWeight').value = '3'; if($('adOn')) $('adOn').checked = true; msg(''); if($('adPreview')) $('adPreview').innerHTML = ''; };
  app.admAdToggle = function(id){ if(!this.admOk() || !ID.test(id) || !A.list[id]) return; const on = A.list[id].on === false; db.ref('playverseAds/' + id + '/on').set(on).then(() => { this.admLog('werbung-' + (on ? 'aktiv' : 'pause'), id, A.list[id].title); this.admRender_ads(); }).catch(e => this.dbErr('Werbung', e)); };
  app.admAdCopy = function(id){ if(!this.admOk() || !ID.test(id) || !A.list[id]) return; const ad = Object.assign({}, A.list[id], { title: (A.list[id].title + ' (Kopie)').slice(0, 60), on: false, created: Date.now(), by: this.currentUser }), nid = db.ref('playverseAds').push().key; db.ref('playverseAds/' + nid).set(ad).then(() => { this.admLog('werbung-kopie', nid, ad.title); this.admRender_ads(); }).catch(e => this.dbErr('Werbung', e)); };
  app.admAdDelete = function(id){ if(!this.admOk() || !ID.test(id) || !A.list[id] || !confirm('Diese Anzeige wirklich löschen?')) return; const t = A.list[id].title; Promise.all([db.ref('playverseAds/' + id).remove(), db.ref('playverseAdStats/' + id).remove()]).then(() => { this.admLog('werbung-löschen', id, t); this.admRender_ads(); }).catch(e => this.dbErr('Werbung', e)); };
  app.admAdCfgSave = function(){
    if(!this.admOk()) return; const cfg = { enabled: !!$('adCfgOn').checked, vipFree: !!$('adCfgVip').checked, popupMinutes: Math.max(1, Math.min(1440, Math.round(Number(val('adCfgPop')) || 10))) };
    db.ref('playverseAdsConfig').set(cfg).then(() => { this.toast('⚙️ Einstellungen gespeichert'); this.admLog('werbung-einstellungen', '', (cfg.enabled ? 'an' : 'aus') + ', VIP ' + (cfg.vipFree ? 'werbefrei' : 'sieht Werbung') + ', Pop-up ' + cfg.popupMinutes + ' Min.'); }).catch(e => this.dbErr('Werbung', e));
  };
})();
