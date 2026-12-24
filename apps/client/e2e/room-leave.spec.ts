// In from the tower, and out to it again. Out, you back away the way you're facing, so the room, and then the tower, stay in
// front of you: through the window, if there's a way there that goes through nobody and no wall, and otherwise the screen
// dips and you're outside it. (The whole hall used to be gone in the first frame, everything further out than the tower's own
// glass; from beside a table by the window you looked at the night until you'd turned round; and the way out was sometimes
// through somebody's head.)
import { test, expect, type Page } from '@playwright/test';
import { call, enter, fixed, floor, step, until, PLAY, type W } from './room/drive.ts';

type T = Record<string, (...a: any[]) => any>;
interface Left { cuts: number; dark: number; walls: number[]; swing: number; off: number; close: number; top: number; beyond: string[]; out: number; card: string; over: boolean }
/** The tower's own glass, m from its middle (world.ts) */
const GLASS = 7;

/** Out, and every frame of it that's drawn, a sixtieth of a second each, till the tower's camera has it again */
const leave = (page: Page) => page.evaluate(async (GLASS) => {
  const t = (window as unknown as { __tohn: T }).__tohn, here = (window as unknown as { __here: () => Promise<void> }).__here, DEG = 180 / Math.PI;
  const got: Left = { cuts: 0, dark: 0, walls: [], swing: 0, off: 0, close: 9, top: 0, beyond: [], out: 0, card: '', over: false };
  const near = (cam: number[]) => Math.min(9, ...t.everybody().filter((p: { see: number }) => p.see > 0.3).map((p: { x: number; y: number; z: number }) => Math.hypot(p.x - cam[0], p.y - cam[1], p.z - cam[2])));
  const t0 = near(t.scene().cam), floorAt = t.towerDebug().roomY as number;
  let { dir, cuts } = t.floorView();
  t.leave();
  for (let n = 0; n < 60 * 5; n++) {
    t.frame(1 / 60, false); if (n % 10 === 9) await here();
    if (!t.picture().drawn) { got.dark++; continue; }      // (the screen's going dark: nobody sees this one)
    const v = t.floorView(), cam = t.scene().cam as number[], r = Math.hypot(cam[0], cam[2]), flat = Math.hypot(v.dir[0], v.dir[2]), f = t.floor();
    if (v.cuts !== cuts) got.cuts++; else got.swing = Math.max(got.swing, Math.acos(Math.min(1, dir[0] * v.dir[0] + dir[1] * v.dir[1] + dir[2] * v.dir[2])) * DEG * 60);
    if (r > GLASS) got.off = Math.max(got.off, Math.acos(Math.max(-1, Math.min(1, -(cam[0] * v.dir[0] + cam[2] * v.dir[2]) / (r * flat)))) * DEG);
    if (f?.on) {
      got.walls.push(f.clip);
      if (r < GLASS && !got.cuts) got.top = Math.max(got.top, cam[1] - floorAt);
      if (r < GLASS + 9) { got.close = Math.min(got.close, Math.max(near(cam), n < 20 && !got.cuts ? Math.min(t0, 0.45) : 0)); for (const p of t.everybody()) if (Math.hypot(p.x, p.z) > f.clip + 0.4) got.beyond.push(`${p.name}, ${p.as}`); }
    }
    ({ dir, cuts } = v); got.out = r;
  }
  got.card = document.getElementById('focus')?.textContent ?? ''; got.over = !t.floor()?.on;
  return got;
}, GLASS);

test('out of a hall, from wherever you are in it: the room and then the tower stay in front of you, and never through anybody or a wall', async ({ page }) => {
  await fixed(page);
  await enter(page, 'onepassword', '&narrate&t=3h');
  const tables = await call<{ x: number; z: number }[]>(page, 'tables'), far = tables.map((t, k) => ({ k, r: Math.hypot(t.x, t.z) })).sort((a, b) => a.r - b.r);
  // (tables next to the middle of the hall, half way out and by the window; seated, and on foot; and up over all of it, as you
  // are when you've just come in)
  const from: [string, number][] = [['sit', far[0].k], ['sit', far[1].k], ['goTo', far[2].k], ['goTo', far[4].k], ['sit', far[far.length >> 1].k], ['goTo', far[far.length >> 1].k], ['sit', far.at(-1)!.k], ['goTo', far.at(-2)!.k], ['up over it', -1]];
  const flown: string[] = [], dipped: string[] = [];
  for (const [how, k] of from) {
    if ((await floor(page)).mode === 'tower') { await call(page, 'enter', 0); await until(page, 'in', (t) => t.mode() === 'floor'); await step(page, how === 'up over it' ? 130 : 180); }
    if (k >= 0) { await call(page, how, k); await step(page, how === 'sit' ? 110 : 160); }
    const g = await leave(page), what = `${how} ${k}: `;
    (g.cuts ? dipped : flown).push(`${how} ${k}`);
    expect(g.cuts, `${what}cuts`).toBeLessThan(2);
    if (g.cuts) expect(g.dark, `${what}and the screen was dark for it, frames`).toBeGreaterThan(15); else expect(g.dark, `${what}no cut, no dark`).toBe(0);
    expect(g.close, `${what}metres from the lens to the nearest head`).toBeGreaterThan(0.4);
    expect(g.off, `${what}outside, degrees from the middle of the picture to the tower`).toBeLessThan(15);
    expect(g.swing, `${what}degrees a second the picture turned`).toBeLessThan(45);
    expect([...new Set(g.beyond)], `${what}people drawn outside the walls`).toEqual([]);
    if (!g.cuts) {
      // (they close in on the way to the window, a little at a time, and are the tower's glass as you reach it)
      expect(g.walls[0], `${what}the walls, as you set off`).toBeGreaterThan(20);
      expect(Math.max(...g.walls.map((w, i) => (i ? g.walls[i - 1] - w : 0))), `${what}metres the walls moved in a frame`).toBeLessThan(1.2);
    }
    expect(g.walls.at(-1), `${what}the walls in the end`).toBeCloseTo(GLASS, 1);
    expect(g.out, `${what}metres out`).toBeGreaterThan(40);
    expect(g.over, `${what}the room has gone`).toBe(true); expect(g.card, `${what}and there's its card`).toContain('1Password');
  }
  expect(flown.length, `flown out: ${flown}`).toBeGreaterThan(1); expect(dipped.length, `outside after a dip: ${dipped}`).toBeGreaterThan(3);
});

