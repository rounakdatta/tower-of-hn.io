// What's voiced first when somebody is listening.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testbed, until } from './testbed.ts';

test('whoever hears a whole floor has its next comments voiced first, in the order they will be said, whichever tables they are at', async (t) => {
  // three conversations of three, going on at the same time; nothing voiced yet
  const now = Math.floor(Date.now() / 1000), items: Record<number, Record<string, unknown>> = {
    1: { id: 1, type: 'story', by: 'op', title: 'A story', score: 9, descendants: 9, time: now - 900, kids: [2, 3, 4], url: 'https://example.com' } };
  for (let id = 2; id <= 10; id++) items[id] = { id, type: 'comment', by: `p${id}`, parent: id < 5 ? 1 : id - 3, time: now - 800 + id * 10, text: `Comment number ${id} says this.`, ...(id < 8 ? { kids: [id + 3] } : {}) };
  const bed = await testbed(items);
  t.after(bed.stop);
  await until('the floor', async () => Object.keys(await bed.plays()).length === 9);
  const asks = [9, 7, 8];                                  // (each its table's second or last: the last anyone would get to otherwise)
  const r = await bed.want({ story: 1, next: [...asks, 9_999, 'x'] });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { queued: 3 }, 'only what is on the floor');
  await new Promise((ok) => setTimeout(ok, 600));          // (a burst of asks is planned once, a moment later)
  const got: number[] = [];
  while (got.length < 4) got.push((await until('a job', () => bed.claim())).job.id);
  assert.deepEqual(got.slice(0, 3), asks);
  assert.equal(got[3], 2, 'then the first words of the tables, as ever');
  // (a table, from a turn on: how somebody sitting at it asks)
  assert.equal((await bed.want({ story: 1, table: 0, from: 1 })).status, 200);
  assert.equal(bed.fell(), null);
});
