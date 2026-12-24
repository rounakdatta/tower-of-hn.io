// Captions, checked as numbers: node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import { across, besideHead, captionLines, lineOfWord, sayer, type Box, type Face } from './caption.ts';

const split = (t: string, most = 78) => { const w = t.split(/\s+/); return captionLines(w, most).map((l) => w.slice(l.from, l.to).join(' ')); };

test('every word is there, once, in order, and no line is longer than it may be', () => {
  const t = "That's likely because Falcon Heavy isn't optimized for that task of deploying constellation. They would need a bigger fairing, and that would mean likely structural changes. The volume is the constraint.";
  for (const most of [34, 60, 78, 90]) {
    const lines = split(t, most);
    assert.equal(lines.join(' '), t);
    for (const l of lines) assert.ok(l.length <= most, `${l.length}: ${l}`);
  }
});

test('a line ends where the sentence does, if it can', () => {
  const lines = split("They would need a bigger fairing, and that would mean likely structural changes. The volume is the constraint.");
  assert.deepEqual(lines, ['They would need a bigger fairing,', 'and that would mean likely structural changes.', 'The volume is the constraint.']);
});

test('one short comment is one line, and nobody gets a word or two on their own', () => {
  assert.deepEqual(split('Exactly this.'), ['Exactly this.']);
  assert.deepEqual(split(''), ['']);
  const lines = split('I have been running this setup at home for about three years now with no trouble at all really none');
  for (const l of lines) assert.ok(l.split(' ').length > 3, `"${l}" of ${JSON.stringify(lines)}`);
});

test('a word longer than a line has one to itself', () => {
  const url = 'https://github.com/' + 'a'.repeat(90);
  assert.deepEqual(split(`see ${url} for more`, 40), ['see', url, 'for more']);
});

test('which line a word is in', () => {
  const lines = [{ from: 0, to: 4 }, { from: 4, to: 9 }];
  assert.deepEqual([0, 3, 4, 8, 20].map((k) => lineOfWord(lines, k)), [0, 0, 1, 1, 1]);
});

const safe: Box = { x: 24, y: 72, w: 1392, h: 660 }, head = (x: number, y = 300, r = 60): Face => ({ x, y, r });
const clear = (p: { x: number; y: number }, w: number, h: number, q: Face) => q.x + q.r <= p.x || q.x - q.r >= p.x + w || q.y + q.r <= p.y || q.y - q.r >= p.y + h;

test('it sits beside whoever is talking, on the side with room, inside the picture', () => {
  const left = besideHead(340, 90, head(400), [], safe, 0)!, right = besideHead(340, 90, head(1100), [], safe, 0)!;
  assert.equal(left.spot, 1); assert.ok(left.x > 460 && left.x < 520);
  assert.equal(right.spot, 2); assert.ok(right.x + 340 < 1040);
  const top = besideHead(340, 90, head(400, 60), [], safe, 0)!;
  assert.ok(top.y >= safe.y);
});

test('never over a face: the other side, then over the neighbours, then above, then nowhere', () => {
  const near = [head(700, 310)], both = [...near, head(200, 310)];
  assert.equal(besideHead(340, 90, head(480), near, safe, 0)!.spot, 2);
  const up = besideHead(340, 90, head(480, 330), [head(700, 380), head(260, 380)], safe, 0)!;
  assert.equal(up.spot, 3);
  assert.equal(besideHead(340, 90, head(480), both, safe, 0)!.spot, 5);
  assert.equal(besideHead(340, 90, head(480, 190), [head(700, 190), head(200, 190)], safe, 0), null, 'no room above either');
  for (const faces of [near, both]) { const p = besideHead(340, 90, head(480), faces, safe, 0)!; for (const q of [...faces, head(480)]) assert.ok(clear(p, 340, 90, q)); }
});

