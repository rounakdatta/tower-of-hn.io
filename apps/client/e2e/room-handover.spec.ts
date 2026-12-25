// One thing taking over from another: the line in hand while a table is left, a floor left with the line in hand, someone
// asked for in the middle of a flight, a camera taken half way across the hall, a joke cut off before its end. Each of
// these once left something behind (a voice over the tower, a room without its signs, a flight that ended minutes later in
// one frame, laughter over somebody else), and none of it shows in a test that does one thing at a time. Stepped by hand
// on the 1Password floor (356 people).
import { test, expect, type Page } from '@playwright/test';
import { PLAY, step, until, call, enter, fixed, floor, drag, onMap, type W } from './room/drive.ts';

type T = Record<string, (...a: any[]) => any>;
interface View { cam: [number, number]; busy: boolean; following: boolean }
type Said = { by: string; id: number; table: number; seated: boolean | null; at: { x: number; z: number } | null } | null;
type Head = { name: string; x: number; y: number; z: number; table: boolean };
const view = (page: Page) => call<View>(page, 'floorView');
const speaking = (page: Page) => call<Said>(page, 'floorSpeaking');
const somebody = (page: Page) => until(page, 'somebody speaking', (t) => t.floorSpeaking());
/** `n` frames, one by one: the furthest the camera goes in any of them (m) */
const watched = (page: Page, n: number) => page.evaluate((n) => {
  const t = (window as unknown as { __tohn: T }).__tohn; let most = 0, p = t.scene().cam as number[];
  for (let k = 0; k < n; k++) { t.frame(1 / 60, false); const c = t.scene().cam as number[]; most = Math.max(most, Math.hypot(c[0] - p[0], c[1] - p[1], c[2] - p[2])); p = c; }
  return most;
}, n);
/** their card's button: only them, from their first word. (With a finger where there are fingers: a mouse is left lying
 *  where the card was, over the line, and raises it) */
const hear = async (page: Page, who: string) => {
  await call(page, 'profile', who);
  const b = page.getByRole('button', { name: /^Hear (their comment|all \d+ comments)/ });
  await (test.info().project.use.hasTouch ? b.tap() : b.click());
};

test('asked to hear whoever is speaking, from the top: they stay where they are and say it, though they came forward for it', async ({ page }) => {
  await enter(page, 'onepassword', '&narrate&t=2h');
  const done: string[] = [];
  for (let round = 0; round < 2; round++) {
    const now = await until(page, 'somebody at a table\'s front, on their feet, saying their first', (t, done) => {
      const s = t.floorSpeaking();
      if (!s?.at || s.seated !== false || done.includes(s.by)) return null;
      return t.floorComments().find((c: { by: string }) => c.by === s.by).id === s.id && !t.people().find((p: { name: string }) => p.name === s.by)?.walking ? s as NonNullable<Said> : null;
    }, done, 900);
    done.push(now.by);
    await step(page, 24);
    const of = async () => (await call<{ name: string; x: number; z: number }[]>(page, 'people')).find((p) => p.name === now.by), was = (await of())!;
    await hear(page, now.by);
    let far = 0, said = 0;
    for (let n = 0; n < 24; n++) {
      await step(page, 5); if (n % 4 === 0) await page.waitForTimeout(5);
      const p = await of(), s = await speaking(page);
      if (p) far = Math.max(far, Math.hypot(p.x - was.x, p.z - was.z));
      if (s) expect(s.id).toBe(now.id);
      if (s?.at) said++;
    }
    expect(far, `${now.by} stays where they are`).toBeLessThan(0.3);
    expect(said, `${now.by} is there, saying it`).toBeGreaterThan(18);
    await page.keyboard.press('Escape');
  }
});

