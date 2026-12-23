// The other tables' talk, checked as numbers: node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import { TRAIL, chat, silence, type Chat } from './chatter.ts';

const seeded = (s = 7) => () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
const all = () => true;
/** `secs` of a table's talk, ten looks a second: every turn anyone had */
function listen(c: Chat, people: number[], secs: number, o: { can?: (i: number, t: number) => boolean; talking?: (t: number) => boolean; listen?: (t: number) => boolean } = {}, rnd = seeded()) {
  const turns: { who: number; since: number; until: number }[] = [];
  for (let k = 0; k < secs * 10; k++) {
    const t = k / 10, was = c.who, since = c.since;
    chat(c, t, people, (i) => o.can?.(i, t) ?? true, o.talking?.(t) ?? true, o.listen?.(t) ?? false, rnd);
    if (c.who >= 0 && (c.who !== was || c.since !== since)) turns.push({ who: c.who, since: c.since, until: c.until });
  }
  return turns;
}

test('one at a time, never the same person twice running, and everyone gets the word', () => {
  const turns = listen(silence(), [4, 7, 9, 12], 300);
  assert.ok(turns.length > 60, `${turns.length} turns in five minutes`);
  turns.forEach((t, i) => {
    assert.ok(t.until - t.since >= 1.3 && t.until - t.since < 6.9);
    if (!i) return;
    assert.ok(t.since >= turns[i - 1].until, 'they talk over each other');
    assert.notEqual(t.who, turns[i - 1].who);
  });
  assert.deepEqual([...new Set(turns.map((t) => t.who))].sort((a, b) => a - b), [4, 7, 9, 12]);
});

test('people answer each other: whoever was just answered is likeliest to go next', () => {
  const turns = listen(silence(), [0, 1, 2, 3, 4, 5], 1200);
  let back = 0;
  for (let i = 2; i < turns.length; i++) if (turns[i].who === turns[i - 2].who) back++;
  const share = back / (turns.length - 2);
  assert.ok(share > 0.5 && share < 0.8, `${share.toFixed(2)} of turns go back to whoever spoke before last`);
});

test('nobody talks to themselves, and a quiet table is quiet', () => {
  assert.equal(listen(silence(), [3], 60).length, 0);
  assert.equal(listen(silence(), [3, 4], 60, { talking: () => false }).length, 0);
  assert.equal(listen(silence(), [], 60).length, 0);
});

test('a table that turns to listen stops where it is, and takes up again after', () => {
  const c = silence(), turns = listen(c, [1, 2, 3], 60, { listen: (t) => t >= 20 && t < 40 });
  assert.ok(turns.every((t) => t.since < 20 || t.since >= 40), 'someone went on talking over the voice');
  assert.ok(turns.some((t) => t.since < 20) && turns.some((t) => t.since >= 40 && t.since < 43));
  // whoever had the word trails off at once
  const d = silence(); let t = 0;
  const rnd = seeded(5);
  while (d.who < 0 || d.until - t < 1) { chat(d, t, [1, 2], all, true, false, rnd); t += 0.1; }
  assert.ok(chat(d, t, [1, 2], all, true, true, rnd), 'there is something new to draw');
  assert.ok(Math.abs(d.until - (t + TRAIL)) < 1e-9); assert.equal(d.turned, t);
  chat(d, t + TRAIL + 0.05, [1, 2], all, true, true, rnd);
  assert.equal(d.who, -1);
});

test('someone who leaves stops talking, and is never given the word again', () => {
  const turns = listen(silence(), [1, 2, 3], 120, { can: (i, t) => i !== 2 || t < 30 });
  assert.ok(turns.some((t) => t.who === 2));
  assert.ok(turns.every((t) => t.who !== 2 || t.since < 30));
});

test('nothing to draw, nothing said: it says so only when something changes', () => {
  const c = silence(); let changes = 0;
  for (let k = 0; k < 600; k++) if (chat(c, k / 60, [1, 2, 3], all, true, false, seeded(k))) changes++;
  assert.ok(changes > 1 && changes < 12, `${changes} changes in ten seconds at sixty frames a second`);
});
