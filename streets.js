// Streets and their names, from Vermont's 911 road data and New Hampshire's state road data.
// They are downloaded as lines, in fixed map squares, and every square that is seen is kept for use with no signal.
import { arcgis } from './land.js';
import { stateAt } from './states.js';
import { tilesFor } from './geo.js';

export const CELL = 12; // the size of a square: zoom level 12, about 4 miles wide here
export const MAX_CELLS = 30;
const VT = 'https://services1.arcgis.com/BkFxaEFNwHqX3tAw/arcgis/rest/services/FS_VCGI_OPENDATA_Emergency_RoadCenterLine_line_SP_v1_VIEW/FeatureServer/0';
const NH = 'https://nhgeodata.unh.edu/nhgeodata/rest/services/Topical/GV_BaseLayers/MapServer/';

const N = 2 ** CELL, latOf = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / N))) * 180 / Math.PI;
export const cellBox = key => { const [x, y] = key.split('/').map(Number); return { west: x / N * 360 - 180, east: (x + 1) / N * 360 - 180, north: latOf(y), south: latOf(y + 1) }; };
export const cellsIn = b => tilesFor(b, CELL, CELL).map(([, x, y]) => `${x}/${y}`);
const STEPS = [0, .25, .5, .75, 1];
const statesOf = b => new Set(STEPS.flatMap(i => STEPS.map(j => stateAt(b.south + (b.north - b.south) * i, b.west + (b.east - b.west) * j))).filter(Boolean));

