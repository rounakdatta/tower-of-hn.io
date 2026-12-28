// The floor clock's promises, whatever the floor: people walk in with their first comment and go an hour after their
// last; a table opens with its first comment; every comment has its own moment; the line gives comments room and the
// clock some; and the room at a moment is the same however you got there. From 0 to 5,000 people, and 58 tables.
// Run with: node --test apps/client/src/floortime.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  floorClock, uOf, tOf, latest, presentAt, openAt, tableAt, talkingAt, floorAt, floorText, stepFloor, flowIn, seatFrom, saidBy, saidAfter, sayIn, isHere, grown, strandOf, saidBefore,
  RoomAt, DWELL, GLOW, TALKING, type TFloor, type TTurn, type FloorClock,
} from './floortime.ts';

import { rng, hnFloor } from './floorgen.ts';
import { floorModel } from './floorline.ts';

/** everything the room shows at t, straight from the definitions (no index, no binary search): the oracle */
function brute(f: TFloor, c: FloorClock, t: number) {
  const all = c.comments;
  const firstOf = new Map<string, number>(), lastOf = new Map<string, number>();
  for (const x of all) { if (!firstOf.has(x.by)) firstOf.set(x.by, x.at); lastOf.set(x.by, x.at); }
  let people = 0;
  for (const [n, a] of firstOf) if (a <= t && t < lastOf.get(n)! + DWELL) people++;
  const tables = f.tables.map((_, k) => {
    const mine = all.filter((x) => x.table === k && x.at <= t);
    const glow = mine.reduce((g, x) => g + Math.exp(-(t - x.at) / GLOW), 0);
    return { open: mine.length > 0, turns: mine.length, last: mine.length ? mine[mine.length - 1].i : -1, glow, talking: mine.length > 0 && t - mine[mine.length - 1].at < TALKING };
  });
  const said = all.filter((x) => x.at <= t).length - 1;
  return { people, tables, said, open: tables.filter((x) => x.open).length };
}

test('someone walks in with their first comment and goes an hour after their last, at whichever tables they spoke', () => {
  const f: TFloor = { tables: [
    { root: 1, turns: [{ id: 1, by: 'ann', at: 100 }, { id: 5, by: 'bob', at: 900, replyTo: 1 }] },
    { root: 2, turns: [{ id: 2, by: 'bob', at: 300 }, { id: 9, by: 'ann', at: 7200, replyTo: 2 }] },
  ] };
  const c = floorClock(f)!;
  const ann = c.people[c.byName.get('ann')!], bob = c.people[c.byName.get('bob')!];
  assert.deepEqual([ann.enter, ann.leave, ann.home, ann.comments, ann.tables], [100, 7200 + DWELL, 0, 2, 2]);
  assert.deepEqual([bob.enter, bob.leave, bob.home, bob.comments, bob.tables], [300, 900 + DWELL, 1, 2, 2]);
  assert.equal(c.people.length, 2, 'one person per name, however many tables they speak at');
  assert.equal(presentAt(c, 99), 0);
  assert.equal(presentAt(c, 100), 1, 'in the room from the moment of their first comment');
  assert.equal(presentAt(c, 300), 2);
  assert.equal(presentAt(c, 900 + DWELL - 1), 2);
  assert.equal(presentAt(c, 900 + DWELL), 1, 'bob goes an hour after his last comment');
  assert.equal(presentAt(c, 7200 + DWELL), 0);
  assert.equal(isHere(ann, 7199), true, 'a long gap between comments is not a leaving: ann was following it');
});

test('a table opens with its first comment, however the thread lists its turns', () => {
  // HN lists a table's turns in thread order: a reply written before an earlier-listed sibling comes later in the list
  const f: TFloor = { tables: [{ root: 10, turns: [{ id: 10, by: 'a', at: 50 }, { id: 30, by: 'b', at: 900 }, { id: 20, by: 'c', at: 400 }] }] };
  const c = floorClock(f)!;
  assert.equal(c.tables[0].open, 50);
  assert.deepEqual([...c.tables[0].times], [50, 400, 900], 'a table\'s comments in the order they were written');
  assert.equal(openAt(c, 49), 0);
  assert.equal(openAt(c, 50), 1);
  assert.deepEqual(c.comments.map((x) => x.by), ['a', 'c', 'b']);
  assert.deepEqual(c.comments.map((x) => x.k), [0, 1, 2]);
});

