// The hall as a place: the speaker faces you and nobody is in the way, everyone can be tapped and heard on their own, the
// tables have names on them and can be walked up to, you're never put inside somebody, and none of it is ever waited for.
// The scene's clock stepped by hand, on the 1Password floor (356 people), driven with the real mouse, finger and keys.
import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PLAY, step, call, enter, fixed, named, floor, drag, look, onMap, until, type W } from './room/drive.ts';

type T = Record<string, (...a: any[]) => any>;
interface Other { name: string; far: number; home: number; seated: boolean; company: number }
const FLOOR = JSON.parse(readFileSync(fileURLToPath(new URL('./room/onepassword-floor.json', import.meta.url)), 'utf8')) as { tables: { turns: { id: number; by: string; at?: number; replyTo?: number; v?: unknown }[] }[] };
/** everything someone said on the floor, in the order they said it */
const saidBy = (who: string) => FLOOR.tables.flatMap((t) => t.turns).filter((u) => u.by === who).sort((a, b) => a.at! - b.at!).map((u) => u.id);
/** a real click, or a real tap on a phone */
const press = (page: Page, x: number, y: number) => (test.info().project.use.hasTouch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));

test('in the page\'s own time: the tower, the hall and a table are there on the screen, nothing is built once the door is open, and if a call takes the sound, coming back or the next touch fetches it', async ({ page }) => {
  await page.setViewportSize({ width: 480, height: 270 });  // (a renderer with no GPU, in real time)
  await page.addInitScript(() => {
    const w = window as unknown as Window & { __built: number[]; __late: number; __engines: number; __engine: AudioContext; AudioContext: typeof AudioContext }, P = WebGL2RenderingContext.prototype, link = P.linkProgram, raf = w.requestAnimationFrame.bind(window), Engine = w.AudioContext;
    w.__built = []; w.__late = 0; w.__engines = 0;
    w.AudioContext = class extends Engine { constructor(...a: ConstructorParameters<typeof AudioContext>) { super(...a); w.__engines++; w.__engine = this; } };
    P.linkProgram = function (p) { w.__built.push(performance.now()); return link.call(this, p); };
    w.requestAnimationFrame = (f) => raf((t) => { if (w.__late) setTimeout(() => raf(f), w.__late); else f(t); });
    // (and a phone's browser that has no click for a quick tap at the door: Safari hasn't always, while the phone is busy)
    if (matchMedia('(hover: none)').matches) addEventListener('click', (e) => { if (e.isTrusted && (e.target as Element).id === 'enter') e.stopImmediatePropagation(); }, true);
  });
  let bare = false; page.on('console', (m) => { if (/^render: lite/.test(m.text())) bare = true; });
  const wrong: string[] = []; page.on('pageerror', (e) => wrong.push(e.message));
  await page.goto(`/?debug&webgl&data=/fx/onepassword/live/&play=${PLAY}`);
  // (nobody judges how fast this is until it's told to be late: a machine this slow gives the glow up by itself, and what's
  // built when it goes would be counted with the rest)
  await page.waitForFunction(() => (window as unknown as { __dbg?: T }).__dbg?.pacer);
  await page.evaluate(() => { const w = window as unknown as { __dbg: T; __late: number }; Object.defineProperty(w.__dbg.pacer, 'building', { get: () => !w.__late, set: () => {} }); });
  const built = () => page.evaluate(() => (window as unknown as { __built: number[] }).__built.length);
  await page.waitForFunction(() => { const b = (window as unknown as { __built: number[] }).__built; return b.length > 0 && performance.now() - b[b.length - 1] > 6000; }, undefined, { timeout: 200_000 });
  const made = await built(), dbg = (fn: string, ...a: unknown[]) => page.evaluate(([fn, a]) => (window as unknown as { __dbg: T }).__dbg[fn as string](...(a as unknown[])), [fn, a] as const);
  expect(made, 'the tower, the hall, its people, every finish').toBeGreaterThan(35);
  const mode = (m: string) => page.waitForFunction((m) => (window as unknown as { __dbg: T }).__dbg.mix().mode === m, m, { timeout: 60_000 });
  const seen = async (what: string, indoors = false) => {
    const l = await look(page);
    expect(l.colours, `${what}: a picture`).toBeGreaterThan(120); expect(l.most, `${what}: not one flat colour`).toBeLessThan(0.6);
    if (indoors) expect(l.warm, `${what}: the room itself, in lamplight (the night outside is a picture too)`).toBeGreaterThan(0.1);
  };
  await seen('the tower, behind the door');
  // (the first sound engine takes a browser up to 600 ms, and the knock waited for it: it's had one by now. Not on a phone)
  expect(await page.evaluate(() => [(window as unknown as { __engines: number }).__engines, matchMedia('(hover: none)').matches]), 'sound engines before the knock').toEqual([test.info().project.use.hasTouch ? 0 : 1, !!test.info().project.use.hasTouch]);
  const door = (await page.locator('#enter').boundingBox())!; await press(page, door.x + door.width / 2, door.y + door.height / 2); await page.waitForTimeout(3000);
  const sound = async () => (await dbg('mix') as { ctx: string }).ctx;
  expect(await sound(), 'and the one it plays on, started by the finger that opened the door').toBe('running');
  await seen('the tower');
  // (what a phone does for a call: the sound's gone, and nobody here asked for that)
  const taken = async () => { await page.evaluate(() => (window as unknown as { __engine: AudioContext }).__engine.suspend()); expect(await sound(), 'taken away').toBe('suspended'); }, comeBack = () => page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange', { bubbles: true })); });
  await taken(); await press(page, 240, 60); await expect.poll(sound, { message: 'back with the next touch' }).toBe('running');
  await taken(); await comeBack(); await expect.poll(sound, { message: 'or as you come back from it' }).toBe('running');
  await dbg('enter', 0);
  await mode('floor'); await expect(page.locator('body')).toHaveClass(/floorline/, { timeout: 120_000 });   // (a flight of a few seconds, at a frame a second)
  await page.waitForTimeout(4000);
  await seen('the hall', true);
  await dbg('sit'); await mode('table'); await page.waitForTimeout(4000);
  await seen('a table', true);
  await page.keyboard.press(' '); await expect.poll(sound, { message: 'on hold' }).toBe('suspended');
  await page.evaluate(() => document.body.click()); await comeBack(); await page.waitForTimeout(400); expect(await sound(), 'on hold here, it stays so').toBe('suspended');
  await page.keyboard.press(' '); await expect.poll(sound, { message: 'and on again' }).toBe('running');
  await page.keyboard.press('Escape'); await mode('floor'); await page.waitForTimeout(3000);
  await seen('the hall, on your feet again', true);
  await page.keyboard.press('Escape'); await mode('tower'); await page.waitForTimeout(3000);
  await seen('the tower, from outside again');
  // (nor where the glow is too much for a machine, frame after frame, and goes: it stood still for a third of a second then)
  expect(bare, 'the glow, so far').toBe(false);
  await page.evaluate(() => { (window as unknown as { __late: number }).__late = 60; });
  await expect.poll(() => bare, { message: 'without the glow', timeout: 60_000 }).toBe(true); await page.waitForTimeout(1500);
  await seen('the tower, without the glow');
  expect(await built() - made, 'shaders built after the door').toBe(0);
  expect(wrong, 'nothing went wrong').toEqual([]);
});

/** a page whose frames are held back, whose graphics card says it's still busy, and in how many frames something was drawn */
type Slow = { __held: FrameRequestCallback[] | null; __busy: boolean; __drew: boolean; __drawn: number };
test('the door opens onto the tower, not into the dark: knocked on before there\'s a picture, it says so, and opens once there is', async ({ page }) => {
  await page.setViewportSize({ width: 480, height: 270 });
  // (a machine that's a long time over its first picture: frames don't come at all, and when they do, its graphics card is
  // still at the first. Nothing else opens the door here: it doesn't stay shut for ever, as the next test has it)
  await page.addInitScript(() => {
    const w = window as unknown as Slow, raf = requestAnimationFrame.bind(window), later = setTimeout.bind(window), P = WebGL2RenderingContext.prototype as any, done = P.clientWaitSync;
    w.__held = []; w.__busy = true; w.__drawn = 0;
    for (const k of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) { const draw = P[k]; P[k] = function (...a: unknown[]) { w.__drew = true; return draw.apply(this, a); }; }
    window.requestAnimationFrame = (f) => (w.__held ? w.__held.push(f) : raf(f));
    window.setTimeout = ((f: () => void, ms = 0, ...a: unknown[]) => later(f, ms > 9000 ? 1e9 : ms, ...a)) as typeof setTimeout;
    P.clientWaitSync = function (...a: unknown[]) { return w.__busy ? this.TIMEOUT_EXPIRED : done.apply(this, a); };
  });
  const wrong: string[] = []; page.on('pageerror', (e) => wrong.push(e.message));
  await page.goto(`/?debug&webgl&data=/fx/onepassword/live/&play=${PLAY}`);
  const door = page.locator('#enter'), splash = page.locator('#splash');
  await expect(door).toBeEnabled({ timeout: 60_000 });
  await door.click();
  await expect(door).toHaveText('Waking the tower…');
  await page.waitForTimeout(1500);
  await expect(splash, 'nothing to see yet').toHaveClass(/show/);
  await page.evaluate(() => {
    const w = window as unknown as Slow, held = w.__held!; w.__held = null; for (const f of held) requestAnimationFrame(f);
    const count = () => { if (w.__drew) w.__drawn++; w.__drew = false; requestAnimationFrame(count); }; requestAnimationFrame(count);
  });
  await page.waitForFunction(() => (window as unknown as Slow).__drawn > 8, undefined, { timeout: 60_000 });
  await expect(splash, 'eight pictures asked for, and the first isn\'t done').toHaveClass(/show/);
  await expect(door).toHaveText('Waking the tower…');
  await page.evaluate(() => { (window as unknown as Slow).__busy = false; });
  await expect(splash).toHaveClass(/gone/, { timeout: 60_000 });
  await page.waitForTimeout(1500);
  const l = await look(page);
  expect(l.colours, 'the tower').toBeGreaterThan(120); expect(l.most, 'not one flat colour').toBeLessThan(0.6);
  expect(wrong, 'nothing went wrong').toEqual([]);
});

test('the door doesn\'t stay shut for ever: a graphics card that never says it\'s done', async ({ page }) => {
  await page.setViewportSize({ width: 480, height: 270 });
  await page.addInitScript(() => {
    const later = setTimeout.bind(window);
    window.setTimeout = ((f: () => void, ms = 0, ...a: unknown[]) => later(f, ms > 9000 ? ms / 5 : ms, ...a)) as typeof setTimeout;      // (sooner, here)
    WebGL2RenderingContext.prototype.clientWaitSync = function () { return this.TIMEOUT_EXPIRED; };
  });
  await page.goto(`/?webgl&data=/fx/onepassword/live/&play=${PLAY}`);
  await page.click('#enter');
  await expect(page.locator('#splash')).toHaveClass(/gone/, { timeout: 60_000 });
  await expect(page.locator('body')).not.toHaveClass(/door/);
});

test('a tab opened behind another hasn\'t been waiting: come to it later, and the door still opens onto a picture', async ({ page }) => {
  await page.setViewportSize({ width: 480, height: 270 });
  type Tab = Slow & { __hidden: boolean; __patience: Map<number, () => void> };
  await page.addInitScript(() => {
    const w = window as unknown as Tab, raf = requestAnimationFrame.bind(window), later = setTimeout.bind(window), never = clearTimeout.bind(window);
    let id = 1e6;
    w.__held = []; w.__hidden = true; w.__patience = new Map();
    Object.defineProperty(document, 'hidden', { get: () => w.__hidden });
    window.requestAnimationFrame = (f) => (w.__held ? w.__held.push(f) : raf(f));                              // (a hidden tab gets no frames)
    // (its 15 s of patience, run out by hand; and a graphics card that's never done)
    window.setTimeout = ((f: () => void, ms = 0, ...a: unknown[]) => { if (ms !== 15_000) return later(f, ms, ...a); w.__patience.set(++id, f); return id; }) as typeof setTimeout;
    window.clearTimeout = ((i: number) => { if (!w.__patience.delete(i)) never(i); }) as typeof clearTimeout;
    WebGL2RenderingContext.prototype.clientWaitSync = function () { return this.TIMEOUT_EXPIRED; };
  });
  await page.goto(`/?webgl&data=/fx/onepassword/live/&play=${PLAY}`);
  const door = page.locator('#enter'), splash = page.locator('#splash'), running = () => page.evaluate(() => (window as unknown as Tab).__patience.size);
  await expect(door).toBeEnabled({ timeout: 60_000 });
  expect(await running(), 'its patience, while nobody\'s looking').toBe(0);
  await page.evaluate(() => { const w = window as unknown as Tab, held = w.__held!; w.__hidden = false; w.__held = null; document.dispatchEvent(new Event('visibilitychange')); for (const f of held) requestAnimationFrame(f); });
  expect(await running(), 'and once somebody is').toBe(1);
  await door.click();
  await expect(door).toHaveText('Waking the tower…');
  await page.waitForTimeout(1000);
  await expect(splash, 'nothing to see yet').toHaveClass(/show/);
  await page.evaluate(() => { for (const f of (window as unknown as Tab).__patience.values()) f(); });
  await expect(splash, 'and not for ever').toHaveClass(/gone/);
});

/** the site as it's served: its data at its own address, and how the room plays in the data (what the page itself writes in the
 *  address bar names neither), in a browser with WebGL alone */
async function served(page: Page, query: string) {
  await page.setViewportSize({ width: 480, height: 270 });
  await page.addInitScript(() => { Object.defineProperty(navigator, 'gpu', { value: undefined }); });
  await page.route((u) => u.pathname.startsWith('/live/'), async (route) => {
    const url = route.request().url().replace('/live/', '/fx/n50/live/');
    if (!/head\.json/.test(url)) return route.continue({ url });
    const response = await route.fetch({ url }); await route.fulfill({ response, json: { ...(await response.json()), play: PLAY.split(',') } });
  });
  await page.goto(`/${query}`);
  return { way: page.locator('#enter'), says: page.locator('#splash p') };
}
const takeAway = (page: Page) => page.evaluate(() => { document.querySelector('canvas')!.getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext(); });
test('the device takes the picture away on your way to a table somebody sent you to: once you\'re looking, the page starts over, says why at the door, and leads you there', async ({ page }) => {
  const link = '?story=50700050&table=50700095&t=27m35s', { way, says } = await served(page, link), search = () => new URL(page.url()).search;
  await expect(way).toHaveText('Enter the tower', { timeout: 60_000 }); await way.click();
  await page.waitForFunction(() => document.body.dataset.mode === 'floor', undefined, { timeout: 60_000 });
  type Tab = { __hidden: boolean };
  await page.evaluate(() => { const w = window as unknown as Tab; w.__hidden = true; Object.defineProperty(document, 'hidden', { get: () => w.__hidden }); });
  await takeAway(page); await page.waitForTimeout(1000);
  expect(await page.evaluate(() => (window as unknown as Tab).__hidden), 'nobody\'s looking: the voices would go on').toBe(true);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => { (window as unknown as Tab).__hidden = false; document.dispatchEvent(new Event('visibilitychange')); })]);
  await expect(way).toHaveText('Come back in', { timeout: 60_000 }); await expect(says).toHaveText(/took the picture away/);
  expect(search(), 'where they were going').toBe(link);
  await way.click();
  // (27m35s is pg's, and at no other table does pg say anything)
  await page.waitForFunction(() => document.body.dataset.mode === 'table' && document.querySelector('#subs .who')?.textContent?.startsWith('pg'), undefined, { timeout: 150_000, polling: 100 });
  await page.waitForTimeout(3000);
  const l = await look(page);
  expect(l.colours, 'a picture').toBeGreaterThan(120); expect(l.most, 'not one flat colour').toBeLessThan(0.6); expect(l.warm, 'the room, in lamplight').toBeGreaterThan(0.1);
  await expect.poll(search, { message: 'the address goes on naming where you are' }).toMatch(/^\?story=50700050&table=50700095&t=\w+$/);
  await page.reload();
  await expect(says, 'started over by hand, it\'s a visit like any other').toHaveText(/^The Hacker News front page/); await expect(way).toHaveText('Enter the tower', { timeout: 60_000 });
});

test('...taken away again, it comes back as light as it gets; and a third time it waits to be asked: it never goes round and round by itself', async ({ page }) => {
  const { way, says } = await served(page, '?debug'), light = () => page.evaluate(() => (window as unknown as { __dbg: { pacer: { lite: boolean } } }).__dbg.pacer.lite);
  const again = async (words: string) => { await Promise.all([page.waitForEvent('load'), takeAway(page)]); await expect(way).toHaveText(words, { timeout: 60_000 }); };
  await expect(way).toHaveText('Enter the tower', { timeout: 60_000 });
  await again('Come back in'); expect(await light(), 'the first time, all of it').toBe(false);
  await again('Come back in'); expect(await light(), 'the second').toBe(true);
  await again('Try again'); await expect(says).toHaveText(/keeps taking the picture away/);
  await page.waitForTimeout(3000);
  expect(await page.locator('canvas').count(), 'nothing is asked of the device meanwhile').toBe(0);
  await way.click();
  await expect(way).toHaveText('Come back in', { timeout: 60_000 }); await expect(says).toHaveText(/took the picture away/);
  await way.click(); await expect(page.locator('#splash')).toHaveClass(/gone/, { timeout: 60_000 });
});

