// What it looks like, measured on the picture itself: the city lit all the way round, a night sky over the hall that is the
// night's, no snow indoors, white hair that's still hair under its lamp, and words you can read whatever is behind them.
import { test, expect, type Page } from '@playwright/test';
import { PLAY, step, bend, call, enter, fixed, named, until, type W } from './room/drive.ts';

type T = Record<string, (...a: any[]) => any>;
/** the pictures are counted on a desktop's screen; a phone draws the same scene */
const deskOnly = () => test.skip(!!test.info().project.use.hasTouch, 'the same picture on a phone');
/** in the page: `__shot(dt)` is the scene as drawn now, `dt` seconds on, as pixels */
const camera = (page: Page) => page.evaluate(() => {
  const w = window as unknown as { __tohn: T; __shot: (dt?: number) => Promise<ImageData> }, canvas = document.querySelector('canvas')!, c = new OffscreenCanvas(canvas.width, canvas.height).getContext('2d', { willReadFrequently: true })!;
  w.__shot = (dt = 0) => new Promise((r) => requestAnimationFrame(() => { w.__tohn.frame(dt, true); c.drawImage(canvas, 0, 0); r(c.getImageData(0, 0, canvas.width, canvas.height)); }));
});

test('whichever way you look, the city has lights in its windows, and the sky has stars; and the tower\'s foot is lit all the way round', async ({ page }) => {
  deskOnly();
  // (a graphics chip takes a random number's seed for 0 if it's below zero: half the city was dark, and half the sky bare)
  await page.goto(`/?record&manual&webgl&data=/fx/onepassword/live/&play=${PLAY}`);
  await page.waitForFunction(() => (window as unknown as W).__ready === true);
  await camera(page);
  const { round, lobby } = await page.evaluate(async () => {
    const w = window as unknown as { __tohn: T; __shot: (dt?: number) => Promise<ImageData> }, out: { way: string; lit: number; stars: number }[] = [], lobby: number[] = [];
    w.__tohn.snow(false);
    for (let k = 0; k < 8; k++) {
      w.__tohn.orbit((k * Math.PI) / 4); w.__tohn.frame(1 / 30, false);
      const { data: d, width: W, height: H } = await w.__shot(1 / 30), lum = (x: number, y: number) => { const i = (y * W + x) * 4; return 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]; };
      // either side of the tower: how much of the city below has a lit window in it (in squares, an 18th of the picture high), …
      const lit = (x0: number, x1: number) => {
        const s = Math.round(H / 18); let n = 0, on = 0;
        for (let y = Math.round(0.6 * H); y + s <= H; y += s) for (let x = Math.round(x0 * W); x + s <= x1 * W; x += s) { let px = 0; for (let v = y; v < y + s; v++) for (let u = x; u < x + s; u++) if (lum(u, v) > 110) px++; n++; if (px > 2) on++; }
        return on / n;
      };
      // … and how many points of light there are in the sky above
      const stars = (x0: number, x1: number) => { let n = 0; for (let y = 2; y < 0.22 * H; y++) for (let x = Math.round(x0 * W) + 2; x < x1 * W - 2; x++) if (lum(x, y) > lum(x - 2, y) + 40 && lum(x, y) > lum(x + 2, y) + 40) n++; return n; };
      for (const [side, a, b] of [['left', 0, 0.3], ['right', 0.7, 1]] as const) out.push({ way: `${k * 45}°, ${side}`, lit: lit(a, b), stars: stars(a, b) });
    }
    // (from by the bottom floor: the lit bar round its foot, right across it. The light that was there first was inside the wall, for months)
    for (let k = 0; k < 4; k++) {
      w.__tohn.orbit((k * Math.PI) / 2 + 0.3, 44, 0, 5.4); w.__tohn.frame(1 / 30, false);
      const { data: d, width: W, height: H } = await w.__shot(1 / 30); let most = 0;
      for (let y = Math.round(H / 2); y < 0.8 * H; y++) for (let x = 0, run = 0; x < W; x++) { const i = (y * W + x) * 4; run = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2] > 110 ? run + 1 : 0; most = Math.max(most, run); }
      lobby.push(most / W);
    }
    return { round: out, lobby };
  });
  for (const r of round) { expect(r.lit, `how much of the city is lit, ${r.way}`).toBeGreaterThan(0.6); expect(r.stars, `stars, ${r.way}`).toBeGreaterThan(20); }
  expect(Math.min(...lobby), `the light round the foot, as a share of the picture's width (${lobby.map((x) => x.toFixed(2))})`).toBeGreaterThan(0.15);
});

