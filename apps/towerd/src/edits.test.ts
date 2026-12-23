// towerd itself, run against a stand-in for HN and a stand-in for the model: what a listener finds of a comment that was
// edited after it was voiced, over a restart and while the server runs. Nothing here reaches the network.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'towerd-')), live = join(dir, 'live');
const rev = (text: string) => createHash('sha1').update('v3:' + text).digest('hex').slice(0, 8);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async <T>(what: string, f: () => Promise<T | undefined | false>, ms = 20_000): Promise<T> => {
  for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(150)) { const x = await f().catch(() => undefined); if (x) return x; }
  throw new Error('never: ' + what);
};
const free = () => new Promise<number>((ok) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address() as { port: number }; s.close(() => ok(port)); }); });

// a small HN: one story, three comments
const now = Math.floor(Date.now() / 1000);
const items: Record<number, Record<string, unknown>> = {
  1: { id: 1, type: 'story', by: 'op', title: 'A story', score: 9, descendants: 3, time: now - 900, kids: [2, 3, 4], url: 'https://example.com' },
  2: { id: 2, type: 'comment', by: 'ann', parent: 1, time: now - 800, text: 'What I meant, now that I have had a coffee.' },
  3: { id: 3, type: 'comment', by: 'bob', parent: 1, time: now - 700, text: 'It ships in March.' },
  4: { id: 4, type: 'comment', by: 'cat', parent: 1, time: now - 600, text: 'A long one, still being voiced as we speak.' },
};
let updates: number[] = [];
const hn = createServer((req, res) => {
  const p = req.url!.replace(/\.json.*/, '').slice(1), id = Number(p.split('/')[1]);
  res.end(JSON.stringify(p === 'topstories' ? [1] : p === 'maxitem' ? 4 : p === 'updates' ? { items: updates } : items[id] ?? null));
});

// the audio already here: `n` clips of a comment as it once read, pieces first, as a runner sends them
const log: string[] = [], how = { emotion: 'stern', stance: 'correct', intensity: 0.8, cues: ['frustrated'] };
function voiced(id: number, by: string, text: string, n: number, whole = true) {
  const at = `c/${id}.${rev(text)}`;
  mkdirSync(join(live, 'c'), { recursive: true });
  const side = (k: number) => ({ id, rev: rev(text), by, ...how, dur: k * 5, of: n, clips: Array.from({ length: k }, (_, i) => ({ u: `${at}.${i}.ogg`, d: 5, who: by, t: 'words' })) });
  for (let k = 0; k < n; k++) {
    writeFileSync(join(live, `${at}.${k}.ogg`), 'OggS' + 'x'.repeat(80));
    writeFileSync(join(live, `${at}.p${k + 1}.json`), JSON.stringify({ ...side(k + 1), partial: true }));
    log.push(JSON.stringify({ id, by, path: `${at}.p${k + 1}.json`, dur: (k + 1) * 5, partial: true, of: n, voices: [by], e: how.emotion, i: how.intensity }));
  }
  if (whole) { writeFileSync(join(live, `${at}.json`), JSON.stringify(side(n))); log.push(JSON.stringify({ id, by, path: `${at}.json`, dur: n * 5, of: n, voices: [by], e: how.emotion, i: how.intensity })); }
  return at;
}

let kill = () => {};
after(() => { kill(); hn.close(); rmSync(dir, { recursive: true, force: true }); });

test('an edited comment keeps its whole old voice until it is voiced again, as it was performed, and the model is not asked twice', async () => {
  const [port, voice, hnPort] = [await free(), await free(), await free()];
  await new Promise<void>((ok) => { hn.listen(hnPort, '127.0.0.1', ok); });
  const old2 = voiced(2, 'ann', 'What I meant before the coffee.', 3);                 // edited while the server was down
  const now3 = voiced(3, 'bob', items[3].text as string, 2);                            // as it reads now
  voiced(4, 'cat', items[4].text as string, 2, false);                                  // two pieces so far
  writeFileSync(join(dir, 'voiced.jsonl'), log.join('\n') + '\n');
  // the model, and who asked it about what
  const asked = join(dir, 'asked.jsonl'), sdk = join(dir, 'sdk.mjs'), hook = join(dir, 'hook.mjs');
  writeFileSync(sdk, `import { appendFileSync } from 'node:fs';
export default class { messages = { create: async (m) => { appendFileSync(${JSON.stringify(asked)}, JSON.stringify(m.messages[0].content) + '\\n'); return { content: [{ type: 'text', text: '{}' }] }; } }; }`);
  writeFileSync(hook, `import { registerHooks } from 'node:module';
registerHooks({ resolve: (s, c, next) => (s === '@anthropic-ai/sdk' ? { url: ${JSON.stringify('file://' + sdk)}, shortCircuit: true } : next(s, c)) });`);
  const p = spawn(process.execPath, ['--import', hook, join(import.meta.dirname, 'main.ts')], {
    env: { PATH: process.env.PATH, HOME: dir, VAR: dir, STATIC: dir, HN_API: `http://127.0.0.1:${hnPort}`, PORT: String(port), VOICE_PORT: String(voice), VOICE_AHEAD: 'all', DISK_FREE_MIN_PCT: '0.01', ANTHROPIC_API_KEY: 'stand-in' },
    stdio: ['ignore', 'ignore', 'pipe'] });
  let said = ''; p.stderr.on('data', (d) => { said += d; });
  kill = () => p.kill('SIGKILL');

  const plays = async () => {
    const get = async (rel: string) => (await fetch(`http://127.0.0.1:${port}/live/${rel}`)).json() as Promise<any>;
    const head = await get('head.json'), f = await get(`f/1/${head.floors[1]}.json`);
    return Object.fromEntries(f.tables.flatMap((t: any) => t.turns.map((u: any) => [u.id, u.v?.[0]]))) as Record<number, string | undefined>;
  };
  const claim = async () => {
    const r = await fetch(`http://127.0.0.1:${voice}/voice/claim`, { method: 'POST', body: JSON.stringify({ runner: 'test', node: 'here', cpus: 1, threads: 1 }) });
    return r.status === 200 ? (await r.json()) as { again?: boolean; lease: string; job: { id: number; rev: string }; tags: unknown; resume: { clips: unknown[] } | null } : undefined;
  };
  /** the next job for comment `id`, others given back */
  const job = (id: number) => until(`a job for ${id}`, async () => {
    const j = await claim();
    if (j?.job?.id === id) return j;
    if (j?.lease) await fetch(`http://127.0.0.1:${voice}/voice/done`, { method: 'POST', body: JSON.stringify({ lease: j.lease, opened: true }) });
  });

  const at = await until('the floor', async () => { const x = await plays(); return x[3] && x; });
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
  updates = [3, 4];
  const third = await job(3);
  assert.equal(third.job.rev, rev(items[3].text as string), 'the new words are voiced without a restart');
  assert.deepEqual(third.tags, { e: how.emotion, s: how.stance, i: how.intensity, c: how.cues });
  const then = await until('the floor after the edits', async () => { const x = await plays(); return !x[4] && x; });
  assert.equal(then[3], `${now3}.json`, 'its old voice plays until the new one lands');
  assert.equal(then[4], undefined, 'the rest of the half-voiced one is never coming: nobody is sent to wait for it');
  const model = await until('the model asked about words nobody has performed yet', async () => existsSync(asked) && /A shorter one/.test(readFileSync(asked, 'utf8')) && readFileSync(asked, 'utf8'));
  assert.doesNotMatch(model, /coffee|ships in/, 'and about neither of the others again');
  assert.equal(p.exitCode, null, said);
});
