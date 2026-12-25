// The floor timeline (FLOOR_TIMELINE, with CROWD_V2): the whole floor in one building, every table and every person of
// it, and one line for the floor's own clock. Dragging the line moves the whole room to that moment: people come and go,
// tables open and light, every count is the clock's; any path through the line lands on the same room as going there
// directly; letting go plays the floor's narration from there, in the order the comments were written. Chromium, the
// scene's clock stepped by hand; the line is driven with the real mouse, keys and touch input.
import { test, expect } from '@playwright/test';
import { PLAY, step, bend, brief, call, enter, fixed, floor, slider, at, drag, onMap, settle, same, until, type Floor, type W } from './room/drive.ts';

test('the whole 1Password floor is one building: 58 tables, 356 people, every one placed, the walls drawn back to hold them', async ({ page }) => {
  await enter(page, 'onepassword');
  const f = await floor(page);
  expect(f.on).toBe(true);
  expect(f.tables).toBe(58);
  expect(f.people).toBe(356);
  expect(f.R, 'a hall several times the tower\'s room').toBeGreaterThan(15);
  expect(f.R).toBeLessThan(34);
  expect(f.revealed).toBe(true);
  expect(f.clip, 'the walls have drawn back past the outermost table').toBeGreaterThan(f.R);
  expect(f.line, 'the floor\'s line is along the bottom').toBe(true);
  await expect(slider(page)).toBeAttached();
  // a visit starts with the floor's first comment: one person in the room, one table open
  expect(f.here).toBe(1);
  await same(page, 'the room on arrival');
});

test('dragging the line moves the whole floor: the room fills and empties as people come and go, tables open, and every count is the clock\'s', async ({ page }) => {
  await enter(page, 'onepassword');
  const d = await drag(page, 0.01, 0.01, 1, 2);
  const seen: Floor[] = [];
  for (let s = 1; s <= 24; s++) {
    await d.to(0.01 + (0.98 * s) / 24);
    await page.waitForTimeout(40); await step(page, 3);
    seen.push(await floor(page));
    await same(page, `step ${s}`, false);
  }
  await d.up();
  const here = seen.map((f) => f.here), opened = seen.map((f) => f.said);
  expect(Math.max(...here), `the room at its fullest (${Math.max(...here)}) and near the end (${here[here.length - 1]})`).toBeGreaterThan(here[here.length - 1] + 20);
  expect(Math.max(...here)).toBeGreaterThan(30);
  for (let k = 1; k < opened.length; k++) expect(opened[k], 'forward is forward: the latest comment only moves on').toBeGreaterThanOrEqual(opened[k - 1]);
});

test('any path through the line lands on the same room as going straight there (1,000 random seeks, real drags and keys, a shared link)', async ({ page, browser }) => {
  await enter(page, 'onepassword');
  // 1,000 seeks as a drag makes them (no drawing), every one's room checked against the clock's from scratch
  const bad = await page.evaluate(() => {
    const t = (window as unknown as W).__tohn, end = (t.floor() as { end: number }).end;
    let s = 7, wrong = 0;
    const r = () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
    let x = 0;
    for (let k = 0; k < 1000; k++) {
      const m = r();
      x = m < 0.5 ? Math.max(0, Math.min(end, x + (r() - 0.5) * end * 0.03)) : m < 0.8 ? r() * end : m < 0.9 ? 0 : end * (0.9 + r() * 0.1);
      t.floorAt(x); t.frame(1 / 60, false);
      if (t.floorHash(false, false) !== t.floorHash(true, false)) wrong++;
    }
    return wrong;
  });
  expect(bad, 'seeks whose room differed from the clock\'s').toBe(0);
  // real input: drags back and forth, the keys, Home and End; settled, the room is the moment's
  const d = await drag(page, 0.2, 0.7, 8, 2);
  await d.to(0.1); await step(page, 2); await d.to(0.85); await step(page, 2); await d.to(0.4); await step(page, 2);
  await d.up(); await settle(page);
  await same(page, 'after a drag back and forth');
  await slider(page).focus();
  for (const k of ['ArrowRight', 'ArrowRight', 'Shift+ArrowRight', 'ArrowLeft', 'End', 'Home', 'Shift+ArrowRight', 'Shift+ArrowRight']) { await page.keyboard.press(k); await step(page, 2); }
  await page.waitForTimeout(450); await settle(page);
  const h = await same(page, 'after the keys');
  // the same moment from a shared link, in another tab: the same room
  const f = await floor(page), other = await browser.newPage({ viewport: page.viewportSize()! });
  await enter(other, 'onepassword', `&t=${Math.floor(f.t)}`);
  await call(other, 'floorAt', f.t); await settle(other);
  expect(await call<string>(other, 'floorHash', false, true), 'a link to the moment opens on the same room').toBe(h);
  await other.close();
});

