// The building's promises, for any floor from one person to 5,000 and up to 58 tables (and the real 1Password and "Holy
// shit" floors' shapes): every table and every person has a place; nobody stands within half a metre of anybody; no
// one stands in another table's lane (where its speakers stand and the camera works); everyone is inside the glass; no
// two tables' footprints touch; the same floor always makes the same building; and it's quick enough to make on the
// way in. Run with: node --test apps/client/src/building.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planFloor, growPlan, audit, frontOf, cardOf, cardsNear, tableUnder, posts, MOST_POSTS, PLAN, type Plan, type PlanIn, type PlanPerson, type PlanTable } from './building.ts';
import { POSTS } from './city.ts';
import { floorClock, grown, type FloorClock, type TFloor } from './floortime.ts';
import { hnFloor } from './floorgen.ts';

const planOf = (people: number, tables: number, seed = people) => {
  const c = floorClock(hnFloor({ people, tables, seed }))!;
  return { c, plan: planFloor(c) };
};

test('every table and every person on the floor has a place, from one person to 5,000', () => {
  for (const [people, tables] of [[1, 1], [2, 1], [5, 2], [50, 9], [200, 34], [356, 58], [709, 58], [800, 58], [3000, 58], [5000, 58]] as const) {
    const { c, plan } = planOf(people, tables);
    assert.equal(plan.tables.length, c.tables.length, 'every table');
    assert.equal(plan.people.length, c.people.length, 'every person');
    for (const p of plan.people) assert.ok(Number.isFinite(p.x) && Number.isFinite(p.z), `${p.name} placed`);
    for (const t of plan.tables) assert.ok(t.seats.length >= 1 && t.seats.length <= PLAN.SEATS);
    // the seated are the first at each table who started there; every chair (and every high table) has its person
    for (const t of plan.tables) for (const s of t.seats) assert.ok(s.who >= 0 && plan.people[s.who].own && plan.people[s.who].seated === !t.tall && plan.people[s.who].home === t.index);
  }
});

test('nobody stands within half a metre of anybody, nobody in another table\'s lane, nobody outside the glass, no two tables touching', () => {
  for (const [people, tables] of [[5, 2], [50, 9], [200, 34], [356, 58], [800, 58], [3000, 58], [5000, 58]] as const) {
    const { plan } = planOf(people, tables);
    const a = audit(plan);
    assert.ok(a.closest >= 0.5, `${people}: the closest two are ${a.closest.toFixed(2)} m apart`);
    assert.equal(a.inLane, 0, `${people}: people in a lane`);
    assert.equal(a.outside, 0, `${people}: people outside the glass`);
    assert.equal(a.tableOverlap, 0, `${people}: tables touching`);
    // a table's front (where whoever speaks there stands) is clear of every other table's people and chairs
    for (const t of plan.tables) for (const f of frontOf(t)) for (const o of plan.tables) {
      if (o === t) continue;
      assert.ok(Math.hypot(f.x - o.x, f.z - o.z) > o.foot, 'a front inside another table\'s footprint');
    }
  }
});

test('whoever has the floor stands between the chairs, never behind one, with room for everybody a table calls forward', () => {
  for (const [people, tables] of [[1, 1], [5, 2], [50, 9], [356, 58], [3000, 58]] as const) {
    for (const t of planOf(people, tables).plan.tables) {
      const front = frontOf(t);
      assert.ok(front.length >= (t.tall ? 6 : 5), `${t.seats.length} chairs, ${front.length} places`);
      front.forEach((f, i) => {
        const d = Math.hypot(f.x - t.x, f.z - t.z), ux = (f.x - t.x) / d, uz = (f.z - t.z) / d;
        // from across the table, how far to one side of them each sitter on their side of it is
        if (!t.tall) for (const s of t.seats) if ((s.x - t.x) * ux + (s.z - t.z) * uz > 0) {
          const aside = Math.abs((s.x - t.x) * uz - (s.z - t.z) * ux);
          assert.ok(aside > 0.31, `a sitter ${aside.toFixed(2)} m off their line`);
        }
        for (const g of front.slice(i + 1)) assert.ok(Math.hypot(f.x - g.x, f.z - g.z) > 0.6, 'two of them shoulder to shoulder');
      });
    }
  }
});

