// Wetland, flood and soil layers. They are downloaded as shapes, not pictures, so they work with no signal.
// Saved in fixed map squares ("cells"), so downloading an area twice never doubles anything.
// Planning maps only. None of these is a legal boundary.
import { stateAt } from './states.js';

export const CELL = 14; // the size of a square: zoom level 14, a bit over a mile wide here
export const MAX_CELLS = 30;
const ANR = 'https://anrmaps.vermont.gov/arcgis/rest/services/Open_Data/OPENDATA_ANR_WATER_SP_NOCACHE_v2/MapServer/';
const FEMA = 'https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer/';
const GRANIT = 'https://nhgeodata.unh.edu/nhgeodata/rest/services/IWR/WaterResources/MapServer/26';
const SOIL = 'https://sdmdataaccess.sc.egov.usda.gov/Tabular/post.rest';

// Each layer's key: code, color, and the words shown for it.
export const LAYERS = [
  { id: 'wet', name: 'Wetlands', icon: '🪷', keys: [
    ['w1', '#00695c', 'Vermont Class I wetland'], ['w2', '#00bfa5', 'Vermont Class II wetland'], ['wa', '#b2ff59', 'Possible wetland (Vermont advisory map)'],
    ['wn', '#00bfa5', 'New Hampshire mapped wetland'], ['wp', '#4fc3f7', 'New Hampshire pond, lake or river']],
    note: 'Many small wetlands are not mapped. Vermont also protects a buffer around some wetlands, which is not drawn here. Before you dig, fill, clear or build near one, ask the state wetlands program.' },
  { id: 'flood', name: 'Flood and river areas', icon: '🌊', keys: [
    ['f1', '#1565c0', 'FEMA high-risk flood zone (1% chance each year)'], ['fw', '#d500f9', 'FEMA floodway, where the water runs strongest'], ['f2', '#90caf9', 'FEMA moderate risk (0.2% chance each year)'], ['rc', '#ff8f00', 'Vermont river corridor, where a river may move']],
    note: 'FEMA has no digital flood map for several Vermont counties. No color there means not mapped, not safe.' },
  { id: 'soil', name: 'Soil drainage', icon: '🟫', keys: [
    ['s1', '#fff176', 'Excessively drained (dries out fast)'], ['s2', '#ffd54f', 'Somewhat excessively drained'], ['s3', '#aed581', 'Well drained'], ['s4', '#66bb6a', 'Moderately well drained'],
    ['s5', '#4db6ac', 'Somewhat poorly drained'], ['s6', '#5c6bc0', 'Poorly drained'], ['s7', '#283593', 'Very poorly drained (often wet)']],
    note: 'From the USDA soil survey. One color can hide small patches of other soil, so dig a test hole and get a soil test before planting.' }
];
export const COLORS = Object.fromEntries(LAYERS.flatMap(l => l.keys.map(k => [k[0], k[1]])));
export const WORDS = Object.fromEntries(LAYERS.flatMap(l => l.keys.map(k => [k[0], k[2]])));
const DRAIN = { 'Excessively drained': 's1', 'Somewhat excessively drained': 's2', 'Well drained': 's3', 'Moderately well drained': 's4', 'Somewhat poorly drained': 's5', 'Poorly drained': 's6', 'Very poorly drained': 's7' };

// ---------- Map squares ----------
const N = 2 ** CELL;
const lonOf = x => x / N * 360 - 180, latOf = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / N))) * 180 / Math.PI;
const colOf = lon => Math.floor((lon + 180) / 360 * N), rowOf = lat => { const r = lat * Math.PI / 180; return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * N); };
export const cellAt = (lat, lon) => `${colOf(lon)}/${rowOf(lat)}`;
export const cellBox = key => { const [x, y] = key.split('/').map(Number); return { west: lonOf(x), east: lonOf(x + 1), north: latOf(y), south: latOf(y + 1) }; };
export function cellsIn(b, limit = Infinity) {
  const out = [], x1 = colOf(b.east), y1 = rowOf(b.south);
  for (let x = colOf(b.west); x <= x1; x++) for (let y = rowOf(b.north); y <= y1; y++) { if (out.length > limit) return out; out.push(`${x}/${y}`); }
  return out;
}

