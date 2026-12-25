// In from the tower, and out to it again; and the tower itself, in your hand. Out, you back away the way you're facing, so the room, and then the tower, stay in
// front of you: through the window, if there's a way there that goes through nobody and no wall, and otherwise the screen
// dips and you're outside it. (The whole hall used to be gone in the first frame, everything further out than the tower's own
// glass; from beside a table by the window you looked at the night until you'd turned round; and the way out was sometimes
// through somebody's head.)
import { test, expect, type Page } from '@playwright/test';
import { call, enter, fixed, floor, step, until, PLAY, type W } from './room/drive.ts';

type T = Record<string, (...a: any[]) => any>;
interface Left { cuts: number; dark: number; late: number[]; bare: number; askew: number; walls: number[]; swing: number; off: number; close: number; top: number; beyond: string[]; out: number; lurch: number; pace: number; card: string; over: boolean }
/** The tower's own glass, m from its middle (world.ts) */
const GLASS = 7;

/** Out, and every frame of it that's drawn, a sixtieth of a second each, till the tower's camera has had it for a while.
 *  `late`: after the dark, how much each picture differs from the one before (levels of 255, on average); `bare`: pictures from
 *  outside with no tower in them; `askew`: how far its titles were turned from you; `lurch`: the most the camera's pace changed
 *  in a frame once it was there, m/s, and `pace`, how fast it goes round in the end */
const leave = (page: Page) => page.evaluate(async (GLASS) => {
  const t = (window as unknown as { __tohn: T }).__tohn, here = (window as unknown as { __here: () => Promise<void> }).__here, DEG = 180 / Math.PI;
  const got: Left = { cuts: 0, dark: 0, late: [], bare: 0, askew: 0, walls: [], swing: 0, off: 0, close: 9, top: 0, beyond: [], out: 0, lurch: 0, pace: 0, card: '', over: false };
  const canvas = document.querySelector('canvas')!, small = Object.assign(document.createElement('canvas'), { width: 320, height: 180 }).getContext('2d', { willReadFrequently: true })!;
  let last: Uint8ClampedArray | null = null, was = t.scene().cam as number[];
  const picture = () => new Promise<void>((r) => requestAnimationFrame(() => {
    t.frame(1 / 60, true); r(); if (!t.picture().drawn) return;
    small.drawImage(canvas, 0, 0, 320, 180);
    const is = small.getImageData(0, 0, 320, 180).data;
    if (last) { let d = 0; for (let i = 0; i < is.length; i++) d += Math.abs(is[i] - last[i]); got.late.push(d / is.length); }
    last = is;
  }));
  const near = (cam: number[]) => Math.min(9, ...t.everybody().filter((p: { see: number }) => p.see > 0.3).map((p: { x: number; y: number; z: number }) => Math.hypot(p.x - cam[0], p.y - cam[1], p.z - cam[2])));
  const t0 = near(t.scene().cam), floorAt = t.towerDebug().roomY as number;
  let { dir, cuts } = t.floorView();
  t.leave();
  for (let n = 0; n < 60 * 5; n++) {
    // (after the dark, the first few of them for real)
    if (got.dark && got.late.length < 3) await picture(); else t.frame(1 / 60, false);
    if (n % 10 === 9) await here();
    if (!t.picture().drawn) { got.dark++; continue; }      // (the screen's going dark: nobody sees this one)
    const v = t.floorView(), cam = t.scene().cam as number[], r = Math.hypot(cam[0], cam[2]), f = t.floor(), up = floorAt + 1.2 - cam[1];
    if (v.cuts !== cuts) got.cuts++; else got.swing = Math.max(got.swing, Math.acos(Math.min(1, dir[0] * v.dir[0] + dir[1] * v.dir[1] + dir[2] * v.dir[2])) * DEG * 60);
    const { floors, faces } = t.towerDebug(), turned = faces - Math.atan2(cam[0], cam[2]), pace = Math.hypot(cam[0] - was[0], cam[1] - was[1], cam[2] - was[2]) * 60;
    if (r > Math.max(GLASS, f?.on ? f.clip : 0) + 0.2) { if (!floors) got.bare++; got.askew = Math.max(got.askew, Math.abs(Math.atan2(Math.sin(turned), Math.cos(turned))) * DEG); }
    if (n > 175) got.lurch = Math.max(got.lurch, Math.abs(pace - got.pace));
    got.pace = pace; was = cam;
    if (r > GLASS) got.off = Math.max(got.off, Math.acos(Math.max(-1, Math.min(1, (up * v.dir[1] - cam[0] * v.dir[0] - cam[2] * v.dir[2]) / Math.hypot(r, up)))) * DEG);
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
    expect(g.off, `${what}outside, degrees from the middle of the picture to the floor you've left`).toBeLessThan(15);
    expect(g.swing, `${what}degrees a second the picture turned`).toBeLessThan(45);
    // (the first picture after the dark was once what the tower had been a frame before: not there)
    if (g.cuts) { expect(g.late.length, `${what}pictures looked at`).toBe(3); for (const d of g.late) expect(d, `${what}each picture after the dark, against the one before: ${g.late}`).toBeLessThan(8); }
    expect(g.bare, `${what}pictures from outside with no tower in them`).toBe(0);
    expect(g.askew, `${what}degrees its titles were turned from you, from outside`).toBeLessThan(1);
    // (and there, it walks round, gathering way: from standing to a stroll in one frame, the city lurched)
    expect(g.lurch, `${what}m/s more, or less, from one frame to the next, once you're there`).toBeLessThan(0.3);
    expect(g.pace, `${what}m/s round the tower, two seconds on`).toBeGreaterThan(0.8);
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
      expect(g.off, `${what}outside, degrees from the middle of the picture to the floor you've left`).toBeLessThan(15);
      expect(g.swing, `${what}degrees a second the picture turned`).toBeLessThan(45);
      expect(g.out).toBeGreaterThan(40);
    }
  }
});

