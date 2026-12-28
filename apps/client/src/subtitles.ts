// The caption: what's being said, a line at a time, each word lit as it's said (caption.ts has the lines and the places).
// It sits beside whoever is talking when the picture has room for it, so nobody has to look away from a face to read it;
// on a phone, or with nowhere good to go, it's under everything.
import { esc } from './util.ts';
import { MOOD, moodOf, deliveryWord } from './mood.ts';
import { speech, wordAt, type Said, type Speech } from './say.ts';
import { besideHead, captionLines, leftOf, lineOfWord, type Box, type Face, type Line, type Spot } from './caption.ts';

export interface Caption {
  name: string; to?: string; /** whose words they're reading out */ quoting?: string; text: string; color: string; emotion: string; stance?: string; intensity?: number; you?: boolean; met?: boolean; /** where you've heard them before ("heard on floor 4") */ again?: string;
  /** the clip being heard (its words light up as they're said: said()); without one, the first line, all of it lit */
  clip?: Said;
  onWho?: () => void;
}

/** letters in a line at most */
const MOST = 78;
/** a picture at least this wide has room beside a face (px); narrower ones are phones held upright */
const WIDE = 760;
/** a line that has been under everything for this long (s) is finished there: words don't jump while they're being read */
const READING = 0.7;

export class Subtitles {
  private timer = 0;
  private clip: Said | null = null;
  private sp: Speech | null = null;
  private lines: Line[] = [];
  private rows: HTMLElement[] = [];
  private words: HTMLElement[] = [];
  private word = -1;
  private line = -1;
  /** beside someone: where (0: under everything), in px, how big it is, and for how long that hasn't worked */
  private spot: Spot = 0;
  private x = 0; private y = 0;
  private w = 0; private h = 0; private wide = 0; private tall = 0;
  private bad = 0;
  /** how long this line has been up (s) */
  private up = 0;
  private tf = '';

  private el: HTMLElement;
  constructor(el: HTMLElement) { this.el = el; }

  show(s: Caption | null) {
    const el = this.el;
    clearTimeout(this.timer);
    // (nobody's talking: the last words stay a moment, then fade where they are)
    if (!s) { this.clip = null; this.timer = window.setTimeout(() => el.classList.remove('show'), 350); return; }
    el.style.transition = '';
    if (!s.clip || !el.classList.contains('show')) this.under();
    const words = s.clip ? speech(s.clip).words : s.text.split(/\s+/).filter(Boolean);
    this.clip = s.clip ?? null; this.sp = s.clip ? speech(s.clip) : null; this.lines = captionLines(words, MOST); this.word = this.line = -1;
    // how it's being said, in the mood's colour (nothing for a plain line)
    const word = deliveryWord(s.emotion, s.stance, s.intensity), m = moodOf(s.emotion, s.stance, s.intensity);
    const how = word ? `<span class="how" style="color:${MOOD[m].color};border-color:${MOOD[m].color}55">${esc(word)}</span>` : '';
    el.innerHTML = `<span class="who${s.met ? ' met' : ''}${s.you ? ' you' : ''}" style="color:${s.color}">${esc(s.name)}${s.to && s.to !== s.name ? `<span class="to"> → ${esc(s.to)}</span>` : s.quoting ? `<span class="to"> quoting ${esc(s.quoting)}</span>` : ''}</span>${s.again ? `<span class="again">${esc(s.again)}</span>` : ''}${how}<span class="said">${
      this.lines.map((l) => `<span class="ln">${words.slice(l.from, l.to).map((w) => `<i${/[-/]/.test(w) && w.length < 22 ? ' class="one"' : ''}>${esc(w)}</i>`).join(' ')}</span>`).join(' ')}</span>`;
    this.rows = [...el.querySelectorAll<HTMLElement>('.ln')]; this.words = [...el.querySelectorAll<HTMLElement>('.ln i')];
    // the name is a way in: their card, ready to answer this very line
    const who = el.querySelector('.who') as HTMLElement | null;
    if (who && s.onWho) { const go = s.onWho; who.onclick = (e) => { e.stopPropagation(); go(); }; }
    el.dataset.tone = s.emotion;
    this.turn(0);
    if (!this.sp) for (const w of this.words) w.classList.add('on');
    el.classList.add('show');
  }

