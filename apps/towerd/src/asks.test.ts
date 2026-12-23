// What's voiced first when somebody is listening.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testbed, until } from './testbed.ts';

const now = Math.floor(Date.now() / 1000);
/** three conversations of `long`, going on at the same time, the comments of each three apart (2, 5, 8…; 3, 6, 9…): nothing voiced yet */
const floor = (long: number) => {
  const last = 1 + 3 * long, items: Record<number, Record<string, unknown>> = {
    1: { id: 1, type: 'story', by: 'op', title: 'A story', score: 9, descendants: last - 1, time: now - 900, kids: [2, 3, 4], url: 'https://example.com' } };
  for (let id = 2; id <= last; id++) items[id] = { id, type: 'comment', by: `p${id}`, parent: id < 5 ? 1 : id - 3, time: now - 800 + id * 10, text: `Comment number ${id} says this.`, ...(id + 3 <= last ? { kids: [id + 3] } : {}) };
  return items;
};
/** (a burst of asks is planned once, a moment later) */
const planned = () => new Promise((ok) => setTimeout(ok, 600));

test('whoever hears a whole floor has its next comments voiced first, in the order they will be said, whichever tables they are at', async (t) => {
  const bed = await testbed(floor(3));
  t.after(bed.stop);
  await until('the floor', async () => Object.keys(await bed.plays()).length === 9);
  const asks = [9, 7, 8];                                  // (each its table's second or last: the last anyone would get to otherwise)
  const r = await bed.want({ story: 1, next: [...asks, 9_999, 'x'] });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { queued: 3 }, 'only what is on the floor');
  await planned();
  assert.deepEqual(await bed.jobs(4), [...asks, 2], 'then the first words of the tables, as ever');
  assert.equal((await bed.want({ story: 1, table: 0, from: 1 })).status, 200, '(a table, from a turn on: how somebody sitting at it asks)');
  assert.equal(bed.fell(), null);
});

test('a comment the hall has gone on without is not voiced before the one it is waiting for, unless somebody else is waiting for it', async (t) => {
  const bed = await testbed(floor(5));
  t.after(bed.stop);
  await until('the floor', async () => Object.keys(await bed.plays()).length === 15);
  // (each of the two has one that's next: either may be the first of them)
  const sides = ([a, b, ...rest]: number[]) => [Math.min(a, b), Math.max(a, b), ...rest];
  await bed.want({ story: 1, next: [9, 10, 11] });
  await bed.want({ story: 1, next: [10] }, '10.0.0.2');    // (another listener, a little behind)
  await bed.want({ story: 1, next: [14, 15, 16], passed: [9, 10, 11] });
  await planned();
  assert.deepEqual(sides(await bed.jobs(4)), [10, 14, 15, 16]);
  // (nobody can call off what only somebody else has asked for)
  await bed.want({ story: 1, next: [12] }, '10.0.0.2');
  await bed.want({ story: 1, next: [13], passed: [12] });
  await planned();
  assert.deepEqual(sides(await bed.jobs(2)), [12, 13]);
  assert.equal(bed.fell(), null);
});
