// The overlay: a thin DOM layer over the scene. Quiet by default; cinematic at a table.
import * as THREE from 'three/webgpu';
import { count, dedent, domainOf, esc, hn } from './util.ts';
import { lookOf } from './people.ts';
import type { TableSpot } from './interior.ts';
import type { Line } from './performer.ts';
import { MOOD, moodOf, tableMood, deliveryWord, rowOf, peopleOf } from './mood.ts';
import { Subtitles, type Caption } from './subtitles.ts';
import { across, type Box, type Face } from './caption.ts';

interface Sign { el: HTMLButtonElement; key: string; w: number; h: number; /** the frame it was last placed in */ shown: number; on: boolean; /** (a building) its counts as written, and where they're written */ counts?: string; nodes?: (Element | null)[]; /** its transform and opacity as written */ tf?: string; op?: string }

const $ = (id: string) => document.getElementById(id)!;

export class UI {
  private camera!: THREE.PerspectiveCamera;
  /** what floats over somebody's head (a link, the dots of a wait): over which (the middle of it), and how big it is (px) */
  private pinned: { el: HTMLElement; at: () => THREE.Vector3; w: number; h: number }[] = [];
  private waits = new THREE.Vector3();
  /** and where it is on the screen this frame (and any code that's up), for a caption to keep clear of */
  over: Box[] = [];
  private v = new THREE.Vector3();

  bind(camera: THREE.PerspectiveCamera) { this.camera = camera; }

  /** The splash is in the page from the first paint (no black screen while loading); this makes it a door. `tap`: they've
   *  knocked (a browser lets sound start only then). It opens when the tower is `there` to be seen: on a cold machine
   *  whoever knocked at once was let out into the dark for three seconds. */
  splash(tap: () => void, there: Promise<unknown>, onEnter: () => void, words: string) {
    const s = $('splash'), b = $('enter') as HTMLButtonElement;
    let up = false; there.then(() => { up = true; });
    s.classList.add('show');
    b.disabled = false; b.textContent = words;
    // the door alone while it's shut (no second wordmark or live line behind it); the sign ignites as it opens
    // once faded, it leaves the page (its live dot would otherwise pulse, unseen, all session)
    const go = () => { s.classList.remove('show'); s.classList.add('gone'); document.body.classList.remove('door'); setTimeout(() => { s.style.display = 'none'; }, 1300); onEnter(); };
    b.addEventListener('click', () => { tap(); if (up) go(); else { b.disabled = true; b.textContent = 'Waking the tower…'; there.then(go); } }, { once: true });
  }

  mode(m: 'tower' | 'floor' | 'table') {
    document.body.dataset.mode = m;
    if (m !== 'floor') { $('card').classList.remove('go'); this.titled = 0; }      // (sat down, or left: the floor's name with it)
    this.standing();
  }

  live(text: string, up = true) { $('live').textContent = text; $('live').classList.toggle('off', !up); }
  /** The floor's name, big, over the hall as you land. While it's up (the card's animation, index.html) no sign and no
   *  caption goes under it: the first words said used to be written straight through it. */
  card(kicker: string, title: string) {
    const c = $('card');
    c.innerHTML = `<div class="k">${esc(kicker)}</div><div class="t">${esc(title)}</div>`;
    c.classList.remove('go'); void c.offsetWidth; c.classList.add('go');      // (from its start)
    this.titled = performance.now() + 2600;
    this.standing();
  }
  /** Where the floor's name (until `titled`, in the page's own time, as its animation is: the scene's stands still in a tab
   *  that's hidden), a hint, a note and some code are, for signs and captions to keep clear of: measured as they come up, and again
   *  when the window or the screen changes under them. */
  private standing() {
    const c = $('card'), w = c.offsetWidth, h = c.offsetHeight;
    const up = (id: string, by: number) => { const e = $(id); return e.classList.contains('show') ? { x: e.offsetLeft - by, y: e.offsetTop - by, w: e.offsetWidth + by * 2, h: e.offsetHeight + by * 2 } : null; };
    this.title = { x: (innerWidth - w) / 2 - 14, y: innerHeight * 0.4 - h / 2 - 14, w: w + 28, h: h + 28 };
    this.note = up('toast', 4); this.panel = up('code', 10); this.person = up('profile', 8);
    // (a hint only where it's up under the title, on a phone or in a small window: elsewhere it's along the bottom)
    const words = document.createRange(); words.selectNodeContents($('hint'));
    const b = words.getBoundingClientRect();
    this.hinted = b.width && b.top < innerHeight / 3 ? { x: b.left, y: b.top, w: b.width, h: b.height } : null;
  }
  private title: Box = { x: 0, y: 0, w: 0, h: 0 };
  private titled = 0;
  private note: Box | null = null;
  private hinted: Box | null = null;
  private panel: Box | null = null;
  private person: Box | null = null;
  /** the window has changed size: what's measured is measured again */
  resized() { this.under = 0; this.sized = ''; this.standing(); this.subs.resized(); }
  private toastTimer = 0;
  /** A short note at the top; with `act`, a note you can tap to go there (it stays a little longer). */
  toast(html: string, act?: () => void) {
    const t = $('toast'), gone = () => { t.classList.remove('show'); this.note = null; };
    t.innerHTML = act ? `${html} <span class="go">→</span>` : html;
    t.classList.toggle('act', !!act);
    t.onclick = act ? (e) => { e.stopPropagation(); gone(); act(); } : null;
    t.classList.add('show');
    this.standing();
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(gone, act ? 6000 : 3600);
  }
  /** the screen goes dark, and stays so till it's told the next picture is there (timed to be up again by then, on a slow
   *  frame it came up on the old one) */
  dark(on: boolean) { if (on !== this.isDark) $('fade').classList.toggle('dark', (this.isDark = on)); }
  private isDark = false;
  hint(text: string) { $('hint').textContent = text; this.standing(); }
  /** under the aiming dot (first person at a desk): what a click would do */
  aim(text: string) { const el = $('aim'); if (el.textContent !== text) el.textContent = text; el.classList.toggle('show', !!text); }