test('letting go plays the floor from that moment at once, in the order its comments were written, across tables', async ({ page }) => {
  await enter(page, 'onepassword', '&narrate');
  const d = await drag(page, 0.15, 0.55);
  await page.waitForTimeout(300); await step(page, 2);       // (the finger rests: that comment's words are fetched)
  await d.up();
  await page.waitForTimeout(250); await step(page, 8);
  const f = await floor(page), comments = await call<{ i: number; id: number; at: number; table: number; by: string }[]>(page, 'floorComments');
  const sp = await call<{ by: string; id: number; table: number } | null>(page, 'floorSpeaking');
  expect(sp, 'someone is speaking a moment after the release').not.toBeNull();
  expect(sp!.id, 'the comment at the moment you let go').toBe(comments[f.said].id);
  // the next voice is the next comment written on the floor, wherever it was
  let next: { id: number } | null = null, tPrev = f.t, steps = 0;
  while (steps++ < 2400) {
    await step(page, 15);
    const g = await floor(page);
    expect(g.t, 'while it plays, the floor\'s moment only moves on').toBeGreaterThanOrEqual(tPrev - 1e-6);
    tPrev = g.t;
    const s = await call<{ id: number } | null>(page, 'floorSpeaking');
    if (s && s.id !== sp!.id) { next = s; break; }
  }
  expect(next?.id, 'the comment written next').toBe(comments[f.said + 1].id);
});

test('someone walking in as the floor plays rings the lift, a chime at a time; dragging the line through a crowd arriving rings nothing', async ({ page }) => {
  await enter(page, 'onepassword', '&narrate');
  const d = await drag(page, 0.15, 0.2);
  await page.waitForTimeout(300); await step(page, 2);
  await d.up();
  // (the floor plays: the next newcomer's first comment brings them in)
  let steps = 0;
  while ((await call<number>(page, 'floorChimes')) === 0 && steps++ < 400) await step(page, 15);
  const rung = await call<number>(page, 'floorChimes');
  expect(rung, 'the lift chimed for someone walking in').toBeGreaterThan(0);
  // a drag through hours of arrivals: the room fills, the lift stays quiet (nobody took it: you moved the clock)
  const comments = await call<{ by: string }[]>(page, 'floorComments'), first = new Map<string, number>();
  comments.forEach((u, i) => { if (!first.has(u.by)) first.set(u.by, i); });
  const s0 = (await floor(page)).said, d2 = await drag(page, 0.2, 0.9, 20, 3), s1 = (await floor(page)).said;
  expect([...first.values()].filter((i) => i > s0 && i <= s1).length, 'dozens came in over the drag').toBeGreaterThan(20);
  expect(await call<number>(page, 'floorChimes'), 'no chime while dragging').toBe(rung);
  await d2.up(); await step(page, 3);
  expect(await call<number>(page, 'floorChimes'), 'nor for the jump on letting go').toBe(rung);
});

test('whoever has a chair at the table says their piece from it, seated where the room had them', async ({ page }) => {
  await enter(page, 'onepassword', '&narrate');
  const d = await drag(page, 0.05, 0.02);
  await page.waitForTimeout(300); await step(page, 2);
  await d.up();
  type Sp = { by: string; id: number; table: number; seated: boolean | null; at: { x: number; z: number } | null };
  const seen: string[] = [];
  let chair = 0, steps = 0;
  while (chair < 3 && steps++ < 1500) {
    await step(page, 10);
    const sp = await call<Sp | null>(page, 'floorSpeaking');
    if (!sp || seen.includes(sp.by) || !sp.at) continue;
    seen.push(sp.by);
    const place = await call<{ x: number; z: number; seated: boolean; home: number } | null>(page, 'floorPlace', sp.by);
    if (!place?.seated || place.home !== sp.table) continue;
    expect(sp.seated, `${sp.by} speaks from their chair`).toBe(true);
    expect(Math.hypot(sp.at.x - place.x, sp.at.z - place.z), `${sp.by} is in their own chair`).toBeLessThan(0.05);
    chair++;
  }
  expect(chair, 'three people in their chairs spoke').toBe(3);
});