test('in the hall: it snows outside and not in, the skylight shows the night\'s own stars, white hair is hair, and your lamp stays on when you get up', async ({ page }) => {
  deskOnly();
  await enter(page, 'onepassword', '&narrate&t=3h');
  await camera(page);
  const { R, height } = await call<{ R: number; height: number }>(page, 'floor');
  expect(R, 'a hall wider than the nine metres round you that snow keeps clear of').toBeGreaterThan(12);
  const snow = await page.evaluate(async ([R, height]) => {
    const w = window as unknown as { __tohn: T; __shot: (dt?: number) => Promise<ImageData> }, t = w.__tohn;
    /** how many pixels are different when the snow is taken away, from here */
    const flakes = async (x: number, y: number, z: number, tx: number, ty: number, tz: number, fov: number) => {
      t.lens(x, y, z, tx, ty, tz, fov); t.frame(1 / 30, false);
      t.snow(true); const a = (await w.__shot()).data; t.snow(false); const b = (await w.__shot()).data; t.snow(true);
      let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 12) n++;
      return n;
    };
    // (from up by the ceiling, down along the floor to the far side: nothing in it but the room)
    const inside: number[] = []; let outside = 0;
    for (let k = 0; k < 8; k++) { const a = k * 0.8, c = Math.cos(a), s = Math.sin(a), y = height - 0.5, far = y / Math.tan(0.35); inside.push(await flakes(c * (R - 1.5), y, s * (R - 1.5), c * (R - 1.5 - far), 0, s * (R - 1.5 - far), 16)); }
    for (let k = 0; k < 4; k++) { const a = k * 1.6; outside += await flakes(0, 1.6, 0, Math.cos(a) * R, 2.2, Math.sin(a) * R, 40); }
    return { inside, outside };
  }, [R, height] as const);
  expect(snow.outside, 'snow through the windows').toBeGreaterThan(100);
  expect(snow.inside, 'snow in the room').toEqual(snow.inside.map(() => 0));

  // the skylight, from above the lamps: points of light strewn about, as in the night over the tower, each brightest in its middle
  // (they were painted on the glass as big as a hand; and in the sky itself they stood in rows, specks of two or three odd pixels)
  const sky = await page.evaluate(async (height) => {
    const w = window as unknown as { __tohn: T; __shot: (dt?: number) => Promise<ImageData> }; w.__tohn.snow(false); w.__tohn.lens(0, height - 1.5, 0, 0.02, height, 0, 50); w.__tohn.frame(1 / 30, false);
    const { data: d, width: W, height: H } = await w.__shot(), on = new Uint8Array(W * H), stars: { x: number; y: number; size: number; soft: boolean }[] = []; w.__tohn.snow(true);
    const bright = (i: number) => d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2];
    for (let i = 0; i < on.length; i++) on[i] = bright(i) > 330 ? 1 : 0;
    for (let i = 0; i < on.length; i++) if (on[i]) { let x0 = W, x1 = 0, y0 = H, y1 = 0, lo = 765, hi = 0; const q = [i]; on[i] = 0; while (q.length) { const p = q.pop()!, x = p % W, y = (p / W) | 0; lo = Math.min(lo, bright(p)); hi = Math.max(hi, bright(p)); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); for (const o of [p - 1, p + 1, p - W, p + W]) if (on[o]) { on[o] = 0; q.push(o); } } stars.push({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, size: Math.max(x1 - x0, y1 - y0) + 1, soft: hi - lo > 60 }); }
    // (in rows: the same step from one star to another, over and over, in the grid the sky is made in: 340 to a radian)
    const f = H / 2 / Math.tan((25 * Math.PI) / 180), at = stars.map((s) => { const x = s.x - W / 2, z = s.y - H / 2, k = 340 / Math.hypot(x, z, f); return [x * k, z * k]; }), steps = new Map<string, number>();
    for (const [i, a] of at.entries()) for (const [j, b] of at.entries()) if (i !== j && b[0] >= a[0] && Math.hypot(b[0] - a[0], b[1] - a[1]) < 40) { const k = `${Math.round(b[0] - a[0])},${Math.round(b[1] - a[1])}`; steps.set(k, (steps.get(k) ?? 0) + 1); }
    const wide = stars.filter((s) => s.size > 1);
    const counts = [...steps.values()], usual = counts.reduce((a, b) => a + b, 0) / counts.length;
    return { n: stars.length, biggest: Math.max(...stars.map((s) => s.size)), inStep: Math.max(...counts) / usual, wide: wide.length, soft: wide.filter((s) => s.soft).length };
  }, height);
  expect(sky.n, 'stars in the skylight').toBeGreaterThan(60);
  expect(sky.biggest, 'the biggest of them, px across').toBeLessThan(12);
  expect(sky.wide, 'stars wider than a pixel').toBeGreaterThan(50); expect(sky.soft / sky.wide, 'of those, how many are brightest in the middle').toBeGreaterThan(0.8);
  expect(sky.inStep, 'how often the commonest step from one to another comes, against the usual one (3 times, strewn at random; 9, in rows)').toBeLessThan(5.5);

  // everyone here with white hair, at their own table, under its lamp: it's still hair (it was one flat white shape, with a glow)
  const white = await page.evaluate(async () => {
    const w = window as unknown as { __tohn: T; __shot: (dt?: number) => Promise<ImageData> }, t = w.__tohn, out: { by: string; px: number; bright: number; burnt: number }[] = [], asked = new Set<string>();
    for (const { by, table } of t.floorComments() as { by: string; table: number }[]) {
      if (asked.has(by) || !/^#d9d6d0$/i.test(t.hairOf(by)) || !t.floorPlace(by).here) continue;
      asked.add(by); t.sit(table); for (let n = 0; n < 75; n++) { t.frame(1 / 30, false); if (n % 4 === 0) await new Promise((r) => setTimeout(r, 5)); }
      t.look(by, 0, 1.2); t.frame(1 / 30, false);
      const { data: d, width: W } = await w.__shot(), h = t.heads().find((h: { name: string }) => h.name === by), at = h && t.project(h.x, h.y - t.towerDebug().roomY, h.z); if (!at) continue;
      // (the top of their head: how bright it is, and how much of it is as good as white)
      let px = 0, burnt = 0, sum = 0;
      for (let y = Math.round(at.y - at.r * 0.95); y < at.y - at.r * 0.62; y++) for (let x = Math.round(at.x - at.r * 0.35); x < at.x + at.r * 0.35; x++) { const i = (y * W + x) * 4; if (d[i + 3] === undefined) continue; px++; sum += (d[i] + d[i + 1] + d[i + 2]) / 3; if (Math.min(d[i], d[i + 1], d[i + 2]) > 215) burnt++; }
      if (px > 400) out.push({ by, px, bright: Math.round(sum / px), burnt: burnt / px });
    }
    return out;
  });
  expect(Math.max(0, ...white.map((p) => p.bright)), 'white hair, in the light').toBeGreaterThan(150);
  for (const p of white) expect(p.burnt, `how much of ${p.by}'s hair is burnt out`).toBeLessThan(0.02);

  // up from a table that isn't among the liveliest: the lamp over it stays on, all the way
  const lamp = await page.evaluate(async () => {
    const t = (window as unknown as { __tohn: T }).__tohn, wait = () => new Promise((r) => setTimeout(r, 5)), on = (k: number) => Math.max(0, ...t.lamps().filter((l: { table: number }) => l.table === k).map((l: { up: number }) => l.up));
    const quiet = (t.floorComments() as { by: string; table: number }[]).find((c) => t.floorPlace(c.by).here && !on(c.table))!.table;
    t.sit(quiet); for (let n = 0; n < 60; n++) { t.frame(1 / 30, false); if (n % 4 === 0) await wait(); }
    const before = on(quiet); let least = 1;
    t.standUp(); for (let n = 0; n < 120; n++) { t.frame(1 / 30, false); if (n % 10 === 9) await wait(); least = Math.min(least, on(quiet)); }
    return { before, least };
  });
  expect(lamp.before).toBe(1); expect(lamp.least, 'the lamp over them, from the moment you get up').toBeGreaterThan(0.99);
  // and out: it snows right up to the tower again
  const tower = [7, 76.2]; expect(await call<number[]>(page, 'dry')).not.toEqual(tower);
  await call(page, 'leave'); await step(page, 200); expect(await call<string>(page, 'mode')).toBe('tower'); expect(await call<number[]>(page, 'dry')).toEqual(tower);
});

