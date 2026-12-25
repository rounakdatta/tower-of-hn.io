// From one frame to the next. The camera can cut, and nothing else may: whoever you can see goes on from where they were,
// and from the way they were looking; the light, the lens and the glow come and go; and of a picture that's about to be
// replaced, the last one is what goes dark. (No photograph of a visit showed any of this. Every frame of one, held up
// against the one before, on real machines, did: heads that snapped round, a speaker gone from in front of you as you sat
// down beside them, the next table's people on this one's picture.)
import { test, expect, type Page } from '@playwright/test';
import { call, drag, enter, fixed, step } from './room/drive.ts';
import { restsOf, shifted, STANDING } from '../src/pose.ts';

type T = Record<string, (...a: any[]) => any>;
interface Seen { name: string; as: 'actor' | 'crowd'; x: number; y: number; z: number; way: number; see: number; in: boolean; limbs?: number[][] }
/** what came of so many frames, each held up against the one before */
interface Got {
  /** somebody in the picture who wasn't where, or how, they were; and the light, the lens or the glow, in one step */
  jumps: string[]; steps: string[];
  /** ...and that there was something to see: how far heads turned, all together (whole turns), how often somebody was taken
   *  over by an actor or handed back, cuts, frames that weren't drawn, how far the lens, the lift's light and the tables'
   *  lamps went, and how many people came or went */
  turned: number; handed: number; cuts: number; waits: number; soft: number; lift: number; lamps: number; came: number;
  /** how many were there twice for a moment, an actor fading into the crowd's copy of them or out of it */
  twice: number;
  /** whoever went back to being one of the crowd, in the picture or not: how far the one's head was turned from the other's, degrees */
  home: number[];
  /** the closest the lens came to a head (m), and the furthest an elbow, a hand, a knee or a foot went from one frame to the next */
  close: number; reach: number;
}
type Win = { __tohn: T; __here: () => Promise<void>; __watch: (what: string, secs: number, till?: () => unknown) => Promise<unknown>; __got: Got };

/** in the page: `__watch(what, secs, till)` steps the scene and compares, till `till` says something or the time's up */
const watcher = (page: Page) => page.evaluate(() => {
  const w = window as unknown as Win, t = w.__tohn, DEG = 180 / Math.PI, FPS = 60;
  const got: Got = (w.__got = { jumps: [], steps: [], turned: 0, handed: 0, cuts: 0, waits: 0, soft: 0, lift: 0, lamps: 0, came: 0, twice: 0, home: [], close: 9, reach: 0 });
  const apart = (p: Seen, q: Seen) => Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z), turn = (p: Seen, q: Seen) => Math.abs(Math.atan2(Math.sin(q.way - p.way), Math.cos(q.way - p.way))) * DEG;
  // (an elbow or a hand goes 6 cm a frame at the most, a foot swinging forward 5; as an actor takes over from the crowd's copy
  // of them, who leans a little and bends a little otherwise, a few more)
  const LIMBS = ['left elbow', 'left hand', 'right elbow', 'right hand', 'left knee', 'left foot', 'right knee', 'right foot'];
  const flung = (p: Seen, q: Seen) => { let far = 0, k = 0; p.limbs?.forEach((a, j) => { const b = q.limbs?.[j], d = b ? Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) : 0; if (d > far) { far = d; k = j; } }); return { far, which: LIMBS[k] }; };
  let was: Seen[] | null = null, light = t.picture(), lamps = new Map<number, number>(), cuts = -1;
  // (whoever is drawn twice, an actor fading into the crowd's copy of them a step away, is both: each goes on from itself.
  // Somebody walking briskly goes 2.5 cm a frame; as they turn, head and shoulders and feet all together come round 9 degrees
  // at the most, and those far off in the crowd three frames' worth of a head at a time: 13)
  const like = (p: Seen, list: Seen[]) => list.find((q) => q.name === p.name && apart(p, q) < 0.04 && turn(p, q) < (p.as === 'crowd' && q.as === 'crowd' ? 13.5 : 9.2) && q.see > p.see - 0.2);
  // (up to here the frames were longer ones: those far off come round once more by as much)
  for (let n = 0; n < 4; n++) t.frame(1 / FPS, false);
  w.__watch = async (what, secs, till) => {
    for (let n = 0; n < secs * FPS; n++) {
      const said = till?.();
      if (said) return said;
      t.frame(1 / FPS, false);
      if (n % 10 === 9) await w.__here();
      const p = t.picture() as { drawn: boolean; soft: number; lift: number; glow: number; missing: string[] }, v = t.floorView() as { cuts: number };
      if (!p.drawn) { got.waits++; continue; }             // (nobody sees this one)
      const now = (t.everybody() as Seen[]).filter((q) => q.see > 0.02), at = `${what}, ${(n / FPS).toFixed(2)} s`, on = new Map((t.lamps() as { table: number; up: number }[]).filter((l) => l.table >= 0).map((l) => [l.table, l.up]));
      const [x, y, z] = t.scene().cam as number[];
      // (whoever is in it is in it: an actor one of the crowd again, and not drawn there till the crowd was next sorted, was gone for as long)
      if (p.missing.length) got.jumps.push(`${at}: not drawn, ${p.missing.join(', ')}`);
      // (a new picture has nobody half there in it)
      if (v.cuts !== cuts) { got.cuts++; for (const q of now) if (q.in && q.see < 0.98) got.jumps.push(`${at}: ${q.name} (${q.as}), ${q.see.toFixed(2)} there, as the picture cuts`); }
      else if (was) {
        // (and as one takes over from the other, they're the same: in the same place, looking the same way)
        for (const q of now) if (!was.some((o) => o.name === q.name && o.as === q.as)) {
          const o = now.find((o) => o.name === q.name && o.as !== q.as);
          if (!o) continue;
          if (q.as === 'crowd') got.home.push(turn(q, o));
          if (!q.in) continue;
          got.twice++;
          if (apart(q, o) < 0.03 && turn(q, o) > 8) got.jumps.push(`${at}: ${q.name}, the ${o.as} turned ${turn(q, o).toFixed(0)} degrees from the ${q.as} taking over`);
        }
        for (const [one, other, why] of [[was, now, 'gone'], [now, was, 'new']] as const) for (const q of one) {
          if (!q.in || q.see <= 0.3) continue;
          const same = like(q, other);
          if (!same) got.jumps.push(`${at}: ${q.name} (${q.as}) ${why}; ${other.filter((o) => o.name === q.name).map((o) => `${o.as} ${apart(q, o).toFixed(2)} m, ${turn(q, o).toFixed(0)} degrees`).join(' and ') || 'nowhere'}`);
          else if (why === 'new') {
            // (drawn twice as one fades into the other, their hands are each one's own)
            const { far, which } = flung(q, like(q, other.filter((o) => o.as === q.as)) ?? same); got.reach = Math.max(got.reach, far);
            if (far > 0.1) got.jumps.push(`${at}: ${q.name}'s ${which}, ${(far * 100).toFixed(0)} cm from one frame to the next (${same.as}, ${q.as})`);
            got.turned += turn(q, same) / 360; if (q.as !== same.as) got.handed++; if (q.see > 0.5 !== same.see > 0.5) got.came++;
          }
        }
        for (const k of new Set([...on.keys(), ...lamps.keys()])) { const a = lamps.get(k) ?? 0, b = on.get(k) ?? 0; got.lamps += Math.abs(a - b); if (Math.abs(a - b) > 0.12) got.steps.push(`${at}: the lamp over table ${k}, ${a.toFixed(2)} to ${b.toFixed(2)}`); }
        for (const k of ['soft', 'lift', 'glow'] as const) { const by = Math.abs(p[k] - light[k]); if (by > 0.1) got.steps.push(`${at}: ${k}, ${light[k].toFixed(2)} to ${p[k].toFixed(2)}`); if (k !== 'glow') got[k] += by; }
      }
      for (const q of now) if (q.in && q.see > 0.5) got.close = Math.min(got.close, Math.hypot(q.x - x, q.y - y, q.z - z));
      was = now; light = p; lamps = on; cuts = v.cuts;
    }
    return null;
  };
});

