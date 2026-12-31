import test from 'node:test'; import assert from 'node:assert/strict';
import { nice, vtName, nhName, join, placeNames, cellsIn, cellBox } from '../streets.js';
test('road names read well', () => {
  assert.equal(nice('N MAIN ST'), 'N Main St'); assert.equal(nice("O'NEIL  RD"), "O'neil Rd"); assert.equal(nice('MCNALL RD'), 'McNall Rd'); assert.equal(nice('VT ROUTE 100'), 'VT Route 100'); assert.equal(nice('OLD-MILL RD'), 'Old-Mill Rd');
  assert.deepEqual(vtName({ PRIMARYNAME: 'STOWE ST', RTNUMBER: '100', AOTCLASS: 30 }), { n: 'Stowe St (VT 100)', k: 1 });
  assert.deepEqual(vtName({ PRIMARYNAME: 'US ROUTE 2', RTNUMBER: '2', AOTCLASS: 40 }), { n: 'US Route 2', k: 1 });
  assert.deepEqual(vtName({ PRIMARYNAME: 'HILL RD', RTNUMBER: '4', AOTCLASS: 3 }), { n: 'Hill Rd', k: 0 }); // 4 is a town highway number here
  assert.equal(nhName({ STREET: 'No Name' }).n, ''); assert.equal(nhName({ STREET: 'Bridge St', HIORDER_ROUTE_NAME: 'NH 175A East' }).n, 'Bridge St (NH 175A)'); assert.equal(nhName({ STREET: 'NH Route 175', HIORDER_ROUTE_NAME: 'NH 175' }).n, 'NH Route 175');
});
test('pieces of a road are joined, and one seen in two squares counts once', () => {
  const r = (id, n, ...paths) => ({ s: 'VT', k: 0, id, n, paths });
  const j = join([r(1, 'A', [[0, 0], [0, 1]]), r(2, 'A', [[0, 2], [0, 1]]), r(1, 'A', [[0, 0], [0, 1]]), r(3, 'B', [[0, 1], [1, 1]]), r(4, 'A', [[0, 3], [0, 2]])]);
  assert.equal(j.length, 2); assert.equal(j[0].paths.length, 1); assert.equal(j[0].paths[0].length, 4);
  join([r(9, 'Loop', [[0, 0], [0, 1], [1, 1], [0, 0]])]); // must not hang
});
test('names stay on screen, upright and apart', () => {
  const at = placeNames([{ n: 'Long Rd', pts: [[1000, 100], [0, 100]] }, { n: 'Close Rd', pts: [[0, 104], [1000, 104]] }, { n: 'Tiny', pts: [[5, 300], [9, 300]] }, { n: 'Up St', pts: [[200, 700], [200, 300]] }], [400, 800], t => t.length * 7);
  assert.ok(at.every(l => l.x > 0 && l.x < 400 && l.y > 0 && l.y < 800 && Math.abs(l.turn) <= 90)); assert.ok(!at.some(l => l.n === 'Tiny')); assert.ok(at.some(l => l.n === 'Up St'));
  for (const a of at) for (const b of at) if (a !== b && Math.abs(a.y - b.y) < 16 && Math.abs(a.turn) < 5 && Math.abs(b.turn) < 5) assert.ok(Math.abs(a.x - b.x) > 40);
});
test('map squares cover their area', () => {
  const [k] = cellsIn({ west: -72.75, east: -72.749, north: 44.341, south: 44.34 }), b = cellBox(k);
  assert.ok(b.west <= -72.75 && b.east >= -72.75 && b.south <= 44.34 && b.north >= 44.34);
});
import { photoDate } from '../states.js';
test('photo dates', () => {
  assert.equal(photoDate('topo', 15, 'VT'), null); assert.match(photoDate('vt-aerial', 15, 'VT').when, /April 16 to June 1, 2024/);
  assert.equal(photoDate('vt-aerial', 15, 'VT', 2027).when, '2027'); assert.match(photoDate('vt-aerial', 15, 'NH').when, /2021 or spring 2022/);
  assert.equal(photoDate('vt-aerial', 11, 'VT').short, 'mixed years'); assert.equal(photoDate('vt-aerial', 15, null).short, 'unknown');
});