test('following the floor, the camera faces whoever speaks: from across their table, never from behind them', async ({ page }) => {
  await enter(page, 'onepassword', '&narrate');
  const d = await drag(page, 0.05, 0.08);
  await page.waitForTimeout(300); await step(page, 2);
  await d.up();
  type Sp = { by: string; id: number; table: number; at: { x: number; z: number } | null };
  const tables = await call<{ k: number; x: number; z: number }[]>(page, 'tables'), seen = new Set<number>();
  let checked = 0, steps = 0;
  while (checked < 5 && steps++ < 2000) {
    await step(page, 8);
    const sp = await call<Sp | null>(page, 'floorSpeaking'), v = await call<{ cam: [number, number]; busy: boolean; following: boolean }>(page, 'floorView');
    if (!sp?.at || v.busy || !v.following || seen.has(sp.id)) continue;
    seen.add(sp.id);
    const t = tables[sp.table], them = Math.atan2(sp.at.z - t.z, sp.at.x - t.x), cam = Math.atan2(v.cam[1] - t.z, v.cam[0] - t.x);
    const apart = Math.abs(Math.atan2(Math.sin(them - cam), Math.cos(them - cam)));
    expect(apart, `${sp.by} (table ${sp.table}): the camera is across the table from them, ${(apart * 180 / Math.PI).toFixed(0)}° round it`).toBeGreaterThan(Math.PI / 2);
    checked++;
  }
  expect(checked, 'five speakers looked at, once the camera had arrived').toBe(5);
  expect((await call<{ misses: number }>(page, 'floorView')).misses, 'went round a table for someone it had aimed wrong for').toBe(0);
  // and someone walking in (not in the room yet as the camera sets off) is aimed for by their place: across the table
  // from their chair, for every table whose first words are said from a chair
  const comments = await call<{ by: string; table: number }[]>(page, 'floorComments'), firsts = new Map<number, string>();
  for (const u of comments) if (!firsts.has(u.table)) firsts.set(u.table, u.by);
  let chairs = 0;
  for (const [k, by] of firsts) {
    const pl = await call<{ x: number; z: number; seated: boolean; home: number } | null>(page, 'floorPlace', by);
    if (!pl?.seated || pl.home !== k) continue;
    const t = tables[k], cam = (await call<[number, number]>(page, 'floorAim', k, by))!;
    const them = Math.atan2(pl.z - t.z, pl.x - t.x), at = Math.atan2(cam[1] - t.z, cam[0] - t.x);
    expect(Math.abs(Math.atan2(Math.sin(them - at), Math.cos(them - at))), `${by} walking in to table ${k}: the camera sets up across from their chair`).toBeGreaterThan(Math.PI * 0.9);
    chairs++;
  }
  expect(chairs, 'tables opened from a chair').toBeGreaterThan(20);
});

