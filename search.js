// Find a property by street address or by its state ID (SPAN in Vermont, parcel number in New Hampshire).
import { STATES } from './states.js';
import { shapeOf } from './files.js';
import { area, inRings, offset, toEdge } from './geo.js';
import { TOWNS, PLACES } from './towns.js';

const SUFFIX = 'RD ROAD ST STREET AVE AV AVENUE LN LANE DR DRIVE CT COURT CIR CIRCLE HWY HIGHWAY WAY PL PLACE TER TERR TERRACE TRL TRAIL BLVD PIKE TPKE TURNPIKE PATH LOOP ROW SQ SQUARE EXT RTE ROUTE'.split(' ');
const STATE_WORD = { VT: 'VT', VERMONT: 'VT', NH: 'NH', 'NEW HAMPSHIRE': 'NH' };
const clean = s => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();

// "12 Main Street, Barton, VT 05822" -> { number: '12', words: ['MAIN'], town: 'BARTON', state: 'VT' }
export function parseSearch(text) {
  const raw = text.trim(), digits = raw.replace(/\D/g, ''), out = { raw, id: raw.toUpperCase(), number: '', words: [], town: '', state: '' };
  if (/^[\d\s-]+$/.test(raw) && digits.length === 11) out.span = `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  const parts = raw.split(',').map(clean).filter(Boolean);
  const dropState = s => {
    const m = s.match(/^(.*?)\s*\b(VT|VERMONT|NH|NEW HAMPSHIRE)?\s*(\d{5}(?: \d{4})?)?$/);
    if (m[2] && (m[1] || parts.length > 1)) out.state = STATE_WORD[m[2]];
    return m[2] || m[3] ? (m[1] || '').trim() : s;
  };
  if (!parts.length) return out;
  let street = parts.length > 1 ? parts[0] : dropState(parts[0]);
  out.town = parts.slice(1).map(dropState).filter(Boolean)[0] || '';
  let w = street.split(' ').filter(Boolean);
  if (/^\d+[A-Z]?$/.test(w[0]) && w.length > 1) out.number = w.shift().replace(/^0+(?=\d)/, '');
  // Words after "Road", "Street" and so on are the town, if there was no comma.
  const at = w.findIndex((x, i) => i > 0 && SUFFIX.includes(x) && !SUFFIX.includes(w[i + 1]));
  if (at > 0) { if (!out.town) out.town = w.slice(at + 1).join(' '); w = w.slice(0, at); }
  out.words = w;
  return out;
}
const lit = s => `'${s.replace(/'/g, "''")}'`;
const like = s => s.replace(/[%_]/g, '');
export function whereFor(state, q, useTown = true) {
  const f = STATES[state].find, any = [];
  if (state === 'VT' && q.span) return `${f.id}=${lit(q.span)}`;
  if (q.words.length) {
    const tail = q.words.map(like).join('%') + '%';
    // Some towns pad house numbers with zeros: 025 SUMMER ST.
    any.push(q.number ? '(' + ['', '0', '00', '000'].map(z => `UPPER(${f.address}) LIKE ${lit(z + q.number + '%' + tail)}`).join(' OR ') + ')' : `UPPER(${f.address}) LIKE ${lit('%' + tail)}`);
  }
  if (state === 'NH' && /\d/.test(q.id) && !(q.number && q.words.length > 1)) any.push(`UPPER(${f.id}) LIKE ${lit(like(q.id.split(',')[0].trim()) + '%')}`);
  if (!any.length) return null;
  return `(${any.join(' OR ')})` + (useTown && q.town ? ` AND UPPER(${f.town}) LIKE ${lit(like(q.town).replace(/ /g, '%') + '%')}` : '');
}
// Does this property match? Used for saved properties, and to double-check what a server sent.
export function matches(p, q, useTown = true) {
  const a = clean(p.props.Address), id = String(p.props.SPAN || p.props['Parcel number'] || '').toUpperCase();
  if (q.span) return id === q.span;
  if (useTown && q.town && !clean(p.props.Town).startsWith(q.town)) return false;
  if (id && /\d/.test(q.id) && id.startsWith(q.id.split(',')[0].trim())) return true;
  if (!q.words.length || !a) return false;
  const w = a.split(' ');
  if (q.number) { if ((w[0] || '').replace(/^0+(?=\d)/, '') !== q.number) return false; w.shift(); }
  return (' ' + w.join(' ')).includes(' ' + q.words.join(' ')) || w.join('').startsWith(q.words.join(''));
}

