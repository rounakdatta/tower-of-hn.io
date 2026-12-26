// The way over to Hacker News itself, which all of this comes from: wherever its orange Y is, it leads there. From the door,
// the corner, the roof and the foot of the tower to its front page; from a floor to that story's own thread. (Nothing here
// reaches the real one: what a link opens is given an empty page, and asked only where it is.)
import { test, expect, type Page } from '@playwright/test';
import { FX, PLAY, step, call, enter, until, type W } from './room/drive.ts';

type T = Record<string, (...a: any[]) => any>;
const touch = () => !!test.info().project.use.hasTouch;
const HN = 'https://news.ycombinator.com/';
/** a press at a place on the screen, or on something in the page: a finger's, on a phone */
const press = (page: Page, on: string | { x: number; y: number }) => (typeof on === 'string' ? (touch() ? page.tap(on) : page.click(on)) : touch() ? page.touchscreen.tap(on.x, on.y) : page.mouse.click(on.x, on.y));
/** where that leads: the address of the tab it opens, if it opens one */
const leads = async (page: Page, on: string | { x: number; y: number }) => {
  const tab = page.context().waitForEvent('page', { timeout: 15_000 }); await press(page, on);
  const there = await tab; await there.waitForURL(/ycombinator/); const url = there.url(); await there.close(); await page.bringToFront();
  return url;
};
test.beforeEach(({ context }) => context.route(`${HN}**`, (r) => r.fulfill({ contentType: 'text/html', body: '<title>Hacker News</title>' })));

test('the Y leads to Hacker News, wherever it is: at the door, in the corner, and on the roof, where a hand that turns the tower by it goes nowhere', async ({ page }) => {
  await page.goto(`/?webgl&data=/fx/onepassword/live/&play=${PLAY}`);
  await expect(page.getByRole('button', { name: 'Enter the tower' })).toBeEnabled({ timeout: 60_000 });
  await expect(page.getByRole('link', { name: 'Hacker News front page' }), 'said in words, too').toBeVisible();
  for (const at of ['#splash p a', '#splash h1 a']) expect(await leads(page, at), `at the door (${at})`).toBe(HN);
  await expect(page.locator('#splash'), 'and the door is still there to go in by').toHaveClass(/show/);

  await page.goto(`/?record&manual&webgl&data=/fx/onepassword/live/&play=${PLAY}`);
  await page.waitForFunction(() => (window as unknown as W).__ready === true); await step(page, 90);
  expect(await leads(page, '#brand .hn'), 'in the corner').toBe(HN);
  /** the middle of the Y on the roof, as you see it; and which way it and you are turned */
  const roof = () => page.evaluate(() => { const t = (window as unknown as { __tohn: T }).__tohn, c = t.scene().cam; return { ...t.project(0, 81.3, 0), way: Math.atan2(c[0], c[2]), y: t.towerDebug().y }; }) as Promise<{ x: number; y: number; way: number }>;
  const spot = await page.evaluate(() => (window as unknown as { __tohn: T }).__tohn.project(0, 81.3, 0)) as { x: number; y: number };
  expect(await leads(page, spot), 'on the roof').toBe(HN);
  // take hold of it and turn: it's the tower you have in your hand
  const before = (await roof()).way, tabs = page.context().pages().length, cdp = await page.context().newCDPSession(page), to = Math.round(spot.x - page.viewportSize()!.width * 0.25);
  const hand = (what: 'Start' | 'Move' | 'End', x: number) => touch() ? cdp.send('Input.dispatchTouchEvent', { type: `touch${what}`, touchPoints: what === 'End' ? [] : [{ x, y: spot.y, id: 1 }] })
    : cdp.send('Input.dispatchMouseEvent', { type: ({ Start: 'mousePressed', Move: 'mouseMoved', End: 'mouseReleased' } as const)[what], x, y: spot.y, button: 'left', buttons: what === 'End' ? 0 : 1, clickCount: 1 });
  await hand('Start', spot.x); for (let k = 1; k <= 8; k++) await hand('Move', spot.x + ((to - spot.x) * k) / 8);
  await page.waitForTimeout(200); await hand('End', to); await step(page, 2); await page.waitForTimeout(600);
  expect(Math.abs((await roof()).way - before), 'round by the Y (radians)').toBeGreaterThan(0.5);
  expect(page.context().pages().length, 'and no tab was opened by that').toBe(tabs); expect(await call(page, 'mode')).toBe('tower');
});

