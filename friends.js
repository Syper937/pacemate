/* Pacemate Freunde: mit anderen Konten verbinden und sehen, wer bei welchem Lauf angemeldet ist.
   Freunde sehen voneinander nur angemeldete, anstehende Läufe (Name, Datum, Strecke, Ort, Website).
   Das regelt die Datenbank (Tabelle friendships + Funktionen friend_*), nicht dieser Code.
   Ist ein Freund beim gleichen Lauf angemeldet, zeigt die App einen Hinweis und markiert den Lauf. */
(() => {
  const cloud = window.pmCloud;
  if (!cloud || !cloud.sb) return;
  const sb = cloud.sb;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtDate = s => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ''); return m ? `${+m[3]}.${+m[2]}.${m[1]}` : ''; };

  const openF = new Set(); // aufgeklappte Freunde
  let me = null, friends = [], fraces = [], mine = [], matches = new Map(); // eigene Lauf-ID → [Freund, …]
  const CACHE = () => 'pm-friends-' + me.id;
  const SEEN = () => 'pm-friends-seen-' + me.id;
  const nameOf = f => f.display_name || (f.email || '').split('@')[0];

  /* ---------- gleicher Lauf? ---------- */
  // Gleiches Datum und entweder gleiche Website, gleicher Name (ohne Klammerzusatz), ein gemeinsames, aussagekräftiges
  // Wort im Namen oder, im selben Ort, ein gemeinsames Kürzel wie „ASV“.
  const STOP = new Set(['marathon', 'halbmarathon', 'lauf', 'laufs', 'run', 'running', 'staffel', 'firmenlauf', 'läufer', 'läuferin',
    'volkslauf', 'stadtlauf', 'city', 'trail', 'race', 'nachtlauf', 'night']);
  const words = s => new Set(String(s || '').toLowerCase().normalize('NFC').split(/[^a-zäöüß0-9]+/)
    .filter(w => w.length >= 5 && !/^\d+$/.test(w) && !STOP.has(w)));
  const plain = s => String(s || '').toLowerCase().normalize('NFC').replace(/\([^)]*\)/g, ' ').replace(/[^a-zäöüß0-9]+/g, ' ').trim();
  const FILL = new Set(['der', 'die', 'das', 'des', 'dem', 'den', 'und', 'von', 'vom', 'zum', 'zur', 'bei', 'beim', 'für', 'mit', 'the', 'and']);
  const shorts = (s, city) => { const c = new Set(plain(city).split(' ')); return new Set(plain(s).split(' ').filter(w => w.length >= 3 && !/^\d+$/.test(w) && !STOP.has(w) && !FILL.has(w) && !c.has(w))); };
  const site = u => { try { const x = new URL(u); return (x.hostname.replace(/^www\./, '') + x.pathname.replace(/\/+$/, '')).toLowerCase(); } catch { return ''; } };
  const host = u => { try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };
  function same(a, b) {
    if (!a.date || !b.date || a.date.slice(0, 10) !== b.date.slice(0, 10)) return false;
    if (a.url && b.url && (site(a.url) === site(b.url) || host(a.url) === host(b.url))) return true;
    const wa = words(a.name), wb = words(b.name);
    for (const w of wa) if (wb.has(w)) return true;
    const pa = plain(a.name);
    if (pa.includes(' ') && pa === plain(b.name)) return true;
    if (plain(a.city) && plain(a.city) === plain(b.city)) {
      const kb = shorts(b.name, b.city);
      for (const w of shorts(a.name, a.city)) if (kb.has(w)) return true;
    }
    return false;
  }

  /* ---------- Daten laden ---------- */
  async function load() {
    const [l, r, m] = await Promise.all([
      sb.rpc('friend_list'),
      sb.rpc('friend_races'),
      sb.from('docs').select('path,data').like('path', 'races/%')
    ]);
    if (l.error || r.error || m.error) throw (l.error || r.error || m.error);
    friends = l.data || []; fraces = r.data || [];
    mine = (m.data || []).map(x => ({ id: x.path.slice(6), ...x.data })).filter(x => x.registered && !x.sample);
    try { localStorage.setItem(CACHE(), JSON.stringify({ friends, fraces, mine })); } catch {}
    compute();
  }
  function fromCache() {
    try { const c = JSON.parse(localStorage.getItem(CACHE()) || 'null'); if (c) { ({ friends, fraces, mine } = c); compute(); } } catch {}
  }
  function compute() {
    const byId = new Map(friends.filter(f => f.status === 'accepted').map(f => [f.friend_id, f]));
    matches = new Map();
    for (const r of mine) for (const fr of fraces) {
      const f = byId.get(fr.friend_id);
      if (f && same(r, fr)) {
        const l = matches.get(r.id) || [];
        if (!l.some(x => x.friend_id === f.friend_id)) l.push(f);
        matches.set(r.id, l);
      }
    }
    render(); mark(); notify();
  }

  /* ---------- Hinweis bei neuem gemeinsamen Lauf ---------- */
  function notify() {
    let seen; try { seen = new Set(JSON.parse(localStorage.getItem(SEEN()) || '[]')); } catch { seen = new Set(); }
    const fresh = [];
    for (const [rid, fs] of matches) for (const f of fs) {
      const k = rid + '|' + f.friend_id;
      if (!seen.has(k)) { fresh.push([mine.find(r => r.id === rid), f]); seen.add(k); }
    }
    // Eingehende Anfragen einmal melden
    const reqs = friends.filter(f => f.status === 'pending' && f.incoming && !seen.has('req|' + f.id));
    reqs.forEach(f => seen.add('req|' + f.id));
    const lines = fresh.filter(([r]) => r).map(([r, f]) => `<b>${esc(nameOf(f))}</b> ist auch beim <b>${esc(r.name || 'Lauf')}</b> am ${esc(fmtDate(r.date))} angemeldet.`);
    reqs.forEach(f => lines.push(`<b>${esc(nameOf(f))}</b> möchte sich mit dir verbinden. Annehmen kannst du unter ⚙ Optionen → Freunde.`));
    if (!lines.length) return;
    try { localStorage.setItem(SEEN(), JSON.stringify([...seen])); } catch {}
    banner(lines);
  }
  function banner(lines) {
    let b = document.getElementById('pmFrBanner');
    if (!b) {
      b = document.createElement('div'); b.id = 'pmFrBanner'; b.setAttribute('role', 'status');
      document.body.appendChild(b);
    }
    b.innerHTML = `<div class="i" aria-hidden="true">👟</div><div class="t">${lines.map(l => `<p>${l}</p>`).join('')}</div><button type="button" aria-label="Hinweis schließen">OK</button>`;
    b.querySelector('button').addEventListener('click', () => b.remove());
  }

  /* ---------- Markierung an den eigenen Läufen ---------- */
  function mark() {
    document.querySelectorAll('#list .card[data-id]').forEach(c => {
      const fs = matches.get(c.dataset.id), old = c.querySelector('.pmFrTag');
      const txt = fs && fs.length ? 'Auch dabei: ' + fs.map(nameOf).join(', ') : '';
      if (old && old.dataset.t === txt) return;
      if (old) old.remove();
      if (!txt) return;
      const s = document.createElement('span'); s.className = 'tag pmFrTag'; s.dataset.t = txt; s.textContent = '👟 ' + txt;
      c.appendChild(s);
    });
  }

  /* ---------- Bereich „Freunde“ in den Optionen ---------- */
  function render() {
    const box = document.getElementById('pmFriends');
    if (!box) return;
    const acc = friends.filter(f => f.status === 'accepted');
    const inc = friends.filter(f => f.status === 'pending' && f.incoming);
    const out = friends.filter(f => f.status === 'pending' && !f.incoming);
    const byF = id => fraces.filter(r => r.friend_id === id);
    const raceLine = r => `${esc(fmtDate(r.date))} · ${esc(r.name || 'Lauf')}${mine.some(m => same(m, r)) ? ' <b>· du auch 🎉</b>' : ''}`;
    box.querySelector('#pmFrList').innerHTML =
      inc.map(f => `<div class="pmFrRow"><div><b>${esc(nameOf(f))}</b><small>${esc(f.email)} möchte sich verbinden</small></div>
        <span><button type="button" class="pmB pri" data-acc="${f.id}">Annehmen</button><button type="button" class="pmB" data-del="${f.id}" data-who="${esc(nameOf(f))}" data-kind="in">Ablehnen</button></span></div>`).join('') +
      acc.map(f => { const rs = byF(f.friend_id), both = rs.filter(r => mine.some(m => same(m, r))).length, op = openF.has(f.friend_id);
        const sum = rs.length ? `${rs.length} anstehende${rs.length === 1 ? 'r Lauf' : ' Läufe'}${both ? `, ${both} mit dir` : ''}` : 'Gerade bei keinem anstehenden Lauf angemeldet';
        return `<div class="pmFrRow"><div><b>${esc(nameOf(f))}</b><small>${esc(f.email)}</small>
        ${rs.length ? `<button type="button" class="pmFrTog" data-tog="${esc(f.friend_id)}" aria-expanded="${op}"><i aria-hidden="true">${op ? '▾' : '▸'}</i> ${esc(sum)}</button><ul${op ? '' : ' hidden'}>${rs.map(r => `<li>${raceLine(r)}</li>`).join('')}</ul>` : `<small>${sum}.</small>`}</div>
        <span><button type="button" class="pmB" data-del="${f.id}" data-who="${esc(nameOf(f))}" data-kind="acc">Entfernen</button></span></div>`; }).join('') +
      out.map(f => `<div class="pmFrRow"><div><b>${esc(f.email)}</b><small>Anfrage gesendet, wartet auf Bestätigung</small></div>
        <span><button type="button" class="pmB" data-del="${f.id}" data-who="${esc(f.email)}" data-kind="out">Zurückziehen</button></span></div>`).join('') ||
      '<p class="optnote">Noch keine Freunde verbunden.</p>';
  }

  function addUI() {
    const pop = document.getElementById('palPop'), acc = document.getElementById('pmAccount');
    if (!pop || !acc || document.getElementById('pmFriends')) return !!document.getElementById('pmFriends');
    const box = document.createElement('div'); box.id = 'pmFriends';
    acc.after(box);
    const dn = (me.user_metadata && me.user_metadata.display_name) || '';
    box.innerHTML = `<h3>Freunde</h3>
      <p class="optnote">Verbinde dich mit Freunden, die auch Pacemate nutzen. Ihr seht gegenseitig nur, bei welchen Läufen ihr angemeldet seid, sonst nichts. Seid ihr beim gleichen Lauf, bekommst du hier in der App einen Hinweis.</p>
      <form id="pmFrName" class="pmFrForm"><label class="f">Dein Name für Freunde<input id="pmFrNameIn" autocomplete="nickname" maxlength="40" placeholder="z. B. Vorname" value="${esc(dn)}"></label><button type="submit" class="pmB">Speichern</button></form>
      <form id="pmFrAdd" class="pmFrForm"><label class="f">Freunde suchen<input type="email" id="pmFrEmail" autocomplete="off" required placeholder="E-Mail des Freundes"></label><button type="submit" class="pmB pri">Anfragen</button></form>
      <p class="optnote" role="status" id="pmFrMsg"></p>
      <div id="pmFrList"></div>`;
    const msg = box.querySelector('#pmFrMsg');
    box.querySelector('#pmFrName').addEventListener('submit', async e => {
      e.preventDefault();
      const v = box.querySelector('#pmFrNameIn').value.trim();
      const { data, error } = await sb.auth.updateUser({ data: { display_name: v } });
      msg.textContent = error ? 'Speichern hat nicht geklappt.' : 'Name gespeichert. So sehen dich deine Freunde.';
      if (!error) me = data.user;
    });
    box.querySelector('#pmFrAdd').addEventListener('submit', async e => {
      e.preventDefault();
      const inp = box.querySelector('#pmFrEmail'), btn = e.target.querySelector('button');
      btn.disabled = true; msg.textContent = '';
      const { data, error } = await sb.rpc('friend_request', { p_email: inp.value });
      btn.disabled = false;
      if (error) { msg.textContent = /fetch|network/i.test(error.message) ? 'Keine Verbindung. Bitte später nochmal versuchen.' : 'Das hat nicht geklappt.'; return; }
      msg.textContent = {
        sent: 'Anfrage gesendet. Sobald sie angenommen ist, seht ihr eure Läufe.',
        accepted: 'Ihr seid jetzt verbunden.',
        pending: 'Eine Anfrage läuft schon.',
        friends: 'Ihr seid schon verbunden.',
        unknown: 'Zu dieser E-Mail gibt es kein Pacemate-Konto.',
        self: 'Das ist deine eigene E-Mail.'
      }[data] || '';
      if (data === 'sent' || data === 'accepted') inp.value = '';
      refresh();
    });
    box.addEventListener('click', async e => {
      const tg = e.target.closest('[data-tog]');
      if (tg) { // in place auf- und zuklappen, damit die Optionen offen bleiben
        const id = tg.dataset.tog, op = !openF.has(id); op ? openF.add(id) : openF.delete(id);
        tg.setAttribute('aria-expanded', op); tg.querySelector('i').textContent = op ? '▾' : '▸';
        const ul = tg.nextElementSibling; if (ul) ul.hidden = !op;
        return;
      }
      const a = e.target.closest('[data-acc]'), d = e.target.closest('[data-del]');
      if (a) { a.disabled = true; await sb.rpc('friend_accept', { p_id: +a.dataset.acc }); refresh(); }
      if (d) {
        const q = { acc: `${d.dataset.who} als Freund entfernen? Ihr seht dann eure Läufe nicht mehr.`, in: `Anfrage von ${d.dataset.who} ablehnen?`, out: `Anfrage an ${d.dataset.who} zurückziehen?` }[d.dataset.kind];
        if (!confirm(q)) return;
        d.disabled = true; await sb.from('friendships').delete().eq('id', +d.dataset.del); refresh();
      }
    });
    render();
    return true;
  }

  const css = document.createElement('style');
  css.textContent = `#pmFriends .pmFrForm{display:flex;gap:8px;align-items:flex-end;margin:0 4px 8px}
#pmFriends .pmFrForm label{flex:1;margin:0}
#pmFriends button.pmB{display:inline-flex;align-items:center;justify-content:center;flex:none;min-height:44px;padding:0 16px;border-radius:999px;border:1.5px solid var(--line);background:transparent;color:var(--ink);font:600 14px Barlow,sans-serif;cursor:pointer}
#pmFriends button.pmB.pri{background:var(--hot);border-color:var(--hot);color:light-dark(#fff,#1d1a17)}
#pmFriends button.pmB:disabled{opacity:.6}
#pmFrList{display:grid;gap:6px;margin:0 4px 8px}
.pmFrRow{display:flex;gap:8px;justify-content:space-between;align-items:flex-start;padding:8px 10px;border:1.5px solid var(--line);border-radius:12px}
.pmFrRow small{display:block;color:var(--mut);font-size:13px}
#pmFriends button.pmFrTog{display:block;min-height:0;width:auto;margin:4px 0 0;padding:6px 0;border:0;border-radius:0;background:none;text-align:left;font-family:inherit;font-size:14px;font-weight:600;color:var(--hot);cursor:pointer}
#pmFriends button.pmFrTog:focus-visible{outline:2px solid var(--hot);outline-offset:2px;border-radius:4px}
#pmFriends button.pmFrTog i{all:unset;display:inline;font-style:normal}
.pmFrRow ul{margin:4px 0 0;padding-left:18px;font-size:14px}
.pmFrRow>span{display:flex;flex-direction:column;gap:6px}
#pmFriends .pmFrRow button.pmB{min-height:40px;padding:0 12px}
.pmFrTag{margin-inline-start:6px;color:var(--hot)}
#pmFrBanner{position:fixed;left:50%;top:12px;transform:translateX(-50%);z-index:50;width:min(520px,calc(100% - 24px));box-sizing:border-box;display:flex;gap:12px;align-items:center;padding:12px 12px 12px 16px;border-radius:14px;background:var(--ink,#2b2420);color:var(--bg,#fbf8f2);box-shadow:0 6px 24px rgba(0,0,0,.2)}
#pmFrBanner .i{font-size:24px}
#pmFrBanner .t{flex:1}
#pmFrBanner p{margin:0;line-height:1.4}
#pmFrBanner p+p{margin-top:6px}
#pmFrBanner button{min-height:40px;min-width:48px;border:0;border-radius:999px;background:var(--hot,#a8784a);color:light-dark(#fff,#1d1a17);font:600 15px Barlow,sans-serif;cursor:pointer}`;
  document.head.appendChild(css);

  let busy = false;
  async function refresh() { if (busy || !navigator.onLine) return; busy = true; try { await load(); } catch {} busy = false; }

  (async () => {
    me = await cloud.ready;
    if (!me) return;
    if (document.readyState === 'loading') await new Promise(r => document.addEventListener('DOMContentLoaded', r, { once: true }));
    fromCache();
    // Optionen-Bereich und Markierungen nachziehen, sobald die App ihre Liste neu zeichnet
    let t;
    new MutationObserver(() => { clearTimeout(t); t = setTimeout(() => { addUI(); mark(); }, 50); })
      .observe(document.body, { childList: true, subtree: true });
    addUI();
    refresh();
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refresh(); });
    addEventListener('online', refresh);
    setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, 5 * 60 * 1000);
  })();
})();
