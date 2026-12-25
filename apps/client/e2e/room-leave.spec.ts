// In from the tower, and out to it again; and the tower itself, in your hand. Out, you back away the way you're facing, so the room, and then the tower, stay in
// front of you: through the window, if there's a way there that goes through nobody and no wall, and otherwise the screen
// dips and you're outside it. (The whole hall used to be gone in the first frame, everything further out than the tower's own
// glass; from beside a table by the window you looked at the night until you'd turned round; and the way out was sometimes
// through somebody's head.)
import { test, expect, type Page } from '@playwright/test';
import { bend, call, enter, fixed, floor, step, until, PLAY, type W } from './room/drive.ts';

type T = Record<string, (...a: any[]) => any>;
interface Left { cuts: number; dark: number; late: number[]; bare: number; askew: number; walls: number[]; swing: number; off: number; close: number; top: number; beyond: string[]; posts: number; lid: number; roof: number; out: number; lurch: number; pace: number; card: string; over: boolean }
/** The tower's own glass, m from its middle, and how high one floor of it is (city.ts) */
const GLASS = 7, STOREY = 2.4;

/** Out, and every frame of it that's drawn, a sixtieth of a second each, till the tower's camera has had it for a while.
 *  `late`: after the dark, how much each picture differs from the one before (levels of 255, on average); `bare`: pictures from
 *  outside with no tower in them; `askew`: how far its titles were turned from you; `lurch`: the most the camera's pace changed
 *  in a frame once it had come to rest there, m/s, and `pace`, how fast it goes round in the end; `posts`: the most any post
 *  in the glass came or went in a frame (1: there, and then not), on whichever line out from the middle it stood; `lid`: the
 *  least there was between the lens and the ceiling, and `roof`: how high the hall was once you were outside it */
const leave = (page: Page) => page.evaluate(async (GLASS) => {
  const t = (window as unknown as { __tohn: T }).__tohn, here = (window as unknown as { __here: () => Promise<void> }).__here, DEG = 180 / Math.PI;
  const got: Left = { cuts: 0, dark: 0, late: [], bare: 0, askew: 0, walls: [], swing: 0, off: 0, close: 9, top: 0, beyond: [], posts: 0, lid: 9, roof: 0, out: 0, lurch: 0, pace: 0, card: '', over: false };
  const canvas = document.querySelector('canvas')!, small = Object.assign(document.createElement('canvas'), { width: 320, height: 180 }).getContext('2d', { willReadFrequently: true })!;
  let last: Uint8ClampedArray | null = null, was = t.scene().cam as number[], rest = false;
  const picture = () => new Promise<void>((r) => requestAnimationFrame(() => {
    t.frame(1 / 60, true); r(); if (!t.picture().drawn) return;
    small.drawImage(canvas, 0, 0, 320, 180);
    const is = small.getImageData(0, 0, 320, 180).data;
    if (last) { let d = 0; for (let i = 0; i < is.length; i++) d += Math.abs(is[i] - last[i]); got.late.push(d / is.length); }
    last = is;
  }));
  const near = (cam: number[]) => Math.min(9, ...t.everybody().filter((p: { see: number }) => p.see > 0.3).map((p: { x: number; y: number; z: number }) => Math.hypot(p.x - cam[0], p.y - cam[1], p.z - cam[2])));
  const t0 = near(t.scene().cam), floorAt = t.towerDebug().roomY as number;
  const glass = () => new Map<number, number>(t.glass().map(([turn, thick]: number[]) => [Math.round(turn * 1e5) % 1e5, thick]));
  let { dir, cuts } = t.floorView(), posts = glass();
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
    if (r > 30 && pace < 0.5) rest = true; if (rest) got.lurch = Math.max(got.lurch, Math.abs(pace - got.pace));
    got.pace = pace; was = cam;
    if (r > GLASS) got.off = Math.max(got.off, Math.acos(Math.max(-1, Math.min(1, (up * v.dir[1] - cam[0] * v.dir[0] - cam[2] * v.dir[2]) / Math.hypot(r, up)))) * DEG);
    if (f?.on) {
      got.walls.push(f.clip);
      if (r < GLASS) got.lid = Math.min(got.lid, f.top - (cam[1] - floorAt)); else got.roof = Math.max(got.roof, f.top);
      const is = glass(); if (v.cuts === cuts) for (const k of new Set([...posts.keys(), ...is.keys()])) got.posts = Math.max(got.posts, Math.abs((is.get(k) ?? 0) - (posts.get(k) ?? 0))); posts = is;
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
    expect(g.posts, `${what}how much of a post came or went in a frame`).toBeLessThan(0.4);
    expect(g.lid, `${what}metres between the lens and the ceiling, which comes down on the way`).toBeGreaterThan(0.3);
    expect(g.roof, `${what}the hall from outside: no higher than its floor of the tower`).toBeLessThan(STOREY);
    expect(g.walls.at(-1), `${what}the walls in the end`).toBeCloseTo(GLASS, 1);
    expect(g.out, `${what}metres out`).toBeGreaterThan(40);
    expect(g.over, `${what}the room has gone`).toBe(true); expect(g.card, `${what}and there's its card`).toContain('1Password');
  }
  expect(flown.length, `flown out: ${flown}`).toBeGreaterThan(1); expect(dipped.length, `outside after a dip: ${dipped}`).toBeGreaterThan(3);
});

