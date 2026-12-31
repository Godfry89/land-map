// Pure map math. No browser features here, so it can be tested on its own.
const A = 6378137, F = 1 / 298.257223563, E2 = F * (2 - F), RAD = Math.PI / 180;
export const FT = 0.3048, ACRE = 4046.8564224;

// Metres per degree of latitude and longitude at a given latitude (WGS84).
function scale(lat) {
  const s = Math.sin(lat * RAD), w = 1 - E2 * s * s;
  return { y: (A * (1 - E2) / Math.pow(w, 1.5)) * RAD, x: (A / Math.sqrt(w)) * Math.cos(lat * RAD) * RAD };
}
// Points are always [lat, lon].
export function distance(p, q) {
  const k = scale((p[0] + q[0]) / 2);
  return Math.hypot((q[1] - p[1]) * k.x, (q[0] - p[0]) * k.y);
}
export function bearing(p, q) {
  const k = scale((p[0] + q[0]) / 2);
  return (Math.atan2((q[1] - p[1]) * k.x, (q[0] - p[0]) * k.y) / RAD + 360) % 360;
}
export function pathLength(pts, closed = false) {
  let d = 0;
  for (let i = 1; i < pts.length; i++) d += distance(pts[i - 1], pts[i]);
  if (closed && pts.length > 2) d += distance(pts[pts.length - 1], pts[0]);
  return d;
}
export function area(pts) {
  if (pts.length < 3) return 0;
  const lat0 = pts.reduce((s, p) => s + p[0], 0) / pts.length, k = scale(lat0), o = pts[0];
  const xy = pts.map(p => [(p[1] - o[1]) * k.x, (p[0] - o[0]) * k.y]);
  let a = 0;
  xy.forEach((p, i) => { const q = xy[(i + 1) % xy.length]; a += p[0] * q[1] - q[0] * p[1]; });
  return Math.abs(a / 2);
}
// True when the outline crosses itself, which makes the area meaningless.
export function selfCrosses(pts) {
  const side = (a, b, c) => Math.sign((b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]));
  const n = pts.length;
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue;
    const a = pts[i], b = pts[(i + 1) % n], c = pts[j], d = pts[(j + 1) % n];
    if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return true;
  }
  return false;
}
export function offset(p, bearingDeg, metres) {
  let lat = p[0], lon = p[1];
  for (let i = 0; i < 3; i++) {
    const k = scale((p[0] + lat) / 2);
    lat = p[0] + metres * Math.cos(bearingDeg * RAD) / k.y;
    lon = p[1] + metres * Math.sin(bearingDeg * RAD) / k.x;
  }
  return [lat, lon];
}
export const compass = b => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(b / 45) % 8];

export function fmtDist(m) {
  const ft = m / FT;
  return ft < 1000 ? `${Math.round(ft)} ft` : ft < 5280 ? `${Math.round(ft).toLocaleString('en-US')} ft (${(ft / 5280).toFixed(2)} mi)` : `${(ft / 5280).toFixed(2)} mi`;
}
export function fmtArea(m2) {
  const ac = m2 / ACRE;
  return ac < 0.1 ? `${Math.round(m2 / FT / FT).toLocaleString('en-US')} sq ft` : `${ac.toFixed(ac < 10 ? 2 : 1)} acres`;
}

// Average GPS fixes taken while standing still. Better fixes count for more, and
// fixes much worse than the best one are ignored. The accuracy we report is the
// typical accuracy the phone gave: averaging cannot remove an error that every
// fix shares (for example, signal bouncing off trees), so we do not claim it does.
export function averageFixes(fixes) {
  if (!fixes.length) return null;
  const best = Math.min(...fixes.map(f => f.acc));
  const good = fixes.filter(f => f.acc <= Math.max(best * 2, 5));
  let w = 0, lat = 0, lon = 0;
  for (const f of good) { const k = 1 / Math.max(f.acc, 1) ** 2; w += k; lat += f.lat * k; lon += f.lon * k; }
  const pos = [lat / w, lon / w];
  const acc = good.map(f => f.acc).sort((a, b) => a - b)[Math.floor(good.length / 2)];
  const spread = Math.sqrt(good.reduce((s, f) => s + distance(pos, [f.lat, f.lon]) ** 2, 0) / good.length);
  return { pos, acc: Math.max(acc, spread), used: good.length, total: fixes.length };
}

