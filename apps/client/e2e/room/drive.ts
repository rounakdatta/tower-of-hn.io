// Driving the room's page for its tests: the scene's clock stepped by hand (?record&manual), the hooks it leaves on
// window.__tohn, and the floor's line dragged as a hand drags it (the mouse; on a phone, a finger through the browser's
// own touch input).
import { test, expect, type Page } from '@playwright/test';
// @ts-expect-error (a plain module, shared with the server)
import { ensure } from './fixtures.mjs';

export type Fx = { name: string; sid: number; root: number; people: number };
export const FX: Record<string, Fx> = ensure();
export const PLAY = 'crowd,floor,stream,cue,quick';
export type W = { __ready: boolean; __tohn: Record<string, (...a: unknown[]) => unknown> };
export const step = (page: Page, n: number, dt = 1 / 30) => page.evaluate(([n, dt]) => { for (let k = 0; k < n; k++) (window as unknown as W).__tohn.frame(dt, false); }, [n, dt] as const);
export const call = <T>(page: Page, fn: string, ...a: unknown[]) => page.evaluate(([fn, a]) => (window as unknown as W).__tohn[fn as string](...(a as unknown[])), [fn, a] as const) as Promise<T>;
/** Until it's so: `is` is asked in the page, before every frame (its hooks, and `arg`; nothing else is in reach), and what
 *  comes from the server gets its turns. What it said, once it's anything. */
export async function until<A, R>(page: Page, what: string, is: (t: Record<string, (...a: any[]) => any>, arg: A) => R, arg?: A, secs = 240, dt = 1 / 20): Promise<NonNullable<R>> {
  const said = await page.evaluate(async ([src, arg, frames, dt]) => {
    const ask = (0, eval)(`(${src})`) as (t: unknown, arg: unknown) => unknown, t = (window as unknown as W).__tohn;
    for (let n = 0; n < frames; n++) { const v = ask(t, arg); if (v) return v; t.frame(dt, false); if (n % 12 === 11) await new Promise((r) => setTimeout(r)); }
    return null;
  }, [is.toString(), arg, Math.round(secs / dt), dt] as const);
  if (!said) throw new Error(`${secs} s, and never: ${what}`);
  return said as NonNullable<R>;
}
/** The same every time, on any machine: what the page leaves to chance (which shot, who glances up) falls one way, `seed`'s, and
 *  a loop that steps the scene in the page waits for what's on its way from the server (`await __here()`): given a few
 *  milliseconds every so many frames instead, a fast machine had stepped further before the next comment came. */
export const fixed = (page: Page, seed = +(process.env.SEED ?? 1)) => page.addInitScript((seed) => {
  let coming = 0, a = seed; const ask = window.fetch;
  Math.random = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  window.fetch = async (...what) => { coming++; try { const r = await ask(...what); await r.clone().arrayBuffer(); return r; } finally { coming--; } };
  (window as unknown as { __here: () => Promise<void> }).__here = async () => { for (let quiet = 0; quiet < 2; quiet = coming ? 0 : quiet + 1) await new Promise((r) => setTimeout(r)); };
}, seed);
/** What the server says at paths like this, changed on its way to the page: `how` is given it, and the comment it's about (0: it's
 *  about none). (What the page has given up on, or still asks for as the test ends, is let go: it was the end of a test that had passed.) */
export const bend = (page: Page, path: RegExp, how: (said: any, comment: number) => object | Promise<object>) => page.route((u) => path.test(u.pathname), async (r) => {
  try { await r.fulfill({ json: await how(await (await r.fetch()).json(), +(/\/c\/(\d+)\./.exec(r.request().url())?.[1] ?? 0)) }); }
  catch (e) { if (!/disposed|closed|already handled/i.test(String(e))) throw e; }
});
/** a comment said in `d` seconds, whatever it says */
export const brief = (side: any, d: number) => { const c = side.clips[0], n = Math.round(d * 30); return { ...side, dur: d, clips: [{ ...c, d, env: c.env.slice(0, n), shape: c.shape.slice(0, n) }] }; };
export interface Floor { on: boolean; R: number; height: number; clip: number; revealed: boolean; t: number; end: number; u: number; tables: number; people: number; here: number; said: number; by: string | null; playing: boolean; mode: string; line: boolean; band: [number, number] | null; valuetext: string }

export async function enter(page: Page, fx: string, extra = '') {
  await page.goto(`/?record&manual&webgl&data=/fx/${fx}/live/&play=${PLAY}${extra}`);
  await page.waitForFunction(() => (window as unknown as W).__ready === true);
  await page.evaluate(() => (window as unknown as W).__tohn.enter(0));
  await page.waitForFunction(() => (window as unknown as W).__tohn.mode() === 'floor');
  await step(page, 180);                                   // the flight in, through the glass, and the walls drawing back
}
/** until the floor's name has come and gone: it's up in the page's own time, however far the scene has been stepped since,
 *  and no table's sign goes under it */