test('the graphics process dying for real: the page comes back by itself, and once the browser gives it no picture any more, it asks, in words you can read', async ({ playwright, baseURL }) => {
  test.skip(!!test.info().project.use.hasTouch, 'once will do');
  // (a browser of its own: after this it gives nobody a picture for a while)
  const own = await playwright.chromium.launch(test.info().project.use.launchOptions);
  try {
    const page = await (await own.newContext({ baseURL })).newPage(), cdp = await own.newBrowserCDPSession(), { way, says } = await served(page, '');
    const refused: string[] = []; await page.exposeFunction('__refused', (why: string) => { refused.push(why); });
    await page.addInitScript(() => { addEventListener('webglcontextcreationerror', (e) => (window as unknown as { __refused(why: string): void }).__refused((e as WebGLContextEvent).statusMessage), true); });
    await expect(way).toHaveText('Enter the tower', { timeout: 60_000 });
    const die = () => Promise.all([page.waitForEvent('load'), cdp.send('Browser.crashGpuProcess').catch(() => { /* it's gone before it has answered */ })]);
    await die(); await expect(way, 'the first time').toHaveText('Come back in', { timeout: 60_000 });
    await die(); await expect(way).toHaveText('Try again', { timeout: 60_000 }); await expect(says).toHaveText(/waiting a minute/);
    expect(refused, 'by the browser itself').not.toEqual([]);
    // the words, and what's behind them, as they are on the screen
    const png = (await page.screenshot({ clip: (await says.boundingBox())! })).toString('base64');
    const { back, words } = await page.evaluate(async (png) => {
      const img = await createImageBitmap(new Blob([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))], { type: 'image/png' })), c = new OffscreenCanvas(img.width, img.height).getContext('2d')!; c.drawImage(img, 0, 0);
      const d = c.getImageData(0, 0, img.width, img.height).data, lum: number[] = [], lin = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
      for (let i = 0; i < d.length; i += 4) lum.push(0.2126 * lin(d[i]) + 0.7152 * lin(d[i + 1]) + 0.0722 * lin(d[i + 2])); lum.sort((a, b) => a - b);
      return { back: lum[lum.length >> 1], words: lum[Math.floor(lum.length * 0.99)] };
    }, png);
    expect((words + 0.05) / (back + 0.05), `contrast: words ${words.toFixed(3)}, behind them ${back.toFixed(3)}`).toBeGreaterThan(4.5);
  } finally { await own.close(); }
});

test('there\'s a way in however small the window: half a phone\'s screen, a phone on its side', async ({ page }) => {
  await page.goto(`/?webgl&data=/fx/onepassword/live/&play=${PLAY}`);
  const enter = page.locator('#enter');
  for (const [width, height, all] of [[360, 300, true], [568, 260, true], [400, 200, false]] as const) {
    await page.setViewportSize({ width, height });
    if (!all) await enter.scrollIntoViewIfNeeded();      // (too little room for everything: it can be scrolled to)
    await expect(enter, `${width} by ${height}`).toBeInViewport({ ratio: 1 });
  }
});

test('the floor\'s name comes up as you land, and nothing is written through it: the first words said are under everything, and stay there till they\'re read, the signs till it has gone', async ({ page }) => {
  await page.goto(`/?record&manual&webgl&data=/fx/onepassword/live/&play=${PLAY}&narrate`);
  await page.waitForFunction(() => (window as unknown as W).__ready === true);
  const got = await page.evaluate(async () => {
    const t = (window as unknown as W).__tohn as T, card = document.getElementById('card')!, subs = document.getElementById('subs')!;
    const seen: { at: number; sign: boolean; words: boolean; said: boolean }[] = [], moved: string[] = [];
    let line = '', began = 0, spot = 0;
    t.enter(0);
    for (let n = 0; n < 900 && !card.classList.contains('go'); n++) { t.frame(1 / 30, false); if (n % 5 === 4) await new Promise((r) => setTimeout(r)); }
    for (const a of card.getAnimations()) { a.pause(); a.currentTime = 1000; }                // (where it rests)
    const c = card.getBoundingClientRect(), on = (e: Element) => { const r = e.getBoundingClientRect(); return r.left < c.right && r.right > c.left && r.top < c.bottom && r.bottom > c.top; };
    const came = performance.now(); let still = 0;
    for (let n = 1; n <= 240; n++) {
      // (it's up for as long as its animation is, however little has happened in the hall meanwhile)
      if (n === 45) { still = performance.now() - came; await new Promise((r) => setTimeout(r, 2700 - still)); }
      t.frame(1 / 30, false);
      const at = n / 30, said = subs.classList.contains('show'), now = `${t.saying()?.id} ${subs.textContent} ${t.caption().line}`;
      if (now !== line) { line = now; began = at; } else if (!spot && t.caption().spot && at - began > 1) moved.push(`${at.toFixed(1)} s, ${(at - began).toFixed(1)} s into it`);
      spot = t.caption().spot;
      if (n % 3) continue;
      await new Promise((r) => setTimeout(r));
      seen.push({ at, sign: [...document.querySelectorAll('#labels .tlabel.on')].some(on), words: said && on(subs), said });
    }
    return { name: card.textContent, tall: c.height, seen, moved, still };
  });
  expect(got.name).toContain('1Password'); expect(got.tall).toBeGreaterThan(40);
  expect(got.still, 'looked at while it was up').toBeLessThan(2400);
  const up = got.seen.filter((s) => s.at < 1.45), gone = got.seen.filter((s) => s.at > 1.5);
  expect(up.some((s) => s.said), 'somebody is talking already').toBe(true);
  expect(up.filter((s) => s.sign || s.words)).toEqual([]);
  expect(gone.some((s) => s.sign || s.words), 'that\'s where they go, now and then, once it isn\'t').toBe(true);
  expect(got.moved, 'a line that changed places while it was being read').toEqual([]);
});

test('quicker than the shaders: straight in through the door and onto a floor, they\'re built one at a time between frames, and it\'s all there', async ({ page }) => {
  await page.setViewportSize({ width: 480, height: 270 });
  // which frame each shader is built in (built as they came into view, eight of them held one frame up). Frames are slow to
  // come for as long as there's something to build: whoever goes in is quicker than that on any machine, and three.js
  // doesn't wait longer than a tenth of a second for one (four shaders went between two of them)
  await page.addInitScript(() => {
    const w = window as unknown as Window & { __links: number[]; __frame: number; __dbg?: T }, P = WebGL2RenderingContext.prototype, link = P.linkProgram;
    const raf = w.requestAnimationFrame.bind(window);
    w.__links = []; w.__frame = 0;
    w.requestAnimationFrame = (f) => raf((t) => { if (w.__dbg?.backstage()) setTimeout(() => raf(f), 800); else f(t); });
    const loop = () => { w.__frame++; requestAnimationFrame(loop); }; requestAnimationFrame(loop);
    P.linkProgram = function (p) { w.__links.push(w.__frame); return link.call(this, p); };
  });
  const wrong: string[] = []; page.on('pageerror', (e) => wrong.push(e.message));
  await page.goto(`/?debug&webgl&data=/fx/onepassword/live/&play=${PLAY}`);
  type Dbg = { __dbg: T; __links: number[]; __frame: number };
  // (the tower is up, and indoors has only been begun)
  await page.waitForFunction(() => (window as unknown as Dbg).__dbg.backstage() > 0, undefined, { timeout: 200_000 });
  await page.click('#enter'); await expect(page.locator('#splash')).toHaveClass(/gone/);
  const [left, from] = await page.evaluate(() => { const w = window as unknown as Dbg; w.__dbg.enter(0); return [w.__dbg.backstage() as number, w.__frame]; });
  expect(left, 'indoors isn\'t ready yet').toBeGreaterThan(3);
  await page.waitForFunction(() => (window as unknown as Dbg).__dbg.backstage() === 0, undefined, { timeout: 120_000 });
  await expect(page.locator('body')).toHaveClass(/floorline/, { timeout: 60_000 });
  await page.waitForTimeout(4000);
  const each = await page.evaluate((from) => { const n = new Map<number, number>(); for (const f of (window as unknown as Dbg).__links) if (f >= from) n.set(f, (n.get(f) ?? 0) + 1); return [...n.values()]; }, from);
  expect(each.length, 'it was being built meanwhile').toBeGreaterThan(3);
  expect(Math.max(...each), 'shaders built in one frame').toBeLessThanOrEqual(2);
  expect((await look(page)).warm, 'the hall itself, in lamplight').toBeGreaterThan(0.1);
  expect(wrong, 'nothing went wrong').toEqual([]);
});

test('hearing one person: everything they said, in the order they said it, at whichever tables; then everyone again, from there', async ({ page }) => {
  await enter(page, 'onepassword', '&narrate&t=1h');
  const who = 'aavci', theirs = saidBy(who);
  expect(theirs.length).toBeGreaterThan(3);
  await call(page, 'profile', who);
  await page.getByRole('button', { name: `Hear all ${theirs.length} comments` }).click();
  await step(page, 4);
  const bar = page.locator('#ftitle');
  await expect(bar).toHaveText(new RegExp(`Only\\s+${who}\\s+1 of ${theirs.length}`));
  expect(await call(page, 'hearing')).toMatchObject({ name: who, marks: theirs.length });
  // (the line's own card, for whoever can't see it: which of theirs this is)
  const heard: { id: number; by: string; table: number; faceless: number }[] = [];
  let steps = 0;
  while ((await call(page, 'hearing')) && steps++ < 700) {
    const sp = await call<{ id: number; by: string; table: number; at: object | null } | null>(page, 'floorSpeaking');
    if (sp && sp.id !== heard.at(-1)?.id) { heard.push({ ...sp, faceless: 0 }); await expect(bar).toContainText(`${heard.length} of ${theirs.length}`); }
    if (sp && !sp.at) heard.at(-1)!.faceless += 6 / 30;
    await step(page, 6);
  }
  expect(heard.map((h) => h.id), 'theirs, all of them, in order, and nobody else\'s').toEqual(theirs);
  expect(new Set(heard.map((h) => h.table)).size, 'at more than one table').toBeGreaterThan(1);
  for (const h of heard) expect(h.faceless, `said at table ${h.table}: seconds of it with nobody there saying it`).toBeLessThan(1);
  // everyone again: the floor's own title, and the next voice is the comment written next
  await expect(bar).toContainText('1Password');
  const all = await call<{ id: number }[]>(page, 'floorComments'), next = all[all.findIndex((c) => c.id === theirs.at(-1)) + 1].id;
  await expect.poll(async () => { await step(page, 6); return (await call<{ id: number } | null>(page, 'floorSpeaking'))?.id; }).toBe(next);
});

test('hearing one person who has a chair at one of the tables they talk at: the camera goes to where they\'ll say it, not back to the chair; and across the hall to whoever is next, without losing sight of them', async ({ page }) => {
  await enter(page, 'onepassword', '&narrate&t=1h');
  await call(page, 'profile', 'thom'); await page.getByRole('button', { name: /^Hear all \d+ comments/ }).click();
  const heard = await page.evaluate(async () => {
    const t = (window as unknown as { __tohn: T }).__tohn, out: { by: string; table: number; said: number; unseen: number; quiet: number }[] = [], y = t.towerDebug().roomY;
    let quiet = 0;
    for (let n = 0, id = 0; n < 240 * 30 && (out.at(-1)?.by ?? 'thom') === 'thom' || t.floorSpeaking()?.id === id; n++) {
      t.frame(1 / 30, false); if (n % 10 === 9) await new Promise((r) => setTimeout(r, 4));
      const s = t.floorSpeaking();
      if (!s) { quiet += 1 / 30; continue; }
      if (s.id !== id) { id = s.id; out.push({ by: s.by, table: s.table, said: 0, unseen: 0, quiet }); }
      quiet = 0;
      const l = out.at(-1)!, h = t.heads().find((h: { name: string }) => h.name === s.by), at = h && t.project(h.x, h.y - y, h.z);
      l.said += 1 / 30; if (!at || at.x < 0 || at.x > innerWidth || at.y < 0 || at.y > innerHeight) l.unseen += 1 / 30;
    }
    return out;
  });
  const next = heard.pop()!, hops = heard.map((h, i) => ({ ...h, last: heard[i - 1] })).filter((h) => h.last && h.table !== h.last.table);
  expect(hops.length, 'times they were next heard at another table').toBeGreaterThan(1);
  // (after no more than a word or two at the last table, the camera was still on its way to that: they were 1.2 s into this)
  expect(Math.min(...hops.map((h) => h.last.said)), 'seconds they had spoken for, at the least, when the camera set off again').toBeLessThan(3);
  for (const h of hops) expect(h.unseen, `at table ${h.table}: seconds of ${h.said.toFixed(0)} with them out of the picture`).toBeLessThan(0.3);
  // (and the voice waits no longer than that takes: the hall isn't left quiet for it)
  for (const h of hops) expect(h.quiet, `at table ${h.table}: seconds nobody spoke before it, after ${h.last.said.toFixed(1)} s of talk`).toBeLessThan(h.last.said > 5 ? 2 : 3.2);
  // (everyone again. They could be seen from here, 28 m off, and half way over the camera was looking at the floor under it)
  expect(next.by).not.toBe('thom'); expect(next.table).not.toBe(heard.at(-1)!.table); expect(next.said).toBeGreaterThan(3);
  expect(next.unseen, `${next.by}, across the hall: seconds of ${next.said.toFixed(0)} out of the picture`).toBeLessThan(0.3);
});

test('hearing one person, a hand on the line lands on what they said; Esc, or Everyone, gives the floor back; from a table it stands you up first', async ({ page }) => {
  await enter(page, 'onepassword', '&narrate&t=1h');
  const who = 'commandersaki', theirs = saidBy(who), comments = await call<{ id: number; at: number }[]>(page, 'floorComments');
  await call(page, 'sit'); await step(page, 60);
  expect((await floor(page)).mode).toBe('table');
  await call(page, 'profile', who);
  await page.getByRole('button', { name: `Hear all ${theirs.length} comments` }).click();
  await step(page, 60);
  expect((await floor(page)).mode, 'on your feet').toBe('floor');
  expect(await call(page, 'hearing')).toMatchObject({ name: who });
  for (const f of [0.55, 0.98, 0.02]) {
    const d = await drag(page, 0.5, f, 6, 2);
    await d.up(); await page.waitForTimeout(250); await step(page, 12);
    const t = await call<number>(page, 'floorT', f), g = await floor(page), id = comments[g.said].id;
    expect(theirs, `let go at ${f}`).toContain(id);
    // the nearest of theirs along the line (where it's drawn, not by the hour)
    const u = await Promise.all(theirs.map((x) => call<number>(page, 'floorU', comments.find((c) => c.id === x)!.at))), off = u.map((x) => Math.abs(x - f)), said = u[theirs.indexOf(id)];
    expect(Math.abs(said - f), `${t} s: the nearest of theirs`).toBeLessThan(Math.min(...off) + 0.02);
  }
  await expect(page.locator('#back')).toHaveText('Everyone');
  await expect(page.locator('#back')).toHaveAccessibleName('Hear everyone again');
  await page.locator('#back').click(); await step(page, 4);
  expect(await call(page, 'hearing'), 'everyone').toBeNull();
  expect((await floor(page)).mode, 'and still on the floor').toBe('floor');
  await expect(page.locator('#back')).toHaveText('Back');
  await call(page, 'profile', who);
  await page.getByRole('button', { name: `Hear all ${theirs.length} comments` }).click(); await step(page, 4);
  await page.keyboard.press('Escape'); await step(page, 4);
  expect(await call(page, 'hearing')).toBeNull();
  expect((await floor(page)).mode).toBe('floor');
});

test('a table can be tapped: you walk up to it; its people have their names in front of them, and a name can be tapped to meet them; tapped again, you sit down', async ({ page }) => {
  await enter(page, 'onepassword', '&t=2h');
  type Card = { name: string; table: number; x: number; z: number; want: boolean };
  const tables = await call<{ k: number; x: number; z: number }[]>(page, 'tables'), vp = page.viewportSize()!;
  /** a point of the room, if it can be pressed: on the screen, nothing of the page over it, and that's what is there */
  const reach = async (x: number, y: number, z: number, is: (u: { kind: string; on: string | number }) => boolean) => {
    const p = await call<{ x: number; y: number } | null>(page, 'project', x, y, z);
    if (!p || p.x < 12 || p.y < 70 || p.x > vp.width - 12 || p.y > vp.height - 100) return null;
    return (await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.tagName, [p.x, p.y])) === 'CANVAS' && is(await call(page, 'under', p.x, p.y)) ? p : null;
  };
  const walked = async () => { for (let k = 0; k < 60; k++) { await step(page, 10); if (k > 2 && !(await call<{ walking: boolean }>(page, 'where')).walking && !(await call<{ busy: boolean }>(page, 'floorView')).busy) return; } };
  const company = (await call<{ k: number; who: number }[]>(page, 'chatter')).filter((c) => c.who >= 0).map((c) => c.k);
  // a table in conversation, tapped on its top: you go and stand beside it, in its lane
  let k = -1;
  for (const t of tables.filter((t) => company.includes(t.k))) {
    const p = await reach(t.x, 0.765, t.z, (u) => u.kind === 'table' && u.on === t.k);
    if (p) { k = t.k; await press(page, p.x, p.y); break; }
  }
  expect(k, 'a table in view').toBeGreaterThanOrEqual(0);
  await walked();
  const at = await call<{ x: number; z: number }>(page, 'where'), t = tables[k];
  expect(Math.hypot(at.x - t.x, at.z - t.z), `beside table ${k}`).toBeLessThan(3);
  await call(page, 'lookAt', t.x, t.z); await step(page, 40);
  // the names out: people in the room, each at their own table, close enough to read
  const cards = (await call<Card[]>(page, 'cards')).filter((c) => c.want), cam = (await call<{ cam: [number, number] }>(page, 'floorView')).cam, here = new Set((await call<{ name: string }[]>(page, 'heads')).map((h) => h.name));
  expect(cards.filter((c) => c.table === k).length, 'this table\'s people').toBeGreaterThan(1);
  for (const c of cards) {
    expect(here.has(c.name), `${c.name} is in the room`).toBe(true);
    expect((await call<{ home: number }>(page, 'floorPlace', c.name)).home, `${c.name}'s own table`).toBe(c.table);
    expect(Math.hypot(c.x - cam[0], c.z - cam[1]), `${c.name}'s card is near enough to read`).toBeLessThan(8.5);
  }
  // one of them, tapped: that's who you meet
  let who = '';
  for (const c of cards) { const p = await reach(c.x, 0.81, c.z, (u) => u.on === c.name); if (p) { who = c.name; await press(page, p.x, p.y); break; } }
  expect(who, 'a card in plain view').not.toBe('');
  await expect(page.locator('#profile h2')).toHaveText(who);
  await page.locator('#profile .x').click();
  // (the moment the floor opened, they weren't here to have one)
  await call(page, 'floorAt', 0); await step(page, 20);
  expect((await call<Card[]>(page, 'cards')).filter((c) => c.want && cards.some((o) => o.name === c.name)).map((c) => c.name)).toEqual([]);
  await call(page, 'floorAt', 7200); await step(page, 40);
  // the table again: you sit down at it
  const top = await reach(t.x, 0.765, t.z, (u) => u.kind === 'table' && u.on === k);
  expect(top, 'its top in view').not.toBeNull();
  await press(page, top!.x, top!.y); await step(page, 40);
  expect((await floor(page)).mode, 'sat down').toBe('table');
  expect((await call<{ table: { pos: number[] } }>(page, 'scene')).table.pos[0]).toBeCloseTo(t.x, 1);
});

