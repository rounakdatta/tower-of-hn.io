// What there is to hear on a floor: the top comments, the heated ones, and how long they take; and a word marked in them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { topOf, heatedOf, hot, lasts, forHow } from './sift.ts';
import { marked } from './find.ts';
import { rng } from './floorgen.ts';
import type { Turn } from './sync.ts';

/** a thread as Hacker News lists it: [id, answers...], the best answer first */
type T = [number, ...T[]];
const turn = (id: number, depth: number, replyTo?: number, v?: Turn['v']): Turn => ({ id, by: `p${id}`, depth, replyTo, gapMs: 300, voice: 1, v });
const table = (t: T) => { const turns: Turn[] = []; const add = ([id, ...kids]: T, depth: number, to?: number) => { turns.push(turn(id, depth, to)); for (const k of kids) add(k, depth + 1, id); }; add(t, 0); return { turns }; };
/** ids from n on, in a row, each a thread of its own */
const alone = (n: number, from: number) => Array.from({ length: n }, (_, k) => table([from + k]));

test('the top comments are those nearest the top of the page: the first thread and its best answers before the tenth thread, whatever is said deep down in it', () => {
  const f = { tables: [table([1, [2, [3]], [4], [5], [6], [7], [8]]), table([10, [11], [12]]), ...alone(24, 100)] }, top = topOf(f);
  assert.equal(top.length, 7, 'a fifth of 35');
  assert.deepEqual(top.slice(0, 2), [1, 2], 'the first of all, and the best answer to it');
  assert.ok(top.includes(10), 'the second thread'); assert.ok(!top.includes(8), 'the sixth answer in the first'); assert.ok(!top.some((id) => id >= 110), 'the tenth thread and on');
});

test('whatever is answered by a top comment is one too: nobody is heard answering something you weren\'t told', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const r = rng(seed * 77 + 5); let id = 0;
    const grow = (depth: number): T => [++id, ...Array.from({ length: Math.floor(r() * (4 - depth)) }, () => grow(depth + 1))];
    const f = { tables: Array.from({ length: 4 + Math.floor(r() * 30) }, () => table(grow(0))) }, top = new Set(topOf(f)), all = f.tables.flatMap((t) => t.turns);
    assert.ok(top.size === 0 || (top.size >= 6 && top.size <= 24), `${top.size} of ${all.length}`);
    for (const u of all) if (top.has(u.id) && u.replyTo !== undefined) assert.ok(top.has(u.replyTo), `seed ${seed}: ${u.id} answers ${u.replyTo}`);
  }
});

test('a floor so small that the top ones would be about all of it has none; a huge one has two dozen', () => {
  assert.deepEqual(topOf({ tables: alone(11, 1) }), []); assert.deepEqual(topOf({ tables: [] }), []);
  assert.equal(topOf({ tables: alone(12, 1) }).length, 6); assert.equal(topOf({ tables: alone(900, 1) }).length, 24);
});

test('the heated ones are those said in real anger, each with what set it off; what has no voice yet isn\'t known to be', () => {
  const v = (e: string, i: number): Turn['v'] => ['c/x.json', 10, e, i];
  const f = { tables: [
    { turns: [turn(1, 0, undefined, v('mundane', 0.9)), turn(2, 1, 1, v('angry', 0.7)), turn(3, 2, 2, v('stern', 0.7)), turn(4, 1, 1, v('angry', 0.3))] },
    { turns: [turn(5, 0, undefined, v('angry', 0.5)), turn(6, 1, 5)] },
    { turns: [turn(7, 1, 99, v('angry', 0.8))] },
  ] };
  assert.deepEqual(heatedOf(f), [1, 2, 5, 7]);
  assert.deepEqual([2, 3, 4, 6].map((id) => hot(f.tables.flatMap((t) => t.turns).find((u) => u.id === id)!)), [true, false, false, false]);
});

test('how long it takes is never made longer, nor "0 min"; and what has no voice yet counts as a comment does', () => {
  assert.deepEqual([0, 59, 60, 119, 3599, 3600, 3659, 3660, 11_800].map(forHow), ['under a minute', 'under a minute', '1 min', '1 min', '59 min', '1 h', '1 h', '1 h 1 min', '3 h 16 min']);
  assert.ok(Math.abs(lasts([turn(1, 0, undefined, ['c/x.json', 30, 'mundane', 0.4]), turn(2, 0)]) - (30 + 16 + 1.2)) < 1e-9);
});

test('what was looked for is marked in the words, whichever way it was written; and nothing in them is taken for markup', () => {
  assert.equal(marked('A Lisp in a lisp', 'lisp'), 'A <b>Lisp</b> in a <b>lisp</b>');
  assert.equal(marked('<b>if (a < b && "c")</b>', 'a'), '&lt;b&gt;if (<b>a</b> &lt; b &amp;&amp; &quot;c&quot;)&lt;/b&gt;');
  assert.equal(marked('passwords and a password', 'pass password'), '<b>password</b>s and a <b>password</b>', 'the longest of them');
  assert.equal(marked('İstanbul', 'stan'), 'İstanbul', '(lower case is longer than what it\'s of: nothing, rather than the wrong letters)');
  assert.equal(marked('nothing here', ''), 'nothing here');
});
