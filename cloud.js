/* Pacemate Konto: Daten im eigenen Supabase-Konto statt nur im Browser.
   Stellt der App dieselbe Schnittstelle bereit wie die Claude-Datenbank
   (window.claude.use('db') → doc(...).get/set/delete, collection(...).onSnapshot).
   Ohne Anmeldung bleibt alles wie bisher lokal im Browser. */
(() => {
  const URL_ = 'https://fidqsmibinalyjisypfw.supabase.co';
  const KEY = 'sb_publishable_oLjmonkoxaifcaPtp3_5Iw_I3_uiNrZ'; // öffentlicher Schlüssel, Zugriff regelt Row Level Security
  if (!window.supabase || (window.claude && window.claude.use)) return; // im Claude-Artifact die eingebaute Datenbank nutzen
  const sb = window.supabase.createClient(URL_, KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });
  const CACHE = 'mp-cloud-cache';
  const cloud = window.pmCloud = { sb, user: null };

  const readCache = () => { try { return JSON.parse(localStorage.getItem(CACHE) || '{}'); } catch { return {}; } };
  const writeCache = o => { try { localStorage.setItem(CACHE, JSON.stringify(o)); } catch {} };
  const fail = e => { if (e) throw e; };

  function makeDb(uid) {
    const cache = readCache().uid === uid ? readCache() : { uid, rows: {} };
    const listeners = new Map(); // Sammlung → Rückrufe
    const snap = name => ({ docs: Object.entries(cache.rows).filter(([p]) => p.startsWith(name + '/'))
      .map(([p, d]) => ({ id: p.slice(name.length + 1), data: () => d })) });
    const emit = name => (listeners.get(name) || []).forEach(cb => { try { cb(snap(name)); } catch {} });
    const keep = () => writeCache(cache);
    async function refresh(name) {
      const { data, error } = await sb.from('docs').select('path,data').like('path', name + '/%');
      fail(error);
      Object.keys(cache.rows).filter(p => p.startsWith(name + '/')).forEach(p => delete cache.rows[p]);
      data.forEach(r => { cache.rows[r.path] = r.data; });
      keep(); emit(name);
    }
    // Änderungen von anderen Geräten live übernehmen
    let rt = null;
    const live = () => {
      if (rt) return;
      rt = sb.channel('docs-' + uid).on('postgres_changes', { event: '*', schema: 'public', table: 'docs', filter: 'user_id=eq.' + uid }, ev => {
        const path = (ev.new && ev.new.path) || (ev.old && ev.old.path);
        if (!path) { listeners.forEach((_, n) => refresh(n).catch(() => {})); return; }
        if (ev.eventType === 'DELETE') delete cache.rows[path]; else cache.rows[path] = ev.new.data;
        keep(); emit(path.split('/')[0]);
      }).subscribe();
    };
    // Nach Rückkehr ins Netz oder in die App neu laden
    const again = () => listeners.forEach((_, n) => refresh(n).catch(() => {}));
    addEventListener('online', again);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') again(); });

    return {
      doc(path) {
        return {
          async get() {
            const { data, error } = await sb.from('docs').select('data').eq('path', path).maybeSingle();
            if (error) { if (path in cache.rows) return { exists: true, data: () => cache.rows[path] }; throw error; }
            if (data) { cache.rows[path] = data.data; keep(); }
            return { exists: !!data, data: () => (data ? data.data : undefined) };
          },
          async set(obj) {
            const clean = JSON.parse(JSON.stringify(obj ?? {}));
            cache.rows[path] = clean; keep();
            const { error } = await sb.from('docs').upsert({ user_id: uid, path, data: clean }, { onConflict: 'user_id,path' });
            fail(error);
          },
          async delete() {
            delete cache.rows[path]; keep();
            const { error } = await sb.from('docs').delete().eq('path', path);
            fail(error);
          }
        };
      },
      collection(name) {
        return {
          onSnapshot(cb, onErr) {
            if (!listeners.has(name)) listeners.set(name, []);
            listeners.get(name).push(cb);
            // Sofort den zuletzt bekannten Stand zeigen (auch offline), dann frisch laden
            const known = readCache().uid === uid;
            if (known) setTimeout(() => cb(snap(name)), 0);
            refresh(name).catch(e => { if (!known && onErr) onErr(e); });
            live();
            return () => { const l = listeners.get(name) || []; l.splice(l.indexOf(cb), 1); };
          }
        };
      }
    };
  }

  // Beim ersten Anmelden: Läufe von diesem Gerät ins Konto übernehmen
  async function migrate(uid) {
    const flag = 'mp-cloud-migrated-' + uid;
    if (localStorage.getItem(flag)) return;
    let local = [];
    try { local = JSON.parse(localStorage.getItem('mp-races') || '[]'); } catch {}
    const { count, error } = await sb.from('docs').select('path', { count: 'exact', head: true }).like('path', 'races/%');
    if (error) return;
    if (local.length && !count && confirm(`${local.length} Läufe sind bisher nur auf diesem Gerät gespeichert. In dein Konto übernehmen?`)) {
      const rows = local.filter(r => r && r.id).map(({ id, ...data }) => ({ user_id: uid, path: 'races/' + id, data }));
      try { const p = JSON.parse(localStorage.getItem('mp-pref') || 'null'); if (p) rows.push({ user_id: uid, path: 'settings/home', data: p }); } catch {}
      const n = localStorage.getItem('mp-notes'); if (n) rows.push({ user_id: uid, path: 'settings/notes', data: { text: n } });
      const { error: e2 } = await sb.from('docs').upsert(rows, { onConflict: 'user_id,path' });
      if (e2) { alert('Übernehmen hat nicht geklappt: ' + e2.message); return; }
    }
    localStorage.setItem(flag, '1');
  }

  const ready = (async () => {
    try {
      const { data } = await sb.auth.getSession();
      cloud.user = data.session ? data.session.user : null;
    } catch { cloud.user = null; }
    // Offline mit gespeicherter Sitzung: trotzdem den Konto-Stand aus dem Zwischenspeicher nutzen
    if (!cloud.user) { try { const k = Object.keys(localStorage).find(k => /^sb-.*-auth-token$/.test(k)); const s = k && JSON.parse(localStorage.getItem(k)); if (s && s.user && !navigator.onLine) cloud.user = s.user; } catch {} }
    if (cloud.user) { try { await migrate(cloud.user.id); } catch {} }
    return cloud.user;
  })();
  cloud.ready = ready;

  window.claude = window.claude || {};
  window.claude.use = async name => {
    if (name !== 'db') return null;
    const u = await ready;
    return u ? makeDb(u.id) : null;
  };

  let reloading = false;
  const reloadOnce = () => { if (!reloading) { reloading = true; location.reload(); } };
  sb.auth.onAuthStateChange((ev, s) => {
    const was = cloud.user && cloud.user.id, now = s && s.user && s.user.id;
    if ((ev === 'SIGNED_IN' || ev === 'SIGNED_OUT') && was !== now && cloud.booted) reloadOnce();
  });
  ready.then(() => { cloud.booted = true; });

  /* ---------- Login-Seite vor der App ---------- */
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const MSG = {
    'Invalid login credentials': 'E-Mail oder Passwort stimmt nicht.',
    'Email not confirmed': 'Dieses Konto ist noch nicht freigeschaltet.',
    'New password should be different from the old password.': 'Das neue Passwort muss sich vom alten unterscheiden.'
  };
  const nice = e => { const m = e && e.message || ''; return MSG[m] || (/different from the old/i.test(m) ? MSG['New password should be different from the old password.'] : /at least|characters|weak/i.test(m) ? 'Das Passwort muss mindestens 8 Zeichen haben.' : /fetch|network/i.test(m) ? 'Keine Verbindung. Bitte später nochmal versuchen.' : m || 'Das hat nicht geklappt.'); };
  const needsNewPw = u => !!u && !(u.user_metadata && u.user_metadata.pw_set);
  const hasToken = (() => { try { return Object.keys(localStorage).some(k => /^sb-.*-auth-token$/.test(k)); } catch { return false; } })();

  // Sofort abdunkeln, wenn keine Sitzung gespeichert ist, damit die App nicht kurz aufblitzt
  const css = document.createElement('style');
  css.textContent = `html.pm-locked body>*:not(#pmGate){visibility:hidden}
#pmGate{position:fixed;inset:0;z-index:9999;display:grid;place-items:center;padding:24px;background:var(--bg,#fbf8f2);color:var(--ink,#2b2420);overflow:auto}
#pmGate .card{width:min(380px,100%);display:grid;gap:14px}
#pmGate .head{display:flex;align-items:center;gap:12px}
#pmGate .head svg{width:52px;height:52px}
#pmGate h1{margin:0;font:700 30px/1 'Barlow Condensed',Barlow,sans-serif}
#pmGate p{margin:0;color:var(--mut,#7a6e64);font-size:15px;line-height:1.45}
#pmGate label{display:grid;gap:6px;font-weight:600;font-size:14px}
#pmGate input{width:100%;max-width:none;box-sizing:border-box;min-height:48px;padding:10px 12px;border:1.5px solid var(--line,#e2d6c4);border-radius:12px;background:var(--card,#fff);color:inherit;font:inherit;font-size:16px}
#pmGate button[type=submit]{min-height:48px;border-radius:999px;border:0;background:var(--hot,#a8784a);color:light-dark(#fff,#1d1a17);font:600 16px Barlow,sans-serif;cursor:pointer}
#pmGate button[type=submit][disabled]{opacity:.6}
#pmGate .msg{min-height:1.4em;color:var(--bad,#b3412f)}
#pmGate .small{font-size:13px}`;
  document.head.appendChild(css);
  if (!hasToken) document.documentElement.classList.add('pm-locked');

  function gate(mode) {
    let g = document.getElementById('pmGate');
    if (!g) { g = document.createElement('div'); g.id = 'pmGate'; g.setAttribute('role', 'dialog'); g.setAttribute('aria-modal', 'true'); document.body.appendChild(g); }
    document.documentElement.classList.add('pm-locked');
    const logo = document.querySelector('#palBtn svg.logo');
    const head = `<div class="head">${logo ? logo.outerHTML : ''}<h1>Pacemate</h1></div>`;
    if (mode === 'login') {
      g.innerHTML = `<form class="card" id="pmGateForm">${head}
        <p>Dein Laufplaner: Termine, Training, Ergebnisse. Melde dich mit den Zugangsdaten an, die du bekommen hast.</p>
        <label>E-Mail<input type="email" id="pmGEmail" autocomplete="username" required></label>
        <label>Passwort<input type="password" id="pmGPw" autocomplete="current-password" required></label>
        <button type="submit">Anmelden</button>
        <p class="msg" role="status" id="pmGMsg"></p>
        <p class="small">Noch keinen Zugang? Frag die Person, die dich eingeladen hat. Passwort vergessen? Auch sie kann es zurücksetzen.</p>
      </form>`;
      eyes(g);
      const f = g.querySelector('form'), msg = g.querySelector('#pmGMsg'), btn = f.querySelector('button[type=submit]');
      f.addEventListener('submit', async e => {
        e.preventDefault(); btn.disabled = true; msg.textContent = '';
        const { error } = await sb.auth.signInWithPassword({ email: g.querySelector('#pmGEmail').value.trim(), password: g.querySelector('#pmGPw').value });
        btn.disabled = false;
        if (error) msg.textContent = nice(error); else reloadOnce();
      });
      setTimeout(() => g.querySelector('#pmGEmail').focus(), 50);
    } else {
      g.innerHTML = `<form class="card" id="pmGateForm">${head}
        <p>Willkommen! Bitte leg jetzt dein eigenes Passwort fest. Das Startpasswort gilt danach nicht mehr.</p>
        <input type="email" autocomplete="username" value="${esc(cloud.user.email || '')}" hidden>
        <label>Neues Passwort<input type="password" id="pmGPw1" autocomplete="new-password" minlength="8" required></label>
        <label>Neues Passwort wiederholen<input type="password" id="pmGPw2" autocomplete="new-password" minlength="8" required></label>
        <button type="submit">Passwort speichern</button>
        <p class="msg" role="status" id="pmGMsg"></p>
      </form>`;
      eyes(g);
      const f = g.querySelector('form'), msg = g.querySelector('#pmGMsg'), btn = f.querySelector('button[type=submit]');
      f.addEventListener('submit', async e => {
        e.preventDefault();
        const a = g.querySelector('#pmGPw1').value, b = g.querySelector('#pmGPw2').value;
        if (a !== b) { msg.textContent = 'Die beiden Passwörter sind nicht gleich.'; return; }
        btn.disabled = true; msg.textContent = '';
        const { data, error } = await sb.auth.updateUser({ password: a, data: { pw_set: true } });
        btn.disabled = false;
        if (error) { msg.textContent = nice(error); return; }
        cloud.user = data.user; ungate();
      });
      setTimeout(() => g.querySelector('#pmGPw1').focus(), 50);
    }
  }
  // Augen-Knopf neben jedem Passwortfeld: Eingabe sichtbar machen
  const EYE = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  const EYE_OFF = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 5.1A10.6 10.6 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a10 10 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';
  function eyes(root) {
    root.querySelectorAll('input[type=password]').forEach(inp => {
      if (inp.parentNode.classList && inp.parentNode.classList.contains('pmPwBox')) return;
      const box = document.createElement('span'); box.className = 'pmPwBox';
      box.style.cssText = 'position:relative;display:block';
      inp.parentNode.insertBefore(box, inp); box.appendChild(inp);
      inp.style.paddingRight = '48px'; inp.style.width = '100%'; inp.style.maxWidth = 'none'; inp.style.boxSizing = 'border-box';
      const b = document.createElement('button'); b.type = 'button';
      b.style.cssText = 'all:unset;position:absolute;right:6px;top:50%;transform:translateY(-50%);width:40px;height:40px;display:grid;place-items:center;cursor:pointer;color:var(--mut,#7a6e64);border-radius:999px';
      const set = show => { inp.type = show ? 'text' : 'password'; b.innerHTML = show ? EYE_OFF : EYE; b.setAttribute('aria-label', show ? 'Passwort verbergen' : 'Passwort anzeigen'); b.title = b.getAttribute('aria-label'); b.setAttribute('aria-pressed', String(show)); };
      b.addEventListener('click', () => { const pos = inp.selectionStart; set(inp.type === 'password'); inp.focus(); try { inp.setSelectionRange(pos, pos); } catch {} });
      set(false); box.appendChild(b);
    });
  }
  function ungate() { const g = document.getElementById('pmGate'); if (g) g.remove(); document.documentElement.classList.remove('pm-locked'); }

  async function changePwForm(box) {
    const wrap = box.querySelector('#pmPwWrap');
    if (wrap.innerHTML) { wrap.innerHTML = ''; return; }
    wrap.innerHTML = `<form style="display:grid;gap:8px;margin:0 4px 8px">
        <input type="email" autocomplete="username" value="${esc(cloud.user.email || '')}" hidden>
        <label class="f">Neues Passwort<input type="password" autocomplete="new-password" minlength="8" required></label>
        <label class="f">Wiederholen<input type="password" autocomplete="new-password" minlength="8" required></label>
        <div><button class="btn" type="submit" style="background:var(--hot);border-color:var(--hot);color:light-dark(#fff,#1d1a17);padding:0 18px">Speichern</button></div>
        <p class="optnote" role="status" style="margin:0"></p></form>`;
    eyes(wrap);
    const f = wrap.querySelector('form'), [p1, p2] = f.querySelectorAll('input[type=password]'), msg = f.querySelector('p');
    f.addEventListener('submit', async e => {
      e.preventDefault();
      if (p1.value !== p2.value) { msg.textContent = 'Die beiden Passwörter sind nicht gleich.'; return; }
      f.querySelector('button[type=submit]').disabled = true;
      const { error } = await sb.auth.updateUser({ password: p1.value, data: { pw_set: true } });
      f.querySelector('button[type=submit]').disabled = false;
      if (error) msg.textContent = nice(error); else { msg.textContent = 'Neues Passwort gespeichert.'; p1.value = p2.value = ''; }
    });
    p1.focus();
  }

  async function addUI() {
    const u = await ready;
    if (!u) { gate('login'); return; }
    if (needsNewPw(u)) gate('newpw'); else ungate();
    const pop = document.getElementById('palPop');
    if (!pop || document.getElementById('pmAccount')) return;
    const box = document.createElement('div');
    box.id = 'pmAccount';
    const h = pop.querySelector('h3');
    pop.insertBefore(box, h ? h.nextSibling : pop.firstChild);
    box.innerHTML = `<h3>Konto</h3>
      <p class="optnote">Angemeldet als <b>${esc(u.email || '')}</b>. Deine Läufe sind in deinem Konto gespeichert und auf allen Geräten gleich. Nur du siehst sie.</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin:0 4px 8px"><button type="button" class="btn ghost" id="pmPwBtn" style="padding:0 18px">Passwort ändern</button><button type="button" class="btn ghost" id="pmLogout" style="padding:0 18px">Abmelden</button></div>
      <div id="pmPwWrap"></div>`;
    box.querySelector('#pmPwBtn').addEventListener('click', () => changePwForm(box));
    box.querySelector('#pmLogout').addEventListener('click', async () => {
      if (!confirm('Abmelden? Deine Läufe bleiben im Konto gespeichert.')) return;
      try { localStorage.removeItem(CACHE); } catch {}
      await sb.auth.signOut(); reloadOnce();
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addUI); else addUI();
})();
