import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Subtitles } from './subtitles.ts';
import type { Box, Face } from './caption.ts';
import type { Said } from './say.ts';

// (as much of a page as a caption needs: how big its words are)
const VW = 1280, VH = 720, SAFE: Box = { x: 24, y: 70, w: VW - 48, h: VH - 180 };
Object.assign(globalThis, { innerWidth: VW, innerHeight: VH, window: globalThis });
const page = (w = 340, h = 60) => {
  const has = new Set<string>(), classList = { add: (...c: string[]) => c.forEach((x) => has.add(x)), remove: (...c: string[]) => c.forEach((x) => has.delete(x)), contains: (c: string) => has.has(c), toggle: (c: string, on: boolean) => (on ? has.add(c) : has.delete(c)) };
  const el = { offsetWidth: w, offsetHeight: h, style: {} as Record<string, string>, dataset: {}, innerHTML: '', classList, querySelectorAll: () => [], querySelector: () => null };
  return { el, subs: new Subtitles(el as unknown as HTMLElement) };
};
const clip = (t: string): Said => ({ d: 4, t, env: Array.from({ length: 200 }, (_, k) => 128 + Math.round(100 * Math.sin(k / 3))) });
const says = (s: Subtitles, name: string, t: string) => { const c = clip(t); s.show({ name, text: t, color: '#fff', emotion: 'contemplative', clip: c }); return c; };
const at = (x: number, y = 360, r = 50): Face => ({ x, y, r });
/** how far the words are from the middle of a head, in its radii, and whether they're in the picture */
const from = (s: Subtitles, h: Face) => { const c = s.state(); return Math.hypot(Math.max(c.x - h.x, 0, h.x - (c.x + c.w)), Math.max(c.y - h.y, 0, h.y - (c.y + c.h))) / h.r; };
const inside = (s: Subtitles) => { const c = s.state(); return c.x >= 0 && c.x + c.w <= VW && c.y >= 0 && c.y + c.h <= VH; };

test('the picture swings: words by a face trail it or go ahead of it, never into it, never out of the picture', () => {
  for (const [a, b] of [[300, 900], [900, 300], [200, 640], [1100, 640]]) for (const secs of [0.4, 1, 2.5]) {
    const { subs } = page();
    says(subs, 'ann', 'something said for a while');
    subs.place(at(a), [], SAFE, 1 / 60, false);
    assert.ok(subs.state().spot, 'by their face to begin with');
    for (let n = 1; n <= secs * 60 + 60; n++) {
      const f = Math.min(1, n / (secs * 60)), h = at(a + (b - a) * f, 360 - 80 * f, 50 + 20 * f);
      subs.place(h, [], SAFE, 1 / 60, false);
      if (subs.state().spot) { assert.ok(from(subs, h) >= 1, `${a}→${b} in ${secs} s: into their face`); assert.ok(inside(subs), `${a}→${b} in ${secs} s: out of the picture`); }
    }
    assert.ok(subs.state().spot, 'and still by it at the end');
  }
});

test('somebody on the other side of the picture starts: their words are by them at once, all of them in the picture', () => {
  const { subs } = page();
  says(subs, 'ann', 'said on the left');
  subs.place(at(300), [], SAFE, 1 / 60, false);
  assert.equal(subs.state().spot, 1, 'to the right of ann');
  // ben has no room on that side
  says(subs, 'ben', 'said on the right');
  for (let n = 0; n < 40; n++) {
    subs.place(at(1000), [], SAFE, 1 / 60, false);
    assert.equal(subs.state().spot, 2, 'to the left of ben'); assert.ok(inside(subs)); assert.ok(from(subs, at(1000)) >= 1);
  }
});