/** every bit of text in what matches, against the brightest thing there can be behind it: pure white. The worst contrast
 *  (4.5 is what small text needs), and whose it is */
const worst = (page: Page, sel: string) => page.evaluate((sel) => {
  type C = [number, number, number, number];
  const rgba = (s: string): C => { const m = s.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0, 0]; return [m[0], m[1], m[2], m[3] ?? 1]; };
  const on = (a: C, b: C): C => [0, 1, 2].map((k) => a[k] * a[3] + b[k] * (1 - a[3])).concat(1) as C;
  const lum = (c: C) => { const [r, g, b] = c.map((v) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  let least = { ratio: Infinity, text: '' }, n = 0;
  for (const panel of document.querySelectorAll<HTMLElement>(sel)) {
    const it = document.createTreeWalker(panel, NodeFilter.SHOW_TEXT);
    for (let t = it.nextNode(); t; t = it.nextNode()) {
      const text = t.textContent!.trim(), el = t.parentElement!; if (!text || !el.getClientRects().length) continue;
      const over: C[] = []; for (let e: HTMLElement | null = el; e; e = e === panel ? null : e.parentElement) over.push(rgba(getComputedStyle(e).backgroundColor));
      const back = over.reverse().reduce((under, c) => on(c, under), [255, 255, 255, 1] as C), a = lum(on(rgba(getComputedStyle(el).color), back)), b = lum(back), ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      n++; if (ratio < least.ratio) least = { ratio, text: `${el.tagName.toLowerCase()}.${el.className} "${text.slice(0, 30)}"` };
    }
  }
  return { ...least, n };
}, sel);

test('words on a card can be read whatever is behind it, a lit sign or a lamp; and a word with a hyphen in it is one word', async ({ page }) => {
  await page.goto(`/?record&manual&webgl&data=/fx/onepassword/live/&play=${PLAY}&narrate&t=3h`);
  await page.waitForFunction(() => (window as unknown as W).__ready === true);
  const read = async (what: string, sel: string) => { const w = await worst(page, sel); expect(w.n, `${what}: words on it`).toBeGreaterThan(0); expect(w.ratio, `${what}: ${w.text}`).toBeGreaterThan(4.5); };
  await call(page, 'focus', 0); await step(page, 60); await page.waitForTimeout(300);
  await read('the floor\'s card', '#focus'); await read('the button', '#lean');
  // (the line under the name is on no card: a shade over the top of the picture is all there is between it and the tower's lit
  // signs, on a small screen. Its words against that shade, with pure white under it)
  if ((page.viewportSize()?.width ?? 0) < 900) {
    const live = page.locator('#live'), bare = await page.addStyleTag({ content: 'html, body { background:#fff !important } canvas { visibility:hidden } #live { color:transparent !important } #live::before { visibility:hidden } #brand { text-shadow:none !important }' });
    const png = (await page.screenshot({ clip: (await live.boundingBox())! })).toString('base64'); await bare.evaluate((e) => (e as HTMLElement).remove());
    const lit = await page.evaluate(async ([png, color]) => {
      const im = await createImageBitmap(new Blob([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))])), x = new OffscreenCanvas(im.width, im.height).getContext('2d')!; x.drawImage(im, 0, 0);
      const lum = (c: ArrayLike<number>) => { const [r, g, b] = [c[0], c[1], c[2]].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; }, d = x.getImageData(0, 0, im.width, im.height).data;
      let most = 0; for (let i = 0; i < d.length; i += 4) most = Math.max(most, lum(d.subarray(i, i + 3)));
      return (lum(color.match(/\d+/g)!.map(Number)) + 0.05) / (most + 0.05);
    }, [png, await live.evaluate((e) => getComputedStyle(e).color)] as const);
    expect(lit, 'the line under the name, over a lit sign').toBeGreaterThan(4.5);
  }
  await call(page, 'enter', 0); await page.waitForFunction(() => (window as unknown as W).__tohn.mode() === 'floor');
  await step(page, 180); await named(page); await step(page, 10);
  await read('the title', '#floorbar'); await read('the tables\' signs', '#labels .tlabel.on');
  // (the light round a sign's dot was cut off square, by the box that cuts long words short)
  const dots = await page.evaluate(() => [...document.querySelectorAll('.tlabel.on .dot')].map((d) => { for (let e = d.parentElement!; !e.matches('.tlabel'); e = e.parentElement!) if (getComputedStyle(e).overflow !== 'visible') return 'cut'; return 'whole'; }));
  expect([...new Set(dots)], 'the light round their dots').toEqual(['whole']);
  const who = (await call<{ name: string }[]>(page, 'heads'))[0].name;
  await call(page, 'profile', who); await page.waitForTimeout(500); await read('somebody\'s card', '#profile');
  await page.locator('#profile .x').click();
  // (in the caption, wherever the line happens to end)
  const split = await page.evaluate(() => {
    const t = (window as unknown as { __tohn: T }).__tohn, out = { lines: 0, split: [] as string[] };
    for (let n = 1; n < 30; n++) {
      t.subtitle(`${'so '.repeat(n)}an open-weight, state-of-the-art thing and/or a well-known one`);
      const words = [...document.querySelectorAll<HTMLElement>('#subs .ln.on i')]; out.lines = Math.max(out.lines, new Set(words.map((w) => w.offsetTop)).size);
      for (const w of words) if (/[-/]/.test(w.textContent!) && w.getClientRects().length > 1) out.split.push(`${n}: ${w.textContent}`);
    }
    return out;
  });
  if (test.info().project.use.hasTouch) expect(split.lines, 'lines in a caption, on a phone').toBeGreaterThan(1);
  expect(split.split).toEqual([]);
});

