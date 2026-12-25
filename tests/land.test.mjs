import test from 'node:test';
import assert from 'node:assert/strict';
import { area, inRings } from '../geo.js';
import { cellAt, cellBox, cellsIn, clipRing, fromText, fetchLand, ask } from '../land.js';
const b = { south: 0, north: 1, west: 0, east: 1 };
test('map squares: every point is inside its own square, and neighbors meet exactly', () => {
  const k = cellAt(44.34, -72.75), c = cellBox(k); assert.ok(c.south < 44.34 && c.north > 44.34 && c.west < -72.75 && c.east > -72.75);
  const [x, y] = k.split('/').map(Number); assert.equal(cellBox(`${x + 1}/${y}`).west, c.east); assert.equal(cellBox(`${x}/${y + 1}`).north, c.south);
  assert.deepEqual(cellsIn({ south: 44.34, north: 44.34, west: -72.75, east: -72.75 }), [k]); assert.ok(cellsIn({ south: 40, north: 45, west: -73, east: -70 }, 30).length <= 31);
});
test('cutting shapes to a square', () => {
  assert.equal(clipRing([[-1, -1], [-1, 2], [2, 2], [2, -1]], b).length, 4); assert.deepEqual(clipRing([[5, 5], [5, 6], [6, 6]], b), []);
  const tri = clipRing([[0.5, 0.5], [0.5, 2], [2, 0.5]], b); for (const p of tri) assert.ok(p.every(v => v >= 0 && v <= 1)); assert.ok(inRings([0.6, 0.6], [tri]));
});
test('pieces add up to the whole', () => {
  const shape = [[44.30, -72.80], [44.31, -72.70], [44.36, -72.71], [44.33, -72.74], [44.37, -72.79]], cells = cellsIn({ south: 44.29, north: 44.38, west: -72.81, east: -72.69 });
  const sum = cells.reduce((n, k) => { const r = clipRing(shape, cellBox(k)); return n + (r.length > 2 ? area(r) : 0); }, 0); assert.ok(Math.abs(sum / area(shape) - 1) < 1e-3, String(sum / area(shape)));
});
test('USDA outlines, with holes and mixed kinds', () => {
  assert.deepEqual(fromText('POLYGON ((-72 44, -72 45, -71 45, -72 44), (-71.9 44.2, -71.9 44.3, -71.8 44.3, -71.9 44.2))').map(r => r[0]), [[44, -72], [44.2, -71.9]]);
  assert.equal(fromText('GEOMETRYCOLLECTION (LINESTRING (-72 44, -72 45), POLYGON ((-72 44, -72 45, -71 45, -72 44)))').length, 1); assert.deepEqual(fromText(null), []);
});
test('one service failing does not lose the others, and a failed layer is never saved as empty', async () => {
  const k = cellAt(44.34, -72.75), sq = { c: 'w2', t: '', rings: [[[44, -73], [44, -72], [45, -72], [45, -73]]] };
  const err = console.error; console.error = () => {};
  const r = await fetchLand([k], { wet: { VT: async () => [sq], NH: async () => { throw new Error('should not be asked'); } }, flood: { VT: async () => [], both: async () => { throw new Error('down'); } }, soil: { both: async () => [] } }); console.error = err;
  assert.deepEqual(r.failed, ['Flood and river areas']); assert.equal(r.cells[k].wet.length, 1); assert.ok(!('flood' in r.cells[k])); assert.deepEqual(r.cells[k].soil, []);
  await assert.rejects(fetchLand([cellAt(40, -100)]), /Vermont and New Hampshire/);
});
test('a dropped connection is tried again, three times at most', async () => {
  const real = globalThis.fetch; let n = 0, bad = 2;
  globalThis.fetch = async () => { if (++n <= bad) throw new TypeError('Failed to fetch'); return new Response('{"a":1}'); };
  try { assert.deepEqual(await ask('x', {}, 1), { a: 1 }); assert.equal(n, 3); n = 0; bad = 9; await assert.rejects(ask('x', {}, 1)); assert.equal(n, 3); } finally { globalThis.fetch = real; }
});
