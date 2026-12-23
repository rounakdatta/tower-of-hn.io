// towerd itself, run against a stand-in for HN and a stand-in for the model: what a listener finds, and what a voice runner
// is given. Nothing here reaches the network. Test-only.
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const rev = (text: string) => createHash('sha1').update('v3:' + text).digest('hex').slice(0, 8);
export const until = async <T>(what: string, f: () => Promise<T | undefined | false>, ms = 20_000): Promise<T> => {
  for (const t0 = Date.now(); Date.now() - t0 < ms; await new Promise((r) => setTimeout(r, 150))) { const x = await f().catch(() => undefined); if (x) return x; }
  throw new Error('never: ' + what);
};
const free = () => new Promise<number>((ok) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address() as { port: number }; s.close(() => ok(port)); }); });

export interface Job { again?: boolean; lease: string; job: { id: number; rev: string }; tags: unknown; resume: { clips: unknown[] } | null }
/** `items`: a small HN (item 1 is its one story), read afresh each time it's asked. `before`: what's on the disk already. */
export async function testbed(items: Record<number, Record<string, unknown>>, before: (dir: string) => void = () => {}) {
  const dir = mkdtempSync(join(tmpdir(), 'towerd-')), [port, voice, hnPort] = [await free(), await free(), await free()];
  let updates: number[] = [];
  const hn = createServer((req, res) => {
    const p = req.url!.replace(/\.json.*/, '').slice(1), id = Number(p.split('/')[1]);
    res.end(JSON.stringify(p === 'topstories' ? [1] : p === 'maxitem' ? Math.max(...Object.keys(items).map(Number)) : p === 'updates' ? { items: updates } : items[id] ?? null));
  });
  await new Promise<void>((ok) => { hn.listen(hnPort, '127.0.0.1', ok); });
  before(dir);
  // the model, and what it was asked
  const asked = join(dir, 'asked.jsonl'), sdk = join(dir, 'sdk.mjs'), hook = join(dir, 'hook.mjs');
  writeFileSync(sdk, `import { appendFileSync } from 'node:fs';
export default class { messages = { create: async (m) => { appendFileSync(${JSON.stringify(asked)}, JSON.stringify(m.messages[0].content) + '\\n'); return { content: [{ type: 'text', text: '{}' }] }; } }; }`);
  writeFileSync(hook, `import { registerHooks } from 'node:module';
registerHooks({ resolve: (s, c, next) => (s === '@anthropic-ai/sdk' ? { url: ${JSON.stringify('file://' + sdk)}, shortCircuit: true } : next(s, c)) });`);
  const p = spawn(process.execPath, ['--import', hook, join(import.meta.dirname, 'main.ts')], {
    env: { PATH: process.env.PATH, HOME: dir, VAR: dir, STATIC: dir, HN_API: `http://127.0.0.1:${hnPort}`, PORT: String(port), VOICE_PORT: String(voice), VOICE_AHEAD: 'all', DISK_FREE_MIN_PCT: '0.01', ANTHROPIC_API_KEY: 'stand-in' },
    stdio: ['ignore', 'ignore', 'pipe'] });
  let said = ''; p.stderr.on('data', (d) => { said += d; });
  const post = (to: number, path: string, body: object, headers = {}) => fetch(`http://127.0.0.1:${to}${path}`, { method: 'POST', body: JSON.stringify(body), headers });
  const claim = async () => { const r = await post(voice, '/voice/claim', { runner: 'test', node: 'here', cpus: 1, threads: 1 }); return r.status === 200 ? (await r.json()) as Job : undefined; };
  return {
    /** the voice each comment on the floor has (the path of its sidecar) */
    plays: async () => {
      const get = async (rel: string) => (await fetch(`http://127.0.0.1:${port}/live/${rel}`)).json() as Promise<any>;
      const head = await get('head.json'), f = await get(`f/1/${head.floors[1]}.json`);
      return Object.fromEntries(f.tables.flatMap((t: any) => t.turns.map((u: any) => [u.id, u.v?.[0]]))) as Record<number, string | undefined>;
    },
    /** (`from`: whose address the proxy says it came from) */
    want: (body: object, from = '10.0.0.1') => post(port, '/want', body, { 'x-real-ip': from }),
    claim,
    /** the next `n` comments a runner is given to voice */
    jobs: async (n: number) => { const ids: number[] = []; while (ids.length < n) ids.push((await until('a job', claim)).job.id); return ids; },
    done: (lease: string) => post(voice, '/voice/done', { lease, opened: true }),
    /** HN says these changed */
    changed: (ids: number[]) => { updates = ids; },
    model: () => (existsSync(asked) ? readFileSync(asked, 'utf8') : ''),
    /** still running? (what it said, if not) */
    fell: () => (p.exitCode === null ? null : said),
    stop: () => { p.kill('SIGKILL'); hn.close(); rmSync(dir, { recursive: true, force: true }); },
  };
}