test('a caption on a phone on its side has a shade of its own, behind the words: the picture isn\'t dark from the middle down whenever somebody talks', async ({ page }) => {
  // (it came up from the bottom, 210 px of it: over half of a picture that high, a face down to its nose, on and off with the words)
  test.skip(!test.info().project.use.hasTouch, 'a phone');
  await page.setViewportSize({ width: 844, height: 390 });
  await enter(page, 'onepassword', '&narrate&t=2h');
  await until(page, 'words under the picture', () => !!document.querySelector('#subs.show:not(.beside) .ln.on'));
  // nothing but the shade, over pure white
  await page.addStyleTag({ content: 'html, body { background:#fff !important } body > :not(#subs, #lbb) { display:none !important } #subs * { color:transparent !important; text-shadow:none !important; border-color:transparent !important; background:none !important }' });
  await page.waitForTimeout(500);
  const words = (await page.locator('#subs .ln.on').first().boundingBox())!, png = (await page.screenshot()).toString('base64');
  const rows = await page.evaluate(async ([png, x0, x1]) => {
    const im = await createImageBitmap(new Blob([Uint8Array.from(atob(png as string), (c) => c.charCodeAt(0))])), c = new OffscreenCanvas(im.width, im.height).getContext('2d')!, k = im.width / innerWidth; c.drawImage(im, 0, 0);
    // (how white each line of the screen is, from the words' left to their right: 1, nothing over it)
    return Array.from({ length: innerHeight }, (_, y) => { const d = c.getImageData(Math.round((x0 as number) * k), Math.round(y * k), Math.round(((x1 as number) - (x0 as number)) * k), 1).data; let n = 0; for (let i = 0; i < d.length; i += 4) n += d[i]; return n / (d.length / 4) / 255; });
  }, [png, words.x, words.x + words.width] as const);
  const mid = Math.round(words.y + words.height / 2), over = Math.round(words.y - 45), what = `how white it is behind the words ${rows[mid].toFixed(2)}, 45 px over them ${rows[over].toFixed(2)}`;
  expect(rows[mid], what).toBeLessThan(0.55); expect(rows[over], what).toBeGreaterThan(0.95);
});

test('no table\'s sign is written across the face of somebody standing in front of it', async ({ page }) => {
  await enter(page, 'onepassword', '&narrate&t=3h'); await named(page);
  // (up from a table, among the people standing round it, and a look all the way round)
  const seen = await page.evaluate(async () => {
    const t = (window as unknown as { __tohn: T }).__tohn, wait = () => new Promise((r) => setTimeout(r, 4)), out = { signs: 0, looks: 0, faces: 0, across: [] as string[] }, tables = t.tables() as { x: number; z: number }[], y0 = t.towerDebug().roomY;
    const go = async (n: number) => { for (let i = 0; i < n; i++) { t.frame(1 / 30, false); if (i % 6 === 5) await wait(); } };
    for (const k of [0, 2, 4, 9, 14]) {
      t.sit(k); await go(45); t.standUp(); await go(75);
      for (let a = 0; a < 16; a++) {
        const at = t.where(); t.lookAt(at.x + Math.sin(a * Math.PI / 8), at.z + Math.cos(a * Math.PI / 8)); await go(18);
        const cam = t.scene().cam as number[], shown = t.signs() as { table: number; x: number; y: number; w: number; h: number }[]; out.looks++; out.signs += shown.length;
        for (const h of t.heads() as { name: string; x: number; y: number; z: number }[]) {
          const q = t.project(h.x, h.y - y0, h.z); if (!q || q.r < innerHeight * 0.04 || q.x < 0 || q.x > innerWidth) continue;
          out.faces++;
          for (const s of shown) {
            if (Math.hypot(h.x - cam[0], h.z - cam[2]) > Math.hypot(tables[s.table].x - cam[0], tables[s.table].z - cam[2]) - 1) continue;
            const w = Math.min(s.x + s.w, q.x + q.r) - Math.max(s.x, q.x - q.r), v = Math.min(s.y + s.h, q.y + q.r) - Math.max(s.y, q.y - q.r);
            if (w > 0 && v > 0 && (w * v) / (4 * q.r * q.r) > 0.25) out.across.push(`${h.name}, table ${s.table}'s, from beside table ${k}`);
          }
        }
      }
    }
    return out;
  });
  const phone = !!test.info().project.use.hasTouch;     // (a narrow picture has fewer of both in it)
  expect(seen.faces, 'faces, in all those pictures').toBeGreaterThan(phone ? 10 : 80); expect(seen.signs / seen.looks, 'signs up at a time').toBeGreaterThan(phone ? 0.3 : 1);
  expect(seen.across).toEqual([]);
});