test('comments written in the same second each get their own moment, in id order, whatever order they arrive in', () => {
  const a: TFloor = { tables: [{ root: 1, turns: [{ id: 3, by: 'z', at: 60 }, { id: 1, by: 'x', at: 60 }] }, { root: 2, turns: [{ id: 2, by: 'y', at: 60 }] }] };
  const b: TFloor = { tables: [{ root: 2, turns: [{ id: 2, by: 'y', at: 60 }] }, { root: 1, turns: [{ id: 1, by: 'x', at: 60 }, { id: 3, by: 'z', at: 60 }] }] };
  const ca = floorClock(a)!, cb = floorClock(b)!;
  assert.deepEqual(ca.comments.map((x) => x.id), [1, 2, 3]);
  assert.deepEqual(cb.comments.map((x) => x.id), [1, 2, 3], 'the same order, however the floor lists its tables');
  for (let k = 1; k < 3; k++) assert.ok(ca.comments[k].at > ca.comments[k - 1].at, 'strictly later');
  assert.ok(ca.comments[2].at - 60 < 0.01, 'a millisecond apart, not a second');
});

test('a comment with no time is placed by its id between those around it; a floor with no times has no clock', () => {
  const f: TFloor = { tables: [{ root: 100, turns: [{ id: 100, by: 'a', at: 1000 }, { id: 150, by: 'b' }, { id: 200, by: 'c', at: 2000 }, { id: 260, by: 'd' }] }] };
  const c = floorClock(f)!;
  const b = c.comments.find((x) => x.by === 'b')!, d = c.comments.find((x) => x.by === 'd')!;
  assert.equal(b.known, false);
  assert.equal(b.at, 1500, 'halfway by id is halfway in time');
  assert.ok(d.at > 2000 && d.at < 2001, 'past the last known: just after it');
  assert.equal(floorClock({ tables: [{ root: 1, turns: [{ id: 1, by: 'a' }] }] }), null);
  assert.equal(floorClock({ tables: [] }), null);
});

test('the line gives each comment equal room and the clock the rest: a burst is wide, a quiet night narrow, and the ends are the ends', () => {
  // ten comments in ten minutes, then one ten hours later
  const turns: TTurn[] = Array.from({ length: 10 }, (_, k) => ({ id: k + 1, by: `p${k}`, at: 600 + k * 60 }));
  turns.push({ id: 99, by: 'late', at: 600 + 10 * 3600 });
  const c = floorClock({ tables: [{ root: 1, turns }] })!;
  assert.equal(uOf(c, 0), 0);
  assert.equal(uOf(c, c.end), 1);
  const burst = uOf(c, 600 + 9 * 60) - uOf(c, 600), night = uOf(c, 600 + 10 * 3600) - uOf(c, 600 + 9 * 60);
  assert.ok(burst > 0.5, `nine minutes of burst take ${burst.toFixed(2)} of the line`);
  assert.ok(night < 0.45, `ten quiet hours take ${night.toFixed(2)}`);
  assert.ok(night > 0.2, 'the night still reads as time passing');
  // the line is one-to-one: there and back again
  for (let k = 0; k <= 200; k++) {
    const u = k / 200, t = tOf(c, u);
    assert.ok(Math.abs(uOf(c, t) - u) < 1e-9, `u ${u}`);
  }
  let prev = -1;
  for (let t = 0; t <= c.end; t += c.end / 997) { const u = uOf(c, t); assert.ok(u > prev, 'rising'); prev = u; }
});

test('the line ends now, but never more than an hour after the last comment (the room is empty by then)', () => {
  const f: TFloor = { tables: [{ root: 1, turns: [{ id: 1, by: 'a', at: 100 }, { id: 2, by: 'b', at: 5000 }] }] };
  assert.equal(floorClock(f, 6000)!.end, 6000);
  assert.equal(floorClock(f, 50_000)!.end, 5000 + DWELL);
  assert.equal(floorClock(f)!.end, 5000 + DWELL);
  const behind = floorClock(f, 1000)!.end;
  assert.ok(behind >= 5000 && behind < 5000.01, 'a clock behind HN\'s still shows every comment');
});