test('a finger presses a button by leaving it: though the browser keeps the click to itself (Safari does, when something else comes into view meanwhile), with a thumb on the walking stick, and though the words on it change under the finger; dragged across one, it presses nothing', async ({ page }) => {
  test.skip(!test.info().project.use.hasTouch, 'fingers');
  await page.addInitScript(() => {
    const w = window as unknown as { __clicks: number; __pressed: string[] }; w.__clicks = 0; w.__pressed = [];
    addEventListener('click', (e) => { const on = (e.target as Element).closest('button, #map'); if (!e.isTrusted) { w.__pressed.push(on?.className ?? '?'); return; } e.stopImmediatePropagation(); if (on) w.__clicks++; }, true);
  });
  await enter(page, 'onepassword', '&t=2h');
  const cdp = await page.context().newCDPSession(page), map = page.locator('#map'), m = (await map.boundingBox())!, at = { x: m.x + m.width / 2, y: m.y + m.height / 2 };
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...touchPoints: { x: number; y: number; id: number }[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  const you = async () => (await call<{ x: number; z: number }>(page, 'where'));
  // the thumb lands on the floor and pushes; the other hand presses the map
  await touch('touchStart', { x: 90, y: 560, id: 1 }); await touch('touchMove', { x: 90, y: 515, id: 1 }); await step(page, 10);
  const from = await you();
  await touch('touchStart', { x: 90, y: 515, id: 1 }, { ...at, id: 2 }); await step(page, 15);
  const to = await you(); expect(Math.hypot(to.x - from.x, to.z - from.z), 'walking on').toBeGreaterThan(0.3);
  await touch('touchEnd'); await expect(map, 'and the map is open').toHaveClass(/big/);
  await page.touchscreen.tap(20, 300); await expect(map, 'pressed outside, it shuts').not.toHaveClass(/big/);
  await touch('touchStart', { ...at, id: 3 }); await touch('touchMove', { x: at.x - 50, y: at.y, id: 3 }); await touch('touchEnd'); await page.waitForTimeout(300);
  await expect(map, 'a finger that slid off it').not.toHaveClass(/big/);
  // (the browser takes a finger that slides for its own, unless there's another)
  const thumb = { x: 90, y: 560, id: 4 };
  await touch('touchStart', thumb); await touch('touchStart', thumb, { ...at, id: 5 }); await touch('touchMove', thumb, { x: at.x - 50, y: at.y, id: 5 }); await touch('touchEnd'); await page.waitForTimeout(300);
  await expect(map, 'nor a second one').not.toHaveClass(/big/);
  // a sign, whose words are written again when somebody speaks there: pressed once, by the finger that was on it, and never by a later one
  await named(page); let sign: { x: number; y: number } | undefined;
  for (let a = 0; a < 6.3 && !sign; a += 0.3) {
    await page.evaluate((a) => { const t = (window as unknown as { __tohn: T }).__tohn, w = t.where(); t.lookAt(w.x + Math.sin(a), w.z + Math.cos(a)); }, a); await step(page, 4);
    sign = await page.evaluate(() => [...document.querySelectorAll('.tlabel.on .gist')].map((words) => { const r = words.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2; return { x, y, on: words.contains(document.elementFromPoint(x, y)) }; }).find((s) => s.on));
  }
  expect(sign, 'a table\'s sign').toBeDefined();
  const pressed = () => page.evaluate(() => (window as unknown as { __pressed: string[] }).__pressed.splice(0)); await pressed();
  await touch('touchStart', { x: sign!.x, y: sign!.y, id: 6 }); await page.evaluate(() => { for (const l of document.querySelectorAll('.tlabel')) l.innerHTML = String(l.innerHTML); }); await touch('touchEnd');
  expect(await pressed(), 'the sign').toEqual([expect.stringContaining('tlabel')]);
  await page.evaluate(() => { document.getElementById('labels')!.style.display = 'none'; }); await touch('touchStart', { x: sign!.x, y: sign!.y, id: 6 }); await touch('touchEnd'); await page.waitForTimeout(300);
  expect(await pressed(), 'nothing\'s there any more').toEqual([]);
  const back = (await page.locator('#back').boundingBox())!; await page.touchscreen.tap(back.x + back.width / 2, back.y + back.height / 2);
  await expect.poll(() => call(page, 'mode'), { message: 'a button, once' }).toBe('tower');
  expect(await page.evaluate(() => (window as unknown as { __clicks: number }).__clicks), 'and where the browser does send its own click, it isn\'t a second').toBe(0);
});

test('a finger held down is never taken for one picking out words, but for what\'s there to be read at leisure', async ({ page }) => {
  await enter(page, 'onepassword', '&narrate&t=1h');
  // (an iPhone turned the page blue: the map, then all of it. Chromium's emulated finger picks out nothing, so this asks the styles)
  const picks = await page.evaluate(() => Object.fromEntries(['canvas', '#map', '#floorbar', '#labels .tlabel', '#subs', '#hint', '#sitdown', '#leave', '#code', '#profile'].map((s) => [s, getComputedStyle(document.querySelector(s)!).userSelect])));
  expect(picks).toEqual({ canvas: 'none', '#map': 'none', '#floorbar': 'none', '#labels .tlabel': 'none', '#subs': 'none', '#hint': 'none', '#sitdown': 'none', '#leave': 'none', '#code': 'text', '#profile': 'text' });
});

test('while the camera follows the conversation, the first press is yours: a drag has the view at once and comes down to your feet without a jump, a tap is set down where it was, someone tapped is met, and the table being heard can be sat at', async ({ page }) => {
  const touch = !!test.info().project.use.hasTouch;
  const over = async () => { await enter(page, 'onepassword', '&t=2h'); expect(await call(page, 'floorView')).toMatchObject({ following: true, busy: false }); };
  /** the furthest the camera goes in one sixtieth of a second from here on, and how high it ends up */
  const glide = (n: number) => page.evaluate((n) => {
    const t = (window as unknown as { __tohn: T }).__tohn; let was = t.scene().cam, most = 0;
    for (let k = 0; k < n; k++) { t.frame(1 / 60, false); const c = t.scene().cam; most = Math.max(most, Math.hypot(c[0] - was[0], c[1] - was[1], c[2] - was[2])); was = c; }
    return { most, up: was[1] - t.towerDebug().roomY };
  }, n);
  // a drag across the room
  await over();
  const y0 = (await call<{ cam: number[] }>(page, 'scene')).cam[1] - (await call<{ roomY: number }>(page, 'towerDebug')).roomY, vp = page.viewportSize()!;
  expect(y0, 'up over the hall').toBeGreaterThan(4);
  const x = vp.width * 0.7, y = vp.height * 0.55;
  if (touch) {
    const cdp = await page.context().newCDPSession(page), at = (type: string, x?: number) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y, id: 1 }] } as never);
    await at('touchStart', x); await at('touchMove', x - 20); await at('touchMove', x - 90); await at('touchEnd');
  } else { await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x - 20, y); await page.mouse.move(x - 90, y); await page.mouse.up(); }
  const yaw = (await call<{ yaw: number }>(page, 'where')).yaw;
  const g = await glide(150);
  expect(await call(page, 'floorView'), 'it is yours').toMatchObject({ following: false });
  expect(g.up, 'on your feet').toBeCloseTo(1.5, 1); expect(g.most, 'and no jump on the way').toBeLessThan(0.3);
  expect((await call<{ yaw: number }>(page, 'where')).yaw, 'looking where the drag left you').toBeCloseTo(yaw, 2);
  // a tap on bare floor: set down there
  await over();
  let bare: { x: number; y: number } | null = null;
  for (const [fx, fy] of [[0.5, 0.75], [0.6, 0.7], [0.4, 0.72], [0.66, 0.6], [0.35, 0.62], [0.52, 0.82], [0.3, 0.8]]) {
    const p = { x: vp.width * fx, y: vp.height * fy };
    if (!bare && (await call<{ kind: string | null }>(page, 'under', p.x, p.y)).kind === null && (await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.tagName, [p.x, p.y])) === 'CANVAS') bare = p;
  }
  expect(bare, 'some bare floor').not.toBeNull();
  const from = (await call<{ cam: [number, number] }>(page, 'floorView')).cam;
  await press(page, bare!.x, bare!.y);
  const down = await glide(240), to = (await call<{ cam: [number, number] }>(page, 'floorView')).cam;
  expect(down.up).toBeCloseTo(1.5, 1); expect(down.most).toBeLessThan(0.6);
  expect(Math.hypot(to[0] - from[0], to[1] - from[1]), 'you went somewhere').toBeGreaterThan(0.8);
  // someone, tapped: their card, and the camera is still following
  await over();
  let met = '';
  for (const h of await call<{ name: string; x: number; y: number; z: number }[]>(page, 'heads')) {
    const p = await call<{ x: number; y: number } | null>(page, 'project', h.x, h.y - (await call<{ roomY: number }>(page, 'towerDebug')).roomY, h.z);
    if (!p || p.x < 12 || p.y < 90 || p.x > vp.width - 12 || p.y > vp.height - 170) continue;
    if ((await call<{ on: unknown }>(page, 'under', p.x, p.y)).on !== h.name || (await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.tagName, [p.x, p.y])) !== 'CANVAS') continue;
    met = h.name; await press(page, p.x, p.y); break;
  }
  await expect(page.locator('#profile h2')).toHaveText(met);
  expect(await call(page, 'floorView')).toMatchObject({ following: true });
  // the camera at a table, for whoever speaks there: a seat is offered, and E (or the button) takes it
  await enter(page, 'onepassword', '&narrate&t=1h');
  const seat = page.locator('#sitdown');
  await expect.poll(async () => { await step(page, 10); return (await seat.getAttribute('class'))?.includes('show'); }).toBe(true);
  expect(await call(page, 'floorView')).toMatchObject({ following: true });
  await expect(seat).toHaveText(/^(Sit down here|Join \S+)/);
  const heard = (await call<{ table: number }>(page, 'floorSpeaking')).table, tables = await call<{ x: number; z: number }[]>(page, 'tables');
  if (touch) await seat.tap(); else await page.keyboard.press('e');
  await step(page, 30);
  expect((await floor(page)).mode).toBe('table');
  expect((await call<{ table: { pos: number[] } }>(page, 'scene')).table.pos[0], 'at the table being heard').toBeCloseTo(tables[heard].x, 1);
});

test('someone\'s card has a photo of them, taken where they are, and taking it changes nothing in the room; whoever isn\'t there has a drawing', async ({ page }) => {
  await enter(page, 'onepassword', '&t=2h');
  const pixels = () => page.evaluate(() => new Promise<string>((r) => requestAnimationFrame(() => { (window as unknown as { __tohn: T }).__tohn.frame(0, true); r(document.querySelector('canvas')!.toDataURL()); })));
  await pixels();
  const before = await pixels();
  expect(before.length, 'a picture of a room, not a blank').toBeGreaterThan(50_000);
  // (which way everybody's head is: a photo turned those its lens saw a frame or two further round, and now and then one of
  // them was far off in the room's picture too)
  const heads = async () => new Map((await call<{ name: string; as: string; way: number }[]>(page, 'everybody')).map((p) => [`${p.name}, ${p.as}`, p.way])), way = await heads();
  const here = await call<{ name: string }[]>(page, 'heads'), shots: string[] = [], two = [here[3].name, here[here.length - 5].name];
  for (const who of two) {
    await call(page, 'profile', who);
    const photo = page.locator('#profile .ava canvas');
    await expect(photo).toBeVisible();
    // a face in the light (the middle of it): neither black, nor blown out, nor one flat colour
    const [mean, spread, url] = await photo.evaluate((c: HTMLCanvasElement) => {
      const d = c.getContext('2d')!.getImageData(c.width * 0.3, c.height * 0.3, c.width * 0.4, c.height * 0.4).data, n = d.length / 4;
      let sum = 0, sq = 0;
      for (let i = 0; i < d.length; i += 4) { const v = (d[i] + d[i + 1] + d[i + 2]) / 3; sum += v; sq += v * v; }
      return [sum / n, Math.sqrt(sq / n - (sum / n) ** 2), c.toDataURL()] as const;
    });
    expect(mean, `${who}: exposed`).toBeGreaterThan(40); expect(mean).toBeLessThan(215);
    expect(spread, `${who}: a picture of something`).toBeGreaterThan(20);
    shots.push(url);
    await page.locator('#profile .x').click();
  }
  expect(shots[0], 'two people, two pictures').not.toBe(shots[1]);
  expect(await pixels(), 'the room, to the pixel, as it was').toBe(before);
  expect(way.size).toBeGreaterThan(50);
  expect([...(await heads())].filter(([who, to]) => to !== way.get(who) && !two.some((n) => who.startsWith(`${n}, `))).map(([who]) => who), 'whose head it turned').toEqual([]);
  const all = await call<{ by: string }[]>(page, 'floorComments'), gone = all.map((c) => c.by).find((n) => !here.some((h) => h.name === n))!;
  await call(page, 'profile', gone);
  await expect(page.locator('#profile h2')).toHaveText(gone);
  await expect(page.locator('#profile svg').first()).toBeVisible();
  await expect(page.locator('#profile .ava canvas')).toHaveCount(0);
});

/** How much of the photo on the card that's open is the whites of somebody's eyes (pixels). There are few or none on the
 *  side of a head, or on the back of the one in between; behind glasses, looking aside, in the darkest corner of the hall,
 *  33 were the fewest in a thousand good photos. */
const EYES = 28;
const whites = (page: Page) => page.locator('#profile .ava canvas').evaluate((c: HTMLCanvasElement) => {
  const d = c.getContext('2d')!.getImageData(c.width * 0.24, c.height * 0.34, c.width * 0.56, c.height * 0.18).data;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) { const hi = Math.max(d[i], d[i + 1], d[i + 2]), lo = Math.min(d[i], d[i + 1], d[i + 2]); if (lo > 125 && hi - lo < 45) n++; }
  return n;
});

test('a photo is of someone\'s own face, eyes open: while a gasp turns every head, and with people standing in front of them', async ({ page }) => {
  await enter(page, 'onepassword', '&narrate&t=3h&force=angry');
  const gasp = await until(page, 'a gasp', (t) => { const [x, z, at, kind] = t.audienceState().react; return kind === 3 && t.clock() - at > 0 && t.clock() - at < 1 ? { x, z, at } : null; });
  // whoever has company, at a table other than the one being heard
  const others = await page.evaluate(({ x, z }) => {
    const t = (window as unknown as { __tohn: T }).__tohn, all: Other[] = t.heads().map((h: { name: string; x: number; z: number }) => ({ name: h.name, ...t.floorPlace(h.name), far: Math.hypot(h.x - x, h.z - z) }));
    for (const p of all) p.company = all.filter((q) => q.home === p.home).length;
    return all.filter((p) => p.far > 4 && p.far < 12 && p.company > 1).sort((a, b) => a.far - b.far);
  }, gasp);
  const unseen: string[] = [];
  const take = async (name: string, when: string) => {
    await call(page, 'profile', name);
    await expect(page.locator('#profile .ava canvas')).toBeVisible();
    if (await whites(page) < EYES) unseen.push(`${name}, ${when}`);
    await page.locator('#profile .x').click();
  };
  // their heads leave their own talk for the floor's speaker as it reaches them
  const reached = others.slice(0, 16), standing = others.filter((p) => !p.seated && p.company > 8);
  expect(reached.length).toBe(16); expect(standing.length).toBeGreaterThan(8);
  for (const { name, far } of reached) { await until(page, 'the gasp reaches them', (t, at) => t.clock() > at, gasp.at + far / 4 + 0.7); await take(name, 'as the gasp reaches them'); }
  await step(page, 120);
  for (const { name } of standing.slice(0, 14)) await take(name, 'in a crowd');
  expect(unseen, 'photos without a pair of eyes in them').toEqual([]);
});

test('whoever leans right back from the lens is still in their own photo', async ({ page }) => {
  await enter(page, 'onepassword', '&narrate&t=3h');
  // (somebody on their feet: there's more of them to lean)
  const who = await until(page, 'somebody standing, acting', (t) => { const on = new Set(t.acting().map((a: { name: string }) => a.name)); return t.scene().people.find((p: { name: string; seated: boolean; stand: number }) => on.has(p.name) && (!p.seated || p.stand > 0.95))?.name as string | undefined; });
  for (const lean of [0, -1]) {
    await page.evaluate(([who, lean]) => { const t = (window as unknown as { __tohn: T }).__tohn; t.look(who).expr.lean = lean; t.frame(1 / 60, false); t.profile(who); }, [who, lean] as const);
    await expect(page.locator('#profile .ava canvas')).toBeVisible();
    expect(await whites(page), `${who}, leaning ${lean ? 'back' : 'neither way'}: their eyes`).toBeGreaterThan(EYES);
    await page.locator('#profile .x').click();
  }
});

test('no table\'s sign lies across the hint that says how to get about, in a window so small that it\'s up there with them', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 360 });
  await enter(page, 'onepassword', '&narrate&t=1h'); await named(page);
  await until(page, 'the hint', () => document.getElementById('hint')!.textContent, null, 20);
  const got = await page.evaluate(async () => {
    const t = (window as unknown as { __tohn: T }).__tohn, hint = document.getElementById('hint')!, words = document.createRange(), got = { hinted: 0, signs: 0, across: 0 };
    for (let n = 0; n < 40 * 30 && got.hinted < 240; n++) {
      t.frame(1 / 30, false); if (n % 6 === 5) await new Promise((r) => setTimeout(r, 4));
      if (n % 3 || !hint.textContent) continue;
      words.selectNodeContents(hint); const h = words.getBoundingClientRect(); got.hinted++;
      for (const e of document.querySelectorAll('#labels .tlabel.on')) { const b = e.getBoundingClientRect(); got.signs++; if (b.left < h.right && b.right > h.left && b.top < h.bottom && b.bottom > h.top) got.across++; }
    }
    return got;
  });
  expect(got.hinted, 'moments with the hint up').toBeGreaterThan(60); expect(got.signs, 'signs up in them').toBeGreaterThan(60);
  expect(got.across, 'signs across it').toBe(0);
});

