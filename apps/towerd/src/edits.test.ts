// What a listener finds of a comment that was edited after it was voiced, over a restart and while the server runs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { rev, testbed, until } from './testbed.ts';

// one story, three comments
const now = Math.floor(Date.now() / 1000);
const items: Record<number, Record<string, unknown>> = {
  1: { id: 1, type: 'story', by: 'op', title: 'A story', score: 9, descendants: 3, time: now - 900, kids: [2, 3, 4], url: 'https://example.com' },
  2: { id: 2, type: 'comment', by: 'ann', parent: 1, time: now - 800, text: 'What I meant, now that I have had a coffee.' },
  3: { id: 3, type: 'comment', by: 'bob', parent: 1, time: now - 700, text: 'It ships in March.' },
  4: { id: 4, type: 'comment', by: 'cat', parent: 1, time: now - 600, text: 'A long one, still being voiced as we speak.' },
};
// the audio already here: `n` clips of a comment as it once read, pieces first, as a runner sends them
const how = { emotion: 'stern', stance: 'correct', intensity: 0.8, cues: ['frustrated'] };
const voicedIn = (dir: string, log: string[]) => (id: number, by: string, text: string, n: number, whole = true) => {
  const at = `c/${id}.${rev(text)}`, live = join(dir, 'live');
  mkdirSync(join(live, 'c'), { recursive: true });
  const side = (k: number) => ({ id, rev: rev(text), by, ...how, dur: k * 5, of: n, clips: Array.from({ length: k }, (_, i) => ({ u: `${at}.${i}.ogg`, d: 5, who: by, t: 'words' })) });
  for (let k = 0; k < n; k++) {
    writeFileSync(join(live, `${at}.${k}.ogg`), 'OggS' + 'x'.repeat(80));
    writeFileSync(join(live, `${at}.p${k + 1}.json`), JSON.stringify({ ...side(k + 1), partial: true }));
    log.push(JSON.stringify({ id, by, path: `${at}.p${k + 1}.json`, dur: (k + 1) * 5, partial: true, of: n, voices: [by], e: how.emotion, i: how.intensity }));
  }
  if (whole) { writeFileSync(join(live, `${at}.json`), JSON.stringify(side(n))); log.push(JSON.stringify({ id, by, path: `${at}.json`, dur: n * 5, of: n, voices: [by], e: how.emotion, i: how.intensity })); }
  return at;
};

test('an edited comment keeps its whole old voice until it is voiced again, as it was performed, and the model is not asked twice', async (t) => {
  let old2 = '', now3 = '';
  const bed = await testbed(items, (dir) => {
    const log: string[] = [], voiced = voicedIn(dir, log);
    old2 = voiced(2, 'ann', 'What I meant before the coffee.', 3);                      // edited while the server was down
    now3 = voiced(3, 'bob', items[3].text as string, 2);                                 // as it reads now
    voiced(4, 'cat', items[4].text as string, 2, false);                                 // two pieces so far
    writeFileSync(join(dir, 'voiced.jsonl'), log.join('\n') + '\n');
  });
  t.after(bed.stop);
  /** the next job for comment `id`, others given back */
  const job = (id: number) => until(`a job for ${id}`, async () => {
    const j = await bed.claim();
    if (j?.job?.id === id) return j;
    if (j?.lease) await bed.done(j.lease);
  });

  const at = await until('the floor', async () => { const x = await bed.plays(); return x[3] && x; });
  assert.equal(at[2], `${old2}.json`, 'the whole of what they had said, not the first clip of it');
  assert.equal(at[3], `${now3}.json`);
  assert.match(at[4] ?? '', /\.p2\.json$/, 'one still being voiced plays as far as it goes');

  // voiced again, as it was performed
  const again = await job(2);
  assert.equal(again.job.rev, rev(items[2].text as string));
  assert.deepEqual(again.tags, { e: how.emotion, s: how.stance, i: how.intensity, c: how.cues });

  // edited while the server runs, one of them half voiced
  items[3] = { ...items[3], text: 'It ships in April. Edit: they moved it.' };
  items[4] = { ...items[4], text: 'A shorter one.' };
  bed.changed([3, 4]);
  const third = await job(3);
  assert.equal(third.job.rev, rev(items[3].text as string), 'the new words are voiced without a restart');
  assert.deepEqual(third.tags, { e: how.emotion, s: how.stance, i: how.intensity, c: how.cues });
  const then = await until('the floor after the edits', async () => { const x = await bed.plays(); return !x[4] && x; });
  assert.equal(then[3], `${now3}.json`, 'its old voice plays until the new one lands');
  assert.equal(then[4], undefined, 'the rest of the half-voiced one is never coming: nobody is sent to wait for it');
  const model = await until('the model asked about words nobody has performed yet', async () => /A shorter one/.test(bed.model()) && bed.model());
  assert.doesNotMatch(model, /coffee|ships in/, 'and about neither of the others again');
  assert.equal(bed.fell(), null);
});
