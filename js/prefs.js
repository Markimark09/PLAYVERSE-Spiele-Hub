/* PLAYVERSE – persönliche Steuerungs-Einstellungen (pro Account gespeichert)
   Maus-Empfindlichkeit: gilt für alle 3D-Spiele mit Maus-/Wischsteuerung (Block-Shooter, Sternenjäger, Parkour-Rennen).
   Angemeldet: gespeichert im Account (playverseUsers/<name>/prefs/mouseSens) und auf jedem Gerät gleich. Nicht angemeldet: nur auf diesem Gerät. */
(function(){
    const app = window.app;
    if(!app) return;
    const MIN = 0.2, MAX = 4, GUEST_KEY = 'pv_sens_guest';
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    const fmt = v => Number(v).toFixed(2) + '×';
    app.getSens = function(){
        if(this._sens && this._sens.u === (this.currentUser || '') && Date.now() - this._sens.t < 2500) return this._sens.v;                 // gerade verstellter Wert (bevor die Datenbank antwortet)
        let v = 1;
        if(this.currentUser){ const p = this.userData && this.userData.prefs; if(p && p.mouseSens !== undefined) v = Number(p.mouseSens); }
        else { try { v = Number(localStorage.getItem(GUEST_KEY)); } catch(e) {} }
        return isFinite(v) && v > 0 ? clamp(v, MIN, MAX) : 1;
    };
    app.setSens = function(raw){
        const v = clamp(Math.round((Number(raw) || 1) * 100) / 100, MIN, MAX);
        this._sens = { v, t: Date.now(), u: this.currentUser || '' };
        if(this.currentUser && typeof db !== 'undefined' && db){
            this.userData = this.userData || {}; this.userData.prefs = this.userData.prefs || {}; this.userData.prefs.mouseSens = v;
            clearTimeout(this._sensT); const me = this.currentUser; this._sensT = setTimeout(() => { db.ref('playverseUsers/' + me + '/prefs/mouseSens').set(v).catch(() => {}); }, 350);
        } else { try { localStorage.setItem(GUEST_KEY, String(v)); } catch(e) {} }
        this.syncSensUi();
    };
    app.syncSensUi = function(){
        const v = this.getSens();
        document.querySelectorAll('.sens-slider').forEach(s => { if(Number(s.value) !== v) s.value = v; });
        document.querySelectorAll('.sens-val').forEach(s => { s.textContent = fmt(v); });
    };
    // kleiner Regler, der direkt in den Spielen eingebaut wird
    app.sensControlHtml = function(){
        const v = this.getSens();
        return `<div class="sens-box"><span>🖱️ Empfindlichkeit</span><input type="range" class="sens-slider" min="${MIN}" max="${MAX}" step="0.05" value="${v}" oninput="app.setSens(this.value)" aria-label="Maus-Empfindlichkeit"><b class="sens-val">${fmt(v)}</b><button type="button" class="btn sens-reset" onclick="app.setSens(1)" title="Zurücksetzen">↺</button></div>`;
    };
    // Einstellungs-Reiter: Abschnitt „Steuerung“ ganz oben
    const _rs = app.renderSettings;
    app.renderSettings = function(){
        _rs.apply(this, arguments);
        const box = document.getElementById('settingsBox'); if(!box) return;
        box.insertAdjacentHTML('afterbegin', `<h4 class="shop-h" style="margin-top:0">🎮 Steuerung</h4><div class="set-row" style="flex-direction:column;align-items:stretch;gap:6px">
      <div style="display:flex;justify-content:space-between;gap:8px"><span>🖱️ Maus-Empfindlichkeit</span><b class="sens-val">${fmt(this.getSens())}</b></div>
      <input type="range" class="sens-slider" min="${MIN}" max="${MAX}" step="0.05" value="${this.getSens()}" oninput="app.setSens(this.value)" aria-label="Maus-Empfindlichkeit">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><span class="muted" style="font-size:12px">${this.currentUser ? 'Wird in deinem Account gespeichert und gilt auf jedem Gerät.' : 'Nicht angemeldet: gilt nur für dieses Gerät. Melde dich an, um sie im Account zu speichern.'}</span><button type="button" class="btn" style="font-size:12px;padding:5px 10px" onclick="app.setSens(1)">Zurücksetzen</button></div>
      <div class="muted" style="font-size:11px">Gilt für Block-Shooter, Sternenjäger und Parkour-Rennen (Maus und Wischen am Handy).</div></div>`);
    };
    // beim Anmelden/Wechseln und bei Konto-Updates Regler nachziehen
    const _sync = app.syncPublicProfile;
    app.syncPublicProfile = function(d){ _sync.call(this, d); try { this.syncSensUi(); } catch(e) {} };
    const _logout = app.logout;
    app.logout = function(){ this._sens = null; const r = _logout.apply(this, arguments); try { this.syncSensUi(); } catch(e) {} return r; };
})();