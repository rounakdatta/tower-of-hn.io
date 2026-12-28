// Live sync: everything the client knows comes from cached static files.
//   head.json (2 s) -> tower order, titles, activity, floor revisions, epoch
//   e/<n>.json      -> what changed (new turns pulse the beacon, voiced turns become playable)
//   f/<id>/<rev>    -> a floor's tables, play order, seats, voices, voiced clips
//   c/<id>.<rev>    -> a comment's sidecar: text, emotion, clips with loudness and mouth tracks
import { get } from './util.ts';

/** ?play=a,b: playing behaviours for this page, over the server's (see LiveSync.play) */
const PLAY = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('play')?.split(',').map((x) => x.trim()).filter(Boolean) ?? null;

/** voiced: [sidecar path, seconds, emotion, intensity 0..1] (older servers: just the first two) */
/** at: when it was written, seconds after the story went up (FLOOR_TIMELINE; older servers: absent) */
export interface Turn { id: number; by: string; depth: number; replyTo?: number; gapMs: number; voice: number; v?: [string, number, string?, number?]; at?: number }
/** gist: the first words of the comment that started it (older servers: absent) */
export interface Table { root: number; turns: Turn[]; seated: string[]; standing: string[]; gist?: string }
/** story.time: when it went up (unix s; older servers: absent) */
export interface Floor { story: { id: number; title: string; url?: string; by?: string; score: number; comments: number; time?: number }; rev: number; epoch: number; tables: Table[] }
export interface Head {
  epoch: number; at: number; tower: number[]; floors: Record<number, number>;
  stories: Record<number, [string, number, number, string, string]>; act: Record<number, number>;
  /** different people talking on each floor (older servers: absent) */
  people?: Record<number, number>;
  /** comments listeners are waiting on that aren't voiced yet: a busy evening (older servers: absent) */
  load?: number;
  /** how heated each floor is, 0..1 (older servers: absent) */
  heat?: Record<number, number>;
  /** how the room plays, switched on the server (towerd CLIENT_FLAGS; absent: as it always has): stream, cue, quick */
  play?: string[];
}
export interface Delta {
  epoch: number; tower?: number[]; turns?: { story: number; table: number; at: number; turn: Turn }[]; voiced?: { id: number; v: [string, number, string?, number?] }[]; gone?: number[];
  floors?: Record<number, number>;
  /** audio-only revisions of a floor: apply to revision `from` to get `to` (no refetch) */
  patches?: { s: number; from: number; to: number; v: [number, [string, number, string?, number?] | null][] }[];
}
export interface Clip { u: string; d: number; t: string; who: string; env: number[]; /** what the mouth is doing, sound by sound (say.ts); absent from clips voiced before it was kept */ say?: string }
export interface Sidecar { id: number; by: string; emotion: string; stance: string; intensity?: number; cues?: string[]; dur: number; clips: Clip[]; links: { url: string; domain: string; text: string }[]; code: string[]; /** still being voiced: more clips will follow at a new path */ partial?: boolean; of?: number }

export class LiveSync {
  head: Head | null = null;
  private floorCache = new Map<string, Floor>();
  private sideCache = new Map<string, Promise<Sidecar>>();
  private watchers = new Map<number, (f: Floor) => void>();
  onHead: (h: Head, prev: Head | null) => void = () => {};
  onDelta: (d: Delta) => void = () => {};
  /** it has stopped answering, or it's back */
  onLink: (up: boolean) => void = () => {};
  /** on the tower, not in a room: polling can be half as often */
  relaxed = false;
  /** seated at a table: its conversation plays on with the screen off, so it keeps the quick pace */
  listening = false;
  /** voices land on the floor you're on when they're asked for. False once one was waited for in vain (nobody's voicing, or
   *  too many are asking), until any lands there, or you sit down somewhere: nobody sits through that wait twice (pace.ts: goOn) */
  coming = true;
  base: string;

  constructor(base: string) { this.base = base; }