test('and in: the walls draw back round you with every post in the glass on its own line, more of them growing in between', async ({ page }) => {
  // (as many as the walls had room for just then: each time that was one more, all of them stood somewhere else)
  await fixed(page);
  for (const fx of ['onepassword', 'n800', 'n50']) {
    await page.goto(`/?record&manual&webgl&data=/fx/${fx}/live/&play=${PLAY}`);
    await page.waitForFunction(() => (window as unknown as W).__ready === true);
    const g = await page.evaluate(async () => {
      const t = (window as unknown as { __tohn: T }).__tohn, here = (window as unknown as { __here: () => Promise<void> }).__here;
      const got = { most: 0, moving: 0, first: [] as number[], last: [] as number[], R: 0 }; let was: Map<number, number> | null = null, wall = 0;
      t.enter(0);
      for (let n = 0; n < 60 * 9; n++) {
        t.frame(1 / 60, false); if (n % 10 === 9) await here();
        const f = t.floor(); if (!f?.on) continue;
        const is = new Map<number, number>(t.glass().map(([turn, thick]: number[]) => [Math.round(turn * 1e5) % 1e5, thick]));
        if (was) for (const k of new Set([...was.keys(), ...is.keys()])) got.most = Math.max(got.most, Math.abs((is.get(k) ?? 0) - (was.get(k) ?? 0)));
        else got.first = [...is.values()];
        if (was && Math.abs(f.clip - wall) > 0.02) got.moving++;
        was = is; wall = f.clip; got.last = [...is.values()]; got.R = f.R;
      }
      return got;
    });
    const what = `${fx}, ${g.R.toFixed(1)} m: `;
    expect(g.first.map((thick) => +thick.toFixed(3)), `${what}the tower's own posts, on the way in`).toEqual(Array(56).fill(1));
    expect(g.moving, `${what}frames the walls moved in`).toBeGreaterThan(50);
    expect(g.most, `${what}how much of a post came or went in a frame`).toBeLessThan(0.15);
    expect(Math.min(...g.last), `${what}all of them whole in the end`).toBeCloseTo(1, 3);
    expect((Math.PI * 2 * g.R) / g.last.length, `${what}metres between two`).toBeGreaterThan(1.1); expect((Math.PI * 2 * g.R) / g.last.length).toBeLessThan(2);
  }
});