test('nobody you can see is elsewhere, or looking elsewhere, from one frame to the next: in the hall, as you sit down beside whoever is speaking, on to the next table, and up again', async ({ page }) => {
  await fixed(page, +(process.env.SEED ?? 2));           // (somebody is handed back to the crowd in the picture with their head turned)
  await enter(page, 'onepassword', '&narrate&t=2h');
  await watcher(page);
  const r = await page.evaluate(async () => {
    const w = window as unknown as Win, t = w.__tohn, watch = w.__watch;
    /** somebody who has come over from another table to say something here, and is saying it */
    const over = (k: number) => { const s = t.floorSpeaking(); if (!s?.at || s.seated !== false || s.table !== k) return null; const own = t.floorPlace(s.by); return own && Math.hypot(own.x - s.at.x, own.z - s.at.z) > 1 ? s : null; };
    await watch('in the hall', 8);
    let s: { by: string } | null = null, k = -1;
    for (let go = 0; go < 6 && !s; go++) {
      k = (await watch('in the hall', 60, () => t.floorSpeaking()) as { table: number }).table;
      t.goTo(k); await watch('over to a table', 4);
      s = await watch('beside a table', 25, () => over(k)) as { by: string } | null;
    }
    if (!s) return null;
    await watch('beside a table', 0.6);
    const { by } = s, c = t.tables()[k], head = () => t.heads().find((h: { name: string }) => h.name === by), side = () => { const [x, , z] = t.scene().cam; return Math.atan2(x - c.x, z - c.z); }, from = head(), side0 = side();
    let moved = 0, silent = 0, round = 0, dark = false;
    t.sit(k);
    for (let n = 0; n < 130; n++) {
      await watch(`${(n / 60).toFixed(2)} s after sitting down`, 1 / 60);
      const h = head(); moved = Math.max(moved, h ? Math.hypot(h.x - from.x, h.z - from.z) : 9);
      if (t.saying()?.mouth !== by) silent = n / 60;
      dark ||= document.getElementById('fade')!.classList.contains('dark');
      round = Math.max(round, Math.abs(Math.atan2(Math.sin(side() - side0), Math.cos(side() - side0))) * 180 / Math.PI);
    }
    const { close } = w.__got;
    await watch('at the table', 25);
    for (let n = 0; n < 2; n++) { document.getElementById('next')!.click(); await watch('the next table', 14); }
    t.standUp(); await watch('up again', 12);
    return { by, moved, silent, round, dark, close, got: w.__got };
  });
  expect(r, 'somebody who had come over to a table to say something').not.toBeNull();
  const { by, moved, silent, round, dark, close, got } = r!;
  expect(got.jumps).toEqual([]);
  expect(got.steps, 'the light, the lens, the glow').toEqual([]);
  // (they were sent back to their own table as you sat down at theirs, walked over again, and said it a second later; and
  // the camera went to the far side, over the table and through whoever was there)
  expect(moved, `metres ${by} went as you sat down beside them`).toBeLessThan(0.2);
  expect(silent, 'and seconds till they said it').toBeLessThan(0.8);
  expect(round, 'degrees round the table the camera went').toBeLessThan(75);
  expect(close, 'metres from the lens to the nearest face').toBeGreaterThan(0.45);
  expect(dark, 'the screen went dark for it').toBe(false);
  // and there was something to see
  expect(got.reach, 'metres an elbow, a hand, a knee or a foot went in one frame, at the most').toBeGreaterThan(0.02);
  expect(got.turned, 'whole turns of heads').toBeGreaterThan(40);
  expect(got.handed, 'taken over by an actor, or handed back').toBeGreaterThan(5);
  expect(got.waits, 'frames of the last picture going dark').toBeGreaterThan(30);
  expect(got.soft, 'the lens opened, and closed').toBeGreaterThan(1.9);
  expect(got.lift, 'the lift\'s light came up, and went').toBeGreaterThan(1);
});