test('no table\'s sign lies across the map, whichever way you look', async ({ page }) => {
  await enter(page, 'onepassword', '&t=2h'); await named(page);
  let up = 0, waited = 0;
  for (const k of [1, 0]) {
    await call(page, 'goTo', k); await step(page, 150);
    for (let a = 0; a < 24; a++) {
      await page.evaluate((a) => { const t = (window as unknown as { __tohn: T }).__tohn, w = t.where(); t.lookAt(w.x + Math.sin(a), w.z + Math.cos(a)); }, (a / 24) * Math.PI * 2);
      await step(page, 4);
      const r = await page.evaluate(() => {
        const t = (window as unknown as { __tohn: T }).__tohn, w = t.where(), m = document.getElementById('map')!.getBoundingClientRect();
        const signs = [...document.querySelectorAll('.tlabel.on')].map((e) => ({ b: e.getBoundingClientRect(), says: e.textContent }));
        const under = t.tables().filter((s: { x: number; z: number }) => Math.hypot(s.x - w.x, s.z - w.z) < 11).map((s: { x: number; z: number }) => t.project(s.x, 2.08, s.z))
          .filter((p: { x: number; y: number } | null) => p && p.x > m.left + 10 && p.x < m.right - 10 && p.y > m.top + 10 && p.y < m.bottom);
        return { up: signs.length, under: under.length, over: signs.filter(({ b }) => Math.min(b.right, m.right) - Math.max(b.left, m.left) > 1 && Math.min(b.bottom, m.bottom) - Math.max(b.top, m.top) > 1).map((s) => s.says) };
      });
      expect(r.over, `looking ${a * 15}° at table ${k}`).toEqual([]);
      up += r.up; waited += r.under;
    }
  }
  expect(up, 'signs there were').toBeGreaterThan(20);
  if (!test.info().project.use.hasTouch) expect(waited, 'and tables right behind the map (a phone held upright has none that high)').toBeGreaterThan(0);
});

test('the screen turned and turned back while you sit: when you stand up, no table\'s sign is up under the title', async ({ page }) => {
  await enter(page, 'onepassword', '&t=2h'); await named(page); await step(page, 30);
  const { width, height } = page.viewportSize()!;
  await call(page, 'sit'); await step(page, 30);
  for (const size of [{ width: height, height: width }, { width, height }]) { await page.setViewportSize(size); await page.waitForTimeout(200); await step(page, 10); }
  await call(page, 'standUp'); await step(page, 120);
  // (looking down at the tables all round, their signs are as high on the screen as they're let, whatever its lens takes in)
  // (from beside a few of them: a sign that would lie across somebody's face isn't put up)
  const got = await page.evaluate(async () => {
    const t = (window as unknown as { __tohn: T }).__tohn, bar = document.getElementById('floorbar')!.getBoundingClientRect(), gaps: number[] = [];
    const down = Math.atan(0.9 * Math.tan((t.fov() * Math.PI) / 360)) - Math.atan(0.48 / 4);
    for (const k of [-1, 1, 3, 5, 8, 12]) {
      if (k >= 0) { t.goTo(k); for (let n = 0; n < 240 && (n < 5 || t.where().walking); n++) { t.frame(1 / 30, false); if (n % 10 === 9) await new Promise((r) => setTimeout(r, 4)); } }
      const w = t.where();
      for (let a = 0; a < 24; a++) {
        t.lookAt(w.x + Math.sin((a * Math.PI) / 12), w.z + Math.cos((a * Math.PI) / 12), -down); for (let n = 0; n < 4; n++) t.frame(1 / 30, false);
        for (const e of document.querySelectorAll('.tlabel.on')) gaps.push(e.getBoundingClientRect().top - bar.bottom);
      }
    }
    return gaps;
  });
  expect(got.length, 'signs there were (on a phone the map has most of that strip)').toBeGreaterThan(test.info().project.use.hasTouch ? 20 : 50);
  expect(got.filter((d) => d < 40).length, 'some of them right under the title').toBeGreaterThan(0);
  expect(Math.min(...got), 'px between the title and the nearest').toBeGreaterThan(0);
});

test('the line\'s card and the button to sit down are never in each other\'s way', async ({ page }) => {
  const touch = !!test.info().project.use.hasTouch;
  test.skip(touch, 'a finger on the line stops the follow, and the button goes with it');
  await enter(page, 'onepassword', '&narrate&t=3h');
  const seat = page.locator('#sitdown'), card = page.locator('.tl-card'), alpha = (l: typeof seat) => l.evaluate((e) => +getComputedStyle(e).opacity);
  await until(page, 'a seat offered', () => !!document.querySelector('#sitdown.show'));
  await page.mouse.move(640, 300);
  await expect.poll(() => alpha(seat), { message: 'there to be pressed' }).toBe(1);
  const line = (await page.locator('#timeline .tl-track').boundingBox())!;
  await page.mouse.move(line.x + line.width / 2, line.y - 4); await step(page, 4);
  await expect.poll(() => alpha(card), { message: 'the line, held, says what was going on then' }).toBe(1);
  await expect.poll(() => alpha(seat), { message: 'and nothing lies over it' }).toBe(0);
  const a = (await card.boundingBox())!, b = (await seat.boundingBox())!;
  expect(a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height, 'they want the same place').toBe(true);
  await page.mouse.move(640, 300); await step(page, 4);
  await expect.poll(() => alpha(seat), { message: 'back once the line is let go' }).toBe(1);
});

test('Escape closes an open card, and only that: you\'re still on the floor', async ({ page }) => {
  await enter(page, 'onepassword', '&t=2h');
  await call(page, 'profile', (await call<{ name: string }[]>(page, 'heads'))[3].name);
  await expect(page.locator('#profile')).toHaveClass(/show/);
  await page.keyboard.press('Escape');
  await expect(page.locator('#profile')).not.toHaveClass(/show/);
  await step(page, 60);
  expect((await floor(page)).mode, 'one thing at a time').toBe('floor');
  await page.keyboard.press('Escape'); await step(page, 150);
  expect(await call<string>(page, 'mode')).toBe('tower');
});

test('sitting down before you\'ve landed takes you to the table, and keeps you there', async ({ page }) => {
  for (const early of [15, 45]) {      // (frames into the flight: the flight used to win, and the table's first shot played to a camera 15 m off)
    await page.goto(`/?record&manual&webgl&data=/fx/onepassword/live/&play=${PLAY}&narrate&t=1h`);
    await page.waitForFunction(() => (window as unknown as W).__ready === true);
    await page.evaluate(() => (window as unknown as W).__tohn.enter(0));
    await page.waitForFunction(() => (window as unknown as W).__tohn.mode() === 'floor');
    await step(page, early);
    expect((await call<{ busy: boolean }>(page, 'floorView')).busy, 'still on the way in').toBe(true);
    await call(page, 'sit'); await step(page, 60);
    for (let k = 0; k < 12; k++) {
      const s = await call<{ cam: number[]; table: { pos: number[]; r: number } | null }>(page, 'scene');
      expect((await floor(page)).mode).toBe('table');
      expect(Math.hypot(s.cam[0] - s.table!.pos[0], s.cam[2] - s.table!.pos[2]) - s.table!.r, `sat down ${early} frames in, ${2 + k / 2} s later the camera is at the table`).toBeLessThan(4.5);
      await step(page, 15);
    }
  }
});

test('on your feet you\'re never inside anybody, whichever table you get up from', async ({ page }) => {
  await enter(page, 'onepassword', '&narrate&t=3h');
  const near = () => page.evaluate(() => { const t = (window as unknown as { __tohn: T }).__tohn, c = t.scene().cam; return Math.min(...t.heads().map((h: { x: number; y: number; z: number }) => Math.hypot(h.x - c[0], h.y - c[1], h.z - c[2]))); });
  const tables = await call<{ x: number; z: number }[]>(page, 'tables');
  let behind = 0;
  // (23, 39 and 53 are high tables, one person at each: up from behind them was up through their head)
  for (const k of [0, 1, 2, 5, 9, 14, 20, 23, 27, 39, 53]) {
    await call(page, 'sit', k); await step(page, 45);
    expect((await floor(page)).mode, `at table ${k}`).toBe('table');
    // seen from behind whoever has the floor: you got up toward the camera, and that was where they stood
    behind += await page.evaluate((c) => {
      const t = (window as unknown as { __tohn: T }).__tohn;
      const them = t.people().map((p: { x: number; z: number }) => ({ x: p.x - c.x, z: p.z - c.z, d: Math.hypot(p.x - c.x, p.z - c.z) })).filter((p: { d: number }) => p.d < 3).sort((a: { d: number }, b: { d: number }) => b.d - a.d)[0];
      if (!them) return 0;
      const far = (them.d + 1.5) / them.d;
      t.lens(c.x + them.x * far, 1.7, c.z + them.z * far, c.x, 1.1, c.z);
      return 1;
    }, tables[k]);
    await step(page, 1);
    await call(page, 'standUp');
    for (let n = 0; n < 12; n++) { await step(page, 4); expect(await near(), `getting up from table ${k}`).toBeGreaterThan(0.35); }
    expect(await near(), `standing at table ${k}`).toBeGreaterThan(0.5);
    const w = await call<{ x: number; z: number }>(page, 'where');
    expect(Math.hypot(w.x - tables[k].x, w.z - tables[k].z), 'and still beside it').toBeLessThan(3);
    await expect(page.locator('#sitdown'), 'with the way back down').toHaveClass(/show/);
  }
  expect(behind, 'there was somebody to get up behind').toBeGreaterThan(6);
});

test('the camera turns the way a head does, never round in a frame or two nor by way of the floorboards; to a table across the hall it cuts, as the screen dips dark', async ({ page }) => {
  await enter(page, 'onepassword', '&narrate&t=3h');
  const tables = await call<{ x: number; z: number }[]>(page, 'tables'), moves: { what: string; fastest: number; round: number; boards: number }[] = [];
  /** the picture for so long: degrees a second at the fastest, how far round it went in two seconds, frames looking steeply
   *  down from head height (or straight down from anywhere), and when it was cut */
  const watch = async (what: string, secs: number) => {
    const got = await page.evaluate(async (frames) => {
      const t = (window as unknown as { __tohn: T }).__tohn, was = t.floorView(), dirs: number[][] = [was.dir], got = { fastest: 0, round: 0, boards: 0, cuts: [] as number[] };
      const apart = (a: number[], b: number[]) => Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])) * 180 / Math.PI;
      for (let n = 1, cuts = was.cuts; n <= frames; n++) {
        t.frame(1 / 30, false);
        if (n % 6 === 0) await new Promise((r) => setTimeout(r, 4));
        const v = t.floorView();
        if (v.cuts === cuts) got.fastest = Math.max(got.fastest, apart(dirs[dirs.length - 1], v.dir) * 30); else { got.cuts.push(n / 30); cuts = v.cuts; dirs.length = 0; }
        dirs.push(v.dir); got.round = Math.max(got.round, apart(dirs[Math.max(0, dirs.length - 60)], v.dir));
        if (v.dir[1] < (t.scene().cam[1] - t.towerDebug().roomY < 2.6 ? -0.62 : -0.87)) got.boards++;
      }
      return got;
    }, secs * 30);
    moves.push({ what, ...got });
    return got.cuts;
  };
  const sat = async (what: string, k: number, go: () => Promise<unknown>) => {
    // (as the director has it: from the lens to the floor under the table)
    const { cam } = await call<{ cam: number[] }>(page, 'scene'), { roomY } = await call<{ roomY: number }>(page, 'towerDebug'), far = Math.hypot(cam[0] - tables[k].x, cam[1] - roomY, cam[2] - tables[k].z) > 4.5;
    await go();
    const [cut] = await watch(what, 2.4);
    if (far) { expect(cut, `${what}, from across the hall: cut, when it's dark`).toBeGreaterThan(0.25); expect(cut).toBeLessThan(0.4); } else expect(cut, `${what}, from beside it: no cut`).toBeUndefined();
    return far;
  };
  await watch('after whoever is speaking', 45);
  let across = 0, beside = 0;
  for (const [k, from] of [[14, 14], [2, 9], [27, 27], [5, 0]]) {
    await call(page, 'goTo', from); await watch(`over to table ${from}`, 4);
    for (const far of [await sat(`sitting down at table ${k}`, k, () => call(page, 'sit', k)), await sat(`on to table ${k + 1}`, k + 1, () => page.keyboard.press('n'))]) if (far) across++; else beside++;
    await watch(`at table ${k + 1}`, 3);                    // (one shot after another: cuts, and nothing else that quick)
    await call(page, 'standUp'); await watch(`up from table ${k + 1}`, 2.5);
  }
  expect(across, 'tables sat down at from across the hall').toBeGreaterThan(1); expect(beside, '...and from beside them').toBeGreaterThan(1);
  expect(moves.filter((m) => m.round > 120).length, 'moves that ended looking the other way').toBeGreaterThan(1);
  for (const m of moves) { expect(m.fastest, `${m.what}: degrees a second`).toBeLessThan(240); expect(m.boards, `${m.what}: frames of bare boards`).toBe(0); }
});

test('...and the way round it sets off is the way it goes, though somebody comes to stand where you\'re about to come down', async ({ page }) => {
  await enter(page, 'onepassword', '&narrate&t=3h');
  const flights = await page.evaluate(async () => {
    const t = (window as unknown as { __tohn: T }).__tohn, c = t.crowd as any, out: { off: number; fastest: number; moved: number; turned: number }[] = [];
    const step = async (n: number) => { for (let i = 0; i < n; i++) { t.frame(1 / 30, false); if (i % 10 === 9) await new Promise((r) => setTimeout(r, 4)); } };
    const over = async (k: number) => { t.goTo(k); await step(130); return t.where() as { x: number; z: number; yaw: number }; };
    const apart = (a: number[], b: number[]) => Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])) * 180 / Math.PI;
    const tables = t.tables() as { k: number; x: number; z: number }[], from = tables[14], to = tables.map((q) => ({ k: q.k, d: Math.hypot(q.x - from.x, q.z - from.z) })).filter((q) => q.d > 16).sort((a, b) => a.d - b.d)[0].k;
    await over(14); const there = await over(to);
    // facing away from it, a little to either side of straight away; and somebody a little to either side of the place you'd come down to
    for (const off of [-8, -3, 3, 8]) for (const side of [-1, 1]) {
      await over(14);
      const w = t.where(), a = there.yaw + Math.PI + off * Math.PI / 180; t.lookAt(w.x + Math.sin(a), w.z + Math.cos(a), 0); await step(2);
      t.goTo(to);
      let was = t.floorView().dir as number[], fastest = 0, turned = 0;
      for (let n = 0; n < 90; n++) {
        if (n === 24) c.people[t.people().find((p: { walking: boolean }) => !p.walking).i].pose.pos.set(there.x + Math.cos(there.yaw) * 0.25 * side, t.towerDebug().roomY, there.z - Math.sin(there.yaw) * 0.25 * side);
        await step(1); const d = t.floorView().dir as number[], by = apart(was, d); fastest = Math.max(fastest, by * 30); turned += by; was = d;
      }
      const end = t.where(); out.push({ off, fastest, turned, moved: Math.hypot(end.x - there.x, end.z - there.z) });
    }
    return out;
  });
  expect(flights.filter((f) => f.moved > 0.15).length, 'came down beside them').toBeGreaterThan(5);
  // (the place itself moves as you come down to it, which is a little more to turn: the other way round in one frame was thousands)
  for (const f of flights) { expect(f.turned, 'degrees it turned').toBeGreaterThan(120); expect(f.fastest, `facing ${f.off} degrees off straight away: degrees a second`).toBeLessThan(500); }
});

test('on foot too: over to a table behind you, the view gets up to speed and down again, and you get there looking at it; unless you\'re looking at something else, with a finger on it', async ({ page }) => {
  await enter(page, 'onepassword', '&narrate&t=3h');
  /** beside table k, looking straight away from the next one a few steps off: which that is */
  const beside = (k: number) => page.evaluate(async (k) => {
    const t = (window as unknown as { __tohn: T }).__tohn, step = async (n: number) => { for (let i = 0; i < n; i++) { t.frame(1 / 30, false); if (i % 10 === 9) await new Promise((r) => setTimeout(r, 4)); } };
    t.goTo(k); await step(150);
    const w = t.where(), to = (t.tables() as { k: number; x: number; z: number }[]).map((q) => ({ ...q, d: Math.hypot(q.x - w.x, q.z - w.z) })).filter((q) => q.k !== k && q.d > 4 && q.d < 8).sort((a, b) => a.d - b.d)[0];
    if (!to) return null;
    t.lookAt(2 * w.x - to.x, 2 * w.z - to.z, 0); await step(20);
    return to;
  }, k);
  const strolls: { fastest: number; jolt: number; turned: number; left: number }[] = [];
  for (const k of [9, 14, 27, 2, 5]) {
    const to = await beside(k);
    if (!to) continue;
    strolls.push(await page.evaluate(async (to) => {
      const t = (window as unknown as { __tohn: T }).__tohn, DEG = 180 / Math.PI, short = (a: number) => Math.atan2(Math.sin(a), Math.cos(a)), yaw = () => { const d = t.floorView().dir; return Math.atan2(d[0], d[2]); };
      let was = yaw(), speed = 0, fastest = 0, jolt = 0, turned = 0, left = NaN;
      t.goTo(to.k);
      for (let n = 0; n < 300 && Number.isNaN(left); n++) {
        t.frame(1 / 30, false); if (n % 10 === 9) await new Promise((r) => setTimeout(r, 4));
        const now = yaw(), v = short(now - was) * DEG * 30; fastest = Math.max(fastest, Math.abs(v)); jolt = Math.max(jolt, Math.abs(v - speed)); turned += Math.abs(v) / 30; speed = v; was = now;
        const w = t.where(); if (n > 30 && !w.walking) left = Math.abs(short(Math.atan2(to.x - w.x, to.z - w.z) - now)) * DEG;
      }
      return { fastest, jolt, turned, left };
    }, to));
  }
  expect(strolls.length, 'tables gone over to on foot').toBeGreaterThan(2);
  for (const s of strolls) {
    expect(s.turned, 'degrees it turned').toBeGreaterThan(90);
    expect(s.fastest, 'degrees a second').toBeLessThan(200); expect(s.jolt, '...and what it gained or lost of that in a thirtieth of a second').toBeLessThan(40);
    expect(s.left, 'degrees from facing the table as you stop').toBeLessThan(30);
  }
  // somewhere else instead, while you're still turning to a table: you go there looking where you're going
  const past = await page.evaluate(async () => {
    const t = (window as unknown as { __tohn: T }).__tohn, step = async (n: number) => { for (let i = 0; i < n; i++) { t.frame(1 / 30, false); if (i % 10 === 9) await new Promise((r) => setTimeout(r, 4)); } }, look = () => { const d = t.floorView().dir; return Math.atan2(d[0], d[2]); }, short = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
    const w = t.where(), k = (t.tables() as { k: number; x: number; z: number }[]).map((q) => ({ k: q.k, d: Math.hypot(q.x - w.x, q.z - w.z) })).sort((a, b) => a.d - b.d)[0].k, c = t.tables()[k];
    t.lookAt(2 * w.x - c.x, 2 * w.z - c.z, 0); await step(20);
    const away = look(); t.goTo(k); await step(8); const turning = Math.abs(short(look() - away));
    t.walkTo(w.x + Math.sin(away) * 4, w.z + Math.cos(away) * 4); await step(30);
    return { turning, off: Math.abs(short(look() - away)) };
  });
  expect(past.turning, 'turning to the table').toBeGreaterThan(0.1); expect(past.off, 'and then where you\'re going (radians)').toBeLessThan(0.6);
  // a finger on the view, looking another way as you get there
  const to = (await beside(14))!, vp = page.viewportSize()!, x = vp.width * 0.75, y = vp.height * 0.5, touch = !!test.info().project.use.hasTouch;
  const cdp = touch ? await page.context().newCDPSession(page) : null, at = (type: string, x?: number) => cdp!.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y, id: 1 }] } as never);
  const look = async () => { const d = (await call<{ dir: number[] }>(page, 'floorView')).dir; return Math.atan2(d[0], d[2]); };
  await call(page, 'goTo', to.k); await step(page, 12);
  const turning = await look(); await step(page, 1);
  expect(Math.abs(await look() - turning), 'being turned to where you\'re going').toBeGreaterThan(0.02);
  // (what a finger does reaches the page with its next frames)
  const landed = () => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
  if (touch) await at('touchStart', x); else { await page.mouse.move(x, y); await page.mouse.down(); }
  await landed(); const still = await look(); await step(page, 12);
  expect(await look(), 'under a finger it stays as it is').toBeCloseTo(still, 3);
  if (touch) { await at('touchMove', x - 20); await at('touchMove', x - vp.width * 0.5); } else { await page.mouse.move(x - 20, y); await page.mouse.move(x - vp.width * 0.5, y); }
  await landed(); await step(page, 1); const held = await look();
  await until(page, 'there', (t) => !t.where().walking, null, 20); await step(page, 60);
  expect(await look(), 'looking where the finger has the view').toBeCloseTo(held, 2);
  if (touch) await at('touchEnd'); else await page.mouse.up();
  await step(page, 60);
  expect(await look(), 'and left it').toBeCloseTo(held, 2);
});

