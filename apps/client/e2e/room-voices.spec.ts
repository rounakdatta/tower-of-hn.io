// A floor as a busy one is: its newest comments have no voice yet, the page asks for them, and they land one by one. A
// voice takes the server five to ten seconds; the hall never sits in silence for one that isn't coming. The scene's clock
// stepped by hand; the server's part played here (its floors, its patches, what it's asked).
import { test, expect, type Page } from '@playwright/test';
import { floorClock } from '../src/floortime.ts';
import { PLAY, step, call, floor, type W } from './room/drive.ts';

type V = [string, number, string, number];
interface Turn { id: number; by: string; at?: number; v?: V }
interface Asked { next?: number[]; passed?: number[]; table?: number; from?: number; warm?: number }
type Hooks = Record<string, (...a: any[]) => any>;

const BASE = '/fx/onepassword/live/';
/** the 1Password floor (356 people), its comments in the order they were written, and each table's (their ids) */
async function written(page: Page) {
  const get = async (p: string) => (await page.request.get(BASE + p)).json(), head = await get('head.json'), sid: number = head.tower[0], rev: number = head.floors[sid];
  const f = (await get(`f/${sid}/${rev}.json`)) as { tables: { root: number; turns: Turn[] }[] }, by = new Map(f.tables.flatMap((t) => t.turns).map((u) => [u.id, u]));
  const all = floorClock(f)!.comments.map((c) => by.get(c.id)!);
  return { sid, rev, head, f, all, tables: f.tables.map((t) => all.filter((u) => t.turns.some((x) => x.id === u.id)).map((u) => u.id)) };
}
/** That floor as a server has it while it's busy: of these comments (their places in the order written) it has no voice yet, or
 *  only the first words. `land`: a comment's voice comes, all of it. `asked`: what the page asked for. */
async function busy(page: Page, is: (i: number, id: number) => 'voiced' | 'opening' | 'mute') {
  test.skip(!!test.info().project.use.hasTouch, 'what is said when is the same on every screen');
  const { sid, rev, head, f, all } = await written(page), asked: Asked[] = [], landed: { id: number; v: V }[] = [];
  const voice = new Map(all.map((u, i) => [u.id, u.v ?? all.find((x, k) => k > i && x.v)?.v ?? all.find((x) => x.v)!.v!]));
  const now = (id: number, i: number): V | undefined => {
    const v = voice.get(id)!, how = landed.some((x) => x.id === id) ? 'voiced' : is(i, id);
    return how === 'voiced' ? v : how === 'opening' ? [v[0].replace(/\.json$/, '.p1.json'), 8, v[2], v[3]] : undefined;
  };
  await page.route((u) => u.pathname.endsWith('/want'), async (r) => { asked.push(r.request().postDataJSON() as Asked); await r.fulfill({ json: {} }); });
  await page.route((u) => u.pathname.startsWith(BASE) && /live\/(head\.json|[fe]\/|c\/.*\.p1\.json)/.test(u.pathname), async (r) => {
    const url = new URL(r.request().url()), at = url.pathname.slice(BASE.length), n = landed.length;
    if (at === 'head.json') return r.fulfill({ json: { ...head, epoch: 1 + n, floors: { [sid]: rev + n } } });
    if (at.startsWith('e/')) {
      const k = Number(/(\d+)\.json$/.exec(at)![1]) - 1, x = landed[k - 1];
      return x ? r.fulfill({ json: { epoch: k + 1, voiced: [x], floors: { [sid]: rev + k }, patches: [{ s: sid, from: rev + k - 1, to: rev + k, v: [[x.id, x.v]] }] } }) : r.fulfill({ status: 404, body: '' });
    }
    if (at.startsWith('c/')) {
      const whole = await (await r.fetch({ url: url.href.replace('.p1.json', '.json') })).json();
      return r.fulfill({ json: { ...whole, clips: whole.clips.slice(0, 1), partial: true } });
    }
    const v = new Map(all.map((u, i) => [u.id, now(u.id, i)]));
    return r.fulfill({ json: { ...f, rev: rev + n, tables: f.tables.map((t) => ({ ...t, turns: t.turns.map(({ v: _, ...u }) => ({ ...u, ...(v.get(u.id) ? { v: v.get(u.id) } : {}) })) })) } });
  });
  await page.goto(`/?record&manual&webgl&data=${BASE}&play=${PLAY}&narrate`);
  await page.waitForFunction(() => (window as unknown as W).__ready === true);
  await page.evaluate(() => (window as unknown as W).__tohn.enter(0));
  await page.waitForFunction(() => (window as unknown as W).__tohn.mode() === 'floor');
  await step(page, 6);
  return {
    asked, c: all.map((u) => u.id),
    clips: async (i: number) => ((await (await page.request.get(BASE + voice.get(all[i].id)![0])).json()) as { clips: unknown[] }).clips.length,
    /** (it's fetched by the time this is over: not a frame has gone by) */
    land: async (id: number) => {
      const v = voice.get(id)!, here = page.waitForResponse((r) => r.url().endsWith(v[0]), { timeout: 15_000 });
      landed.push({ id, v }); await here; await page.waitForTimeout(400);
    },
  };
}
/** What's said from here on: whose comment, when (the scene's clock), which of its clips ("point 2 of 3", as they say of
 *  themselves), whether the dots were over somebody before it, and where the words before it went in the silence: they stayed
 *  'by' a face, or 'fell' from there to the bottom of the picture. Until comment `to` starts, or the `many`th does, or nobody
 *  has spoken for `calm` s. */