  /** The floor the mouse is on, beside it; or, over what it's on (x, y), the address that leads to. */
  tip(d: { rank: number; title: string; url: string; score: number; comments: number; act: number } | string | null, x = 0, y = 0) {
    const el = $('tip'), way = typeof d === 'string';
    if (!d) { el.classList.remove('show'); return; }
    const dom = way ? d.replace(/^https:\/\/|\/$/g, '') : domainOf(d.url);
    el.innerHTML = way ? esc(dom) : `<div class="rank">${d.rank}</div><div class="body"><div class="t">${esc(d.title)}</div>`
      + `<div class="m">${dom ? esc(dom) + ' · ' : ''}${count(d.score, 'point')} · ${count(d.comments, 'comment')}${d.act ? ` · <b>${d.act} new in 15 min</b>` : ''}</div></div>`;
    el.classList.toggle('way', way);
    if (way) { const half = el.offsetWidth / 2 + 8; x = Math.max(half, Math.min(innerWidth - half, x)); }      // (whole, by the edge of a narrow window)
    el.style.transform = way ? `translate(${x}px, ${y}px) translate(-50%, -100%)` : `translate(${Math.min(x + 18, innerWidth - 380)}px, ${Math.max(12, y - 24)}px)`;
    el.classList.add('show');
  }

  /** The floor in focus on the tower: its title big enough to read on a phone, and the one thing to do next. */
  focusCard(f: { id: number; rank: number; title: string; url: string; score: number; comments: number; act: number; people?: number; heat?: number } | null, onGo?: () => void, show = true) {
    const el = $('focus');
    if (!f) { el.classList.remove('show'); return; }
    const dom = domainOf(f.url);
    $('frank').textContent = String(f.rank);
    $('fname').textContent = f.title;
    $('fname').title = f.title;
    // the crowd first (how many different people are in there), then the rest
    const crowd = f.people ? `<span class="crowd"><svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="5.5" cy="5" r="2.4"/><circle cx="11" cy="5.6" r="2"/><path d="M1 13.5c.3-2.9 2.2-4.4 4.5-4.4s4.2 1.5 4.5 4.4zM10.3 13.5c-.1-1.6-.7-2.9-1.6-3.7.6-.4 1.4-.6 2.3-.6 2 0 3.5 1.3 3.8 4.3z"/></svg>${count(f.people, 'person', 'people')}</span> · ` : '';
    // a row going on in there says so (the same red as everywhere else)
    const row = (f.heat ?? 0) >= 0.4 ? `<span class="hot" style="color:${MOOD.heated.color}">● heated</span> · ` : '';
    const said = f.comments ? count(f.comments, 'comment') : 'No comments yet', points = count(f.score, 'point');
    $('fmeta').innerHTML = `${row}${crowd}${said}${f.act ? ` · <b>${f.act} new</b>` : ''} · ${points}${dom ? ' · ' + esc(dom) : ''}`;
    $('fmeta').title = `${f.people ? `${count(f.people, 'person', 'people')} · ` : ''}${said}${f.act ? ` (${f.act} in the last 15 minutes)` : ''} · ${points}${dom ? ' · ' + dom : ''}`;
    // (nobody there to listen to yet)
    const go = f.people === 0 ? 'Look in' : 'Listen in';
    $('fgo').firstChild!.textContent = `${go} `;
    $('fgo').setAttribute('aria-label', `${go} on floor ${f.rank}: ${f.title}`);
    const there = $('fhn') as HTMLAnchorElement;
    there.href = hn(f.id);
    there.setAttribute('aria-label', `Read on HN: ${f.title}`);
    if (onGo) el.onclick = (e) => { e.stopPropagation(); if (!there.contains(e.target as Node)) onGo(); };
    el.classList.toggle('show', show);
  }