test('at any moment the counts, every table and the latest comment are exactly what the definitions say (random floors, random moments)', () => {
  for (const [people, tables, seed] of [[1, 1, 1], [5, 3, 2], [50, 12, 3], [356, 58, 4], [709, 58, 5], [800, 40, 6]] as const) {
    const f = hnFloor({ people, tables, seed });
    const c = floorClock(f)!;
    const r = rng(seed * 31);
    for (let s = 0; s < 40; s++) {
      const t = r() < 0.15 ? c.comments[Math.floor(r() * c.comments.length)].at : r() * c.end * 1.05;
      const o = brute(f, c, t);
      assert.equal(presentAt(c, t), o.people, `people at ${t} (${people}/${tables})`);
      assert.equal(openAt(c, t), o.open);
      assert.equal(latest(c, t), o.said);
      c.tables.forEach((_, k) => {
        const x = tableAt(c, k, t), y = o.tables[k];
        assert.equal(x.open, y.open); assert.equal(x.turns, y.turns); assert.equal(x.last, y.last); assert.equal(x.talking, y.talking);
        assert.ok(Math.abs(x.glow - y.glow) <= 1e-9 * Math.max(1, y.glow), `glow ${x.glow} vs ${y.glow}`);
      });
    }
  }
});

test('counts only ever say what has happened: people and tables never exceed the floor, and nobody is counted before their first word', () => {
  for (const people of [0, 1, 5, 50, 200, 800, 3000, 5000]) {
    const f = people ? hnFloor({ people, tables: Math.min(58, Math.max(1, Math.ceil(people / 6))), seed: people }) : { tables: [] };
    const c = floorClock(f);
    if (!people) { assert.equal(c, null); continue; }
    assert.ok(c);
    assert.equal(c.people.length <= people, true);
    let prevOpen = 0, prevSaid = -1;
    for (let k = 0; k <= 300; k++) {
      const t = (k / 300) * c.end;
      const now = floorAt(c, t);
      assert.ok(now.people >= 0 && now.people <= c.people.length);
      assert.ok(now.tables >= prevOpen, 'tables only open');
      assert.ok(now.said >= prevSaid, 'the latest comment only moves on');
      assert.ok(now.people <= now.comments, 'nobody here without a comment to their name');
      prevOpen = now.tables; prevSaid = now.said;
    }
    assert.equal(floorAt(c, c.end).tables, c.tables.length, 'by the end every table has opened');
    assert.equal(presentAt(c, c.last + DWELL), 0, 'an hour after the last comment, everyone has gone');
  }
});

test('5,000 people and 58 tables: the clock is built in well under a frame budget per question', () => {
  const f = hnFloor({ people: 5000, tables: 58, seed: 99 });
  const c = floorClock(f)!;
  // (the best of three, as in building.test.ts)
  const took = () => { const t0 = performance.now(); floorClock(f); return performance.now() - t0; }, built = Math.min(took(), took(), took());
  const r = rng(5);
  const t1 = performance.now();
  for (let s = 0; s < 1000; s++) { const t = r() * c.end; presentAt(c, t); for (let k = 0; k < c.tables.length; k++) tableAt(c, k, t); }
  const per = (performance.now() - t1) / 1000;
  assert.ok(built < 400, `built in ${built.toFixed(1)} ms`);
  assert.ok(per < 0.2, `a moment's counts and 58 tables in ${per.toFixed(3)} ms`);
});