// ---------- Coordinates ----------
// Reads a spot the ways people copy them: 44.34, -72.75 or 44.34N 72.75W or 44°20'24"N 72°45'0"W, or a long Google Maps link.
// Google Plus Codes work too, see plusCode() below.
// Returns [lat, lon], or null when the text is something else, such as an address or a parcel number.
export function parseSpot(text) {
  let t = text.trim(), m;
  const plus = plusCode(t); if (plus) return plus;
  if (/^(https?:\/\/|geo:)/i.test(t)) {
    try { t = decodeURIComponent(t); } catch { /* use it as it is */ }
    const two = '(-?\\d+\\.\\d+)', pair = `${two},[+\\s]*${two}`;
    // In a Google link, !3d and !4d are the place itself. The @ is only the middle of the screen, so it comes last.
    m = t.match(new RegExp(`!3d${two}!4d${two}`)) || t.match(new RegExp(`(?:[?&](?:q|ll|query|destination|daddr)=(?:loc:)?|/(?:search|place|dir/[^/]*)/|^geo:)${pair}`, 'i')) || t.match(new RegExp(`@${pair}`));
    if (m) return usa(+m[1], +m[2]);
    throw new Error('That link does not have the coordinates in it. Open it in Google Maps, press and hold the spot, and copy the numbers that show.');
  }
  t = t.toUpperCase().replace(/\b(LATITUDE|LONGITUDE|LONG?|LAT)\b\.?/g, ' ').replace(/\b(NORTH|SOUTH|EAST|WEST)\b/g, w => w[0]).replace(/[()[\]:=]/g, ' ').replace(/[−–]/g, '-').replace(/''/g, '"').trim();
  // One number: degrees, then maybe minutes and seconds, with a letter before or after it.
  const one = String.raw`([NSEW])?\s*([-+]?\d{1,3}(?:\.\d+)?)\s*°?(?:\s*(\d{1,2}(?:\.\d+)?)\s*['′’])?(?:\s*(\d{1,2}(?:\.\d+)?)\s*["″”])?\s*([NSEW])?`;
  m = t.match(new RegExp(`^${one}(?:\\s*[,;/]\\s*|\\s+|(?<=[NSEW°'"′″’”]))${one}$`));
  if (!m) return null;
  // Plain whole numbers are far more likely a parcel number, so ask for a decimal, a degree sign or a letter.
  if (!/[.°NSEW]/.test(t)) return null;
  const read = i => { const dir = m[i] || m[i + 4] || '', v = Math.abs(+m[i + 1]) + (+m[i + 2] || 0) / 60 + (+m[i + 3] || 0) / 3600; return { dir, v: m[i + 1][0] === '-' || dir === 'S' || dir === 'W' ? -v : v }; };
  let a = read(1), b = read(6);
  if (/[EW]/.test(a.dir) || /[NS]/.test(b.dir) || (!a.dir && !b.dir && Math.abs(a.v) > 64 && Math.abs(b.v) < 64)) [a, b] = [b, a];
  if (/[EW]/.test(a.dir) || /[NS]/.test(b.dir)) return null;
  return usa(a.v, b.v);
}
// Google Plus Codes. A full one (8 characters, a plus, then 2 or more) is a spot by itself. A short one is missing its first
// characters and needs a town, which only has to be within about 30 miles, so a middle point for each town is enough.
const PLUS = '23456789CFGHJMPQRVWX';
const plusArea = code => {
  let lat = -90, lon = -180, h = 400, w = 400;
  [...code].forEach((c, i) => {
    const v = PLUS.indexOf(c);
    if (i < 10) { if (i % 2) { w = h; lon += v * w; } else { h /= 20; lat += v * h; } }
    else { h /= 5; w /= 4; lat += Math.floor(v / 4) * h; lon += v % 4 * w; }
  });
  return [lat + h / 2, lon + w / 2];
};
function plusCode(text) {
  let t = text; try { t = decodeURIComponent(text); } catch { /* use it as it is */ }
  const m = t.toUpperCase().replace(/^HTTPS?:\/\/(WWW\.)?PLUS\.CODES\//, '').match(/^([23456789CFGHJMPQRVWX]{4}|[23456789CFGHJMPQRVWX]{6}|[23456789CFGHJMPQRVWX]{8})\s?\+\s?([23456789CFGHJMPQRVWX]{2,7})(?![A-Z0-9])[\s,]*(.*)$/);
  if (!m) return null;
  const code = m[1] + m[2], drop = 8 - m[1].length;
  if (!drop) return usa(...plusArea(code));
  const near = townSpot(m[3]), step = drop === 2 ? 20 : 1; // the short code repeats every this many degrees
  // Work it out for a square that repeats, then move it to the copy nearest the town.
  const spot = plusArea((drop === 2 ? '87' : '87M8').slice(0, drop) + code);
  return usa(...spot.map((v, i) => v + Math.round((near[i] - v) / step) * step));
}
function townSpot(text) {
  const w = clean(text.replace(/\b(USA|UNITED STATES)\b/i, '')).replace(/ \d{5}( \d{4})?$/, ''), m = w.match(/^(.*?)\s*(?:\b(VT|VERMONT|NH|NEW HAMPSHIRE))?$/), name = m[1], st = STATE_WORD[m[2]];
  if (!name) throw new Error('A short Plus Code needs the town after it, such as Barton, VT.');
  const find = (sets, s) => { const k = Object.keys(sets[s]).find(k => clean(k) === name); return k && sets[s][k]; };
  const hits = (st ? [st] : Object.keys(TOWNS)).map(s => find(TOWNS, s) || find(PLACES, s)).filter(Boolean);
  if (hits.length > 1) throw new Error('Both states have a place with that name. Add VT or NH after the town.');
  if (!hits.length) throw new Error('That town was not found. Check the spelling, or use the nearest town in Vermont or New Hampshire.');
  return hits[0];
}
// The United States is all west of Greenwich, so a longitude with no minus sign is a slip and is fixed here.
function usa(lat, lon) {
  lon = -Math.abs(lon);
  if (lat < 17 || lat > 72 || lon < -180 || lon > -64) throw new Error('Those coordinates are not in the United States. Check for a missing or extra digit. Vermont and New Hampshire are near 44, -72.');
  return [lat, lon];
}
// Sort properties into those at a spot (smallest first) and those close by (nearest first). A spot copied from another map
// often lands on the road in front of a lot. Roads and water have no number or address in the records, so they are left out.
export const NEARBY = 60; // metres, about 200 feet
export function around(spot, items) {
  const all = items.filter(p => p.kind === 'area' && isProperty(p)), on = all.filter(p => inRings(spot, p.rings));
  const near = all.filter(p => !on.includes(p)).map(p => [toEdge(spot, p.rings[0]), p]).filter(x => x[0] <= NEARBY).sort((a, b) => a[0] - b[0]).map(x => x[1]);
  return { on: on.sort((a, b) => area(a.rings[0]) - area(b.rings[0])), near };
}
export async function propertyAt(spot, state) {
  const src = STATES[state].parcels[0], [n, e] = [offset(spot, 0, NEARBY), offset(spot, 90, NEARBY)], dy = n[0] - spot[0], dx = e[1] - spot[1];
  const r = await fetch(`${src.url}/query?${new URLSearchParams({ f: 'json', where: '1=1', geometry: [spot[1] - dx, spot[0] - dy, spot[1] + dx, spot[0] + dy].join(), geometryType: 'esriGeometryEnvelope', inSR: '4326', spatialRel: 'esriSpatialRelIntersects', outFields: Object.keys(src.fields).join(), returnGeometry: 'true', outSR: '4326' })}`, { signal: AbortSignal.timeout(25000) });
  if (!r.ok) throw new Error(`error ${r.status}`);
  const j = await r.json(); if (j.error) throw new Error(j.error.message);
  return around(spot, (j.features || []).filter(x => x.geometry?.rings).map(x => shapeOf(x, src.fields)[0]));
}
export const isProperty = p => ['SPAN', 'Parcel number', 'Address', 'Owner'].some(k => String(p.props[k] ?? '').trim());
const LIMIT = 40;
export async function searchState(state, q) {
  const src = STATES[state].parcels[0], f = STATES[state].find;
  const ask = async useTown => {
    const where = whereFor(state, q, useTown); if (!where) return { items: [], more: false };
    const r = await fetch(`${src.url}/query?${new URLSearchParams({ f: 'json', where, outFields: Object.keys(src.fields).join(), returnGeometry: 'true', outSR: '4326', resultRecordCount: LIMIT, orderByFields: `${f.town},${f.address}` })}`);
    if (!r.ok) throw new Error(`error ${r.status}`);
    const j = await r.json(); if (j.error) throw new Error(j.error.message);
    const items = (j.features || []).filter(x => x.geometry?.rings).map(x => shapeOf(x, src.fields)[0]).filter(p => matches(p, q, useTown));
    return { items, more: !!j.exceededTransferLimit };
  };
  const first = await ask(true);
  // Mailing towns often differ from the town the land is in, so try again without it.
  if (first.items.length || !q.town || q.span) return { ...first, state, anyTown: false };
  return { ...await ask(false), state, anyTown: true };
}
