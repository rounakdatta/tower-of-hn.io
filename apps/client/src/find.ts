// Finding something on a floor, and choosing how much of it to hear (a building's: the magnifier in the title bar, or /). One
// small sheet under the bar: a field to look for a word or a person in, and, while that's empty, what there is to hear:
// everyone, the top comments, the heated moments, with how long each takes. The words are looked for by the server, which
// has them all; the names, here.
//
// It asks and the host acts: the host owns the narration, the camera and who is being heard.
import { count, esc, get } from './util.ts';
import { forHow } from './sift.ts';

export interface Choice { key: string; name: string; note?: string; ids: number[]; secs: number }
export interface FindHost {
  story: () => number;
  /** what there is to hear here, everyone first; and which of them is being heard ('' for something else) */
  choices: () => Choice[]; hearing: () => string;
  /** everybody who has said anything on this floor, and how many times */
  people: () => { name: string; said: number }[];
  /** a comment on this floor: whose it is, how far in ("2 h 10 min in"), and how long it takes to hear (s). Null: it isn't here (yet) */
  about: (id: number) => { by: string; when: string; secs: number } | null;
  hear: (c: Choice) => void; everyone: () => void; person: (name: string) => void; go: (id: number) => void;
}
/** what the server found: each comment's id and the words round what was looked for; and how many it has in all */
interface Found { hits: [number, string][]; all: number }

/** the words of `q` in `text`, marked */
export function marked(text: string, q: string) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean).sort((a, b) => b.length - a.length), low = text.toLowerCase();
  let out = '', at = 0;
  // (lower case can be longer than what it's of, in a language or two: nothing is marked then, rather than the wrong letters)
  while (at < text.length && low.length === text.length) {
    let next = -1, len = 0;
    for (const w of words) { const i = low.indexOf(w, at); if (i >= 0 && (next < 0 || i < next)) { next = i; len = w.length; } }
    if (next < 0) break;
    out += `${esc(text.slice(at, next))}<b>${esc(text.slice(next, next + len))}</b>`; at = next + len;
  }
  return out + esc(text.slice(at));
}

export class Find {
  readonly el = document.createElement('div');
  private field: HTMLInputElement; private list: HTMLElement; private said: HTMLElement;
  private q = ''; private asked = 0; private timer = 0;
  private from: Element | null = null;
  private rows: { key: string; go: () => void }[] = [];
  private host: FindHost; private button: HTMLElement;

