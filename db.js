// Everything is stored on this phone, in the browser's own database (IndexedDB).
let dbp;
const open = () => dbp ||= new Promise((ok, no) => {
  const r = indexedDB.open('land-map', 1);
  r.onupgradeneeded = () => {
    const d = r.result;
    d.createObjectStore('features', { keyPath: 'id' });
    d.createObjectStore('photos', { keyPath: 'id' }).createIndex('featureId', 'featureId');
    d.createObjectStore('parcels', { keyPath: 'id' });
    d.createObjectStore('settings');
    d.createObjectStore('tiles');
  };
  r.onsuccess = () => {
    const d = r.result;
    // Android can close the database while the app is in the background. Open it again next time it is needed.
    d.onclose = () => { dbp = null; };
    d.onversionchange = () => { d.close(); dbp = null; };
    ok(d);
  };
  r.onerror = () => { dbp = null; no(r.error); };
});
// All the steps in `fn` are saved together or not at all.
// Resolves only once the data is committed, so "Saved" really means saved.
async function run(stores, mode, fn) {
  let t;
  try { t = (await open()).transaction(stores, mode, { durability: 'strict' }); } catch (e) {
    if (e.name !== 'InvalidStateError') throw e;
    dbp = null; t = (await open()).transaction(stores, mode, { durability: 'strict' }); // the connection had died
  }
  return new Promise((ok, no) => {
    let q;
    t.oncomplete = () => ok(q?.result);
    t.onerror = e => no(e.target.error || t.error);
    t.onabort = () => no(t.error || new Error('The phone could not save this'));
    try { q = fn(typeof stores === 'string' ? t.objectStore(stores) : s => t.objectStore(s)); } catch (e) { no(e); t.abort(); }
  });
}
export const get = (s, k) => run(s, 'readonly', o => o.get(k));
export const all = s => run(s, 'readonly', o => o.getAll());
export const count = s => run(s, 'readonly', o => o.count());
export const put = (s, v, k) => run(s, 'readwrite', o => k === undefined ? o.put(v) : o.put(v, k));
export const del = (s, k) => run(s, 'readwrite', o => o.delete(k));
export const clear = s => run(s, 'readwrite', o => o.clear());
export const has = (s, k) => run(s, 'readonly', o => o.count(k));
export const photosOf = id => run('photos', 'readonly', o => o.index('featureId').getAll(id));
const dropPhotos = (photos, id) => {
  photos.index('featureId').openCursor(IDBKeyRange.only(id)).onsuccess = e => { const c = e.target.result; if (c) { c.delete(); c.continue(); } };
};
// Save several things at once. `settings` is a list of [key, value]. A deleted place loses its photos in the same step.
export const save = ({ features = [], photos = [], parcels = [], settings = [] }) => run(['features', 'photos', 'parcels', 'settings'], 'readwrite', s => {
  for (const f of features) { if (f.deleted) dropPhotos(s('photos'), f.id); s('features').put(f); }
  for (const p of photos) s('photos').put(p);
  for (const p of parcels) s('parcels').put(p);
  for (const [k, v] of settings) s('settings').put(v, k);
});
