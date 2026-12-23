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