// ---------- Shapes ----------
// Cut one outline to a box (Sutherland-Hodgman). Points are [lat, lon].
export function clipRing(ring, b) {
  const side = (pts, i, v, keep) => {
    const out = [];
    pts.forEach((p, k) => {
      const q = pts[(k + pts.length - 1) % pts.length], inP = keep(p[i]), inQ = keep(q[i]);
      if (inP !== inQ) { const t = (v - q[i]) / (p[i] - q[i]), o = 1 - i, c = []; c[i] = v; c[o] = q[o] + t * (p[o] - q[o]); out.push(c); }
      if (inP) out.push(p);
    });
    return out;
  };
  let r = ring;
  for (const [i, v, keep] of [[0, b.south, x => x >= b.south], [0, b.north, x => x <= b.north], [1, b.west, x => x >= b.west], [1, b.east, x => x <= b.east]]) { r = side(r, i, v, keep); if (r.length < 3) return []; }
  return r;
}
const round = r => r.map(p => [+p[0].toFixed(6), +p[1].toFixed(6)]);
export function clip(shape, b) {
  const rings = shape.rings.map(r => clipRing(r, b)).filter(r => r.length > 2).map(round);
  return rings.length ? { ...shape, rings } : null;
}
// Outlines from the text form USDA sends, such as POLYGON ((-72 44, ...)).
export const fromText = t => [...String(t).matchAll(/\(([^()]+)\)/g)].map(m => m[1].split(',').map(p => p.trim().split(/\s+/).map(Number)).map(([lon, lat]) => [lat, lon]))
  .filter(r => r.length > 3 && r.every(p => p.every(Number.isFinite)) && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1]);

