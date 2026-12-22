// Reading and writing GPX, KML, GeoJSON and county parcel data.
const esc = s => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
const close = pts => [...pts, pts[0]];

function details(f, typeName) {
  const l = [typeName(f.type)];
  if (f.species) l.push('Planted: ' + f.species);
  if (f.status) l.push('Status: ' + f.status);
  if (f.acc) l.push(`GPS accuracy: about ${Math.round(f.acc / 0.3048)} ft`);
  if (f.notes) l.push(f.notes);
  for (const c of f.checks || []) l.push(`Checked ${c.at.slice(0, 10)}: ${c.status || ''} ${c.note || ''}`.trim());
  return l.join('\n');
}
export function toGPX(features, typeName) {
  const pt = (tag, p, extra = '') => `<${tag} lat="${p[0].toFixed(7)}" lon="${p[1].toFixed(7)}">${extra}</${tag}>`;
  const meta = f => `<name>${esc(f.name || typeName(f.type))}</name><desc>${esc(details(f, typeName))}</desc>`;
  const w = features.filter(f => f.kind === 'point').map(f => pt('wpt', f.coords[0], `<time>${esc(f.created)}</time>${meta(f)}`));
  const t = features.filter(f => f.kind !== 'point').map(f =>
    `<trk>${meta(f)}<trkseg>${(f.kind === 'area' ? close(f.coords) : f.coords).map(p => pt('trkpt', p)).join('')}</trkseg></trk>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Into the Woods" xmlns="http://www.topografix.com/GPX/1/1">\n${[...w, ...t].join('\n')}\n</gpx>`;
}
export function toKML(features, typeName) {
  const c = pts => pts.map(p => `${p[1].toFixed(7)},${p[0].toFixed(7)},0`).join(' ');
  const geom = f => f.kind === 'point' ? `<Point><coordinates>${c(f.coords)}</coordinates></Point>`
    : f.kind === 'line' ? `<LineString><coordinates>${c(f.coords)}</coordinates></LineString>`
      : `<Polygon><outerBoundaryIs><LinearRing><coordinates>${c(close(f.coords))}</coordinates></LinearRing></outerBoundaryIs></Polygon>`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Into the Woods</name>\n${features.map(f =>
    `<Placemark><name>${esc(f.name || typeName(f.type))}</name><description>${esc(details(f, typeName))}</description>${geom(f)}</Placemark>`).join('\n')}\n</Document></kml>`;
}

// All readers return [{kind, rings, name, notes, props}], with points as [lat, lon].
// "rings" has one entry for points and lines, and outer ring plus holes for areas.
const ok = p => Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180;
const unclose = r => r.length > 3 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? r.slice(0, -1) : r;
const item = (kind, rings, name, notes, props = {}) => ({ kind, rings: rings.map(r => kind === 'area' ? unclose(r) : r), name: name || '', notes: notes || '', props });

export function readFile(text) {
  const t = text.replace(/^\ufeff/, '').trimStart();
  let out;
  if (t.startsWith('{')) out = readGeoJSON(JSON.parse(t));
  else if (t.startsWith('<')) {
    const doc = new DOMParser().parseFromString(t, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('This file is damaged or incomplete.');
    out = doc.documentElement.localName === 'gpx' ? readGPX(doc) : readKML(doc);
  } else throw new Error('Use a GPX, KML or GeoJSON file. For a KMZ or shapefile, convert it to KML first.');
  const good = out.filter(i => i.rings.length && i.rings.every(r => r.length && r.every(ok)));
  if (!good.length) throw new Error('No usable locations were found. The file may be in a map projection other than latitude and longitude.');
  return good;
}
const kids = (n, tag) => [...n.getElementsByTagNameNS('*', tag)];
const own = (n, tag) => [...n.children].find(c => c.localName === tag)?.textContent.trim() || '';
function readGPX(doc) {
  const p = n => [parseFloat(n.getAttribute('lat')), parseFloat(n.getAttribute('lon'))];
  const text = n => own(n, 'desc') || own(n, 'cmt');
  const out = kids(doc, 'wpt').map(n => item('point', [[p(n)]], own(n, 'name'), text(n)));
  for (const n of kids(doc, 'trk')) for (const s of kids(n, 'trkseg')) out.push(line(kids(s, 'trkpt').map(p), own(n, 'name'), text(n)));
  for (const n of kids(doc, 'rte')) out.push(line(kids(n, 'rtept').map(p), own(n, 'name'), text(n)));
  return out;
}
function line(pts, name, notes) {
  const a = pts[0], b = pts[pts.length - 1];
  const loop = pts.length > 3 && a[0] === b[0] && a[1] === b[1];
  return item(loop ? 'area' : 'line', pts.length > 1 ? [pts] : [], name, notes);
}
function readKML(doc) {
  const c = n => (kids(n, 'coordinates')[0]?.textContent || '').trim().split(/\s+/).map(s => s.split(',').map(Number)).map(a => [a[1], a[0]]);
  const out = [];
  for (const m of kids(doc, 'Placemark')) {
    const name = own(m, 'name'), props = {};
    const notes = new DOMParser().parseFromString(own(m, 'description'), 'text/html').body.textContent.trim();
    for (const d of kids(m, 'Data')) props[d.getAttribute('name')] = own(d, 'value');
    for (const d of kids(m, 'SimpleData')) props[d.getAttribute('name')] = d.textContent;
    for (const g of kids(m, 'Point')) out.push(item('point', [c(g)], name, notes, props));
    for (const g of kids(m, 'LineString')) out.push(item('line', [c(g)], name, notes, props));
    for (const g of kids(m, 'Polygon')) out.push(item('area', kids(g, 'LinearRing').map(c), name, notes, props));
  }
  return out;
}
function readGeoJSON(j) {
  const flip = r => r.map(p => [p[1], p[0]]), out = [];
  const list = j.type === 'FeatureCollection' ? j.features : [j.type === 'Feature' ? j : { geometry: j, properties: {} }];
  for (const f of list || []) {
    const p = f.properties || {}, n = String(p.name ?? p.Name ?? p.title ?? ''), d = String(p.notes ?? p.description ?? '');
    const add = (k, r) => out.push(item(k, r, n, d, p));
    const walk = g => {
      if (!g) return;
      if (g.type === 'Point') add('point', [flip([g.coordinates])]);
      if (g.type === 'MultiPoint') g.coordinates.forEach(c => add('point', [flip([c])]));
      if (g.type === 'LineString') add('line', [flip(g.coordinates)]);
      if (g.type === 'MultiLineString') g.coordinates.forEach(c => add('line', [flip(c)]));
      if (g.type === 'Polygon') add('area', g.coordinates.map(flip));
      if (g.type === 'MultiPolygon') g.coordinates.forEach(c => add('area', c.map(flip)));
      if (g.type === 'GeometryCollection') g.geometries.forEach(walk);
    };
    walk(f.geometry);
  }
  return out;
}

// Turn one record from a map server into items, keeping only the wanted fields under plain names.
export function shapeOf(f, fields) {
  const flip = r => r.map(p => [p[1], p[0]]), a = f.attributes || {};
  const props = fields ? Object.fromEntries(Object.entries(fields).map(([k, n]) => [n, a[k]])) : a;
  return f.geometry.rings ? [item('area', f.geometry.rings.map(flip), '', '', props)] : f.geometry.paths.map(s => item('line', [flip(s)], '', '', {}));
}
// Most state and county GIS offices publish parcels as an "ArcGIS REST" layer. Given that
// layer's address, download the parcels inside the box b.
export async function fetchParcels(url, b, fields, onProgress = () => {}) {
  const base = url.trim().split('?')[0].replace(/\/(query)?\/?$/, '');
  if (!/^https:\/\/.+\/(MapServer|FeatureServer)\/\d+$/i.test(base))
    throw new Error('The address should start with https:// and end in MapServer/ or FeatureServer/ and a number, such as .../MapServer/0');
  const out = [], seen = new Set();
  let got = 0;
  for (let page = 0; page < 40; page++) {
    const q = new URLSearchParams({
      f: 'json', where: '1=1', outFields: fields ? Object.keys(fields).join() || 'objectid' : '*', returnGeometry: 'true', outSR: '4326', inSR: '4326',
      geometry: `${b.west},${b.south},${b.east},${b.north}`, geometryType: 'esriGeometryEnvelope',
      spatialRel: 'esriSpatialRelIntersects'
    });
    if (page) q.set('resultOffset', got);
    const r = await fetch(`${base}/query?${q}`);
    if (!r.ok) throw new Error(`The map server answered with error ${r.status}.`);
    const j = await r.json();
    if (j.error) throw new Error(`The map server said: ${j.error.message || 'unknown error'}`);
    let fresh = 0;
    got += (j.features || []).length;
    for (const f of j.features || []) {
      const shape = f.geometry?.rings || f.geometry?.paths;
      if (!shape?.length) continue;
      const key = JSON.stringify(shape[0].slice(0, 4)) + JSON.stringify(f.attributes);
      if (seen.has(key)) continue;
      seen.add(key); fresh++;
      out.push(...shapeOf(f, fields));
    }
    onProgress(out.length);
    if (!j.exceededTransferLimit) return { items: out, complete: true };
    if (!fresh) break;
  }
  return { items: out, complete: false };
}