interface Box { x: number; y: number; w: number; h: number }
test('a phone\'s map opens big: its names clear of each other and of the key, all on it; a way out that isn\'t out of the hall; and the title bar clear of a notch', async ({ page }) => {
  test.skip(!test.info().project.use.hasTouch, 'a phone\'s');
  // (an app on the home screen: the page runs up under the clock, and down under the bar you swipe)
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride' as never, { insets: { top: 47, bottom: 34 } } as never);
  await enter(page, 'onepassword', '&narrate&t=3h'); await named(page); await step(page, 5);
  await page.touchscreen.tap(...(await page.locator('#map').boundingBox().then((b) => [b!.x + b!.width / 2, b!.y + b!.height / 2] as const)));
  await step(page, 5);
  const apart = (a: Box, b: Box) => a.x >= b.x + b.w || b.x >= a.x + a.w || a.y >= b.y + b.h || b.y >= a.y + a.h;
  // (it turns with you: whichever way you look)
  for (let k = 0; k < 12; k++) {
    await call(page, 'lookAt', 60 * Math.sin((k / 6) * Math.PI), 60 * Math.cos((k / 6) * Math.PI)); await step(page, 2);
    const map = await call<{ open: boolean; names: { text: string; box: Box }[]; key: Box; size: number }>(page, 'mapNames'), s = map.size / 2, way = `turned ${k * 30} degrees: `;
    expect(map.open).toBe(true); expect(map.names.length, `${way}names on it`).toBeGreaterThan(4);
    map.names.forEach((n, i) => {
      expect(apart(n.box, map.key), `${way}"${n.text}" and the key`).toBe(true);
      for (const o of map.names.slice(i + 1)) expect(apart(n.box, o.box), `${way}"${n.text}" and "${o.text}"`).toBe(true);
      for (const x of [n.box.x, n.box.x + n.box.w]) for (const y of [n.box.y, n.box.y + n.box.h]) expect(Math.hypot(x - s, y - s), `${way}"${n.text}" is on the map`).toBeLessThanOrEqual(s);
    });
  }
  await page.keyboard.press('Escape'); await step(page, 5);
  expect([(await call<{ open: boolean }>(page, 'mapNames')).open, await call<string>(page, 'mode')], 'the map is shut, and you\'re still here').toEqual([false, 'floor']);
  // seated: the title bar is below the clock and on the black, none of it over the picture
  await call(page, 'sit', 0); await step(page, 60); await page.waitForTimeout(1200);
  const bar = (await page.locator('#floorbar').boundingBox())!, lid = (await page.locator('#lbt').boundingBox())!;
  expect(bar.y, 'below the clock').toBeGreaterThanOrEqual(47); expect(bar.y + bar.height, 'on the black').toBeLessThanOrEqual(lid.height);
});

test('outside, whichever way up the phone is, and whatever its notch: the name, the buttons, the floor\'s card and the line of floors are clear of each other', async ({ page }) => {
  test.skip(!test.info().project.use.hasTouch, 'a phone\'s');
  // (a full tower, and titles that take two lines)
  await bend(page, /\/live\/head\.json$/, (h) => {
    const ids = Array.from({ length: 30 }, (_, k) => 9000 + k), all = <X>(x: X) => Object.fromEntries(ids.map((id) => [id, x]));
    return { ...h, tower: ids, floors: all(1), act: all(0), people: all(1204), heat: all(0.5), stories: all(['A title that says at some length what was found, by whom, and what became of it afterwards', 1512, 1651, 'someone', 'https://research.example.com/a']) };
  });
  await page.goto(`/?record&manual&webgl&data=/fx/onepassword/live/&play=${PLAY}`);
  await page.waitForFunction(() => (window as unknown as W).__ready === true); await step(page, 60);
  const cdp = await page.context().newCDPSession(page), over: string[] = [], rows: string[] = []; let seen = 0, roomy = 0;
  for (const [width, height, top, side, bottom] of [[412, 839, 0, 0, 0], [390, 844, 47, 0, 34], [320, 568, 20, 0, 0], [844, 390, 0, 47, 21], [667, 375, 0, 0, 0], [568, 320, 0, 0, 0]]) {
    await page.setViewportSize({ width, height }); await cdp.send('Emulation.setSafeAreaInsetsOverride' as never, { insets: { top, left: side, right: side, bottom } } as never);
    for (const rank of [0, 29]) {
      await call(page, 'focus', rank); await step(page, 3); await page.waitForTimeout(500);
      const things = await page.evaluate(() => ['#brand', '#lean', '#focus', '#elevator .num', '#elevator i.on', '#elevator'].map((q) => { const e = document.querySelector(q)!, b = e.getBoundingClientRect(); return { q, x: b.x, y: b.y, r: b.right, b: b.bottom, text: e.textContent }; }));
      expect(things[3].text, 'the floor it says').toBe(String(rank + 1));
      for (const [i, a] of things.entries()) {
        expect(a.r - a.x, a.q).toBeGreaterThan(1); seen++;
        if (a.x < 0 || a.y < 0 || a.r > width || a.b > height) over.push(`${width} × ${height}, floor ${rank + 1}: ${a.q} off the screen`);
        for (const o of things.slice(i + 1)) if (!(a.q.startsWith('#elev') && o.q.startsWith('#elev')) && a.x < o.r && o.x < a.r && a.y < o.b && o.y < a.b) over.push(`${width} × ${height}, floor ${rank + 1}: ${a.q} and ${o.q}, by ${(Math.min(a.r, o.r) - Math.max(a.x, o.x)).toFixed(0)} × ${(Math.min(a.b, o.b) - Math.max(a.y, o.y)).toFixed(0)}`);
      }
    }
    // in the card, side by side: the way in; how to move, until you have; and the way over to HN, there from the first if there's room
    for (const first of [true, false]) {
      const row = await page.evaluate((first) => {
        const card = document.getElementById('focus')!, c = card.getBoundingClientRect(); card.classList.toggle('first', first);
        return [...card.querySelectorAll<HTMLElement>('.act > *')].filter((e) => e.offsetWidth).map((e) => { const b = e.getBoundingClientRect(); return { id: e.id, x: b.x, r: b.right, mid: (b.y + b.bottom) / 2, whole: b.x >= c.x + 10 && b.right <= c.right - 10 && b.bottom <= c.bottom - 10 && e.scrollWidth <= e.clientWidth + 1 }; });
      }, first);
      expect(row.map((b) => b.id), `on the card, ${width} × ${height}`).toEqual(first ? expect.arrayContaining(['fgo', 'fhint']) : ['fgo', 'fhn']);
      for (const [i, b] of row.entries()) if (!b.whole || (i && (b.x < row[i - 1].r + 6 || Math.abs(b.mid - row[0].mid) > 3))) rows.push(`${width} × ${height}, ${first ? 'at first' : 'after'}: #${b.id}`);
      if (first && row.length === 3) roomy++;
    }
  }
  expect(seen).toBe(72); expect(over).toEqual([]); expect(rows, 'on the card, not whole, or on top of each other').toEqual([]); expect(roomy, 'on its side, room for all three').toBeGreaterThan(0);
});

