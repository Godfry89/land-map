import test from 'node:test';
import assert from 'node:assert/strict';
import { sugarYear, tapTotal, tapsIn, openProblems } from '../sugar.js';
import { mergePlace, sharePackage } from '../share.js';
const t0 = '2027-01-01T00:00:00Z', t1 = '2027-02-01T00:00:00Z';
const stand = (id, taps, more) => ({ id, kind: 'area', type: 'maple', coords: [[1, 1], [1, 2], [2, 2]], updated: t0, taps, ...more });
test('the season is named for its spring', () => { assert.equal(sugarYear('2026-12-23'), 2027); assert.equal(sugarYear('2027-03-10'), 2027); assert.equal(sugarYear('2027-06-30'), 2027); assert.equal(sugarYear('2027-07-01'), 2028); });
test('totals add only that year, only maples, and skip removed records', () => {
  const l = [stand('a', [{ year: 2027, taps: 40, at: t0 }, { year: 2026, taps: 30, at: t0 }]), stand('b', [{ year: 2027, taps: 2, at: t0 }], { type: 'redmaple' }), stand('c', [{ year: 2027, removed: true, at: t0 }]), stand('d'), stand('e', [{ year: 2027, taps: 99, at: t0 }], { type: 'trees' })];
  const r = tapTotal(l, 2027); assert.equal(r.total, 42); assert.equal(r.counted, 2); assert.equal(r.stands.length, 4); assert.equal(tapTotal(l, 2026).total, 30);
});
test('years from two devices combine, the later change to a year wins either way round', () => {
  const a = stand('a', [{ year: 2026, taps: 10, at: t0 }, { year: 2027, taps: 50, at: t1 }]), b = stand('a', [{ year: 2027, taps: 40, at: t0 }, { year: 2025, taps: 5, at: t0 }], { updated: t1 });
  for (const v of [mergePlace(a, b), mergePlace(b, a)]) { assert.equal(v.taps.length, 3); assert.equal(tapsIn(v, 2027).taps, 50); }
});
test('tap counts of private stands never leave, others only when asked', () => {
  const l = [stand('a', [{ year: 2027, taps: 1111, at: t0 }]), stand('b', [{ year: 2027, taps: 7777, at: t0 }], { private: true }), { id: 'p', kind: 'point', type: 'sapproblem', problem: 'SECRETLEAK', private: true, coords: [[1, 1]], updated: t0 }];
  for (const logs of [false, true]) { const s = JSON.stringify(sharePackage(l, [], [], { logs })); assert.doesNotMatch(s, /7777|SECRET/); assert.equal(s.includes('1111'), logs); }
});
test('a fixed problem leaves the open list, and can be reopened by a newer change', () => {
  const p = { id: 'p', type: 'sapproblem', updated: t0, fixed: t0 }; assert.equal(openProblems([p]).length, 0);
  const v = mergePlace(p, { ...p, fixed: null, updated: t1 }); assert.equal(openProblems([v]).length, 1);
});