test('the same floor always makes the same building, whatever order its tables are listed in', () => {
  const f = hnFloor({ people: 356, tables: 58, seed: 4 });
  const a = planFloor(floorClock(f)!), b = planFloor(floorClock(f)!);
  assert.deepEqual(a, b);
  // HN re-ranks a story's threads all day: the building is laid in the order they opened, not their rank
  const shuffled = { tables: [...f.tables].reverse() };
  const c1 = floorClock(f)!, c2 = floorClock(shuffled)!;
  const p1 = planFloor(c1), p2 = planFloor(c2);
  const where = (c: typeof c1, p: typeof p1) => new Map(c.tables.map((t, k) => [t.root, `${p.tables[k].x.toFixed(3)},${p.tables[k].z.toFixed(3)}`]));
  assert.deepEqual(where(c1, p1), where(c2, p2));
});

test('the first conversation is in the middle and later ones further out: the floor lights from the centre', () => {
  const { c, plan } = planOf(356, 58, 4);
  const order = c.tables.map((t, k) => k).filter((k) => !plan.tables[k].tall).sort((a, b) => c.tables[a].open - c.tables[b].open);
  const r = (k: number) => Math.hypot(plan.tables[k].x, plan.tables[k].z);
  assert.equal(r(order[0]), 0);
  const early = order.slice(0, 10).reduce((s, k) => s + r(k), 0) / 10, late = order.slice(-10).reduce((s, k) => s + r(k), 0) / 10;
  assert.ok(late > early * 1.5, `the last ten tables average ${late.toFixed(1)} m out, the first ten ${early.toFixed(1)} m`);
});

test('one table is the tower\'s own room, two small ones a little more; a big one is as wide as it needs, and no wider than it must', () => {
  assert.equal(planOf(1, 1).plan.R, PLAN.MIN_R);
  assert.ok(planOf(5, 2).plan.R < 9.5, 'two small tables: a little wider than the tower');
  const big = planOf(356, 58, 4).plan, huge = planOf(5000, 58, 9).plan;
  assert.ok(big.R > PLAN.MIN_R && big.R < 34, `356 people, 58 tables: ${big.R.toFixed(1)} m`);
  assert.ok(huge.R < 60, `5,000 people: ${huge.R.toFixed(1)} m`);
});

test('the posts in the glass stay on their lines while the walls draw back: the tower\'s own at one end, the hall\'s at the other, and none is there, or gone, from one step to the next', () => {
  for (const R of [7, 8.2, 10.6, 16.4, 20.3, 25.3, 29.6, 36.4, 43, 48.4, 60, 95]) {
    const at = (w: number) => { const on = new Map<number, number>(); posts(w, R, (turn, thick) => { if (thick > 0) on.set(Math.round(turn * 1e6), thick); }); return on; };
    const shut = at(PLAN.MIN_R), open = at(R), what = `a hall of ${R} m: `;
    assert.deepEqual([...shut].sort((a, b) => a[0] - b[0]), Array.from({ length: POSTS }, (_, i) => [Math.round((i / POSTS) * 1e6), 1]), `${what}the tower's own, as you come in`);
    const lines = [...open.keys()].sort((a, b) => a - b), apart = lines.map((l, i) => (((lines[i + 1] ?? 1e6) - l) / 1e6) * Math.PI * 2 * R);
    assert.ok([...open.values()].every((t) => t === 1), `${what}all of them whole, with the walls back`);
    assert.ok(Math.max(...apart) - Math.min(...apart) < 0.01, `${what}as far apart everywhere`);
    if (R > 10) assert.ok(apart[0] > 1.1 && apart[0] < 2, `${what}${apart[0].toFixed(2)} m apart`);
    let was = shut;
    for (let k = 1; k <= 200; k++) {
      const is = at(PLAN.MIN_R + ((R - PLAN.MIN_R) * k) / 200);
      assert.ok(is.size <= MOST_POSTS, `${what}${is.size} of them`);
      for (const l of new Set([...was.keys(), ...is.keys()])) assert.ok(Math.abs((is.get(l) ?? 0) - (was.get(l) ?? 0)) < 0.02, `${what}one at ${l / 1e6} of the way round, ${was.get(l) ?? 0} thick and then ${is.get(l) ?? 0}`);
      was = is;
    }
  }
});

