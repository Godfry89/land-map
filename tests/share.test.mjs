import test from 'node:test';
import assert from 'node:assert/strict';
import { sharePackage, mergePlace } from '../share.js';
const t0 = '2027-01-01T00:00:00Z', t1 = '2027-02-01T00:00:00Z';
const open = { id: 'a', kind: 'point', type: 'sign', name: 'Sign', coords: [[44, -72]], created: t0, updated: t0, checks: [{ at: t0, note: 'CHECKNOTE' }], log: [{ id: 'l1', date: '2026-07-01', amount: 'LOGNOTE' }], restUntil: '2027-04-01', idBy: { how: 'IDNOTE' } };
const secret = { id: 'b', kind: 'point', type: 'my-1', name: 'SECRETNAME', notes: 'SECRETNOTE', coords: [[44.123, -72.456]], created: t0, updated: t0, private: true, log: [{ id: 'l2', amount: 'SECRETLOG' }] };
const photos = [{ id: 'p1', featureId: 'a', data: 'OPENPIC' }, { id: 'p2', featureId: 'b', data: 'SECRETPIC' }, { id: 'p3', featureId: 'a', logId: 'l1', data: 'VISITPIC' }];
const types = [{ id: 'my-1', name: 'SECRETTYPE' }];
test('nothing about a private place is in a shared file, whatever is ticked', () => {
  for (const o of [{}, { logs: true }, { photos: true }, { logs: true, photos: true }]) {
    const s = JSON.stringify(sharePackage([open, secret, { id: 'gone', deleted: true, updated: t0 }], photos, types, o));
    assert.doesNotMatch(s, /SECRET|44\.123|72\.456|"b"|gone/); assert.match(s, /"Sign"/); assert.doesNotMatch(s, /IDNOTE/);
    assert.equal(/LOGNOTE|CHECKNOTE/.test(s), !!o.logs); assert.equal(/OPENPIC/.test(s), !!o.photos); assert.equal(/VISITPIC/.test(s), !!(o.logs && o.photos));
  }
});
test('merging a shared copy never strips my own details', () => {
  const mine = { ...open, private: true }, shared = { ...sharePackage([open], [], []).features[0], name: 'Renamed', updated: t1 };
  const v = mergePlace(mine, shared); assert.equal(v.name, 'Renamed'); assert.equal(v.private, true); assert.equal(v.log.length, 1); assert.equal(v.checks.length, 1); assert.equal(v.partial, undefined);
});
test('a full backup fills in a place first received as a shared copy', () => {
  const v = mergePlace(sharePackage([open], [], []).features[0], open); assert.equal(v.log.length, 1); assert.equal(v.idBy.how, 'IDNOTE'); assert.equal(v.partial, undefined);
});
test('visits from two devices combine, and a removed visit stays removed', () => {
  const x = { ...open, log: [{ id: 'l1', date: '2026-07-01', removed: true }], updated: t1 }, y = { ...open, log: [...open.log, { id: 'l9', date: '2026-08-01' }] };
  for (const v of [mergePlace(x, y), mergePlace(y, x)]) { assert.equal(v.log.length, 2); assert.ok(v.log.find(e => e.id === 'l1').removed); }
});
test('old backups without the new details still merge', () => {
  const old = { id: 'a', kind: 'point', type: 'camp', coords: [[1, 2]], updated: t0 }; assert.equal(mergePlace(undefined, old), old); assert.equal(mergePlace(old, { ...old, name: 'x', updated: t1 }).name, 'x');
  assert.ok(mergePlace(old, { id: 'a', deleted: true, updated: t1 }).deleted); assert.ok(!mergePlace(old, { id: 'a', deleted: true, updated: '2020' }).deleted);
});
