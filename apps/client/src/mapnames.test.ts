// The open map's names: read as words, none over another, none off the edge.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapName, placeNames, NAME_H, type Box, type Named } from './mapnames.ts';

test('a table goes by its first words, cut between two of them and said to be cut', () => {
  assert.equal(mapName('I will die on this hill: I wouldn\'t describe this'), 'I will die on this…');
  assert.equal(mapName('How do i best run local models on MacOS?'), 'How do i best run…');
  assert.equal(mapName('Very interesting'), 'Very interesting', 'all of it: nothing to say was cut');
  assert.equal(mapName('exactly twenty-two ch.'), 'exactly twenty-two ch.');
  assert.equal(mapName('Their engine seems so fast, really'), 'Their engine seems so…', 'a word that ends just where the room does is kept');
  assert.equal(mapName('Honestly honestly now, what'), 'Honestly honestly now…', 'no comma before the dots');
  assert.equal(mapName('Donaudampfschifffahrtsgesellschaft'), 'Donaudampfschifffahrts…', 'one long word');
});

test('its quotation marks come off: a map with half a pair on it reads like a mistake', () => {
  assert.equal(mapName('"Official release" of what?'), 'Official release of…');
  assert.equal(mapName('"over 100 tok/s"'), 'over 100 tok/s');
  assert.equal(mapName('“Smart” quotes, and it\'s'), 'Smart quotes, and it\'s');
  assert.equal(mapName("'over 100 tok/s' on it"), 'over 100 tok/s on it');
  assert.equal(mapName("‘Can't be’, he said"), "Can't be, he said");
  assert.equal(mapName("the users' own data"), "the users' own data", 'an apostrophe is half of nothing');
});

/** a floor's tables in rings round the middle, as building.ts lays them out, every one with a name */
const S = 167;
function hall(n: number, w: (i: number) => number): Named[] {
  const out: Named[] = [];
  for (let i = 0; i < n; i++) { const ring = i ? 1 + Math.floor((i - 1) / 7) : 0, a = i * 2.4; out.push({ x: S + Math.cos(a) * ring * 44, y: S + Math.sin(a) * ring * 44, r: i % 3 ? 5 : 9, w: w(i) }); }
  return out;
}
const apart = (a: Box, b: Box) => a.x >= b.x + b.w || b.x >= a.x + a.w || a.y >= b.y + b.h || b.y >= a.y + a.h;

test('no name lies on another, on the key, on a table somebody is at, or runs off the disc; and most of them find a place', () => {
  const key: Box = { x: S - 100, y: S + 118, w: 200, h: 16 };
  let shown = 0, asked = 0;
  for (const n of [3, 8, 15, 22]) for (const w of [() => 60, () => 130, (i: number) => 50 + ((i * 37) % 90)]) {
    const all = hall(n, w), names = all.slice(0, 7), lit = all.slice(0, 12), got = placeNames(names, S, [key], lit), put = got.filter((b): b is Box => !!b);
    asked += names.length; shown += put.length;
    put.forEach((b, i) => {
      assert.ok(apart(b, key), 'over the key');
      for (const o of put.slice(i + 1)) assert.ok(apart(b, o), 'two names on top of each other');
      for (const [x, y] of [[b.x, b.y], [b.x + b.w, b.y], [b.x, b.y + b.h], [b.x + b.w, b.y + b.h]]) assert.ok(Math.hypot(x - S, y - S) <= S, `off the edge: ${x.toFixed(0)}, ${y.toFixed(0)}`);
    });
    got.forEach((b, i) => { if (b) for (const t of lit) if (t !== names[i]) assert.ok(Math.hypot(Math.max(b.x - t.x, 0, t.x - b.x - b.w), Math.max(b.y - t.y, 0, t.y - b.y - b.h)) >= t.r, 'over somebody else\'s table'); });
  }
  assert.ok(shown > asked * 0.6, `${shown} of ${asked} names shown`);
});

test('the first name in the list has the first pick, and a name stays by its own table', () => {
  const a: Named = { x: 100, y: 160, r: 8, w: 90 }, b: Named = { x: 130, y: 162, r: 8, w: 90 };
  const [p, q] = placeNames([a, b], S, [], [a, b]);
  assert.ok(p && p.y === a.y + a.r + 3, 'under its table, as it would be alone');
  assert.ok(!q || apart(p!, q));
  // by the edge: it slides in along its line, still over or under its table
  const edge: Named = { x: 24, y: 150, r: 6, w: 110 }, [e] = placeNames([edge], S, [], [edge]);
  assert.ok(e && e.x >= 0 && e.x <= edge.x + edge.r && e.x + e.w >= edge.x - edge.r, JSON.stringify(e));
  assert.equal(NAME_H, e!.h);
});