test('up from a table, you see the face of whoever you were listening to', async ({ page }) => {
  await enter(page, 'onepassword', '&narrate&t=3h');
  const seen = await page.evaluate(async () => {
    const t = (window as unknown as { __tohn: T }).__tohn, out: { who: string; off: number; inside: boolean; lamp: number }[] = [], y = t.towerDebug().roomY;
    // (close-ups at 1 and 2 are taken from inside the circle: you got up beside one of them, and behind the other)
    for (const k of [0, 1, 2, 4, 9, 14]) {
      t.sit(k);
      for (let n = 0, on = 0; n < 900 && on < 75; n++) { t.frame(1 / 30, false); on = t.saying()?.mouth ? on + 1 : 0; if (n % 4 === 0) await new Promise((r) => setTimeout(r, 10)); }
      const who = t.saying()?.mouth, crowd = t.crowd as any, i = crowd.index(who);
      t.standUp(); let lamp = 9;
      for (let n = 0; n < 60; n++) {
        t.frame(1 / 30, false); if (n % 10 === 9) await new Promise((r) => setTimeout(r, 4));
        const c = t.scene().cam, at = t.tables()[k]; lamp = Math.min(lamp, Math.hypot(c[0] - at.x, c[1] - y - 1.92, c[2] - at.z));
      }
      const h = t.heads().find((h: { name: string }) => h.name === who), c = t.scene().cam;
      if (i < 0 || !h) continue;
      const d = crowd.people[i].pose.facing - Math.atan2(c[0] - h.x, c[2] - h.z), at = t.project(h.x, h.y - y, h.z);
      out.push({ who, lamp, off: Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) * 180 / Math.PI, inside: !!at && at.x > innerWidth * 0.15 && at.x < innerWidth * 0.85 && at.y > 0 && at.y < innerHeight });
    }
    return out;
  });
  expect(seen.length, 'people listened to').toBe(6);
  for (const s of seen) { expect(s.off, `${s.who}: how far from facing you (degrees)`).toBeLessThan(90); expect(s.inside, `${s.who}: well in the picture, not half off the side of a phone`).toBe(true); expect(s.lamp, 'metres from the middle of the lamp over the table, on the way (its shade is 0.24)').toBeGreaterThan(0.35); }
});

test('whoever came over to your table to say something is still there when you get up from it, and goes back when they\'ve stood a while', async ({ page }) => {
  await enter(page, 'onepassword', '&narrate&t=3h');
  const guests = await page.evaluate(async () => {
    const t = (window as unknown as { __tohn: T }).__tohn, out: { table: number; name: string; jump: number; times: number; stayed: number; left: boolean }[] = [];
    const wait = () => new Promise((r) => setTimeout(r, 4)), step = async (n: number) => { for (let i = 0; i < n; i++) { t.frame(1 / 30, false); if (i % 10 === 9) await wait(); } };
    const said = t.floorComments() as { by: string; table: number }[];
    type Spot = { name: string; x: number; z: number }; const far = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
    for (let k = 0; k < t.tables().length && out.length < 6; k++) {
      const home = new Map<string, Spot>(t.heads().map((h: Spot) => [h.name, h])), c = t.tables()[k];
      t.sit(k); await step(75);
      // (at the table, and not in the place the room had them in)
      const over = (t.heads() as Spot[]).filter((p) => far(p, c) < 2.6 && home.has(p.name) && far(p, home.get(p.name)!) > 1);
      t.standUp();
      let seen = over.map((p) => ({ name: p.name, was: p, jump: 0, times: 1, stayed: 0 }));
      for (let n = 0; n < 12 * 30; n++) {
        await step(1);
        if (n % 10 === 9) await wait();
        // (not the table's doing, but the floor's: their hour is up, or the next word is theirs, at another table)
        const last = said[t.floor().said];
        seen = seen.filter((s) => t.floorPlace(s.name).here && !(last?.by === s.name && last.table !== k));
        for (const s of seen) {
          const at = (t.heads() as Spot[]).filter((h) => h.name === s.name);
          if (n < 5 * 30) { if (at.length !== 1) s.times = at.length; if (at[0]) { s.jump = Math.max(s.jump, far(at[0], s.was)); s.was = at[0]; } }
          if (at[0] && far(at[0], c) < 2.6 && s.stayed === n) s.stayed++;
        }
      }
      for (const s of seen) out.push({ table: k, name: s.name, jump: s.jump, times: s.times, stayed: s.stayed / 30, left: !(t.people() as Spot[]).some((p) => p.name === s.name && far(p, c) < 2.6) || t.saying()?.who === s.name });
    }
    return out;
  });
  expect(guests.length, 'people who had come over').toBeGreaterThan(3);
  for (const g of guests) {
    expect(g.times, `${g.name}, who was at table ${g.table}: there, and only once`).toBe(1);
    expect(g.jump, 'metres in a thirtieth of a second').toBeLessThan(0.2);
    expect(g.stayed, 'seconds they stood there').toBeGreaterThan(5);
    expect(g.left, 'and then back').toBe(true);
  }
});

test('...and so is whoever you were listening to, though it\'s hours to the next word at their table: you\'re still in the hour they stay for', async ({ page }) => {
  // (the room's clock ran on to that next word as they spoke, and they had gone by the time you got up, in mid-sentence. In
  // the last two seconds the room is there already: whoever is next may have to come in first)
  const all = FLOOR.tables.flatMap((x, table) => [...x.turns].sort((a, b) => a.at! - b.at!).map((u, k, said) => ({ id: u.id, by: u.by, at: u.at!, table, secs: (u.v as [string, number] | undefined)?.[1] ?? 0, next: said[k + 1]?.at ?? 0 })));
  const late = all.filter((c) => c.secs > 12 && c.secs < 20 && c.next > c.at + 1.4 * 3600 && !all.some((d) => d.by === c.by && d.at > c.at));
  await enter(page, 'onepassword', '&narrate&t=3h');
  const left = await page.evaluate(async (late) => {
    const t = (window as unknown as { __tohn: T }).__tohn, out: { by: string; into: number; on: boolean; off: number[]; pop: number; gone: boolean }[] = [], crowd = t.crowd as any;
    // (one in their own chair, one on their feet, one who has come over to say it)
    const place = (c: (typeof late)[0]) => { const p = t.floorPlace(c.by); return p.home !== c.table ? 'over' : p.seated ? 'in a chair' : 'standing'; }, some = ['over', 'in a chair', 'standing'].map((w) => late.find((c) => place(c) === w)!);
    const step = async (n: number) => { for (let i = 0; i < n; i++) t.frame(1 / 30, false); await new Promise((r) => setTimeout(r, 6)); };
    for (const c of some) for (const until of [c.secs * 0.75, c.secs - 1.2]) {
      t.floorAt(c.at + 1); t.sit(c.table);
      let into = 0;
      for (let n = 0; n < 400 && into < until; n++) { await step(5); if (t.saying()?.id === c.id) into += 5 / 30; }
      const them = () => t.heads().find((h: { name: string }) => h.name === c.by), was = them(), off: number[] = [], on = t.floor().t > c.at + 3600;
      t.standUp();
      for (let n = 0; n < 4; n++) { await step(15); const h = them(); off.push(h && was ? Math.hypot(h.x - was.x, h.z - was.z) : 99); }
      // (and then they go: not in one frame)
      const i = crowd.index(c.by); let pop = 0, seen = 1;
      for (let n = 0; n < 9 * 30; n++) { t.frame(1 / 30, false); if (n % 10 === 9) await new Promise((r) => setTimeout(r, 4)); const v = i < 0 || crowd.people[i].name !== c.by ? 0 : crowd.visible(i); pop = Math.max(pop, seen - v); seen = v; }
      out.push({ by: c.by, into, on, off, pop, gone: !them() });
    }
    return out;
  }, late);
  expect(left.filter((l) => l.on).length, 'got up from with the room at the next word already').toBe(3);
  for (const l of left) {
    expect(l.into, `${l.by}: seconds of them heard`).toBeGreaterThan(9);
    expect(Math.max(...l.off), `${l.by}: metres from where they were, in the two seconds after you get up`).toBeLessThan(0.6);
    if (l.on) { expect(l.gone, `${l.by}, whose hour is up, goes after a while`).toBe(true); expect(l.pop, 'the most of them that went in one frame').toBeLessThan(0.15); }
  }
});

test('...and sit down at their own table before they\'ve gone, and they\'re in their chair', async ({ page }) => {
  await enter(page, 'onepassword', '&narrate&t=3h');
  const guests = await page.evaluate(async () => {
    const t = (window as unknown as { __tohn: T }).__tohn, out: { name: string; off: number; actors: number }[] = [], step = async (n: number) => { for (let i = 0; i < n; i++) { t.frame(1 / 30, false); if (i % 10 === 9) await new Promise((r) => setTimeout(r, 4)); } };
    await step(300);
    for (let k = 0; k < t.tables().length && out.length < 3; k++) {
      t.sit(k); await step(75);
      const c = t.tables()[k], over = (t.people() as { name: string; x: number; z: number }[]).map((p) => ({ ...p, own: t.floorPlace(p.name) })).find((p) => p.own?.seated && p.own.home !== k && Math.hypot(p.x - c.x, p.z - c.z) < 2.6);
      if (!over) continue;
      t.standUp(); await step(30);
      const still = (t.people() as { name: string }[]).some((p) => p.name === over.name);
      t.sit(over.own.home); await step(2);
      const now = (t.people() as { name: string; x: number; z: number }[]).filter((p) => p.name === over.name);
      if (still && t.floorPlace(over.name).here) out.push({ name: over.name, off: now[0] ? Math.hypot(now[0].x - over.own.x, now[0].z - over.own.z) : 99, actors: now.length });
    }
    return out;
  });
  expect(guests.length, 'people still over at the table you left').toBeGreaterThan(1);
  for (const g of guests) { expect(g.actors, `${g.name} is there, once`).toBe(1); expect(g.off, 'metres from their chair').toBeLessThan(0.05); }
});

test('...and so is whoever was on their way back to it, from the next table, to say something, or had just come', async ({ page }) => {
  // (whoever is on their way to your table as you sit down comes: those with a chair at it came to stand beside it)
  await enter(page, 'onepassword', '&t=1h');
  const back = await page.evaluate(async () => {
    const t = (window as unknown as { __tohn: T }).__tohn, step = async (n: number) => { for (let i = 0; i < n; i++) { t.frame(1 / 30, false); if (i % 10 === 9) await new Promise((r) => setTimeout(r, 4)); } };
    type P = { name: string; x: number; z: number }; const tables = t.tables() as P[], out: { name: string; off: number; actors: number; bodies: number }[] = [];
    const next = tables.flatMap((a, k) => tables.map((b, j) => ({ k, j, d: Math.hypot(a.x - b.x, a.z - b.z) }))).filter((q) => q.k !== q.j && q.d < 5.2).sort((p, q) => p.d - q.d);
    for (const { k, j } of next) {
      if (!t.chatter().some((c: { k: number; talking: boolean }) => c.k === k && c.talking)) continue;
      for (const { name } of (t.shown() as P[]).filter((p) => { const own = t.floorPlace(p.name); return own?.here && own.seated && own.home === k; })) {
        if (out.length >= 4) return out;
        t.goTo(j); await step(60);
        t.callOver(name, j); await step(150);
        if (t.callOver(name, k) !== 'coming') continue;
        // (or there already, on their feet beside it)
        await step(out.length % 2 ? 210 : 12); const stood = (t.people() as P[]).find((p) => p.name === name)!, chair = t.floorPlace(name);
        if (Math.hypot(stood.x - chair.x, stood.z - chair.z) < 0.3) continue;
        t.sit(k); await step(30);
        const own = t.floorPlace(name), now = (t.people() as P[]).filter((p) => p.name === name);
        out.push({ name, off: now[0] ? Math.hypot(now[0].x - own.x, now[0].z - own.z) : 99, actors: now.length, bodies: (t.everybody() as (P & { see: number })[]).filter((p) => p.name === name && p.see > 0.02).length });
        t.standUp(); await step(40);
      }
    }
    return out;
  });
  expect(back.length, 'people on their way back to their own table as you sat down at it').toBeGreaterThan(2);
  for (const g of back) { expect(g.actors, `${g.name} is there, once`).toBe(1); expect(g.bodies, `${g.name} is nowhere else`).toBe(1); expect(g.off, `metres from ${g.name}'s chair`).toBeLessThan(0.05); }
});

test('...and sit down again where you are: whoever had come over to that table says what they were saying', async ({ page }) => {
  await enter(page, 'onepassword', '&narrate&t=3h');
  const again = await page.evaluate(async () => {
    const t = (window as unknown as { __tohn: T }).__tohn, step = async (n: number) => { for (let i = 0; i < n; i++) { t.frame(1 / 30, false); if (i % 10 === 9) await new Promise((r) => setTimeout(r, 4)); } }, out: { name: string; mute: number; said: number; strays: string[] }[] = [];
    for (let k = 0; k < t.tables().length && out.length < 3; k++) {
      t.sit(k); await step(90);
      // (somebody from another table has the word here)
      const s = t.saying(), own = s && t.floorPlace(s.by);
      if (!s?.mouth || s.mouth !== s.by || own.home === k) continue;
      t.sit(k);
      let mute = 0, said = 0;
      for (let n = 0; n < 150; n++) { await step(1); const l = t.saying(); if (l?.by === s.by) { said += 1 / 30; if (l.mouth !== s.by && !(t.people() as { name: string; walking: boolean }[]).some((p) => p.name === s.by && p.walking)) mute += 1 / 30; } }
      const c = t.tables()[k], strays = (t.people() as { name: string; x: number; z: number; walking: boolean }[]).filter((p) => !p.walking && Math.hypot(p.x - c.x, p.z - c.z) < 2.6 && !t.tables().some((q: { people: string[] }) => q.people.includes(p.name))).map((p) => p.name);
      out.push({ name: s.by, mute, said, strays });
    }
    return out;
  });
  expect(again.length, 'tables where somebody who had come over was speaking').toBeGreaterThan(1);
  for (const g of again) {
    expect(g.said, `${g.name}: seconds of them heard`).toBeGreaterThan(1);
    expect(g.mute, 'with nobody saying it (on their way up to the table they do: they talk as they come)').toBeLessThan(0.3);
    expect(g.strays, 'standing at the table, and not one of its people').toEqual([]);
  }
});