test('every picture is whole, at a cut, as you look round, and as somebody goes: whoever is in it is drawn, and what\'s lit is what\'s sharp, and what it\'s of', async ({ page }) => {
  await fixed(page);
  const seen = { cuts: 0, turned: 0, missing: [] as string[], off: [] as string[] };
  /** so many frames, each looked at as it's drawn: on your way to a table or looking round from where you are, and at a table */
  const watch = async (what: 'over to' | 'round' | 'at', table: number, frames: number) => {
    const got = await page.evaluate(async ([what, table, frames]) => {
      const t = (window as unknown as { __tohn: T }).__tohn, here = (window as unknown as { __here: () => Promise<void> }).__here, got = { cuts: 0, turned: 0, missing: [] as string[], off: [] as string[] };
      if (what === 'over to') t.goTo(table); else if (what === 'at') t.sit(table);
      const { x, z } = t.where();
      let was = t.floorView();
      for (let n = 0; n < frames; n++) {
        if (what === 'round') t.lookAt(x + Math.sin(n / 14), z + Math.cos(n / 14));
        t.frame(1 / 60, false); if (n % 10 === 0) await here();
        const is = t.floorView(), p = t.picture() as { missing: string[]; off: number }, cut = is.cuts > was.cuts, at = `${what} table ${table}, frame ${n}${cut ? ', a cut' : ''}`;
        if (cut) got.cuts++; else got.turned = Math.max(got.turned, Math.acos(Math.min(1, was.dir.reduce((s: number, v: number, i: number) => s + v * is.dir[i], 0))) * 60 * 180 / Math.PI);
        if (p.missing.length) got.missing.push(`${at}: ${p.missing.join(', ')}`);
        if (what === 'at' && n > 60 && p.off > 0.05) got.off.push(`${at}: ${p.off.toFixed(2)} m apart`);
        was = is;
      }
      return got;
    }, [what, table, frames] as const);
    seen.cuts += got.cuts; seen.turned = Math.max(seen.turned, got.turned); seen.missing.push(...got.missing); seen.off.push(...got.off);
  };
  await enter(page, 'onepassword', '&narrate&t=3h');
  for (const k of [9, 14, 27, 2]) await watch('over to', k, 180);
  await until(page, 'there', (t) => !t.where().walking);
  await watch('round', 2, 100);
  for (const k of [4, 2, 9]) await watch('at', k, 1500);
  expect(seen.cuts, 'cuts looked at').toBeGreaterThan(12);
  expect(seen.turned, 'degrees a second, looking round').toBeGreaterThan(200);
  // (five people over a day: their hour is up by the next word, and they're gone from their chairs)
  await enter(page, 'n5', '&narrate');
  await watch('at', 0, 7000);
  expect(seen.missing, 'people in the picture who weren\'t drawn').toEqual([]);
  expect(seen.off, 'pictures lit for another').toEqual([]);
});

test('a floor nobody has commented on yet says so, and has a way on: the next floor with people on it, or whoever has just been the first', async ({ page }) => {
  // (it said new comments walk in by the lift, and nobody ever did)
  const BASE = '/fx/onepassword/live/', EMPTY = 4242, get = async (p: string) => (await page.request.get(BASE + p)).json();
  const head = await get('head.json'), full: number = head.tower[0], there = await get(`f/${full}/${head.floors[full]}.json`);
  const one = (there.tables as { turns: { id: number; by: string; v?: unknown; replyTo?: number }[] }[]).flatMap((t) => t.turns).find((u) => u.v)!, first = { ...one, depth: 0, at: 60, replyTo: undefined };
  let came = false, held: (() => void) | null = null;
  await page.route((u) => u.pathname.startsWith(BASE) && /head\.json$|\/f\/|\/e\//.test(u.pathname), async (r) => {
    const at = new URL(r.request().url()).pathname, n = came ? 1 : 0, rev = 1 + n;
    if (at.includes(`/f/${full}/`)) { if (!held) await new Promise<void>((go) => { held = go; }); return r.continue(); }
    if (at.endsWith('head.json')) return r.fulfill({ json: { ...head, epoch: rev, tower: [EMPTY, full], floors: { ...head.floors, [EMPTY]: rev }, stories: { ...head.stories, [EMPTY]: ['Only just gone up', 1, n, 'fixture', 'https://example.com/'] }, people: { [full]: 356, [EMPTY]: n } } });
    if (at.includes('/e/')) return r.fulfill({ status: 404, body: '' });
    return r.fulfill({ json: { rev, epoch: rev, story: { ...there.story, id: EMPTY, title: 'Only just gone up', score: 1, comments: n }, tables: came ? [{ root: first.id, seated: [first.by], standing: [], turns: [first] }] : [] } });
  });
  const on = page.locator('#sitdown'), title = page.locator('#floorbar'), mode = (m: string) => until(page, m, (t, m) => t.mode() === m, m);
  await page.goto(`/?record&manual&webgl&data=${BASE}&play=${PLAY}&narrate`);
  await page.waitForFunction(() => (window as unknown as W).__ready === true); await step(page, 60);
  await expect(page.locator('#fmeta')).toHaveText('No comments yet · 1 point · example.com');
  await expect(page.getByRole('button', { name: 'Look in on floor 1: Only just gone up' })).toBeVisible();
  const arrive = async () => {
    await call(page, 'enter', 0); await mode('floor'); await step(page, 30); await page.waitForTimeout(500); await expect(on, 'on the way in there\'s nothing to press yet').toBeHidden();
    await step(page, 150); await expect(page.locator('#hint')).toHaveText('Nobody has commented here yet'); await expect(on).toHaveText('On to floor 2 · 356 people');
  };
  // (gone back out while that one is still on its way, out you stay: it used to take you in all the same)
  await arrive(); await on.click(); await expect(page.locator('#toast')).toHaveText('Opening the floor…'); expect(held, 'it\'s on its way').toBeTruthy();
  await call(page, 'leave'); held!(); await page.waitForTimeout(300); await step(page, 200); expect(await call(page, 'mode')).toBe('tower');
  await arrive();
  // (from one floor to the other the screen dips, and you're outside its windows: you flew there down the inside of the tower,
  // half a second of nothing but black)
  await on.click(); await page.waitForTimeout(300);
  const way = await page.evaluate(async () => {
    const t = (window as unknown as W).__tohn as Record<string, (...a: any[]) => any>, got = { dark: 0, shaft: 0, out: 0 };
    for (let n = 0; n < 420; n++) {
      t.frame(1 / 60, false); if (n % 10 === 9) await new Promise((r) => setTimeout(r, 2));
      if (!t.picture().drawn) { got.dark++; continue; }
      const { cam, hidden } = t.towerDebug(), r = Math.hypot(cam[0], cam[2]); got.out = Math.max(got.out, r); if (got.dark && r < 6.8 && hidden < 0) got.shaft++;
    }
    return got;
  });
  await expect(title, 'on to the next').toContainText(there.story.title); await expect(on).not.toContainText('On to floor');
  expect(way.dark, 'pictures it was dark for').toBeGreaterThan(15); expect(way.out, 'metres out').toBeGreaterThan(20); expect(way.shaft, 'pictures from inside the tower, but in no floor of it').toBe(0);
  await call(page, 'leave'); await mode('tower'); await step(page, 60);
  await arrive(); came = true;
  await expect.poll(async () => { await step(page, 2); return on.textContent(); }, { timeout: 15_000 }).toBe(`${first.by} just commented: listen in`);
  await expect(page.locator('#hint')).toHaveText('');
  await on.click(); await until(page, 'the first to comment, heard', (t, by) => t.floorSpeaking()?.by === by, first.by);
});

