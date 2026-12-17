/* Pacemate Web-App-Ergänzungen: Service Worker + Daten sichern/übertragen */
(() => {
  if ('serviceWorker' in navigator) {
    addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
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
      <p class="optnote">Deine Läufe liegen nur auf diesem Gerät. Mit einer Sicherung kannst du sie auf ein anderes Gerät übertragen.</p>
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