test('with as little motion as may be, you\'re in the room, and out of it, without being flown there: the screen dips, and comes up again', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const flown = (frames: number) => page.evaluate((frames) => {
    const t = (window as unknown as { __tohn: T }).__tohn; let cam = t.scene().cam as number[], was = cam, { cuts } = t.floorView(), cut = 0, far = 0, dark = 0, last = false;
    for (let n = 0; n < frames; n++) {
      t.frame(1 / 30, false);
      last = !t.picture().drawn; if (last) { dark++; continue; }
      const c = t.scene().cam as number[], v = t.floorView(); if (v.cuts !== cuts) cut++; else far = Math.max(far, Math.hypot(c[0] - cam[0], c[1] - cam[1], c[2] - cam[2]));
      if (n === frames - 30) was = c;
      cam = c; cuts = v.cuts;
    }
    return { cut, far, dark, last, out: Math.hypot(cam[0], cam[2]), still: Math.hypot(...was.map((v, i) => v - cam[i])) };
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
      if (way === 'in') expect(f.out).toBeLessThan((await floor(page)).on ? 21 : GLASS);
      else { expect(f.out).toBeGreaterThan(40); expect(f.still, 'metres the camera has gone in the last second, at the tower').toBeLessThan(1e-6); }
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

test('the tower in your hand: let go of as it turns, it goes on round a little, and comes to rest; held still first, or caught as it goes, it stays where it is', async ({ page }) => {
  await page.goto(`/?record&manual&webgl&data=/fx/n5/live/&play=${PLAY}`);
  await page.waitForFunction(() => (window as unknown as W).__ready === true); await step(page, 90);
  const cdp = await page.context().newCDPSession(page), touch = !!test.info().project.use.hasTouch, { width, height } = page.viewportSize()!;
  // (the browser's own input, each event at a time of its own: how fast a hand was going doesn't hang on how fast the test is)
  let now = Date.now() / 1000 - 2, x = 0;
  const y = Math.round(height * 0.45), says = (what: 'down' | 'move' | 'up', later: number) => (now += later, touch
    ? cdp.send('Input.dispatchTouchEvent', { type: ({ down: 'touchStart', move: 'touchMove', up: 'touchEnd' } as const)[what], touchPoints: what === 'up' ? [] : [{ x, y, id: 1 }], timestamp: now })
    : cdp.send('Input.dispatchMouseEvent', { type: ({ down: 'mousePressed', move: 'mouseMoved', up: 'mouseReleased' } as const)[what], x, y, button: 'left', buttons: what === 'up' ? 0 : 1, clickCount: 1, timestamp: now }));
  /** round to the right by a third of the window, in an eighth of a second; and `then` it's held for so long before it's let go of */
  const swing = async (then: number) => { x = Math.round(width * 0.7); await says('down', 0.1); for (let k = 0; k < 8; k++) { x -= Math.round(width * 0.04); await says('move', 0.016); } await says('up', then); };
  /** which way round we are (degrees), `frames` later */
  const after = async (frames: number) => { await step(page, 1, 1e-6); await step(page, frames); return page.evaluate(() => { const c = (window as unknown as { __tohn: T }).__tohn.scene().cam as number[]; return (Math.atan2(c[0], c[2]) * 180) / Math.PI; }); };
  const on = (from: number, to: number) => ((to - from + 540) % 360) - 180;
  const before = await after(0);
  await swing(0.01); const let0 = await after(0), let1 = await after(30), let2 = await after(120), let3 = await after(30);
  expect(on(before, let0), 'round with the hand, degrees').toBeGreaterThan(40);
  expect(on(let0, let1), 'and on, let go of').toBeGreaterThan(10); expect(on(let0, let2), 'but not for ever').toBeLessThan(60);
  expect(Math.abs(on(let2, let3)), 'it has come to rest').toBeLessThan(0.5);
  await swing(0.3); const held = await after(0); expect(on(let3, held)).toBeGreaterThan(40);
  expect(Math.abs(on(held, await after(60))), 'held still before it was let go of').toBeLessThan(0.01);
  await swing(0.01); await after(4); x = Math.round(width * 0.6); await says('down', 0.1);
  const caught = await after(0); expect(Math.abs(on(caught, await after(30))), 'caught as it goes round').toBeLessThan(0.01); await says('up', 0.1);
});
