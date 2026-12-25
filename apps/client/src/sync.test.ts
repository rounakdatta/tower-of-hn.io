// What the page does when a signal goes just after the asking: such a request isn't refused, it's never answered at all.
import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { LiveSync } from './sync.ts';

/** what the server has, and what gets no answer */
const files: Record<string, unknown> = {}; let gone: RegExp | null = null, asked: string[] = [];
globalThis.fetch = ((url: string, how?: RequestInit) => {
  asked.push(url);
  if (gone?.test(url)) return new Promise((_, no) => how?.signal?.addEventListener('abort', () => no(new Error('given up on'))));
  return Promise.resolve(url in files ? Response.json(files[url]) : new Response('', { status: 404 }));
}) as typeof fetch;
// (a page's seconds, two hundred times as fast)
AbortSignal.timeout = (ms) => { const c = new AbortController(); setTimeout(() => c.abort(), ms / 200); return c.signal; };
globalThis.document = { hidden: false, addEventListener() {} } as unknown as Document;
mock.timers.enable({ apis: ['setInterval'] });
const now = (epoch: number, rev: number) => { files['/live/head.json'] = { epoch, at: 0, tower: [7], floors: { 7: rev }, stories: {}, act: {} }; files[`/live/f/7/${rev}.json`] = { rev, tables: [] }; };
/** the page goes on asking, till it knows */
const till = async (what: string, there: () => boolean) => { for (let k = 0; !there(); k++) { assert.ok(k < 200, what); mock.timers.tick(1000); await new Promise((r) => setTimeout(r, 5)); } };

test('a change that\'s announced and never comes is given up on; and the floor you\'re on catches up with the next thing that happens', { timeout: 20_000 }, async () => {
  const sync = new LiveSync('/live/'), heads: number[] = [], floors: number[] = [];
  sync.onHead = (h) => heads.push(h.epoch); now(1, 1); await sync.start();
  sync.watch(7, (f) => floors.push(f.rev));
  gone = /\/[ef]\//; now(2, 2); await till('it goes on without knowing what changed', () => heads.includes(2));
  await till('the floor was asked for', () => asked.includes('/live/f/7/2.json')); await new Promise((r) => setTimeout(r, 200));
  assert.deepEqual(floors, [], 'the floor as it is now never came');
  gone = null; now(3, 2); await till('and it comes after all, though it hasn\'t changed since', () => floors.includes(2));
  now(4, 2); await till('something else happens', () => heads.includes(4)); assert.deepEqual(floors, [2], 'once');
});

test('a floor and a comment nobody answers for are said not to come, and can be asked for again', { timeout: 20_000 }, async () => {
  const sync = new LiveSync('/live/'); now(1, 1); await sync.start(); files['/live/c/5.1.json'] = { id: 5 };
  gone = /\/[fc]\//; assert.equal(await sync.floor(7), null); await assert.rejects(sync.sidecar('c/5.1.json'));
  gone = null; assert.equal((await sync.floor(7))?.rev, 1); assert.equal((await sync.sidecar('c/5.1.json')).id, 5);
});