test('out of small rooms, too, under a low ceiling or not: never through it, and through nobody', async ({ page }) => {
  await fixed(page);
  for (const [fx, low] of [['n5', true], ['n50', false]] as const) {
    await enter(page, fx, '&narrate&t=3h');
    const { height } = await floor(page), n = (await call<unknown[]>(page, 'tables')).length;
    if (low) expect(height, 'no room to go over anybody\'s head').toBeLessThan(2.6);
    for (let k = 0; k < Math.min(6, n * 2); k++) {
      if ((await floor(page)).mode === 'tower') { await call(page, 'enter', 0); await until(page, 'in', (t) => t.mode() === 'floor'); await step(page, 180); }
      await call(page, k % 2 ? 'goTo' : 'sit', k >> 1); await step(page, 130);
      const g = await leave(page), what = `${fx}, table ${k >> 1}, ${k % 2 ? 'on foot' : 'seated'}: `;
      expect(g.top, `${what}metres up, inside, at the most`).toBeLessThan(height - 0.05);
      expect(g.close, `${what}metres from the lens to the nearest head`).toBeGreaterThan(0.4);
      expect(g.off, `${what}outside, degrees from the middle of the picture to the tower`).toBeLessThan(15);
      expect(g.swing, `${what}degrees a second the picture turned`).toBeLessThan(45);
      expect(g.out).toBeGreaterThan(40);
    }
  }
});

test('with as little motion as may be, you\'re in the room, and out of it, without being flown there: the screen dips, and comes up again', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const flown = (frames: number) => page.evaluate((frames) => {
    const t = (window as unknown as { __tohn: T }).__tohn; let cam = t.scene().cam as number[], { cuts } = t.floorView(), cut = 0, far = 0, dark = 0, last = false;
    for (let n = 0; n < frames; n++) {
      t.frame(1 / 30, false);
      last = !t.picture().drawn; if (last) { dark++; continue; }
      const c = t.scene().cam as number[], v = t.floorView(); if (v.cuts !== cuts) cut++; else far = Math.max(far, Math.hypot(c[0] - cam[0], c[1] - cam[1], c[2] - cam[2]));
      cam = c; cuts = v.cuts;
    }
    return { cut, far, dark, last, out: Math.hypot(cam[0], cam[2]) };
  }, frames);
  // (a hall, and the plain room of a floor nobody has times for)
  for (const fx of ['onepassword', 'n50-untimed']) {
    await page.goto(`/?record&manual&webgl&data=/fx/${fx}/live/&play=${PLAY}`);
    await page.waitForFunction(() => (window as unknown as W).__ready === true); await step(page, 60);
    for (const way of ['in', 'out']) {
      if (way === 'in') { await call(page, 'enter', 0); await until(page, 'in', (t) => t.mode() === 'floor', null, 20, 1e-9); } else await call(page, 'leave');
      const f = await flown(120), what = `${fx}, ${way}: `;
      expect(f.cut, `${what}cuts`).toBeGreaterThan(0); expect(f.cut, `${what}cuts`).toBeLessThan(3);
      expect(f.far, `${what}metres in a frame, but for that`).toBeLessThan(0.1);
      expect(f.dark, `${what}frames of dark`).toBeGreaterThan(7); expect(f.dark, `${what}frames of dark`).toBeLessThan(25);
      expect(f.last, `${what}left in the dark`).toBe(false);
      await expect.poll(() => page.evaluate(() => +getComputedStyle(document.getElementById('fade')!).opacity), { message: `${what}the screen comes up` }).toBe(0);
      if (way === 'in') expect(f.out).toBeLessThan((await floor(page)).on ? 21 : GLASS); else expect(f.out).toBeGreaterThan(40);
    }
  }
});

test('left while the people round your table are still on their way back to their own, and in again: nobody is looked for who isn\'t there, and the room talks', async ({ page }) => {
  // (those being let go were remembered into the next floor, by their places among this one's: there was nobody in some of
  // them there, and that was the end of the picture)
  await fixed(page);
  const wrong: string[] = []; page.on('pageerror', (e) => wrong.push(e.message));
  await enter(page, 'onepassword', '&narrate&t=3h');
  for (const soon of [6, 20, 45]) {
    // (at the table that's being heard, with somebody who has come over to it, or is about to)
    await call(page, 'sit', (await until(page, 'somebody speaking', (t) => t.floorSpeaking()))!.table); await step(page, 90);
    expect((await call<unknown[]>(page, 'acting')).length, 'people acting at the table').toBeGreaterThan(0);
    await call(page, 'standUp'); await step(page, 3);
    await call(page, 'leave'); await step(page, soon);
    await call(page, 'enter', 0); await until(page, 'in', (t) => t.mode() === 'floor');
    await step(page, 180);
    expect(await until(page, 'the room talks', (t) => t.floorSpeaking()?.by, null, 60)).toBeTruthy();
  }
  expect(wrong).toEqual([]);
});
