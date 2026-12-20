/* Pacemate Web-App-Ergänzungen: Service Worker + Daten sichern/übertragen */
(() => {
  if ('serviceWorker' in navigator) {
    addEventListener('load', () => navigator.serviceWorker.register('./sw.js').then(reg => reg.update()).catch(() => {}));
    // Neue Version aktiv: einmal neu laden, damit sie sofort gilt
    let reloaded = false;
    if (navigator.serviceWorker.controller) navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloaded) { reloaded = true; location.reload(); } });
  }
  const KEYS = ['mp-races', 'mp-pref', 'mp-notes', 'mp-pal'];
  const stamp = () => new Date().toISOString().slice(0, 10);

  function collect() {
    // Aktuellen Stand aus der App nehmen, sonst aus dem Browser-Speicher
    const out = { app: 'pacemate', version: 1, exported: new Date().toISOString(), data: {} };
    try { out.data['mp-races'] = JSON.stringify(typeof races !== 'undefined' ? races : JSON.parse(localStorage.getItem('mp-races') || '[]')); } catch {}
    try { out.data['mp-pref'] = JSON.stringify(typeof pref !== 'undefined' ? pref : JSON.parse(localStorage.getItem('mp-pref') || '{}')); } catch {}
    try { out.data['mp-notes'] = typeof myNotes !== 'undefined' ? myNotes : (localStorage.getItem('mp-notes') || ''); } catch {}
    try { out.data['mp-pal'] = localStorage.getItem('mp-pal') || 'beige'; } catch {}
    return out;
  }
  async function exportData() {
    const blob = new Blob([JSON.stringify(collect(), null, 2)], { type: 'application/json' });
    const name = `pacemate-sicherung-${stamp()}.json`;
    const file = new File([blob], name, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'Pacemate-Sicherung' }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function importData(file) {
    const rd = new FileReader();
    rd.onload = () => {
      try {
        const o = JSON.parse(rd.result);
        if (o.app !== 'pacemate' || !o.data) throw new Error('keine Pacemate-Sicherung');
        const n = JSON.parse(o.data['mp-races'] || '[]').length;
        if (!confirm(`Sicherung vom ${String(o.exported).slice(0, 10)} mit ${n} Läufen laden? Die Daten auf diesem Gerät werden dabei ersetzt.`)) return;
        const cu = window.pmCloud && window.pmCloud.user;
        if (cu) {
          // Angemeldet: Sicherung ins Konto laden
          const rows = JSON.parse(o.data['mp-races'] || '[]').filter(r => r && r.id).map(({ id, ...data }) => ({ user_id: cu.id, path: 'races/' + id, data }));
          try { const p = JSON.parse(o.data['mp-pref'] || 'null'); if (p) rows.push({ user_id: cu.id, path: 'settings/home', data: p }); } catch {}
          if (o.data['mp-notes']) rows.push({ user_id: cu.id, path: 'settings/notes', data: { text: o.data['mp-notes'] } });
          if (o.data['mp-pal']) localStorage.setItem('mp-pal', o.data['mp-pal']);
          window.pmCloud.sb.from('docs').upsert(rows, { onConflict: 'user_id,path' })
            .then(({ error }) => { if (error) alert('Laden ins Konto hat nicht geklappt: ' + error.message); else location.reload(); });
          return;
        }
        KEYS.forEach(k => { if (o.data[k] != null) localStorage.setItem(k, o.data[k]); });
        location.reload();
      } catch (e) { alert('Die Datei konnte nicht gelesen werden: ' + e.message); }
    };
    rd.readAsText(file);
  }
  function addUI() {
    const pop = document.getElementById('palPop');
    if (!pop || document.getElementById('pwaBackup')) return;
    const box = document.createElement('div');
    box.id = 'pwaBackup';
    box.innerHTML = `<h3>Daten sichern</h3>
      <p class="optnote">${window.pmCloud && window.pmCloud.user ? 'Eine Sicherungsdatei ist zusätzlich zum Konto möglich. Beim Laden werden Läufe mit gleicher Kennung im Konto ersetzt.' : 'Mit einer Sicherung kannst du deine Läufe auf ein anderes Gerät übertragen.'}</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px">
        <button type="button" id="pwaExport" class="btn ghost">Sicherung speichern</button>
        <button type="button" id="pwaImport" class="btn ghost">Sicherung laden</button>
        <input type="file" id="pwaFile" accept="application/json,.json" hidden>
      </div>`;
    pop.appendChild(box);
    box.querySelector('#pwaExport').addEventListener('click', exportData);
    box.querySelector('#pwaImport').addEventListener('click', () => box.querySelector('#pwaFile').click());
    box.querySelector('#pwaFile').addEventListener('change', e => { const f = e.target.files[0]; if (f) importData(f); e.target.value = ''; });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addUI); else addUI();
})();