test('whoever has just had their say at one table, and has the next word at another, says it there, and you\'re looking at them as they start: a voice never comes from an empty place', async ({ page }) => {
  // (they used to set off across the hall as it began: it was over before they were there. "madeofpalk", 7 s at one table
  // and then 12 at one across the hall)
  const all = FLOOR.tables.flatMap((x, table) => x.turns.map((u) => ({ ...u, table }))).sort((a, b) => a.at! - b.at!);
  const k = all.findIndex((u, i) => u.by === 'madeofpalk' && all[i + 1]?.by === u.by && all[i + 1].table !== u.table), first = all[k], next = all[k + 1];
  await enter(page, 'onepassword', `&narrate&t=${first.at}`);
  const { lines, pop, gone } = await page.evaluate(async ([a, b, who]) => {
    const t = (window as unknown as { __tohn: T }).__tohn, c = t.crowd as any, y = t.towerDebug().roomY + 1.2, lines: Record<number, { said: number; none: number; off: number; times: number; unseen: number }> = {};
    let was = new Map<number, number>(), pop = 0, gone = 0;
    for (let n = 0; n < 90 * 30; n++) {
      t.frame(1 / 30, false); if (n % 10 === 9) await new Promise((r) => setTimeout(r, 4));
      const s = t.saying(), sp = t.floorSpeaking();
      if (lines[b] && s && s.id !== b) break;
      if (s && (s.id === a || s.id === b)) {
        const l = (lines[s.id] ??= { said: 0, none: 0, off: 0, times: 0, unseen: 0 }), h = t.heads().find((p: { name: string }) => p.name === s.by), at = h && t.project(h.x, h.y - y + 1.2, h.z);
        l.said += 1 / 30; if (s.mouth !== s.by) l.none += 1 / 30; if (!at || at.x < 0 || at.x > innerWidth || at.y < 0 || at.y > innerHeight) l.unseen += 1 / 30;
        if (sp?.at) { const at = t.tables()[sp.table]; l.off = Math.max(l.off, Math.hypot(sp.at.x - at.x, sp.at.z - at.z)); }
        l.times = Math.max(l.times, t.people().filter((p: { name: string }) => p.name === s.by).length);
      }
      // (and where they were, in the picture as the camera sets off, they go as people do here: they fade)
      const now = new Map<number, number>(c.people.flatMap((p: any, i: number) => (p.name === who && c.frustum.containsPoint({ x: p.pose.pos.x, y, z: p.pose.pos.z }) ? [[i, c.visible(i)]] : [])));
      if (lines[a]) for (const [i, v] of now) { const d = (was.get(i) ?? v) - v; pop = Math.max(pop, d); if (d > 0) gone++; }
      was = now;
    }
    return { lines, pop, gone };
  }, [first.id, next.id, first.by] as const);
  for (const [u, what] of [[first, 'first'], [next, 'and then, at the other table']] as const) {
    const l = lines[u.id];
    expect(l?.said, `${what}: seconds of it heard`).toBeGreaterThan(5);
    expect(l.none, `${what}: seconds of it said by nobody`).toBeLessThan(0.3);
    expect(l.off, `${what}: metres from that table`).toBeLessThan(3);
    expect(l.times, `${what}: only one of them`).toBe(1);
  }
  // (the camera flew over looking back at where they had been, and the voice didn't wait for it: up to 3.4 s of it)
  expect(lines[next.id].unseen, 'seconds of it with them out of the picture').toBeLessThan(0.3);
  expect(gone, 'frames of them fading where they were').toBeGreaterThan(5);
  expect(pop, 'the most of them that went in one frame').toBeLessThan(0.15);
});

test('...and so can whoever you\'ve just got up from, though you cut them short', async ({ page }) => {
  await enter(page, 'onepassword', '&narrate&t=3h');
  const called = await page.evaluate(async () => {
    const t = (window as unknown as { __tohn: T }).__tohn, step = async (n: number) => { for (let i = 0; i < n; i++) { t.frame(1 / 30, false); if (i % 10 === 9) await new Promise((r) => setTimeout(r, 4)); } }, out: { name: string; answer: string; off: number; times: number }[] = [];
    for (let k = 0; k < t.tables().length && out.length < 3; k++) {
      t.sit(k); await step(90);
      const s = t.saying();
      if (!s?.mouth || s.mouth !== s.by) continue;
      const far = (t.tables() as { k: number; x: number; z: number }[]).map((o) => ({ ...o, d: Math.hypot(o.x - t.tables()[k].x, o.z - t.tables()[k].z) })).sort((a, b) => b.d - a.d)[0];
      // (at once: a moment later the floor has them finish what they were saying, at the table they were saying it at)
      t.standUp();
      const answer = t.callOver(s.by, far.k);
      const them = (t.people() as { name: string; x: number; z: number }[]).filter((p) => p.name === s.by);
      out.push({ name: s.by, answer, off: them[0] ? Math.hypot(them[0].x - far.x, them[0].z - far.z) : 99, times: them.length });
    }
    return out;
  });
  expect(called.length, 'people cut short').toBeGreaterThan(1);
  for (const c of called) { expect(c.answer, `${c.name}, called to a table across the hall`).toBe('here'); expect(c.times).toBe(1); expect(c.off, 'metres from it').toBeLessThan(3); }
});

test('somebody stepping out of the crowd to say something, or back into it, fades: nobody you can see, however far off, is there in one frame and gone in the next', async ({ page }) => {
  await enter(page, 'onepassword', '&narrate&t=9600');         // (eleven of the next twelve comments are somebody's first)
  const { sudden, feet, across, far, left } = await page.evaluate(async () => {
    const t = (window as unknown as { __tohn: T }).__tohn, c = t.crowd as any, y = t.towerDebug().roomY + 1.2, sudden: string[] = [];
    type Seen = { name: string; x: number; z: number; see: number };
    const inView = (p: { x: number; z: number }) => c.frustum.containsPoint({ x: p.x, y, z: p.z }) as boolean;
    const here = () => { const m = new Map<string, Seen[]>(); for (const p of t.shown() as Seen[]) (m.get(p.name) ?? m.set(p.name, []).get(p.name)!).push(p); return m; };
    /** how much of them there is to see at p (somebody acting and the audience's copy of them, in one place, are one person) */
    const share = (l: Seen[] | undefined, p: Seen) => Math.min(1, (l ?? []).reduce((n, q) => n + (Math.hypot(q.x - p.x, q.z - p.z) < 0.5 ? q.see : 0), 0));
    /** everybody who comes or goes where you could see it, for a while (`who`: how often they did, and not everyone) */
    const watch = async (secs: number, what: string, go = () => {}, each = () => {}, who = '') => {
      let was = here(), came = 0, went = 0;
      go();
      for (let n = 0; n < secs * 30; n++) {
        each(); t.frame(1 / 30, false); if (n % 10 === 9) await new Promise((r) => setTimeout(r, 2));
        const now = here();
        for (const name of new Set([...was.keys(), ...now.keys()])) for (const p of [...(was.get(name) ?? []), ...(now.get(name) ?? [])]) {
          const from = share(was.get(name), p), to = share(now.get(name), p);
          if (from === to || !inView(p)) continue;
          if (Math.abs(to - from) > 0.2) sudden.push(`${what}: ${name}, ${(n / 30).toFixed(1)} s in: ${from.toFixed(2)} to ${to.toFixed(2)}`);
          if (who && name !== who) continue;
          if (!from) came++; if (!to) went++;
        }
        was = now;
      }
      return { came, went };
    };
    const feet = await watch(75, 'on foot');
    // ...and from one end of the hall: whoever comes in, with the word at once; and people called to a table at the other
    // end, or given the word in their own chair there
    const R = t.floor().R as number, end = () => t.lens(0, 3, R - 2, 0, 1, -R, 60), across = await watch(75, 'across the hall', end, end), off = (p: { x: number; z: number }) => Math.hypot(p.x, p.z - (R - 2)), far = { called: 0, again: 0, seated: 0, came: 0, went: 0 };
    for (const p of t.shown() as Seen[]) {
      if (far.called + far.seated >= 8) break;
      end(); t.frame(1 / 30, false);
      const own = t.floorPlace(p.name), chair = far.seated < far.called, tables = t.tables() as { x: number; z: number }[];
      if (!own?.here || off(own) < 18 || !inView(own) || (chair && !own.seated)) continue;
      const another = (from: { x: number; z: number }) => tables.findIndex((q, j) => j !== own.home && off(q) > 18 && inView(q) && Math.hypot(q.x - from.x, q.z - from.z) > 5);
      let answer = '';
      const to = async (k: number) => { const seen = await watch(1, `${p.name}, ${off(own).toFixed(0)} m away`, () => { answer = t.callOver(p.name, k); }, undefined, p.name); if (answer === 'here' && !chair) { far.came += seen.came; far.went += seen.went; } };
      const k = chair ? own.home : another(own); await to(k);
      if (answer !== 'here') continue;
      far[chair ? 'seated' : 'called']++;
      // (and from there, where they're one of the people acting now, to a third)
      const on = chair ? -1 : another(tables[k]);
      if (on >= 0) { await to(on); if (answer === 'here') far.again++; }
    }
    // ...and up and away, straight from a table somebody has come over to
    const over = (k: number) => (t.people() as { name: string; x: number; z: number }[]).filter((p) => { const own = t.floorPlace(p.name); return Math.hypot(own.x - p.x, own.z - p.z) > 0.35 && Math.hypot(p.x - t.tables()[k].x, p.z - t.tables()[k].z) < 2.6 && inView(p); }).length;
    let k = -1;
    do { t.sit(++k); for (let n = 0; n < 75; n++) { t.frame(1 / 30, false); if (n % 10 === 9) await new Promise((r) => setTimeout(r, 2)); } } while (!over(k) && k < t.tables().length - 1);
    const left = over(k);
    await watch(1, 'leaving the floor', () => document.getElementById('back')!.click());   // (a little later you're well out, behind closed glass, and the room goes)
    return { sudden, feet, across, far, left };
  });
  expect(sudden).toEqual([]);
  expect(feet.came + across.came, 'came over, or in, where you could see it').toBeGreaterThan(test.info().project.use.hasTouch ? 2 : 8);   // (a phone's picture is a third as wide)
  expect(feet.went + across.went, 'and went').toBeGreaterThan(2);
  expect(far.called, 'called over from far off').toBeGreaterThan(2);
  expect(far.again, 'and on to a third table').toBeGreaterThan(test.info().project.use.hasTouch ? 0 : 2);
  expect(far.seated, 'given the word where they sat, far off').toBeGreaterThan(2);
  expect(Math.min(far.came, far.went), 'and they were seen to go, and to be there').toBeGreaterThan(2);
  expect(left, 'had come over to your table, and were in the picture as you left').toBeGreaterThan(0);
});

test('...and half way there\'s half of them to see', async ({ page }) => {
  await enter(page, 'onepassword', '&narrate&t=3h');
  const seen = await page.evaluate(async () => {
    const t = (window as unknown as { __tohn: T }).__tohn, c = t.crowd as any, canvas = document.querySelector('canvas')!, W = 480, H = Math.round((W * canvas.height) / canvas.width);
    const small = new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true })!, step = async (n: number) => { for (let i = 0; i < n; i++) { t.frame(1 / 30, false); if (i % 10 === 9) await new Promise((r) => setTimeout(r, 4)); } };
    const shot = (dt = 1 / 30) => new Promise<Uint8ClampedArray>((r) => requestAnimationFrame(() => { t.frame(dt, true); small.drawImage(canvas, 0, 0, W, H); r(small.getImageData(0, 0, W, H).data); }));
    // (up from a table where somebody who came over has the word, on their feet: you face them, and see them go back)
    let i = -1;
    for (let k = 0; k < t.tables().length && i < 0; k++) {
      t.sit(k);
      for (let s = 0; s < 20 && i < 0; s++) { await step(30); const who = t.saying()?.who; i = c.people.findIndex((p: any) => p.name === who && !p.hidden && !p.pose.seated && !p.walk); }
    }
    if (i < 0) return null;
    t.standUp();
    for (let n = 0; n < 40 * 30 && !c.people[i].hidden; n++) await step(1);
    const at = c.people[i].pose.pos, head = t.project(at.x, 1.75, at.z), feet = t.project(at.x, 0.4, at.z), k = W / innerWidth, r = (feet.y - head.y) * 0.22;
    const x0 = Math.max(0, Math.round((head.x - r) * k)), x1 = Math.min(W, Math.round((head.x + r) * k)), y0 = Math.max(0, Math.round((head.y - r) * k)), y1 = Math.min(H, Math.round(feet.y * k));
    // how unlike that same moment without them each picture is, where they stand (the rest of the room is in both, and doesn't count)
    const seen: { see: number; of: number }[] = [], visible = c.visible;
    while (c.visible(i) && seen.length < 20) {
      const d = await shot(), see = c.visible(i);
      c.visible = (k: number) => (k === i ? 0 : visible.call(c, k)); const bare = await shot(0); c.visible = visible;
      let sum = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) for (let n = 0; n < 3; n++) sum += Math.abs(d[(y * W + x) * 4 + n] - bare[(y * W + x) * 4 + n]);
      seen.push({ see, of: sum / ((x1 - x0) * (y1 - y0) * 3) });
    }
    return seen;
  });
  expect(seen, 'somebody who came over').not.toBeNull();
  const [first] = seen!, half = seen!.filter((s) => s.see > 0.3 && s.see < 0.7);
  expect(first.of, 'they were there').toBeGreaterThan(6);
  expect(half.length, 'pictures of them half gone').toBeGreaterThan(2);
  for (const s of seen!) expect(Math.abs(s.of / first.of - s.see / first.see), `${s.see.toFixed(2)} of them: ${(s.of / first.of).toFixed(2)} of the picture`).toBeLessThan(0.06);
});

test('a table pressed on the map is where you go, though you\'re still getting up from another, or on your way over to one', async ({ page }) => {
  await enter(page, 'onepassword', '&narrate&t=2h');
  const tables = await call<{ x: number; z: number }[]>(page, 'tables');
  const busy = async () => (await call<{ busy: boolean }>(page, 'floorView')).busy;
  /** pressed in the middle of `what`: that's where you end up */
  const press = async (k: number, what: string) => {
    expect(await busy(), what).toBe(true);
    await onMap(page, tables[k]); await step(page, 130);
    const w = await call<{ x: number; z: number }>(page, 'where');
    expect(await busy()).toBe(false);
    expect(Math.hypot(w.x - tables[k].x, w.z - tables[k].z), `${what}, table ${k} pressed: beside it`).toBeLessThan(3);
  };
  await call(page, 'sit', 1); await step(page, 60);
  await call(page, 'standUp'); await step(page, 8);
  await press(9, 'getting up');
  await onMap(page, tables[1]); await step(page, 12);
  await press(14, 'on the way over to another');
});

test('whoever is speaking is seen to: their face to the lens, their mouth moving, the caption clear of every face; on foot and at a table', async ({ page }) => {
  await enter(page, 'onepassword', '&narrate&t=1h');
  /** the scene for a while, looked at every third of a second */
  const watch = (secs: number) => page.evaluate(async (secs) => {
    const t = (window as unknown as { __tohn: T }).__tohn, rows: { who: string; there: boolean; off: number; mouth: number; loud: boolean; covered: number }[] = [];
    let lips = 0, last = '';
    for (let n = 0; n < secs * 30; n++) {
      t.frame(1 / 30, false);
      if (n % 10 === 0) await new Promise((r) => setTimeout(r, 4));      // (what comes from the server gets a turn)
      const say = t.saying();
      if (!say) { last = ''; continue; }
      if (say.who !== last) { last = say.who; lips = 0; }
      const me = t.acting().find((a: { name: string }) => a.name === say.who);
      if (me) lips = Math.max(lips, me.open);
      if (n % 10 || t.floorView().busy) continue;
      const s = t.scene(), p = s.people.find((x: { name: string }) => x.name === say.who), i = t.people().find((x: { name: string }) => x.name === say.who);
      if (!p || !i) { rows.push({ who: say.who, there: false, off: 0, mouth: 0, loud: false, covered: 0 }); continue; }
      if (i.walking) continue;
      const to = Math.atan2(s.cam[0] - p.head[0], s.cam[2] - p.head[2]), a = p.facing + p.turn + Math.max(-1.1, Math.min(1.1, p.yaw)) - to;
      // the caption against every head big enough to be a face
      const c = t.caption(); let covered = 0;
      if (c?.spot) for (const h of t.heads()) {
        const q = t.project(h.x, h.y - (s.cam[1] - t.towerDebug().cam[1]) - t.towerDebug().roomY, h.z);
        if (!q || q.r < innerHeight * 0.05) continue;
        const dx = Math.max(c.x - q.x, 0, q.x - (c.x + c.w)), dy = Math.max(c.y - q.y, 0, q.y - (c.y + c.h));
        if (Math.hypot(dx, dy) < q.r * 0.6) covered++;
      }
      rows.push({ who: say.who, there: true, off: Math.abs(Math.atan2(Math.sin(a), Math.cos(a))), mouth: lips, loud: false, covered });
    }
    return rows;
  }, secs);
  const check = (rows: Awaited<ReturnType<typeof watch>>, where: string) => {
    expect(rows.length, `${where}: someone to look at`).toBeGreaterThan(20);
    const share = (f: (r: (typeof rows)[number]) => boolean) => rows.filter(f).length / rows.length;
    expect(share((r) => !r.there), `${where}: a voice with nobody there to say it`).toBeLessThan(0.03);
    expect(share((r) => r.there && r.off > 1.3), `${where}: the back or the side of a speaker's head`).toBeLessThan(0.05);
    expect(share((r) => r.covered > 0), `${where}: words over a face`).toBeLessThan(0.05);
    const people = new Map<string, number>(); for (const r of rows) people.set(r.who, Math.max(people.get(r.who) ?? 0, r.mouth));
    expect(people.size, `${where}: more than one of them`).toBeGreaterThan(1);
    expect([...people].filter(([, m]) => m < 0.15).map(([n]) => n), `${where}: spoke with their mouth shut`).toEqual([]);
  };
  check(await watch(80), 'on foot');
  await call(page, 'sit'); await step(page, 60);
  check(await watch(80), 'at a table');
});

test('words by a face go round it as the picture moves, never through it: every frame, on foot and at a table', async ({ page }) => {
  test.skip(!!test.info().project.use.hasTouch, 'a picture with room for words by a face');
  await enter(page, 'n200', '&narrate');
  /** the frames with words by a speaker's face, and those where they're inside their head */
  const watch = (secs: number) => page.evaluate(async (secs) => {
    const t = (window as unknown as { __tohn: T }).__tohn, got = { by: 0, inside: [] as string[] };
    for (let n = 0; n < secs * 30; n++) {
      t.frame(1 / 30, false);
      if (n % 10 === 0) await new Promise((r) => setTimeout(r, 4));      // (what comes from the server gets a turn)
      const c = t.caption(), who = c?.spot && c.w ? t.saying()?.mouth : null, h = who && t.heads().find((p: { name: string }) => p.name === who);
      const q = h && t.project(h.x, h.y - (t.scene().cam[1] - t.towerDebug().cam[1]) - t.towerDebug().roomY, h.z);
      if (!q) continue;
      got.by++;
      const far = Math.hypot(Math.max(c.x - q.x, 0, q.x - (c.x + c.w)), Math.max(c.y - q.y, 0, q.y - (c.y + c.h))) / q.r;
      if (far < 0.95) got.inside.push(`${(n / 30).toFixed(1)} s, ${who}: ${far.toFixed(2)}`);
    }
    return got;
  }, secs);
  const check = (got: Awaited<ReturnType<typeof watch>>, where: string) => { expect(got.by, `${where}: words by a face`).toBeGreaterThan(500); expect(got.inside, where).toEqual([]); };
  check(await watch(80), 'on foot');
  await call(page, 'sit'); await step(page, 60);
  check(await watch(80), 'at a table');
});