test('in through the middle of a window, whichever way you come, and past nobody; and what you saw through it is what you\'re in: the ceiling only goes up from there', async ({ page }) => {
  // (moments the way in was through somebody's hair, or nearly. As often as not it was through the frame of a window; and the
  // hall had its whole height from the start: over the roof of the tower, or with the floor above for a lid, black, and gone
  // in the frame you came in)
  await fixed(page);
  for (const [fx, t, yaw] of [['n50', 3341, 0.3], ['onepassword', 3829, 1.75], ['n200', 20550, 4.4]] as const) {
    await page.goto(`/?record&manual&webgl&data=/fx/${fx}/live/&play=${PLAY}&narrate&t=${t}s`);
    await page.waitForFunction(() => (window as unknown as W).__ready === true);
    const g = await page.evaluate(async ([yaw, GLASS]) => {
      const t = (window as unknown as { __tohn: T }).__tohn, here = (window as unknown as { __here: () => Promise<void> }).__here, turns = (c: number[]) => Math.atan2(c[0], c[2]) / Math.PI / 2 + 1;
      const got = { window: -1, post: 9, near: 9, who: '', people: 0, from: 0, roof: 0, lid: 9, rise: 0, top: 0, height: 0 }; let was: { cam: number[]; r: number; top: number } | null = null;
      t.orbit(yaw, 42, 0, t.scene().cam[1]); for (let n = 0; n < 6; n++) t.frame(1 / 30, false);
      await t.enter(0); got.people = t.floor().here;
      for (let n = 0; n < 60 * 7; n++) {
        t.frame(1 / 60, false); if (n % 10 === 9) await here();
        const cam = t.scene().cam as number[], r = Math.hypot(cam[0], cam[2]), f = t.floor(), up = cam[1] - t.towerDebug().roomY;
        if (!was) got.from = r;
        if (r >= GLASS && got.window < 0) got.roof = Math.max(got.roof, f.top); else got.lid = Math.min(got.lid, f.top - up);
        if (was) got.rise = Math.max(got.rise, Math.abs(f.top - was.top));
        if (was && was.r >= GLASS && r < GLASS && got.window < 0) {
          const k = (was.r - GLASS) / (was.r - r), at = turns(cam.map((v, i) => was!.cam[i] + (v - was!.cam[i]) * k)), post = (at * 56) % 1;
          got.window = (at * 132) % 1; got.post = Math.min(post, 1 - post) / 56 * Math.PI * 2 * GLASS;
        }
        // (as far as where you come down: from there the camera goes up over the hall)
        if (r < GLASS + 0.5 && up < 1.7) for (const p of t.everybody()) { const d = Math.hypot(p.x - cam[0], p.y - cam[1], p.z - cam[2]); if (d < got.near) { got.near = d; got.who = p.name; } }
        was = { cam, r, top: f.top };
      }
      ({ top: got.top, height: got.height } = t.floor());
      return got;
    }, [yaw, GLASS] as const);
    const what = `${fx} at ${t} s: `;
    expect(g.from, `${what}metres out to begin with`).toBeGreaterThan(35); expect(g.people, `${what}people there`).toBeGreaterThan(8);
    expect(Math.abs(g.window - 0.5), `${what}how far from the middle of its window (the frame begins at 0.3)`).toBeLessThan(0.1);
    expect(g.post, `${what}metres to the nearest post behind it`).toBeGreaterThan(0.19);
    expect(g.near, `${what}metres from the lens to the nearest head on the way (${g.who})`).toBeGreaterThan(0.5);
    expect(g.roof, `${what}the hall from outside: no higher than its floor of the tower`).toBeLessThan(STOREY);
    expect(g.rise, `${what}metres the ceiling moved in a frame`).toBeLessThan(0.15);
    expect(g.lid, `${what}metres between it and the lens`).toBeGreaterThan(0.3);
    expect(g.height, `${what}a high hall`).toBeGreaterThan(3); expect(g.top, `${what}its ceiling where it belongs in the end`).toBeCloseTo(g.height, 2);
  }
});

