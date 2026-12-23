/* PLAYVERSE – News-Seite
   1) Eingebaute News (BUILTIN, hier im Code pflegen)  2) Live-News aus Firebase: playverseNews (vom Admin per PIN)  */
(function(){
  const app = window.app;
  if(!app) return;

  // ---- Hier neue Einträge oben ergänzen (ts = Date.UTC(Jahr, Monat-1, Tag, Stunde)) ----
  const BUILTIN = [
    { ts: Date.UTC(2026, 11, 19, 12), tag: 'NEU',    title: 'Turbo-Kicker 3D und Werbe-Verwaltung',
      text: 'Neu: Auto-Fußball in 3D für 2–6 Spieler (Team Blau gegen Team Orange). Außerdem können Admins im Dashboard jetzt eigene, klar gekennzeichnete Anzeigen einspielen – VIP-Mitglieder sehen keine Werbung.' },
    { ts: Date.UTC(2026, 11, 18, 12), tag: 'NEU',    title: 'Parkour-Rennen 3D, neue Einladung und Maus-Empfindlichkeit',
      text: 'Neu: das Parkour-Rennen 3D (2–6 Spieler) mit Checkpoints. Einladen geht jetzt über einen Knopf „Freunde einladen“ mit Ausklappmenü, und die Maus-Empfindlichkeit für die 3D-Spiele lässt sich in den Einstellungen und direkt im Spiel einstellen – sie wird in deinem Account gespeichert.' },
    { ts: Date.UTC(2026, 11, 17, 12), tag: 'NEU',    title: 'Zwei neue 3D-Spiele: Sternenjäger und Lichtband-Arena',
      text: 'Im Sternenjäger 3D fliegst du frei durch den Weltraum, weichst Asteroiden aus und jagst deine Gegner mit Lasern (2–6 Spieler). In der Lichtband-Arena 3D ziehst du eine Lichtwand hinter dir her – wer eine Wand berührt, ist raus; drei Rundensiege gewinnen.' },
    { ts: Date.UTC(2026, 11, 16, 12), tag: 'NEU',    title: 'Block-Shooter 3D: Ego-Shooter im Blöckchen-Look',
      text: 'Neu im Mehrspieler-Bereich: der Block-Shooter 3D für 2–6 Spieler. Drei Waffen, Kopftreffer, Springen und Karten aus Klötzchen – wer zuerst 15 Abschüsse hat, gewinnt. Außerdem behoben: Die Tabs „Lokal & Solo“ und „Mehrspieler“ zeigen jetzt wieder nur die jeweilige Liste.' },
    { ts: Date.UTC(2026, 10, 27, 12), tag: 'NEU',    title: 'Jetzt in 3D: Panzer-Arena und Kart-Rennen',
      text: 'Zwei echte 3D-Mehrspieler-Spiele für 2–6 Spieler: In der Panzer-Arena 3D kämpft ihr um Abschüsse, beim Kart-Rennen 3D rast ihr 3 Runden über eine zufällige Strecke. Dazu: private Nachrichten, Tickets verschenken, Benachrichtigungen und Emotes im Raum.' },
    { ts: Date.UTC(2026, 10, 17, 12), tag: 'NEU',    title: 'Clan-Bosse, Neon-Sprint, Schläger-Duell & Lichtband-Duell',
      text: 'Jede Woche wartet auf jeden Clan ein Boss – sein Schaden ist die XP aller Mitglieder, die Belohnung gibt es für alle. Dazu das Rennspiel Neon-Sprint (Solo) sowie Schläger-Duell (2 Spieler) und Lichtband-Duell (2–4 Spieler) in Echtzeit!' },
    { ts: Date.UTC(2026, 10, 16, 12), tag: 'NEU',    title: 'Meisterschaft & Prestige',
      text: 'Jedes Spiel hat jetzt 5 Meisterschafts-Stufen von Bronze bis Diamant – mit Tickets und XP bei jeder Stufe. Wer Level 100 erreicht, kann ein Prestige starten: Neustart mit dauerhaftem XP-Bonus und exklusiven Gegenständen. Außerdem gibt es eine freundliche Pausen-Erinnerung (in den Einstellungen abschaltbar).' },
    { ts: Date.UTC(2026, 10, 15, 18), tag: 'NEU',    title: 'Sounds, Musik, Farbthemen & Handy-App',
      text: 'Unter ⚙️ findest du jetzt Soundeffekte, Hintergrundmusik (Chill, Arcade, Fokus), 6 Farbthemen und Vibration. PLAYVERSE lässt sich außerdem als App auf dem Handy installieren und startet auch offline.' },
    { ts: Date.UTC(2026, 10, 15, 12), tag: 'NEU',    title: '4 neue Mehrspieler-Spiele',
      text: 'Zeichnen-Duell (2–6 Spieler: einer zeichnet, alle raten), Dame, Reversi und Käsekästchen warten im Mehrspieler-Tab. Raum erstellen, Code teilen, losspielen!' },
    { ts: Date.UTC(2026, 10, 14, 18), tag: 'NEU',    title: 'Level, Quests & Saison-Pass',
      text: 'Sammle XP, steige im Level auf und erhalte bei jedem Level Tickets. Jeden Tag warten 3 neue Quests, und der monatliche Saison-Pass mit 20 Stufen bringt Tickets und exklusive Titel – VIPs bekommen eine Extra-Belohnungsreihe!' },
    { ts: Date.UTC(2026, 10, 14, 12), tag: 'NEU',    title: 'Profile, Wochen-Turnier, Events & Clans',
      text: 'Klicke auf einen Namen, um das Profil zu öffnen. Jede Woche gibt es ein neues Turnier-Spiel mit Ticket-Preisen für die Top 3. Gründe einen Clan und zeige dein Kürzel [TAG] überall. Dazu kommen Events wie Doppel-Tickets – schau im Bereich „Turniere“ vorbei!' },
    { ts: Date.UTC(2026, 10, 13, 18), tag: 'NEU',    title: 'Shop, Tagesbelohnung & Erfolge',
      text: 'Hol dir jeden Tag Gratis-Tickets (je länger deine Serie, desto mehr – VIP +50 %). Im neuen Shop kaufst du Namensfarben, Titel, Avatare und den Doppel-Bonus. 14 Erfolge bringen zusätzliche Tickets!' },
    { ts: Date.UTC(2026, 10, 13, 12), tag: 'NEU',    title: 'Action-Paket: Neon Arena, Space Shooter & Schlangen-Duell',
      text: 'Zwei neue Solo-Shooter (Top-Down-Arena mit Wellen und Powerups, vertikaler Space Shooter mit Bossen) und Schlangen-Duell: Echtzeit-Duell für 2 Spieler im Mehrspieler-Tab!' },
    { ts: Date.UTC(2026, 10, 12, 18), tag: 'NEU',    title: '4 neue Arcade-Klassiker',
      text: 'Punkte-Jäger, Fass-Aufstieg, Teich-Hopser und Meteor-Sturm sind jetzt als Solo-Spiele dabei – mit Bestenliste und Ticket-Bonus nach der Runde.' },
    { ts: Date.UTC(2026, 10, 12, 17), tag: 'NEU',    title: 'Brettspiele online',
      text: 'Heimweg-Hatz (2–4 Spieler) und Mühle (2 Spieler) warten im Mehrspieler-Tab. Raum erstellen, Code teilen, los geht’s!' },
    { ts: Date.UTC(2026, 10, 12, 12), tag: 'VIP',    title: 'VIP-Rang ist da',
      text: 'Im Ticket-Menü kannst du dir für 100 Arcade-Tickets 30 Tage VIP kaufen. Dein goldener VIP-Stern erscheint im Header, im Chat, in der Freundesliste und in den Bestenlisten.' },
    { ts: Date.UTC(2026, 10, 12, 11), tag: 'UPDATE', title: 'Bestenlisten für 20+ Spiele',
      text: 'Wähle in der Bestenliste dein Spiel aus. Highscores werden jetzt zuverlässig gespeichert und korrekt sortiert.' },
    { ts: Date.UTC(2026, 10, 12, 10), tag: 'FIX',    title: 'Public Chat & Ticket-Button repariert',
      text: 'Der Chat synchronisiert wieder, und der Abschluss-Bonus nach einem Spiel funktioniert mit Wartezeit-Anzeige und Tageslimit.' }
  ];

  const TAG_COL = { NEU:'#b8f36b', UPDATE:'#66e3ff', FIX:'#ffb347', VIP:'#ffd36b', EVENT:'#ff6fa5', INFO:'#c9a0ff' };
  app.newsDb = {};
  app.newsAdmin = false;

  app.allNews = function(){
    const list = BUILTIN.map((n, i) => Object.assign({ _id: 'b' + i, builtin: true }, n));
    Object.keys(app.newsDb || {}).forEach(k => {
      const v = app.newsDb[k];
      if(v && v.title) list.push({ _id: k, builtin: false, ts: Number(v.ts) || 0, tag: v.tag || 'INFO', title: v.title, text: v.text || '' });
    });
    return list.sort((a, b) => b.ts - a.ts);
  };
  app.updateNewsBadge = function(){
    const b = document.getElementById('newsBadge');
    if(!b) return;
    const latest = (app.allNews()[0] || {}).ts || 0;
    let seen = 0; try { seen = Number(localStorage.getItem('pv_news_seen') || 0); } catch(e) {}
    b.style.display = latest > seen ? 'inline-block' : 'none';
  };
  app.renderNews = function(){
    const box = document.getElementById('newsList');
    if(!box) return;
    const list = app.allNews();
    box.innerHTML = list.map(n => {
      const col = TAG_COL[n.tag] || TAG_COL.INFO;
      const del = (app.isAdmin && !n.builtin) ? `<button class="btn" style="padding:3px 9px;font-size:11px" onclick="app.deleteNews('${app.escapeHtml(n._id)}')">🗑 Löschen</button>` : '';
      return `<article class="news-item" style="border:1px solid #2a3560;border-left:4px solid ${col};border-radius:12px;padding:14px 16px;margin-bottom:12px;background:#121935">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:6px">
          <span><span class="pill" style="display:inline;padding:2px 9px;font-size:10px;font-weight:800;color:#0a0d1e;background:${col}">${app.escapeHtml(n.tag)}</span>
          <span class="muted" style="font-size:12px;margin-left:8px">${new Date(n.ts).toLocaleDateString('de-DE', { day:'2-digit', month:'long', year:'numeric' })}</span></span>${del}
        </div>
        <h3 style="margin:0 0 6px;font-size:17px">${app.escapeHtml(n.title)}</h3>
        <div style="font-size:14px;line-height:1.5;white-space:pre-wrap;color:#cfd6f5">${app.escapeHtml(n.text)}</div>
      </article>`;
    }).join('') || '<div class="muted">Noch keine News.</div>';
  };
  app.openNews = function(){
    app.clrAll();
    document.querySelectorAll('.view').forEach(x => x.classList.remove('active'));
    const v = document.getElementById('news');
    if(v) v.classList.add('active');
    app.renderNews();
    const latest = (app.allNews()[0] || {}).ts || 0;
    try { localStorage.setItem('pv_news_seen', String(latest)); } catch(e) {}
    app.updateNewsBadge();
  };
  app.deleteNews = function(id){
    if(!db || !app.isAdmin || !confirm('Diese News wirklich löschen?')) return;
    db.ref('playverseNews/' + id).remove().catch(err => app.dbErr('News löschen', err));
  };

  function listen(){
    if(typeof db === 'undefined' || !db) { app.updateNewsBadge(); return; }
    db.ref('playverseNews').limitToLast(30).on('value', s => {
      app.newsDb = s.val() || {};
      app.updateNewsBadge();
      const v = document.getElementById('news');
      if(v && v.classList.contains('active')) app.renderNews();
    }, err => console.warn('[PLAYVERSE] News-Listener:', err));
    app.updateNewsBadge();
  }
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', listen); else listen();
})();