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
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
// Resolves only once the data is committed, so "Saved" really means saved.
async function run(store, mode, fn) {
  const d = await open();
  return new Promise((ok, no) => {
    const t = d.transaction(store, mode, { durability: 'strict' });
    const q = fn(t.objectStore(store));
    t.oncomplete = () => ok(q?.result);
    t.onerror = t.onabort = () => no(t.error || new Error('The phone could not save this'));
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
export async function removeFeature(id) {
  const d = await open();
  return new Promise((ok, no) => {
    const t = d.transaction(['features', 'photos'], 'readwrite');
    t.objectStore('features').delete(id);
    const c = t.objectStore('photos').index('featureId').openCursor(IDBKeyRange.only(id));
    c.onsuccess = () => { if (c.result) { c.result.delete(); c.result.continue(); } };
    t.oncomplete = () => ok(); t.onerror = t.onabort = () => no(t.error);
  });
}
