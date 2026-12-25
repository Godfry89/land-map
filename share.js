// What goes into a file for other people, and how incoming files are merged.
// Rule: a private place never leaves in a shared file, and neither do its photos,
// its visits, or a custom type that only private places use.

// Only these details are copied. Anything new added to the app stays out until listed here.
const BASICS = ['id', 'kind', 'type', 'name', 'notes', 'species', 'status', 'coords', 'acc', 'how', 'created', 'updated', 'habitat', 'reason', 'restUntil', 'problem', 'fixed'];
// How a plant was identified (idBy) is left out on purpose: whoever gets the file sees it as unconfirmed.
const LOGS = ['checks', 'log', 'taps'];
export const shareable = features => features.filter(f => !f.deleted && !f.private);
export function forSharing(features, { logs = false } = {}) {
  return shareable(features).map(f => {
    const o = { partial: true };
    for (const k of logs ? [...BASICS, ...LOGS] : BASICS) if (f[k] !== undefined) o[k] = f[k];
    for (const k of ['log', 'taps']) if (o[k]) o[k] = o[k].filter(e => !e.removed);
    return o;
  });
}
export function sharePackage(features, photos, types, opts = {}) {
  const out = forSharing(features, opts), ids = new Set(out.map(f => f.id)), used = new Set(out.map(f => f.type));
  return {
    app: 'land-map', version: 1, share: true, made: new Date().toISOString(),
    types: types.filter(t => used.has(t.id)), features: out,
    // Photos taken for a visit go only when visits do.
    photos: opts.photos ? photos.filter(p => !p.deleted && ids.has(p.featureId) && (opts.logs || !p.logId)) : []
  };
}

const union = (a = [], b = [], key) => {
  const m = new Map();
  for (const x of [...a, ...b]) { const k = x[key], had = m.get(k); if (!had || x.removed) m.set(k, x); } // a removal always wins
  return [...m.values()];
};
// Tap counts: one record a year. If two devices changed the same year, the later change is kept.
const mergeTaps = (a = [], b = []) => {
  const m = new Map();
  for (const x of [...a, ...b]) if (!m.has(x.year) || x.at > m.get(x.year).at) m.set(x.year, x);
  return [...m.values()].sort((x, y) => x.year - y.year);
};
// Merge one incoming place with the copy already here. Returns the place to keep.
export function mergePlace(mine, theirs) {
  if (!mine) return theirs;
  const newer = theirs.updated > mine.updated || (mine.partial && !theirs.partial && !theirs.deleted && theirs.updated >= mine.updated);
  if (mine.deleted || theirs.deleted) return newer ? theirs : mine;
  let v = newer ? { ...theirs } : { ...mine };
  // A shared file leaves things out on purpose. Keep our own private setting, notes on visits and so on.
  if (newer && theirs.partial) { v = { ...mine, ...theirs }; if (!mine.partial) delete v.partial; }
  const checks = union(mine.checks, theirs.checks, 'at').sort((a, b) => a.at.localeCompare(b.at));
  const log = union(mine.log, theirs.log, 'id').sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  if (checks.length || mine.checks || theirs.checks) v.checks = checks;
  if (log.length) v.log = log;
  const taps = mergeTaps(mine.taps, theirs.taps);
  if (taps.length) v.taps = taps;
  return v;
}

// A place the app can draw. Anything else is left alone in storage but not used.
export const validPlace = f => typeof f?.id === 'string' && typeof f.updated === 'string' && (!!f.deleted || (['point', 'line', 'area'].includes(f.kind) && typeof f.type === 'string'
  && Array.isArray(f.coords) && f.coords.length > 0 && f.coords.every(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 540)
  && ['checks', 'log', 'taps'].every(k => f[k] == null || Array.isArray(f[k]))));
// The time to put on a change. Always later than the last one, even if the phone's clock was set back.
export function nextTime(old, t = new Date().toISOString()) {
  const o = Date.parse(old || '');
  return o >= Date.parse(t) ? new Date(o + 1).toISOString() : t;
}
// Read a backup or shared file. Newer files hold one photo per line and are read a piece at a time,
// because a phone cannot hold a very large file as one piece of text.
export async function readBackup(file) {
  const broken = () => new Error('This is not a complete backup file. Nothing was changed.');
  if (!/^\{"app":"land-map","version":1,"lines":true,/.test(await file.slice(0, 80).text())) {
    let j; try { j = JSON.parse(await file.text()); } catch { throw broken(); }
    if (j?.app !== 'land-map' || !Array.isArray(j.features) || !Array.isArray(j.photos)) throw new Error('This is not an Into the Woods backup.');
    if (j.version > 1) throw new Error('This backup was made by a newer version of the app.');
    return { head: j, async *photos() { yield* j.photos; } };
  }
  if (!(await file.slice(-3).text()).endsWith('\n]}')) throw broken();
  async function *lines() {
    const r = file.stream().pipeThrough(new TextDecoderStream()).getReader(); let buf = '';
    for (;;) {
      const { value, done } = await r.read(); if (done) return;
      let from = buf.length; buf += value;
      for (let i; (i = buf.indexOf('\n', from)) >= 0; from = 0) { yield buf.slice(0, i); buf = buf.slice(i + 1); }
    }
  }
  const it = lines(), first = await it.next(); let head;
  try { head = JSON.parse(first.value + ']}'); } catch { throw broken(); }
  await it.return();
  if (!Array.isArray(head.features)) throw broken();
  return { head, async *photos() { let n = 0; for await (const l of lines()) if (n++ && l) { let p = null; try { p = JSON.parse(l.replace(/,$/, '')); } catch { /* counted as unreadable by the caller */ } yield p; } } };
}