test('a big crowd stands round its own table, ring behind ring, nearest first; the seated are its first few', () => {
  // one table: a hundred people start there
  const f: PlanIn = { tables: [{ open: 0, people: Array.from({ length: 100 }, (_, i) => i) }], people: Array.from({ length: 100 }, (_, i) => ({ name: `p${i}`, home: 0 })) };
  const p = planFloor(f);
  assert.deepEqual(p.people.slice(0, 8).map((x) => x.seated), Array(8).fill(true));
  assert.ok(p.people.slice(8).every((x) => !x.seated));
  const d = p.people.map((x) => Math.hypot(x.x - p.tables[0].x, x.z - p.tables[0].z));
  for (let i = 9; i < 100; i++) assert.ok(d[i] >= d[i - 1] - 0.11, 'whoever came earlier stands no further back (give or take a little out of line)');
  // in small groups with gaps between, not at even steps
  const row = p.people.slice(8, 30).map((x) => Math.atan2(x.z - p.tables[0].z, x.x - p.tables[0].x)).sort((a, b) => a - b), steps = row.slice(1).map((a, i) => (a - row[i]) * d[10]);
  assert.ok(steps.filter((s) => s < 0.7).length > 9 && steps.filter((s) => s > 1).length > 4, steps.map((s) => s.toFixed(2)).join(' '));
  // a partly filled row is spread round the table, not bunched on one side
  const ring0 = p.people.slice(8, 20).map((x) => Math.atan2(x.z - p.tables[0].z, x.x - p.tables[0].x));
  const quadrants = new Set(ring0.map((a) => Math.floor(((a + Math.PI) / (Math.PI / 2)) % 4)));
  assert.ok(quadrants.size >= 3, `${quadrants.size} sides`);
});

/** a floor as Hacker News has them: `talk` conversations of a few people, `single` comments nobody answered */
const mixed = (talk: number, single: number): PlanIn => {
  const people: { name: string; home: number }[] = [], tables = Array.from({ length: talk + single }, (_, k) => {
    const n = k % (Math.ceil((talk + single) / Math.max(1, talk))) === 0 && k / Math.ceil((talk + single) / Math.max(1, talk)) < talk ? 3 + (k % 7) : 1;
    return { open: k, people: Array.from({ length: n }, () => people.push({ name: `p${people.length}`, home: k }) - 1) };
  });
  return { tables, people };
};