  async start() {
    await this.poll();
    // every 2 s on a floor (someone may walk in with a new comment) and at a table, even with the screen off (lines
    // still being voiced reach a table only through these polls), every 1 s with the `fast` play flag (behind a CDN,
    // which answers these polls itself and is up to ~1 s behind the server: this wins that second back, at no cost to
    // the server); every 4 s on the tower (a window lighting a moment later is the same window); every 10 s from a
    // background tab that isn't playing (often left open for hours)
    let quiet = 0, asked = performance.now();
    setInterval(() => {
      const room = this.play('fast') ? 1 : 2, due = this.listening ? room : document.hidden ? 10 : this.relaxed ? 4 : room;
      // (a browser lets a silent tab in the background have its seconds once a minute: ten of those were ten minutes)
      if (++quiet < due && performance.now() - asked < due * 1000) return;
      quiet = 0; asked = performance.now();
      this.poll().catch(() => {});
    }, 1000);
    document.addEventListener('visibilitychange', () => { quiet = 0; if (!document.hidden) this.poll().catch(() => {}); });
  }

  /** watched floors whose newest version didn't come: asked for again with the next thing that changes anywhere */
  private behind = new Set<number>();
  /** how often a floor has been asked for; and, for each watched, which of those asks the one it has now came from */
  private asks = 0;
  private had = new Map<number, number>();
  private polling = false;
  /** since when it hasn't answered (ms, the page's clock; 0: it did, last time), and whether that's been said */
  private silent = 0;
  private down = false;
  private async poll() {
    if (this.polling) return;                              // a slow network: never two polls racing over one head
    this.polling = true;
    try {
      await this.step();
      this.silent = 0; if (this.down) this.onLink(!(this.down = false));
    } catch (e) {
      // (not at the first miss: a train goes under a bridge, and the server is gone for a moment at every release)
      this.silent ||= performance.now(); if (!this.down && performance.now() - this.silent > 7000) this.onLink(!(this.down = true));
      throw e;
    } finally { this.polling = false; }
  }
  private async step() {
    const h: Head = await (await get(this.base + 'head.json', 12, { cache: 'no-cache' })).json();
    const prev = this.head;
    if (prev && h.epoch === prev.epoch) return;
    // what changed, in order. A floor is ~17 KB even compressed and revises every few seconds while its comments
    // are being voiced; most of those revisions are audio only, and arrive here as a few bytes of patch
    const gap = prev ? h.epoch - prev.epoch : 0;
    const deltas: (Delta | null)[] = prev && gap > 0 && gap <= 20
      ? await Promise.all(Array.from({ length: gap }, (_, k) => get(this.base + `e/${prev.epoch + 1 + k}.json`, 12)
        .then((r) => (r.ok ? r.json().catch(() => null) : null), () => null)))
      : [];
    this.head = h;
    for (const d of deltas) if (d) { if (d.patches?.some((p) => this.watchers.has(p.s))) this.coming = true; this.onDelta(d); }
    this.onHead(h, prev);
    for (const [sid, cb] of this.watchers) {
      const rev = h.floors[sid], again = this.behind.delete(sid);
      if (!rev || (prev && prev.floors[sid] === rev && !again)) continue;
      const patched = prev && gap > 0 && gap <= 20 ? this.patched(sid, prev.floors[sid], rev, deltas, h) : null, ask = ++this.asks;
      // (asked for before the one you have, and slower to come: the room went back to how it was. Or you've gone since: it was
      // taken for the floor you had gone to)
      const has = (f: Floor) => { if (this.watchers.get(sid) !== cb || ask < (this.had.get(sid) ?? 0)) return; this.had.set(sid, ask); cb(f); };
      if (patched) has(patched);
      else this.floor(sid).then((f) => { if (f) has(f); else this.behind.add(sid); });
    }
  }