test('words being read at the bottom of the picture aren\'t snatched up by a face, however fast the camera is flying: only a cut, or the next line, moves them', async ({ page }) => {
  test.skip(!!test.info().project.use.hasTouch, 'a picture with room for words by a face');
  await page.goto(`/?record&manual&webgl&data=/fx/n800/live/&play=${PLAY}&narrate`);
  await page.waitForFunction(() => (window as unknown as W).__ready === true);
  await call(page, 'enter', 0);
  // (from where you land: whoever is first starts while you're still coming down)
  await until(page, 'landed', () => document.getElementById('card')!.classList.contains('go'), null, 30, 1 / 30); await named(page);
  const got = await page.evaluate(async () => {
    const t = (window as unknown as { __tohn: T }).__tohn, subs = document.getElementById('subs')!, got = { low: 0, fast: 0, beside: 0, snatched: [] as string[] };
    let line = '', up = 0, spot = 0, cuts = 0, cam: number[] = t.scene().cam, left = 0, to = 0;
    for (let n = 0; n < 60 * 30; n++) {
      t.frame(1 / 30, false);
      if (n % 6 === 0) await new Promise((r) => setTimeout(r, 4));
      const c = t.caption(), v = t.floorView(), key = t.saying() && subs.classList.contains('show') ? `${subs.textContent} ${c.line}` : '', at: number[] = t.scene().cam;
      if (key && c.spot) got.beside++;
      if (!key || key !== line) up = 0;
      else if ((up += 1 / 30) > 0.8 && !spot) {
        got.low++; if (Math.hypot(at[0] - cam[0], at[2] - cam[2]) > 0.1) got.fast++;
        if (c.spot && v.cuts === cuts) got.snatched.push(`${(n / 30).toFixed(1)} s, ${up.toFixed(1)} s into a line`);
        // (words down there, and off you go: over to where they're being said, or to the next table along)
        if (n - left > 90) { left = n; const s = t.floorSpeaking()?.table; t.goTo(s !== undefined && to++ % 2 ? s : to % t.tables().length); }
      }
      line = key; spot = c.spot; cuts = v.cuts; cam = at;
    }
    return got;
  });
  expect(got.low, 'frames of words being read down there').toBeGreaterThan(30);
  expect(got.fast, 'with the camera at 3 m a second or more').toBeGreaterThan(30);
  expect(got.beside, 'frames of words by a face, when they come to one').toBeGreaterThan(30);
  expect(got.snatched).toEqual([]);
});

test('a quote: the name by a face is the name of whoever has that face; on foot they read it out, at the table the one quoted says it again', async ({ page }) => {
  // everyone is brief, and every answer starts with a line of what it answers, in that person's voice (as the server voices one)
  const answers = new Map(FLOOR.tables.flatMap((t) => t.turns.map((u) => [u.id, t.turns.find((x) => x.id === u.replyTo)?.by] as const)));
  await page.route((u) => /^\/fx\/onepassword\/live\/c\//.test(u.pathname), async (r) => {
    const side = await (await r.fetch()).json(), who = answers.get(+/c\/(\d+)\./.exec(r.request().url())![1]);
    await r.fulfill({ json: { ...side, clips: [...(who ? [{ ...side.clips[0], who }] : []), side.clips[0]] } });
  });
  await enter(page, 'onepassword', '&narrate&t=1h');
  /** the lines said in a while: whose words, whose comment, whose mouth moved and how far, and the name they were given */
  const lines = (secs: number) => page.evaluate(async (secs) => {
    const t = (window as unknown as { __tohn: T }).__tohn, rows: { who: string; by: string; mouth: string | null; open: number; name: string; also: string }[] = [];
    let key = '';
    for (let n = 0; n < secs * 30; n++) {
      t.frame(1 / 30, false);
      if (n % 10 === 0) await new Promise((r) => setTimeout(r, 4));
      const say = t.saying(), el = document.querySelector('#subs .who');
      if (!say || !el) { key = ''; continue; }
      const now = `${say.id} ${say.who} ${say.mouth}`;
      if (now !== key) { key = now; rows.push({ who: say.who, by: say.by, mouth: say.mouth, open: 0, name: el.firstChild!.textContent!, also: el.querySelector('.to')?.textContent?.trim() ?? '' }); }
      const r = rows[rows.length - 1]; r.open = Math.max(r.open, t.acting().find((a: { name: string }) => a.name === r.mouth)?.open ?? 0);
    }
    return rows;
  }, secs);
  const check = (rows: Awaited<ReturnType<typeof lines>>, where: string) => {
    const quotes = rows.filter((r) => r.who !== r.by && r.mouth);
    expect(quotes.length, `${where}: quotes to hear`).toBeGreaterThan(2);
    expect(rows.filter((r) => r.mouth && r.name !== r.mouth), `${where}: somebody else's name by a face`).toEqual([]);
    expect(quotes.filter((r) => r.also !== (r.mouth === r.who ? '' : `quoting ${r.who}`)), `${where}: whose words they are`).toEqual([]);
    expect(quotes.filter((r) => r.open < 0.15), `${where}: said with a shut mouth`).toEqual([]);
    return quotes;
  };
  const foot = check(await lines(90), 'on foot');
  expect(foot.every((r) => r.mouth === r.by), 'whoever is quoting reads it out').toBe(true);
  await call(page, 'sit'); await step(page, 60);
  expect(check(await lines(90), 'at a table').some((r) => r.mouth === r.who), 'the one quoted says it again').toBe(true);
  // paused, and moved along: the words are there to read, with the same name as they'd have if they were being said
  await page.keyboard.press(' '); await step(page, 3);
  await page.getByRole('slider', { name: /timeline/ }).focus();
  const read: { by: string; who?: string; here: boolean; name: string; also: string }[] = [];
  for (let k = 0; k < 10; k++) {
    await page.keyboard.press('ArrowRight'); await page.waitForTimeout(450); await step(page, 2);
    const r = await page.evaluate(() => {
      const t = (window as unknown as { __tohn: T }).__tohn, u = t.turns()[t.position().k], el = document.querySelector('#subs.show .who');
      return el && { id: u.id as number, by: u.by as string, here: t.heads().filter((h: { table: boolean }) => h.table).map((h: { name: string }) => h.name) as string[], name: el.firstChild!.textContent!, also: el.querySelector('.to')?.textContent?.trim() ?? '' };
    });
    if (r) read.push({ by: r.by, who: answers.get(r.id), here: r.here.includes(answers.get(r.id) ?? ''), name: r.name, also: r.also });
  }
  const quoted = read.filter((r) => r.who && r.who !== r.by);
  expect(quoted.some((r) => !r.here), 'somebody quoted who isn\'t at the table').toBe(true);
  expect(quoted.filter((r) => (r.here ? r.name !== r.who || r.also : r.name !== r.by || r.also !== `quoting ${r.who}`)), 'paused').toEqual([]);
});

test('a link someone brings up floats over their hair, not across a face, however close the lens is, as they come over to say it and as they get up; written out in what they say, it stays in its place too', async ({ page }) => {
  // (everyone starts with one, written out: a word wider than any caption, with nowhere a browser would break it; and every
  // other comment is angry enough to get up for)
  const url = 'https://example.github.io/somewhere/thatgoes/onandonfor/longerthanacaptioniswide.html';
  let late: Promise<void> | undefined, come = () => {};
  await page.route((u) => /^\/fx\/onepassword\/live\/c\//.test(u.pathname), async (r) => {
    const side = await (await r.fetch()).json();
    const angry = +/c\/(\d+)\./.exec(r.request().url())![1] % 2 ? {} : { emotion: 'angry', stance: 'disagree', intensity: 0.95 };
    await late;
    await r.fulfill({ json: { ...side, ...angry, links: [{ url, domain: 'example.com', text: url }], clips: side.clips.map((c: object, i: number) => (i ? c : { ...c, t: `Look at ${url} for this` })) } });
  });
  await fixed(page);
  await enter(page, 'onepassword', '&narrate&t=1h');
  // (the first words are slow to come: the lens has settled on the table by then, and whoever says them has to walk up to it)
  late = new Promise((r) => { come = r; });
  await call(page, 'sit'); await step(page, 60); come();
  const got = await page.evaluate(async () => {
    const t = (window as unknown as { __tohn: T }).__tohn, $ = (id: string) => document.getElementById(id)!, link = $('placard'), bar = $('floorbar'), subs = $('subs');
    const rows: { near: number; size: number; close: boolean; under: boolean; coming: boolean; up: boolean }[] = [], over: number[] = []; let hidden = 0, longest = 0;
    for (let n = 0; n < 60 * 30; n++) {
      t.frame(1 / 30, false);
      if (n % 10 === 0) await (window as unknown as { __here: () => Promise<void> }).__here();
      // (nobody's mouth moves yet: they're still on their way)
      const say = t.saying(), who = say && (say.mouth ?? say.by), h = link.classList.contains('show') && link.style.opacity !== '0' && say && t.heads().find((p: { name: string }) => p.name === who);
      const q = h && t.project(h.x, h.y - (t.scene().cam[1] - t.towerDebug().cam[1]) - t.towerDebug().roomY, h.z);
      if (!q) continue;
      const b = link.getBoundingClientRect();
      rows.push({ near: Math.hypot(Math.max(b.left - q.x, 0, q.x - b.right), Math.max(b.top - q.y, 0, q.y - b.bottom)) / q.r, size: (2 * q.r) / innerHeight, close: q.r > innerHeight * 0.09, under: b.top < bar.getBoundingClientRect().bottom,
        coming: !say.mouth, up: t.acting().find((a: { name: string }) => a.name === who)?.stand > 0.9 });
      // the words themselves, not only the box they're in
      if (n % 5) continue;
      const words = document.createRange(), box = subs.getBoundingClientRect(); words.selectNodeContents(subs);
      const lines = [...words.getClientRects()].filter((w) => w.width);
      over.push(...lines.map((w) => Math.max(box.left - w.left, w.right - box.right)));
      hidden = lines.some((w) => w.left < b.right && w.right > b.left && w.top < b.bottom && w.bottom > b.top) ? hidden + 5 / 30 : 0; longest = Math.max(longest, hidden);
    }
    return { rows, over, longest };
  });
  const { rows, over, longest } = got;
  // (nobody's seen coming in a phone's narrow picture: they're simply there)
  for (const [what, n] of [['close', 60], ['up', 30], ['coming', test.info().project.use.hasTouch ? -1 : 5]] as const) expect(rows.filter((r) => r[what]).length, `frames of them ${what}`).toBeGreaterThan(n);
  expect(Math.max(...rows.map((r) => r.size)), 'how much of the picture\'s height their head takes up at most (there\'d be no room for words)').toBeLessThan(0.68);
  expect(rows.filter((r) => r.near < 0.8).length, 'frames of it across a face').toBe(0);
  expect(rows.filter((r) => r.near > 3.5).length, 'or away from whoever brought it up').toBe(0);
  expect(rows.filter((r) => r.under).length, 'or up under the title').toBe(0);
  expect(over.length).toBeGreaterThan(50); expect(Math.max(...over), 'px of words outside the caption').toBeLessThan(2);
  expect(longest, 'seconds of words under the link itself (it may go past them)').toBeLessThan(0.7);
  // their head at the very top of the picture, no room for it over their hair; and then nobody showing it at all: a link
  // that can't be seen isn't there to be pressed
  const pressed = () => page.evaluate(async () => {
    await new Promise((r) => setTimeout(r, 400));                        // (it fades, in the page's own time)
    const link = document.getElementById('placard')!, b = link.getBoundingClientRect();
    return { on: link.classList.contains('show'), seen: +getComputedStyle(link).opacity > 0.01, there: b.width > 20 && b.top >= 0 && b.bottom < innerHeight, hit: link.contains(document.elementFromPoint((b.left + b.right) / 2, (b.top + b.bottom) / 2)) };
  });
  await until(page, 'a link up', (t) => document.getElementById('placard')!.classList.contains('show') && !!t.saying()?.mouth);
  /** the lens on whoever brought it up, their head in the middle of the picture or (1) at the very top */
  const head = (top: number) => page.evaluate((top) => {
    const t = (window as unknown as { __tohn: T }).__tohn, h = t.heads().find((p: { name: string }) => p.name === t.saying().mouth), y = h.y - t.towerDebug().roomY - (t.scene().cam[1] - t.towerDebug().cam[1]);
    // (twice: how much a lens takes in depends on the shape of the screen)
    for (const down of [0.6, 0]) { t.lens(h.x + 1.6, y, h.z, h.x, y - top * (down || 1.6 * 0.88 * Math.tan((t.fov() * Math.PI) / 360)), h.z, 50); t.frame(0.0001, false); }
  }, top);
  await head(1); expect(await pressed(), 'no room for it').toEqual({ on: true, seen: false, there: true, hit: false });
  await head(0); expect(await pressed(), 'there to be pressed').toEqual({ on: true, seen: true, there: true, hit: true });
  // (back in the audience since, and somebody new in their place: it isn't the newcomer's)
  const moved = await page.evaluate(() => {
    const t = (window as unknown as { __tohn: T }).__tohn, people = (t.crowd as any).people, i = t.speaking().i, them = people[i];
    const at = () => { t.frame(0.0001, false); const b = document.getElementById('placard')!.getBoundingClientRect(); return [b.left, b.top]; }, far = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const was = at(); people[i] = { ...them, name: 'somebody new' }; const then = at(); people[i] = them; return { new: far(then, was), back: far(at(), was) };
  });
  expect(moved.new, 'px from the newcomer').toBeGreaterThan(40); expect(moved.back).toBeLessThan(4);
  await call(page, 'standUp');
  expect(await pressed(), 'nobody showing it').toMatchObject({ on: false, seen: false, hit: false });
});

test('whoever gets up to say something is who you see, though they begin with what they\'re answering, in the voice of whoever said it', async ({ page }) => {
  test.skip(!!test.info().project.use.hasTouch, 'once will do');
  const answers = new Map(FLOOR.tables.flatMap((t) => t.turns.map((u) => [u.id, t.turns.find((x) => x.id === u.replyTo)?.by] as const)));
  await page.route((u) => /^\/fx\/onepassword\/live\/c\//.test(u.pathname), async (r) => {
    const side = await (await r.fetch()).json(), who = answers.get(+/c\/(\d+)\./.exec(r.request().url())![1]);
    await r.fulfill({ json: { ...side, clips: [...(who ? [{ ...side.clips[0], who }] : []), side.clips[0]] } });
  });
  await fixed(page);
  await enter(page, 'onepassword', '&narrate&t=2h&force=angry');
  // (from the moment the camera is on somebody getting up: the first shot after it, if somebody else's words are still being said)
  const up = await page.evaluate(async () => {
    const t = (window as unknown as { __tohn: T }).__tohn, here = (window as unknown as { __here: () => Promise<void> }).__here, out: { by: string; mouth: string; shot: string }[] = [];
    for (const k of [0, 2, 3]) {
      t.sit(k); let was = t.shot() as string;
      for (let n = 0; n < 1500; n++) {
        if (n % 10 === 0) await here();
        t.frame(1 / 30, false);
        const shot = t.shot() as string, l = t.saying(); if (shot === was) continue;
        if (was.startsWith('rise') && l && l.mouth && l.mouth !== l.by && l.left > 0.5) out.push({ by: l.by, mouth: l.mouth, shot });
        was = shot;
      }
      t.standUp(); for (let n = 0; n < 60; n++) t.frame(1 / 30, false);
    }
    return out;
  });
  expect(up.length, 'people who got up and began with a quote').toBeGreaterThan(2);
  expect(up.filter((u) => !u.shot.includes(u.by)), 'and the camera went to somebody else').toEqual([]);
});

for (const how of ['as they are', 'everybody brief', 'everybody brief, and up out of their chair']) test(`table after table, ${how}: nobody is a face that flashes by, and no cut only makes the picture twitch`, async ({ page }) => {
  test.skip(!!test.info().project.use.hasTouch, 'once will do');
  // (two to three seconds each: the view of the whole table is up for as long, and somebody has a word left by then)
  if (how.includes('brief')) await page.route((u) => /^\/fx\/onepassword\/live\/c\//.test(u.pathname), async (r) => {
    const side = await (await r.fetch()).json(), c = side.clips[0], d = 1.6 + (+/c\/(\d+)\./.exec(r.request().url())![1] % 7) * 0.25, n = Math.round(d * 30);
    await r.fulfill({ json: { ...side, dur: d, clips: [{ ...c, d, env: c.env.slice(0, n), shape: c.shape.slice(0, n) }] } });
  });
  await fixed(page);
  await enter(page, 'onepassword', `&narrate&t=2h${how.includes('chair') ? '&force=angry' : ''}`);
  const got = await page.evaluate(async () => {
    const t = (window as unknown as { __tohn: T }).__tohn, here = (window as unknown as { __here: () => Promise<void> }).__here;
    const shots: { shot: string; for: number; then: string; said: string }[] = [], twitches: string[] = [];
    for (const k of [0, 2, 3, 0]) {
      t.sit(k);
      let cuts = t.floorView().cuts as number, on: { shot: string; at: number; said: string } | null = null, was = t.scene() as { cam: number[]; target: number[]; fov: number };
      for (let n = 0; n < 1200; n++) {
        if (n % 10 === 0) await here();
        t.frame(1 / 30, false);
        const is = t.scene() as typeof was, now = t.floorView().cuts as number;
        if (t.mode() === 'table' && now !== cuts) {
          const l = t.saying(), shot = t.shot() as string, said = l ? `${l.mouth} ${l.left.toFixed(1)}` : 'nobody';
          if (on) shots.push({ shot: on.shot, for: (n - on.at) / 30, then: shot, said: on.said });
          const way = (s: typeof was) => s.target.map((v, i) => v - s.cam[i]), a = way(was), b = way(is), turned = Math.acos(Math.min(1, a.reduce((s, v, i) => s + v * b[i], 0) / Math.hypot(...a) / Math.hypot(...b)));
          if (on && Math.hypot(...is.cam.map((v, i) => v - was.cam[i])) < 0.3 && turned < 0.09 && Math.abs(is.fov - was.fov) < 3) twitches.push(`${on.shot} > ${shot}`);
          on = { shot, at: n, said };
        }
        cuts = now; was = is;
      }
      t.standUp(); for (let n = 0; n < 120; n++) { if (n % 10 === 0) await here(); t.frame(1 / 30, false); }
    }
    return { shots, twitches };
  });
  expect(got.shots.length, 'cuts seen').toBeGreaterThan(20);
  if (how.includes('chair')) for (const [kind, n] of [['rise', 8], ['hero', 2]] as const) expect.soft(got.shots.filter((s) => s.shot.startsWith(kind)).length, kind).toBeGreaterThan(n);
  expect.soft(got.shots.filter((s) => s.for < 0.95), 'shots nobody had the time to look at').toEqual([]);
  expect(got.twitches, 'cuts to where the camera already was').toEqual([]);
});

