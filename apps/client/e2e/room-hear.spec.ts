// What there is to hear on a floor, and getting about in it: on to the next comment and back, what lands while you're there,
// the best of it and a word looked for, somebody you know from another floor, and a row that's felt across the hall. What
// people asked for the week it was launched. The scene's clock stepped by hand; the mouse, the finger and the keys are real.
import { test, expect, type Locator, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { bend, brief, call, drag, enter, floor, named, PLAY, same, step, until } from './room/drive.ts';

type T = Record<string, (...a: any[]) => any>;
interface Said { i: number; id: number; at: number; table: number; by: string }
interface Turn { id: number; by: string; depth: number; at: number; gapMs: number; voice: number; replyTo?: number; v?: [string, number, string, number] }
interface Table { root: number; seated: string[]; standing: string[]; gist: string; turns: Turn[] }
const phone = () => !!test.info().project.use.hasTouch;
/** a real click, or a real tap */
const press = (l: Locator) => (phone() ? l.tap() : l.click());
const comments = (page: Page) => call<Said[]>(page, 'floorComments');
/** until somebody else is speaking than whoever said comment `was`: which comment it is, and how long that took (s) */
const next = (page: Page, was: number, secs = 12) => until(page, 'the next comment', (t, a) => {
  const s = t.floorSpeaking() ?? (t.mode() === 'table' ? t.saying() : null), w = globalThis as { __from?: number }, from = (w.__from ??= t.clock());
  if (!s || s.id === a) return null;
  delete w.__from; return { id: s.id as number, by: s.by as string, took: t.clock() - from };
}, was, secs, 1 / 30);

/** until comment `id` is being said, and by whoever wrote it: them, there, not a voice from an empty place at the table */
const heard = (page: Page, id: number, secs = 12) => until(page, 'them, saying it themselves', (t, id) => { const s = t.saying(); return s?.id === id && s.mouth === s.by; }, id, secs, 1 / 30);
/** whoever is speaking, as soon as anybody is: which comment (between two of them, the one you'd be back at is the next) */
const speaking = (page: Page) => until(page, 'somebody speaking', (t) => t.floorSpeaking()?.id as number | undefined, 0, 12, 1 / 30);
/** all that's heard from here on, till there's nothing left to say: which comments, one after another */
const rest = (page: Page) => until(page, 'the end of it', (t) => {
  const w = globalThis as { __ids?: number[] }, ids = (w.__ids ??= []), s = t.floorSpeaking();
  if (s && ids[ids.length - 1] !== s.id) ids.push(s.id);
  if (t.floor().playing) return null;
  delete w.__ids; return ids;
}, 0, 90, 1 / 30);
const following = async (page: Page) => (await call<{ following: boolean }>(page, 'floorView')).following;
/** until a note offers what they've just said */
const offered = (page: Page, by: string) => expect.poll(async () => { await step(page, 30); return page.locator('#toast').textContent(); }, { timeout: 60_000 }).toMatch(new RegExp(`^${by} just commented: hear it now`));
/** everything a key could have changed */
const state = async (page: Page) => { const f = await floor(page); return { mode: f.mode, playing: f.playing, said: f.said, following: await following(page), hearing: await call(page, 'hearing'), pause: await page.locator('#pause').textContent() }; };
/** which table you're at (where it is) */
const table = async (page: Page) => JSON.stringify((await call<{ table: { pos: number[] } }>(page, 'scene')).table.pos);

/** The floor as the server has it, and what lands on it while the test is there: `land` puts comments on it as towerd would (a
 *  new revision of the floor, its threads in whatever order Hacker News has them now). Its `mute` newest comments have no voice
 *  until `voices` lands them. */
async function landing(page: Page, fx: string, mute = 0) {
  const BASE = `/fx/${fx}/live/`, get = async (p: string) => (await page.request.get(BASE + p)).json();
  const head = await get('head.json'), sid: number = head.tower[0], first = await get(`f/${sid}/${head.floors[sid]}.json`);
  const all = (first.tables as Table[]).flatMap((t) => t.turns), like = all.find((u) => u.v && u.v[1] > 6 && u.v[1] < 14)!, side = await get(like.v![0]);
  const late = all.slice().sort((a, b) => a.at - b.at || a.id - b.id).slice(all.length - mute).filter((u) => u.v);
  let rev: number = head.floors[sid], last = Math.max(...all.map((u) => u.at)), n = 0, given = rev;
  let tables = (first.tables as Table[]).map((t) => ({ ...t, turns: t.turns.map((u): Turn => (late.includes(u) ? { ...u, v: undefined } : u)) }));
  const said = new Map<number, string>(), voicing = (id: number): Turn['v'] => [`c/${id}.f1.json`, like.v![1], 'mundane', 0.4];
  await page.route((u) => u.pathname.startsWith(BASE) && (/head\.json$|\/f\/|\/e\//.test(u.pathname) || /\/c\/77\d+\./.test(u.pathname)), async (r) => {
    const at = new URL(r.request().url()).pathname, id = +(/\/c\/(\d+)\./.exec(at)?.[1] ?? 0), by = said.get(id);
    if (by) return r.fulfill({ json: { ...side, id, by, clips: side.clips.map((c: object) => ({ ...c, who: by })) } });
    if (at.includes('/e/')) return r.fulfill({ status: 404, body: '' });
    if (at.endsWith('head.json')) return r.fulfill({ json: { ...head, epoch: rev, floors: { ...head.floors, [sid]: rev } } });
    given = rev; return r.fulfill({ json: { ...first, rev, epoch: rev, tables } });
  });
  return {
    all,
    /** on the server, and that's all. `to`: what it answers (none: it starts a conversation of its own); `mute`: no voice yet */
    put(news: { by: string; to?: number; mute?: boolean }[]) {
      const ids: number[] = [];
      tables = tables.map((t) => ({ ...t, turns: t.turns.slice() }));
      for (const { by, to, mute } of news) {
        const id = 77000001 + n++, u: Turn = { id, by, depth: 0, at: (last += 600), gapMs: 400, voice: 3, v: mute ? undefined : voicing(id) };
        const t = tables.find((x) => x.turns.some((y) => y.id === to));
        if (t) { const k = t.turns.findIndex((y) => y.id === to); t.turns.splice(k + 1, 0, { ...u, replyTo: to, depth: t.turns[k].depth + 1 }); }
        else tables.unshift({ root: id, seated: [by], standing: [], gist: `What ${by} said first`, turns: [u] });   // (HN has it at the top)
        said.set(id, by); ids.push(id);
      }
      rev++; return ids;
    },
    /** ...and on the floor you're on */
    async land(news: { by: string; to?: number; mute?: boolean }[]) {
      const want = (await comments(page)).length + news.length, ids = this.put(news);
      await expect.poll(async () => { await step(page, 1); return (await comments(page)).length; }, { message: 'they join the floor', timeout: 20_000 }).toBe(want);
      return ids;
    },
    /** somebody's voice, that they had none of as they landed */
    async voice(id: number) {
      const v = late.find((u) => u.id === id)?.v ?? voicing(id);
      tables = tables.map((t) => ({ ...t, turns: t.turns.map((u) => (u.id === id ? { ...u, v } : u)) }));
      rev++; await expect.poll(async () => { await step(page, 1); return given; }, { message: 'their voice lands', timeout: 20_000 }).toBe(rev);
    },
    /** until the page has been given the floor as it is now */
    async known() { await expect.poll(async () => { await step(page, 1); return given; }, { timeout: 20_000 }).toBe(rev); await step(page, 5); },
    /** the newest ones' voices (`how`: as they're said): whose, in the order they were written */
    async voices(how = (u: Turn) => u) {
      tables = tables.map((t) => ({ ...t, turns: t.turns.map((u) => { const x = late.find((x) => x.id === u.id); return x ? how(x) : u; }) }));
      rev++;
      const to = (await comments(page)).findIndex((c) => c.id === late[late.length - 1].id);
      await expect.poll(async () => { await step(page, 1); return call(page, 'newest'); }, { message: 'their voices land', timeout: 20_000 }).toBe(to);
      return late.map((u) => u.id);
    },
  };
}
/** the last comment on a floor as it came */
const newest = (all: Turn[]) => all.reduce((a, b) => (b.at > a.at ? b : a)).id;
/** where everybody has their place, by name */
const places = (page: Page, names: string[]) => page.evaluate((names) => { const t = (window as unknown as { __tohn: T }).__tohn; return names.map((n) => { const p = t.floorPlace(n); return p && [p.x, p.z]; }); }, names);

test('on to the next comment and back, on foot: the button, J and K, whoever is speaking; paused, it plays; and at the end there is no next one', async ({ page }) => {
  await enter(page, 'n50', '&narrate&t=1h');
  const all = await comments(page), ix = (id: number) => all.findIndex((c) => c.id === id), skip = page.getByRole('button', { name: /^Skip/ }), pause = page.locator('#pause');
  const first = await next(page, 0); await step(page, 30);
  // (in the middle of what they were saying)
  if (phone()) await skip.tap(); else await skip.click();
  const second = await next(page, first.id);
  expect(ix(second.id), 'the one written next that has a voice').toBeGreaterThan(ix(first.id)); expect(ix(second.id) - ix(first.id)).toBeLessThanOrEqual(3);
  expect(second.took, 'seconds of nobody speaking').toBeLessThan(2.6);
  expect((await floor(page)).said, 'the room is at its moment').toBe(ix(second.id));
  await expect(page.locator('#subs .who')).toContainText(second.by); await heard(page, second.id, 4);
  if (phone()) return;
  // straight back again: the one before. Later on: this one, from the top
  await step(page, 20); await page.keyboard.press('k'); expect((await next(page, second.id)).id, 'back, as it starts').toBe(first.id);
  await step(page, 30 * 5); const said = await call<{ left: number }>(page, 'saying');
  await page.keyboard.press('k'); await step(page, 40);
  const again = await call<{ id: number; left: number }>(page, 'saying'); expect(again.id, 'back, well into it: the same one').toBe(first.id); expect(again.left, 'from its first word').toBeGreaterThan(said.left);
  // paused: a skip is a wish to hear the next one
  await pause.click(); await step(page, 2); await expect(pause).toHaveText('Play'); await page.keyboard.press('j'); await step(page, 2); await expect(pause).toHaveText('Pause');
  expect(ix((await next(page, first.id)).id)).toBe(ix(second.id)); await heard(page, second.id, 4);
  // (a key with something else to do is left to it)
  const at = (await floor(page)).said; await page.keyboard.press('Control+j'); await step(page, 6); expect((await floor(page)).said).toBe(at);
  // the last one: nowhere to go but the end
  await page.getByRole('slider', { name: /^Floor timeline/ }).focus(); await page.keyboard.press('End'); await page.waitForTimeout(420); await step(page, 3);
  await until(page, 'the end of the floor', (t) => !t.floor().playing); await page.keyboard.press('j'); await expect(page.locator('#toast')).toHaveText('That was the last comment');
});

test('at a table, on and back go along its own comments, by the arrows too; and on from its last one is the next table', async ({ page }) => {
  await enter(page, 'n50', '&narrate&t=1h');
  await call(page, 'sit'); await step(page, 90);
  const turns = await call<{ id: number; by: string }[]>(page, 'turns'), at = async () => (await call<{ k: number }>(page, 'position')).k;
  const k = await at(), here = await table(page), skip = page.getByRole('button', { name: /^Skip/ });
  expect(turns.length - k, 'comments still to come here').toBeGreaterThan(2);
  await until(page, 'somebody speaking', (t) => t.saying()?.id); await press(skip); await step(page, 20);
  const on = await at(); expect(on).toBeGreaterThan(k); expect(on - k).toBeLessThanOrEqual(3); expect(await table(page), 'the same table').toBe(here);
  if (!phone()) { await page.keyboard.press('ArrowRight'); await step(page, 20); const further = await at(); expect(further).toBeGreaterThan(on); await page.keyboard.press('ArrowLeft'); await step(page, 20); expect(await at()).toBe(on); }
  for (let n = 0; n < turns.length + 2 && await table(page) === here; n++) { await press(skip); await step(page, 30); }
  expect(await table(page), 'on to another table').not.toBe(here); expect((await floor(page)).mode).toBe('table');
});

test('the rest of what they\'re saying is still being voiced, and you\'ve heard enough: on is the next one, never its first words again, on foot and at a table', async ({ page }) => {
  await bend(page, /\/n50\/live\/c\/\d+\.f1\.json$/, (side) => ({ ...brief(side, 2), partial: true }));
  await enter(page, 'n50', '&narrate&t=1h');
  for (const where of ['on foot', 'at a table']) {
    if (where === 'at a table') { await call(page, 'sit'); await step(page, 90); }
    const one = await next(page, 0); await until(page, 'a silence, with more to come', (t) => !t.saying(), 0, 6, 1 / 30); await step(page, 6);
    const at = (await comments(page)).findIndex((c) => c.id === one.id); await press(page.getByRole('button', { name: /^Skip/ }));
    const two = await next(page, one.id, 5); expect((await comments(page)).findIndex((c) => c.id === two.id), where).toBeGreaterThan(at);
  }
});

test('a table\'s last comment only just said, on is the next table, not that comment again', async ({ page }) => {
  await bend(page, /\/n50\/live\/c\/\d+\.f1\.json$/, (side) => brief(side, 2));
  await enter(page, 'n50', '&narrate&t=1h'); await call(page, 'sit'); await step(page, 90);
  const turns = await call<{ id: number }[]>(page, 'turns'), here = await table(page), skip = page.getByRole('button', { name: /^Skip/ }), last = turns[turns.length - 1].id;
  for (let n = 0; n < turns.length + 2 && (await call<{ k: number }>(page, 'position')).k < turns.length - 1; n++) { await press(skip); await step(page, 6); }
  await until(page, 'the last of them, heard', (t, id) => t.saying()?.id === id, last, 12, 1 / 30); await until(page, 'and done', (t) => !t.saying(), 0, 6, 1 / 30);
  expect(await table(page), 'still there').toBe(here); await press(skip); await step(page, 2); expect(await table(page)).not.toBe(here);
});

test('cut off in the middle of it, whoever has the next thing to say as well, at another table, goes over and says it there', async ({ page }) => {
  const hn = await landing(page, 'n50');
  await enter(page, 'n50', ',live&narrate&t=2h');
  const all = await comments(page), other = all.find((c) => c.table !== all[4].table)!;
  await press(page.getByRole('button', { name: 'Live' })); await until(page, 'all of it said', (t) => !t.floor().playing, 0, 90);
  const [one, two] = await hn.land([{ by: 'twice', to: all[4].id }, { by: 'twice', to: other.id }]);
  await heard(page, one, 40); await step(page, 20); await press(page.getByRole('button', { name: /^Skip/ })); await heard(page, two, 6);
});

test('up to date: it says so; whatever lands is said there and then, by whoever comes in to say it, at the table it answers or a new one; and nothing that was there has moved', async ({ page }) => {
  const hn = await landing(page, 'n50');
  await enter(page, 'n50', ',live&narrate&t=2h');
  const live = page.getByRole('button', { name: 'Live' }), all = await comments(page), names = [...new Set(all.map((c) => c.by))], tables = (await floor(page)).tables;
  await expect(live, 'hours behind').toHaveAttribute('aria-pressed', 'false');
  await press(live);
  const last = await next(page, 0); expect(all.length - 1 - all.findIndex((c) => c.id === last.id), 'the newest that can be heard').toBeLessThan(12);
  await until(page, 'nothing after it', (t) => t.caughtUp()); await step(page, 1); await expect(live, 'while the last of them is said').toHaveAttribute('aria-pressed', 'true');
  await until(page, 'all of it said', (t) => !t.floor().playing); await expect(page.locator('#toast')).toHaveText('That’s everything so far. New comments are said as they land'); await expect(live).toHaveAttribute('aria-pressed', 'true');
  const were = await places(page, names), total = Number(await page.getByRole('slider', { name: /^Floor timeline/ }).getAttribute('aria-valuemax'));
  await step(page, 60);
  const ids = await hn.land([{ by: 'newcomer', to: all[4].id }, { by: 'opener' }, { by: all[4].by, to: 77000001 }]);
  const now = await comments(page), added = now.slice(all.length);
  expect(now.slice(0, all.length), 'everything that was there is where it was').toEqual(all);
  expect(added.map((c) => c.id), 'in the order they were written').toEqual(ids);
  expect(added.map((c) => c.table), 'the table it answers, a new one, and back at the first').toEqual([all[4].table, tables, all[4].table]);
  expect(await places(page, names), 'nobody has been moved').toEqual(were); expect((await floor(page)).people).toBe(names.length + 2);
  for (const [k, by] of ['newcomer', 'opener', all[4].by].entries()) {
    const s = await until(page, `${by}, heard`, (t, id) => { const s = t.floorSpeaking(); return s?.id === id && { at: s.at, clock: t.clock() }; }, ids[k], 40, 1 / 30);
    expect(s, by).toBeTruthy();
    // (somebody new walks in with it, and is there to be seen saying it)
    await until(page, `${by}, in the room`, (t, id) => { const s = t.floorSpeaking(); return s?.id === id && s.at; }, ids[k], 4, 1 / 30);
  }
  await same(page, 'the room after they came', false);
  await until(page, 'up to date again', (t) => t.caughtUp()); await step(page, 1); await expect(live).toHaveAttribute('aria-pressed', 'true');
  expect(Number(await page.getByRole('slider', { name: /^Floor timeline/ }).getAttribute('aria-valuemax')), 'the line runs on to them').toBeGreaterThan(total);
});

test('the newest comments have no voice yet: Live is the newest that can be heard, and says so at once; then each of them is gone to, and heard as its voice lands; with more than a handful of those to hear, you\'re behind', async ({ page }) => {
  await bend(page, /\/n50\/live\/c\/\d+\.f1\.json$/, (side) => brief(side, 4));
  const hn = await landing(page, 'n50', 4);
  await enter(page, 'n50', ',live&narrate&t=2h');
  const live = page.getByRole('button', { name: 'Live' }), says = async (on: boolean, when: string) => { await step(page, 1); await expect(live, when).toHaveAttribute('aria-pressed', String(on)); };
  const all = await comments(page), k = await call<number>(page, 'newest'); expect(all.length - 1 - k, 'comments with no voice yet').toBeGreaterThanOrEqual(3);
  await says(false, 'hours behind'); await press(live); await says(true, 'at once');
  expect((await next(page, 0)).id, 'the newest that can be heard').toBe(all[k].id);
  // that said, the room is at the next one: they're here, and about to speak
  await until(page, 'whoever is next', (t, k) => t.floor().said === k && !t.floorSpeaking(), k + 1, 40, 1 / 30);
  await until(page, 'about to say something', () => document.getElementById('waiting')!.classList.contains('show'), 0, 6, 1 / 30); await says(true, 'waiting for them');
  let last = 0;
  for (const id of await hn.voices()) { await until(page, 'them, heard', (t, id) => t.floorSpeaking()?.id === id, last = id, 40, 1 / 30); await says(true, 'as their voices land'); }
  const ids = await hn.land(Array.from({ length: 6 }, (_, n) => ({ by: `burst${n}` })));
  await says(false, 'six behind'); await press(live); await says(true, 'caught up again'); expect((await next(page, last)).id).toBe(ids[5]);
});

test('none of the newest can be heard yet: Live goes to whoever wrote the last of them, and they\'re seen to be waited for, and again if you come back to it; sit down there and they still are, though somebody just before them can be heard; and they\'re heard as their voice lands', async ({ page }) => {
  const hn = await landing(page, 'n50'), [one] = hn.put([{ by: 'first', to: newest(hn.all) }]); hn.put(Array.from({ length: 12 }, () => ({ by: 'first', mute: true }))); const [two] = hn.put([{ by: 'second', to: one, mute: true }]);
  await enter(page, 'n50', ',live&narrate&t=1h');
  const live = page.getByRole('button', { name: 'Live' }), waited = async () => { await until(page, 'about to say something', () => document.getElementById('waiting')!.classList.contains('show'), 0, 4, 1 / 30); expect((await floor(page)).by).toBe('second'); };
  await press(live); await waited();
  await step(page, 90); await expect(page.locator('#waiting'), 'the camera is with them').toBeInViewport(); expect(await following(page)).toBe(true);
  // in vain; and asked for again
  expect(await rest(page)).toEqual([]); await call(page, 'skip', -1); expect(await speaking(page)).toBe(one); await press(live); await waited();
  if (phone()) {
    // on foot: it lands, and is still on its way here
    let here = () => {}; const held = new Promise<void>((r) => { here = r; }); await page.route(new RegExp(`/c/${two}\\.`), async (r) => { await held; await r.fallback(); });
    await hn.voice(two); for (let n = 0; n < 40; n++) { await step(page, 1); await expect(page.locator('#waiting'), 'the dots stay').toHaveClass(/show/); }
    here();
  } else {
    await call(page, 'sit', (await comments(page)).pop()!.table); await step(page, 60); expect((await call<{ id: number }[]>(page, 'turns'))[(await call<{ k: number }>(page, 'position')).k].id).toBe(two);
    await hn.voice(two);
  }
  await heard(page, two);
});

test('sitting down where the only one to hear has no voice yet, and their own place is at another table: they come over, and are seen to be waited for', async ({ page }) => {
  const hn = await landing(page, 'n50'); hn.put(Array.from({ length: 8 }, () => ({ by: 'first' }))); const [one] = hn.put([{ by: 'first', to: newest(hn.all), mute: true }]);
  await enter(page, 'n50', ',live&narrate&t=2h'); await press(page.getByRole('button', { name: 'Live' })); await rest(page);
  await call(page, 'sit', (await comments(page)).pop()!.table);
  await until(page, 'about to say something', () => document.getElementById('waiting')!.classList.contains('show'), 0, 4, 1 / 30);
  await step(page, 60); await expect(page.locator('#waiting')).toBeInViewport(); await hn.voice(one); await heard(page, one);
});

test('sitting down where the last of them has no voice yet, you hear whoever spoke just before; off to hear what\'s new as they\'re waited for, and down again, they still are, and nobody says the last thing twice; and they\'re heard as theirs lands', async ({ page }) => {
  const hn = await landing(page, 'n50'), [one] = hn.put([{ by: 'first', to: newest(hn.all) }]), [two] = hn.put([{ by: 'second', to: one, mute: true }]);
  await enter(page, 'n50', ',live&narrate&t=2h'); await named(page); await press(page.getByRole('button', { name: 'Live' })); await rest(page);
  await call(page, 'sit', (await comments(page)).find((c) => c.id === one)!.table); await until(page, 'somebody speaking there', (t, id) => t.saying()?.id === id, one, 5, 1 / 30);
  await until(page, 'whoever is next', (t, id) => t.turns()[t.position().k].id === id, two, 30);
  const [three] = await hn.land([{ by: 'third' }]); await offered(page, 'third'); await press(page.locator('#toast')); await heard(page, three);
  await until(page, 'down again', (t) => t.mode() === 'table', 0, 40, 1 / 30); await hn.voice(two); expect((await next(page, three)).id).toBe(two); await heard(page, two);
});

test('sitting down where whoever spoke last has left, though somebody from just before them is still about: you hear it from the start, with everybody there', async ({ page }) => {
  const hn = await landing(page, 'n50'), [one] = hn.put([{ by: 'first', to: newest(hn.all) }]), [two] = hn.put([{ by: 'second', to: one, mute: true }]); hn.put(Array.from({ length: 7 }, () => ({ by: 'first' })));
  await enter(page, 'n50', ',live&narrate&t=2h'); await press(page.getByRole('button', { name: 'Live' })); await speaking(page);
  await call(page, 'sit', (await comments(page)).find((c) => c.id === two)!.table); await step(page, 2); expect((await call<{ k: number }>(page, 'position')).k).toBe(0);
  const s = await until(page, 'somebody speaking there', (t) => t.saying(), 0, 12, 1 / 30); expect(s.mouth, 'not an empty chair').toBe(s.by);
});

test('up to date, and voices are slow to come, and not in the order people wrote: each is heard as theirs does, once, whatever has been said since; asked for till then; and the room doesn\'t go back in time for them', async ({ page }) => {
  const asks: { next?: number[]; passed?: number[] }[] = []; page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/want')) asks.push(r.postDataJSON()); });
  const hn = await landing(page, 'n50');
  await enter(page, 'n50', ',live&narrate&t=2h');
  const live = page.getByRole('button', { name: 'Live' }), skip = page.getByRole('button', { name: /^Skip/ }), here = async (who: string) => (await call<{ name: string }[]>(page, 'heads')).some((h) => h.name === who);
  await press(live); await rest(page);
  const [a, b, c, d] = await hn.land([{ by: 'anna', mute: true }, { by: 'bert', mute: true }, { by: 'carl', mute: true }, { by: 'dora', mute: true }]);
  await until(page, 'no voice for any of them', (t) => !t.floor().playing, 0, 60);
  // the second of them first; and the first of them is still wanted, and heard as theirs lands
  await hn.voice(b); await heard(page, b); expect(asks.at(-1)!.next).toContain(a);
  await step(page, 60); await hn.voice(a); await heard(page, a, 40); expect(asks.flatMap((x) => x.passed ?? []), 'never given up on').not.toContain(a);
  // the last of them; skipped: enough of them, not of whoever is still to be heard
  await hn.voice(d); await heard(page, d, 60); await step(page, 20); await press(skip);
  // (long enough for them to be one of the audience again: there by the clock, and by nothing else)
  await step(page, 30 * 12); expect(await here('dora')).toBe(true); await hn.voice(c); await heard(page, c, 40);
  for (let n = 0; n < 8; n++) { await step(page, 10); expect(await here('dora'), 'not gone, as if they hadn\'t come in yet').toBe(true); }
  expect(await rest(page), 'and nobody twice').toEqual([c]); await step(page, 1); await expect(live).toHaveAttribute('aria-pressed', 'true');
  if (phone()) return;
  // back two of them: it's all said again from there
  const says = (id: number) => until(page, 'them, speaking', (t, id) => t.floorSpeaking()?.id === id, id, 12, 1 / 30);
  await page.keyboard.press('k'); await says(d); await page.keyboard.press('k'); await says(c); expect(await rest(page)).toEqual([c, d]);
});

test('up to date, somebody whose voice can\'t be fetched is given up on, once and for all', async ({ page }) => {
  const hn = await landing(page, 'n50'); await page.route(/\/c\/77000001\./, (r) => r.fulfill({ status: 404, body: '' }));
  await enter(page, 'n50', ',live&narrate&t=2h'); await press(page.getByRole('button', { name: 'Live' })); await rest(page);
  await hn.land([{ by: 'silent' }]); expect(await rest(page)).toEqual([]);
  const [two] = await hn.land([{ by: 'after' }]); expect(await rest(page)).toEqual([two]);
});

test('with hours still to hear, what lands is a note to press: that, now, and then on from where you were', async ({ page }) => {
  const hn = await landing(page, 'n50');
  await enter(page, 'n50', ',live&narrate&t=1h'); await named(page);
  const all = await comments(page), note = page.locator('#toast'), bar = page.locator('#ftitle');
  await next(page, 0);
  const [id] = await hn.land([{ by: 'latecomer', to: all[2].id }]);
  await expect.poll(async () => { await step(page, 4); return note.textContent(); }, { timeout: 15_000 }).toMatch(/^latecomer just commented: hear it now/);
  const was = await speaking(page);
  await press(note); await step(page, 4);
  await expect(bar).toHaveText(/^Just in\s+1 of 1$/); await expect(page.locator('#back')).toHaveText('Resume'); await expect(page.locator('#back')).toHaveAccessibleName('Resume where you were');
  await until(page, 'them, heard', (t, id) => t.floorSpeaking()?.id === id, id, 12);
  await until(page, 'and back', (t) => !t.hearing(), 0, 40); await expect(note).toHaveText('That’s what’s new. Back to where you were');
  expect((await next(page, id)).id, 'where you were').toBe(was);
  await expect(bar).not.toContainText('Just in');
});

test('enough of what\'s new before it\'s over: back where you were all the same; and off to hear it from a table, back down at that table, at the comment you left', async ({ page }) => {
  const hn = await landing(page, 'n50');
  await enter(page, 'n50', ',live&narrate&t=1h'); await named(page);
  const all = await comments(page), note = page.locator('#toast'), back = page.locator('#back');
  await next(page, 0); const [one] = await hn.land([{ by: 'latecomer', to: all[2].id }]); await offered(page, 'latecomer');
  const was = await speaking(page);
  await press(note); await heard(page, one); if (phone()) await press(back); else await page.keyboard.press('Escape');
  await step(page, 2); expect(await call(page, 'hearing')).toBeNull(); await expect(back).toHaveText('Back'); expect((await next(page, one)).id, 'where you were').toBe(was);
  // (nobody is told of the next one for a while)
  await call(page, 'sit'); await step(page, 90); const [two] = await hn.land([{ by: 'straggler' }]); await offered(page, 'straggler');
  const at = async () => (await call<{ id: number }[]>(page, 'turns'))[(await call<{ k: number }>(page, 'position')).k].id, here = await table(page), left = await at();
  await press(note); await step(page, 4); expect((await floor(page)).mode, 'up, to hear them').toBe('floor'); await heard(page, two);
  await until(page, 'down again', (t) => t.mode() === 'table', 0, 40, 1 / 30); await step(page, 2); expect(await table(page)).toBe(here); expect(await at(), 'the comment you left').toBe(left);
});

test('off on a walk while what\'s new is said, from your feet or from a table: the camera stays yours, nobody sits you back down, and what you hear goes on from where you were', async ({ page }) => {
  test.skip(phone(), 'a keyboard');
  const hn = await landing(page, 'n50');
  await enter(page, 'n50', ',live&narrate&t=1h'); await named(page);
  const off = async (id: number) => {
    await page.locator('#toast').click(); await heard(page, id); expect(await following(page)).toBe(true);
    await page.keyboard.press('w'); expect(await following(page), 'taken').toBe(false);
    await until(page, 'that said', (t) => !t.hearing(), 0, 40, 1 / 30); await step(page, 2);
    expect(await following(page), 'and kept').toBe(false); expect((await floor(page)).mode).toBe('floor');
    return (await next(page, id)).id;
  };
  await next(page, 0); const [one] = await hn.land([{ by: 'latecomer' }]); await offered(page, 'latecomer');
  const was = await speaking(page); expect(await off(one), 'where you were').toBe(was);
  await call(page, 'sit'); await step(page, 90); const [two] = await hn.land([{ by: 'straggler' }]); await offered(page, 'straggler');
  const left = (await call<{ id: number }[]>(page, 'turns'))[(await call<{ k: number }>(page, 'position')).k].id; expect(await off(two), 'the comment you left').toBe(left);
});

test('paused when you were up to date, what lands is heard as you ask for it, once, and there\'s nothing to go back to but what else has landed', async ({ page }) => {
  const hn = await landing(page, 'n50');
  await enter(page, 'n50', ',live&narrate&t=2h'); await named(page);
  const pause = page.locator('#pause'), note = page.locator('#toast'), back = page.locator('#back'), live = page.getByRole('button', { name: 'Live' });
  await press(live); await rest(page);
  await press(pause); const [one] = await hn.land([{ by: 'first' }]); await offered(page, 'first');
  await press(note); await step(page, 1); await expect(back).toHaveText('Everyone'); expect(await rest(page), 'them, and nobody you had heard').toEqual([one]);
  await step(page, 1); await expect(live, 'up to date again').toHaveAttribute('aria-pressed', 'true');
  // two of them, and it's the second you're told of last: the first is still to be heard
  await press(pause); const [two] = await hn.land([{ by: 'second' }]); await offered(page, 'second'); const [three] = await hn.land([{ by: 'third' }]); await offered(page, 'third');
  await press(note); expect(await rest(page), 'each of them once').toEqual([three, two]);
});

test('paused as somebody who has just come in was speaking: what\'s new since, now; then them again, from the top; and nobody twice', async ({ page }) => {
  const hn = await landing(page, 'n50');
  await enter(page, 'n50', ',live&narrate&t=2h'); await named(page);
  const note = page.locator('#toast'); await press(page.getByRole('button', { name: 'Live' })); await rest(page);
  const [one] = await hn.land([{ by: 'first' }]); await expect.poll(async () => { await step(page, 30); return note.textContent(); }, { timeout: 60_000 }).toMatch(/^first just commented on/); await rest(page);
  // (a while on: the next one's note comes at once. A pause doesn't hold the clock here, as it does the sound's own: what they're saying mustn't be over)
  await step(page, 30 * 46); await call(page, 'skip', -1); await heard(page, one); await press(page.locator('#pause')); const [two] = await hn.land([{ by: 'second' }]); await offered(page, 'second');
  await press(note); await step(page, 1); await expect(page.locator('#back')).toHaveText('Resume'); expect(await rest(page)).toEqual([two, one]);
});

test('what lands while the last of those you chose is said isn\'t one of them, unless it is', async ({ page }) => {
  const hn = await landing(page, 'n50');
  await enter(page, 'n50', ',live&narrate&t=1h'); await named(page);
  const [one] = await hn.land([{ by: 'latecomer', to: (await comments(page))[2].id }]), bar = page.locator('#ftitle');
  await call(page, 'profile', 'latecomer'); await press(page.getByRole('button', { name: /^Hear their comment/ })); await heard(page, one);
  const [, two] = await hn.land([{ by: 'stranger' }, { by: 'latecomer' }]); await expect(bar).toHaveText(/^Only\s+latecomer\s+1 of 2$/);
  expect((await next(page, one, 40)).id, 'their other one').toBe(two); await expect(bar).toHaveText(/^Only\s+latecomer\s+2 of 2$/);
  const [three] = await hn.land([{ by: 'stranger' }]);
  expect((await next(page, two, 40)).id, 'and then the floor goes on').toBe(three); expect(await call(page, 'hearing'), 'as one of everybody\'s').toBeNull();
});

test('up to date and paused, Live plays it again; and a drag along the line that comes to nothing leaves you up to date: what lands next is said', async ({ page }) => {
  const hn = await landing(page, 'n50');
  await enter(page, 'n50', ',live&narrate&t=2h');
  const live = page.getByRole('button', { name: 'Live' }), pause = page.locator('#pause'), done = () => until(page, 'all of it said', (t) => !t.floor().playing, 0, 90);
  await press(live); await done(); await press(pause); await step(page, 1); await expect(pause).toHaveText('Play'); await expect(live, 'what lands won\'t be said').toHaveAttribute('aria-pressed', 'false');
  const [one] = await hn.land([{ by: 'first' }]); await step(page, 90); expect(await call(page, 'floorSpeaking'), 'paused').toBeNull();
  await press(live); await step(page, 1); await expect(pause).toHaveText('Pause'); await expect(live).toHaveAttribute('aria-pressed', 'true'); await heard(page, one); await done();
  if (!phone()) return;                                    // (a second finger)
  const hand = await drag(page, 0.9, 0.5); await hand.pinch(); await step(page, 4); await expect(live).toHaveAttribute('aria-pressed', 'true');
  const [two] = await hn.land([{ by: 'second' }]); await heard(page, two, 20);
});

test('up to date but for somebody with no voice yet, a drag along the line that comes to nothing doesn\'t lose them: they\'re heard as it lands', async ({ page }) => {
  test.skip(!phone(), 'a second finger');
  const hn = await landing(page, 'n50', 1);
  await enter(page, 'n50', ',live&narrate&t=2h'); await press(page.getByRole('button', { name: 'Live' })); const ids = await rest(page), last = (await comments(page)).pop()!.id; expect(ids).not.toContain(last);
  const [one] = await hn.land([{ by: 'since' }]); await heard(page, one, 40); await rest(page);
  const hand = await drag(page, 0.9, 0.5); await hand.pinch(); await step(page, 4); await hn.voice(last); expect(await rest(page), 'them, and nobody you\'ve heard since').toEqual([last]);
});

test('an answer that lands at the table you sit at is said there, once the others have had their say', async ({ page }) => {
  const hn = await landing(page, 'n50');
  await enter(page, 'n50', ',live&narrate&t=1h'); await call(page, 'sit'); await step(page, 90);
  const turns = await call<{ id: number }[]>(page, 'turns');
  const [id] = await hn.land([{ by: 'answerer', to: turns[0].id }]);
  const now = await call<{ id: number }[]>(page, 'turns');
  expect(now.map((u) => u.id), 'after the rest, though Hacker News has it further up').toEqual([...turns.map((u) => u.id), id]);
  // (along to the last of them)
  for (let n = 0; n < now.length + 2 && (await call<{ k: number }>(page, 'position')).k < now.length - 1; n++) { await press(page.getByRole('button', { name: /^Skip/ })); await step(page, 24); }
  const s = await until(page, 'them, heard', (t, id) => { const s = t.saying(); return s?.id === id && s.mouth && s; }, id, 30); expect(s.mouth, 'by themselves').toBe('answerer');
});

test('without the server\'s say-so (live), a floor is as you found it: the button isn\'t there, what lands waits till you come again, and what has all been said is over', async ({ page }) => {
  const hn = await landing(page, 'n50', 4);
  await enter(page, 'n50', '&narrate&t=2h'); await expect(page.locator('#latest')).toBeHidden(); await expect(page.locator('#skip')).toBeVisible();
  const all = await comments(page); await page.getByRole('slider', { name: /^Floor timeline/ }).focus(); await page.keyboard.press('End'); await page.waitForTimeout(420); await step(page, 3); await until(page, 'the end of it', (t) => !t.floor().playing);
  hn.put([{ by: 'newcomer', to: all[4].id }]); await hn.known(); expect(await comments(page)).toEqual(all);
  await hn.voices(); await step(page, 60); expect((await floor(page)).playing).toBe(false);
});

test('somebody raises their voice in a comment that has only just been voiced: the line has it marked there and then', async ({ page }) => {
  const hn = await landing(page, 'n50', 3);
  await enter(page, 'n50', ',live&narrate&t=1h');
  const marks = async () => Number(await page.locator('#timeline .tl-row').getAttribute('data-marks')), had = await marks();
  const ids = await hn.voices((u) => ({ ...u, v: [u.v![0], u.v![1], 'angry', 0.9] })); expect(ids.length).toBeGreaterThan(0); expect(await marks()).toBe(had + ids.length);
});

test('the sheet says what there is to hear and how long it takes; the top comments are heard, in the order they were written, and then everyone again', async ({ page }) => {
  await enter(page, 'onepassword', '&narrate&t=1h'); await named(page);
  const open = page.getByRole('button', { name: /^Find a comment, or choose what to hear/ }), sheet = page.getByRole('dialog', { name: /^Find a comment/ }), row = (name: RegExp) => sheet.getByRole('button', { name }), bar = page.locator('#ftitle');
  await press(open); await expect(sheet).toBeVisible(); await expect(open).toHaveAttribute('aria-expanded', 'true');
  if (phone()) await expect(sheet, 'no keyboard over half the screen, and no row ringed').toBeFocused(); else await expect(sheet.getByRole('searchbox')).toBeFocused();
  await expect(row(/^Everyone/)).toHaveAttribute('aria-pressed', 'true'); await expect(row(/^Everyone/)).toContainText('544 comments'); await expect(row(/^Everyone/)).toContainText(/\d h \d+ min/);
  await expect(row(/^Top comments/)).toContainText(/\d+ min/); await expect(row(/^Heated moments/)).toContainText(/\d+ min/);
  const r = await new AxeBuilder({ page }).include('#find').include('#controls').include('#floorbar').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
  await press(row(/^Top comments/)); await expect(sheet).toBeHidden(); await step(page, 4);
  await expect(bar).toHaveText(/^Top comments\s+1 of 24$/); await expect(page.getByRole('slider', { name: 'Floor timeline, top comments' })).toBeAttached();
  const h = await call<{ said: number[]; marks: number }>(page, 'hearing'); expect(h.marks).toBe(24); expect(h.said).toEqual(h.said.slice().sort((a, b) => a - b));
  // the first three of them, one after another: that's who is heard (on with a skip, so as not to wait for all they say)
  const all = await comments(page);
  for (let n = 0, was = 0; n < 3; n++) {
    const s = await next(page, was); was = s.id;
    expect(all.findIndex((c) => c.id === s.id), `the ${n + 1}. of them`).toBe(h.said[n]); await expect(bar).toContainText(`${n + 1} of 24`);
    await step(page, 20); await press(page.getByRole('button', { name: /^Skip/ }));
  }
  await press(open); await expect(row(/^Top comments/)).toHaveAttribute('aria-pressed', 'true'); await press(row(/^Everyone/)); await step(page, 4);
  expect(await call(page, 'hearing')).toBeNull(); await expect(bar).toContainText('1Password');
  // a press in the room puts it away, and that's all it does: the camera was following, and still is
  const { width, height } = page.viewportSize()!; expect(await following(page)).toBe(true);
  await press(open); await expect(sheet).toBeVisible(); if (phone()) await page.touchscreen.tap(width / 2, height * 0.7); else await page.mouse.click(width / 2, height * 0.8);
  await expect(sheet).toBeHidden(); await step(page, 10); expect(await following(page)).toBe(true);
});

test('a word or a person looked for, by the keyboard: whoever is called that, and every comment with it in; one of them is gone to; and Esc only puts the sheet away', async ({ page }) => {
  test.skip(phone(), 'a keyboard');
  await enter(page, 'onepassword', '&narrate&t=1h');
  const sheet = page.getByRole('dialog', { name: /^Find a comment/ }), field = sheet.getByRole('searchbox'), rows = sheet.locator('.row'), said = sheet.getByRole('status'), bar = page.locator('#ftitle');
  await page.keyboard.press('/'); await expect(field).toBeFocused(); await expect(field, 'the key itself isn\'t typed').toHaveValue('');
  // (typing is typing: J, N and Space drive nothing)
  const was = await state(page); expect(was.playing).toBe(true); await page.keyboard.type('zz jn'); await expect(said).toHaveText('Nobody on this floor has said “zz jn”'); await expect(rows).toHaveCount(0);
  expect(await state(page)).toEqual(was);
  await field.fill('AAVC'); await expect(rows.first()).toHaveText(/^aavci\d+ comments$/); await expect(rows.first().locator('b')).toHaveText('aavc');
  await expect(rows.nth(1)).toHaveText(/^Hear the \d+ that mention “AAVC”(under a minute|\d+ min)$/);
  const all = await comments(page), third = rows.nth(2); await expect(third.locator('.name')).toHaveText('aavci');
  // down the list, and Enter: to that comment, with everyone
  for (let n = 0; n < 3; n++) await page.keyboard.press('ArrowDown'); await expect(third).toBeFocused();
  await page.keyboard.press('Enter'); await expect(sheet).toBeHidden(); const one = await next(page, 0); expect(one.id).toBe(all.find((c) => c.by === 'aavci')!.id); expect(await call(page, 'hearing')).toBeNull();
  // Enter in the field is the first of them: the person
  await page.keyboard.press('/'); await field.fill('aavc'); await expect(rows.first()).toContainText('aavci'); await page.keyboard.press('Enter'); await step(page, 4); await expect(bar).toHaveText(/^Only\s+aavci\s+1 of \d+$/);
  // Esc: the sheet, then hearing them, then the floor
  await page.locator('#look').focus(); await page.keyboard.press('Enter'); await expect(sheet).toBeVisible(); await page.keyboard.press('Escape'); await expect(sheet).toBeHidden();
  await expect(page.locator('#look')).toBeFocused(); expect(await call(page, 'hearing')).toMatchObject({ name: 'aavci' });
  await page.keyboard.press('Escape'); await step(page, 2); expect(await call(page, 'hearing')).toBeNull(); expect((await floor(page)).mode).toBe('floor');
});

test('the sheet keeps the keyboard: on the same row as the words come in, and wherever in it you\'ve pressed; no key is the room\'s, and Esc only puts it away', async ({ page }) => {
  test.skip(phone(), 'a keyboard');
  let come!: () => void; const there = new Promise<void>((r) => { come = r; });
  await page.route(/\/find\//, async (r) => { await there; await r.continue(); });
  await enter(page, 'onepassword', '&narrate&t=1h');
  const sheet = page.getByRole('dialog', { name: /^Find a comment/ }), rows = sheet.locator('.row'), was = await state(page);
  await page.keyboard.press('/'); await page.keyboard.type('AAVC'); await expect(rows).toHaveCount(1); await page.keyboard.press('ArrowDown'); await expect(rows.first()).toBeFocused();
  come(); await expect(rows.nth(1)).toContainText('that mention'); await expect(rows.first(), 'the person, still').toBeFocused(); await expect(rows.first()).toContainText('aavci');
  const keys = async () => { for (const k of ['j', 'k', 'Enter', 'w', ' ', 'ArrowRight', 'e']) await page.keyboard.press(k); await expect(sheet).toBeVisible(); return state(page); };
  await sheet.locator('.top svg').click(); expect(await keys(), 'a bare part of it pressed').toEqual(was);
  await page.evaluate(() => (document.activeElement as HTMLElement).blur()); expect(await keys(), 'the keyboard nowhere at all').toEqual(was);
  await page.keyboard.press('Escape'); await expect(sheet).toBeHidden(); await step(page, 2); expect({ ...(await state(page)), said: 0 }).toEqual({ ...was, said: 0 });
  // (and closed, the keys are the room's again)
  await page.keyboard.press(' '); await step(page, 1); expect((await state(page)).pause).toBe('Play');
  // the line isn't under it: with the keyboard on its knob the arrows are the line's, sheet or no sheet; and J is nobody's
  await page.keyboard.press('/'); await expect(sheet).toBeVisible(); const knob = page.getByRole('slider', { name: /^Floor timeline/ }), at = () => knob.getAttribute('aria-valuenow'), here = await at();
  await knob.focus(); await page.keyboard.press('ArrowRight'); const there2 = await at(); expect(Number(there2)).toBeGreaterThan(Number(here)); await page.waitForTimeout(420); await step(page, 3);
  const now = await state(page); await page.keyboard.press('j'); await step(page, 1); expect(await state(page)).toMatchObject({ said: now.said, playing: now.playing }); await expect(sheet).toBeVisible();
});

test('at a table nothing in the sheet is what you\'re hearing; and Everyone has you up from it, the whole floor to hear', async ({ page }) => {
  await enter(page, 'onepassword', '&narrate&t=1h'); await call(page, 'sit'); await step(page, 90);
  const sheet = page.getByRole('dialog', { name: /^Find a comment/ }), all = sheet.getByRole('button', { name: /^Everyone/ });
  await press(page.locator('#look')); await expect(all).toHaveAttribute('aria-pressed', 'false'); await expect(sheet.locator('[aria-pressed=true]')).toHaveCount(0);
  await press(all); await expect(sheet).toBeHidden(); await step(page, 4); expect(await state(page)).toMatchObject({ mode: 'floor', playing: true, following: true, hearing: null }); await next(page, 0);
});

test('the server not answering, a name is still found, and it says it couldn\'t look through the words', async ({ page }) => {
  await page.route(/\/find\//, (r) => r.abort());
  await enter(page, 'n50', '&narrate');
  const name = (await comments(page))[0].by, sheet = page.getByRole('dialog', { name: /^Find a comment/ });
  await press(page.locator('#look')); await sheet.getByRole('searchbox').fill(name); await expect(sheet.locator('.row').first()).toContainText(name);
  await expect(sheet.getByRole('status')).toHaveText('Couldn’t look through the comments just now');
});

test('a long floor says how long it takes, once you\'ve looked round, and what the best of it takes; three times, and never again once you\'ve found it', async ({ page }) => {
  await enter(page, 'onepassword', '&narrate'); await named(page);
  const note = page.locator('#toast'), offered = async () => { await note.evaluate((e) => { e.textContent = ''; }); await call(page, 'offerTop'); return note.textContent(); };
  expect(await offered()).toMatch(/^All of it takes \d h( \d+ min)?\. The top 24 take \d+ min: hear those/);
  await press(note); await step(page, 4); await expect(page.locator('#ftitle')).toHaveText(/^Top comments\s+1 of 24$/);
  expect(await offered(), 'not while you\'re hearing them').toBe('');
  await press(page.locator('#back')); await step(page, 2);
  expect(await offered()).not.toBe(''); expect(await offered()).not.toBe(''); expect(await offered(), 'a fourth time').toBe('');
});

/** two stories, and the same people on both */
async function twoFloors(page: Page, fx: string) {
  const BASE = `/fx/${fx}/live/`, head = await (await page.request.get(`${BASE}head.json`)).json(), A: number = head.tower[0], B = 4243, there = await (await page.request.get(`${BASE}f/${A}/${head.floors[A]}.json`)).json();
  await page.route((u) => u.pathname === `${BASE}head.json` || u.pathname.startsWith(`${BASE}f/${B}/`), (r) => r.fulfill({ json: r.request().url().includes('head.json')
    ? { ...head, tower: [A, B], floors: { ...head.floors, [B]: 1 }, stories: { ...head.stories, [B]: ['The other one', 9, 80, 'fixture', ''] }, act: { [A]: 0, [B]: 0 }, people: { [A]: 50, [B]: 50 }, heat: {} }
    : { ...there, story: { ...there.story, id: B, title: 'The other one' }, rev: 1 } }));
  await page.route(/\/profile\//, (r) => r.fulfill({ json: { karma: 12, on: [[A, 2], [B, 3]] } }));
  return { A, B };
}

test('somebody you\'ve heard on another floor: it says so the first time they speak here; and their card has the other floors they\'re on, and takes you there to hear them', async ({ page }) => {
  await twoFloors(page, 'n50'); await enter(page, 'n50', '&narrate&t=1h');
  const s = await next(page, 0), who = page.locator('#subs .who'), again = page.locator('#subs .again');
  await expect(who).toContainText(s.by); await expect(again, 'the first floor: a stranger').toHaveCount(0);
  // their card: the other floor, not this one
  await call(page, 'profile', s.by);
  const card = page.getByRole('dialog', { name: 'Commenter' }), other = card.getByRole('button', { name: /The other one/ });
  await expect(card).toContainText('Also talking on'); await expect(card.locator('.also button')).toHaveCount(1); await expect(other).toHaveText('2The other one3 comments');
  await press(other); await until(page, 'on your way out', (t) => t.mode() === 'tower', 0, 20); await until(page, 'there', (t) => t.mode() === 'floor' && t.hearing(), 0, 40);
  await expect(page.locator('#ftitle')).toHaveText(new RegExp(`^Only\\s+${s.by}\\s+1 of \\d+$`));
  const here = await next(page, 0); expect(here.by).toBe(s.by); await expect(who).toContainText(s.by); await expect(again).toHaveText('heard on floor 1');
  // (once is enough)
  await step(page, 30 * 11); await call(page, 'skip', -1); await step(page, 60); await expect(who).toContainText(s.by); await expect(again).toHaveCount(0);
});

test('with somebody\'s card open, what\'s being said is never under it', async ({ page }) => {
  test.skip(phone(), 'a phone has the card instead of the words');
  await page.route(/\/profile\//, (r) => r.fulfill({ json: { karma: 12, created: 1400000000, brief: 'Writes about passwords, families and the people who forget both, at some length and with a good many examples.', interests: ['security', 'families', 'backups', 'support'] } }));
  await enter(page, 'onepassword', '&narrate&t=1h'); await named(page);
  const card = page.getByRole('dialog', { name: 'Commenter' });
  await call(page, 'profile', (await next(page, 0)).by); await expect(card).toContainText('Writes about passwords');
  for (const [width, height] of [[1280, 720], [960, 640]]) {
    await page.setViewportSize({ width, height }); await step(page, 4); await page.waitForTimeout(400);
    const got = await page.evaluate(async () => {
      const t = (window as unknown as { __tohn: T }).__tohn, subs = document.getElementById('subs')!, over = document.getElementById('profile')!, out = { seen: 0, under: [] as string[] };
      for (let n = 0; n < 30 * 20; n++) {
        t.frame(1 / 30, false);
        if (n % 15 !== 14) continue;
        await new Promise((r) => setTimeout(r, 260));        // (they go to their place in the page's own time)
        if (!subs.classList.contains('show')) continue;
        const words = document.createRange(), b = over.getBoundingClientRect(); words.selectNodeContents(subs); out.seen++;
        for (const q of words.getClientRects()) if (q.width > 1 && q.right > b.left && q.left < b.right && q.bottom > b.top && q.top < b.bottom) { out.under.push(`${n}: ${subs.className} ${subs.textContent!.slice(0, 40)}`); break; }
      }
      return out;
    });
    expect(got.seen, 'words to look at').toBeGreaterThan(15); expect(got.under, `${width} × ${height}`).toEqual([]);
  }
});

test('a row: the light over the table goes red as it\'s said and cools after; and the line has it marked, in the place it was said', async ({ page }) => {
  await enter(page, 'onepassword', '&narrate&t=30m'); await named(page);
  await press(page.locator('#look')); await press(page.getByRole('dialog', { name: /^Find a comment/ }).getByRole('button', { name: /^Heated moments/ })); await step(page, 4);
  const marks = page.locator('#timeline .tl-row'); expect(Number(await marks.getAttribute('data-marks')), 'every one of them').toBe(24);
  const red = () => page.evaluate(() => { const t = (window as unknown as { __tohn: T }).__tohn, s = t.floorSpeaking(); return { row: t.row() as number, over: s ? Math.max(0, ...t.lamps().filter((l: { table: number }) => l.table === s.table).map((l: { red: number }) => l.red)) : 0, any: Math.max(...t.lamps().map((l: { red: number }) => l.red)) }; });
  await until(page, 'voices raised', (t) => t.row() > 0.5, 0, 200); await step(page, 45);
  const hot = await red(); expect(hot.over, 'the light over them').toBeGreaterThan(0.5);
  // (as soon as nobody is angry for long enough: one may follow another)
  const cooled = await until(page, 'and cools', (t) => { const w = globalThis as { __since?: number }; if (t.row() > 0) { delete w.__since; return null; } w.__since ??= t.clock() as number; return Math.max(...t.lamps().map((l: { red: number }) => l.red)) < 0.2 ? { took: t.clock() - w.__since } : null; }, 0, 300, 1 / 30);
  expect(cooled.took, 'seconds').toBeLessThan(5);
});

test('a palm comes down on the table and the camera feels it; not for anybody who asked for less motion', async ({ page }) => {
  test.skip(phone(), 'once is enough');
  const jolts: Record<string, number> = {};
  for (const reducedMotion of ['no-preference', 'reduce'] as const) {
    await page.emulateMedia({ reducedMotion }); await enter(page, 'onepassword', '&narrate&t=134m');   // (somebody in a chair gets up out of it, 42 s on)
    // (a jolt is there and back from one frame to the next: nothing else the camera does is, whether it's still, on its way or turning)
    jolts[reducedMotion] = await page.evaluate(async () => {
      const t = (window as unknown as { __tohn: T }).__tohn, x: number[] = []; let most = 0, cuts = -1;
      for (let n = 0; n < 30 * 50; n++) {
        t.frame(1 / 30, false); if (n % 12 === 11) await new Promise((r) => setTimeout(r));
        const v = t.floorView(); if (v.cuts !== cuts) { x.length = 0; cuts = v.cuts; }
        x.push(v.cam[0]); if (x.length > 5) x.shift(); if (x.length < 5) continue;
        const [a, b, c] = [1, 2, 3].map((k) => x[k + 1] - 2 * x[k] + x[k - 1]);
        if (a * b < 0 && b * c < 0) most = Math.max(most, Math.min(Math.abs(a), Math.abs(b), Math.abs(c)));
      }
      return most;
    });
  }
  expect(jolts['no-preference'], 'm').toBeGreaterThan(0.005); expect(jolts.reduce).toBeLessThan(0.001);
});

test('on to the next in the last second before they get up: their chair and their palms are heard once, on foot and at a table', async ({ page }) => {
  const more: Record<string, number> = {}, noises = () => page.evaluate(() => (window as unknown as { __tohn: T }).__tohn.timeline().filter((x: { url: string }) => /^sfx:(chair|thump)$/.test(x.url)).length);
  for (const [where, t, k] of [['on foot', '134m', -1], ['at a table', '132m', 2]] as const) {
    await enter(page, 'onepassword', `&narrate&t=${t}`); if (k >= 0) await call(page, 'sit', k);
    const was = await until(page, 'somebody about to get up', (t) => (t.timeline().some((x: { url: string; when: number }) => x.url === 'sfx:thump' && x.when > t.clock() + 0.3) ? { id: (t.saying()?.id ?? 0) as number } : null), 0, 120, 1 / 30);
    const planned = await noises(); expect(planned, where).toBeGreaterThan(1);
    await press(page.locator('#skip')); await next(page, was.id); more[where] = (await noises()) - planned;
  }
  expect(more).toEqual({ 'on foot': 0, 'at a table': 0 });
});

/** The page as a visitor has it: in its own time, with their steps in its history; and it can be put behind another tab */
async function visit(page: Page, data: string) {
  await page.setViewportSize({ width: 480, height: 270 });  // (a renderer with no GPU, in real time)
  await page.addInitScript(() => {
    const raf = requestAnimationFrame.bind(window), held: FrameRequestCallback[] = []; let behind = false;
    Object.defineProperty(document, 'hidden', { get: () => behind });
    window.requestAnimationFrame = (f) => (behind ? held.push(f) : raf(f));                                    // (a hidden tab gets no frames)
    (window as unknown as { __behind: () => void }).__behind = () => { behind = true; document.dispatchEvent(new Event('visibilitychange')); };
  });
  await page.goto(`/?debug&webgl&data=${data}&play=${PLAY},live`); await expect(page.locator('#enter')).toBeEnabled({ timeout: 60_000 });
  await page.click('#enter'); await expect(page.locator('#splash')).toHaveClass(/gone/, { timeout: 120_000 });
  await page.locator('#fgo').click(); await expect(page.locator('body')).toHaveClass(/floorline/, { timeout: 120_000 });
}
const dbg = (page: Page, fn: string, ...a: unknown[]) => page.evaluate(([fn, a]) => { (window as unknown as { __dbg: T }).__dbg[fn as string](...(a as unknown[])); }, [fn, a] as const);
const inMode = (page: Page, m: string) => page.waitForFunction((m) => (window as unknown as { __dbg: T }).__dbg.mix().mode === m, m, { timeout: 90_000 });

test('up to date, and off to another tab: whoever comes in meanwhile is heard there', async ({ page }) => {
  test.skip(phone(), 'once is enough');
  await bend(page, /\/n50\/live\/c\/\d+\.f1\.json$/, (side) => brief(side, 2));
  const hn = await landing(page, 'n50'), who = page.locator('#subs .who');
  await visit(page, '/fx/n50/live/'); await page.locator('#latest').click();
  await expect(page.locator('#toast')).toContainText('That’s everything so far', { timeout: 120_000 });
  await page.evaluate(() => (window as unknown as { __behind: () => void }).__behind()); hn.put([{ by: 'newcomer', to: hn.all[4].id }]);
  await expect(who).toContainText('newcomer', { timeout: 60_000 });
});

test('a long floor says what the best of it takes, once you\'ve looked round; and from a table there, on to somebody\'s other floor, the first Back is out of that one', async ({ page }) => {
  test.skip(phone(), 'once is enough');
  const { A, B } = await twoFloors(page, 'onepassword');
  await visit(page, '/fx/onepassword/live/'); await expect(page.locator('#toast')).toHaveText(/^All of it takes .* The top 24 take \d+ min: hear those/, { timeout: 120_000 });
  expect(page.url()).toContain(`story=${A}`); await dbg(page, 'sit'); await inMode(page, 'table'); expect(page.url()).toContain('table=');
  await dbg(page, 'profile', 'aavci'); await page.getByRole('button', { name: /The other one/ }).click();
  await inMode(page, 'tower'); await inMode(page, 'floor'); await expect(page.locator('#ftitle')).toHaveText(/^Only\s+aavci/, { timeout: 90_000 }); expect(page.url()).toContain(`story=${B}`);
  await page.goBack(); await inMode(page, 'tower'); expect(page.url()).not.toContain('story=');
});

const SIZES = { phone: [[320, 568], [360, 740], [390, 844], [430, 932], [568, 320], [667, 375], [844, 390], [768, 1024], [1024, 768]], desk: [[640, 600], [700, 600], [900, 640], [1024, 700], [1280, 720], [1920, 1080]] };
test('the buttons along the bottom are all there and clear of each other, of the words beside them, and of the line, on any screen, on foot and at a table', async ({ page }) => {
  await page.route(/hacker-news\.firebaseio/, (r) => r.fulfill({ json: null }));
  await enter(page, 'onepassword', ',live,reply&narrate&t=3h'); await named(page);
  const wrong: string[] = [];
  for (const mode of ['on foot', 'at a table']) {
    if (mode === 'at a table') { await call(page, 'sit'); await step(page, 90); }
    for (const [width, height] of phone() ? SIZES.phone : SIZES.desk) {
      await page.setViewportSize({ width, height }); await step(page, 8); await page.waitForTimeout(450); await step(page, 2);
      wrong.push(...(await page.evaluate(({ touch }) => {
        const out: string[] = [], shown = (e: Element) => { const r = e.getBoundingClientRect(); let o = 1; for (let q: Element | null = e; q; q = q.parentElement) o *= getComputedStyle(q).visibility === 'hidden' ? 0 : +getComputedStyle(q).opacity; return r.width > 0 && r.height > 0 && o > 0.05; };
        const pills = [...document.querySelectorAll('#controls .pill')].filter(shown), box = (e: Element) => e.getBoundingClientRect(), name = (e: Element) => (e.textContent ?? '').trim() || e.id;
        const over = (a: DOMRect, b: DOMRect, by = 0) => a.left < b.right - by && b.left < a.right - by && a.top < b.bottom - by && b.top < a.bottom - by;
        const words = (e: Element) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect(); };
        if (pills.length < 3) out.push(`only ${pills.map(name).join(', ')}`);
        pills.forEach((p, i) => {
          const b = box(p);
          if (b.left < 0 || b.right > innerWidth || b.bottom > innerHeight) out.push(`${name(p)} is off the screen: ${Math.round(b.left)} to ${Math.round(b.right)}`);
          if (touch && b.height < 32) out.push(`${name(p)} is ${b.height.toFixed(0)} px tall`);
          if (p.scrollWidth > p.clientWidth + 1) out.push(`${name(p)}: its words are cut`);
          for (const q of pills.slice(i + 1)) if (over(b, box(q))) out.push(`${name(p)} is on ${name(q)}`);
          const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
          if (!p.contains(top)) out.push(`${name(p)} can't be pressed: ${top?.id || top?.className} is over it`);
          for (const id of ['hint', 'sitdown', 'map']) { const e = document.getElementById(id)!; if (shown(e) && (e.textContent || id === 'map') && over(b, id === 'hint' ? words(e) : box(e), 1)) out.push(`${name(p)} is on #${id}`); }
          for (const l of document.querySelectorAll('#subs .ln')) if (shown(l) && over(b, box(l), 1)) out.push(`${name(p)} is on the words`);
          const line = box(document.querySelector('#timeline .tl-track')!); if (touch && b.top < line.bottom) out.push(`${name(p)} is on the line`);
        });
        const bar = [...document.querySelectorAll('#floorbar > *')].filter(shown); bar.forEach((p, i) => { const b = box(p); if (b.left < 0 || b.right > innerWidth) out.push(`the title bar: ${p.id} is off the screen`); for (const q of bar.slice(i + 1)) if (over(b, box(q))) out.push(`${p.id} is on ${q.id}`); });
        return out;
      }, { touch: phone() })).map((w) => `${mode}, ${width} × ${height}: ${w}`));
    }
  }
  expect(wrong).toEqual([]);
});

test('eight hundred people, and somebody walks in: the picture doesn\'t stop for it', async ({ page }) => {
  test.skip(phone(), 'once is enough');
  const hn = await landing(page, 'n800');
  await enter(page, 'n800', ',live&narrate&t=1h'); const all = await comments(page);
  await page.evaluate(() => { const w = window as unknown as { __tohn: T; __longest: number }, was = w.__tohn.frame, n = () => w.__tohn.floorComments().length; let had = n(); w.__longest = 0;
    w.__tohn.frame = (...a) => { const t = performance.now(); was(...a); const took = performance.now() - t; if (n() !== had) { had = n(); w.__longest = took; } }; });
  await hn.land([{ by: 'newcomer', to: all[4].id }, { by: 'opener' }]);
  const took = await page.evaluate(() => (window as unknown as { __longest: number }).__longest);
  console.log(`a frame in which two comments join a floor of ${all.length}: ${took.toFixed(1)} ms`);
  expect(took).toBeGreaterThan(0); expect(took, 'ms, on a machine several times slower than a phone at this').toBeLessThan(120);
});