  /** Floor `sid` at revision `to`, made from the one we hold if every change since was audio only (else null). */
  private patched(sid: number, from: number | undefined, to: number, deltas: (Delta | null)[], h: Head): Floor | null {
    let f = from ? this.floorCache.get(`${sid}/${from}`) : undefined;
    if (!f) return null;
    for (const d of deltas) {
      if (!d) return null;                                 // a gap: we can't know what changed
      if (d.floors?.[sid] === undefined) continue;
      const p = d.patches?.find((x) => x.s === sid && x.from === f!.rev);
      if (!p) return null;                                 // turns came, went or moved: fetch it whole
      const v = new Map(p.v);
      f = { ...f, rev: p.to, tables: f.tables.map((t) => (t.turns.some((u) => v.has(u.id))
        ? { ...t, turns: t.turns.map((u) => { if (!v.has(u.id)) return u; const x = v.get(u.id); const w = { ...u }; if (x) w.v = x; else delete w.v; return w; }) }
        : t)) };
      this.keep(`${sid}/${p.to}`, f);
    }
    if (f.rev !== to) return null;
    // the title, points and count move without the tables changing: take them from the head
    const s = h.stories[sid];
    if (s) { f = { ...f, story: { ...f.story, title: s[0] || f.story.title, score: s[1], comments: s[2] } }; this.keep(`${sid}/${to}`, f); }
    return f;
  }

  /** a floor as it is now (null: it doesn't come) */
  async floor(sid: number): Promise<Floor | null> {
    const rev = this.head?.floors[sid];
    if (!rev) return null;
    const key = `${sid}/${rev}`;
    const hit = this.floorCache.get(key);
    if (hit) return hit;
    const f: Floor | null = await get(this.base + `f/${key}.json`, 20).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (f) this.keep(key, f);
    return f;
  }
  private keep(key: string, f: Floor) {
    this.floorCache.set(key, f);
    if (this.floorCache.size > 40) this.floorCache.delete(this.floorCache.keys().next().value!);   // old revisions
  }

  /** Be told of floor `sid` as it changes, from the version you have (`rev`) on: it may have changed while that was on its way,
   *  and nobody was told till it changed again */
  watch(sid: number, cb: (f: Floor) => void, rev: number) { this.watchers.set(sid, cb); this.coming = true; if (this.head?.floors[sid] !== rev) this.behind.add(sid); }
  unwatch(sid: number) { this.watchers.delete(sid); this.had.delete(sid); }

  sidecar(path: string): Promise<Sidecar> {
    let p = this.sideCache.get(path);
    if (!p) {
      p = get(this.base + path, 12).then((r) => { if (!r.ok) throw new Error(path); return r.json(); });
      p.catch(() => this.sideCache.delete(path));
      this.sideCache.set(path, p);
      if (this.sideCache.size > 800) this.sideCache.delete(this.sideCache.keys().next().value!);   // an evening's listening stays small
    }
    return p;
  }

  url(path: string) { return this.base + path; }

  /** A playing behaviour the server switched on (head.play), or ?play=a,b on the page (?play= alone: none), which wins:
   *  the same server can be heard both ways, side by side. */
  play(flag: string) { return (PLAY ?? this.head?.play ?? []).includes(flag); }

  private ask(body: object) { return fetch(this.base.replace(/live\/$/, 'want'), { method: 'POST', body: JSON.stringify(body) }).then((r) => r.ok, () => false); }
  /** Ask for a table's voicing from a turn on. False when refused (starting up, too many asks) or unreachable. */
  want(story: number, table: number, from = 0) { return this.ask({ story, table, from }); }
  /** Ask for these comments' voices, in the order they'll be said (wherever on the floor their tables are), and no more for
   *  the ones already `passed`. */
  wantNext(story: number, next: number[], passed: number[]) { return this.ask({ story, next, ...(passed.length ? { passed } : {}) }); }
  /** Ahead of anyone sitting: the first words of a floor's best tables. 1 = it's in focus, 2 = we're on it. */
  warm(story: number, level: 1 | 2) { void this.ask({ story, warm: level }); }
}