// ---------- Downloads ----------
// These services sometimes drop a connection, so a request that gets no answer is tried up to three times.
export async function ask(url, options, wait = 2000) {
  let r;
  for (let i = 1; !r; i++) try { r = await fetch(url, { ...options, signal: AbortSignal.timeout(90000) }); } catch (e) {
    if (i === 3 || e.name === 'TimeoutError' || globalThis.navigator?.onLine === false) throw e;
    await new Promise(ok => setTimeout(ok, wait * i));
  }
  if (!r.ok) throw new Error(`error ${r.status}`);
  const j = await r.json();
  if (j.error) throw new Error(j.error.message || 'error');
  return j;
}
export async function arcgis(url, b, where, fields, toShape) {
  const out = [];
  for (let page = 0, got = 0; page < 30; page++) {
    const j = await ask(`${url}/query?${new URLSearchParams({ f: 'json', where, outFields: ['OBJECTID', ...fields].join(), returnGeometry: 'true', inSR: '4326', outSR: '4326', geometry: `${b.west},${b.south},${b.east},${b.north}`,
      geometryType: 'esriGeometryEnvelope', spatialRel: 'esriSpatialRelIntersects', maxAllowableOffset: '0.00002', geometryPrecision: '6', orderByFields: 'OBJECTID', resultOffset: got })}`);
    if (!Array.isArray(j.features)) throw new Error('unexpected answer');
    for (const f of j.features) for (const part of ['rings', 'paths']) if (f.geometry?.[part]) { const s = toShape(f.attributes); if (s) out.push({ ...s, [part]: f.geometry[part].map(r => r.map(p => [p[1], p[0]])) }); }
    got += j.features.length;
    if (!j.exceededTransferLimit) return out;
    if (!j.features.length) break;
  }
  throw new Error('too much for one download'); // never save half an area as if it were all of it
}
const acres = a => a > 0 ? `${a < 10 ? a.toFixed(1) : Math.round(a)} acres` : '';
const GET = {
  wet: { VT: async b => [
    ...await arcgis(ANR + 194, b, '1=1', ['TYPE_1_resolved', 'ACRES'], a => ({ c: 'wa', t: [a.TYPE_1_resolved, acres(a.ACRES)].filter(Boolean).join(', ') })),
    ...await arcgis(ANR + 193, b, 'CLASS IN (1,2)', ['CLASS', 'Acres'], a => ({ c: +a.CLASS === 1 ? 'w1' : 'w2', t: acres(a.Acres) }))],
  NH: b => arcgis(GRANIT, b, '1=1', ['WETLAND_TY', 'ACRES'], a => ({ c: /pond|lake|riverine|deepwater/i.test(a.WETLAND_TY) ? 'wp' : 'wn', t: [a.WETLAND_TY, acres(a.ACRES)].filter(Boolean).join(', ') })) },
  flood: { VT: b => arcgis(ANR + 176, b, '1=1', ['GNIS_NAME'], a => ({ c: 'rc', t: (a.GNIS_NAME || '').trim() })),
    both: async b => [
      // Where FEMA has a digital map at all. Not drawn, but needed to tell "no flood zone" from "not mapped".
      ...await arcgis(FEMA + 0, b, '1=1', ['STUDY_ID'], () => ({ c: 'fm', t: '' })),
      ...await arcgis(FEMA + 28, b, "SFHA_TF='T' OR ZONE_SUBTY LIKE '0.2 PCT%'", ['FLD_ZONE', 'ZONE_SUBTY', 'SFHA_TF'], a => ({ c: a.SFHA_TF !== 'T' ? 'f2' : /FLOODWAY/i.test(a.ZONE_SUBTY || '') ? 'fw' : 'f1', t: `Zone ${a.FLD_ZONE}` }))] },
  soil: { both: async b => {
    const box = `POLYGON((${b.west} ${b.south},${b.east} ${b.south},${b.east} ${b.north},${b.west} ${b.north},${b.west} ${b.south}))`;
    const query = `SELECT mu.muname, ma.drclassdcd, mu.farmlndcl, ma.flodfreqdcd, p.mupolygongeo.Reduce(0.00002).STAsText() AS wkt FROM SDA_Get_Mupolygonkey_from_intersection_with_WktWgs84('${box}') k
      JOIN mupolygon p ON p.mupolygonkey = k.mupolygonkey JOIN mapunit mu ON mu.mukey = p.mukey JOIN muaggatt ma ON ma.mukey = mu.mukey`;
    const j = await ask(SOIL, { method: 'POST', body: new URLSearchParams({ format: 'JSON', query }) });
    return (j.Table || []).map(([name, drain, farm, floods, wkt]) => ({ c: DRAIN[drain] || 's0', t: name || '', farm: farm && farm !== 'Not prime farmland' ? farm : '', floods: floods && floods !== 'None' ? floods : '', rings: fromText(wkt) })).filter(s => s.rings.length);
  } }
};
// Download every layer for these squares. A layer that fails is reported and left as it was; the others are still used.
// Returns { cells: { key: { wet, flood, soil } }, failed: [names] }
export async function fetchLand(keys, get = GET) {
  const boxes = keys.map(cellBox), b = { west: Math.min(...boxes.map(x => x.west)), east: Math.max(...boxes.map(x => x.east)), south: Math.min(...boxes.map(x => x.south)), north: Math.max(...boxes.map(x => x.north)) };
  const states = new Set(boxes.flatMap(x => [0, .25, .5, .75, 1].flatMap(i => [0, .25, .5, .75, 1].map(j => stateAt(x.south + (x.north - x.south) * i, x.west + (x.east - x.west) * j)))).filter(Boolean));
  if (!states.size) throw new Error('These layers cover Vermont and New Hampshire only.');
  const cells = Object.fromEntries(keys.map(k => [k, {}])), failed = [];
  await Promise.all(LAYERS.map(async l => {
    try {
      const parts = await Promise.all(Object.entries(get[l.id]).filter(([k]) => k === 'both' || states.has(k)).map(([, run]) => run(b)));
      keys.forEach((k, i) => { cells[k][l.id] = parts.flat().map(s => clip(s, boxes[i])).filter(Boolean); });
    } catch (e) { console.error(l.id, e); failed.push(l.name); }
  }));
  return { cells, failed };
}