test('the keys step one comment (or ten), on the floor or at one table, and never past the ends', () => {
  const f = hnFloor({ people: 60, tables: 8, seed: 11 });
  const c = floorClock(f)!;
  const first = c.comments[0].at, lastAt = c.comments[c.comments.length - 1].at;
  assert.equal(stepFloor(c, 0, 1), first, 'from before the first comment, the first');
  assert.equal(stepFloor(c, first, 1), c.comments[1].at);
  assert.equal(stepFloor(c, c.comments[5].at + 0.5, -1), c.comments[4].at);
  assert.equal(stepFloor(c, c.comments[5].at, 10), c.comments[15].at);
  assert.equal(stepFloor(c, lastAt, 1), lastAt, 'no further than the last');
  const tb = c.tables[2];
  assert.equal(stepFloor(c, 0, 1, tb), tb.times[0]);
  assert.equal(stepFloor(c, tb.times[0], 1, tb), tb.times[1] ?? tb.times[0]);
  assert.equal(seatFrom(tb, 0), tb.said[0], 'a seat before its table opened plays from its first comment');
  assert.equal(seatFrom(tb, tb.times[tb.times.length - 1] + 99), tb.said[tb.said.length - 1]);
  // nobody sits down to a silence: the last of them that can be heard, if it's close by; else the last, to be waited for
  const few = { said: [2, 5, 6, 9, 14, 20], times: [1, 2, 3, 4, 5, 6] }, from = (t: number, ...voiced: number[]) => seatFrom(few, t, (i) => voiced.includes(i));
  assert.equal(from(9, 5, 6, 9), 9); assert.equal(from(9, 6), 6); assert.equal(from(9, 2, 5), 20, 'too long ago'); assert.equal(from(9), 20);
  assert.equal(from(4, 14, 20), 9, 'never one that has yet to be said'); assert.equal(from(0, 20), 2);
  // (nor to an empty chair: whoever has left would have had to say theirs once it's their turn)
  const without = (gone: number) => seatFrom(few, 9, (i) => i <= 9, (i) => i !== gone);
  assert.equal(without(6), 9); assert.equal(without(9), 20); assert.equal(without(14), 20); assert.equal(without(20), 20);
});

test('what the slider says aloud, and the line\'s histogram counts every arrival once', () => {
  const f: TFloor = { tables: [{ root: 1, turns: [{ id: 1, by: 'tptacek', at: 7800 }, { id: 2, by: 'ann', at: 7810, replyTo: 1 }] }] };
  const c = floorClock(f)!;
  assert.equal(floorText(c, 10), '10 s in, nobody here yet');
  assert.equal(floorText(c, 7810), '2 h 10 min in, 2 people, 1 table, comment by ann');
  assert.equal(sayIn(3599.9), '59 min in', 'never rounded up');
  const big = floorClock(hnFloor({ people: 356, tables: 58, seed: 4 }))!;
  for (const n of [1, 7, 120, 480]) {
    const h = flowIn(big, n);
    assert.equal(h.enters.reduce((a, b) => a + b, 0), big.people.length);
    assert.equal(h.leaves.reduce((a, b) => a + b, 0), big.people.filter((p) => p.leave <= big.end).length);
    assert.ok(h.max >= 1);
  }
});

test('talking tables are those with a comment in the last half hour', () => {
  const f: TFloor = { tables: [{ root: 1, turns: [{ id: 1, by: 'a', at: 100 }] }, { root: 2, turns: [{ id: 2, by: 'b', at: 1000 }] }] };
  const c = floorClock(f)!;
  assert.equal(talkingAt(c, 150), 1);
  assert.equal(talkingAt(c, 1000), 2);
  assert.equal(talkingAt(c, 100 + TALKING), 1);
  assert.equal(talkingAt(c, 1000 + TALKING), 0);
});

test('who is in the room after any path of moves is exactly who is there going straight to t (1,000 random seeks, 0 to 5,000 people)', () => {
  for (const [people, tables] of [[1, 1], [5, 2], [50, 9], [356, 58], [800, 58], [3000, 58], [5000, 58]] as const) {
    const f = hnFloor({ people, tables, seed: people + 1 });
    const c = floorClock(f)!;
    const room = new RoomAt(c), r = rng(people * 7 + 3);
    let flips = 0;
    const shadow = new Uint8Array(c.people.length);
    const moves = people >= 3000 ? 300 : 1000;
    for (let s = 0; s < moves; s++) {
      // drags (small steps either way), jumps, exact comment moments, the ends, and repeats
      const x = r();
      const t = x < 0.45 ? Math.max(0, Math.min(c.end, (Number.isNaN(room.t) ? 0 : room.t) + (r() - 0.5) * c.end * 0.02))
        : x < 0.7 ? r() * c.end : x < 0.85 ? c.comments[Math.floor(r() * c.comments.length)].at : x < 0.9 ? 0 : x < 0.95 ? c.end : room.t || 0;
      room.move(t, (i, on) => { assert.notEqual(shadow[i] === 1, on, 'a flip is a change'); shadow[i] = on ? 1 : 0; flips++; });
      const straight = new RoomAt(c);
      straight.move(t, () => {});
      assert.deepEqual(room.here, straight.here, `the room at ${t.toFixed(1)} s after ${s + 1} moves (${people} people)`);
      assert.deepEqual(room.here, shadow, 'the audience heard every change, and only changes');
      assert.equal(room.here.reduce((a, b) => a + b, 0), presentAt(c, t));
    }
    assert.ok(flips > 0 || people < 2);
  }
});

