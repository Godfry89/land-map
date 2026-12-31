// Run with: node --test tests/
// Reference numbers come from pyproj (the standard geodesy library), WGS84.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as g from '../geo.js';
const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);
const P = [[40.1, -80.5], [40.1, -80.49], [40.108, -80.487], [40.11, -80.502]];
test('area and perimeter match pyproj', () => { near(g.area(P), 1069816.90, 1069816 * 0.0005); near(g.pathLength(P, true), 4198.47, 0.5); });
test('distance and bearing match pyproj', () => { near(g.distance(P[0], P[2]), 1420.454, 0.1); near(g.bearing(P[0], P[2]), 51.287, 0.02); });
test('offset matches pyproj', () => { const p = g.offset(P[0], 45.504, 500); near(p[0], 40.1031559, 1e-6); near(p[1], -80.4958172, 1e-6); });
test('survey bearings', () => {
  near(g.parseCall('N 45°30\'15" E 210.5 ft').bearing, 45.504, 0.001); near(g.parseCall('N 45°30\'15" E 210.5 ft').metres, 64.16, 0.01);
  near(g.parseCall('S 10 30 00 W, 1,320 feet').bearing, 190.5, 0.001); near(g.parseCall("S 10-30-00 W 100'").metres, 30.48, 0.001);
  near(g.parseCall('N 10° W 100 m').metres, 100, 0); near(g.parseCall('S 89.5 E 10').bearing, 90.5, 1e-9); assert.equal(g.parseCall('hello'), null);
});
test('a square of calls closes and a typo does not', () => {
  const c = s => s.map(g.parseCall), ok = g.walkCalls(P[0], c(['N 0 E 660', 'N 90 E 660', 'S 0 E 660', 'S 90 W 660']));
  assert.ok(ok.closed); assert.equal(ok.pts.length, 4); near(g.area(ok.pts) / g.ACRE, 10, 0.01);
  assert.ok(!g.walkCalls(P[0], c(['N 0 E 660', 'N 90 E 660', 'S 0 E 60', 'S 90 W 660'])).closed);
});
test('coordinates', () => {
  assert.deepEqual(g.parseCoord('40.1, -80.5'), [40.1, -80.5]);
  const p = g.parseCoord('40°07\'24.2"N 80°34\'04.1"W'); near(p[0], 40.123389, 1e-5); near(p[1], -80.567806, 1e-5);
  assert.equal(g.parseCoord('140, 10'), null);
});
test('averaging ignores a bad fix and does not claim false accuracy', () => {
  const r = g.averageFixes([{ lat: 40, lon: -80, acc: 5 }, { lat: 40.00001, lon: -80, acc: 5 }, { lat: 40.01, lon: -80, acc: 60 }]);
  assert.equal(r.used, 2); near(r.pos[0], 40.000005, 1e-7); assert.equal(r.acc, 5);
});
test('crossing outline', () => { assert.ok(!g.selfCrosses(P)); assert.ok(g.selfCrosses([P[0], P[2], P[1], P[3]])); });
test('tiles', () => { assert.deepEqual(g.tileXY(40.1, -80.5, 16), [18113, 24786]); });
test('sign spacing on a 1,320 ft square', () => {
  const o = [44.9, -72.2], q = [o, g.offset(o, 0, 1320 * g.FT)]; q.push(g.offset(q[1], 90, 1320 * g.FT), g.offset(o, 90, 1320 * g.FT));
  // An extra point part way along a straight side is not a corner.
  const ring = [q[0], g.offset(q[0], 0, 500 * g.FT), q[1], q[2], q[3]];
  let r = g.signCheck(ring, []); assert.equal(r.corners.length, 4); assert.equal(r.bare.length, 4); assert.equal(r.gaps.length, 1); assert.equal(r.gaps[0].needed, 14); near(r.total / g.FT, 5280, 2);
  r = g.signCheck(ring, q); assert.equal(r.bare.length, 0); assert.equal(r.gaps.length, 4); assert.equal(r.gaps[0].needed, 3);
  const full = q.flatMap((p, i) => [0, 330, 660, 990].map(d => g.offset(p, i * 90, d * g.FT)));
  r = g.signCheck(ring, full); assert.equal(r.counted, 16); assert.equal(r.gaps.length, 0); assert.equal(r.bare.length, 0);
  const less = full.filter((_, i) => i !== 1 && i !== 0); r = g.signCheck(ring, less); assert.equal(r.gaps.length, 1); near(r.gaps[0].length / g.FT, 990, 2); assert.equal(r.bare.length, 1);
  r = g.signCheck(ring, [...full, g.offset(o, 45, 300)]); assert.equal(r.off.length, 1);
});
test('recording date', () => { assert.equal(g.addDays('2026-12-22', 365), '2027-12-22'); assert.equal(g.addDays('2027-12-22', 365), '2028-12-21'); assert.equal(g.daysBetween('2027-03-01', '2027-04-01'), 31); });