test('a comment nobody answered is someone at a high table by the glass, facing the room; conversations have the middle', () => {
  for (const [talk, single] of [[1, 4], [6, 9], [24, 34], [3, 55]] as const) {
    const p = planFloor(mixed(talk, single)), a = audit(p), high = p.tables.filter((t) => t.tall), at = (t: { x: number; z: number }) => Math.hypot(t.x, t.z);
    assert.ok(a.closest >= 0.5 && !a.inLane && !a.outside && !a.tableOverlap, `${talk} + ${single}: ${JSON.stringify(a)}`);
    assert.ok(high.length >= single, `${high.length} high tables`);
    const glass = high.filter((t) => p.R - at(t) < PLAN.WINDOW + 0.01), low = Math.max(...p.tables.filter((t) => !t.tall).map(at));
    assert.ok(glass.length >= Math.min(high.length, 12), `${talk} + ${single}: ${glass.length} of ${high.length} by the glass`);
    for (const t of glass) {
      const w = p.people[t.seats[0].who], out = at(w) - at(t);
      assert.ok(at(t) > low, 'further out than any conversation');
      assert.ok(!w.seated && w.own && out > 0.3 && p.R - at(w) > 0.5, `their back to the glass: ${out.toFixed(2)}, ${(p.R - at(w)).toFixed(2)}`);
      assert.ok(Math.sin(w.facing) * w.x + Math.cos(w.facing) * w.z < 0, 'facing the room');
      // the lift is at -x: nobody stands in its doorway
      assert.ok(Math.hypot(w.x + p.R, w.z) > 1.2 && Math.hypot(t.x + p.R, t.z) > 1.2, 'clear of the lift');
    }
  }
});

test('a floor where nobody has answered anybody yet is a few people standing about in the middle', () => {
  const p = planFloor(mixed(0, 9));
  assert.ok(p.tables.every((t) => t.tall) && Math.hypot(p.tables[0].x, p.tables[0].z) === 0);
  assert.ok(p.R < 8.5, String(p.R));
  assert.equal(audit(p).tableOverlap, 0);
});

test('58 tables and 5,000 people are planned in well under a second', () => {
  const c = floorClock(hnFloor({ people: 5000, tables: 58, seed: 31 }))!;
  // (the best of three: on a machine with other things to do, any one of them can take three times as long)
  const took = () => { const t0 = performance.now(); planFloor(c); return performance.now() - t0; }, ms = Math.min(took(), took(), took());
  assert.ok(ms < 900, `${ms.toFixed(0)} ms`);
});

test('a place card stands on its own table in front of whoever sits there, past their hands, and touches no other card', () => {
  for (const [people, tables] of [[1, 1], [2, 1], [5, 2], [50, 9], [356, 58], [3000, 58]] as const) {
    for (const t of planOf(people, tables).plan.tables) {
      const cards = t.seats.map((s) => cardOf(t, s));
      cards.forEach((c, i) => {
        const s = t.seats[i], out = Math.hypot(c.x - t.x, c.z - t.z);
        // all of it on the table: its far corners too (0.15 m either side of its middle)
        assert.ok(Math.hypot(out, 0.15) < t.r - 0.02, `a card ${out.toFixed(2)} m out on a top of ${t.r}`);
        if (t.tall) return;
        assert.ok(Math.hypot(s.x - c.x, s.z - c.z) > 0.5, 'past the hands in front of its person');
        // turned to its person: straight along the line from the card to the chair
        assert.ok((s.x - c.x) * Math.sin(c.facing) + (s.z - c.z) * Math.cos(c.facing) > Math.hypot(s.x - c.x, s.z - c.z) - 1e-6);
        // two cards never cross: neighbours' middles are further apart than a card is wide
        for (const o of cards.slice(i + 1)) assert.ok(Math.hypot(o.x - c.x, o.z - c.z) > 0.31, `${t.seats.length} chairs: cards ${Math.hypot(o.x - c.x, o.z - c.z).toFixed(2)} m apart`);
      });
    }
  }
});

