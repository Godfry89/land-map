// Find a property by street address or by its state ID (SPAN in Vermont, parcel number in New Hampshire).
import { STATES } from './states.js';
import { shapeOf } from './files.js';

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