  /** The elevator: a tick per floor, the one in focus lit and numbered; drag or tap it to go up and down. */
  private ticks: HTMLElement[] = [];
  elevator(n: number, rank: number, heat: number[], pick: (rank: number) => void, crowd: number[] = [], rows: number[] = []) {
    const el = $('elevator');
    if (this.ticks.length !== n) {
      el.innerHTML = '';
      this.ticks = Array.from({ length: n }, () => el.appendChild(document.createElement('i')));
      const num = el.appendChild(document.createElement('span'));
      num.className = 'num';
      const at = (y: number) => { const r = el.getBoundingClientRect(); return Math.max(0, Math.min(n - 1, Math.round((y - r.top) / r.height * (n - 1)))); };
      let held = false;
      el.onpointerdown = (e) => { held = true; el.setPointerCapture(e.pointerId); this.pick(at(e.clientY)); e.stopPropagation(); };
      el.onpointermove = (e) => { if (held) this.pick(at(e.clientY)); };
      el.onpointerup = el.onpointercancel = () => { held = false; };
      el.onkeydown = (e) => {
        const cur = Number(el.getAttribute('aria-valuenow') ?? 1) - 1;
        const step = e.key === 'ArrowDown' || e.key === 'PageDown' ? 1 : e.key === 'ArrowUp' || e.key === 'PageUp' ? -1 : 0;
        if (step) { e.preventDefault(); this.pick(cur + step); }
        else if (e.key === 'Home') { e.preventDefault(); this.pick(0); }
        else if (e.key === 'End') { e.preventDefault(); this.pick(n - 1); }
      };
    }
    this.pick = (r: number) => pick(Math.max(0, Math.min(n - 1, r)));
    // each tick as long as its floor is crowded: the rail is a picture of where the people are
    const most = Math.max(1, ...crowd);
    this.ticks.forEach((t, k) => {
      t.classList.toggle('on', k === rank); t.classList.toggle('hot', (heat[k] ?? 0) >= 5);
      t.classList.toggle('row', (rows[k] ?? 0) >= 0.4);                // voices raised: the same red as the windows
      t.style.width = k === rank ? '' : `${Math.round(5 + 11 * Math.sqrt((crowd[k] ?? 0) / most))}px`;
    });
    el.setAttribute('aria-valuemax', String(n));
    el.setAttribute('aria-valuenow', String(rank + 1));
    const num = el.querySelector('.num') as HTMLElement;
    num.textContent = String(rank + 1);
    const t = this.ticks[rank];
    if (t) num.style.top = `${t.offsetTop + 1}px`;
    el.classList.add('show');
  }
  private pick: (rank: number) => void = () => {};

  /** On foot beside a table: the one thing to do there. */
  sitDown(s: { label: string; go: () => void; key?: boolean } | null) {
    const el = $('sitdown');
    if (!s) { el.classList.remove('show'); return; }
    if (el.dataset.label !== s.label) { el.dataset.label = s.label; el.innerHTML = `${esc(s.label)}${s.key ? ' <kbd>E</kbd>' : ''}`; }
    el.onclick = (e) => { e.stopPropagation(); s.go(); };
    el.classList.add('show');
  }