test('the cards that are out are those of the people in the room at the nearest tables, and never flutter at the edge', () => {
  const { plan } = planOf(356, 58), all = () => true, none = () => false, t = plan.tables.find((x) => x.seats.length === 8)!;
  const near = cardsNear(plan, t.x, t.z, 7, 32, all, none);
  assert.deepEqual(near.slice(0, 8).map((c) => c.table), Array(8).fill(t.index), 'the nearest table\'s first');
  assert.ok(near.length <= 32 && near.every((c) => Math.hypot(plan.tables[c.table].x - t.x, plan.tables[c.table].z - t.z) < 7));
  assert.ok(near.every((c) => plan.tables[c.table].seats[c.seat].who === c.who && plan.people[c.who].home === c.table), 'each at its own person\'s place');
  assert.equal(cardsNear(plan, t.x, t.z, 7, 5, all, none).length, 5, 'no more than there are');
  // someone who isn't in the room has no card
  const gone = t.seats[2].who;
  assert.ok(!cardsNear(plan, t.x, t.z, 7, 32, (w) => w !== gone, none).some((c) => c.who === gone));
  assert.equal(cardsNear(plan, t.x, t.z, 7, 32, none, none).length, 0);
  // at the edge: out only when nearer than that, and then kept for a metre more
  const edge = (d: number, out: boolean) => cardsNear({ ...plan, tables: [t] }, t.x + d, t.z, 7, 32, all, () => out).length > 0;
  assert.deepEqual([edge(6.9, false), edge(7.1, false), edge(7.1, true), edge(8.1, true)], [true, false, true, false]);
});

test('pointing at a table top finds that table and no other, from wherever you look', () => {
  const { plan } = planOf(356, 58), top = (t: { tall: boolean }) => (t.tall ? 1.06 : 0.765), eye = { x: 0, y: 1.62, z: plan.R - 1.7 };
  const at = (x: number, y: number, z: number) => ({ x: x - eye.x, y: y - eye.y, z: z - eye.z });
  for (const t of plan.tables) {
    const hit = tableUnder(plan, eye, at(t.x + t.r * 0.5, top(t), t.z), top);
    assert.ok(hit, `table ${t.index}`);
    // (a nearer table may stand in the way; nothing further is ever chosen)
    if (hit!.table !== t.index) assert.ok(hit!.far < 1);
  }
  assert.ok(plan.tables.filter((t) => tableUnder(plan, eye, at(t.x, top(t), t.z), top)!.table === t.index).length > plan.tables.length * 0.8, 'nearly all can be pointed at from the door');
  assert.equal(tableUnder(plan, eye, { x: 0, y: 1, z: -1 }, top), null, 'the ceiling is no table');
  assert.equal(tableUnder(plan, eye, { x: 0, y: 0, z: -1 }, top), null, 'nor is the far wall');
});

/** turned to face the way somebody came in, as the building is before anybody sees it (floormode.ts) */
function turn(plan: Plan, yaw: number) {
  const c = Math.cos(yaw), s = Math.sin(yaw), at = (q: { x: number; z: number; facing?: number }) => { [q.x, q.z] = [q.x * c + q.z * s, q.z * c - q.x * s]; if (q.facing !== undefined) q.facing += yaw; };
  for (const t of plan.tables) { at(t); t.seats.forEach(at); }
  plan.people.forEach(at);
  plan.yaw += yaw;
  return plan;
}