  /** `t` seconds into this clip: its words so far are lit, and the line they're in is the one that shows. */
  said(clip: Said, t: number) {
    if (clip !== this.clip || !this.sp) return;
    const k = wordAt(this.sp, t + 0.05);                 // (a breath early: the eye is there as the word is)
    if (k === this.word) return;
    for (let i = this.word + 1; i <= k; i++) this.words[i]?.classList.add('on');
    for (let i = this.word; i > k; i--) this.words[i]?.classList.remove('on');
    this.word = k;
    this.turn(lineOfWord(this.lines, Math.max(0, k)));
  }
  private turn(i: number) {
    if (i === this.line) return;
    this.rows[this.line]?.classList.remove('on'); this.rows[i]?.classList.add('on');
    this.line = i; this.w = this.up = 0;
  }

  /**
   * Every frame: where whoever is talking is on the screen (null: nowhere to be seen), the other faces and the signs a
   * caption mustn't cover, and the part of the picture that's free. `cut`: the picture has just changed.
   */
  place(head: Face | null, others: readonly Face[], safe: Box, dt: number, cut: boolean, signs?: readonly Box[]) {
    const el = this.el;
    this.up += dt;
    // (nobody's talking: the last words are left where they were, and go with the picture when that's cut)
    if (!this.clip) { if (cut && this.spot) { el.style.transition = 'none'; el.classList.remove('show'); this.under(); } return; }
    if (!this.spot && this.up > READING && !cut) return;
    if (!head || innerWidth < WIDE || innerWidth < innerHeight * 1.15) { if (this.spot) this.under(); return; }
    const fresh = !this.w;                                 // (a line that has just come up)
    if (fresh) {
      // (measured as it would be there: once a line)
      if (!this.spot) { el.classList.add('beside'); this.w = el.offsetWidth; this.h = el.offsetHeight; el.classList.remove('beside'); } else { this.w = el.offsetWidth; this.h = el.offsetHeight; }
      // (the edge by their face stays where it is, however long the next line)
      if (this.spot) this.x += (this.wide - this.w) * (leftOf(this.spot) ? 1 : this.spot === 5 ? 0.5 : 0);
      if (this.spot === 5) this.y += this.tall - this.h;
      this.wide = this.w; this.tall = this.h;
    }
    const p = besideHead(this.w, this.h, head, others, safe, this.spot, signs), was = this.spot;
    this.bad = p && (!was || p.spot === was) ? 0 : this.bad + dt;
    // a place is kept until it hasn't worked for a moment (a head going past is no reason to jump), but new words go straight
    // to theirs: whoever has just started may be on the other side of them
    const free = !was || cut || fresh || this.bad >= 0.45;
    if (!p && free) { if (was) this.under(); return; }
    if (p && (cut || (free && p.spot !== was))) this.take(p);
    else if (p && p.spot === was) {
      // it goes with them, but doesn't fidget: small movements of a head leave it where it is
      const dx = p.x - this.x, dy = p.y - this.y, far = Math.hypot(dx, dy), k = far > 14 ? Math.min(1, dt * 5) * (1 - 14 / far) : 0;
      this.x += dx * k; this.y += dy * k;
    }
    // (it may be behind them as the picture moves, or ahead; into their face, never; and pushed out of the picture by it, it's
    // somewhere else at once)
    const near = head.r + 6;
    if (this.spot === 5) this.y = Math.min(this.y, head.y - near - this.h);
    else if (leftOf(this.spot)) this.x = Math.min(this.x, head.x - near - this.w);
    else this.x = Math.max(this.x, head.x + near);
    if (this.x < safe.x - 20 || this.x + this.w > safe.x + safe.w + 20 || this.y < safe.y - 20) { if (!p) { this.under(); return; } this.take(p); }
    const tf = `translate(${Math.round(this.x)}px, ${Math.round(this.y)}px)`;
    if (tf !== this.tf) { this.tf = tf; el.style.transform = tf; }
  }
  private take(p: { spot: Spot; x: number; y: number }) {
    this.spot = p.spot; this.x = p.x; this.y = p.y; this.bad = 0;
    this.el.classList.add('beside'); this.el.classList.toggle('left', leftOf(p.spot)); this.el.classList.toggle('above', p.spot === 5);
  }
  /** the window has changed size: the words with it */
  resized() { this.w = 0; }
  private under() {
    this.spot = 0; this.w = 0; this.bad = 0; this.tf = '';
    this.el.classList.remove('beside', 'left', 'above'); this.el.style.transform = '';
  }
  /** (tests) where it is, and what's lit */
  state() { return { spot: this.spot, x: this.x, y: this.y, w: this.w, h: this.h, word: this.word, line: this.line, lines: this.lines.length, words: this.words.length }; }
}