test('it stays where it is while that works', () => {
  assert.equal(besideHead(300, 90, head(760), [], safe, 1)!.spot, 1);
  assert.equal(besideHead(300, 90, head(680), [], safe, 2)!.spot, 2);
  assert.equal(besideHead(300, 90, head(680, 400), [], safe, 5)!.spot, 5);
  assert.equal(besideHead(300, 90, head(1300), [], safe, 1)!.spot, 2, 'no room there any more');
});

test('a caption keeps off a table\'s sign, as off a face', () => {
  const sign: Box = { x: 520, y: 300, w: 270, h: 52 };   // over the table of whoever is talking
  assert.equal(besideHead(340, 90, head(480, 330), [], safe, 0)!.spot, 1, 'to their right, were it not for the sign');
  const p = besideHead(340, 90, head(480, 330), [], safe, 0, [sign])!;
  assert.ok(p && (p.x + 340 <= sign.x || p.x >= sign.x + sign.w || p.y + 90 <= sign.y || p.y >= sign.y + sign.h), JSON.stringify(p));
});

test('words taller than a head, with the table\'s lamp in the way of the first of them, start level with the head instead of leaving it', () => {
  // (a phone on its side, as measured on it: the speaker, their lamp, the map, the sign over the table)
  const me = head(422, 195, 18), lamp = head(422, 116, 47), map = head(757, 149, 84), sign: Box = { x: 243, y: 84, w: 358, h: 53 }, at: Box = { x: 24, y: 70, w: 796, h: 213 };
  const p = besideHead(228, 92, me, [lamp, map], at, 0, [sign])!;
  assert.deepEqual([p.spot, p.y], [2, 195 - 18]);
  assert.equal(besideHead(228, 92, me, [lamp, map], at, 2, [sign])!.y, p.y, 'and stays there');
  // (nothing in the way: the middle of the words is level with the middle of the head, as ever)
  assert.equal(besideHead(228, 92, me, [], at, 0)!.y, 195 - 46);
});

test('someone out of the picture has no caption beside them', () => {
  for (const q of [head(-50), head(1500), head(700, -90), head(700, 980)]) assert.equal(besideHead(300, 90, q, [], safe, 0), null);
});

test("a caption gives the name of whoever's mouth is moving; words they read out say whose they are", () => {
  assert.deepEqual(sayer({ who: 'ann' }, 'ann', 'ann'), { name: 'ann' });
  // ben quotes ann: ann, at the table with ben, says those words again; with ann away, or on foot, ben reads them out
  assert.deepEqual(sayer({ who: 'ann' }, 'ben', 'ann'), { name: 'ann' });
  assert.deepEqual(sayer({ who: 'ann' }, 'ben', 'ben'), { name: 'ben', quoting: 'ann' });
  // nobody there to say it (gone home): still ben's comment, and ann's words
  assert.deepEqual(sayer({ who: 'ann' }, 'ben'), { name: 'ben', quoting: 'ann' });
  assert.deepEqual(sayer({ who: 'ben' }, 'ben'), { name: 'ben' });
});

test('how much of a face a sign is written across: the most covered one, of those nearer than its table', () => {
  const sign: Box = { x: 100, y: 100, w: 200, h: 40 };
  assert.equal(across(sign, [{ x: 200, y: 120, r: 40 }], 20), 0.5, 'a strip across the middle of it, half as tall as it is');
  assert.equal(across(sign, [{ x: 100, y: 120, r: 40 }], 20), 0.25, 'the end of the sign, half way over');
  assert.equal(across(sign, [{ x: 200, y: 120, r: 40 }], 40), 0, 'no nearer than the table is: they stand behind the sign');
  assert.equal(across(sign, [{ x: 200, y: 185, r: 40 }, { x: 50, y: 120, r: 40 }], 20), 0, 'below it, and beside it');
  assert.equal(across(sign, [{ x: 100, y: 120, r: 40 }, { x: 200, y: 120, r: 40 }, { x: 250, y: 60, r: 45 }], 20), 0.5);
  assert.equal(across(sign, [], 0), 0);
});