test('...and sitting down with somebody in the middle of a gesture, their hands go on from where they were', async ({ page }) => {
  // (whoever has the word at a table moves their hands in the crowd's shader. An actor takes over from them as you sit down, and
  // began with theirs at rest: an arm that was up was back on the table in the next frame, two metres from the lens)
  await fixed(page);
  await enter(page, 'onepassword', '&t=3h');
  await watcher(page);
  const got = await page.evaluate(async () => {
    const { __tohn: t, __watch: watch, __got: got } = window as unknown as Win, crowd = t.crowd as unknown as T, up: string[] = [], dropped: string[] = [], been = new Set<number>();
    /** whoever has the word at table k, if they're one of the crowd in the picture, with a hand up off it */
    const raised = (k: number) => {
      const at = (t.chatter() as { at: { x: number; z: number } | null }[])[k].at, q = at && (t.everybody() as Seen[]).find((q) => q.as === 'crowd' && q.in && q.see > 0.98 && Math.hypot(q.x - at.x, q.z - at.z) < 0.4);
      return q && Math.max(q.limbs![1][1], q.limbs![3][1]) > 0.93 ? q : null;
    };
    for (let go = 0; go < 24 && up.length < 4; go++) {
      const k = (t.chatter() as { k: number; talking: boolean; who: number }[]).find((c) => c.talking && c.who >= 0 && !been.has(c.k))?.k;
      if (k === undefined) { await watch('in the hall', 3); continue; }
      been.add(k); t.goTo(k); await watch('over to a table', 3);
      const who = await watch('beside it', 9, () => raised(k)) as Seen | null;
      if (!who) continue;
      t.sit(k); await watch(`sitting down with ${who.name}, a hand up`, 1 / 60);
      // (some of them had come over to say something, and have no chair here: they're one of the crowd still)
      const i = crowd.index(who.name) as number;
      if (i >= 0) { up.push(who.name); const now = crowd.limbs(i) as number[][]; for (const h of [1, 3]) { const far = Math.hypot(...now[h].map((v, q) => v - who.limbs![h][q])); if (far > 0.1) dropped.push(`${who.name}'s ${h > 1 ? 'right' : 'left'} hand, by ${(far * 100).toFixed(0)} cm`); } }
      await watch(`sitting down with ${who.name}, a hand up`, 1.2);
      t.standUp(); await watch('up again', 1.5);
    }
    return { ...got, up, dropped };
  });
  expect(got.jumps).toEqual([]); expect(got.dropped).toEqual([]);
  expect(got.up.length, `who had a hand up as you sat down with them: ${got.up}`).toBeGreaterThan(2);
});

test('...and an actor taking over from somebody on their way from one way of standing to the other, or handing them back, doesn\'t throw out an elbow', async ({ page }) => {
  // (now and then people stand another way for a while, and get there in a second. The crowd's arms are mixed from the two ways,
  // an actor's worked out from where the hand has got to: from under their chin, half way, one's elbow is 20 cm from the
  // other's. In one visit of twenty somebody in the picture was handed back just then)
  await fixed(page);
  await enter(page, 'onepassword');
  await watcher(page);
  // whoever stands at a table of their own, their chin in their hand or else that hand down; and when they do (nobody's there for good)
  const chin = STANDING.findIndex((p) => p.r[1] > 1.2), all = await page.evaluate(() => {
    const st = (window as unknown as Win).__tohn.stage(), au = st.audience;
    return (au.names as string[]).map((name, a) => ({ name, a, phase: au.data[au.off(a) + 3] as number })).filter((w) => st.plan.people[w.a].own && !st.plan.people[w.a].seated);
  }), who = await page.evaluate((who) => {
    const { __tohn: t } = window as unknown as Win, { end } = t.floor(), here = new Map<number, number>();
    for (let k = 1; k <= 48 && here.size < who.length; k++) { t.floorAt((end * k) / 48); t.frame(1 / 30, false); for (const w of who) if (!here.has(w.a) && t.stage().audience.present(w.a)) here.set(w.a, (end * k) / 48); }
    return who.flatMap((w) => (here.has(w.a) ? [{ ...w, here: here.get(w.a)! }] : []));
  }, all.filter((w) => { const two = restsOf(w.phase).slice(2); return two.includes(chin) && two.every((k) => k === chin || STANDING[k].r[1] < 0.9); }));
  const apart: number[] = [];
  for (const w of who.slice(0, 2)) for (const way of ['taken over', 'handed back'] as const) {
    if (way === 'taken over') { await call(page, 'floorAt', w.here); await step(page, 60); }
    // (half way from the one to the other, the next time they go)
    let at = (await call<number>(page, 'clock')) + 1; while (Math.abs(shifted(w.phase, at) - 0.5) > 0.03) at += 1 / 200;
    apart.push(await page.evaluate(async ({ name, a, at, way }) => {
      const { __tohn: t, __watch: watch, __here: here } = window as unknown as Win, st = t.stage(), crowd = t.crowd as unknown as T, p = st.plan.people[a], lens = () => t.lens(p.x + Math.sin(p.facing) * 2.4, 1.6, p.z + Math.cos(p.facing) * 2.4, p.x, 1.2, p.z, 45);
      // (looking elsewhere till then: what's held up against the picture before begins with a cut)
      for (let n = 1; t.clock() < at - 0.4; n++) { t.lens(p.x, 9, p.z, p.x + 0.1, 0, p.z, 45); t.frame(1 / 30, false); if (n % 10 === 0) await here(); }
      await watch(`${name}, before`, at - t.clock(), lens);
      const i = way === 'taken over' ? st.seat(name, st.spots[p.home]) : crowd.index(name), one = crowd.limbs(i) as number[][], other = st.audience.limbs(a, t.clock()) as number[][];
      if (way === 'handed back') st.sendHome(i, t.clock());
      await watch(`${name} ${way}`, 0.6, lens);
      return Math.max(...one.map((q, k) => Math.hypot(q[0] - other[k][0], q[1] - other[k][1], q[2] - other[k][2])));
    }, { ...w, at, way }));
  }
  expect((await page.evaluate(() => (window as unknown as Win).__got)).jumps).toEqual([]);
  expect(apart.filter((d) => d > 0.1).length, `how far apart the two were, m: ${apart.map((d) => d.toFixed(2))}`).toBe(4);
});