// "WATERBURY STOWE RD" -> "Waterbury Stowe Rd"
export const nice = s => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase().replace(/(^|[\s\-/(.])([a-z])/g, (m, a, b) => a + b.toUpperCase()).replace(/\b(Vt|Nh|Us)(?= )/g, x => x.toUpperCase()).replace(/\bMc([a-z])/g, (m, c) => 'Mc' + c.toUpperCase());
// Put the route number after a local name: "Main St (VT 100)".
const both = (name, route) => !route ? name : !name || /\b(route|interstate|turnpike)\b/i.test(name) || name === route ? name || route : `${name} (${route})`;
// Vermont's road classes: 30s are state highways, 40s US routes, 50s interstates.
export const vtName = a => { const k = Math.floor(a.AOTCLASS / 10), pre = { 3: 'VT', 4: 'US', 5: 'I' }[k], n = String(a.RTNUMBER || '').trim(); return { n: both(nice(a.PRIMARYNAME), pre && n ? `${pre} ${n}` : ''), k: pre ? 1 : 0 }; };
export const nhName = a => { const s = nice(a.STREET); return { n: both(/^(no name|unnamed|unknown)/i.test(s) ? '' : s, String(a.HIORDER_ROUTE_NAME || '').trim().replace(/ (North|South|East|West)$/i, '')) }; };

// Every road that touches this square: { s: state, n: name, k: 1 for a highway, id, paths }.
export async function fetchStreets(key) {
  const b = cellBox(key), st = statesOf(b), jobs = [];
  if (st.has('VT')) jobs.push(arcgis(VT, b, '1=1', ['PRIMARYNAME', 'RTNUMBER', 'AOTCLASS'], a => ({ s: 'VT', id: `v${a.OBJECTID}`, ...vtName(a) })));
  if (st.has('NH')) for (const l of [19, 20, 21, 22, 23]) jobs.push(arcgis(NH + l, b, '1=1', ['STREET', 'HIORDER_ROUTE_NAME'], a => ({ s: 'NH', id: `${l}-${a.OBJECTID}`, ...nhName(a), k: l > 19 ? 1 : 0 })));
  return (await Promise.all(jobs)).flat();
}

// Roads arrive cut at every corner. Join the pieces that share a name and an end, so a label has room.
export function join(roads) {
  const seen = new Set(), groups = new Map();
  for (const r of roads) {
    if (seen.has(r.id)) continue; seen.add(r.id);
    const g = `${r.s}|${r.k}|${r.n}`; if (!groups.has(g)) groups.set(g, { s: r.s, k: r.k, n: r.n, paths: [] });
    groups.get(g).paths.push(...r.paths.filter(p => p.length > 1));
  }
  const at = p => p[0].toFixed(5) + p[1].toFixed(5);
  for (const g of groups.values()) {
    const ends = new Map(), left = new Set(g.paths), out = [];
    const note = p => { for (const e of [p[0], p[p.length - 1]]) { const k = at(e); ends.has(k) ? ends.get(k).push(p) : ends.set(k, [p]); } };
    g.paths.forEach(note);
    const next = e => (ends.get(at(e)) || []).find(p => left.has(p));
    for (const p of g.paths) {
      if (!left.delete(p)) continue;
      let line = p;
      for (const flip of [0, 1]) {
        for (let q; (q = next(line[line.length - 1]));) { left.delete(q); line = line.concat(at(q[0]) === at(line[line.length - 1]) ? q.slice(1) : q.slice(0, -1).reverse()); }
        if (!flip) line = [...line].reverse();
      }
      out.push(line);
    }
    g.paths = out;
  }
  return [...groups.values()];
}

// Choose where names go. `lines` are [{ n, k, pts }] in screen pixels, `wide` gives a name's width in pixels.
// Names follow the road, never sit on top of each other, and repeat only along a long road.
export function placeNames(lines, view, wide, { tight = false, max = 70 } = {}) {
  const taken = [], out = [], shown = new Map();
  const cum = pts => { const d = [0]; for (let i = 1; i < pts.length; i++) d.push(d[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); return d; };
  const point = (pts, d, at) => { let i = 1; while (i < d.length - 1 && d[i] < at) i++; const t = d[i] === d[i - 1] ? 0 : (at - d[i - 1]) / (d[i] - d[i - 1]); return [0, 1].map(j => pts[i - 1][j] + t * (pts[i][j] - pts[i - 1][j])); };
  const inside = p => p[0] > 0 && p[1] > 0 && p[0] < view[0] && p[1] < view[1];
  const all = lines.filter(l => l.n).map(l => { const d = cum(l.pts); return { ...l, d, len: d[d.length - 1] }; }).sort((a, b) => (b.k || 0) - (a.k || 0) || b.len - a.len);
  for (const l of all) {
    const w = wide(l.n), half = Math.min(w, l.len) / 2;
    if (l.len < w * (tight ? 0.35 : 0.9)) continue;
    // Try the middle first, then work outwards.
    const spots = []; for (let o = 0; o <= l.len / 2 - half + 1; o += 30) spots.push(l.len / 2 + o, l.len / 2 - o);
    for (const at of spots) {
      if (out.length >= max) return out;
      const c = point(l.pts, l.d, at); if (!inside(c)) continue;
      const near = shown.get(l.n) || []; if (near.some(q => Math.hypot(q[0] - c[0], q[1] - c[1]) < 420)) continue;
      const a = point(l.pts, l.d, at - half), b = point(l.pts, l.d, at + half), run = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (run < half * 2 * 0.88) continue; // too bent to read
      let ang = Math.atan2(b[1] - a[1], b[0] - a[0]); if (ang > Math.PI / 2) ang -= Math.PI; else if (ang <= -Math.PI / 2) ang += Math.PI;
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], dots = []; for (let x = -w / 2; x <= w / 2; x += 8) dots.push([mid[0] + Math.cos(ang) * x, mid[1] + Math.sin(ang) * x]);
      if (dots.some(p => taken.some(q => Math.abs(p[0] - q[0]) < 16 && Math.abs(p[1] - q[1]) < 16))) continue;
      taken.push(...dots); near.push(c); shown.set(l.n, near);
      out.push({ n: l.n, k: l.k, x: mid[0], y: mid[1], turn: ang * 180 / Math.PI });
    }
  }
  return out;
}