test('a hand on the line on the way up from a table: the signs and the map are there', async ({ page }) => {
  await enter(page, 'onepassword', '&narrate&t=2h');
  await call(page, 'sit'); await step(page, 60);
  await expect(page.locator('#map')).not.toHaveClass(/show/);
  await call(page, 'standUp'); await step(page, 8);
  const d = await drag(page, 0.4, 0.5, 6, 2); await d.up(); await page.waitForTimeout(60); await step(page, 90);
  expect((await floor(page)).mode).toBe('floor');
  await expect(page.locator('#map')).toHaveClass(/show/);
  await expect(page.locator('#labels')).toHaveClass(/show/);
  expect(await page.locator('#labels .tlabel.on').count(), 'signs over the tables in view').toBeGreaterThan(0);
});

test('a floor left with the line in hand goes quiet, and the next one is entered as if nothing had happened', async ({ page }) => {
  const wrong: string[] = []; page.on('pageerror', (e) => wrong.push(e.message));
  await enter(page, 'onepassword', '&narrate&t=2h');
  await somebody(page);
  const d = await drag(page, 0.3, 0.6, 8, 3);
  await call(page, 'leave'); await page.waitForTimeout(80);
  for (let k = 0; k < 10; k++) { await step(page, 24); await page.waitForTimeout(8); expect(await call(page, 'saying'), 'nobody is heard over the tower').toBeNull(); }
  await d.up(); await page.waitForTimeout(60); await step(page, 60);
  expect(await call(page, 'saying')).toBeNull();
  expect((await floor(page)).mode).toBe('tower');
  await page.evaluate(() => (window as unknown as W).__tohn.enter(0));
  await page.waitForFunction(() => (window as unknown as W).__tohn.mode() === 'floor');
  await step(page, 180);
  expect((await view(page)).following, 'following again').toBe(true);
  await somebody(page);
  expect(wrong).toEqual([]);
});

test('a camera taken half way across the hall has forgotten where it was going; asked to follow again, it flies from where it is', async ({ page }) => {
  await enter(page, 'onepassword', '&narrate&t=1h');
  await until(page, 'the camera on its way somewhere', (t) => { const v = t.floorView(); return v.following && v.busy; });
  await step(page, 6);
  await page.keyboard.press('w');
  expect((await view(page)).following, 'taken').toBe(false);
  expect(await watched(page, 420), 'down to your feet, and seven seconds there').toBeLessThan(0.7);
  await hear(page, 'commandersaki');
  expect(await watched(page, 420), 'and off to them').toBeLessThan(1.6);
  expect((await view(page)).following).toBe(true);
});

test('asked to follow on the way up from a table, or on the way to one, the camera goes with the voice', async ({ page }) => {
  await enter(page, 'onepassword', '&narrate&t=2h');
  const tables = await call<{ k: number; x: number; z: number }[]>(page, 'tables');
  const follows = async (why: string) => {
    let there = 0, seen = 0;
    for (let k = 0; k < 80; k++) {
      await step(page, 8, 1 / 16); if (k % 6 === 0) await page.waitForTimeout(5);
      const v = await view(page), s = await speaking(page);
      if (v.busy || !s) continue;
      seen++; if (Math.hypot(v.cam[0] - tables[s.table].x, v.cam[1] - tables[s.table].z) < 6) there++;
    }
    expect((await view(page)).following, why).toBe(true);
    expect(seen, why).toBeGreaterThan(20);
    expect(there / seen, `${why}: the camera is where they're speaking`).toBeGreaterThan(0.8);
  };
  await call(page, 'sit'); await step(page, 60);
  await call(page, 'standUp'); await step(page, 10);
  await hear(page, 'commandersaki');
  await follows('getting up');
  await page.locator('#back').click();                     // (everyone again)
  await page.keyboard.press('w'); await step(page, 60);
  // over the hall to the furthest table, and asked half way
  const at = await call<{ x: number; z: number }>(page, 'where'), off = (t: { x: number; z: number }) => Math.hypot(t.x - at.x, t.z - at.z);
  await call(page, 'goTo', tables.slice().sort((a, b) => off(b) - off(a))[0].k); await step(page, 20);
  expect((await view(page)).busy, 'on the way').toBe(true);
  await hear(page, 'commandersaki');
  await follows('on the way to a table');
});

