// A floor as a busy one is: its newest comments have no voice yet, the page asks for them, and they land one by one. A
// voice takes the server five to ten seconds; the hall never sits in silence for one that isn't coming. The scene's clock
// stepped by hand; the server's part played here (its floors, its patches, what it's asked).
import { test, expect, type Page } from '@playwright/test';
import { PLAY, step, call, floor, type W } from './room/drive.ts';

type V = [string, number, string, number];
interface Turn { id: number; at: number; v?: V }
interface Asked { next?: number[]; table?: number; from?: number; warm?: number }
type Said = { id: number; from: number; to: number };

const BASE = '/fx/onepassword/live/', byTime = (a: Turn, b: Turn) => a.at - b.at || a.id - b.id;
/** the floor's tables, and all their comments in the order written */
async function written(page: Page) {
  const get = async (p: string) => (await page.request.get(BASE + p)).json(), head = await get('head.json'), sid = head.tower[0];
  const { tables } = (await get(`f/${sid}/${head.floors[sid]}.json`)) as { tables: { turns: Turn[] }[] };
  return { tables, all: tables.flatMap((t) => t.turns).sort(byTime) };
}
/** The 1Password floor (356 people), with comments `mute` (places in the order written) not voiced yet. `land`: their voice
 *  comes, and the page has it. */
async function busy(page: Page, mute: (i: number) => boolean) {
  test.skip(!!test.info().project.use.hasTouch, 'what is said when is the same on every screen');
  const asked: Asked[] = [], landed: { id: number; v: V }[] = [], voice = new Map<number, V>();
  let sid = 0, rev = 0;
  await page.route((u) => u.pathname.endsWith('/want'), async (r) => { asked.push(r.request().postDataJSON() as Asked); await r.fulfill({ json: {} }); });
  await page.route((u) => u.pathname.startsWith(BASE) && /live\/(head\.json|[fe]\/)/.test(u.pathname), async (r) => {
    const url = new URL(r.request().url()), at = url.pathname.slice(BASE.length);
    const file = async (p: string) => (await r.fetch({ url: url.origin + BASE + p })).json();
    if (at.startsWith('e/')) {
      const n = Number(/(\d+)\.json$/.exec(at)![1]) - 1, x = landed[n - 1];
      return x ? r.fulfill({ json: { epoch: n + 1, voiced: [x], floors: { [sid]: rev + n }, patches: [{ s: sid, from: rev + n - 1, to: rev + n, v: [[x.id, x.v]] }] } }) : r.fulfill({ status: 404, body: '' });
    }
    const head = await file('head.json');
    if (!sid) { sid = head.tower[0]; rev = head.floors[sid]; }
    if (at === 'head.json') return r.fulfill({ json: { ...head, epoch: 1 + landed.length, floors: { ...head.floors, [sid]: rev + landed.length } } });
    const f = await file(`f/${sid}/${rev}.json`), all = (f.tables as { turns: Turn[] }[]).flatMap((t) => t.turns).sort(byTime);
    all.forEach((u, i) => {
      if (u.v) voice.set(u.id, u.v);
      const have = landed.find((x) => x.id === u.id);
      if (have) u.v = have.v; else if (mute(i)) delete u.v; else u.v ??= [...voice.values()][0];
    });
    return r.fulfill({ json: { ...f, rev: rev + landed.length } });
  });
  await page.goto(`/?record&manual&webgl&data=${BASE}&play=${PLAY}&narrate`);
  await page.waitForFunction(() => (window as unknown as W).__ready === true);
  return {
    asked,
    land: async (id: number) => {
      const held = await call<number>(page, 'floorHeld');
      landed.push({ id, v: voice.get(id) ?? [...voice.values()][0] });
      await expect.poll(() => call<number>(page, 'floorHeld'), { message: 'its words are here, before they are due', timeout: 15_000 }).toBe(held + 1);
    },
  };
}
const ids = async (page: Page) => (await call<{ id: number }[]>(page, 'floorComments')).map((c) => c.id);
/** what's said from here on, and when (the scene's clock), up to comment `last`'s first word */
const hear = (page: Page, last: number, secs = 240) => page.evaluate(async ([last, secs]) => {
  const t = (window as unknown as W).__tohn as Record<string, (...a: any[]) => any>, said: { id: number; from: number; to: number }[] = [];
  for (let n = 0; n < secs * 30; n++) {
    const id = t.floorSpeaking()?.id, now = t.clock();
    if (id !== undefined) { if (said.at(-1)?.id === id) said.at(-1)!.to = now; else said.push({ id, from: now, to: now }); if (id === last) return said; }
    t.frame(1 / 30, false);
    if (n % 10 === 9) await new Promise((r) => setTimeout(r));
  }
  return said;
}, [last, secs] as const) as Promise<Said[]>;