for (const still of [false, true]) test(`the front page moves on while you're inside: you come out of the floor you were in, where it was, and see it go to its new place${still ? ' (with "reduce motion" on, too)' : ''}`, async ({ page }) => {
  // (the tower went on changing round you: you came out through the shut windows of whichever story had your floor's place by then)
  const BASE = '/fx/onepassword/live/', head = await (await page.request.get(BASE + 'head.json')).json(), mine: number = head.tower[0], others = [101, 102, 103, 104]; let moved = false;
  const stories = { ...head.stories, ...Object.fromEntries(others.map((id) => [id, [`Story ${id}`, 5, 0, 'fixture', 'https://example.com/']])) };
  await page.route((u) => u.pathname === `${BASE}head.json`, (r) => r.fulfill({ json: { ...head, stories, epoch: head.epoch + +moved, tower: moved ? [101, 102, 103, mine, 104] : [mine, ...others] } }));
  await fixed(page); if (still) await page.emulateMedia({ reducedMotion: 'reduce' });
  await enter(page, 'onepassword', '&narrate&t=2h');
  const slot = () => page.evaluate((sid) => { const d = (window as unknown as { __tohn: T }).__tohn.towerDebug(), s = d.slots.find((s: { sid: number }) => s.sid === sid); return { rank: s.rank as number, y: s.y as number, label: s.label as string, room: d.roomY as number, eye: d.cam[1] as number }; }, mine);
  const before = await slot(); expect(before.rank).toBe(0); moved = true;
  await expect.poll(async () => { await step(page, 3); return (await slot()).rank; }, { message: 'the news gets in', timeout: 20_000 }).toBe(3);
  await step(page, 90);
  expect(await slot(), 'inside, nothing of the tower moves, and no sign is drawn').toMatchObject({ y: before.y, label: before.label });
  await call(page, 'leave');
  await expect(page.locator('#frank'), 'the card is this floor\'s, and says where it is now, from the first').toHaveText('4');
  await expect(page.locator('#focus'), 'and has come up').toHaveCSS('opacity', '1');
  const out = await page.evaluate(async (sid) => {
    const t = (window as unknown as { __tohn: T }).__tohn, here = (window as unknown as { __here: () => Promise<void> }).__here, off: number[] = []; let turn = 0, was: number[] | null = null;
    for (let n = 0; n < 60 * 4; n++) {
      t.frame(1 / 60, false); if (n % 10 === 9) await here();
      const d = t.towerDebug(), r = Math.hypot(d.cam[0], d.cam[2]), { cam, target } = t.scene(), to = target.map((v: number, i: number) => v - cam[i]), far = Math.hypot(...to), is = to.map((v: number) => v / far) as number[];
      if (d.doorSlot >= 0 && r > 6.9) off.push(Math.abs(d.slots.find((s: { sid: number }) => s.sid === sid).y - d.roomY - 1.128));
      if (was && r > 40) turn = Math.max(turn, Math.hypot(...is.map((v, i) => v - was![i])) * 180 / Math.PI);
      was = r > 40 ? is : null;
    }
    return { off: Math.max(0, ...off), pictures: off.length, turn };
  }, mine);
  expect(out.turn, 'degrees the picture turned in a frame as you came to rest, or after').toBeLessThan(0.1);
  if (!still) expect(out.pictures, 'pictures of its windows on the way out').toBeGreaterThan(8);
  expect(out.off, 'metres its windows were from the room you came out of').toBeLessThan(0.02);
  await step(page, 150);
  const after = await slot(); expect(after.label, 'its sign says where it is now').toBe(before.label.replace(/^0/, '3')); expect(before.y - after.y, 'three floors down').toBeCloseTo(3 * STOREY, 1);
  await expect(page.locator('#focus')).toContainText('1Password'); expect(Math.abs(after.eye - after.y), 'and you\'re in front of it').toBeLessThan(6);
});

