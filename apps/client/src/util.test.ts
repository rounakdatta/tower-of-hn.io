// Few things shared among many tables (the room's lights, its murmurs): they go to the tables that want them, and nobody
// ever sees or hears one move.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Shared } from './util.ts';
import { rng } from './floorgen.ts';

test('whatever is wanted, a light is only ever moved while it\'s out, and ends up over the tables that want it most', () => {
  const r = rng(3), s = new Shared(3), where = [-1, -1, -1];
  let moves = 0;
  for (let round = 0; round < 300; round++) {
    const want = Array.from({ length: Math.floor(r() * 6) }, () => Math.floor(r() * 20)).filter((x, i, a) => a.indexOf(x) === i);
    for (let k = 0; k < 40; k++) {
      const up = [...s.up];
      s.update(want, 0.06, (i, table) => { assert.equal(s.up[i], 0, 'moved while it was lit'); where[i] = table; moves++; });
      s.up.forEach((u, i) => assert.ok(Math.abs(u - up[i]) < 0.0601, 'it fades, it doesn\'t switch'));
      assert.equal(new Set(s.at.filter((x) => x >= 0)).size, s.at.filter((x) => x >= 0).length, 'never two over one table');
    }
    // (long enough for one to go out and come up again: 34 of these)
    const lit = s.at.filter((_, i) => s.up[i] > 0.99);
    assert.deepEqual(lit.slice().sort(), lit.filter((x) => want.includes(x)).sort());
    assert.equal(lit.length, Math.min(3, want.length), `${want} wanted, ${s.at} lit`);
    s.at.forEach((t, i) => { if (t >= 0) assert.equal(t, where[i]); });
  }
  assert.ok(moves > 100);
});

test('one that is still wanted stays where it is, whatever else changes; a cut puts them all there at once', () => {
  const s = new Shared(2); let moved = 0;
  s.update([4, 9], Infinity, () => moved++);
  assert.deepEqual([s.at, s.up, moved], [[4, 9], [1, 1], 2]);
  for (let k = 0; k < 100; k++) s.update([7, 9], 0.1, () => moved++);
  assert.deepEqual([s.at, s.up, moved], [[7, 9], [1, 1], 3], '9 never flickered');
  s.clear(); assert.deepEqual([s.at, s.up], [[-1, -1], [0, 0]]);
});
