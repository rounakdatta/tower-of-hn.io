import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Heard } from './heard.ts';

const shelf = (was = '') => { let s = was; return { getItem: () => s || null, setItem: (_: string, v: string) => { s = v; }, get kept() { return s; } }; };

test('somebody heard on one floor is known on the next, once: a stranger isn\'t, nor somebody heard only here', () => {
  const h = new Heard(shelf());
  assert.equal(h.hear('ann', 1), 0);
  assert.equal(h.hear('ann', 1), 0);
  assert.equal(h.hear('ann', 2), 1);
  assert.equal(h.hear('ann', 2), 0);                      // (said once: not with everything they say)
  assert.equal(h.hear('ann', 3), 2);                      // (where you heard them last)
  assert.equal(h.hear('bob', 3), 0);
});

test('it\'s remembered for the next visit; whatever else is on the shelf is no trouble, nor is there being none', () => {
  const s = shelf();
  new Heard(s).hear('ann', 1);
  assert.equal(new Heard(s).hear('ann', 2), 1);
  for (const junk of ['{', '7', '[[]]', 'null']) assert.equal(new Heard(shelf(junk)).hear('ann', 2), 0, junk);
  const none = new Heard(null); none.hear('ann', 1); assert.equal(none.hear('ann', 2), 1);
  const full = new Heard({ getItem: () => null, setItem: () => { throw new Error('full'); } }); full.hear('ann', 1); assert.equal(full.hear('ann', 2), 1);
});

test('it never grows past what fits: whoever was heard longest ago is forgotten first', () => {
  const s = shelf(JSON.stringify(Array.from({ length: 1500 }, (_, k) => [`n${k}`, 1]))), h = new Heard(s);
  for (let k = 1500; k < 1510; k++) h.hear(`n${k}`, 1);
  assert.equal(h.hear('n5', 2), 0); assert.equal(h.hear('n1509', 2), 1);
  assert.ok(s.kept.length < 60_000);
});