test('from one floor straight to another, and the front page moves on just before, or as the screen dips: in through that floor\'s own windows', async ({ page }) => {
  // (before: its windows were still on their way to where you were going. Meanwhile: you went to where it had been, and in through
  // whichever story's windows were there by then. Here it's one floor, left for itself: the tower round it is what changes)
  const BASE = '/fx/onepassword/live/', head = await (await page.request.get(BASE + 'head.json')).json(), mine: number = head.tower[0], others = [101, 102, 103, 104]; let news = 0;
  const stories = { ...head.stories, ...Object.fromEntries(others.map((id) => [id, [`Story ${id}`, 5, 0, 'fixture', 'https://example.com/']])) };
  await page.route((u) => u.pathname === `${BASE}head.json`, (r) => r.fulfill({ json: { ...head, stories, epoch: head.epoch + news, tower: news % 2 ? [101, 102, 103, mine, 104] : [mine, ...others] } }));
  await fixed(page);
  await enter(page, 'onepassword', '&narrate&t=2h');
  const rank = () => page.evaluate((sid) => (window as unknown as { __tohn: T }).__tohn.towerDebug().slots.find((s: { sid: number }) => s.sid === sid).rank as number, mine);
  for (const when of ['before', 'as it dips']) {
    if (when === 'before') { news++; await expect.poll(rank, { message: 'the news gets in', timeout: 20_000 }).toBe(3); }
    await page.evaluate((r) => (window as unknown as { __tohn: T }).__tohn.enter(r), await rank()); await step(page, 2);
    expect((await call<{ drawn: boolean }>(page, 'picture')).drawn, `${when}: the screen is on its way to dark`).toBe(false);
    if (when !== 'before') { news++; await expect.poll(rank, { message: 'the news gets in', timeout: 20_000 }).toBe(0); }
    const way = await page.evaluate(async (sid) => {
      const t = (window as unknown as { __tohn: T }).__tohn, here = (window as unknown as { __here: () => Promise<void> }).__here, off: number[] = []; let dark = true;
      for (let n = 0; n < 60 * 6; n++) {
        t.frame(1 / 60, false); if (n % 10 === 9) await here();
        const d = t.towerDebug(), r = Math.hypot(d.cam[0], d.cam[2]); if (dark && t.picture().drawn) dark = false;
        if (!dark && r > 7) off.push(Math.abs(d.slots.find((s: { sid: number }) => s.sid === sid).y - d.roomY - 1.128));
      }
      return { off: Math.max(...off), pictures: off.length, inside: t.towerDebug().hidden, slot: t.towerDebug().slots.find((s: { sid: number }) => s.sid === sid).i };
    }, mine);
    expect(way.pictures, `${when}: pictures of it from outside`).toBeGreaterThan(60);
    expect(way.off, `${when}: metres its windows were from the room you went to`).toBeLessThan(0.02);
    expect(way.inside, `${when}: and you're in`).toBe(way.slot);
  }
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
      expect(g.top, `${what}metres up, inside, at the most`).toBeLessThan(height - 0.05); expect(g.lid, `${what}metres to the ceiling`).toBeGreaterThan(0.05);
      expect(g.close, `${what}metres from the lens to the nearest head`).toBeGreaterThan(0.4);
      expect(g.off, `${what}outside, degrees from the middle of the picture to the floor you've left`).toBeLessThan(15);
      expect(g.swing, `${what}degrees a second the picture turned`).toBeLessThan(45);
      expect(g.out).toBeGreaterThan(40);
    }
  }
});