test('taking the camera where somebody stands sets you down beside them, and not in anybody else', async ({ page }) => {
  await enter(page, 'onepassword', '&narrate&t=3h');
  const heads = await call<Head[]>(page, 'heads'), low = Math.min(...heads.map((h) => h.y));
  // (on their feet, those in the thick of a crowd first. The place itself is hall.ts's `standing`, tested there)
  const near = (h: Head) => heads.filter((o) => o !== h && Math.hypot(o.x - h.x, o.z - h.z) < 1).length;
  const them = heads.filter((h) => !h.table && h.y > low + 0.35).sort((a, b) => near(b) - near(a)).slice(0, 8);
  expect(them.length, `of ${heads.length}`).toBe(8);
  for (const [k, h] of them.entries()) {
    if (!(await view(page)).following) await hear(page, k % 2 ? 'commandersaki' : 'tptacek');
    await call(page, 'lens', h.x, 1.6, h.z, 0, 1.2, 0); await step(page, 1);
    await page.keyboard.press('w'); await step(page, 24, 1 / 15);
    expect((await view(page)).following).toBe(false);
    const c = (await call<{ cam: number[] }>(page, 'scene')).cam, clear = Math.min(...(await call<Head[]>(page, 'heads')).map((o) => Math.hypot(o.x - c[0], o.z - c[2])));
    expect(clear, `where ${h.name} stands, ${near(h)} round them`).toBeGreaterThan(0.25);
    expect(Math.hypot(c[0] - h.x, c[2] - h.z), 'and no further than it takes').toBeLessThan(2);
  }
});

test('the map takes you there while the camera is following, too', async ({ page }) => {
  await enter(page, 'onepassword', '&narrate&t=1h');
  await until(page, 'the camera at a table', (t) => { const v = t.floorView(); return v.following && !v.busy && Math.hypot(v.cam[0], v.cam[1]) > 6; });
  const { tables } = await call<{ tables: number[][] }>(page, 'plan'), { R } = await floor(page);
  // the emptiest place in the hall: a tap near a table goes to the table
  const to = { x: 0, z: 0, clear: 0 };
  for (let x = -R; x < R; x += 0.5) for (let z = -R; z < R; z += 0.5) { const clear = Math.min(R - 3 - Math.hypot(x, z), ...tables.map(([a, b, r]) => Math.hypot(a - x, b - z) - r)); if (clear > to.clear) Object.assign(to, { x, z, clear }); }
  expect(to.clear).toBeGreaterThan(1.5);
  await onMap(page, to); await step(page, 110, 1 / 20);
  const v = await view(page);
  expect(v.following, 'on your own feet').toBe(false);
  expect(Math.hypot(v.cam[0] - to.x, v.cam[1] - to.z), 'there').toBeLessThan(1.5);
});

test('a link\'s moment is its own floor\'s: any other opens at its start', async ({ page }) => {
  const open = async (q: string) => {
    await page.goto(`/?record&manual&webgl&data=/fx/onepassword/live/&play=${PLAY}${q}`);
    await page.waitForFunction(() => (window as unknown as W).__ready === true);
    await page.evaluate(() => (window as unknown as W).__tohn.enter(0));
    await page.waitForFunction(() => (window as unknown as W).__tohn.mode() === 'floor');
    await step(page, 4);
    return (await floor(page)).t;
  };
  const start = await open(''), other = await open('&story=1&t=2h'), sid = await page.evaluate(() => ((window as unknown as { __tohn: T }).__tohn.towerDebug().slots as { sid: number; rank: number }[]).find((s) => s.rank === 0)!.sid);
  expect(other, 'a story that has gone from the front page').toBe(start);
  expect(await open(`&story=${sid}&t=2h`), 'its own').toBeCloseTo(7200, 0);
});

