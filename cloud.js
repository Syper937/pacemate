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

  /* ---------- Konto-Bereich in den Optionen ---------- */
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const MSG = {
    'Invalid login credentials': 'E-Mail oder Passwort stimmt nicht.',
    'User already registered': 'Für diese E-Mail gibt es schon ein Konto. Bitte anmelden.',
    'Email not confirmed': 'Die E-Mail ist noch nicht bestätigt.'
  };
  const nice = e => MSG[e && e.message] || (/password/i.test(e && e.message) ? 'Das Passwort muss mindestens 6 Zeichen haben.' : (e && e.message) || 'Das hat nicht geklappt.');

  async function addUI() {
    const pop = document.getElementById('palPop');
    if (!pop || document.getElementById('pmAccount')) return;
    const box = document.createElement('div');
    box.id = 'pmAccount';
    const name = pop.querySelector('h3');
    pop.insertBefore(box, name ? name.nextSibling : pop.firstChild);
    // Überschrift „Optionen“ bleibt oben, Konto direkt darunter
    const u = await ready;
    if (u) {
      box.innerHTML = `<h3>Konto</h3>
        <p class="optnote">Angemeldet als <b>${esc(u.email || '')}</b>. Deine Läufe werden in deinem Konto gespeichert und sind auf allen Geräten gleich.</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin:0 4px 8px"><button type="button" class="btn ghost" id="pmLogout">Abmelden</button></div>`;
      box.querySelector('#pmLogout').addEventListener('click', async () => {
        if (!confirm('Abmelden? Deine Läufe bleiben im Konto gespeichert.')) return;
        try { localStorage.removeItem(CACHE); } catch {}
        await sb.auth.signOut(); reloadOnce();
      });
      return;
    }
    box.innerHTML = `<h3>Konto</h3>
      <p class="optnote">Mit einem Konto sind deine Läufe auf all deinen Geräten verfügbar und gehen nicht verloren. Nur du siehst sie.</p>
      <form id="pmLogin" style="display:grid;gap:8px;margin:0 4px 8px">
        <label class="f">E-Mail<input type="email" id="pmEmail" autocomplete="username" required></label>
        <label class="f">Passwort<input type="password" id="pmPw" autocomplete="current-password" minlength="6" required></label>
        <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" type="submit" style="background:var(--hot);border-color:var(--hot);color:light-dark(#fff,#1d1a17);padding:0 18px">Anmelden</button><button class="btn ghost" type="button" id="pmSignup" style="padding:0 18px">Konto erstellen</button></div>
        <p class="optnote" id="pmMsg" role="status" style="margin:0"></p>
      </form>`;
    const f = box.querySelector('#pmLogin'), msg = box.querySelector('#pmMsg');
    const val = () => ({ email: box.querySelector('#pmEmail').value.trim(), password: box.querySelector('#pmPw').value });
    const busy = on => f.querySelectorAll('button').forEach(b => { b.disabled = on; });
    f.addEventListener('submit', async e => {
      e.preventDefault(); busy(true); msg.textContent = 'Melde an …';
      const { error } = await sb.auth.signInWithPassword(val());
      busy(false);
      if (error) msg.textContent = nice(error); else { msg.textContent = 'Angemeldet.'; reloadOnce(); }
    });
    box.querySelector('#pmSignup').addEventListener('click', async () => {
      if (!f.reportValidity()) return;
      busy(true); msg.textContent = 'Lege Konto an …';
      const { data, error } = await sb.auth.signUp(val());
      busy(false);
      if (error) msg.textContent = nice(error);
      else if (!data.session) msg.textContent = 'Konto angelegt. Bitte bestätige die E-Mail, dann anmelden.';
      else { msg.textContent = 'Konto angelegt.'; reloadOnce(); }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addUI); else addUI();
})();