test('a drag costs what changed: a small step looks at a handful of people, however big the floor', () => {
  const c = floorClock(hnFloor({ people: 3000, tables: 58, seed: 77 }))!;
  const room = new RoomAt(c);
  room.move(c.end / 3, () => {});
  let most = 0;
  for (let k = 1; k <= 200; k++) most = Math.max(most, room.move(c.end / 3 + k * (c.end / 3) / 2000, () => {}));
  assert.ok(most < 60, `a step of a 2,000th of the line looked at ${most} of 3,000 people`);
});

test('a thread that runs for weeks still glows: no overflow, however long a table lives', () => {
  const turns: TTurn[] = Array.from({ length: 40 }, (_, k) => ({ id: k + 1, by: `p${k % 7}`, at: k * 86_400 }));   // a comment a day for 40 days
  const c = floorClock({ tables: [{ root: 1, turns }] })!;
  for (const t of [0, 10 * 86_400, 39 * 86_400, 39 * 86_400 + 60]) {
    const g = tableAt(c, 0, t).glow;
    assert.ok(Number.isFinite(g) && g >= 0 && g <= 2, `glow ${g} at day ${(t / 86_400).toFixed(1)}`);
  }
  assert.ok(tableAt(c, 0, 39 * 86_400).glow >= 1, 'a comment this moment lights its table fully');
});

test('one person round the whole floor: everything they said and nothing else, in the order they said it, whichever table', () => {
  const f = hnFloor({ people: 356, tables: 58, seed: 7 }), c = floorClock(f)!;
  const chatty = [...new Set(c.comments.map((x) => x.by))].sort((a, b) => c.comments.filter((x) => x.by === b).length - c.comments.filter((x) => x.by === a).length)[0];
  const st = saidBy(c, chatty)!, theirs = c.comments.filter((x) => x.by === chatty);
  assert.ok(theirs.length > 2 && new Set(theirs.map((x) => x.table)).size > 1, `${chatty}: ${theirs.length} comments, more than one table`);
  assert.deepEqual([...Array.from(st.said)], theirs.map((x) => x.i));
  assert.deepEqual([...Array.from(st.times)], theirs.map((x) => x.at));
  assert.equal(saidBy(c, 'nobody by this name'), null);
  // heard from the first to the last, each once, and then it's over
  const heard: number[] = [];
  for (let i = saidAfter(c, -1, st); i < c.comments.length; i = saidAfter(c, i, st)) heard.push(i);
  assert.deepEqual(heard, theirs.map((x) => x.i));
  // everyone again: the very next thing anybody said
  assert.equal(saidAfter(c, st.said[0]), st.said[0] + 1);
  assert.equal(saidAfter(c, c.comments.length - 1), c.comments.length, 'after the last comment, the end');
  // the arrow keys step through theirs alone, and stop at either end
  assert.equal(stepFloor(c, st.times[0], 1, st), st.times[1]);
  assert.equal(stepFloor(c, st.times[1] - 0.5, 1, st), st.times[1], 'from in between two of them, the next');
  assert.equal(stepFloor(c, st.times[0], -1, st), st.times[0]);
  assert.equal(stepFloor(c, st.times[st.times.length - 1], 10, st), st.times[st.times.length - 1]);
});

test('hearing one person, a hand on the line goes to their nearest mark and the card says which; left alone, it is in the comment being said', () => {
  const c = floorClock(hnFloor({ people: 356, tables: 58, seed: 7 }))!;
  const count = new Map<string, number>(); for (const x of c.comments) count.set(x.by, (count.get(x.by) ?? 0) + 1);
  const [name] = [...count].sort((a, b) => b[1] - a[1])[0], theirs = c.comments.filter((x) => x.by === name), M = floorModel(c, undefined, { what: `only ${name}`, strand: saidBy(c, name)! });
  const marks = Array.from(M.marks!());
  assert.ok(marks.length > 2 && marks.length === theirs.length);
  let gaps = 0;
  for (let i = 0; i + 1 < marks.length; i++) {
    const gap = marks[i + 1] - marks[i];
    if (gap < 1e-4) continue;
    const before = marks[i] + gap * 0.9, after = marks[i] + gap * 0.1;     // just short of the next one, and just past this one
    assert.equal(M.at(before, true), theirs[i + 1].i); assert.equal(M.at(after, true), theirs[i].i);
    assert.equal(M.at(before), theirs[i].i, 'while it plays, the comment being said is still this one');
    const card = M.card(before, true);
    assert.deepEqual([card.when, card.around, card.k, card.by], [sayIn(theirs[i + 1].at), ` · ${i + 2} of ${marks.length}`, theirs[i + 1].i, name]);
    gaps++;
  }
  assert.ok(gaps > 1);
  // everyone's line has no marks: a hand there is in whichever comment was the latest
  const all = floorModel(c); assert.equal(all.marks, undefined); assert.equal(all.at(0.5, true), all.at(0.5));
});

