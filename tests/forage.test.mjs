import test from 'node:test';
import assert from 'node:assert/strict';
import { seasonGap, readyNow, resting, zonesAt } from '../forage.js';
import { SEASONS, seasonStatus } from '../seasons.js';
test('time of year, ignoring the year', () => {
  assert.equal(seasonGap('2027-01-03', '2025-12-28'), 6); assert.equal(seasonGap('2026-12-28', '2024-01-03'), 6); assert.equal(seasonGap('2027-05-10', '2025-05-10'), 0);
  assert.ok(seasonGap('2027-03-01', '2024-02-29') <= 1); assert.ok(seasonGap('2027-07-01', '2026-01-01') > 170);
});
test('ready about now: past years only, resting spots last, removed visits ignored', () => {
  const spot = (id, dates, more) => ({ id, log: dates.map((date, i) => ({ id: id + i, date })), ...more });
  const r = readyNow([spot('rest', ['2025-05-10'], { restUntil: '2028-05-01' }), spot('yes', ['2026-05-20']), spot('edge', ['2026-05-24']), spot('out', ['2026-05-25']), spot('thisyear', ['2027-05-08']), { id: 'gone', log: [{ id: 'x', date: '2026-05-10', removed: true }] }, { id: 'none' }], '2027-05-10');
  assert.deepEqual(r.map(x => x.f.id), ['yes', 'edge', 'rest']);
});
test('a rest ends on the chosen day', () => { assert.ok(resting({ restUntil: '2027-05-01' }, '2027-04-30')); assert.ok(!resting({ restUntil: '2027-05-01' }, '2027-05-01')); assert.ok(!resting({ restUntil: '' }, '2027-05-01')); });
test('avoid zones', () => { const z = { type: 'avoid', kind: 'area', coords: [[0, 0], [0, 2], [2, 2], [2, 0]] }; assert.equal(zonesAt([1, 1], [z]).length, 1); assert.equal(zonesAt([3, 1], [z]).length, 0); });
test('season dates: well formed, and never shown outside the dates they cover', () => {
  for (const [k, s] of Object.entries(SEASONS)) {
    for (const [name, a, b] of s.list) { for (const d of [a, b]) assert.equal(new Date(d).toISOString().slice(0, 10), d, name); assert.ok(a <= b, name); assert.ok(b >= s.from && a <= s.to, name); }
    assert.equal(seasonStatus(k, s.to).when, 'ok'); assert.deepEqual(seasonStatus(k, '2030-11-15'), { when: 'old', open: [], next: [] });
  }
  assert.equal(seasonStatus('VT', '2026-12-31').when, 'early'); assert.equal(seasonStatus('NH', '2027-09-01').when, 'old');
  const nov = seasonStatus('VT', '2027-11-13').open.map(r => r.name); assert.ok(nov.includes('Deer, regular season') && nov.includes('Deer, archery') && !nov.includes('Bear, early season'));
  assert.equal(new Date('2027-11-13').getUTCDay(), 6);
});
