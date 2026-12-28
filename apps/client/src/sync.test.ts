// What the page does when a signal goes just after the asking: such a request isn't refused, it's never answered at all.
import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { LiveSync } from './sync.ts';

/** what the server has, and what gets no answer */
const files: Record<string, unknown> = {}, slow = new Map<string, Promise<unknown>>(); let gone: RegExp | null = null, asked: string[] = [];
globalThis.fetch = ((url: string, how?: RequestInit) => {
  asked.push(url);
  if (slow.has(url)) return slow.get(url)!.then(() => Response.json(files[url]));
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
  sync.watch(7, (f) => floors.push(f.rev), 1);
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

test('a floor as it was, slower to come than the floor as it is, doesn\'t take the room back', { timeout: 20_000 }, async () => {
  const sync = new LiveSync('/live/'), floors: number[] = []; let come!: () => void;
  now(1, 1); await sync.start(); sync.watch(7, (f) => floors.push(f.rev), 1);
  slow.set('/live/f/7/2.json', new Promise<void>((r) => { come = r; }));
  asked = []; now(2, 2); await till('it changed, and is asked for', () => asked.includes('/live/f/7/2.json'));
  now(3, 3); await till('it changed again, and that comes at once', () => floors.includes(3));
  come(); await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(floors, [3]);
  now(4, 4); await till('and it goes on from there', () => floors.includes(4)); assert.deepEqual(floors, [3, 4]);
});

test('a floor you\'ve left, still on its way, isn\'t taken for the one you\'re on; nor told twice, if you\'re back', { timeout: 20_000 }, async () => {
  const sync = new LiveSync('/live/'), told: string[] = []; let come!: () => void;
  now(1, 1); await sync.start(); sync.watch(7, (f) => told.push(`first ${f.rev}`), 1);
  slow.set('/live/f/7/2.json', new Promise<void>((r) => { come = r; }));
  asked = []; now(2, 2); await till('it changed, and is asked for', () => asked.includes('/live/f/7/2.json'));
  sync.unwatch(7); sync.watch(7, (f) => told.push(`again ${f.rev}`), 2);
  come(); await new Promise((r) => setTimeout(r, 50)); assert.deepEqual(told, []);
  now(3, 3); await till('the next change is for whoever is there', () => told.length > 0); assert.deepEqual(told, ['again 3']);
});

test('what changed while a floor was on its way to you comes with the next thing that happens, wherever that is', { timeout: 20_000 }, async () => {
  const sync = new LiveSync('/live/'), heads: number[] = [], floors: number[] = []; let come!: () => void;
  sync.onHead = (h) => heads.push(h.epoch); now(1, 1); await sync.start();
  slow.set('/live/f/7/1.json', new Promise<void>((r) => { come = r; }));
  const coming = sync.floor(7); now(2, 2); await till('it changes meanwhile', () => heads.includes(2)); come();
  const floor = (await coming)!; assert.equal(floor.rev, 1);
  sync.watch(7, (f) => floors.push(f.rev), floor.rev);
  now(3, 2); await till('something happens on another', () => floors.length > 0); assert.deepEqual(floors, [2]);
  now(4, 2); await till('and again', () => heads.includes(4)); assert.deepEqual(floors, [2], 'once');
});

test('behind another tab it asks every ten seconds, by the clock: a browser gives a silent one its seconds once a minute, and then that\'s when it asks', { timeout: 20_000 }, async (t) => {
  let ms = 0; t.mock.method(performance, 'now', () => ms); const page = document as unknown as { hidden: boolean };
  const sync = new LiveSync('/live/'); now(1, 1); await sync.start(); page.hidden = true;
  const asks = async (ticks: number, every: number) => { const was = asked.length; for (let k = 0; k < ticks; k++) { ms += every; mock.timers.tick(1000); await new Promise((r) => setTimeout(r)); } return asked.slice(was).filter((u) => u.endsWith('head.json')).length; };
  // (the tests before this one have left a page each, asking as this one does)
  const pages = await asks(1, 60_000);
  assert.ok(pages >= 1, 'a minute gone, and it asks');
  assert.equal(await asks(30, 1000), 3 * pages); assert.equal(await asks(5, 60_000), 5 * pages);
  page.hidden = false;
});