test('the next line of what they say keeps the edge by their face, whichever side it\'s on', () => {
  const near = (s: Subtitles) => { const c = s.state(); return c.spot === 1 ? c.x : c.spot === 5 ? c.y + c.h : c.x + c.w; };
  // (above them: somebody on each side)
  for (const [head, others, spot] of [[at(300), [], 1], [at(1000), [], 2], [at(640, 420), [at(420, 420, 60), at(860, 420, 60)], 5]] as const) {
    const { el, subs } = page();
    const c = says(subs, 'ann', 'a first line that is long enough for there to be more than one of them, and then a second line which is every bit as long as that, to be sure of it');
    subs.place(head, others, SAFE, 1 / 60, false);
    assert.equal(subs.state().spot, spot);
    const was = near(subs);
    el.offsetWidth = 210; el.offsetHeight = 34;
    subs.said(c, 3.9);
    assert.ok(subs.state().line > 0, 'the next line');
    subs.place(head, others, SAFE, 1 / 60, false);
    assert.equal(subs.state().w, 210);
    assert.ok(Math.abs(near(subs) - was) <= 1, `spot ${spot}: from ${was} to ${near(subs)}`);
  }
});

test('somebody walking past is no reason to jump; standing there is', () => {
  const { subs } = page();
  says(subs, 'ann', 'something said for a while');
  const h = at(400);
  subs.place(h, [], SAFE, 1 / 60, false);
  const { x } = subs.state(), past = at(620);
  for (let n = 0; n < 20; n++) subs.place(h, [past], SAFE, 1 / 60, false);
  assert.equal(subs.state().x, x, 'a third of a second');
  for (let n = 0; n < 20; n++) subs.place(h, [past], SAFE, 1 / 60, false);
  assert.notEqual(subs.state().x, x, 'two thirds');
});

test('words that have been under everything long enough to be read stay there; the next ones go by the face', () => {
  const { el, subs } = page();
  const c = says(subs, 'ann', 'a first line that is long enough for there to be more than one of them, and then a second line which is every bit as long as that, to be sure of it');
  const wall = [at(500, 360, 200), at(100, 360, 200), at(300, 100, 120)];
  for (let n = 0; n < 60; n++) subs.place(at(300), wall, SAFE, 1 / 60, false);
  assert.equal(subs.state().spot, 0);
  for (let n = 0; n < 60; n++) subs.place(at(300), [], SAFE, 1 / 60, false);
  assert.equal(subs.state().spot, 0, 'being read');
  subs.said(c, 3.9); el.offsetWidth = 300;
  subs.place(at(300), [], SAFE, 1 / 60, false);
  assert.equal(subs.state().spot, 1);
});

test('they stop: their words stay by them and fade there, and go with the picture when that\'s cut; they never drop to the bottom of it first', async () => {
  const { el, subs } = page(), wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  says(subs, 'ann', 'the last thing they said');
  subs.place(at(300), [], SAFE, 1 / 60, false);
  const { transform } = el.style, there = () => el.classList.contains('beside') && el.style.transform === transform;
  assert.ok(there());
  subs.show(null);
  subs.place(null, [], SAFE, 1 / 60, false);
  assert.ok(el.classList.contains('show') && there(), 'for a moment');
  await wait(400); subs.place(null, [], SAFE, 1 / 60, false);
  assert.ok(!el.classList.contains('show') && there(), 'and as they fade');
  // the next to speak: nothing is left of where the last words were, whether it's the same side of their face...
  const fresh = page().subs, next = at(520, 470);
  for (const s of [subs, fresh]) { says(s, 'bea', 'said nearer the middle'); s.place(next, [], SAFE, 1 / 60, false); }
  assert.deepEqual([subs.state().spot, subs.state().x, subs.state().y], [fresh.state().spot, fresh.state().x, fresh.state().y], 'by them at once');
  subs.show(null); await wait(400);
  // ...or the other
  says(subs, 'ben', 'said on the right');
  subs.place(at(1000), [], SAFE, 1 / 60, false);
  assert.equal(subs.state().spot, 2);
  subs.show(null);
  subs.place(null, [], SAFE, 1 / 60, true);
  assert.ok(!el.classList.contains('show') && el.style.transition === 'none', 'the picture is cut: at once');
  says(subs, 'cat', 'and somebody else');
  assert.ok(el.classList.contains('show') && !el.style.transition);
});