test('a floor\'s first comments, not voiced yet, are asked for on the way in, and the next ones while the one before is said: heard in their turn, without a gap', async ({ page }) => {
  const on = await busy(page, (i) => i < 5);
  await page.evaluate(() => (window as unknown as W).__tohn.enter(0));
  await page.waitForFunction(() => (window as unknown as W).__tohn.mode() === 'floor');
  await step(page, 6);
  const c = await ids(page), next = () => on.asked.filter((a) => a.next).map((a) => a.next);
  expect((await floor(page)).playing, 'still flying in').toBe(false);
  await expect.poll(next).toEqual([c.slice(0, 3)]);
  await on.land(c[0]);
  const first = await hear(page, c[0]);
  expect(first.map((s) => s.id), 'the first thing said is the first thing written').toEqual([c[0]]);
  await expect.poll(next, { message: 'the next three, while it is said' }).toEqual([c.slice(0, 3), c.slice(1, 4)]);
  for (const k of [1, 2, 3]) await on.land(c[k]);
  const rest = await hear(page, c[3]);
  expect(rest.map((s) => s.id)).toEqual(c.slice(0, 4));
  for (let k = 1; k < rest.length; k++) expect(rest[k].from - rest[k - 1].to, `the quiet before comment ${k + 1}`).toBeLessThan(2.5);
});

test('the hall is never quiet for long: a pause for a voice that may still come, hardly a beat once none has; and it is patient again when one lands', async ({ page }) => {
  const on = await busy(page, (i) => i > 0 && i % 10 !== 0);          // nine in ten, as on a floor an hour old when voices are behind
  await page.evaluate(() => (window as unknown as W).__tohn.enter(0));
  await page.waitForFunction(() => (window as unknown as W).__tohn.mode() === 'floor');
  await step(page, 6);
  const c = await ids(page), said = await hear(page, c[20]);
  expect(said.map((s) => s.id), 'on to the next that can be heard').toEqual([c[0], c[10], c[20]]);
  const quiet = (k: number) => said[k].from - said[k - 1].to;
  expect(quiet(1), 'the first time: as long as a voice takes').toBeGreaterThan(7.5); expect(quiet(1)).toBeLessThan(11);
  expect(quiet(2), 'none came: nobody waits like that twice').toBeLessThan(5);
  await on.land(c[21]);
  const then = await hear(page, c[30]);
  expect(then.map((s) => s.id)).toEqual([c[20], c[21], c[30]]);
  expect(then[2].from - then[1].to, 'voices are landing again').toBeGreaterThan(7.5);
});

test('at a table too: past the ones with no voice to the next that has one, and the dots are over whoever is waited for meanwhile', async ({ page }) => {
  // (the longest table: its second to seventh comment, in the order written)
  const { all, tables } = await written(page), turns = tables[0].turns.sort(byTime), mine = new Set(turns.slice(1, 7).map((u) => u.id));
  await busy(page, (i) => mine.has(all[i].id));
  await page.evaluate(() => (window as unknown as W).__tohn.enter(0));
  await page.waitForFunction(() => (window as unknown as W).__tohn.mode() === 'floor');
  await step(page, 180);
  await call(page, 'sit', 0);
  const got = await page.evaluate(async ([first, last]) => {
    const t = (window as unknown as W).__tohn as Record<string, (...a: any[]) => any>, dots = document.getElementById('waiting')!;
    let end = 0, seen = false;
    for (let n = 0; n < 240 * 30; n++) {
      const id = t.saying()?.id;
      if (id === first) end = t.clock();
      else if (id !== undefined && end) return { id, quiet: t.clock() - end, seen, last };
      if (end && dots.classList.contains('show')) seen = true;
      t.frame(1 / 30, false);
      if (n % 10 === 9) await new Promise((r) => setTimeout(r));
    }
    return null;
  }, [turns[0].id, turns[7].id] as const);
  expect(got, 'somebody spoke again').not.toBeNull();
  expect(got!.id, 'the next one with a voice').toBe(turns[7].id);
  expect(got!.quiet).toBeGreaterThan(7.5); expect(got!.quiet).toBeLessThan(12);
  expect(got!.seen, 'the dots, meanwhile').toBe(true);
});