test('...and whoever walks up to a table comes round to it when they get there, feet and all', async ({ page }) => {
  // (their shoulders did: hips, legs and feet had turned, by as much as half a turn, in the frame they arrived)
  await fixed(page);
  await enter(page, 'onepassword', '&t=3h');
  await watcher(page);
  const got = await page.evaluate(async () => {
    const { __tohn: t, __watch: watch, __got: got } = window as unknown as Win, tables = t.tables() as { x: number; z: number }[], crowd = t.crowd as unknown as { people: { name: string; walk?: unknown; gait: Float64Array; hidden?: boolean }[] };
    const round: number[] = [], over: number[] = [], by = tables.map((q, k) => ({ k, r: Math.hypot(q.x, q.z) })).sort((a, b) => a.r - b.r);
    for (const { k } of [by[3], by[6], by[15], by[18], by[21]]) {
      // (the table and the floor round it, from nearer the middle of the hall)
      const c = tables[k], far = Math.hypot(c.x, c.z), r = (far - 4.2) / far, hold = () => { t.lens(c.x * r, 2.1, c.z * r, c.x, 0.75, c.z, 62); };
      await watch('looking at a table', 0.3, hold);
      const near = (t.shown() as { name: string; x: number; z: number }[]).map((q) => ({ ...q, off: Math.hypot(q.x - c.x, q.z - c.z) })).filter((q) => q.off > 1.6 && q.off < 9 && t.floorPlace(q.name)?.home !== k).sort((a, b) => a.off - b.off);
      let coming = 0;
      for (const { name } of near) {
        if (coming >= 4) break;
        if (t.callOver(name, k) !== 'coming') continue;
        coming++;
        const p = crowd.people.find((q) => q.name === name && !q.hidden);
        await watch(`${name}, called to table ${k}`, 8, () => { hold(); return !p?.walk; });
        if (p && (t.everybody() as Seen[]).some((q) => q.name === name && q.as === 'actor' && q.in)) round.push(Math.abs(p.gait[2]) * 180 / Math.PI);
        await watch(`${name}, there`, 0.8, hold);
      }
    }
    // (and those who only step forward, from among the ones standing round it, looking over a shoulder: turned to the table as they
    // set off, further round than a neck goes, their heads were somewhere else)
    const own = new Map<number, number>(); for (const q of t.everybody() as Seen[]) { const p = t.floorPlace(q.name); if (p && !p.seated) own.set(p.home, (own.get(p.home) ?? 0) + 1); }
    const [[k]] = [...own].sort((a, b) => b[1] - a[1]), c = tables[k], far = Math.hypot(c.x, c.z), r = (far - 4.2) / far, hold = () => { t.lens(c.x * r, 2.1, c.z * r, c.x, 0.75, c.z, 62); };
    const away = (q: Seen) => { const a = q.way - Math.atan2(c.x - q.x, c.z - q.z); return Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) * 180 / Math.PI; };
    for (let n = 0; n < 3; n++) {
      const q = await watch('looking at the biggest table', 40, () => { hold(); return (t.everybody() as Seen[]).find((q) => q.as === 'crowd' && q.in && q.see > 0.98 && away(q) > 74 && t.floorPlace(q.name)?.home === k && !t.floorPlace(q.name).seated); }) as Seen | null;
      if (q && t.callOver(q.name, k) === 'coming') { over.push(away(q)); await watch(`${q.name}, a step forward`, 0.6, hold); }
    }
    return { ...got, round, over };
  });
  expect(got.jumps).toEqual([]);
  expect(got.round.filter((d) => d > 40).length, `how many had more than 40 degrees to come round (${got.round.map((d) => d.toFixed(0))})`).toBeGreaterThan(5);
  expect(got.over.length, 'who stepped forward, looking over a shoulder').toBeGreaterThan(0);
});

test('...and whoever is on their way over to a table as you sit down at it goes on coming', async ({ page }) => {
  // (everybody who was acting goes back to their own place as you sit down, but for whoever is at your table: those nearly there
  // turned round too, went home, and were called over again)
  await fixed(page);
  await enter(page, 'onepassword', '&t=3h');
  await watcher(page);
  const got = await page.evaluate(async () => {
    const { __tohn: t, __watch: watch, __got: got } = window as unknown as Win, tables = t.tables() as { x: number; z: number }[], crowd = t.crowd as unknown as { people: { name: string; walk?: unknown; hidden?: boolean; pose: { pos: { x: number; z: number } } }[] };
    // (tables still in conversation: at one whose talk is over, the room goes back to where that began)
    const talking = (t.chatter() as { k: number; talking: boolean }[]).filter((c) => c.talking), back: number[] = []; let there = 0;
    for (const { k } of talking) {
      const c = tables[k], off = (p: { x: number; z: number }) => Math.hypot(p.x - c.x, p.z - c.z);
      t.goTo(k); await watch('over to a table', 3);
      // (from another table, and in the picture: whom you can't see is simply there)
      const near = (t.everybody() as Seen[]).filter((q) => q.as === 'crowd' && q.in && q.see > 0.98 && off(q) > 1.8 && off(q) < 10 && t.floorPlace(q.name)?.home !== k).sort((a, b) => off(a) - off(b));
      const who = near.slice(0, 6).find(({ name }) => t.callOver(name, k) === 'coming')?.name;
      if (!who) continue;
      await watch(`${who}, called to table ${k}`, 0.5);
      const p = crowd.people.find((q) => q.name === who && !q.hidden)!;
      if (!p.walk) continue;
      t.sit(k); let least = off(p.pose.pos), most = 0, came = false;
      await watch(`${who}, on their way as you sit down`, 3, () => { const far = off(p.pose.pos); least = Math.min(least, far); if (!came) most = Math.max(most, far - least); came ||= !p.walk && !p.hidden; return null; });
      back.push(most); if (came) there++;
      t.standUp(); await watch('up again', 1.5);
    }
    return { ...got, back, there };
  });
  expect(got.jumps).toEqual([]);
  expect(got.back.length, 'people on their way over as you sat down').toBeGreaterThan(1);
  expect(Math.max(...got.back), `metres they went back the way they'd come (${got.back.map((m) => m.toFixed(2))})`).toBeLessThan(0.3);
  expect(got.there, 'who got there').toBe(got.back.length);
});

