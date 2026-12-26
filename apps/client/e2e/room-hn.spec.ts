// The way over to Hacker News itself, which all of this comes from: wherever its orange Y is, it leads there. From the door,
// the corner, the roof and the foot of the tower to its front page; from a floor to that story's own thread. (Nothing here
// reaches the real one: what a link opens is given an empty page, and asked only where it is.)
import { test, expect, type Page } from '@playwright/test';
import { FX, PLAY, step, call, enter, until, type W } from './room/drive.ts';

type T = Record<string, (...a: any[]) => any>;
type Spot = { x: number; y: number };
const touch = () => !!test.info().project.use.hasTouch;
const HN = 'https://news.ycombinator.com/';
/** a press at a place on the screen, or on something in the page: a finger's, on a phone */
const press = (page: Page, on: string | Spot) => (typeof on === 'string' ? (touch() ? page.tap(on) : page.click(on)) : touch() ? page.touchscreen.tap(on.x, on.y) : page.mouse.click(on.x, on.y));
/** where that leads: the address of the tab it opens ('' if it opens none) */
const leads = async (page: Page, on: string | Spot) => {
  const tab = page.context().waitForEvent('page', { timeout: 10_000 }).catch(() => null); await press(page, on);
  const there = await tab; if (!there) return '';
  await there.waitForURL(/ycombinator/); const url = there.url(); await there.close(); await page.bringToFront();
  return url;
};
/** a picture of how it is now: what's under a finger or a mouse is what was drawn last */
const draw = (page: Page) => page.evaluate(() => (window as unknown as W).__tohn.frame(1 / 30, true));
/** outside, by the tower: a picture at a time */
const outside = async (page: Page, more = '') => {
  await page.goto(`/?record&manual&webgl&data=/fx/onepassword/live/&play=${PLAY}${more}`);
  await page.waitForFunction(() => (window as unknown as W).__ready === true); await step(page, 90); await draw(page);
};
/** where on the screen a place in the city is (m: from the middle of the tower, and up from the street) */
const at = (page: Page, x: number, y: number, z: number) => page.evaluate(([x, y, z]) => { const t = (window as unknown as { __tohn: T }).__tohn; return t.project(x, y - t.towerDebug().roomY, z); }, [x, y, z]) as Promise<Spot>;
/** which way round the tower you are, and which way the Y on the roof is turned (radians) */
const turned = (page: Page) => page.evaluate(() => { const t = (window as unknown as { __tohn: T }).__tohn, c = t.scene().cam; return { you: Math.atan2(c[0], c[2]), roof: t.towerDebug().roof }; }) as Promise<{ you: number; roof: number }>;
test.beforeEach(({ context }) => context.route(`${HN}**`, (r) => r.fulfill({ contentType: 'text/html', body: '<title>Hacker News</title>' })));

test('the Y leads to Hacker News, wherever it is: at the door, in the corner, and on the roof, where a hand that turns the tower by it goes nowhere', async ({ page }) => {
  await page.goto(`/?webgl&data=/fx/onepassword/live/&play=${PLAY}`);
  await expect(page.getByRole('button', { name: 'Enter the tower' })).toBeEnabled({ timeout: 60_000 });
  await expect(page.getByRole('link', { name: 'Hacker News front page' }), 'said in words, too').toBeVisible();
  for (const on of ['#splash p a', '#splash h1 a']) expect(await leads(page, on), `at the door (${on})`).toBe(HN);
  await expect(page.locator('#splash'), 'and the door is still there to go in by').toHaveClass(/show/);

  await outside(page);
  expect(await leads(page, '#brand .hn'), 'in the corner').toBe(HN);
  const spot = await at(page, 0, 81.3, 0);
  expect(await leads(page, spot), 'on the roof').toBe(HN);
  // take hold of it and turn: it's the tower you have in your hand, even if you let go where you took hold of it
  const before = (await turned(page)).you, tabs = page.context().pages().length, cdp = await page.context().newCDPSession(page), to = Math.round(spot.x - page.viewportSize()!.width * 0.25);
  const hand = (what: 'Start' | 'Move' | 'End', x: number) => touch() ? cdp.send('Input.dispatchTouchEvent', { type: `touch${what}`, touchPoints: what === 'End' ? [] : [{ x, y: spot.y, id: 1 }] })
    : cdp.send('Input.dispatchMouseEvent', { type: ({ Start: 'mousePressed', Move: 'mouseMoved', End: 'mouseReleased' } as const)[what], x, y: spot.y, button: 'left', buttons: what === 'End' ? 0 : 1, clickCount: 1 });
  const slide = async (from: number, to: number) => { for (let k = 1; k <= 8; k++) await hand('Move', from + ((to - from) * k) / 8); await step(page, 2); };
  await hand('Start', spot.x); await slide(spot.x, to);
  expect(Math.abs((await turned(page)).you - before), 'round by the Y (radians)').toBeGreaterThan(0.5);
  await slide(to, spot.x); await hand('End', spot.x); await step(page, 2); await page.waitForTimeout(600);
  expect(page.context().pages().length, 'and no tab was opened by that').toBe(tabs); expect(await call(page, 'mode')).toBe('tower');
});