const hear = (page: Page, { to = 0, many = Infinity, calm = 60 }: { to?: number; many?: number; calm?: number }) => page.evaluate(async ([to, many, calm]) => {
  const t = (window as unknown as W).__tohn as Hooks, dots = document.getElementById('waiting')!, subs = document.getElementById('subs')!;
  const said: { id: number; from: number; to: number; clips: string[]; dots: boolean; last: '' | 'by' | 'fell' }[] = [];
  let quiet = 0, seen = false, by = false, last: '' | 'by' | 'fell' = '';
  for (let n = 0; quiet < calm; n++) {
    const id = t.saying()?.id, now = t.clock(), at = said.at(-1);
    if (id === undefined) {
      quiet += 1 / 30; seen ||= dots.classList.contains('show');
      if (by && last !== 'fell') last = subs.classList.contains('beside') ? 'by' : 'fell';
    } else {
      if (at?.id === id) at!.to = now; else { said.push({ id, from: now, to: now, clips: [], dots: seen, last }); seen = false; }
      by = subs.classList.contains('beside'); last = '';
      const clip = /point (\d+)/.exec(subs.textContent!)?.[1], clips = said.at(-1)!.clips;
      if (quiet === 0 && clip && clips.at(-1) !== clip) clips.push(clip);
      quiet = 0;
      if (id === to || said.length >= many) return said;
    }
    t.frame(1 / 30, false);
    if (n % 10 === 9) await new Promise((r) => setTimeout(r));
  }
  return said;
}, [to, many, calm] as const);

test('a floor\'s first comments, not voiced yet, are asked for on the way in, and the next ones while the one before is said: heard in their turn, without a gap', async ({ page }) => {
  const { asked, c, land } = await busy(page, (i) => (i < 5 ? 'mute' : 'voiced')), next = () => asked.filter((a) => a.next).map((a) => a.next);
  expect((await floor(page)).playing, 'still flying in').toBe(false);
  await expect.poll(next).toEqual([c.slice(0, 3)]);
  await land(c[0]);
  const first = await hear(page, { to: c[0] });
  expect(first.map((s) => s.id), 'the first thing said is the first thing written').toEqual([c[0]]);
  await expect.poll(next, { message: 'the next three, while it is said' }).toEqual([c.slice(0, 3), c.slice(1, 4)]);
  expect(asked.at(-1)!.passed, 'and the one that is here no more').toEqual([c[0]]);
  for (const k of [1, 2, 3]) await land(c[k]);
  const rest = await hear(page, { to: c[3] });
  expect(rest.map((s) => s.id)).toEqual(c.slice(0, 4));
  for (let k = 1; k < rest.length; k++) expect(rest[k].from - rest[k - 1].to, `the quiet before comment ${k + 1}`).toBeLessThan(2.5);
});

test('the hall is never quiet for long: a pause for a voice that may still come, hardly a beat once none has; and it is patient again when one lands', async ({ page }) => {
  // (nine in ten, as on a floor an hour old when voices are behind)
  const { c, land } = await busy(page, (i) => (i % 10 ? 'mute' : 'voiced')), said = await hear(page, { to: c[20] });
  expect(said.map((s) => s.id), 'on to the next that can be heard').toEqual([c[0], c[10], c[20]]);
  const quiet = (k: number) => said[k].from - said[k - 1].to;
  expect(quiet(1), 'the first time: as long as a voice takes').toBeGreaterThan(7.5); expect(quiet(1)).toBeLessThan(11);
  expect(quiet(2), 'none came: nobody waits like that twice').toBeLessThan(5);
  const ends = said.slice(1).map((s) => s.last); expect(ends).toContain('by'); expect(ends, 'the last words are left where they were').not.toContain('fell');
  await land(c[21]);
  const then = await hear(page, { to: c[30] });
  expect(then.map((s) => s.id)).toEqual([c[20], c[21], c[30]]);
  expect(then[2].from - then[1].to, 'voices are landing again').toBeGreaterThan(7.5);
});

