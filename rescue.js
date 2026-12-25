// Two jobs that must work even if the rest of the app does not:
// writing a full backup, and showing a way out when the app cannot start.
// Plain script on purpose. It depends on no other file.
(() => {
  const open = () => new Promise((ok, no) => { const r = indexedDB.open('land-map', 1); r.onupgradeneeded = () => r.transaction.abort(); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const ask = (d, s, fn) => new Promise((ok, no) => { const q = fn(d.transaction(s).objectStore(s)); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
  const b64 = buf => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1] || ''); r.onerror = () => no(r.error); r.readAsDataURL(new Blob([buf])); });
  const photoText = async p => JSON.stringify({ ...p, data: p.data ? await b64(p.data) : undefined });
  // One photo per line, so a big file can be written and read a piece at a time. It is still ordinary JSON.
  async function writeFile(head, count, photoAt) {
    const parts = [JSON.stringify({ app: 'land-map', version: 1, lines: true, ...head }).slice(0, -1) + ',"photos":[\n'];
    for (let i = 0; i < count; i++) parts.push(new Blob([await photoText(await photoAt(i)), i < count - 1 ? ',\n' : '\n']));
    parts.push(']}');
    return parts;
  }
  async function fullBackup(made) {
    const d = await open();
    try {
      const get = k => ask(d, 'settings', s => s.get(k)), ids = await ask(d, 'photos', s => s.getAllKeys());
      const head = { made, types: await get('types') || [], recorded: await get('recorded') || '', features: await ask(d, 'features', s => s.getAll()), parcels: await ask(d, 'parcels', s => s.getAll()) };
      return await writeFile(head, ids.length, i => ask(d, 'photos', s => s.get(ids[i])).then(p => p || { id: ids[i], deleted: true }));
    } finally { d.close(); }
  }
  let shown = false;
  function show(why) {
    if (shown || document.body.dataset.ready) return;
    shown = true;
    const box = document.createElement('div'), msg = document.createElement('p'), add = (tag, text, run) => {
      const e = document.createElement(tag); e.textContent = text; box.append(e);
      if (run) { e.style.cssText = 'display:block;width:100%;min-height:48px;margin:8px 0;font:inherit'; e.onclick = async () => { try { await run(); } catch (x) { msg.textContent = `That did not work: ${x?.message || x}`; } }; }
    };
    box.id = 'rescue'; box.style.cssText = 'position:fixed;inset:0;z-index:99999;overflow:auto;background:#fff;color:#111;padding:24px 16px;font:17px/1.4 sans-serif';
    add('h2', 'Into the Woods could not start');
    add('p', 'Your places are normally still saved on this phone. Do not uninstall the app or clear Chrome\'s data, because that would erase them.');
    add('button', 'Try again', () => location.reload());
    add('button', 'Save my places to a file', async () => {
      const u = URL.createObjectURL(new Blob(await fullBackup(new Date().toISOString()), { type: 'application/json' })), a = document.createElement('a');
      a.href = u; a.download = `into-the-woods-backup-PRIVATE-rescue-${new Date().toISOString().slice(0, 10)}.json`; box.append(a); a.click(); a.remove();
      msg.textContent = 'Saved to Downloads. It has everything, including private spots, so keep it to yourself.';
    });
    add('button', 'Repair the app (needs a signal)', async () => {
      const r = await fetch('sw.js', { cache: 'no-store' }).catch(() => null); if (!r?.ok) throw new Error('there is no signal. Nothing was changed.');
      for (const g of await navigator.serviceWorker?.getRegistrations?.() || []) if (g.scope === new URL('./', location.href).href) await g.unregister();
      for (const k of await caches.keys()) if (k.startsWith('land-map-')) await caches.delete(k);
      location.reload();
    });
    add('p', 'Repair downloads the app again. It does not touch your places.');
    box.append(msg);
    const w = document.createElement('p'); w.textContent = `Details: ${why}`; w.style.cssText = 'color:#666;font-size:13px'; box.append(w);
    document.body.append(box);
  }
  // A file that is missing or damaged, or a start that never finishes.
  addEventListener('error', e => { if (e.target?.tagName === 'SCRIPT') show('an app file did not load'); else if (e.message) show(e.message); }, true);
  setTimeout(() => show('it is taking too long'), 20000);
  addEventListener('app-ready', () => { document.getElementById('rescue')?.remove(); });
  window.rescue = { show, writeFile, fullBackup };
})();