  /**
   * A commenter's card: their face (the same one they wear in the room), how long they've been on Hacker News, a
   * one-line summary of what they talk about with a few interests (written by AI from their public comments, and
   * labelled so), their own bio, and what they've said on this floor. `refresh`: the summary arrived for an open card.
   */
  profile(p: { name: string; said: number; tables: number; go?: () => void; hear?: () => void; reply?: () => void; /** the other floors they're talking on */ also?: { floor: number; title: string; said: number; go: () => void }[]; data: null | { karma?: number; created?: number; about?: string; brief?: string; interests?: string[]; role?: string } } | null, refresh = false) {
    const el = $('profile');
    if (!p) { el.classList.remove('show'); el.dataset.name = ''; document.body.classList.remove('card-open'); this.person = null; return; }
    if (refresh && el.dataset.name !== p.name) return;          // they closed it, or opened someone else's
    document.body.classList.add('card-open');
    el.dataset.name = p.name;
    const d = p.data;
    const since = d?.created ? new Date(d.created * 1000).getFullYear() : 0;
    const meta = d ? [d.karma !== undefined ? `${d.karma.toLocaleString()} karma` : '', since ? `on Hacker News since ${since}` : ''].filter(Boolean).join(' · ') : '';
    const here = p.said ? `${p.said} comment${p.said === 1 ? '' : 's'} on this floor${p.tables > 1 ? `, at ${p.tables} tables` : ''}` : '';
    const brief = d?.brief
      ? `<p class="brief">${esc(d.brief)}</p>${d.interests?.length ? `<div class="chips">${d.interests.slice(0, 6).map((t) => `<span>${esc(t)}</span>`).join('')}</div>` : ''}<p class="ai">Summarised by AI from their public comments</p>`
      : d ? '' : '<p class="brief wait">Reading their comments…</p>';
    const about = d?.about ? `<blockquote>${esc(d.about)}</blockquote>` : '';
    const shot = this.shot?.name === p.name ? this.shot : null;
    el.innerHTML = `<button class="x" type="button" aria-label="Close">×</button>
      <div class="who">${shot ? '<span class="ava" aria-hidden="true"></span>' : avatar(p.name)}<div><h2>${esc(p.name)}</h2>${d?.role ? `<div class="role">${esc(d.role)}</div>` : ''}<div class="meta">${esc(meta)}</div></div></div>
      ${brief}${about}
      ${p.also?.length ? `<div class="also"><p>Also talking on</p>${p.also.map((f, n) => `<button type="button" data-n="${n}"><b>${f.floor}</b><span>${esc(f.title)}</span><i>${count(f.said, 'comment')}</i></button>`).join('')}</div>` : ''}
      <div class="foot">${p.hear ? `<button class="hear" type="button">${p.said === 1 ? 'Hear their comment' : `Hear all ${p.said} comments`} →</button>` : p.go ? `<button class="hear" type="button">Hear them at their table →</button>` : `<span class="here">${esc(here)}</span>`}<span class="acts">${p.reply ? `<button class="answer" type="button">Reply</button>` : ''}<a href="https://news.ycombinator.com/user?id=${encodeURIComponent(p.name)}" target="_blank" rel="noopener">On Hacker News ↗</a></span></div>`;
    const answer = el.querySelector('.answer') as HTMLElement | null;
    if (answer && p.reply) { const r = p.reply; answer.onclick = (e) => { e.stopPropagation(); this.profile(null); r(); }; }
    const hear = el.querySelector('.hear') as HTMLElement | null;
    if (hear && (p.hear || p.go)) { const go = (p.hear ?? p.go)!; hear.onclick = (e) => { e.stopPropagation(); this.profile(null); go(); }; }
    for (const b of el.querySelectorAll<HTMLElement>('.also button')) b.onclick = (e) => { e.stopPropagation(); this.profile(null); p.also![Number(b.dataset.n)].go(); };
    (el.querySelector('.x') as HTMLElement).onclick = () => this.profile(null);
    if (shot?.done) el.querySelector('.ava')!.append(shot.done);
    el.classList.add('show');
    this.standing();
  }

  private shot: { name: string; done: HTMLCanvasElement | null } | null = null;
  /** Someone's picture for the card about to open (portrait.ts), still being taken; null: they aren't there to be seen, and
   *  their card has a drawing of them. */
  picture(name: string, taking: Promise<HTMLCanvasElement> | null) {
    const shot = (this.shot = taking && { name, done: null as HTMLCanvasElement | null });
    taking?.then((c) => {
      shot!.done = c;
      if (this.shot !== shot || $('profile').dataset.name !== name) return;
      c.classList.add('new');                              // (it develops; put back when the card is written again, it's just there)
      $('profile').querySelector('.ava')?.append(c);
      setTimeout(() => c.classList.remove('new'), 400);
    }, () => { if (this.shot === shot) { this.shot = null; const el = $('profile').querySelector('.ava'); if (el && $('profile').dataset.name === name) el.outerHTML = avatar(name); } });
  }

  private header: { rank: number; title: string; id: number; url?: string } | null = null;
  /** Hearing only some of the floor: the bar says what (`one`: whom), and how far through, and its button is the way back to
   *  everyone, or (`back`) to where you were before. Null: everyone. */
  hearing(p: { name: string; one: boolean; at: number; of: number; back: boolean } | null) {
    const back = $('back');
    back.textContent = !p ? 'Back' : p.back ? 'Resume' : 'Everyone';
    if (p) back.setAttribute('aria-label', p.back ? 'Resume where you were' : 'Hear everyone again'); else back.removeAttribute('aria-label');
    if (p) $('ftitle').firstElementChild!.innerHTML = `<span class="what">${p.one ? `<span class="only">Only</span> ${esc(p.name)}` : `<span class="only">${esc(p.name)}</span>`}</span> <span class="nth">${p.at} of ${p.of}</span>`;
    else if (this.header) this.floorHeader(this.header);
  }
  floorHeader(f: { rank: number; title: string; id: number; url?: string } | null) {
    const el = $('floorbar');
    this.header = f;
    if (!f) { el.classList.remove('show'); return; }
    $('ftitle').firstElementChild!.innerHTML = `<span class="rank">${f.rank} </span>${esc(f.title)}`;
    ($('ftitle') as HTMLAnchorElement).href = hn(f.id); this.heard = 0;
    el.classList.add('show');
  }
  private heard = 0;
  /** A comment is being heard: the title leads to it, in the floor's thread on Hacker News. */
  at(comment: number) { if (comment !== this.heard) ($('ftitle') as HTMLAnchorElement).hash = String(this.heard = comment); }

