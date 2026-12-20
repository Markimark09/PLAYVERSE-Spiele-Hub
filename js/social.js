/* PLAYVERSE – Soziale Funktionen: Private Nachrichten (nur unter Freunden), Tickets verschenken,
   Benachrichtigungen (Einladung, Nachricht, Support-Antwort, Freundschaftsanfrage) und Emotes in Mehrspieler-Räumen.
   Datenpfade: playverseDMs/<A__B>/<id> = {from,text,ts[,gift]}   playverseInbox/<empfänger>/<absender> = {ts,text,name}
               users/<name>/dmRead/<freund> = Zeitstempel der zuletzt gelesenen Nachricht
   Hinweis: Ohne Firebase-Authentication sind Nachrichten technisch für jeden mit Datenbankzugriff lesbar. */
(function(){
    const app = window.app;
    if(!app) return;
    const $ = id => document.getElementById(id);
    const esc = s => app.escapeHtml(s);
    const KEY = /^[a-z0-9_-]{1,32}$/;
    const tid = (a, b) => [a, b].sort().join('__');
    const DM_MAX = 300, DM_TTL = 14 * 864e5, DM_GAP = 700;
    const GIFT = { min: 5, dayMax: 100, inMax: 300 };         // Mindestbetrag, Tageslimit zum Verschenken, Tageslimit zum Erhalten
    const dayStr = ts => new Date(ts).toISOString().slice(0, 10);
    const sv = () => firebase.database.ServerValue.TIMESTAMP;

    // ======================================================  Benachrichtigungen (Browser/Handy – wenn die Seite im Hintergrund ist)
    app.notify = function(title, body, tag, opts){
        const s = this.settings || {};
        if(!s.notify || typeof Notification === 'undefined' || Notification.permission !== 'granted') return false;
        if(!document.hidden && !(opts && opts.force)) return false;                // im Vordergrund reichen die Einblendungen in der Seite
        const o = { body: String(body || '').slice(0, 140), tag: tag || 'pv', icon: 'icons/icon-192.png', badge: 'icons/favicon-64.png' };
        try {
            if(navigator.serviceWorker && navigator.serviceWorker.getRegistration){
                navigator.serviceWorker.getRegistration().then(r => { if(r && r.showNotification) r.showNotification(title, o); else new Notification(title, o); }).catch(() => { try { new Notification(title, o); } catch(e) {} });
            } else new Notification(title, o);
        } catch(e) { return false; }
        return true;
    };

    // ======================================================  Posteingang
    app.inbox = {}; app.dmWith = '';
    app.watchInbox = function(key){
        this.unwatchInbox(); if(!db || !KEY.test(key)) return;
        this._inboxReady = false; this.inbox = {};
        const ref = db.ref('playverseInbox/' + key);
        const cb = s => {
            const v = s.val() || {}, prev = this.inbox; this.inbox = v;
            if(this._inboxReady) Object.keys(v).forEach(from => { const m = v[from], old = prev[from]; if(m && from !== this.currentUser && Number(m.ts) > Number((old && old.ts) || 0)) this.onIncomingDm(from, m); });
            this._inboxReady = true; this.updateDmUi();
        };
        ref.on('value', cb, () => {}); this._inb = { ref, cb };
    };
    app.unwatchInbox = function(){ if(this._inb){ this._inb.ref.off('value', this._inb.cb); this._inb = null; } this.inbox = {}; this._inboxReady = false; this.dmWith = ''; this._detachThread(); this.updateDmUi(); };
    app.dmUnread = function(k){
        const m = this.inbox[k]; if(!m) return 0;
        return Number(m.ts) > Number((((this.userData || {}).dmRead) || {})[k] || 0) ? 1 : 0;
    };
    app.dmUnreadTotal = function(){ return Object.keys(this.inbox).filter(k => this.dmUnread(k)).length; };
    app.updateDmDot = function(){ const dot = $('dmDot'); if(dot) dot.style.display = (this.currentUser && this.dmUnreadTotal()) ? 'inline-block' : 'none'; };
    app.updateDmUi = function(){
        this.updateDmDot();
        if(this.currentUser && this.userData){ try { this.renderAccountUI(); } catch(e) {} }
    };
    app.onIncomingDm = function(from, m){
        const viewing = this.dmWith === from && $('pane-dm') && $('pane-dm').style.display !== 'none';
        if(viewing){ this.dmMarkRead(from); return; }
        const nm = m.name || from, txt = String(m.text || '');
        this.toast('💬 ' + nm + ': ' + txt.slice(0, 60));
        this.notify('💬 ' + nm, txt, 'dm-' + from);
    };
    app.dmMarkRead = function(k){
        if(!this.currentUser || !db || !KEY.test(k)) return;
        const m = this.inbox[k], t = Math.max(this.now(), Number((m && m.ts) || 0));
        db.ref('playverseUsers/' + this.currentUser + '/dmRead/' + k).set(t).catch(() => {});
    };

    // ======================================================  Nachrichten-Reiter
    app._detachThread = function(){ if(this._thr){ this._thr.q.off('value', this._thr.cb); this._thr = null; } };
    app.openDm = function(k){
        if(k !== undefined && !KEY.test(k)) return;
        if(k) this.dmWith = k;
        this.openModal('dm');
        this.renderDm();
    };
    app.renderDm = function(){
        const need = $('dmNeedAuth'), cont = $('dmContent');
        const logged = !!this.currentUser && !!this.userData;
        if(need) need.style.display = logged ? 'none' : 'block';
        if(cont) cont.style.display = logged ? 'block' : 'none';
        if(!logged) return;
        const frs = this.userData.friends || {}, keys = Object.keys(frs).filter(k => KEY.test(k));
        const list = $('dmList');
        if(list) list.innerHTML = keys.length ? keys.map(k => `<div class="dm-friend${k === this.dmWith ? ' on' : ''}" onclick="app.openDm('${k}')"><span class="${this.onlineUsers[k] ? 'badge-online' : 'badge-offline'}"></span> <b>${esc(frs[k])}</b>${this.dmUnread(k) ? ' <span class="dm-badge">neu</span>' : ''}</div>`).join('')
            : '<div class="muted" style="font-size:13px">Schreiben kannst du nur Freunden. Füge zuerst Freunde hinzu.</div>';
        const k = this.dmWith, ok = k && KEY.test(k) && frs[k];
        const head = $('dmHead'), form = $('dmForm'), msgs = $('dmMsgs');
        if(form) form.style.display = ok ? 'flex' : 'none';
        if(!ok){ if(head) head.innerHTML = '<div class="muted">Wähle links einen Freund aus.</div>'; if(msgs) msgs.innerHTML = ''; this._detachThread(); return; }
        if(head) head.innerHTML = `<b>💬 ${esc(frs[k])}</b> <button class="btn" style="font-size:12px;padding:3px 9px" onclick="app.giftTickets('${k}')">🎁 Tickets schenken</button>`;
        this.loadDmThread(k);
    };
    app.loadDmThread = function(k){
        if(this._thr && this._thr.k === k) return;
        this._detachThread();
        const id = tid(this.currentUser, k), ref = db.ref('playverseDMs/' + id);
        ref.orderByChild('ts').endAt(this.now() - DM_TTL).limitToFirst(100).once('value').then(s => {      // alte Nachrichten (> 14 Tage) aufräumen
            const u = {}; s.forEach(c => { u[c.key] = null; }); if(Object.keys(u).length) return ref.update(u);
        }).catch(() => {});
        const q = ref.limitToLast(60);
        const cb = s => {
            const box = $('dmMsgs'); if(!box || this.dmWith !== k) return;
            const rows = []; s.forEach(c => { const v = c.val(); if(v && typeof v === 'object') rows.push(v); });
            rows.sort((a, b) => Number(a.ts) - Number(b.ts));
            box.innerHTML = rows.length ? rows.map(m => `<div class="dm-msg ${m.from === this.currentUser ? 'mine' : 'theirs'}"><div class="dm-bubble${m.gift ? ' gift' : ''}">${this.formatChat(m.text || '')}</div><div class="dm-time">${m.ts ? new Date(Number(m.ts)).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : ''}</div></div>`).join('')
                : '<div class="muted" style="font-size:13px">Noch keine Nachrichten – sag Hallo! 👋</div>';
            box.scrollTop = box.scrollHeight;
            this.dmMarkRead(k);
        };
        q.on('value', cb, () => {}); this._thr = { q, cb, k };
    };
    app.dmSend = function(){
        const k = this.dmWith, inp = $('dmInput'), me = this.currentUser;
        if(!inp || !me || !db || !k || !KEY.test(k)) return Promise.resolve(false);
        const text = inp.value.trim().slice(0, DM_MAX); if(!text) return Promise.resolve(false);
        if(!((this.userData || {}).friends || {})[k]){ this.toast('Du kannst nur Freunden schreiben.', 'err'); return Promise.resolve(false); }
        if(this.isMuted && this.isMuted()) return Promise.resolve(false);
        if(Date.now() - (this._dmT || 0) < DM_GAP) return Promise.resolve(false);
        this._dmT = Date.now(); inp.value = '';
        return this._dmPush(k, { from: me, text, ts: sv() }, text).catch(e => { inp.value = text; this.dbErr('Nachricht senden', e); return false; });
    };
    app._dmPush = function(to, msg, preview){
        const me = this.currentUser, name = (this.userData && this.userData.displayName) || me;
        return db.ref('playverseDMs/' + tid(me, to)).push(msg).then(() =>
            db.ref('playverseInbox/' + to + '/' + me).set({ ts: sv(), text: String(preview).slice(0, 80), name })).then(() => { this.dmMarkRead(to); return true; });
    };

    // ======================================================  Tickets verschenken (nur an Freunde, mit Tageslimits)
    app.giftTickets = function(to, amount){
        const me = this.currentUser;
        if(!me || !db || !KEY.test(to) || to === me) return Promise.resolve(false);
        if(!((this.userData || {}).friends || {})[to]){ this.toast('Du kannst nur Freunden Tickets schenken.', 'err'); return Promise.resolve(false); }
        if(this._giftBusy) return Promise.resolve(false);
        if(amount === undefined){ amount = Number(prompt('Wie viele Tickets möchtest du an ' + esc(this.userData.friends[to]) + ' schenken?\n(' + GIFT.min + ' bis ' + GIFT.dayMax + ' pro Tag insgesamt)', '10')); }
        amount = Math.round(Number(amount));
        if(!(amount >= GIFT.min) || amount > GIFT.dayMax){ if(amount) this.toast('Bitte einen Betrag zwischen ' + GIFT.min + ' und ' + GIFT.dayMax + ' wählen.', 'err'); return Promise.resolve(false); }
        this._giftBusy = true;
        const self = this, day = dayStr(this.now()); let why = '';
        return db.ref('playverseUsers/' + me).transaction(cur => {
            why = ''; if(cur === null) return cur;
            const sent = cur.giftDay === day ? Number(cur.giftSent || 0) : 0;
            if(sent + amount > GIFT.dayMax){ why = 'limit'; return; }
            if(Number(cur.arcadeTickets || 0) < amount){ why = 'tickets'; return; }
            cur.arcadeTickets = Number(cur.arcadeTickets || 0) - amount; cur.giftDay = day; cur.giftSent = sent + amount; return cur;
        }).then(r => {
            if(!r.committed || why){ self.toast(why === 'limit' ? 'Tageslimit zum Verschenken erreicht (' + GIFT.dayMax + ' Tickets).' : why === 'tickets' ? 'Nicht genug Tickets.' : 'Verschenken nicht möglich.', 'err'); return false; }
            let rwhy = '';
            return db.ref('playverseUsers/' + to).transaction(cur => {
                rwhy = ''; if(cur === null) return cur;
                const got = cur.giftInDay === day ? Number(cur.giftIn || 0) : 0;
                if(got + amount > GIFT.inMax){ rwhy = 'recv'; return; }
                cur.arcadeTickets = Number(cur.arcadeTickets || 0) + amount; cur.giftInDay = day; cur.giftIn = got + amount; return cur;
            }).then(r2 => {
                if(r2.committed && !rwhy){
                    self.toast('🎁 ' + amount + ' Tickets an ' + (self.userData.friends[to] || to) + ' verschenkt!');
                    return self._dmPush(to, { from: me, text: '🎁 hat dir ' + amount + ' Tickets geschenkt!', gift: amount, ts: sv() }, '🎁 ' + amount + ' Tickets geschenkt').catch(() => {}).then(() => true);
                }
                // Empfänger kann nichts annehmen -> Rückerstattung
                return db.ref('playverseUsers/' + me).transaction(cur => { if(cur === null) return cur; cur.arcadeTickets = Number(cur.arcadeTickets || 0) + amount; cur.giftSent = Math.max(0, Number(cur.giftSent || 0) - amount); return cur; })
                    .then(() => { self.toast(rwhy === 'recv' ? 'Dein Freund kann heute keine weiteren Geschenke annehmen – Tickets zurückerstattet.' : 'Empfänger nicht gefunden – Tickets zurückerstattet.', 'err'); return false; });
            });
        }).catch(e => { self.dbErr('Geschenk', e); return false; }).then(ok => { self._giftBusy = false; return ok; });
    };

    // ======================================================  Support-Antworten und Freundschaftsanfragen melden
    app.watchTicketReplies = function(key){
        this.unwatchTicketReplies(); if(!db || !KEY.test(key)) return;
        this._repSeen = null;
        const ref = db.ref('playverseTickets/' + key);
        const cb = s => {
            const v = s.val() || {}, now = {}; Object.keys(v).forEach(k => { now[k] = (v[k] || {}).reply || ''; });
            if(this._repSeen) Object.keys(now).forEach(k => { if(now[k] && now[k] !== this._repSeen[k]){ this.toast('🎫 Der Support hat dir geantwortet!'); this.notify('🎫 Support hat geantwortet', now[k], 'ticket-' + k); } });
            this._repSeen = now;
        };
        ref.on('value', cb, () => {}); this._tkr = { ref, cb };
    };
    app.unwatchTicketReplies = function(){ if(this._tkr){ this._tkr.ref.off('value', this._tkr.cb); this._tkr = null; } this._repSeen = null; };
    const _inv = app.checkIncomingInvite;
    app.checkIncomingInvite = function(inv){
        try { if(inv && inv.roomCode && Date.now() - inv.ts <= 60000 && this._lastInv !== inv.ts){ this._lastInv = inv.ts; this.notify('📩 Einladung', (inv.fromName || 'Ein Freund') + ' lädt dich zu einem Spiel ein!', 'invite'); } } catch(e) {}
        return _inv.apply(this, arguments);
    };
    const _sync = app.syncPublicProfile;
    app.syncPublicProfile = function(d){
        _sync.call(this, d);
        try { this.updateDmDot(); } catch(e) {}
        try {
            const reqs = Object.keys((d && d.requests) || {});
            if(this._reqN !== undefined && reqs.length > this._reqN){ const k = reqs[reqs.length - 1]; this.notify('👋 Freundschaftsanfrage', String(d.requests[k]) + ' möchte dein Freund sein.', 'friend-req'); }
            this._reqN = reqs.length;
        } catch(e) {}
    };

    // ======================================================  Anmelden / Abmelden
    const _login = app.completeLogin;
    app.completeLogin = function(key, data){
        this._reqN = undefined;                                                      // vor dem Anmelden zurücksetzen (sonst Wettlauf mit dem ersten Konto-Update)
        const r = _login.apply(this, arguments);
        Promise.resolve(r).then(() => { if(this.currentUser === key){ this.watchInbox(key); this.watchTicketReplies(key); } });
        return r;
    };
    const _logout = app.logout;
    app.logout = function(){ this.unwatchInbox(); this.unwatchTicketReplies(); this._reqN = undefined; return _logout.apply(this, arguments); };
    const _sub = app.openSubTab;
    app.openSubTab = function(tab){ _sub.call(this, tab); if(tab === 'dm') this.renderDm(); else if(tab === 'friends' && this.currentUser && this.userData){ try { this.renderAccountUI(); } catch(e) {} } };   // Freundesliste beim Öffnen auffrischen (z. B. „Einladen“-Knopf im Raum)

    // ======================================================  Emotes & Schnell-Sticker in Mehrspieler-Räumen
    const EMOTES = ['👍', '😂', '🔥', '😮', '😡', '🎉', '❤️', '🤔'], PHRASES = ['GG!', 'Nochmal?', 'Gut gespielt!', 'Oje 😅', 'Wow!', 'Schneller!'];
    app.EMOTES = EMOTES; app.PHRASES = PHRASES;
    app.sendEmote = function(txt){
        const M = window.multi;
        if(!M || !M.roomRef || !M.roomCode) return false;
        if(this.isMuted && this.isMuted()) return false;
        const t = Date.now(); if(t - (this._emoteT || 0) < 1200) return false;
        this._emoteT = t;
        M.roomRef.update({ emote: { p: M.player, e: String(txt).slice(0, 24), ts: this.now(), n: t } }).catch(() => {});
        return true;
    };
    app.onRoomEmote = function(d){
        const M = window.multi;
        if(M && this._emoteRoom !== M.roomCode){ this._emoteRoom = M.roomCode; this._lastEmote = undefined; }
        if(!d || !d.emote) return;
        const em = d.emote;
        if(this._lastEmote === em.n) return;
        const first = this._lastEmote === undefined; this._lastEmote = em.n;
        if(first && Math.abs(this.now() - Number(em.ts)) > 4000) return;                // alte Emotes beim Beitritt nicht erneut abspielen
        const box = $('emoteFloat'); if(!box) return;
        const el = document.createElement('div'); el.className = 'emote-bubble';
        const name = (d.players && d.players[em.p]) || em.p;
        el.innerHTML = '<span class="emote-who">' + esc(name) + '</span> ' + esc(em.e);
        el.style.left = (8 + Math.floor(Math.random() * 55)) + '%';
        box.appendChild(el); setTimeout(() => { try { box.removeChild(el); } catch(e) {} }, 2600);
        if(this.sfx) this.sfx('ping');
    };
    function buildEmoteBar(){
        const bar = $('emoteBar'); if(!bar || bar.innerHTML) return;
        bar.innerHTML = EMOTES.map(e => `<button type="button" class="emote-btn" onclick="app.sendEmote('${e}')">${e}</button>`).join('') +
            PHRASES.map(p => `<button type="button" class="emote-phrase" onclick="app.sendEmote('${p}')">${esc(p)}</button>`).join('');
    }
    if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', buildEmoteBar); else buildEmoteBar();
})();