test('a floor that\'s slow to come says it\'s on its way, and one that doesn\'t come says that, and can be asked for again; and "live" is said only while somebody answers', async ({ page }) => {
  // (pressed with no signal, Listen in did nothing at all, and the page went on saying it was live)
  const wrong: string[] = []; page.on('pageerror', (e) => wrong.push(e.message));
  let gone = false, held: (() => void)[] | null = null;
  await page.route((u) => /\/live\/(head\.json$|e\/|f\/)/.test(u.pathname), async (r) => {
    if (held && r.request().url().includes('/f/')) await new Promise<void>((go) => held!.push(go));
    return gone ? r.abort() : r.continue();
  });
  await page.goto(`/?record&manual&webgl&data=/fx/onepassword/live/&play=${PLAY}`);
  await page.waitForFunction(() => (window as unknown as W).__ready === true); await step(page, 60);
  const note = page.locator('#toast'), live = page.locator('#live'), at = () => call<string>(page, 'mode'), listen = page.getByRole('button', { name: /^Listen in on floor 1/ });
  await expect(live).toContainText('in 15 min');
  // nobody there: it says so, and asks again when it's pressed
  gone = true; await listen.click();
  await expect(note).toHaveText(/^That floor isn’t answering\. Try again/); expect(await at()).toBe('tower');
  await expect(live, 'some seconds of nobody answering').toHaveText('Reconnecting…', { timeout: 30_000 });
  expect(await live.evaluate((e) => getComputedStyle(e, '::before').animationName), 'the green light has stopped').toBe('none');
  gone = false; await expect(live, 'and somebody does').toContainText('in 15 min', { timeout: 15_000 });
  // on its way, and wanted
  held = []; await listen.click(); await expect(note).toHaveText('Opening the floor…'); expect(await at()).toBe('tower');
  held.forEach((go) => go()); held = null; await until(page, 'in', (t) => t.mode() === 'floor');
  await step(page, 200); await call(page, 'leave'); await step(page, 200);
  expect(wrong).toEqual([]);
});