test('a drag that comes to nothing gives the floor back as it was: one person goes on with what they were saying, and a pause is still a pause', async ({ page }) => {
  test.skip(!test.info().project.use.hasTouch, 'it takes a second finger');
  await enter(page, 'onepassword', '&narrate&t=1h');
  await hear(page, 'tptacek');
  // well into something of theirs, with others' comments written since: the room's clock has moved on past those
  const now = await until(page, 'far enough into one of theirs', (t) => { const s = t.floorSpeaking(); return s && t.floor().said > t.floorComments().find((c: { id: number }) => c.id === s.id).i + 1 ? s as NonNullable<Said> : null; }, null, 900);
  await (await drag(page, 0.2, 0.6, 6, 2)).pinch();
  expect((await floor(page)).mode).toBe('floor');
  expect((await somebody(page)).id, 'the same comment, from its start').toBe(now.id);
  await page.keyboard.press('Escape');                   // (everyone)
  await somebody(page);
  await page.keyboard.press(' '); await step(page, 5);
  expect((await floor(page)).playing).toBe(false);
  await (await drag(page, 0.6, 0.3, 6, 2)).pinch(); await step(page, 60);
  expect((await floor(page)).playing, 'still paused').toBe(false);
  await page.keyboard.press(' ');
  await until(page, 'it goes on', (t) => t.floor().playing && t.floorSpeaking(), null, 12);
});

test('the room laughs as a joke ends, once; one that\'s cut off gets no laugh, whoever speaks next', async ({ page }) => {
  await enter(page, 'onepassword', '&narrate&force=joke&t=2h');
  /** the next comment to begin after `id`, seen through to its end: when it began and ended, and when the room laughed */
  const heard = (id: number, cut = 0) => page.evaluate(async ([id, cut]) => {
    const t = (window as unknown as { __tohn: T }).__tohn, now = () => t.floorSpeaking()?.id ?? 0, laughs = new Set<number>();
    const go = async (n: number) => { t.frame(1 / 30, false); if (n % 12 === 0) await new Promise((r) => setTimeout(r)); };
    let n = 0;
    while ((!now() || now() === id) && n++ < 9000) await go(n);
    const me = now(), from = t.clock();
    let to = from;
    while (now() === me && n++ < 9000 && !(cut && t.clock() - from > cut)) { await go(n); const r = t.audienceState().react; if (r[3] === 2 && r[2] > from - 0.1) laughs.add(r[2]); if (now() === me) to = t.clock(); }
    return { id: me, from, to, laughs: [...laughs] };
  }, [id, cut] as const);
  const first = await heard((await somebody(page)).id);
  expect(first.to - first.from, 'long enough to tell').toBeGreaterThan(1.5);
  expect(first.laughs.length, 'laughs').toBe(1);
  expect(first.to - first.laughs[0], 'as it ends').toBeLessThan(1.4);
  // the next: cut off a second in. Whoever speaks then isn't laughed at till they're done
  const cut = await heard(first.id, 1);
  expect(cut.laughs).toEqual([]);
  await page.getByRole('slider', { name: /^Floor timeline/ }).focus(); await page.keyboard.press('ArrowRight'); await page.waitForTimeout(420); await step(page, 1);
  const next = await heard(cut.id);
  expect(next.laughs.length).toBe(1);
  expect(next.to - next.laughs[0], 'as they finish, not before').toBeLessThan(1.4);
});