test('in a low room the camera goes from table to table, up to where you see all of it, and down to your feet, over people\'s heads and past every lamp', async ({ page }) => {
  // (As far under a low ceiling as in a hall was as high as heads are: one flight in forty-five was through somebody's. And
  // straight over, it was through the lamp of whichever table was on the way: one in four, in a room of a few dozen. Here: the
  // tables of a floor at which people answer each other, a few comments each, brief ones)
  test.skip(!!test.info().project.use.hasTouch, 'the same flights on a phone');
  await bend(page, /^\/fx\/n50\/live\/f\//, (f) => ({ ...f, tables: f.tables.filter((t: { turns: unknown[] }) => t.turns.length > 1).map((t: { turns: unknown[] }) => ({ ...t, turns: t.turns.slice(0, 3) })) }));
  await bend(page, /^\/fx\/n50\/live\/c\//, (side) => brief(side, 2));
  await fixed(page);
  await enter(page, 'n50', '&narrate');
  const { height, R } = await floor(page); expect(height, 'a low room').toBeLessThan(2.6);
  /** every flight there is, till `most` of them are over: how far, how high half way, how far aside of the straight line, and how near to
   *  a head it came, and to the middle of a lampshade */
  const flights = (frames: number, most = 99) => page.evaluate(async ([frames, most]) => {
    const t = (window as unknown as { __tohn: Record<string, (...a: any[]) => any> }).__tohn, here = (window as unknown as { __here: () => Promise<void> }).__here, roomY = t.towerDebug().roomY;
    const all: { far: number; up: number; aside: number; head: number; lamp: number }[] = []; let way: number[][] = [], head = 9, lamp = 9;
    for (let n = 0; n < frames && all.length < most; n++) {
      t.frame(1 / 30, false); if (n % 10 === 9) await here();
      const [x, y, z] = t.scene().cam as number[], going = t.floorView().busy;
      if (going || way.length) { way.push([x, y - roomY, z]); for (const p of t.everybody()) head = Math.min(head, Math.hypot(p.x - x, p.y - y, p.z - z)); for (const l of t.tables()) if (l.lamp) lamp = Math.min(lamp, Math.hypot(l.x - x, roomY + 1.92 - y, l.z - z)); }
      if (going || !way.length) continue;
      const a = way[0], b = way[way.length - 1], far = Math.hypot(b[0] - a[0], b[2] - a[2]), on = (p: number[]) => ((p[0] - a[0]) * (b[0] - a[0]) + (p[2] - a[2]) * (b[2] - a[2])) / (far || 1), off = (p: number[]) => Math.abs((p[0] - a[0]) * (b[2] - a[2]) - (p[2] - a[2]) * (b[0] - a[0])) / (far || 1);
      all.push({ far, up: way.reduce((m, p) => (Math.abs(on(p) - far / 2) < Math.abs(on(m) - far / 2) ? p : m))[1], aside: Math.max(...way.map(off)), head, lamp }); way = []; head = lamp = 9;
    }
    return all;
  }, [frames, most] as const);
  const past = (f: { head: number; lamp: number }, what: string) => { expect(f.head, `${what}: metres to the nearest head`).toBeGreaterThan(0.25); expect(f.lamp, `${what}: metres to the middle of a lampshade`).toBeGreaterThan(0.45); };
  const hops = (await flights(1700)).filter((h) => h.far > 2.5);
  expect(hops.length, 'flights across the room').toBeGreaterThan(5);
  // (as close as `past` has it, a lampshade is most of the picture's height; in this room there's a way well clear of them all)
  for (const h of hops) { past(h, `${h.far.toFixed(1)} m across`); expect(h.lamp, `${h.far.toFixed(1)} m across: metres to the nearest lamp, with room to go round it`).toBeGreaterThan(1); expect(h.up, `metres up, half way (of ${h.far.toFixed(1)} m)`).toBeGreaterThan(1.95); expect(h.up, 'and under the ceiling').toBeLessThan(height - 0.25); }
  expect(hops.filter((h) => h.aside > 0.3).length, 'that went round one').toBeGreaterThan(0);
  // (from beside each table: a hand on the line, and off it; over to the other side of the room, by the map; and, with the table
  // between you and where you see all of it from, up there again)
  const spots = await call<{ k: number; x: number; z: number; lamp: boolean }[]>(page, 'tables');
  for (const { k, x, z } of spots) {
    const r = Math.hypot(x, z), out = r > 1 ? { x: x / r, z: z / r } : { x: 0.6, z: -0.8 }, wide = async (from: string) => {
      const held = await drag(page, 0.9, 0.96, 3, 0), [up] = await flights(90, 1); expect(up, `${from}: up to the wide shot`).toBeTruthy(); past(up, `from ${from} up to the wide shot`);
      await held.up(); const [on] = await flights(90, 1); expect(on, `${from}: on to whoever speaks`).toBeTruthy(); past(on, `from the wide shot to whoever speaks (${from})`);
    };
    await call(page, 'goTo', k); await step(page, 150); await wide(`table ${k}`);
    await onMap(page, { x: out.x * (1.6 - R), z: out.z * (1.6 - R) }); const [down] = await flights(120, 1); expect(down, `table ${k}: and down on the other side`).toBeTruthy(); past(down, `down to your feet (${k})`);
    await onMap(page, { x: out.x * (R - 1.6), z: out.z * (R - 1.6) }); await until(page, 'on foot, to the window behind it', (t) => !t.where().walking);
    await wide(`the window behind table ${k}`);
  }
});

test('a drag asks the voice server for nothing; letting go asks once at most', async ({ page }) => {
  await enter(page, 'onepassword', '&narrate');
  await page.request.get('/__wants');
  const d = await drag(page, 0.05, 0.95, 30, 2);
  const during = await (await page.request.get('/__wants')).json();
  expect(during, 'nothing asked while dragging').toEqual([]);
  await d.up(); await step(page, 30);
  const after = await (await page.request.get('/__wants')).json();
  expect(after.length).toBeLessThanOrEqual(2);
});

test('the line says what the floor does: arrivals rise, departures hang, tables open as notches; the card and the slider say the moment, the room and the speaker', async ({ page }) => {
  await enter(page, 'onepassword');
  const d = await drag(page, 0.3, 0.42, 6, 2);
  const tl = page.locator('#timeline');
  await expect(tl).toHaveAttribute('data-state', 'drag');
  const peak = Number(await tl.locator('.tl-bars .tl-hist').first().getAttribute('data-peak'));
  expect(peak).toBeGreaterThan(0);
  expect((await tl.locator('.tl-gone path').getAttribute('d'))?.length ?? 0, 'departures drawn under the line').toBeGreaterThan(10);
  const notches = ((await tl.locator('.tl-tick path').getAttribute('d')) ?? '').split('M').length - 1;
  expect(notches, 'a notch per table opening (some share a pixel)').toBeGreaterThan(20);
  expect(notches).toBeLessThanOrEqual(58);
  const card = await tl.locator('.tl-card').innerText();
  expect(card).toMatch(/\d+ (h \d\d min|min|s) in/);
  expect(card).toMatch(/\d+ (person|people) · \d+ tables? talking/);
  await expect(tl.locator('.tl-note'), 'the rule for leaving is said the first time anyone scrubs').toContainText('leave an hour after their last');
  await d.up(); await step(page, 4);
  const v = await slider(page).getAttribute('aria-valuetext');
  expect(v).toMatch(/^\d+ (h \d\d min|min|s) in, (nobody here yet|\d+ (person|people), \d+ tables?, comment by \S+)$/);
});

test('the keys step one comment (Shift: ten), Home and End go to the ends, each time the whole room with them', async ({ page }) => {
  await enter(page, 'onepassword');
  const comments = await call<{ at: number }[]>(page, 'floorComments');
  await slider(page).focus();
  await page.keyboard.press('Home'); await page.waitForTimeout(420); await step(page, 3);
  expect((await floor(page)).said).toBe(0);
  await page.keyboard.press('ArrowRight'); await page.waitForTimeout(420); await step(page, 3);
  expect((await floor(page)).said).toBe(1);
  await page.keyboard.press('Shift+ArrowRight'); await page.waitForTimeout(420); await step(page, 3);
  expect((await floor(page)).said).toBe(11);
  await page.keyboard.press('End'); await page.waitForTimeout(420); await step(page, 3);
  const f = await floor(page);
  expect(f.said).toBe(comments.length - 1);
  await settle(page);
  await same(page, 'after End');
});

test('a shared moment opens there: ?t= on a floor', async ({ page }) => {
  await enter(page, 'onepassword', '&t=2h10m');
  const f = await floor(page);
  expect(Math.round(f.t)).toBe(7800);
  expect(f.here).toBeGreaterThan(10);
  expect(new URL(page.url()).searchParams.get('t') ?? '2h10m').toBe('2h10m');
});

test('seated, your table\'s stretch is lit on the floor\'s line, and the room keeps the one clock with your table', async ({ page }) => {
  await enter(page, 'onepassword', '&t=1h');
  await call(page, 'sit'); await step(page, 90);
  const f = await floor(page);
  expect(f.mode).toBe('table');
  expect(f.band, 'the table\'s stretch of the floor').not.toBeNull();
  await expect(page.locator('#timeline .tl-band')).toBeVisible();
  // a release anywhere plays your table's comment there (before it opened: its first)
  const d = await drag(page, 0.05, 0.02, 3, 2);
  await d.up(); await page.waitForTimeout(250); await step(page, 10);
  const g = await floor(page), pos = await call<{ k: number } | null>(page, 'position');
  const turns = await call<{ id: number }[]>(page, 'turns'), comments = await call<{ id: number; at: number }[]>(page, 'floorComments');
  expect(pos).not.toBeNull();
  const said = comments.find((x) => x.id === turns[pos!.k].id)!;
  expect(Math.abs(g.t - said.at), 'the floor is at your table\'s comment').toBeLessThan(120);
  await same(page, 'seated');
});

test('a small floor is still a room; a floor whose comments carry no times is the room as it always was', async ({ page }) => {
  await enter(page, 'n5');
  const f = await floor(page);
  expect(f.on).toBe(true);
  expect(f.R).toBeLessThan(10);
  await page.goto(`/?record&manual&webgl&data=/fx/n50-untimed/live/&play=${PLAY}`);
  await page.waitForFunction(() => (window as unknown as W).__ready === true);
  await page.evaluate(() => (window as unknown as W).__tohn.enter(0));
  await page.waitForFunction(() => (window as unknown as W).__tohn.mode() === 'floor');
  await step(page, 120);
  expect((await floor(page)).on, 'no times, no clock: the room as it was').toBe(false);
});

test('reduced motion: the same room at every moment, without the growing and the ripple; and you\'re at a table, or up from it, without being flown there', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await enter(page, 'onepassword');
  await call(page, 'floorAt', 7800); await settle(page);
  await same(page, 'reduced motion');
  expect((await floor(page)).here).toBeGreaterThan(10);
  const flown = () => page.evaluate(() => {
    const t = (window as unknown as { __tohn: Record<string, (...a: any[]) => any> }).__tohn; let { cam, cuts } = t.floorView(), cut = 0, far = 0;
    for (let n = 0; n < 75; n++) { t.frame(1 / 30, false); const v = t.floorView(), d = Math.hypot(v.cam[0] - cam[0], v.cam[1] - cam[1]); if (v.cuts !== cuts) cut++; else far = Math.max(far, d); ({ cam, cuts } = v); }
    return { cut, far };
  });
  for (const go of [['sit', 0], ['a hand on the line'], ['standUp'], ['goTo', 9], ['sit', 9]]) {
    // (dragging the line at a table brings its wide shot back, from whoever the picture was on)
    if (go[0] === 'a hand on the line') await page.evaluate(() => { const t = (window as unknown as { __tohn: Record<string, (...a: any[]) => any> }).__tohn; t.look(t.people()[0].name); t.frame(1 / 30, false); });
    const held = go[0] === 'a hand on the line' ? await drag(page, 0.3, 0.5, 4, 0) : void await call(page, go[0] as string, ...go.slice(1)), f = await flown();
    await held?.up();
    expect(f.cut, `${go.join(' ')}: a cut`).toBeGreaterThan(0); expect(f.far, 'metres in a frame, but for that').toBeLessThan(0.02);
  }
});

test('cheap at any size: a scrub costs the CPU well under a millisecond a frame (800 people, and the 1Password floor), and 1,000 seeks leave the heap where it was', async ({ page }, info) => {
  const rows: string[] = [];
  for (const fx of ['onepassword', 'n800', 'n3000']) {
    await enter(page, fx);
    // (timed over runs of 20 frames: a phone's timer, as the browser emulates one, is coarser than a frame's work here)
    const ms = await page.evaluate(() => {
      const t = (window as unknown as W).__tohn, end = (t.floor() as { end: number }).end;
      const time = (f: (k: number) => void) => {
        const runs: number[] = [];
        for (let r = 0; r < 24; r++) { const a = performance.now(); for (let k = 0; k < 20; k++) f(r * 20 + k); runs.push((performance.now() - a) / 20); }
        runs.sort((a, b) => a - b);
        return { mean: runs.reduce((a, b) => a + b, 0) / runs.length, median: (runs[11] + runs[12]) / 2, worst: runs[runs.length - 1] };
      };
      // (the seek alone: the floor's clock and the room's presence; a frame alone: everything else the app does each frame)
      const seek = time((k) => t.floorAt((end * k) / 480));
      t.floorAt(end / 2);
      const frame = time(() => t.frame(1 / 60, false));
      const both = time((k) => { t.floorAt((end * k) / 480); t.frame(1 / 60, false); });
      return { ...both, seek: seek.median, frame: frame.median, parts: t.floorCost() as Record<string, number> };
    });
    rows.push(`${fx}: a scrubbed frame (seek + frame, no draw) median ${ms.median.toFixed(3)} ms, mean ${ms.mean.toFixed(3)} (seek ${ms.seek.toFixed(3)}, frame ${ms.frame.toFixed(3)}), worst run of 20 ${ms.worst.toFixed(3)} ms; parts ${JSON.stringify(ms.parts)}`);
    // what the GPU is given in the wide shot at the floor's fullest moment: triangles, draw calls, people by level of detail
    const gpu = await page.evaluate(() => {
      const t = (window as unknown as W).__tohn, comments = t.floorComments() as { at: number }[];
      let best = 0, bestN = -1;
      for (let k = 0; k <= 40; k++) { const at = ((t.floor() as { end: number }).end * k) / 40; t.floorAt(at); const n = (t.floor() as { here: number }).here; if (n > bestN) { bestN = n; best = at; } }
      t.floorAt(best); for (let k = 0; k < 30; k++) t.frame(1 / 30, false);
      t.frame(1 / 30, true);
      const r = (t.info() as { render: Record<string, number> }).render, f = t.floor() as { here: number; drawn: number[] };
      void comments;
      return { here: f.here, drawn: f.drawn, triangles: r.triangles, calls: r.calls ?? r.drawCalls };
    });
    rows.push(`${fx}: the wide shot at its fullest (${gpu.here} in the room): ${gpu.triangles} triangles, ${gpu.calls} draw calls, people drawn near/far/distant ${gpu.drawn.join('/')}`);
    if (fx === 'n800') expect(gpu.here, 'the 800-person floor at its fullest is a crowd (its comments span a day, as HN\'s do)').toBeGreaterThan(100);
    console.log(rows[rows.length - 2]); console.log(rows[rows.length - 1]);
    // (the budget is for 800 people and the 1Password floor; 3,000 is measured, for the record). The median run: a GC or
    // a neighbour on a shared runner lands in the mean. A phone's screen and touch, emulated, measured ~0.6 ms on a quiet
    // runner and ~1.1 on a busy one (the same build): its bound keeps a quarter's headroom over the millisecond
    const bound = info.project.use.hasTouch ? 1.25 : 1.0;
    if (fx !== 'n3000') expect(ms.median, `${fx}: a scrubbed frame's JavaScript`).toBeLessThan(bound);
  }
  const heap = await page.evaluate(async () => {
    const t = (window as unknown as W).__tohn, end = (t.floor() as { end: number }).end, gc = (window as unknown as { gc?: () => void }).gc;
    const used = () => (performance as unknown as { memory: { usedJSHeapSize: number } }).memory.usedJSHeapSize;
    for (let k = 0; k < 200; k++) { t.floorAt(Math.random() * end); t.frame(1 / 60, false); }
    gc?.(); await new Promise((r) => setTimeout(r, 50)); gc?.();
    const a = used();
    for (let k = 0; k < 1000; k++) { t.floorAt(Math.random() * end); t.frame(1 / 60, false); }
    gc?.(); await new Promise((r) => setTimeout(r, 50)); gc?.();
    return { a, b: used() };
  });
  rows.push(`heap before ${(heap.a / 1e6).toFixed(2)} MB, after 1,000 seeks ${(heap.b / 1e6).toFixed(2)} MB`);
  await info.attach('floor-perf.txt', { body: rows.join('\n') });
  expect(heap.b - heap.a, 'heap growth over 1,000 seeks (bytes)').toBeLessThan(1.5e6);
});

test('pictures: the floor at 0, 10, 50, 90 and 100% of its line, and in the middle of a drag', async ({ page }, info) => {
  test.setTimeout(600_000);
  await enter(page, 'onepassword');
  const shot = async (name: string) => { await page.evaluate(() => (window as unknown as W).__tohn.frame(1 / 30, true)); await page.waitForTimeout(50); await page.screenshot({ path: info.outputPath(`${name}.png`) }); };
  for (const f of [0, 0.1, 0.5, 0.9, 1]) {
    await call(page, 'floorAt', await call<number>(page, 'floorT', f)); await settle(page);
    await shot(`floor-${Math.round(f * 100)}`);
  }
  const d = await drag(page, 0.2, 0.55, 6, 2);
  await page.waitForTimeout(60); await step(page, 30);
  await shot('floor-drag');
  await d.up();
});