test('with somebody right behind you, the way out isn\'t through them', async ({ page }) => {
  test.skip(!!test.info().project.use.hasTouch, 'the same way out on a phone; the mouse does the turning round');
  await fixed(page);
  await enter(page, 'n200', '&t=3h');
  // (somebody on their feet, at the table in the middle: up to them, and round, with the mouse, till they're right behind)
  const them = await page.evaluate(() => {
    const t = (window as unknown as { __tohn: T }).__tohn, p = t.everybody().find((p: { name: string; see: number; x: number; z: number }) => p.see > 0.9 && t.floorPlace(p.name)?.seated === false && Math.hypot(p.x, p.z) < 5.5);
    const k = t.tables().map((q: { x: number; z: number }, k: number) => ({ k, d: Math.hypot(q.x - p.x, q.z - p.z) })).sort((a: { d: number }, b: { d: number }) => a.d - b.d)[0].k, r = Math.hypot(p.x, p.z);
    t.goTo(k); for (let n = 0; n < 160; n++) t.frame(1 / 30, false);
    t.walkTo(p.x * (1 - 0.66 / r), p.z * (1 - 0.66 / r)); for (let n = 0; n < 420 && (n < 10 || t.where().walking); n++) t.frame(1 / 30, false);
    return { name: p.name as string, x: p.x as number, z: p.z as number };
  });
  const me = () => page.evaluate(({ x, z }) => { const t = (window as unknown as { __tohn: T }).__tohn, w = t.where(), d = t.floorView().dir, by = Math.atan2(w.x - x, w.z - z) - Math.atan2(d[0], d[2]); return { away: Math.hypot(w.x - x, w.z - z), by: Math.atan2(Math.sin(by), Math.cos(by)) }; }, them);
  let is = await me(), perPx = 0.004, x = 0;
  for (let n = 0; n < 12 && Math.abs(is.by) > 0.05; n++) {
    const was = is.by; x = Math.max(-500, Math.min(500, was / perPx));
    await page.mouse.move(640, 300); await page.mouse.down(); await page.mouse.move(640 + x / 2, 300); await page.mouse.move(640 + x, 300); await step(page, 6); await page.mouse.up();
    is = await me(); if (Math.abs(was - is.by) > 0.02) perPx = Math.abs((was - is.by) / x) * Math.sign((was - is.by) * x);
  }
  expect(is.away, `metres from ${them.name}`).toBeLessThan(0.8); expect(Math.abs(is.by), 'radians from dead behind').toBeLessThan(0.06);
  const g = await leave(page);
  expect(g.close, `metres from the lens to the nearest head, ${them.name}'s for one`).toBeGreaterThan(0.4);
  expect(g.cuts, 'and out, by way of the dark').toBe(1); expect(g.out).toBeGreaterThan(40);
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
    // (and again from as close to the tower as you can go: nearer than that hall's walls are)
    for (const way of fx === 'onepassword' ? ['in', 'out', 'in, from close by', 'out, close by'] : ['in', 'out']) {
      const near = way.includes('close');
      if (way === 'in, from close by') {
        const { width, height } = page.viewportSize()!; await page.mouse.move(width / 2, height / 3); await page.keyboard.down('Control');
        await expect.poll(async () => { await page.mouse.wheel(0, -240); await step(page, 15); const { cam } = await call<{ cam: number[] }>(page, 'scene'); return Math.hypot(cam[0], cam[2]); }, { message: 'closer', timeout: 20_000 }).toBeLessThan(20.5);
        await page.keyboard.up('Control');
      }
      if (way.startsWith('in')) { await call(page, 'enter', 0); await until(page, 'in', (t) => t.mode() === 'floor', null, 20, 1e-9); }
      // (looking along the glass: what's at your back, the way out, isn't where you stand)
      else { await page.evaluate(() => { const t = (window as unknown as { __tohn: T }).__tohn, [x, , z] = t.scene().cam; t.lookAt(x + z * 9, z - x * 9); t.frame(1 / 30, false); }); await call(page, 'leave'); }
      const f = await flown(120), what = `${fx}, ${way}: `;
      expect(f.cut, `${what}cuts`).toBeGreaterThan(0); expect(f.cut, `${what}cuts`).toBeLessThan(3);
      expect(f.far, `${what}metres in a frame, but for that`).toBeLessThan(0.1);
      expect(f.dark, `${what}frames of dark`).toBeGreaterThan(7); expect(f.dark, `${what}frames of dark`).toBeLessThan(25);
      expect(f.last, `${what}left in the dark`).toBe(false);
      await expect.poll(() => page.evaluate(() => +getComputedStyle(document.getElementById('fade')!).opacity), { message: `${what}the screen comes up` }).toBe(0);
      const door = await page.evaluate(() => { const { doorSlot, hidden } = (window as unknown as { __tohn: T }).__tohn.towerDebug(); return { doorSlot, hidden }; }), { on, R, clip } = await floor(page);
      // (nobody is talking yet: it's the wide shot, from further out than the tower's own glass)
      if (way.startsWith('in')) { expect(f.out).toBeLessThan(on ? 21 : GLASS); expect(door.hidden, `${what}in it`).toBeGreaterThanOrEqual(0); if (on) { expect(f.out).toBeGreaterThan(GLASS); expect(clip, `${what}its walls where they belong`).toBeGreaterThan(R); } }
      else { expect(f.out).toBeGreaterThan(near ? 18 : 40); if (near) expect(f.out, 'closer than its walls were').toBeLessThan(21); expect({ ...door, on }, `${what}the room has gone, and the tower is there`).toEqual({ doorSlot: -1, hidden: -1, on: false }); expect(f.still, 'metres the camera has gone in the last second, at the tower').toBeLessThan(1e-6); }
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

test('the tower in your hand: let go of as it turns, it goes on round a little, and comes to rest, on a busy page too; held still first, or caught as it goes, it stays where it is', async ({ page }) => {
  // (a tower of a dozen floors: the one the fixture has, twelve times over)
  await bend(page, /\/live\/head\.json$/, (h) => {
    const tower = Array.from({ length: 12 }, (_, k) => h.tower[0] + k);
    return { ...h, tower, ...Object.fromEntries(['floors', 'stories', 'act', 'people', 'heat'].map((k) => [k, Object.fromEntries(tower.map((sid) => [sid, h[k][h.tower[0]]]))])) };
  });
  await page.goto(`/?record&manual&webgl&data=/fx/n5/live/&play=${PLAY}`);
  await page.waitForFunction(() => (window as unknown as W).__ready === true); await step(page, 90);
  const cdp = await page.context().newCDPSession(page), touch = !!test.info().project.use.hasTouch, { width, height } = page.viewportSize()!;
  // (the browser's own input, each event at a time of its own: how fast a hand was going doesn't hang on how fast the test is.
  // A little while ago, and since the page was there: anything before that is time nought to it, all of it at once)
  await page.waitForFunction(() => performance.now() > 3000);
  let now = Date.now() / 1000 - 2, x = 0, y = 0;
  const says = (what: 'down' | 'move' | 'up', later: number) => (now += later, touch
    ? cdp.send('Input.dispatchTouchEvent', { type: ({ down: 'touchStart', move: 'touchMove', up: 'touchEnd' } as const)[what], touchPoints: what === 'up' ? [] : [{ x, y, id: 1 }], timestamp: now })
    : cdp.send('Input.dispatchMouseEvent', { type: ({ down: 'mousePressed', move: 'mouseMoved', up: 'mouseReleased' } as const)[what], x, y, button: 'left', buttons: what === 'up' ? 0 : 1, clickCount: 1, timestamp: now }));
  /** A third of the window, round to the right or `down` the tower, in an eighth of a second; and `then` it's held for so long
   *  before it's let go of. `busy`: the page has its hands full all the while, and hears of the whole of it at once */
  const swing = async (then: number, { down = false, busy = false } = {}) => {
    x = Math.round(width * 0.7); y = Math.round(height * 0.45);
    const is = busy ? page.waitForEvent('console', (m) => m.text() === 'busy') : null, said: Promise<unknown>[] = [];
    const full = busy ? page.evaluate(() => { console.log('busy'); const t = performance.now(); while (performance.now() - t < 400); }) : null; await is;
    const say = async (...what: Parameters<typeof says>) => { said.push(says(...what)); if (!busy) await said[said.length - 1]; };
    await say('down', 0.1);
    for (let k = 0; k < 8; k++) { if (down) y -= Math.round(height * 0.04); else x -= Math.round(width * 0.04); await say('move', 0.016); }
    await say('up', then); await full; await Promise.all(said);
  };
  /** which way round we are (degrees), `frames` later; and how high */
  const after = async (frames: number) => { await step(page, 1, 1e-6); await step(page, frames); return page.evaluate(() => { const c = (window as unknown as { __tohn: T }).__tohn.scene().cam as number[]; return (Math.atan2(c[0], c[2]) * 180) / Math.PI; }); };
  const high = async () => { await step(page, 1, 1e-6); return page.evaluate(() => ((window as unknown as { __tohn: T }).__tohn.scene().cam as number[])[1]); };
  const on = (from: number, to: number) => ((to - from + 540) % 360) - 180;
  await page.evaluate(() => { const w = window as unknown as { moves: number }; w.moves = 0; addEventListener('pointermove', () => w.moves++, true); });
  const moves = () => page.evaluate(() => { const w = window as unknown as { moves: number }, n = w.moves; w.moves = 0; return n; });
  for (const busy of [false, true]) {
    const how = busy ? ' (a busy page)' : '', before = await after(0); await moves();
    await swing(0.01, { busy }); const let0 = await after(0), let1 = await after(30), let2 = await after(120), let3 = await after(30);
    if (busy) expect(await moves(), 'times it heard of the finger going round').toBeLessThan(4);
    expect(on(before, let0), `round with the hand, degrees${how}`).toBeGreaterThan(40);
    expect(on(let0, let1), `and on, let go of${how}`).toBeGreaterThan(10); expect(on(let0, let2), `but not for ever${how}`).toBeLessThan(60);
    expect(Math.abs(on(let2, let3)), `it has come to rest${how}`).toBeLessThan(0.5);
    await swing(0.3, { busy }); const held = await after(0); expect(on(let3, held)).toBeGreaterThan(40);
    expect(Math.abs(on(held, await after(60))), `held still before it was let go of${how}`).toBeLessThan(0.01);
  }
  await swing(0.01); await after(4); x = Math.round(width * 0.6); await says('down', 0.1);
  const caught = await after(0); expect(Math.abs(on(caught, await after(30))), 'caught as it goes round').toBeLessThan(0.01); await says('up', 0.6);
  // (a touch that stops it is that, and no more: it was a tap as well, on whichever floor was there, and took you in)
  await swing(0.01); await after(4); x = Math.round(width * 0.6); await says('down', 0.1); await says('up', 0.03);
  const stopped = await after(0); expect(Math.abs(on(stopped, await after(30))), 'and let go of again at once').toBeLessThan(0.01);
  await page.waitForTimeout(500); await step(page, 10); expect(await call(page, 'mode'), 'and you\'re where you were').toBe('tower');
  // and down it: caught on its way to a floor, it goes on from where it is (it went back to where it was when the finger landed)
  await after(60); const top = await high(); await swing(0.01, { down: true }); const flung = await high(); await step(page, 5);
  expect(top - flung, 'metres down with the hand').toBeGreaterThan(7);
  await says('down', 0.1); const landed = await high(); await step(page, 3); const there = await high();
  expect(landed - there, 'metres it goes on by, under the finger').toBeGreaterThan(0.5);
  y -= 12; await says('move', 0.016); y -= 1; await says('move', 0.016);
  expect(Math.abs((await high()) - there), 'metres it jumped as it was caught').toBeLessThan(0.15);
  await says('up', 0.1);
});