// One coordinate pair per line: decimal ("40.1234, -80.5678") or
// degrees-minutes-seconds (40°07'24.2"N 80°34'04.1"W).
export function parseCoord(line) {
  const parts = [...line.matchAll(/(-?\d+(?:\.\d+)?)\s*°\s*(?:(\d+(?:\.\d+)?)\s*['′’]\s*)?(?:(\d+(?:\.\d+)?)\s*["″”]\s*)?([NSEW])?/gi)];
  let lat, lon;
  if (parts.length === 2) {
    [lat, lon] = parts.map(m => {
      const v = Math.abs(+m[1]) + (+(m[2] || 0)) / 60 + (+(m[3] || 0)) / 3600;
      return m[1].startsWith('-') || /[SW]/i.test(m[4] || '') ? -v : v;
    });
  } else {
    const m = line.trim().match(/^(-?\d+(?:\.\d+)?)\s*([NS])?[\s,;]+(-?\d+(?:\.\d+)?)\s*([EW])?$/i);
    if (!m) return null;
    lat = /S/i.test(m[2] || '') ? -Math.abs(+m[1]) : +m[1];
    lon = /W/i.test(m[4] || '') ? -Math.abs(+m[3]) : +m[3];
  }
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? [lat, lon] : null;
}

// One survey call per line: N 45°30'15" E 210.5 ft (feet, or "m" for metres).
export function parseCall(line) {
  const m = line.trim().match(/^([NS])\s*(\d+(?:\.\d+)?)\s*[°\s-]?\s*(?:(\d+(?:\.\d+)?)\s*['′’\s-]\s*)?(?:(\d+(?:\.\d+)?)\s*["″”]?\s*)?([EW])[\s,;]+([\d,]+(?:\.\d+)?)\s*(feet|foot|ft|'|m|meters|metres)?\.?$/i);
  if (!m) return null;
  const deg = +m[2] + (+(m[3] || 0)) / 60 + (+(m[4] || 0)) / 3600;
  if (deg > 90) return null;
  const n = m[1].toUpperCase() === 'N', e = m[5].toUpperCase() === 'E';
  const b = n ? (e ? deg : 360 - deg) : (e ? 180 - deg : 180 + deg);
  return { bearing: b % 360, metres: +m[6].replace(/,/g, '') * (/^m/i.test(m[7] || '') ? 1 : FT) };
}
// Walk the calls from a known corner. "gap" is how far the end misses the start.
export function walkCalls(start, calls, rotate = 0) {
  const pts = [start];
  for (const c of calls) pts.push(offset(pts[pts.length - 1], c.bearing + rotate, c.metres));
  const gap = distance(pts[pts.length - 1], start);
  const closed = gap < Math.max(3, pathLength(pts) * 0.01);
  if (closed) pts.pop();
  return { pts, gap, closed };
}

// Slippy-map tile numbers.
export function tileXY(lat, lon, z) {
  const n = 2 ** z, clamp = v => Math.min(n - 1, Math.max(0, Math.floor(v)));
  return [clamp((lon + 180) / 360 * n), clamp((1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2 * n)];
}
export function tilesFor(b, zMin, zMax) {
  const out = [];
  for (let z = zMin; z <= zMax; z++) {
    const [x0, y0] = tileXY(b.north, b.west, z), [x1, y1] = tileXY(b.south, b.east, z);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push([z, x, y]);
  }
  return out;
}
// Metres from a point to the closest edge of an outline.
export function toEdge(p, ring) {
  const kx = 111320 * Math.cos(p[0] * Math.PI / 180), ky = 110950, at = q => [(q[1] - p[1]) * kx, (q[0] - p[0]) * ky];
  return Math.min(...ring.map((q, i) => {
    const [ax, ay] = at(q), [bx, by] = at(ring[(i + 1) % ring.length]), dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(ax + t * dx, ay + t * dy);
  }));
}
export function inRings(p, rings) {
  let inside = false;
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [yi, xi] = r[i], [yj, xj] = r[j];
    if (yi > p[0] !== yj > p[0] && p[1] < (xj - xi) * (p[0] - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// ---------- Posted signs ----------
// Drop outline points that barely bend the line, so a wiggly edge is not all "corners".
function simplify(xy, tol) {
  if (xy.length < 3) return xy;
  const a = xy[0], b = xy[xy.length - 1], L = Math.hypot(b.x - a.x, b.y - a.y);
  let far = 0, at = 0;
  for (let i = 1; i < xy.length - 1; i++) {
    const p = xy[i], d = L ? Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / L : Math.hypot(p.x - a.x, p.y - a.y);
    if (d > far) { far = d; at = i; }
  }
  return far <= tol ? [a, b] : [...simplify(xy.slice(0, at + 1), tol).slice(0, -1), ...simplify(xy.slice(at), tol)];
}
// Check signs against a boundary. Distances are measured along the line.
// near: how far off the line a sign may be and still count. cornerNear: how close to a corner.
export function signCheck(ring, signs, { max = 400 * FT, near = 75 * FT, cornerNear = 50 * FT, turn = 30 } = {}) {
  const k = scale(ring[0][0]), o = ring[0];
  const xy = ring.map((p, i) => ({ x: (p[1] - o[1]) * k.x, y: (p[0] - o[0]) * k.y, i })), n = xy.length;
  const cum = [0];
  for (let i = 0; i < n; i++) { const a = xy[i], b = xy[(i + 1) % n]; cum.push(cum[i] + Math.hypot(b.x - a.x, b.y - a.y)); }
  const total = cum[n], at = s => {
    s = ((s % total) + total) % total; let i = 0; while (i < n - 1 && cum[i + 1] <= s) i++;
    const t = (s - cum[i]) / (cum[i + 1] - cum[i] || 1), a = ring[i], b = ring[(i + 1) % n];
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  };
  // Start from the point farthest from point 0 so both ends of the simplification are real corners.
  let f = 0; xy.forEach((p, i) => { if (Math.hypot(p.x, p.y) > Math.hypot(xy[f].x, xy[f].y)) f = i; });
  const loop = [...xy.slice(f), ...xy.slice(0, f)]; let g = 0;
  loop.forEach((p, i) => { if (Math.hypot(p.x - loop[0].x, p.y - loop[0].y) > Math.hypot(loop[g].x - loop[0].x, loop[g].y - loop[0].y)) g = i; });
  const s = [...simplify(loop.slice(0, g + 1), 3).slice(0, -1), ...simplify([...loop.slice(g), loop[0]], 3).slice(0, -1)];
  const corners = s.filter((p, i) => {
    const a = s[(i - 1 + s.length) % s.length], b = s[(i + 1) % s.length];
    const d = Math.abs(Math.atan2(b.y - p.y, b.x - p.x) - Math.atan2(p.y - a.y, p.x - a.x)) / RAD;
    return Math.min(d, 360 - d) >= turn;
  }).map(p => ring[p.i]);
  const on = [], off = [];
  for (const q of signs) {
    const x = (q[1] - o[1]) * k.x, y = (q[0] - o[0]) * k.y; let best = { d: Infinity };
    for (let i = 0; i < n; i++) {
      const a = xy[i], b = xy[(i + 1) % n], len = cum[i + 1] - cum[i]; if (!len) continue;
      const t = Math.min(1, Math.max(0, ((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / len ** 2));
      const d = Math.hypot(a.x + (b.x - a.x) * t - x, a.y + (b.y - a.y) * t - y);
      if (d < best.d) best = { d, s: cum[i] + t * len };
    }
    best.d <= near ? on.push(best.s) : off.push(q);
  }
  on.sort((a, b) => a - b);
  const gaps = [];
  const add = (from, len) => {
    if (len <= max) return;
    const path = [at(from)];
    for (let turn = 0; turn < 2; turn++) for (let i = 0; i < n; i++) { const c = cum[i] + turn * total; if (c > from && c < from + len) path.push(ring[i]); }
    gaps.push({ length: len, needed: Math.ceil(len / max - 1e-9) - (on.length ? 1 : 0), path: [...path, at(from + len)] });
  };
  if (!on.length) add(0, total);
  on.forEach((v, i) => add(v, i + 1 < on.length ? on[i + 1] - v : total - v + on[0]));
  return { total, corners, bare: corners.filter(c => !signs.some(q => distance(c, q) <= cornerNear)), gaps, counted: on.length, off };
}
// Whole days, by calendar date, so daylight saving time cannot shift the answer.
const utc = d => { const [y, m, x] = d.split('-').map(Number); return Date.UTC(y, m - 1, x); };
export const addDays = (d, n) => new Date(utc(d) + n * 864e5).toISOString().slice(0, 10);
export const daysBetween = (a, b) => Math.round((utc(b) - utc(a)) / 864e5);