test('somebody you ask to hear whose comment has no voice yet is waited for, where they are; and if it never comes, that\'s what it says', async ({ page }) => {
  const who = 'SSLy'; let landed = false, rev = 0;        // (one comment, an hour and a half in, 3 s long)
  await page.route((u) => /^\/fx\/onepassword\/live\/(head\.json|f\/)/.test(u.pathname), async (r) => {
    // (a second revision of the floor, once it's landed: the first, with their voice in it)
    const url = r.request().url(), second = url.endsWith('/2.json'), f = await (await r.fetch({ url: second ? url.replace(/2\.json$/, `${rev}.json`) : url })).json();
    if (url.endsWith('head.json')) { rev = Object.values(f.floors)[0] as number; if (landed) { f.epoch = 2; for (const k of Object.keys(f.floors)) f.floors[k] = 2; } }
    else if (second) f.rev = 2;
    else for (const t of f.tables) for (const u of t.turns) if (u.by === who) delete u.v;
    await r.fulfill({ json: f });
  });
  await enter(page, 'onepassword', '&narrate&t=1h');
  const dots = page.locator('#waiting'), toast = page.locator('#toast');
  await hear(page, who); await step(page, 100);
  // the camera has gone to them, and the dots are over their head
  const head = (await call<Head[]>(page, 'heads')).find((h) => h.name === who)!, v = await view(page);
  expect(Math.hypot(v.cam[0] - head.x, v.cam[1] - head.z), 'the camera is with them').toBeLessThan(7);
  await expect(dots).toHaveClass(/show/);
  const box = (await dots.boundingBox())!, up = (await call<{ x: number; y: number }>(page, 'project', head.x, 1.5, head.z))!;
  expect(Math.abs(box.x + box.width / 2 - up.x), 'over them').toBeLessThan(60);
  expect(await call(page, 'saying')).toBeNull();
  await step(page, 160, 1 / 15);
  expect(await call(page, 'hearing'), 'given up on').toBeNull();
  await expect(toast).toHaveText(`${who}’s comment isn’t voiced yet. Everyone again`);
  await expect(dots).not.toHaveClass(/show/);
  // asked again, and this time it comes while you wait
  await hear(page, who); await step(page, 60);
  await expect(dots).toHaveClass(/show/);
  landed = true;
  await expect.poll(async () => { await step(page, 3); return (await speaking(page))?.by; }, { timeout: 15_000 }).toBe(who);
  await expect(dots).not.toHaveClass(/show/);
  await until(page, 'all of it', (t) => !t.hearing(), null, 60);
  await expect(toast).toHaveText(`That’s all ${who} said here. Everyone again`);
});

test('a finger resting all along the line leaves nothing behind: only the words about to be said are in memory', async ({ page }) => {
  await enter(page, 'onepassword', '&narrate&t=1h');
  await step(page, 60); await page.waitForTimeout(100);
  expect(await call(page, 'floorHeld')).toBeLessThanOrEqual(4);
  const d = await drag(page, 0.1, 0.12, 2, 1);
  for (let f = 0.15; f < 0.95; f += 0.07) { await d.to(f); await page.waitForTimeout(230); await step(page, 2); }
  await page.waitForTimeout(150);
  const n = await call<number>(page, 'floorHeld');
  expect(n, 'the finger\'s place').toBeGreaterThan(0); expect(n).toBeLessThanOrEqual(2);
  await d.up(); await page.waitForTimeout(150); await step(page, 90); await page.waitForTimeout(150);
  expect(await call(page, 'floorHeld')).toBeLessThanOrEqual(4);
  expect(await speaking(page), 'and it plays from there').not.toBeNull();
});

test('with the screen off, a floor that\'s talking still hears of new voices as they land; a quiet one hardly asks', async ({ page }) => {
  await page.addInitScript(() => { let off = false; Object.defineProperty(document, 'hidden', { get: () => off }); (window as unknown as { screenOff: (x: boolean) => void }).screenOff = (x) => { off = x; document.dispatchEvent(new Event('visibilitychange')); }; });
  let asked = 0; page.on('request', (r) => { if (r.url().endsWith('/head.json')) asked++; });
  await enter(page, 'onepassword', '&narrate&t=1h');
  await somebody(page);
  await page.evaluate(() => (window as unknown as { screenOff: (x: boolean) => void }).screenOff(true));
  asked = 0; await page.waitForTimeout(7000);
  expect(asked, 'talking').toBeGreaterThanOrEqual(3);
  await page.keyboard.press(' '); await step(page, 3);
  asked = 0; await page.waitForTimeout(7000);
  expect(asked, 'paused').toBeLessThanOrEqual(1);
});