test('whoever comes while you are there gets a place of their own, clear of everybody, and nobody who was there moves', () => {
  for (const yaw of [0, 2.1]) for (const [people, tables, ago] of [[5, 2, 2], [50, 9, 12], [200, 34, 40], [356, 58, 120], [3000, 58, 60]] as const) {
    const now = hnFloor({ people, tables, seed: people + 1 }), ids = new Set(floorClock(now)!.comments.slice(0, -ago).map((x) => x.id));
    let f: TFloor = { tables: now.tables.map((t) => ({ ...t, turns: t.turns.filter((u) => ids.has(u.id)) })).filter((t) => t.turns.length) }, c: FloorClock = floorClock(f)!;
    const plan = turn(planFloor(c), yaw), was = structuredClone(plan), you = { x: 1, z: 3, r: 0.9 };
    // (a few at a time, as they land)
    const all = floorClock(now)!.comments.slice(-ago).map((x) => x.id);
    for (let k = 0; k < all.length; k += 3) {
      all.slice(k, k + 3).forEach((id) => ids.add(id));
      f = grown(f, c, { tables: now.tables.map((t) => ({ ...t, turns: t.turns.filter((u) => ids.has(u.id)) })) })!; c = floorClock(f)!;
      growPlan(plan, c, [you]);
    }
    assert.equal(plan.people.length, c.people.length); assert.equal(plan.tables.length, c.tables.length);
    assert.deepEqual(plan.people.slice(0, was.people.length), was.people, 'everybody is where they were');
    assert.deepEqual(plan.tables.slice(0, was.tables.length), was.tables, 'every table is where it was');
    assert.equal(plan.R, was.R, 'the walls too');
    const a = audit(plan), fresh = plan.people.slice(was.people.length), at = `${people} people, ${plan.people.length - was.people.length} of them new, turned ${yaw}`;
    assert.ok(a.closest >= 0.5, `${at}: the closest two are ${a.closest.toFixed(2)} m apart`);
    assert.deepEqual([a.inLane, a.outside], [0, 0], `${at}: in a lane, or outside`);
    for (const p of fresh) assert.ok(Math.hypot(p.x - you.x, p.z - you.z) >= you.r, `${at}: somebody came up in front of you`);
    for (const t of plan.tables.slice(was.tables.length)) assert.ok(plan.tables.every((o) => o === t || Math.hypot(o.x - t.x, o.z - t.z) > o.r + t.r + 0.6), `${at}: a table you can't get round`);
    // they face their table, and stand by it (a full ring sends them to the next)
    for (const p of fresh) { const t = plan.tables[p.home], to = Math.atan2(t.x - p.x, t.z - p.z) - p.facing; assert.ok(p.seated || Math.abs(Math.atan2(Math.sin(to), Math.cos(to))) < 1.3, 'with their back to it'); }
  }
});

test('an answer to somebody alone at a high table stands at it with them; a new conversation begins at a high table by the glass', () => {
  const was: TFloor = { tables: [{ root: 1, turns: [{ id: 1, by: 'ann', at: 0 }, { id: 2, by: 'bob', at: 9, replyTo: 1 }] }, { root: 3, turns: [{ id: 3, by: 'cat', at: 20 }] }] }, c = floorClock(was)!, plan = planFloor(c);
  const f = floorClock(grown(was, c, { tables: [{ root: 3, turns: [...was.tables[1].turns, { id: 4, by: 'dee', at: 30, replyTo: 3 }] }, { root: 5, turns: [{ id: 5, by: 'eve', at: 40 }] }] })!)!;
  growPlan(plan, f);
  const [, high, fresh] = plan.tables, [, , cat, dee, eve] = plan.people, edge = (p: PlanPerson, t: PlanTable) => Math.hypot(p.x - t.x, p.z - t.z) - t.r;
  assert.ok(high.tall && fresh.tall);
  assert.ok(Math.abs(edge(dee, high) - PLAN.STAND) < 1e-6 && dee.own, 'at the table itself');
  assert.ok(Math.hypot(dee.x - cat.x, dee.z - cat.z) > 0.6);
  assert.ok(Math.abs(Math.hypot(fresh.x, fresh.z) - (plan.R - PLAN.WINDOW)) < 1e-6, 'by the glass');
  assert.equal(fresh.seats[0].who, 4); assert.ok(eve.own);
});

test('a big hall takes in a newcomer between two frames', () => {
  const c = floorClock(hnFloor({ people: 3000, tables: 58, seed: 9 }))!, plan = planFloor(c), f = { tables: [...c.tables, { open: 1e6, people: [3000] }], people: [...c.people, { name: 'new', home: 58 }, { name: 'newer', home: 0 }] };
  const a = performance.now();
  growPlan(plan, f);
  const ms = performance.now() - a;
  assert.equal(plan.people.length, c.people.length + 2);
  assert.ok(ms < 150, `${ms.toFixed(0)} ms`);
});