test('somebody who takes the place in front of the lens doesn\'t hide whoever is speaking: the camera finds another angle, once', async ({ page }) => {
  await fixed(page);
  await enter(page, 'onepassword', '&narrate&t=1h');
  await call(page, 'sit');
  const got = await page.evaluate(async () => {
    const t = (window as unknown as { __tohn: T }).__tohn, crowd = t.crowd as any;
    const step = async (n: number) => { for (let i = 0; i < n; i++) { if (i % 10 === 0) await (window as unknown as { __here: () => Promise<void> }).__here(); t.frame(1 / 30, false); } };
    const speaker = () => crowd.index(t.saying()?.mouth ?? ''), head = (i: number) => { const h = crowd.headPos(i); return [h.x, h.y, h.z]; };
    /** how far the nearest other head is from the line between the lens and their face */
    const clear = () => {
      const a = t.scene().cam as number[], b = head(speaker()), ab = b.map((v, k) => v - a[k]), len = ab.reduce((s, v) => s + v * v, 0);
      return Math.min(...t.heads().filter((h: { name: string }) => h.name !== t.saying().mouth).map((h: { x: number; y: number; z: number }) => { const c = [h.x, h.y, h.z], k = ab.reduce((s, v, i) => s + v * (c[i] - a[i]), 0) / len; return k > 0 && k < 0.93 ? Math.hypot(...a.map((v, i) => v + ab[i] * k - c[i])) : 9; }));
    };
    /** is the picture whoever is speaking, up close? */
    const theirs = () => { const s = t.shot(), by = t.saying()?.mouth; return !!by && s.includes(by) && /^(single|medium)/.test(s); };
    /** on to such a shot that has stayed for a second and a half, with this much of their line left (s) */
    const close = async (from = 0, to = Infinity) => {
      let was = '', held = 0;
      for (let n = 0; n < 2400; n++) {
        await step(1); held = theirs() && t.shot() === was ? held + 1 : 0; was = t.shot();
        if (held >= 45 && t.saying().left > from && t.saying().left <= to) return true;
      }
      return false;
    };
    /** a while of the same comment: how often one shot of them gives way to another (a look at a listener, and back, isn't that;
     *  `same`: the camera set down where it was already is) */
    const cutsIn = async (frames: number, same = false) => {
      const id = t.saying().id; let cuts = 0;
      for (let n = 0; n < frames && t.saying()?.id === id; n++) {
        const [x, y, z] = t.scene().cam as number[], was = theirs(), before = t.floorView().cuts as number; await step(1); const c = t.scene().cam as number[];
        if (was && theirs() && t.saying().id === id && (same ? t.floorView().cuts > before : Math.hypot(c[0] - x, c[1] - y, c[2] - z) > 0.3)) cuts++;
      }
      return cuts;
    };
    /** somebody's head, half a metre from the lens, right in the way (as from a chair beside it), until they're put back */
    const inTheWay = () => {
      const cam = t.scene().cam as number[], me = speaker(), them = head(me), other = crowd.people.findIndex((p: { hidden: boolean }, i: number) => !p.hidden && i !== me), p = crowd.people[other], h = head(other), far = 0.55 / Math.hypot(...them.map((v, i) => v - cam[i]));
      const at = cam.map((v, i) => v + (them[i] - v) * far), pos = p.pose.pos.clone();
      p.pose.pos.set(pos.x + at[0] - h[0], pos.y + at[1] - h[1], pos.z + at[2] - h[2]);
      return () => p.pose.pos.copy(pos);
    };
    const out: { alone: number; put: number; after: number; cuts: number }[] = [], round: number[] = [], soon: { put: number; cuts: number }[] = [];
    for (let k = 0; k < 6 && out.length < 3 && await close(2.5); k++) {
      const alone = clear(), me = speaker(), back = inTheWay(), put = clear(), cuts = await cutsIn(30);
      if (t.saying()?.mouth && speaker() === me) out.push({ alone, put, after: clear(), cuts });
      back(); await step(90);
    }
    // the same with the end of the line in sight: the next cut is that other angle
    for (let k = 0; k < 3 && await close(0.6, 0.9); k++) { const left = t.saying().left, back = inTheWay(); soon.push({ put: clear(), cuts: await cutsIn(Math.floor(left * 30) - 1) }); back(); await step(30); }
    // everybody else right round their head: no angle is clear, from however high up
    for (let k = 0; k < 4 && await close(); k++) {
      const me = speaker(), them = head(me), others = crowd.people.filter((p: { hidden: boolean }, i: number) => !p.hidden && i !== me), was = others.map((p: any) => p.pose.pos.clone());
      others.forEach((p: any, k: number) => { const a = (k / others.length) * Math.PI * 2, h = head(crowd.people.indexOf(p)), q = p.pose.pos; q.set(q.x + them[0] + Math.sin(a) * 0.28 - h[0], q.y + them[1] - h[1], q.z + them[2] + Math.cos(a) * 0.28 - h[2]); });
      round.push(await cutsIn(150, true));
      others.forEach((p: any, k: number) => p.pose.pos.copy(was[k])); await step(60);
    }
    return { out, round, soon };
  });
  expect(got.out.length, 'times it was tried').toBeGreaterThan(1);
  expect(got.soon.length, 'times the line was nearly over').toBeGreaterThan(1);
  for (const g of got.soon) { expect(g.put, 'somebody in the way').toBeLessThan(0.05); expect(g.cuts, 'cuts just before the next one').toBe(0); }
  expect(got.round.length, 'times there was no clear angle').toBeGreaterThan(2); expect(Math.max(...got.round), `cuts in five seconds of it: the camera doesn't go on looking (${got.round})`).toBeLessThan(3);
  for (const g of got.out) {
    // (metres between the line from the lens to their face and the nearest other head)
    expect(g.alone, 'a clear view to begin with').toBeGreaterThan(0.17); expect(g.put, 'and then not').toBeLessThan(0.05);
    expect(g.cuts, 'cuts in the second after').toBe(1); expect(g.after, 'a clear view again').toBeGreaterThan(0.25);
  }
});

test('the camera is never put behind a chair somebody is about to take: nobody comes in with the back of their head all over the picture', async ({ page }) => {
  await fixed(page);
  await enter(page, 'n200', '&narrate');
  const came = await page.evaluate(async () => {
    const t = (window as unknown as { __tohn: T }).__tohn, here = (window as unknown as { __here: () => Promise<void> }).__here, tables = new Map<number, number[]>(), came: { who: string; shot: string; size: number }[] = [];
    for (const c of t.floorComments()) tables.set(c.table, [...(tables.get(c.table) ?? []), c.at]);
    // every table of a few people from its first comment on: they come in one by one, and most have a chair there
    for (const [k, at] of tables) {
      if (at.length < 4) continue;
      if (t.mode() === 'table') { t.standUp(); for (let n = 0; n < 40; n++) t.frame(1 / 30, false); }
      t.floorAt(at[0]); t.sit(k);
      let was: number[] | null = null, there = new Set<string>(), news = new Map<string, { who: string; shot: string; size: number }>();
      for (let n = 0; n < 750; n++) {
        t.frame(1 / 30, false); if (n % 10 === 0) await here();
        const { cam, target, fov } = t.scene() as { cam: number[]; target: number[]; fov: number }, heads = t.heads() as { name: string; x: number; y: number; z: number }[], shot = t.shot() as string;
        if (!was || Math.hypot(...cam.map((v, i) => v - was![i])) > 0.3) { there = new Set(heads.map((h) => h.name)); news = new Map(); }
        was = cam;
        const to = target.map((v, i) => v - cam[i]), up = Math.tan((fov * Math.PI) / 360), half = Math.atan(up * innerWidth / innerHeight);
        for (const h of heads) {
          if (there.has(h.name) || shot.includes(h.name)) continue;
          if (!news.has(h.name)) { news.set(h.name, { who: h.name, shot, size: 0 }); came.push(news.get(h.name)!); }
          // how much of the picture's height their head is, if any of it is in there
          const v = [h.x - cam[0], h.y - cam[1], h.z - cam[2]], d = Math.hypot(...v), off = Math.acos(Math.max(-1, Math.min(1, v.reduce((s, x, i) => s + x * to[i], 0) / d / Math.hypot(...to)))), one = news.get(h.name)!;
          if (off < half + Math.asin(Math.min(1, 0.19 / d)) * 0.3) one.size = Math.max(one.size, 0.19 / d / up);
        }
      }
    }
    return came;
  });
  expect(came.length, 'people who came in while the camera was on somebody else').toBeGreaterThan(20);
  expect(came.filter((c) => c.size > 0).length, 'into the picture').toBeGreaterThan(2);
  expect(came.filter((c) => c.size > 0.44), 'and all over it').toEqual([]);
});

test('code somebody shows is there to read as they talk, without the step in it was written with, and what they say goes round it', async ({ page }) => {
  // (every comment shows some, stepped in as Hacker News asks for it, and enough of it to be in the way)
  const more = Array.from({ length: 8 }, (_, i) => `      python${i + 2}.7: this one is deprecated now - you want to try python${i + 3}`).join('\n');
  await page.route((u) => /^\/fx\/onepassword\/live\/c\//.test(u.pathname), async (r) => {
    const side = await (await r.fetch()).json(), clips = side.clips.map((c: { t: string }) => ({ ...c, t: `    ${c.t}` }));
    await r.fulfill({ json: { ...side, clips, code: clips.map((c: { t: string }) => `${c.t.slice(0, 44)}\n${more}`) } });
  });
  await enter(page, 'onepassword', '&narrate');
  const got = await page.evaluate(async () => {
    const t = (window as unknown as { __tohn: T }).__tohn, panel = document.getElementById('code')!, subs = document.getElementById('subs')!;
    let up = 0, across = 0, longest = 0, text = '';
    for (const table of [4, 2]) {
      t.sit(table);
      for (let n = 0; n < 40 * 30; n++) {
        t.frame(1 / 30, false);
        if (n % 10 === 0) await new Promise((r) => setTimeout(r, 4));
        if (n % 5) continue;
        if (!panel.classList.contains('show') || !subs.classList.contains('show')) { across = 0; continue; }
        up++; text = panel.textContent!;
        const b = panel.getBoundingClientRect(), words = document.createRange(); words.selectNodeContents(subs);
        across = [...words.getClientRects()].some((w) => w.width && w.left < b.right && w.right > b.left && w.top < b.bottom && w.bottom > b.top) ? across + 5 / 30 : 0; longest = Math.max(longest, across);
      }
    }
    return { up, longest, text };
  });
  expect(got.up, 'code to read').toBeGreaterThan(200);
  expect(got.text, 'its own steps in, and no other').toMatch(/^\S.*\n  python2\.7: .*\n  python3\.7: /);
  expect(got.longest, 'seconds of words across it').toBeLessThan(0.7);
});

test('a note has its place to itself: no table\'s sign shows through it', async ({ page }) => {
  await enter(page, 'onepassword', '&narrate&t=6h');
  for (const who of ['akmarinov', 'Angostura', 'pishpash']) {     // (one short comment each, said to the end: a note says that was all)
    await call(page, 'profile', who);
    const b = page.getByRole('button', { name: 'Hear their comment' });
    await (test.info().project.use.hasTouch ? b.tap() : b.click());
    await until(page, 'all of it', (t) => !t.hearing(), null, 60);
    await expect(page.locator('#toast')).toHaveText(`That’s all ${who} said here. Everyone again`);
    // (the window made narrower while it's up: it's somewhere else then)
    if (who === 'pishpash' && !test.info().project.use.hasTouch) await page.setViewportSize({ width: 900, height: 720 });
    const got = await page.evaluate(() => {
      const t = (window as unknown as { __tohn: T }).__tohn, note = document.getElementById('toast')!, out = { frames: 0, under: [] as string[] };
      for (let i = 0; i < 60 && note.classList.contains('show'); i++, out.frames++) {
        t.frame(1 / 30, false);
        const b = note.getBoundingClientRect();
        for (const l of document.querySelectorAll('.tlabel.on')) { const q = l.getBoundingClientRect(); if (q.left < b.right && q.right > b.left && q.top < b.bottom && q.bottom > b.top) out.under.push(`${i}: ${l.textContent}`); }
      }
      return out;
    });
    expect(got.frames, 'the note was up').toBeGreaterThan(40);
    expect(got.under, who).toEqual([]);
  }
});

for (const [width, height] of [[844, 390], [667, 375]]) test(`on a phone on its side (${width} × ${height}), the first time you come: the words are never across the face of whoever says them, or under the map`, async ({ page }) => {
  test.skip(!test.info().project.use.hasTouch, 'a phone');
  await page.setViewportSize({ width, height });
  await page.route((u) => u.pathname.endsWith('/onepassword/live/head.json'), async (r) => {
    const head = await (await r.fetch()).json(); head.stories[head.tower[0]][0] = 'Ask HN: What would you have to see before you moved every password you have to somewhere else?';
    await r.fulfill({ json: head });
  });
  await page.goto(`/?record&manual&webgl&data=/fx/onepassword/live/&play=${PLAY}&narrate`);
  await page.waitForFunction(() => (window as unknown as W).__ready === true);
  const got = await page.evaluate(async () => {
    const t = (window as unknown as W).__tohn as T, $ = (id: string) => document.getElementById(id)!, subs = $('subs'), wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const rows: { at: number; who: string; card: boolean; seat: boolean; over: string }[] = [];
    t.enter(0);
    for (let n = 0; n < 900 && !$('card').classList.contains('go'); n++) { t.frame(1 / 30, false); if (n % 5 === 4) await wait(0); }
    /** the lines of text in an element, as they are on the screen, and whether any comes nearer than `by` to a point */
    const wordsIn = (el: HTMLElement) => { const r = document.createRange(); r.selectNodeContents(el); return [...r.getClientRects()].filter((q) => q.width > 1); };
    const across = (words: DOMRect[], x: number, y: number, by: number) => words.some((w) => Math.hypot(Math.max(w.left - x, 0, x - w.right), Math.max(w.top - y, 0, y - w.bottom)) < by);
    const map = () => { const m = $('map').getBoundingClientRect(); return [m.left + m.width / 2, m.top + m.height / 2, m.width / 2 - 2] as const; };
    for (let n = 0; n < 12; n++) t.frame(1 / 30, false);
    await wait(500);
    const title = { lines: wordsIn($('card')).length, map: map()[2] > 30 && +getComputedStyle($('map')).opacity > 0.5, under: across(wordsIn($('card')), ...map()) };
    for (let n = 1; n <= 30 * 16; n++) {
      t.frame(1 / 30, false);
      if (n % 15) continue;
      await wait(300);                                     // (it slides to its place in the page's own time)
      const say = t.saying(), h = subs.classList.contains('show') && say && t.heads().find((x: { name: string }) => x.name === say.who);
      if (!h || t.floorView().busy) continue;
      // the words themselves (the box they're in is as wide as the picture), the middle of the face, the round map
      const words = wordsIn(subs), q = t.project(h.x, h.y - (t.scene().cam[1] - t.towerDebug().cam[1]) - t.towerDebug().roomY, h.z);
      rows.push({ at: n / 30, who: say.who, card: $('timeline').dataset.state === 'open', seat: $('sitdown').classList.contains('show'),
        over: [q && across(words, q.x, q.y, q.r * 0.7) && 'their face', across(words, ...map()) && 'the map'].filter(Boolean).join(', ') });
    }
    return { title, rows };
  });
  expect(got.title, 'the floor\'s name, a long one, beside the map').toEqual({ lines: expect.any(Number), map: true, under: false });
  expect(got.title.lines).toBeGreaterThan(2);
  expect(got.rows.length, 'somebody to look at').toBeGreaterThan(8);
  expect(got.rows.some((r) => r.card && r.seat), 'the line showing itself, with a seat on offer').toBe(true);
  expect(got.rows.filter((r) => r.over)).toEqual([]);
});

test('someone whose hour is up while they\'re speaking finishes, in the room', async ({ page }) => {
  // five people over a day: more than an hour goes by between most of what they say
  await enter(page, 'n5', '&narrate');
  const comments = await call<{ id: number; at: number; by: string }[]>(page, 'floorComments');
  const late = comments.filter((c, i) => comments[i + 1] && comments[i + 1].at - c.at > 3700 && !comments.slice(i + 1).some((d) => d.by === c.by && d.at - c.at < 3600));
  expect(late.length).toBeGreaterThan(1);
  let seen = 0, steps = 0;
  const done = new Set<number>();
  while (steps++ < 700 && done.size < comments.length - 1) {
    await step(page, 8);
    const sp = await call<{ id: number; by: string; at: unknown } | null>(page, 'floorSpeaking');
    if (!sp) continue;
    done.add(sp.id);
    if (!late.some((c) => c.id === sp.id)) continue;
    expect(sp.at, `${sp.by} is there to say it`).not.toBeNull();
    expect((await call<{ name: string }[]>(page, 'heads')).some((h) => h.name === sp.by), `${sp.by} is seen`).toBe(true);
    seen++;
  }
  expect(seen, 'looked at while they spoke').toBeGreaterThan(20);
});

test('the other tables talk among themselves, people who are there, never the table that has the floor; the room sounds as full as it is', async ({ page }) => {
  await enter(page, 'onepassword', '&narrate&t=2h');
  const talkers = new Set<string>();
  let tables = 0;
  for (let k = 0; k < 40; k++) {
    await step(page, 15);
    const sp = await call<{ table: number } | null>(page, 'floorSpeaking');
    const wrong = await page.evaluate((mine) => {
      const on = (window as unknown as { __tohn: T }).__tohn.chatter().filter((c: { talking: boolean; who: number }) => c.talking && c.who >= 0);
      return { mine: on.some((c: { k: number }) => c.k === mine), n: on.length, who: on.map((c: { k: number; who: number }) => `${c.k}:${c.who}`) };
    }, sp?.table ?? -1);
    expect(wrong.mine, 'the table with the floor listens').toBe(false);
    tables = Math.max(tables, wrong.n); wrong.who.forEach((w: string) => talkers.add(w));
  }
  expect(tables, 'several at once').toBeGreaterThan(2);
  expect(talkers.size, 'taking turns').toBeGreaterThan(tables);
});