test('...and when one after another is called over, whoever comes makes way for those who are there', async ({ page }) => {
  // (they came in where somebody was still standing, about to go home after having their say: who was pushed aside, by as much
  // as half a metre, in one frame. And whoever set off from against the glass was a third of a metre in from it at once)
  await fixed(page);
  await enter(page, 'onepassword', '&t=5h');
  await watcher(page);
  const got = await page.evaluate(async () => {
    const { __tohn: t, __watch: watch, __got: got } = window as unknown as Win, tables = t.tables() as { x: number; z: number }[], crowd = t.crowd as unknown as { people: { name: string; walk?: unknown; hidden?: boolean; pose: { pos: { x: number; z: number } }; shove?: { x: number; z: number }; see: number }[] };
    const by = tables.map((q, k) => ({ k, r: Math.hypot(q.x, q.z) })).sort((a, b) => a.r - b.r);
    let called = 0, close = 0, pushed = 0, was = new Map<string, { x: number; z: number }>();
    /** somebody goes faster than anybody walks: they're being pushed */
    const push = () => { const now = new Map(crowd.people.filter((p) => !p.hidden && p.see > 0.3).map((p) => [p.name, { x: p.pose.pos.x + (p.shove?.x ?? 0), z: p.pose.pos.z + (p.shove?.z ?? 0) }])); for (const [n, q] of now) { const o = was.get(n); if (o && Math.hypot(q.x - o.x, q.z - o.z) > 0.027) pushed++; } was = now; };
    for (const { k } of [10, 18, 25, 47, 50, 54].map((n) => by[n])) {
      const c = tables[k], far = Math.hypot(c.x, c.z), r = (far - 4.2) / far, hold = () => { t.lens(c.x * r, 2.1, c.z * r, c.x, 0.75, c.z, 62); };
      await watch('looking at a table', 0.3, hold);
      const near = (t.shown() as { name: string; x: number; z: number }[]).map((q) => ({ ...q, off: Math.hypot(q.x - c.x, q.z - c.z) })).filter((q) => q.off > 1.6 && q.off < 11 && t.floorPlace(q.name)?.home !== k).sort((a, b) => a.off - b.off);
      for (const { name } of near.slice(0, 12)) {
        const there = crowd.people.filter((p) => !p.hidden).map((p) => ({ ...p.pose.pos }));
        if (!['coming', 'here'].includes(t.callOver(name, k))) continue;
        called++;
        // (somebody within a step of where they come in)
        const p = crowd.people.find((q) => q.name === name && !q.hidden)?.pose.pos;
        if (p && there.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 0.8)) close++;
        was = new Map(); await watch(`${name}, called to table ${k}`, 0.4, () => { hold(); push(); });
      }
      await watch('the last of them', 1.5, hold);
    }
    return { ...got, called, close, pushed };
  });
  expect(got.jumps).toEqual([]);
  expect(got.pushed, 'times somebody was pushed along for a frame').toBeLessThan(20);
  expect(got.called, 'people called over').toBeGreaterThan(40); expect(got.close, 'of them, with somebody a step away as they came').toBeGreaterThan(8);
  // (they fade into the crowd's copy of themselves a few steps on, whose head is turned as theirs was: it came up looking where
  // it would have, somewhere else altogether)
  expect(got.home.length, 'who went home').toBeGreaterThan(5);
  expect(Math.max(...got.home), 'degrees the head of the one was turned from the other\'s').toBeLessThan(8);
});

test('sitting down from beside a table, whichever side of it you were on, that\'s the side you see it from', async ({ page }) => {
  // (it was seen from the middle of the hall: from the far side of a table the camera went over it to get there, through the
  // heads of everybody at it)
  await fixed(page);
  await enter(page, 'onepassword', '&t=3h');
  const got = await page.evaluate(async () => {
    const { __tohn: t, __here: here } = window as unknown as Win, out: { side: string; round: number; far: number }[] = [];
    const step = async (n: number) => { for (let i = 0; i < n; i++) { t.frame(1 / 30, false); if (i % 10 === 9) await here(); } };
    const all = (t.plan().tables as number[][]).map(([x, z, r]) => ({ x, z, r })), mid = all.map((q, k) => ({ k, r: Math.hypot(q.x, q.z) })).sort((a, b) => a.r - b.r);
    for (const { k } of [mid[4], mid[20]]) {
      const c = all[k], bearing = () => { const [x, , z] = t.scene().cam as number[]; return Math.atan2(x - c.x, z - c.z); };
      t.goTo(k); await step(150);
      for (const side of [0, 90, 180, 270]) {
        // (0: away from the middle of the hall)
        const a = Math.atan2(c.x, c.z) + (side * Math.PI) / 180, far = c.r + 1.5;
        t.walkTo(c.x + Math.sin(a) * far, c.z + Math.cos(a) * far); await step(170);
        const [x, , z] = t.scene().cam as number[], from = bearing(), { cuts } = t.floorView(); let round = 0;
        t.sit(k);
        for (let n = 0; n < 70 && t.floorView().cuts === cuts; n++) { await step(1); const by = bearing() - from; round = Math.max(round, Math.abs(Math.atan2(Math.sin(by), Math.cos(by))) * 180 / Math.PI); }
        out.push({ side: `table ${k}, ${side} degrees round`, round, far: Math.hypot(x - c.x, z - c.z) });
        t.standUp(); await step(70);
      }
    }
    return out;
  });
  expect(got.length).toBe(8);
  for (const g of got) { expect(g.far, `${g.side}: metres from the middle of the table, beside it`).toBeLessThan(4); expect(g.round, `${g.side}: degrees round it the camera went`).toBeLessThan(80); }
});

