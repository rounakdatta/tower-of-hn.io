import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MOST, find, said, wordsOf } from './find.ts';

const long = 'I have used Postgres for ten years and it has never lost a row. The one time it was slow it was my fault, because I had no index on the column that every query of the application went through.';
const floor = [said(1, long), said(2, 'Rust would have\n\ncaught that.'), said(3, 'rusty old code, and Postgres under it'), said(4, 'No.')];

test('every word that was typed is in what is found, however it was written', () => {
  assert.deepEqual(find(floor, 'postgres').hits.map((h) => h[0]), [1, 3]);
  assert.deepEqual(find(floor, 'POSTGRES rust').hits.map((h) => h[0]), [3]);
  assert.deepEqual(find(floor, 'rust').hits, [[2, 'Rust would have caught that.'], [3, 'rusty old code, and Postgres under it']]);
  assert.deepEqual(find(floor, 'cobol'), { hits: [], all: 0 });
});

test('a long comment is cut between words, round the word that was looked for', () => {
  const [[, words]] = find(floor, 'index').hits;
  assert.match(words, /^….*\bindex\b.*…$/);
  assert.ok(words.length <= 100, words);
  assert.ok(long.includes(words.slice(1, -1)));
  assert.match(find(floor, 'used').hits[0][1], /^I have used .*…$/);
  assert.match(find(floor, 'application').hits[0][1], /^….*application went through\.$/);
});

test('one letter, or nothing, finds nothing', () => {
  for (const q of ['', ' ', 'a', '.']) assert.deepEqual(find(floor, q), { hits: [], all: 0 });
});

test('a word everybody uses: so many are sent, and it is said how many there are', () => {
  const r = find(Array.from({ length: 500 }, (_, i) => said(i, `the ${i}th`)), 'the');
  assert.equal(r.hits.length, MOST); assert.equal(r.all, 500);
});

test('what is typed is only ever words: a pattern is looked for as it stands, and quickly', () => {
  assert.deepEqual(find([said(1, 'a (.*)+ b')], '(.*)+').hits, [[1, 'a (.*)+ b']]);
  assert.equal(wordsOf('x '.repeat(400) + 'y').length, 1);
  assert.equal(wordsOf('a b c d e f g h').length, 6);
  const big = Array.from({ length: 3000 }, (_, i) => said(i, long)), t0 = performance.now();
  find(big, 'postgres index zzz');
  assert.ok(performance.now() - t0 < 1000);
});