  /**
   * Signs over the tables near you, to find your way and choose where to stand: what each table is about (the first
   * words of the comment that started it) in its mood's colour, and, at a table that is talking, who has the floor
   * and how they're saying it. Only the nearest few in view, above the heads (never over faces), and never piled on
   * each other: a sign that would overlap a nearer one waits until there's room. Built once per floor; placed every
   * frame without reading layout (each sign's size is measured only when its words change).
   */
  private signData: { spots: TableSpot[]; roomY: number; onPick: (s: TableSpot) => void; best?: TableSpot } | null = null;
  /** one sign per table, kept: its words are rewritten only when they change (a rewrite every frame swallowed taps) */
  private signFor = new Map<TableSpot, Sign>();
  private bars = 0;
  private frameNo = 0;
  private labelsOn = false;
  tableLabels(spots: TableSpot[], roomY: number, onPick: (s: TableSpot) => void, best?: TableSpot) {
    if (this.signData && this.signData.spots !== spots) { for (const sl of this.signFor.values()) sl.el.remove(); this.signFor.clear(); }
    this.signData = { spots, roomY, onPick, best };
    this.bars = spots.filter((x) => x.bar).length;
    $('labels').classList.toggle('show', this.labelsOn);
  }
  clearLabels() { $('labels').innerHTML = ''; this.signFor.clear(); this.signData = null; this.showLabels(false); }
  showLabels(on: boolean) { this.labelsOn = on; $('labels').classList.toggle('show', on); }
  /** the "start here" kick stays until you've chosen a table yourself */
  chosen = false;
  /** people whose card you've opened: underlined wherever they speak (you know them now) */
  met = new Set<string>((() => { try { return JSON.parse(localStorage.getItem('tohn-met') ?? '[]'); } catch { return []; } })());
  meet(name: string) {
    if (this.met.has(name)) return;
    this.met.add(name);
    try { localStorage.setItem('tohn-met', JSON.stringify([...this.met].slice(-300))); } catch { /* private mode */ }
  }
  /** is there a sign already where one w by h would go, its middle at (x, y)? */
  private taken(x: number, y: number, w: number, h: number) {
    const on = (r: { x: number; y: number; w: number; h: number }) => Math.abs(r.x + r.w / 2 - x) < (r.w + w) / 2 + 6 && Math.abs(r.y + r.h / 2 - y) < (r.h + h) / 2 + 4;
    return on(this.map) || this.rects.some(on);
  }