test('...and when you jump along the floor\'s line, on your feet or at a table, or drag it: the room goes over to that moment, and only the picture cuts', async ({ page }) => {
  // (the moment you let go, the lamp over you went out and people were there or gone: the lights cut with your hand, not with
  // the camera, which was still where it had been)
  await fixed(page);
  await enter(page, 'onepassword', '&narrate&t=2h');
  await watcher(page);
  const watch = (what: string, secs: number) => page.evaluate(([what, secs]) => (window as unknown as Win).__watch(what, secs), [what, secs] as const) as Promise<unknown>;
  const jump = async (u: number, how: string) => { await (await drag(page, u, u, 1, 0)).up(); await watch(`a jump to ${u * 100}%, ${how}`, 5); };
  const k = await page.evaluate(async () => { const { __tohn: t, __watch: watch } = window as unknown as Win; await watch('in the hall', 4); return (await watch('in the hall', 60, () => t.floorSpeaking()) as { table: number }).table; });
  await call(page, 'goTo', k); await watch('over to a table', 6);
  for (const u of [0.65, 0.3, 0.9]) await jump(u, 'on foot');
  const line = await drag(page, 0.9, 0.9, 1, 0);
  for (let u = 0.88; u > 0.2; u -= 0.04) { await line.to(u); await watch(`dragged to ${Math.round(u * 100)}%, on foot`, 0.1); }
  await line.up(); await watch('let go', 5);
  const onFoot = await page.evaluate(() => { const w = window as unknown as Win, { came, lamps } = w.__got; w.__got.came = w.__got.lamps = 0; return { came, lamps }; });
  await call(page, 'sit', k); await watch('sitting down', 5);
  for (const u of [0.65, 0.3, 0.9]) await jump(u, 'at a table');
  const got = await page.evaluate(() => (window as unknown as Win).__got);
  expect(got.jumps).toEqual([]);
  expect(got.steps, 'the lamps, the lens, the glow').toEqual([]);
  // and there was something to see
  expect(onFoot.came, 'people who came or went, in the picture').toBeGreaterThan(40); expect(onFoot.lamps, 'lamps up and down').toBeGreaterThan(6);
  expect(got.cuts, 'cuts, from a table').toBeGreaterThan(5); expect(got.turned, 'whole turns of heads').toBeGreaterThan(20);
});

test('...and when the picture cuts away for a moment, and back: everybody in it has gone on meanwhile, before you see them', async ({ page }) => {
  // (those far off are looked after every third frame, and whoever had been out of the picture at once: but only for longer
  // than a fifth of a second. For a little less, they looked where they had, and in the next frame somewhere else)
  await fixed(page);
  await enter(page, 'onepassword', '&narrate&t=2h');
  await call(page, 'sit', 3); await step(page, 60);
  await watcher(page);
  const got = await page.evaluate(async () => {
    const { __tohn: t, __watch: watch, __got: got } = window as unknown as Win, R = t.floor().R as number;
    // (from the end of the hall: down the whole of it, and at the wall)
    const hall = () => { t.lens(0, 3, R - 2, 0, 1, -R, 60); }, wall = () => { t.lens(0, 3, R - 2, 0, 4, R + 9, 60); };
    await watch('down the hall', 1, hall);
    for (let n = 0; n < 60; n++) { await watch('away', (5 + (n % 7)) / 60, wall); await watch(`back again (${n})`, 0.1, hall); }
    return got;
  });
  expect(got.jumps).toEqual([]);
  expect(got.cuts, 'cuts').toBeGreaterThan(100); expect(got.turned, 'whole turns of heads').toBeGreaterThan(test.info().project.use.hasTouch ? 2 : 4);
});

test('...and with only their head in the picture, at the bottom of it, somebody called to a table doesn\'t pop up there', async ({ page }) => {
  // (whether you can see somebody was asked of a point at their chest: with that below the edge of the picture, they were
  // nobody you could see, and were there from one frame to the next, head and all)
  await fixed(page);
  await enter(page, 'onepassword', '&t=3h');
  await call(page, 'sit', 3); await step(page, 60);
  await watcher(page);
  // (from four and a half metres off, looking up over the table: the picture ends at about their chins. A phone's is taller and
  // narrower than that: from eight, through a longer lens)
  const from = test.info().project.use.hasTouch ? { off: 8, up: 4.82, fov: 22 } : { off: 4.5, up: 3.33, fov: 50 };
  const got = await page.evaluate(async ({ off, up, fov }) => {
    const { __tohn: t, __watch: watch, __got: got } = window as unknown as Win, tables = t.tables() as { x: number; z: number }[], came: string[] = [];
    for (const { name } of t.shown() as { name: string }[]) {
      if (came.length >= 6) break;
      const own = t.floorPlace(name), k = own?.here && !came.includes(name) ? tables.findIndex((q, j) => j !== own.home && Math.hypot(q.x, q.z) > 8 && Math.hypot(q.x - own.x, q.z - own.z) > 8) : -1;
      if (k < 0) continue;
      const c = tables[k], r = 1 - off / Math.hypot(c.x, c.z), hold = () => { t.lens(c.x * r, 1.65, c.z * r, c.x, up, c.z, fov); };
      await watch('looking up over a table', 0.3, hold);
      t.callOver(name, k);
      await watch(`${name}, called to table ${k}`, 1.2, hold);
      const h = (t.everybody() as Seen[]).find((q) => q.name === name && q.as === 'actor'), chest = h && t.project(h.x, 0.95, h.z);
      if (h?.in && h.see > 0.9 && (!chest || chest.y > innerHeight)) came.push(name);
    }
    return { ...got, came };
  }, from);
  expect(got.jumps).toEqual([]);
  expect(got.came.length, `who came, and had only their head in the picture: ${got.came}`).toBe(6);
});

