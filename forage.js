// Foraging: which places count as foraging spots, what was picked around this date before, and avoid zones.
import { daysBetween, inRings } from './geo.js';

export const TREES = ['Apple', 'Ash', 'Beech', 'Birch', 'Elm', 'Hemlock', 'Maple', 'Oak', 'Pine or spruce', 'Poplar'];
export const SLOPES = ['Flat', 'Gentle slope', 'Steep slope'];
export const FACING = ['North', 'East', 'South', 'West'];
export const WETNESS = ['Dry', 'Moist', 'Wet', 'Standing water'];
export const REASONS = ['Sprayed field or lawn', 'Roadside', 'Old dump', 'Old orchard or farm site', 'Other'];

export const visits = f => (f.log || []).filter(e => !e.removed).sort((a, b) => b.date.localeCompare(a.date));
export const resting = (f, today) => !!f.restUntil && today < f.restUntil;

const pad = n => String(n).padStart(2, '0');
// Days between two dates ignoring the year, so December 28 and January 3 are 6 days apart.
export function seasonGap(a, b) {
  const y = +a.slice(0, 4); let [, m, d] = b.split('-').map(Number); if (m === 2 && d === 29) d = 28;
  return Math.min(...[y - 1, y, y + 1].map(n => Math.abs(daysBetween(a, `${n}-${pad(m)}-${pad(d)}`))));
}
// Visits from past years (at least half a year ago) within `window` days of this time of year.
export function readyNow(spots, today, window = 14) {
  const out = [];
  for (const f of spots) {
    const hits = visits(f).filter(e => daysBetween(e.date, today) > 180 && seasonGap(today, e.date) <= window);
    if (hits.length) out.push({ f, hits, resting: resting(f, today) });
  }
  return out.sort((a, b) => a.resting - b.resting || b.hits.length - a.hits.length);
}
// Areas drawn as avoid zones that contain this point.
export const zonesAt = (p, places) => places.filter(z => z.type === 'avoid' && z.kind === 'area' && inRings(p, [z.coords]));