test('Next, pressed just as a finished table takes you on, is that one move; pressed again a moment later, it\'s another', async ({ page }) => {
  // (the two together took you past a table you never got to see: dark, two pictures of it, and dark again)
  await fixed(page);
  await enter(page, 'n50', '&narrate&t=9000');
  const { least, count } = await page.evaluate(() => {
    const t = (window as unknown as { __tohn: T }).__tohn, said = new Map<number, number>();
    for (const c of t.floorComments() as { table: number }[]) said.set(c.table, (said.get(c.table) ?? 0) + 1);
    return { least: [...said].sort((a, b) => a[1] - b[1])[0][0], count: t.tables().length as number };
  });
  /** which table you're at */
  const at = () => page.evaluate(() => { const t = (window as unknown as { __tohn: T }).__tohn, p = t.scene().table.pos; return t.tables().findIndex((q: { x: number; z: number }) => Math.hypot(q.x - p[0], q.z - p[2]) < 0.05); });
  await call(page, 'sit', least); await step(page, 60);
  expect(await at()).toBe(least);
  await until(page, 'the table is finished, and takes you on', (t, k) => { const p = t.scene().table.pos, q = t.tables()[k]; return Math.hypot(q.x - p[0], q.z - p[2]) > 0.05; }, least);
  await page.locator('#next').click(); await step(page, 6);
  expect(await at(), 'on by itself, and Next pressed').toBe((least + 1) % count);
  await step(page, 45);
  await page.keyboard.press('n'); await step(page, 6);
  expect(await at(), 'and Next again, a second and a half later').toBe((least + 2) % count);
});

test('somebody on their way to a table\'s front as you sit down there comes on, and says it', async ({ page }) => {
  // (whoever was acting on the floor is let go as you sit down, and whoever was walking was sent home, those called to your
  // own table too: round they went, and then back again when their turn came)
  await fixed(page);
  await enter(page, 'onepassword', '&narrate&t=2h');
  await call(page, 'goTo', 0); await step(page, 120);          // (the biggest table: its own crowd stands round it, and steps forward to speak)
  const seen: string[] = [];
  for (let n = 0; n < 2; n++) {
    const them = await until(page, 'somebody on their way to a table\'s front', (t, seen) => {
      const tables = t.plan().tables as [number, number, number][], far = (a: { x: number; z: number }, [x, z]: number[]) => Math.hypot(a.x - x, a.z - z);
      for (const p of t.people() as { i: number; name: string; x: number; z: number; walking: boolean }[]) {
        const to = p.walking && !seen.includes(p.name) ? (t.crowd as unknown as { people: { walk?: { path: { x: number; z: number }[] } }[] }).people[p.i].walk?.path.at(-1) : undefined;
        const k = to ? tables.findIndex((q) => far(to, q) < q[2] + 1.5) : -1, own = t.floorPlace(p.name);
        // (nearer the table than their own place is, or another table than theirs: called there, not on their way back; and with some way to go)
        if (k >= 0 && own && (own.home !== k || far(to!, tables[k]) < far(own, tables[k]) - 0.2) && Math.hypot(p.x - to!.x, p.z - to!.z) > 0.5) return { name: p.name, k, x: to!.x, z: to!.z };
      }
      return null;
    }, seen, 900, 1 / 30);
    seen.push(them.name);
    await call(page, 'sit', them.k);
    const got = await page.evaluate(async ({ name, x, z }) => {
      const w = window as unknown as { __tohn: T; __here: () => Promise<void> }, t = w.__tohn; let near = 99, back = 0, gone = 0, said = -1;
      for (let n = 0; n < 30 * 45 && said < 0; n++) {
        t.frame(1 / 30, false); if (n % 10 === 9) await w.__here();
        const p = (t.people() as { name: string; x: number; z: number }[]).find((p) => p.name === name);
        if (p) { const d = Math.hypot(p.x - x, p.z - z); near = Math.min(near, d); back = Math.max(back, d - near); } else gone++;
        if (t.saying()?.mouth === name) said = n / 30;
      }
      return { near, back, gone, said };
    }, them);
    const what = `${them.name}, on the way to table ${them.k}: `;
    expect(got.gone, `${what}frames they weren't there`).toBe(0);
    expect(got.back, `${what}metres they went back`).toBeLessThan(0.4);
    expect(got.said, `${what}seconds till they said it`).toBeGreaterThanOrEqual(0);
    await call(page, 'standUp'); await step(page, 120);
  }
});