test('a cut waits for the dark: the last picture is what goes dark, and nothing more is drawn till the next one is there', async ({ page }) => {
  await fixed(page);
  await enter(page, 'onepassword', '&narrate&t=2h');
  await call(page, 'sit', 4); await step(page, 90);
  /** so many frames: was each drawn, is it the first after a cut, and is the screen told to be dark */
  const frames = (n: number) => page.evaluate((n) => {
    const t = (window as unknown as Win).__tohn, calls = () => t.info().render.calls as number, cuts = () => t.floorView().cuts as number;
    return Array.from({ length: n }, () => { const c = calls(), k = cuts(); t.frame(1 / 60, true); return [calls() > c ? 'drawn' : '', cuts() > k ? 'cut' : '', document.getElementById('fade')!.classList.contains('dark') ? 'dark' : ''].join(' ').trim(); });
  }, n);
  const dark = () => page.evaluate(() => +getComputedStyle(document.getElementById('fade')!).opacity);
  await expect.poll(dark).toBe(0);
  expect(await frames(1)).toEqual(['drawn']);
  await page.evaluate(() => document.getElementById('next')!.click());
  expect(await frames(17), 'the first 0.28 s of a cut to the next table').toEqual(Array(17).fill('dark'));
  await expect.poll(dark, { message: 'the screen goes all dark' }).toBe(1);
  expect(await page.evaluate(() => parseFloat(getComputedStyle(document.getElementById('fade')!).transitionDuration)), 'in as long as that').toBeLessThanOrEqual(0.28);
  // (however long the next picture takes: timed to come up again by itself, it came up on the last one)
  await page.waitForTimeout(1000); expect(await dark(), '...and stays so').toBe(1);
  const next = await frames(6), at = next.indexOf('drawn cut');
  expect(at, `the next picture: ${next.join(', ')}`).toBeGreaterThanOrEqual(0); expect(at).toBeLessThan(5);
  expect([next.slice(0, at), next.slice(at + 1)]).toEqual([Array(at).fill('dark'), Array(5 - at).fill('drawn')]);
  await expect.poll(dark, { message: 'and there it is' }).toBe(0);
});

test('a machine that can\'t keep up loses the glow as a lamp is turned down, not in one frame; and the page never shows through the picture', async ({ page }) => {
  test.skip(!!test.info().project.use.hasTouch, 'the same picture on a phone');
  await enter(page, 'n50', '&t=9000');
  const { steps, all, solid } = await page.evaluate(async () => {
    const t = (window as unknown as Win).__tohn, canvas = document.querySelector('canvas')!, W = canvas.width, H = canvas.height, S = 40, c = new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true })!;
    let solid = true;
    /** the picture in squares (the grain in it, new in every frame, comes to nothing over one) */
    const shot = (dt: number) => new Promise<Float64Array>((r) => requestAnimationFrame(() => {
      t.frame(dt, true); c.clearRect(0, 0, W, H); c.drawImage(canvas, 0, 0);
      const d = c.getImageData(0, 0, W, H).data, cols = Math.ceil(W / S), out = new Float64Array(cols * Math.ceil(H / S));
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; out[Math.floor(y / S) * cols + Math.floor(x / S)] += (d[i] + d[i + 1] + d[i + 2]) / (3 * S * S); if (d[i + 3] < 255) solid = false; }
      r(out);
    }));
    const off = (a: Float64Array, b: Float64Array) => a.reduce((n, v, i) => n + Math.abs(v - b[i]), 0) / a.length;
    const first = await shot(1 / 20), steps: number[] = [];
    let was = first;
    t.lite(true);
    for (let n = 0; n < 17; n++) { const is = await shot(1 / 20); steps.push(off(was, is)); was = is; }
    return { steps, all: off(first, was), solid };
  });
  expect(all, 'levels of light: the glow was there, and has gone').toBeGreaterThan(1);
  expect(Math.max(...steps) / all, `the most of it in one frame (${steps.map((x) => x.toFixed(2)).join(' ')} of ${all.toFixed(2)})`).toBeLessThan(0.25);
  expect(solid, 'nothing to be seen through it').toBe(true);
});

test('the lamp over a table comes as somebody opens it, and goes if you go back to before they did, a little at a time', async ({ page }) => {
  test.skip(!!test.info().project.use.hasTouch, 'the same picture on a phone');
  // (one that was all but out was cut off whole: a dark shade hung there over the boards, and in the next frame it didn't. And the
  // light over the table was turned down evenly, as numbers go: to the eye most of that was in the last frame, or the first two)
  await fixed(page); await page.setViewportSize({ width: 480, height: 270 });
  await enter(page, 'onepassword');
  const got = await page.evaluate(async () => {
    const t = (window as unknown as Win).__tohn, canvas = document.querySelector('canvas')!, W = canvas.width, H = canvas.height, c = new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true })!;
    // (the one furthest out: the last to open. From over it, its lamp is what's in the middle of the picture, or the table under it)
    const at = t.chatter().filter((q: { r: number }) => q.r > 0.45).sort((a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(b.x, b.z) - Math.hypot(a.x, a.z))[0], { height, end } = t.floor();
    const shot = () => new Promise<number[]>((r) => requestAnimationFrame(() => {
      t.lens(at.x, height - 0.4, at.z + 0.2, at.x, 1.92, at.z, 12); t.frame(1 / 60, true); c.clearRect(0, 0, W, H); c.drawImage(canvas, 0, 0);
      const w = Math.round(H * 0.58), d = c.getImageData((W - w) >> 1, (H - w) >> 1, w, w).data, s = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) s[k] += d[i + k] / (d.length / 4); r(s);
    }));
    const off = (a: number[], b: number[]) => Math.max(...a.map((v, k) => Math.abs(v - b[k]))), out: Record<string, { all: number; steps: number[] }> = {};
    t.lite(true); t.floorAt(end); for (let n = 0; n < 120; n++) t.frame(1 / 30, false);
    for (const [way, moment, frames] of [['out', 60, 80], ['on', end, 40]] as const) {
      const first = await shot(); let was = first; const steps: number[] = []; t.floorAt(moment);
      for (let n = 0; n < frames; n++) { const is = await shot(); steps.push(+off(was, is).toFixed(1)); was = is; }
      out[way] = { all: off(first, was), steps };
    }
    return out;
  });
  for (const way of ['out', 'on']) {
    expect(got[way].all, `${way}: levels of light, between a lamp and none`).toBeGreaterThan(60);
    const { steps } = got[way], said = `(${steps.join(' ')})`;
    expect(Math.max(...steps), `${way}: the most in one frame ${said}`).toBeLessThan(25);
    expect(steps.filter((v, i) => v > 6 && v > 2.5 * Math.max(steps[i - 1] ?? 0, steps[i + 1] ?? 0)), `${way}: all at once, with nothing before it or after ${said}`).toEqual([]);
  }
});