import { stateAt, MAPS } from '../states.js';
test('state lookup', () => {
  const VT = [[44.94, -72.21], [44.48, -73.21], [43.65, -72.33], [42.85, -72.6], [44.42, -72.02]], NH = [[45.05, -71.39], [44.49, -71.565], [43.70, -72.28], [42.93, -72.28], [43.06, -70.77], [43.64, -72.25]];
  VT.forEach(p => assert.equal(stateAt(...p), 'VT', String(p))); NH.forEach(p => assert.equal(stateAt(...p), 'NH', String(p)));
  [[42.36, -71.06], [43.66, -70.26], [44.7, -73.5], [45.5, -73.57]].forEach(p => assert.equal(stateAt(...p), null, String(p)));
});
test('each state uses its own photo', () => {
  const u = (lat, lon, z) => MAPS[0].url(z, ...g.tileXY(lat, lon, z));
  assert.match(u(44.94, -72.21, 17), /vcgi/); assert.match(u(43.2, -71.54, 17), /unh\.edu/); assert.match(u(43.2, -71.54, 9), /nationalmap/);
});

import { parseSearch, whereFor, matches } from '../search.js';
test('address search', () => {
  const q = parseSearch('12 Main Street, Barton, VT 05822'); assert.deepEqual([q.number, q.words, q.town, q.state], ['12', ['MAIN'], 'BARTON', 'VT']);
  const r = parseSearch('25 summer st lancaster nh'); assert.deepEqual([r.number, r.words, r.town, r.state], ['25', ['SUMMER'], 'LANCASTER', 'NH']);
  assert.equal(parseSearch('00000000000').span, '000-000-00000'); assert.equal(parseSearch('000-000-00000').span, '000-000-00000');
  assert.deepEqual(parseSearch('Old-Mill Rd').words, ['OLD', 'MILL']);
  const p = (Address, Town, more) => ({ props: { Address, Town, ...more } });
  assert.ok(matches(p('025 SUMMER ST', 'LANCASTER'), r)); assert.ok(!matches(p('125 SUMMER ST', 'LANCASTER'), r)); assert.ok(!matches(p('25 SUMMER ST', 'Lebanon'), r));
  assert.ok(matches(p('40 OLD-MILL', 'X'), parseSearch('40 Old Mill Road'))); assert.ok(matches(p('40 OLDMILL RD', 'X'), parseSearch('40 Old Mill Road')));
  assert.ok(matches(p('', 'CONCORD', { 'Parcel number': '13744' }), parseSearch('13744')));
  assert.ok(!whereFor('NH', parseSearch("1 O'Neil' OR 1=1 --")).replace(/'[^']*'/g, '').includes('1=1'));
});
import { parseSpot } from '../search.js';
test('coordinates typed or pasted in the search box', () => {
  for (const t of ['44.34, -72.75', '44.34 -72.75', '(44.34, -72.75)', '44.34,-72.75', '44.34, 72.75', '-72.75, 44.34', '44.34N 72.75W', 'N44.34 W72.75', 'N 44.34, W 72.75', '44.34° N, 72.75° W', 'W72.75 N44.34', 'Lat: 44.34 Long: -72.75', 'latitude 44.34, longitude -72.75',
    '44°20\'24"N 72°45\'00"W', '44°20’24”N, 72°45’0”W', '44° 20.4\' N 72° 45\' W', '44°20\'24"N72°45\'0"W', '44.34, −72.75', 'geo:44.34,-72.75?z=17',
    'https://www.google.com/maps/@44.34,-72.75,17z', 'https://www.google.com/maps/place/X/@44.1,-72.1,17z/data=!3m1!4b1!4m4!3m3!8m2!3d44.34!4d-72.75', 'https://maps.google.com/?q=44.34,-72.75', 'https://www.google.com/maps/search/?api=1&query=44.34%2C-72.75', 'https://www.google.com/maps/search/44.34,+-72.75']) {
    const p = parseSpot(t); assert.ok(p, t); near(p[0], 44.34, 1e-6); near(p[1], -72.75, 1e-6);
  }
  for (const t of ['12 Main St, Barton', '000-000-00000', '00000000000', '13744', '12 34', '101-22', '25 summer st lancaster nh', '12.5', '40 N Main St', 'R1 22', '']) assert.equal(parseSpot(t), null, t);
  for (const t of ['4.434, -72.75', '144.34, -72.75', 'https://maps.app.goo.gl/abc123']) assert.throws(() => parseSpot(t), Error, t);
});
test('Google Plus Codes', () => {
  // Made-up spot in Waterbury, VT; the answers come from Google's own open-location-code library.
  const full = '87P98782+228', want = [44.3150375, -72.749921875];
  for (const t of [full, full.toLowerCase(), 'https://plus.codes/' + full, '8782+228 Waterbury, VT', '8782+228 Waterbury, Vermont, USA', '8782+228, Waterbury VT 05676', 'P98782+228 Waterbury VT']) {
    const p = parseSpot(t); near(p[0], want[0], 1e-6, t); near(p[1], want[1], 1e-6, t);
  }
  assert.throws(() => parseSpot('8782+228'), /needs the town/); assert.throws(() => parseSpot('8782+228 Nowhereville, VT'), /not found/);
  assert.throws(() => parseSpot('8782+228 Plymouth'), /Add VT or NH/);
});