test('hearing the top comments, whoever said them: the card names the one whose comment it would go to, and the line says what it shows', () => {
  const c = floorClock(hnFloor({ people: 120, tables: 20, seed: 5 }))!, ids = c.comments.filter((x) => x.i % 9 === 4).map((x) => x.id);
  const M = floorModel(c, undefined, { what: 'the top comments', strand: strandOf(c, ids) }), marks = Array.from(M.marks!());
  assert.equal(M.label, 'Floor timeline, the top comments'); assert.equal(marks.length, ids.length);
  const who = new Set<string>();
  marks.forEach((u, i) => { const card = M.card(u, true); assert.equal(c.comments[card.k].id, ids[i]); assert.equal(card.by, c.comments[card.k].by); who.add(card.by); });
  assert.ok(who.size > 1, 'and they are not all one person’s');
});

test('where it got heated is marked in the place it was said, whatever is being heard; a floor with nothing heated has no such marks', () => {
  const c = floorClock(hnFloor({ people: 60, tables: 10, seed: 3 }))!, rows = [7, 2, 20];
  for (const M of [floorModel(c, undefined, null, rows), floorModel(c, 1, null, rows)])
    assert.deepEqual(Array.from(M.rows!()), [2, 7, 20].map((i) => uOf(c, c.comments[i].at)));
  assert.equal(floorModel(c).rows, undefined);
});

test('going back is to the comment before this one, of everybody’s or of those being heard; before the first there is none', () => {
  const c = floorClock(hnFloor({ people: 60, tables: 10, seed: 3 }))!, st = strandOf(c, [3, 9, 14].map((i) => c.comments[i].id));
  assert.deepEqual([saidBefore(5), saidBefore(1), saidBefore(0)], [4, 0, -1]);
  assert.deepEqual([saidBefore(14, st), saidBefore(12, st), saidBefore(9, st), saidBefore(3, st), saidBefore(0, st)], [9, 9, 3, -1, -1]);
  assert.equal(saidBefore(c.comments.length, st), 14, 'from the end, the last of them');
});

/** the floor as it was `ago` comments before the end: what somebody who came in then was shown */
function before(f: TFloor, ago: number): TFloor {
  const ids = new Set(floorClock(f)!.comments.slice(0, -ago).map((x) => x.id));
  return { tables: f.tables.map((t) => ({ ...t, turns: t.turns.filter((u) => ids.has(u.id)) })).filter((t) => t.turns.length) };
}

test('comments that land while you are there come after everything you have been shown, each in its own time, and nothing that was there moves', () => {
  for (const [people, tables, ago] of [[2, 1, 1], [50, 9, 1], [200, 34, 25], [356, 58, 90]] as const) for (const seed of [1, 2, 3]) {
    const now = hnFloor({ people, tables, seed }), was = before(now, ago), a = floorClock(was)!, f = grown(was, a, now)!, b = floorClock(f)!;
    assert.equal(b.comments.length, a.comments.length + ago, 'every one of them');
    a.comments.forEach((x, i) => assert.deepEqual({ ...b.comments[i], known: true }, { ...x, known: true }, `comment ${i} is where it was`));
    a.people.forEach((p, i) => assert.deepEqual([b.people[i].name, b.people[i].enter, b.people[i].home], [p.name, p.enter, p.home], `person ${i} is who they were`));
    a.tables.forEach((t, k) => assert.deepEqual([b.tables[k].root, b.tables[k].open], [t.root, t.open], `table ${k} is the table it was`));
    // (and it's the floor somebody coming in now would be shown, but for the order of its tables)
    const c = floorClock(now)!;
    assert.deepEqual(b.comments.map((x) => [x.id, x.by, x.replyTo]), c.comments.map((x) => [x.id, x.by, x.replyTo]));
    b.comments.forEach((x, i) => assert.ok(Math.abs(x.at - c.comments[i].at) < 0.2, `${x.at} is when it was written: ${c.comments[i].at}`));
    assert.deepEqual(b.tables.map((t) => t.said.length).sort(), c.tables.map((t) => t.said.length).sort());
  }
});