test('the tower stands on Hacker News: round its foot runs the bar from the top of every page of theirs, the name in front of you from any side, and each word leads where it does there', async ({ page }) => {
  await page.goto(`/?record&manual&webgl&data=/fx/onepassword/live/&play=${PLAY}`);
  await page.waitForFunction(() => (window as unknown as W).__ready === true); await step(page, 60);
  const { width } = page.viewportSize()!, LEADS = { [HN]: '', new: 'newest', past: 'front', comments: 'newcomments', ask: 'ask', show: 'show', jobs: 'jobs', submit: 'submit' };
  for (const way of [0.64, 2.9, -1.7]) {
    await call(page, 'orbit', way, 44, 0, 5.4); await step(page, 3);
    // along the middle of the bar, what a mouse is told (it's told the same on a phone that has one)
    const row = (await call<{ y: number }>(page, 'project', 8.9 * Math.sin(way), 2.3, 8.9 * Math.cos(way))).y, told: { x: number; to: string }[] = [];
    for (let x = 6; x < width - 4; x += width > 600 ? 10 : 6) { await page.mouse.move(x, row); told.push({ x, to: await page.evaluate(() => { const t = document.getElementById('tip')!; return t.classList.contains('show') ? t.textContent!.replace(/ ↗$/, '') : ''; }) }); }
    const words = new Map<string, number[]>(); for (const { x, to } of told) if (to.startsWith('news.ycombinator.com')) words.set(to, [...(words.get(to) ?? []), x]);
    const middle = (to: string) => { const xs = words.get(to)!; return (xs[0] + xs[xs.length - 1]) / 2; }, seen = [...words.keys()];
    expect(Math.abs(middle('news.ycombinator.com') - width / 2), `the name in front of you, from ${way}`).toBeLessThan(width > 600 ? 200 : 20);
    expect(seen, `and round either side of it, from ${way}`).toEqual(expect.arrayContaining(['news.ycombinator.com/newest', 'news.ycombinator.com/front', 'news.ycombinator.com/submit']));
    expect(new Set(seen).size, 'each word once, in front').toBe(seen.length);
    if (way === 0.64) for (const to of seen) expect(await leads(page, { x: middle(to), y: row }), `pressed: ${to}`).toBe(`https://${to}${to.endsWith('.com') ? '/' : ''}`);
    expect(Object.values(LEADS)).toEqual(expect.arrayContaining(seen.map((s) => s.slice('news.ycombinator.com/'.length))));
  }
});

test('from a floor it leads to that story\'s own thread, and to the comment you\'re hearing; and you\'re still where you were when you come back', async ({ page }) => {
  const { sid } = FX.onepassword, thread = `${HN}item?id=${sid}`, card = page.locator('#fhn'), title = page.locator('#ftitle');
  await page.goto(`/?record&manual&webgl&data=/fx/onepassword/live/&play=${PLAY}&narrate`);
  await page.waitForFunction(() => (window as unknown as W).__ready === true); await step(page, 60); await page.waitForTimeout(500);
  // (a phone's card has room for two things: until you've had hold of the tower, that's how to; then it's this)
  if (touch()) {
    await expect(page.locator('#fhint')).toBeVisible(); await expect(card).toBeHidden();
    await page.touchscreen.tap(page.viewportSize()!.width * 0.1, page.viewportSize()!.height * 0.4); await expect(page.locator('#fhint')).toBeHidden();
  } else await expect(page.locator('#fhint')).toBeVisible();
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