test('someone whose first words are all there is so far is heard out when the rest comes, though no voice had come for a while before', async ({ page }) => {
  const { c, land, clips } = await busy(page, (i) => (i === 0 ? 'voiced' : i === 10 ? 'opening' : 'mute')), n = await clips(10);
  expect(n, 'long enough to tell').toBeGreaterThan(1);
  expect((await hear(page, { to: c[10] })).map((s) => s.id)).toEqual([c[0], c[10]]);
  const opening = await hear(page, { calm: 4 });          // (and four seconds of nothing)
  expect(opening.map((s) => [s.id, s.clips])).toEqual([[c[10], ['1']]]);
  await land(c[10]);
  const rest = await hear(page, { calm: 4 });
  expect(rest.map((s) => [s.id, s.clips])).toEqual([[c[10], Array.from({ length: n - 1 }, (_, k) => `${k + 2}`)]]);
});

test('at a table too: past the ones with no voice to the next that has one, and the dots are over whoever is waited for meanwhile', async ({ page }) => {
  const at = (await written(page)).tables[0];              // (the longest)
  await busy(page, (_, id) => { const k = at.indexOf(id); return k > 0 && k < 7 ? 'mute' : 'voiced'; });
  await step(page, 180);
  await call(page, 'sit', 0);
  await hear(page, { to: at[0] });
  const said = await hear(page, { to: at[7] });
  expect(said.map((s) => s.id)).toEqual([at[0], at[7]]);
  expect(said[1].from - said[0].to).toBeGreaterThan(7.5); expect(said[1].from - said[0].to).toBeLessThan(12);
  expect(said[1].dots).toBe(true); expect(said[1].last, 'the last words are left where they were, by a face').toBe('by');
});

test('a table with nobody left to hear isn\'t silent for ever: the next is waited for as long as a voice can take, the one after for a beat, then it\'s on to the next table', async ({ page }) => {
  // (and the wait in vain before you sat down, the floor's first dozen comments, doesn't cost these people theirs)
  const { all, tables } = await written(page), late = (t: number[]) => all.findIndex((u) => u.id === t[0]) > 12;
  const k = tables.findIndex((t) => t.length === 3 && late(t)), at = tables[k];
  const { c } = await busy(page, (i, id) => (i < 12 || at.indexOf(id) > 0 ? 'mute' : 'voiced')), from = await call<number>(page, 'clock');
  expect((await hear(page, { to: c[12] }))[0].from - from, 'none came').toBeGreaterThan(8);
  await call(page, 'sit', k);
  await hear(page, { to: at[0] });
  const said = await hear(page, { many: 2 }), next = said[1];
  expect(said[0].id).toBe(at[0]);
  expect(next, 'somebody speaks again').toBeTruthy(); expect(at).not.toContain(next.id);
  expect(next.from - said[0].to).toBeGreaterThan(13); expect(next.from - said[0].to).toBeLessThan(19);
});

for (const [what, size] of [['', 2], [', nor when whoever is left has no voice', 3]] as const) test(`a table where somebody's words can't be fetched isn't the end of the evening: on to the next${what}`, async ({ page }) => {
  const { tables, all } = await written(page), voiced = new Map(all.map((u) => [u.id, u.v]));
  const k = tables.findIndex((t) => t.length === size && voiced.get(t[0]) && voiced.get(t[1])), at = tables[k];
  await busy(page, (_, id) => (id === at[2] ? 'mute' : 'voiced'));
  let tried = 0; await page.route((u) => u.pathname.endsWith(voiced.get(at[1])![0]), async (r) => { tried++; await r.fulfill({ status: 404, body: '' }); });
  await step(page, 180);
  await call(page, 'sit', k);
  await hear(page, { to: at[0] });
  const said = await hear(page, { many: 2 });
  expect(tried).toBeGreaterThan(0);
  expect(said[0].id).toBe(at[0]);
  expect(said[1], 'somebody speaks again').toBeTruthy(); expect(at).not.toContain(said[1].id);
});