  /** (FLOOR_TIMELINE) a table as of the floor's moment: its comments and people so far (null: not open yet, and no sign
   *  for it: a dark table with nobody at it says that itself) */
  asOf: ((s: TableSpot) => { turns: number; people: number } | null) | null = null;
  private cand: { s: TableSpot; d: number; x: number; y: number }[] = [];
  /** the signs that are up, and while they are, the floor's name, a hint and a note (px, from their top left): a caption keeps
   *  clear of them */
  rects: Box[] = [];
  /** where the title bar ends (signs stay under it, and under a hint that's there) and where the map is (they wait beside it: it's glass, and words
   *  under it show through), measured when the window's size changes */
  private under = 0; private sized = ''; map = { x: 0, y: 0, w: 0, h: 0 };
  signs(you: THREE.Vector3, focus: TableSpot | null, speaking: (s: TableSpot) => Line | null, faces: readonly Face[] = []) {
    const data = this.signData;
    if (!data || !this.labelsOn || !this.camera) { this.rects.length = 0; return; }
    // (the viewport read once: on a phone, reading it after a write to the page makes the browser lay the page out again,
    // and this loop writes signs between its reads)
    const vw = innerWidth, vh = innerHeight;
    if (this.sized !== `${vw}x${vh}`) { const b = $('floorbar'), h = b.offsetHeight, m = $('map'); this.under = Math.max(64, b.offsetTop + h + 8); this.map = { x: m.offsetLeft, y: m.offsetTop, w: m.offsetWidth, h: m.offsetHeight }; if (h && !m.classList.contains('big')) this.sized = `${vw}x${vh}`; }
    const compact = vw < 700, max = compact ? 4 : 6, box = $('labels'), frame = ++this.frameNo;
    // (how big a head a metre off is on the screen: what's bigger than one at the table is nearer than the table)
    const head = (0.19 * vh) / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
    // candidates: tables in front of you, near enough to matter, the one you're with first, then the nearest (the bar
    // is one sign, however many remarks it holds)
    this.cand.length = 0;
    let bar = false;
    for (const s of data.spots) {
      if (s.bar) { if (bar) continue; bar = true; }
      if (this.asOf && !this.asOf(s)) continue;
      const d = Math.hypot(s.pos.x - you.x, s.pos.z - you.z);
      if (d > (s.bar ? 7.5 : 11.5) || (s === focus && d < s.radius + 0.4)) continue;   // too far, or right on top of it
      this.v.set(s.bar ? s.pos.x * 0.92 : s.pos.x, data.roomY + (s.bar ? 2.0 : 2.08), s.bar ? s.pos.z * 0.92 : s.pos.z).project(this.camera);
      if (this.v.z >= 1 || Math.abs(this.v.x) > 1.05 || this.v.y > 1.05 || this.v.y < -0.6) continue;
      this.cand.push({ s, d: s === focus ? -1 : d + (s.bar ? 2 : 0), x: (this.v.x * 0.5 + 0.5) * vw, y: (-this.v.y * 0.5 + 0.5) * vh });
    }
    this.cand.sort((p, q) => p.d - q.d);
    this.rects.length = 0;
    if (performance.now() < this.titled) this.rects.push(this.title);
    if (this.note) this.rects.push(this.note);
    if (this.hinted) this.rects.push(this.hinted);
    if (this.person) this.rects.push(this.person);
    const under = this.hinted ? Math.max(this.under, this.hinted.y + this.hinted.h + 5) : this.under;
    let used = 0;
    // (a building's whole floor can be in view: a few more than fit are tried, the nearest first, and the rest wait)
    let tried = 0;
    for (const c of this.cand) {
      if (used >= max || (this.asOf && ++tried > max * 3)) break;
      const slot = this.signFor.get(c.s) ?? this.newSign(box, c.s);
      const k = c.s === focus ? 1.04 : Math.max(0.8, Math.min(1, 1.08 - c.d * 0.035));
      // (a building: where it would go first, by its last size; its words only if it will show)
      if (this.asOf && slot.w) {
        const w0 = slot.w * k, h0 = slot.h * k, x0 = Math.max(w0 / 2 + 8, Math.min(vw - w0 / 2 - 8, c.x)), y0 = Math.max(h0 / 2 + under, c.y - h0 / 2);
        if (this.taken(x0, y0, w0, h0)) continue;
      }
      this.fill(slot, c.s, data, c.s === focus, speaking(c.s), compact);
      const w = slot.w * k, h = slot.h * k, x = Math.max(w / 2 + 8, Math.min(vw - w / 2 - 8, c.x)), y = Math.max(h / 2 + under, c.y - h / 2);
      if (this.taken(x, y, w, h)) continue;              // waits for room
      // (behind somebody: it waits for them to be out of the way, a little further than it took to go)
      if (across({ x: x - w / 2, y: y - h / 2, w, h }, faces, head / Math.max(0.5, Math.hypot(c.s.pos.x - you.x, c.s.pos.z - you.z) - 0.6)) > (slot.on ? 0.24 : 0.1)) continue;
      this.rects.push({ x: x - w / 2, y: y - h / 2, w, h });
      // (a sign that hasn't moved isn't written again: a write is parsed CSS. In a building, whole pixels: the camera's
      // slow drift over the hall moves signs by fractions of one, which would rewrite every sign every frame)
      const q = this.asOf ? (v: number) => String(Math.round(v)) : (v: number) => v.toFixed(1);
      const tf = `translate(${q(x - slot.w / 2)}px, ${q(y - slot.h / 2)}px) scale(${k.toFixed(this.asOf ? 2 : 3)})`, op = c.s === focus ? '1' : Math.max(0.72, 1 - c.d * 0.03).toFixed(2);
      if (slot.tf !== tf) { slot.tf = tf; slot.el.style.transform = tf; }
      if (slot.op !== op) { slot.op = op; slot.el.style.opacity = op; }
      if (!slot.on) { slot.el.classList.add('on'); slot.on = true; }
      slot.shown = frame;
      used++;
    }
    for (const sl of this.signFor.values()) if (sl.on && sl.shown !== frame) { sl.el.classList.remove('on'); sl.on = false; }
  }
  /** the signs that are up, and where they are on the screen (tests) */
  shownSigns() { return [...this.signFor].filter(([, sl]) => sl.on).map(([s, sl]) => { const b = sl.el.getBoundingClientRect(); return { table: s.index, x: b.x, y: b.y, w: b.width, h: b.height }; }); }
  private newSign(box: HTMLElement, spot: TableSpot): Sign {
    const el = document.createElement('button');
    el.className = 'tlabel';
    box.appendChild(el);
    const slot: Sign = { el, key: '', w: 0, h: 0, shown: 0, on: false };
    el.onclick = (e) => { e.stopPropagation(); this.signData?.onPick(spot); };
    this.signFor.set(spot, slot);
    return slot;
  }
  private fill(slot: Sign, s: TableSpot, data: NonNullable<UI['signData']>, focus: boolean, line: Line | null, compact: boolean) {
    const t = s.table, so = this.asOf?.(s) ?? null, people = so ? so.people : peopleOf(t.turns), mood = tableMood(t.turns).mood;
    const now = line ? moodOf(line.side.emotion, line.side.stance, line.side.intensity) : mood;
    const word = line ? deliveryWord(line.side.emotion, line.side.stance, line.side.intensity) : '';
    const kick = !this.chosen && data.best === s ? 'Start here' : '';
    // the table you're with is subtitled already: its sign doesn't say the same thing again
    const said = line && !focus ? line : null;
    // (a building's counts tick in place, "+N" on a sign with no words of its own too: nothing is re-measured as they do)
    const key = `${t.root}|${focus}|${said ? said.turn.by + ':' + word : ''}|${mood}|${so ? (people > 1 ? 'n' : '1') : people}|${kick}|${compact}|${s.bar ? this.bars : ''}|${said && this.met.has(said.turn.by)}`;
    // (a building's counts tick as the floor's moment moves: just the words, no measuring: their figures are tabular)
    if (key === slot.key) {
      // (written only when they change, and at most fifteen times a second: as fast as figures can be read, and a write is
      // a change to the page)
      if (so && !said && this.frameNo % 4 === 0 && slot.counts !== `${so.turns}|${people}`) {
        slot.counts = `${so.turns}|${people}`;
        const [c, p, plus] = slot.nodes ??= [slot.el.querySelector('.count'), slot.el.querySelector('.ppl'), slot.el.querySelector('.plus')];
        if (c) c.textContent = count(so.turns, 'comment');
        if (p) p.textContent = count(people, 'person', 'people');
        if (plus) plus.textContent = `+${people - 1}`;
      }
      return;
    }
    slot.key = key; slot.counts = so ? `${so.turns}|${people}` : undefined; slot.nodes = undefined;
    let html: string;
    if (s.bar) html = `<b class="gist">The bar</b><span class="meta">${this.bars} one-liner${this.bars === 1 ? '' : 's'}</span>`;
    else {
      // the opener's words, its own quotes taken off (they're quoted on the sign), cut at a word
      const g0 = (t.gist ?? '').replace(/^["“”'‘’]+|["“”'‘’]+$/g, ''), cut = compact ? 46 : 64;
      const gist = g0.length > cut ? g0.slice(0, cut - 2).replace(/\s+\S*$/, '') + '…' : g0;
      const row = rowOf(t.turns);
      const meta = said
        ? `<em class="${this.met.has(said.turn.by) ? 'met' : ''}">${esc(said.turn.by)}</em>${word ? ` · <span style="color:${MOOD[now].color}">${esc(word)}</span>` : ' is speaking'}`
        : so ? `<span class="count">${count(so.turns, 'comment')}</span> · <span class="ppl">${count(people, 'person', 'people')}</span>`
        : `${row && (mood === 'heated' || mood === 'tense') ? `${esc(row[0])} ⇄ ${esc(row[1])}` : count(people, 'person', 'people')}${mood !== 'calm' ? ` · <em style="color:${MOOD[mood].color}">${MOOD[mood].word}</em>` : ''}`;
      html = `${kick ? `<i class="kick">${kick}</i>` : ''}<b class="gist"><i class="dot" style="color:${MOOD[now].color}"></i><span>${gist ? `“${esc(gist)}”` : `${esc(t.turns[0]?.by ?? '')}${people > 1 ? ` <em class="plus">+${people - 1}</em>` : ''}`}</span></b><span class="meta">${meta}</span>`;
    }
    slot.el.innerHTML = html;
    slot.el.classList.toggle('focus', focus);
    slot.el.classList.toggle('best', !!kick);
    slot.el.classList.toggle('talk', !!line);
    const tr = slot.el.style.transform;
    slot.el.style.transform = 'none';
    slot.w = slot.el.offsetWidth; slot.h = slot.el.offsetHeight;   // measured once per change of words
    slot.el.style.transform = tr;
  }


  /** what's being said, and by whom (subtitles.ts) */
  subs = new Subtitles($('subs'));
  subtitle(s: Caption | null) { this.subs.show(s && { ...s, met: this.met.has(s.name), again: this.again?.(s.name) }); }
  /** (main.ts) where you've heard this person before, the first time they speak on this floor ('': nowhere) */
  again: ((name: string) => string) | null = null;

  /** (`at` is asked every frame: whoever brought it up may get up to say it, and it lay across their eyes) */
  placard(p: { url: string; domain: string; at: () => THREE.Vector3 } | null) {
    this.pinned = this.pinned.filter((x) => x.el.id !== 'placard');
    const el = $('placard');
    if (!p || !/^https?:\/\//i.test(p.url)) { el.classList.remove('show'); return; }   // plain web links only
    el.innerHTML = `<span class="ico">↗</span>${esc(p.domain || 'link')}`;
    (el as HTMLAnchorElement).href = p.url;
    el.classList.add('show');
    this.pinned.push({ el, at: p.at, w: el.offsetWidth, h: el.offsetHeight });
  }

  code(text: string | null) {
    const el = $('code');
    if (!text) { el.classList.remove('show'); this.panel = null; return; }
    el.textContent = dedent(text);
    el.classList.add('show');
    this.standing();
  }

  /** (asked every frame while a table waits: measured once, as they come up) */
  waiting(at: THREE.Vector3 | null) {
    const el = $('waiting'), k = this.pinned.findIndex((x) => x.el === el);
    if (!at) { el.classList.remove('show'); if (k >= 0) this.pinned.splice(k, 1); return; }
    this.waits.copy(at);
    if (k >= 0) return;
    el.classList.add('show');
    this.pinned.push({ el, at: () => this.waits, w: el.offsetWidth, h: el.offsetHeight });
  }

  /** Every frame: what's over a head goes with it, just clear of their hair however close the lens is (so many px above the
   *  middle of it, a link lay across the forehead in a close-up), and never up under the title: with no room between the
   *  two, not shown. */
  update() {
    this.over.length = 0;
    if (this.panel) this.over.push(this.panel);
    if (this.person) this.over.push(this.person);
    if (!this.camera || !this.pinned.length) return;
    // (straight to a table, no sign has needed to know where the title bar ends)
    const b = $('floorbar'); this.under ||= Math.max(64, b.offsetTop + b.offsetHeight + 8);
    for (const { el, at, w, h } of this.pinned) {
      const p = at(), head = innerHeight * (0.5 - this.v.copy(p).project(this.camera).y * 0.5);
      this.v.copy(p); this.v.y += 0.28; this.v.project(this.camera);
      const hair = innerHeight * (0.5 - this.v.y * 0.5), half = h / 2 + 4, x = innerWidth * (0.5 + this.v.x * 0.5), y = Math.max(this.under + half, hair - half);
      const vis = this.v.z < 1 && Math.abs(this.v.x) < 1.2 && head < innerHeight * 1.1 && y + half < head - (head - hair) * 0.38;
      el.style.opacity = vis ? '' : '0'; el.style.visibility = vis ? '' : 'hidden';   // (a link that can't be seen can't be pressed)
      el.style.transform = `translate(-50%, -50%) translate(${x}px, ${y}px)`;
      if (vis) this.over.push({ x: x - w / 2 - 6, y: y - h / 2 - 4, w: w + 12, h: h + 8 });
    }
  }
}

/** A commenter's face as a small drawing: the same skin, hair, glasses and beard as their character in the room. */
function avatar(name: string) {
  const l = lookOf(name), hex = (c: { getHexString(): string }) => '#' + c.getHexString();
  const skin = hex(l.skin), hair = hex(l.hair), out = hex(l.outfit);
  const e = 3.2 * l.eye, gx = 9 * l.gap;
  const hairPath = [
    '',                                                                                        // bald
    '<path d="M14 40c0-17 12-26 26-26s26 9 26 26c-6-7-15-11-26-11s-20 4-26 11z" fill="HAIR"/>',   // short
    '<path d="M13 42c0-19 12-28 27-28s27 9 27 28v20c-3-12-6-24-27-30-21 6-24 18-27 30z" fill="HAIR"/>', // long
    '<circle cx="40" cy="13" r="7" fill="HAIR"/><path d="M14 40c0-17 12-26 26-26s26 9 26 26c-6-7-15-11-26-11s-20 4-26 11z" fill="HAIR"/>', // bun
    '<path d="M12 38c0-18 12-27 28-27s28 9 28 27z" fill="OUT"/><rect x="11" y="33" width="58" height="7" rx="3.5" fill="OUT"/>',   // beanie
    '<circle cx="40" cy="30" r="27" fill="HAIR"/>',                                             // curly
  ][l.style] ?? '';
  return `<svg class="ava" viewBox="0 0 80 80" aria-hidden="true">
    <rect width="80" height="80" rx="40" fill="#141821"/>
    <path d="M14 80c2-12 12-18 26-18s24 6 26 18z" fill="${out}"/>
    ${l.style === 5 ? hairPath.replace('HAIR', hair) : ''}
    <circle cx="40" cy="42" r="24" fill="${skin}"/>
    ${l.beard ? `<path d="M18 46c2 14 10 20 22 20s20-6 22-20c-6 6-12 8-22 8s-16-2-22-8z" fill="${hair}"/>` : ''}
    ${l.style !== 5 ? hairPath.replace(/HAIR/g, hair).replace(/OUT/g, out) : ''}
    <ellipse cx="${40 - gx}" cy="41" rx="${e + 1.3}" ry="${e + 1.6}" fill="#f2ede4"/><ellipse cx="${40 + gx}" cy="41" rx="${e + 1.3}" ry="${e + 1.6}" fill="#f2ede4"/>
    <circle cx="${40 - gx}" cy="41.5" r="${e}" fill="#141012"/><circle cx="${40 + gx}" cy="41.5" r="${e}" fill="#141012"/>
    ${l.glasses ? `<circle cx="${40 - gx}" cy="41" r="${e + 4.6}" fill="none" stroke="#17181d" stroke-width="2.2"/><circle cx="${40 + gx}" cy="41" r="${e + 4.6}" fill="none" stroke="#17181d" stroke-width="2.2"/><path d="M${40 - gx + e + 4.6} 41h${2 * gx - 2 * (e + 4.6)}" stroke="#17181d" stroke-width="2"/>` : ''}
    <path d="M33 53q7 5 14 0" fill="none" stroke="#5a1f1f" stroke-width="2.2" stroke-linecap="round"/>
  </svg>`;
}