test('the keyboard finds everything on the screen that can be pressed, and nothing that isn\'t there', async ({ page }) => {
  // (what was only see-through still took the focus, and was read out: five controls nobody sees before the door itself)
  /** each stop of the Tab key, from the top of the page */
  const stops = async () => {
    // (what's fading in or out has done so, however slow the machine's pictures come: 700 ms wasn't always enough)
    await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a instanceof CSSTransition).map((a) => a.finished.catch(() => {}))));
    await page.evaluate(() => { const top = document.createElement('i'); top.tabIndex = -1; document.body.prepend(top); top.focus(); top.remove(); });
    const out: { id: string; name: string; see: number }[] = [];
    for (let k = 0; k < 20; k++) {
      await page.keyboard.press('Tab');
      const at = await page.evaluate(async () => {
        const e = document.activeElement, t = (window as unknown as W).__tohn; if (!e || e === document.body) return null;
        /** how much of it there is to see */
        const see = () => { const b = e.getBoundingClientRect(); let s = b.right > 0 && b.bottom > 0 && b.left < innerWidth && b.top < innerHeight ? 1 : 0; for (let q: Element | null = e; q; q = q.parentElement) s *= +getComputedStyle(q).opacity; return s; };
        // (the line's knob comes up when it's reached; the sign in the corner flickers as it's lit, and the Y with it)
        for (let n = 0; n < 40 && see() <= 0.3; n++) { t?.frame(1 / 30, false); await new Promise((r) => setTimeout(r, 50)); }
        return { id: e.id || String(e.className) || e.tagName.toLowerCase(), name: (e.getAttribute('aria-label') ?? e.textContent ?? '').trim(), see: see() };
      });
      if (!at || out.some((o) => o.id === at.id && o.name === at.name)) break;
      out.push(at);
    }
    for (const o of out) { expect(o.see, `${o.id} is there to see (a sign far off, faintly)`).toBeGreaterThan(0.3); expect(o.name, `${o.id} has a name`).not.toBe(''); }
    return out.map((o) => o.id).filter((id) => !id.startsWith('tlabel'));   // (which tables' signs are up changes as they talk)
  };
  const map = page.getByRole('img', { name: /^Map of this floor/ }), card = page.getByRole('dialog', { name: 'Commenter' });
  const meet = async () => { await page.evaluate(() => { const t = (window as unknown as { __tohn: T }).__tohn; t.profile(t.people()[0].name); }); await expect(card).toBeVisible(); };
  await page.goto(`/?webgl&data=/fx/onepassword/live/&play=${PLAY}`);
  await expect(page.getByRole('button', { name: 'Enter the tower' })).toBeEnabled({ timeout: 60_000 });
  // (its words lead to Hacker News; the Y beside them leads there too, and isn't a second stop)
  expect(await stops(), 'at the door').toEqual(['a', 'enter']); await expect(map, 'no floor, no map').toHaveCount(0);
  await page.goto(`/?record&manual&webgl&data=/fx/onepassword/live/&play=${PLAY}&t=3h&narrate`);
  await page.waitForFunction(() => (window as unknown as W).__ready === true); await step(page, 60);
  const phone = !!test.info().project.use.hasTouch, corner = phone ? [] : ['hn'];   // (on a phone, a floor has the corner to itself)
  expect(await stops(), 'outside').toEqual(['hn', 'lean', 'fgo', ...(phone ? [] : ['fhn']), 'elevator']);
  await call(page, 'enter', 0); await page.waitForFunction(() => (window as unknown as W).__tohn.mode() === 'floor'); await step(page, 180);
  // (the line's card is up as you arrive, where the button for a seat goes)
  await until(page, 'a seat on offer', () => document.getElementById('sitdown')!.classList.contains('show') && document.getElementById('timeline')!.dataset.state === 'rest');
  expect(await stops(), 'on foot').toEqual([...corner, 'ftitle', 'look', 'back', 'sitdown', 'pause', 'skip', 'tl-knob']); await expect(map, 'the floor\'s map').toHaveCount(1);
  // (on a phone somebody's card has the bottom half of the screen, and the tables' signs make way for it)
  await meet(); expect(await stops(), 'somebody\'s card').toEqual(expect.arrayContaining(['x', 'back']));
  await card.getByRole('button', { name: 'Close' }).click(); await expect(card).toBeHidden();
  await call(page, 'sit'); await step(page, 90);
  const seated = await stops();
  expect(seated, 'at a table').toEqual(['ftitle', 'look', 'back', 'pause', 'skip', 'next', 'leave', 'tl-knob']); await expect(map, 'no map there').toHaveCount(0);
  await meet(); await card.getByRole('button', { name: 'Close' }).click();
  expect(await stops(), 'somebody\'s card, closed').toEqual(seated);
});

test('the pause button says what it will do, whatever paused the table; and Space presses the button the Tab key is on, never again one that was clicked', async ({ page }) => {
  test.skip(!!test.info().project.use.hasTouch, 'a keyboard');
  await page.route(/hacker-news\.firebaseio/, (r) => r.fulfill({ json: null }));
  await enter(page, 'onepassword', ',reply&narrate&t=3h');
  await call(page, 'sit'); await step(page, 90);
  const button = page.locator('#pause'), table = async () => JSON.stringify((await call<{ table: { pos: number[] } }>(page, 'scene')).table.pos);
  const is = async (says: string, what: string) => { await step(page, 2); await expect(button, what).toHaveText(says); expect((await call<{ playing: boolean }>(page, 'floor')).playing, `${what}: talking`).toBe(says === 'Pause'); };
  await is('Pause', 'sat down');
  await page.keyboard.press('Space'); await is('Play', 'Space');
  await page.keyboard.press('Space'); await is('Pause', 'and again');
  await button.click(); await is('Play', 'the button');
  let was = await table(); await page.keyboard.press('n'); await step(page, 60); expect(await table(), 'on to the next table').not.toBe(was);
  await is('Pause', 'a new table starts talking');
  // the mouse leaves the focus on what it clicked
  was = await table(); await page.getByRole('button', { name: 'Next table' }).click(); await step(page, 60);
  const here = await table(); expect(here, 'clicked: the next table').not.toBe(was);
  await page.keyboard.press('Space'); await is('Play', 'Space after a click'); expect(await table(), 'and still that table').toBe(here);
  await page.keyboard.press('Space'); await is('Pause', 'and again');
  // (what the Tab key did while a reply was being written was the sheet's, though the focus comes back to what was clicked)
  const sheet = page.locator('#reply');
  await page.keyboard.press('r'); await expect(sheet).toBeVisible(); await is('Play', 'the table waits for a reply');
  await page.keyboard.press('Tab'); await page.keyboard.press('Escape'); await expect(sheet).toBeHidden(); await is('Pause', 'and goes on after');
  await expect(page.getByRole('button', { name: 'Next table' })).toBeFocused();
  await page.keyboard.press('Space'); await is('Play', 'Space after a reply'); expect(await table(), 'and still that table').toBe(here);
  await page.keyboard.press('Space'); await is('Pause', 'and again');
  // the Tab key reaches it to press it
  for (let n = 0; n < 2; n++) await page.keyboard.press('Shift+Tab'); await expect(button).toBeFocused(); for (let n = 0; n < 2; n++) await page.keyboard.press('Tab'); await expect(page.getByRole('button', { name: 'Next table' })).toBeFocused();
  await page.keyboard.press('Space'); await step(page, 60); expect(await table(), 'Space on it: the next table').not.toBe(here);
  await is('Pause', 'talking');
});