/* Android-Zurück-Taste: innerhalb der App navigieren statt die App zu verlassen.
   Chrome überspringt beim Zurückgehen Verlaufseinträge, die ohne Tippen/Klicken angelegt
   wurden (History-Manipulation-Intervention). Darum werden die Zurück-Stufen nur bei einer
   echten Berührung angelegt, nie beim Laden oder im popstate selbst. */
(() => {
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (!standalone || !history.pushState) return;
  const MAX = 2;                                   // so viele Zurück-Schritte bleibt die App drin
  const lvl = () => (history.state && history.state.pm) || 0;
  let skip = 0;
  const arm = () => {                              // nur aus Tipp-/Tasten-Ereignissen aufrufen
    try { while (lvl() < MAX) history.pushState({ ...(history.state || {}), pm: lvl() + 1 }, '', location.href); } catch {}
  };
  for (const ev of ['click', 'keydown', 'touchend']) addEventListener(ev, arm, { capture: true, passive: true });
  const hint = msg => {
    let t = document.getElementById('pwaHint');
    if (!t) { t = document.createElement('div'); t.id = 'pwaHint';
      t.style.cssText = 'position:fixed;left:50%;bottom:calc(84px + env(safe-area-inset-bottom));transform:translateX(-50%);background:var(--ink);color:var(--bg);padding:10px 16px;border-radius:999px;font:500 14px Barlow,sans-serif;z-index:30;box-shadow:0 6px 18px rgba(0,0,0,.2)';
      document.body.appendChild(t); }
    t.textContent = msg; t.hidden = false; clearTimeout(t._h); t._h = setTimeout(() => { t.hidden = true; }, 2000);
  };
  addEventListener('popstate', () => {
    if (skip) { skip--; return; }
    if (window.pmNav && window.pmNav.back()) return;
    // Nichts mehr zu schließen: übrige Stufen abbauen, das nächste Zurück verlässt die App
    const rest = lvl();
    if (rest > 0) { skip = 1; history.go(-rest); }
    hint('Zum Beenden nochmal zurück');
  });
})();

/* Teilen-Menü: an Pacemate geteilte Mail direkt im Dialog „Bestätigungsmail einfügen“ auslesen */
(() => {
  if (!/[?&]geteilt=1/.test(location.search)) return;
  const clean = () => { try { history.replaceState(history.state, '', location.pathname); } catch {} };
  const run = async () => {
    clean();
    if (!('caches' in window) || !window.pmMail) return;
    try {
      const c = await caches.open('pacemate-share');
      const [j, f] = await Promise.all([c.match('./__shared.json'), c.match('./__shared-file')]);
      await Promise.all([c.delete('./__shared.json'), c.delete('./__shared-file')]);
      const o = j ? await j.json() : {};
      if (f) await pmMail.file(new File([await f.blob()], decodeURIComponent(f.headers.get('X-Name') || 'mail.eml')));
      else pmMail.text(o.text);
    } catch {}
  };
  if (document.readyState === 'complete') run(); else addEventListener('load', run);
})();