test('the lens opens and closes: what\'s far goes sharp, and soft again, a little at a time', async ({ page }) => {
  // (drawn at half its sharpness however little the lens was open, everything behind the table, the whole city in the windows,
  // went from soft to crisp in its last frame)
  test.skip(!!test.info().project.use.hasTouch, 'the same lens on a phone');
  await page.setViewportSize({ width: 640, height: 360 });
  await fixed(page);
  await enter(page, 'onepassword', '&narrate&t=3h');
  await call(page, 'sit', 3); await step(page, 120);
  const { closing, opening } = await page.evaluate(async () => {
    const t = (window as unknown as Win).__tohn, canvas = document.querySelector('canvas')!, W = canvas.width, H = canvas.height, c = new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true })!;
    /** how much fine detail there is in the picture: how far each dot is from the one beside it, once that's more than the grain */
    const fine = (dt: number) => new Promise<number>((r) => requestAnimationFrame(() => {
      t.frame(dt, true); c.drawImage(canvas, 0, 0);
      const d = c.getImageData(0, 0, W, H).data; let sum = 0;
      for (let i = 0; i < d.length - 4; i += 4) { const by = Math.abs(d[i + 1] - d[i + 5]); if (by > 14) sum += by; }
      r(sum / (W * H));
    }));
    const over = async (lite: boolean) => { const all = [await fine(1e-3)]; t.lite(lite); for (let n = 0; n < 12; n++) all.push(await fine(1 / 15)); return all; };
    await fine(1e-3); await fine(1e-3);        // (the first there is with the lens open is blank: what blurs it is still being built)
    return { closing: await over(true), opening: await over(false) };
  });
  for (const [how, all] of Object.entries({ closing, opening })) {
    const most = Math.max(...all.slice(1).map((v, n) => Math.abs(v - all[n]))), said = all.map((v) => v.toFixed(2)).join(' '), whole = Math.abs(all[12] - all[0]);
    expect(whole / Math.max(...all), `${how}: how much of the picture's detail comes and goes with it (${said})`).toBeGreaterThan(0.15);
    expect(most / whole, `${how}: the most of it in one step (${said})`).toBeLessThan(0.35);
  }
});

test('the light in the lift\'s doorway comes up a little at a time, and the glow it throws with it', async ({ page }) => {
  // (what's brighter than so much glows, and the whole of a doorway is as bright as the rest of it: it had no glow at all, and in
  // the next frame all of it, half the light in the picture)
  test.skip(!!test.info().project.use.hasTouch, 'the same light on a phone');
  await page.setViewportSize({ width: 640, height: 360 });
  await fixed(page);
  await enter(page, 'onepassword', '&narrate&t=2h');
  const all = await page.evaluate(async () => {
    const { __tohn: t, __here: here } = window as unknown as Win, canvas = document.querySelector('canvas')!, W = canvas.width, H = canvas.height, c = new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true })!;
    const { x, z } = t.floorLift() as { x: number; z: number }, d = Math.hypot(x, z), k = (d - 5) / d, hold = () => { t.lens(x * k + 1, 1.6, z * k + 1, x, 1.2, z, 50); }, out: { lift: number; light: number }[] = [];
    const picture = () => new Promise<void>((r) => requestAnimationFrame(() => {
      hold(); t.frame(1 / 60, true); c.drawImage(canvas, 0, 0);
      const q = c.getImageData(0, 0, W, H).data; let sum = 0;
      for (let i = 0; i < q.length; i += 4) sum += q[i] + q[i + 1] + q[i + 2];
      out.push({ lift: t.picture().lift, light: sum / (3 * W * H) }); r();
    }));
    await picture();
    // (till somebody comes)
    for (let n = 0; n < 6000 && !t.picture().lift; n++) { hold(); t.frame(1 / 60, false); if (n % 10 === 9) await here(); }
    for (let n = 0; n < 40; n++) await picture();
    return out;
  });
  const light = all.map((q) => q.light), whole = Math.max(...light) - light[0], most = Math.max(...light.slice(1).map((v, n) => Math.abs(v - light[n]))), said = all.map((q) => `${q.lift.toFixed(2)}: ${q.light.toFixed(1)}`).join(', ');
  expect(Math.max(...all.map((q) => q.lift)), 'how far the lift\'s light came up').toBeGreaterThan(0.95);
  expect(whole, `levels of light it adds to the picture (${said})`).toBeGreaterThan(10);
  expect(most / whole, `the most of it in one frame (${said})`).toBeLessThan(0.25);
});

test('nobody who comes over to say something is given the place you\'re standing in', async ({ page }) => {
  await enter(page, 'onepassword', '&t=3h');
  const r = await page.evaluate(async () => {
    const t = (window as unknown as Win).__tohn, c = t.crowd as any, step = (n: number) => { for (let i = 0; i < n; i++) t.frame(1 / 30, false); }, near: number[] = [];
    t.goTo(9); step(150);
    const { x, z } = t.where(), all = (t.shown() as { name: string }[]).map((p) => p.name).filter((n) => { const own = t.floorPlace(n); return own?.here && own.home !== 9; });
    for (const name of all) {
      if (near.length >= 24) break;
      if (!['here', 'coming'].includes(t.callOver(name, 9))) continue;
      const p = c.people.find((q: any) => q.name === name && !q.hidden), to = p?.walk?.path.at(-1) ?? p?.pose.pos;
      if (to) near.push(Math.hypot(to.x - x, to.z - z));
      step(60);
    }
    return { near, table: Math.hypot(t.tables()[9].x - x, t.tables()[9].z - z) };
  });
  expect(r.near.length, 'people called over').toBeGreaterThan(12);
  expect(Math.min(...r.near), 'metres from you, the nearest').toBeGreaterThan(0.95);
  expect(Math.min(...r.near), 'and that\'s next to you, for some').toBeLessThan(2.5);
});