test('a mouse on the Y on the roof is told where it leads, over it and not on it; and the Y brings its next side round, unless less motion was asked for', async ({ page }) => {
  test.skip(touch(), 'a mouse\'s');
  for (const reducedMotion of ['no-preference', 'reduce'] as const) {
    await page.emulateMedia({ reducedMotion }); await outside(page);
    const spot = await at(page, 0, 81.3, 0), top = await at(page, 0, 83.1, 0), tip = page.locator('#tip'), before = (await turned(page)).roof;
    await page.mouse.move(spot.x, spot.y);
    await expect(tip).toHaveClass(/show/); await expect(tip).toHaveText('news.ycombinator.com');
    const label = (await tip.boundingBox())!;
    expect(label.y + label.height, 'over it').toBeLessThanOrEqual(top.y); expect(Math.abs(label.x + label.width / 2 - spot.x), 'and in the middle').toBeLessThan(3);
    await step(page, 60);
    expect((await turned(page)).roof - before, `the Y (${reducedMotion})`).toBeCloseTo(reducedMotion === 'reduce' ? 0 : Math.PI / 2, 1);
    await page.mouse.move(8, spot.y); await expect(tip, 'gone with the mouse').not.toHaveClass(/show/);
  }
});

test('the tower stands on Hacker News: round its foot runs the bar from the top of every page of theirs, the name in front of you from any side, and each word leads where it does there', async ({ page }) => {
  await outside(page);
  // (a finger close by the line of floors is taken for one on it)
  const { width } = page.viewportSize()!, wide = width > 600, till = touch() ? (await page.locator('#elevator').boundingBox())!.x - 16 : width - 4, seen = new Map<string, Spot>();
  for (const way of [0.64, 2.9, -1.7]) {
    await call(page, 'orbit', way, 44, 0, 5.4); await step(page, 3); await draw(page);
    // along the middle of the bar, from one side of the tower to the other, what a mouse is told (as it is on a phone that has one)
    const words = new Map<string, Spot[]>(), cut: string[] = [];
    for (let a = -1.2; a <= 1.2; a += 0.04) {
      const p = await at(page, 8.87 * Math.sin(way + a), 2.3, 8.87 * Math.cos(way + a)); if (!p || p.x < 4 || p.x > till) continue;
      await page.mouse.move(p.x, p.y);
      const [told, whole] = await page.evaluate(() => { const t = document.getElementById('tip')!, b = t.getBoundingClientRect(); return [t.classList.contains('show') ? t.textContent! : '', b.left >= 0 && b.right <= innerWidth] as const; });
      if (!whole) cut.push(told);
      words.set(told, [...(words.get(told) ?? []), p]);
    }
    const middle = (to: string) => { const all = words.get(to) ?? []; return all[all.length >> 1]; }, name = await at(page, 8.87 * Math.sin(way), 2.3, 8.87 * Math.cos(way));
    // (the middle of where it's pressed, which takes in half the gap before the Y: that's wider where the letters are narrower)
    expect(Math.abs(middle('news.ycombinator.com')?.x - name.x), `the name, in front of you from ${way}`).toBeLessThan(30);
    // (a phone hasn't the width for all of it: a word either side of the name)
    expect([...words.keys()], `and round either side of it, from ${way}, as on theirs`).toEqual(expect.arrayContaining((wide ? ['jobs', 'submit', '', 'newest', 'front', 'newcomments'] : ['submit', '', 'newest']).map((w) => `news.ycombinator.com${w && `/${w}`}`)));
    expect(cut, 'an address with a side of it off the screen').toEqual([]);
    if (way === 0.64) for (const to of words.keys()) if (to) seen.set(to, middle(to));
  }
  await call(page, 'orbit', 0.64, 44, 0, 5.4); await step(page, 3); await draw(page);
  const led: [string, string][] = []; for (const [to, spot] of seen) led.push([to, await leads(page, spot)]);
  expect(led, 'each word, pressed').toEqual([...seen.keys()].map((to) => [to, `https://${to}${to.endsWith('.com') ? '/' : ''}`]));
});

test('from a floor it leads to that story\'s own thread, and to the comment you\'re hearing; and you\'re still where you were when you come back', async ({ page }) => {
  const { sid } = FX.onepassword, thread = `${HN}item?id=${sid}`, card = page.locator('#fhn'), title = page.locator('#ftitle');
  await outside(page, '&narrate'); await page.waitForTimeout(500);
  // (a phone's card has room for two things: until you've had hold of the tower, that's how to; then it's this)
  await expect(page.locator('#fhint')).toBeVisible();
  if (touch()) {
    await expect(card).toBeHidden();
    await page.touchscreen.tap(page.viewportSize()!.width * 0.1, page.viewportSize()!.height * 0.2); await expect(page.locator('#fhint'), '(the sky, beside the roof)').toBeHidden();
  }
  await expect(card).toHaveAccessibleName(/^Read on HN: .*1Password/);
  expect(await leads(page, '#fhn'), 'the floor\'s card').toBe(thread);
  await step(page, 30); expect(await call(page, 'mode'), 'the card itself takes you in; that didn\'t').toBe('tower');

  await enter(page, 'onepassword', '&narrate');
  const said = () => until(page, 'somebody says something', (t) => t.saying()?.id as number);
  const a = await said(); await step(page, 1);
  expect(await leads(page, '#ftitle'), 'the title, on a floor').toBe(`${thread}#${a}`);
  expect(await call(page, 'mode')).toBe('floor'); await expect(title).toHaveAccessibleName(/1Password/);
  await call(page, 'sit'); await step(page, 90);
  const b = await until(page, 'somebody else does, at a table', (t, a) => (t.mode() === 'table' && t.saying() && t.saying().id !== a ? (t.saying().id as number) : 0), a); await step(page, 1);
  expect(await leads(page, '#ftitle'), 'and at a table').toBe(`${thread}#${b}`);
  expect(await call(page, 'mode')).toBe('table');
});