export const named = (page: Page) => page.waitForTimeout(2700);
export const floor = (page: Page) => call<Floor>(page, 'floor');
export const slider = (page: Page) => page.getByRole('slider', { name: /^Floor timeline/ });
/** where x% of the line is on screen (just above it: on a phone the strip reaches down over the pills) */
export async function at(page: Page, f: number) {
  const track = (await page.locator('#timeline .tl-track').boundingBox())!;
  return { x: track.x + track.width * f, y: track.y - 8 };
}
/** A drag along the line as the device makes one: the mouse on a desktop; on a phone, a finger through the browser's own
 *  touch input (CDP), which takes the path a real one does (touch-action, capture, the pointer events it makes). */
export async function drag(page: Page, from: number, to: number, steps = 12, frames = 3) {
  const a = await at(page, from), b = await at(page, to), touch = !!test.info().project.use.hasTouch;
  const pts = Array.from({ length: steps }, (_, s) => ({ x: a.x + ((b.x - a.x) * (s + 1)) / steps, y: a.y }));
  if (!touch) {
    await page.mouse.move(a.x, a.y - 30); await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    for (const p of pts) { await page.mouse.move(p.x, p.y); if (frames) await step(page, frames); }
    return { up: () => page.mouse.up(), to: async (f: number) => { const c = await at(page, f); await page.mouse.move(c.x, c.y); }, pinch: async () => { throw new Error('a mouse has no second finger'); } };
  }
  const cdp = await page.context().newCDPSession(page);
  const touchAt = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
  // (a first touch on the bare line only raises it: lift, then take hold. On a line that's already up, a touch seeks)
  if (await page.locator('#timeline').getAttribute('data-state') === 'rest') { await touchAt('touchStart', a.x, a.y); await touchAt('touchEnd', a.x, a.y); await page.waitForTimeout(60); }
  await touchAt('touchStart', a.x, a.y);
  for (const p of pts) { await touchAt('touchMove', p.x, p.y); if (frames) await step(page, frames); }
  let last = pts[pts.length - 1];
  return {
    up: () => touchAt('touchEnd', last.x, last.y), to: async (f: number) => { const c = await at(page, f); last = c; await touchAt('touchMove', c.x, c.y); },
    /** a second finger lands on the picture, and both go: the drag is off, as for a pinch */
    pinch: async () => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...last, id: 1 }, { x: 200, y: 300, id: 2 }] }); await page.waitForTimeout(60);
      await touchAt('touchEnd', 0, 0); await page.waitForTimeout(60);
    },
  };
}
/** A press on the floor's map, at (x, z) in the room. */
export async function onMap(page: Page, to: { x: number; z: number }) {
  const map = page.locator('#map'), { R } = await floor(page), phone = !!test.info().project.use.hasTouch;
  await expect(map, 'up: it fades in in the page\'s own time, however far the scene has been stepped').toBeVisible();
  const press = async () => {
    // (which way is up on it is which way you're looking)
    const b = (await map.boundingBox())!, { cam, target } = await call<{ cam: number[]; target: number[] }>(page, 'scene'), yaw = Math.atan2(target[0] - cam[0], target[2] - cam[2]), c = Math.cos(yaw), n = Math.sin(yaw), k = (b.width / 2 - 5) / R;
    const x = b.x + b.width / 2 + (to.z * n - to.x * c) * k, y = b.y + b.height / 2 - (to.x * n + to.z * c) * k;
    if (phone) await page.touchscreen.tap(x, y); else await page.mouse.click(x, y);
    await step(page, 1);
  };
  await press();
  if (phone) { await page.waitForTimeout(500); await step(page, 4); await press(); }   // (a phone's opens big first)
}
/** the room settled on its moment: fades and lamps done easing */
export const settle = (page: Page) => step(page, 75);
/** the room as shown against the room the clock gives for the same moment, from scratch (settled: the lamps too, once
 *  they've finished easing) */
export const same = async (page: Page, why: string, settled = true) => {
  const [live, fresh] = await page.evaluate((s) => { const t = (window as unknown as W).__tohn; return [t.floorHash(false, s), t.floorHash(true, s)] as string[]; }, settled);
  expect(live, why).toBe(fresh);
  return live;
};
/** What's on the screen itself, without the words over it: how many colours, how much of it is just one of them, and how
 *  much is in lamplight (warm: the wood, the lamps, the people; the night outside is blue). (A
 *  room can be all there, lit and talking, and be drawn somewhere nobody sees: only a photograph of the screen tells.) */
export async function look(page: Page) {
  const png = (await page.screenshot({ style: 'body > :not(canvas) { visibility: hidden !important }' })).toString('base64');
  return page.evaluate(async (png) => {
    const img = await createImageBitmap(new Blob([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))], { type: 'image/png' })), c = new OffscreenCanvas(img.width, img.height).getContext('2d')!;
    c.drawImage(img, 0, 0);
    const d = c.getImageData(0, 0, img.width, img.height).data, n = new Map<number, number>();
    let warm = 0;
    for (let i = 0; i < d.length; i += 4) { const k = ((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3); n.set(k, (n.get(k) ?? 0) + 1); if (d[i] > 30 && d[i] > d[i + 2] * 1.3) warm++; }
    return { colours: n.size, most: Math.max(...n.values()) / (d.length / 4), warm: warm / (d.length / 4) };
  }, png);
}