  constructor(host: FindHost, button: HTMLElement) {
    this.host = host; this.button = button;
    const el = this.el;
    el.id = 'find'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Find a comment, or choose what to hear');
    el.tabIndex = -1;                                    // (a click on a bare part of it leaves the keyboard here)
    el.innerHTML = '<div class="top"><svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.5"/><path d="M10.4 10.4 14 14"/></svg>'
      + '<input type="search" placeholder="Find a word or a person" aria-label="Find a word or a person on this floor" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" maxlength="60">'
      + '<button class="x" type="button" aria-label="Close">×</button></div><div class="rows"></div><p class="said" role="status"></p>';
    this.field = el.querySelector('input')!; this.list = el.querySelector('.rows')!; this.said = el.querySelector('.said')!;
    (el.querySelector('.x') as HTMLElement).onclick = () => this.close();
    this.field.oninput = () => this.look();
    this.list.onclick = (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('.row'); if (b) this.pick(Number(b.dataset.n)); };
    el.onkeydown = (e) => {
      const all = [...this.list.querySelectorAll<HTMLElement>('.row')], at = all.indexOf(document.activeElement as HTMLElement);
      const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
      // (typing here never drives the room; Tab, and what the browser does with keys of its own, are left alone)
      if (e.key !== 'Tab') e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); this.close(); }
      else if (step) { e.preventDefault(); (at + step < 0 ? this.field : all[Math.min(all.length - 1, at + step)])?.focus(); }
      else if (e.key === 'Enter' && document.activeElement === this.field && this.q && all.length) { e.preventDefault(); this.pick(0); }
    };
    // (and wherever the keyboard is, no key is the room's while this is open: Esc puts it away, and left the floor instead. The line's
    // own keys, on its knob, are the line's)
    addEventListener('keydown', (e) => {
      const on = e.target as HTMLElement;
      if (!this.open || e.key === 'Tab' || el.contains(on) || (/^(Arrow|Home|End|Page)/.test(e.key) && on.matches?.('[role=slider]'))) return;
      e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); this.close(); }
    }, true);
    // (a press anywhere else puts it away, as it would a menu, and in the room that's all it does: nobody's off to a table for it)
    addEventListener('pointerdown', (e) => { if (this.open && !el.contains(e.target as Node) && !button.contains(e.target as Node)) { this.close(false); e.stopPropagation(); } }, true);
    document.body.append(el);
  }

  get open() { return this.el.classList.contains('show'); }
  show() {
    this.from = document.activeElement;
    this.field.value = ''; this.q = ''; this.choose();
    this.el.classList.add('show'); document.body.classList.add('finding'); this.button.setAttribute('aria-expanded', 'true');
    // (a finger isn't given a keyboard over half the screen before it has asked for one: what there is to hear comes first. Nor
    // is the first row ringed for it, as if that had been picked)
    (matchMedia('(hover: none)').matches ? this.el : this.field).focus({ preventScroll: true });
  }
  /** `back`: the keyboard goes on from where it was */
  close(back = true) {
    if (!this.open) return;
    this.asked++; clearTimeout(this.timer);
    this.el.classList.remove('show'); document.body.classList.remove('finding'); this.button.setAttribute('aria-expanded', 'false');
    if (back && this.from instanceof HTMLElement && this.from !== document.body && this.from.isConnected) this.from.focus({ preventScroll: true }); else (document.activeElement as HTMLElement | null)?.blur();
  }
  private pick(n: number) { const row = this.rows[n]; if (!row) return; this.close(false); row.go(); }

  /** `key`: which row it is, however often they're written */
  private write(rows: { key: string; html: string; go: () => void; on?: boolean }[], said = '') {
    const on = document.activeElement as HTMLElement, was = this.list.contains(on) ? this.rows[Number(on.dataset.n)]?.key : undefined;
    this.rows = rows;
    this.list.innerHTML = rows.map((r, n) => `<button class="row" type="button" data-n="${n}"${r.on === undefined ? '' : ` aria-pressed="${r.on}"`}>${r.html}</button>`).join('');
    this.said.textContent = said;
    // (whichever row the keyboard was on it's on still, or back in the field if that has gone: written again under it, the row
    // was taken away, and the next key was the room's)
    if (was !== undefined) (this.list.querySelectorAll<HTMLElement>('.row')[rows.findIndex((r) => r.key === was)] ?? this.field).focus();
  }
  /** nothing looked for: what there is to hear */
  private choose() {
    const on = this.host.hearing();
    this.write(this.host.choices().map((c) => ({
      key: c.key, html: `<span class="name">${esc(c.name)}</span><span class="long">${esc(forHow(c.secs))}</span>${c.note ? `<span class="note">${esc(c.note)}</span>` : ''}`,
      go: () => (c.key === 'all' ? this.host.everyone() : this.host.hear(c)), on: c.key === on,
    })));
  }
  private look() {
    const q = this.field.value.trim().replace(/\s+/g, ' ');
    if (q === this.q) return;
    this.q = q; this.asked++; clearTimeout(this.timer);
    if (!q) { this.choose(); return; }
    this.matches(null);
    if (q.length < 2) return;
    this.timer = window.setTimeout(() => {
      const me = ++this.asked;
      get(`/find/${this.host.story()}?q=${encodeURIComponent(q)}`, 12).then((r) => (r.ok ? r.json() as Promise<Found> : Promise.reject(new Error(String(r.status)))))
        .then((f) => { if (me === this.asked) this.matches(f); }, () => { if (me === this.asked) this.matches(null, true); });
    }, 280);
  }
  /** who and what matches (`found` null: the words are still being looked for, or can't be) */
  private matches(found: Found | null, failed = false) {
    const q = this.q, low = q.toLowerCase(), names = this.host.people().filter((p) => p.name.toLowerCase().includes(low));
    names.sort((a, b) => Number(b.name.toLowerCase().startsWith(low)) - Number(a.name.toLowerCase().startsWith(low)) || b.said - a.said || (a.name < b.name ? -1 : 1));
    const rows: Parameters<Find['write']>[0] = names.slice(0, 3).map((p) => ({ key: `by ${p.name}`, html: `<span class="name">${marked(p.name, q)}</span><span class="long">${count(p.said, 'comment')}</span>`, go: () => this.host.person(p.name) }));
    const here = (found?.hits ?? []).flatMap(([id, words]) => { const a = this.host.about(id); return a ? [{ id, words, ...a }] : []; });
    const secs = here.reduce((s, x) => s + x.secs, 0);
    if (here.length > 1) rows.push({ key: 'found', html: `<span class="name">Hear the ${found!.all > here.length ? `first ${here.length}` : here.length} that mention “${esc(q)}”</span><span class="long">${esc(forHow(secs))}</span>`, go: () => this.host.hear({ key: 'found', name: `“${q}”`, ids: here.map((x) => x.id), secs }) });
    for (const x of here) rows.push({ key: `${x.id}`, html: `<span class="name">${esc(x.by)}</span><span class="long">${esc(x.when)}</span><span class="words">${marked(x.words, q)}</span>`, go: () => this.host.go(x.id) });
    this.write(rows, found && !rows.length ? `Nobody on this floor has said “${q}”` : failed ? 'Couldn’t look through the comments just now' : found && !here.length ? 'No comment says it' : !found && q.length > 1 ? 'Looking…' : '');
  }
}
