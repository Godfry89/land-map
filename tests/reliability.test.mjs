import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { print, readList } from '../release.mjs';
import { validPlace, nextTime, readBackup } from '../share.js';
test('sw.js matches the files, or phones would refuse the update (run: node release.mjs)', () => {
  const list = readList(); for (const [f, p] of Object.entries(list)) assert.equal(p, print(f), f);
  for (const f of fs.readdirSync(new URL('..', import.meta.url))) if (f.endsWith('.js') && f !== 'sw.js') assert.ok(f in list, `${f} is missing from FILES`);
});
test('a change is always later than the one before, even if the clock goes back', () => {
  assert.equal(nextTime('2099-01-01T00:00:00.000Z', '2027-01-01T00:00:00.000Z'), '2099-01-01T00:00:00.001Z');
  assert.equal(nextTime('2026-01-01T00:00:00.000Z', '2027-01-01T00:00:00.000Z'), '2027-01-01T00:00:00.000Z');
  for (const x of [undefined, '', 'junk']) assert.equal(nextTime(x, '2027-01-01T00:00:00.000Z'), '2027-01-01T00:00:00.000Z');
});
test('unusable places are recognised', () => {
  const ok = { id: 'a', kind: 'point', type: 'sign', updated: '2026', coords: [[44, -72]] }; assert.ok(validPlace(ok)); assert.ok(validPlace({ id: 'a', deleted: true, updated: '2026' }));
  for (const x of [null, {}, { ...ok, coords: undefined }, { ...ok, coords: [] }, { ...ok, coords: [[null, 1]] }, { ...ok, coords: [[144, 1]] }, { ...ok, kind: 'blob' }, { ...ok, checks: 'x' }, { ...ok, id: 5 }]) assert.ok(!validPlace(x), JSON.stringify(x));
});
const read = async s => { const r = await readBackup(new Blob([s])), p = []; for await (const x of r.photos()) p.push(x); return [r.head, p]; };
test('line-by-line backups: read back, ordinary JSON too, and cut-off files refused', async () => {
  const head = '{"app":"land-map","version":1,"lines":true,"features":[{"id":"é\\n"}],"photos":[\n';
  const full = head + '{"id":"1","data":"AA"},\n{"id":"2","data":"BB"}\n]}';
  assert.equal(JSON.parse(full).photos.length, 2);
  const [h, p] = await read(full); assert.equal(h.features[0].id, 'é\n'); assert.deepEqual(p.map(x => x?.id ?? null).slice(0, 2), ['1', '2']); assert.equal(p.filter(x => x).length, 2); assert.equal(p.length, 2);
  assert.equal((await read(head + ']}'))[1].length, 0);
  for (const cut of [full.slice(0, -1), full.slice(0, -10), full.slice(0, 85)]) await assert.rejects(read(cut), /complete/);
});