test('nothing new is nothing to do: voices landing, a thread re-ranked, comments taken down', () => {
  const f = hnFloor({ people: 50, tables: 9, seed: 5 }), c = floorClock(f)!;
  assert.equal(grown(f, c, f), null);
  assert.equal(grown(f, c, { tables: [...f.tables].reverse().map((t) => ({ ...t, turns: t.turns.slice(0, 1) })) }), null);
});

test('one that turns up late, or without its time, is as if it had just been said; a reply is with what it answers; a comment taken down keeps its place', () => {
  const was: TFloor = { tables: [{ root: 1, turns: [{ id: 1, by: 'ann', at: 100 }, { id: 5, by: 'bob', at: 900, replyTo: 1 }] }, { root: 7, turns: [{ id: 7, by: 'cat', at: 1000 }] }] }, a = floorClock(was)!;
  const now: TFloor = { tables: [
    { root: 9, turns: [{ id: 9, by: 'dee', at: 1500 }, { id: 11, by: 'eve', replyTo: 9 }] },                      // (nobody told us when)
    { root: 7, turns: [{ id: 7, by: 'cat', at: 1000 }, { id: 3, by: 'fay', at: 400, replyTo: 7 }] },                // (dead, and vouched for since)
    { root: 5, turns: [{ id: 5, by: 'bob', at: 900 }, { id: 12, by: 'gil', at: 1600, replyTo: 5 }] },              // (ann's was taken down, and bob's is a thread of its own)
  ] };
  const f = grown(was, a, now)!, b = floorClock(f)!;
  assert.deepEqual(b.comments.map((x) => x.by), ['ann', 'bob', 'cat', 'fay', 'dee', 'gil', 'eve']);
  assert.deepEqual(b.comments.map((x) => x.table), [0, 0, 1, 1, 2, 0, 2]);
  assert.deepEqual(f.tables.map((t) => t.root), [1, 7, 9]);
  assert.equal(b.comments[3].at > 1000 && b.comments[3].at < 1000.01, true, 'just after the last there was');
  assert.deepEqual(b.comments.slice(4).map((x) => x.at), [1500, 1600, 1600.001]);
  // (a hall holds so many tables: what doesn't fit is for the next visit, and replies to it with it)
  assert.deepEqual(floorClock(grown(was, a, now, 2)!)!.comments.map((x) => x.by), ['ann', 'bob', 'cat', 'fay', 'gil']);
});

test('somebody who had gone and writes again has been there all along: at their own table, with everybody who was in the room still in it', () => {
  const was: TFloor = { tables: [{ root: 1, turns: [{ id: 1, by: 'ann', at: 0 }, { id: 2, by: 'bob', at: 60, replyTo: 1 }] }] }, a = floorClock(was)!, t = 2 * DWELL;
  assert.equal(presentAt(a, t), 0);
  const b = floorClock(grown(was, a, { tables: [{ root: 1, turns: [...was.tables[0].turns, { id: 3, by: 'ann', at: t, replyTo: 2 }] }] })!)!;
  assert.deepEqual(b.people.map((p) => [p.name, isHere(p, t), p.home]), [['ann', true, 0], ['bob', false, 0]]);
});

test('some comments of the floor, picked by id: in the order they were written, once each, whatever order they were picked in', () => {
  const c = floorClock(hnFloor({ people: 50, tables: 9, seed: 5 }))!, pick = [7, 3, 20, 3].map((i) => c.comments[i].id), st = strandOf(c, [...pick, 999999999])!;
  assert.deepEqual([...st.said as Int32Array], [3, 7, 20]);
  assert.deepEqual([...st.times as Float64Array], [3, 7, 20].map((i) => c.comments[i].at));
  assert.equal(saidAfter(c, 3, st), 7);
  assert.equal(strandOf(c, [999999999]), null);
});
