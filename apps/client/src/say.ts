// What a clip says and when: the voice sends every sound with how long it lasts (`say`, written by the runner's
// sounds()), and everything a speaking face does is worked out from that, once per clip: where the lips are, which
// syllables the head and the hands land on, where there's a breath to blink in, which word is being said. A clip from
// before the voice kept its timings has only its loudness: the same things are guessed from that. Pure, no three.js.

/** the parts of a clip this needs (sync.ts) */
export interface Said { t: string; d: number; env: ArrayLike<number>; say?: string }
export interface Beat { t: number; /** 0..1: how much this syllable stands out */ a: number }
export interface Span { s: number; e: number; /** a pause at a punctuation mark */ mark?: boolean }
export interface Speech {
  /** did the voice say when (or is this guessed from the loudness)? */
  timed: boolean;
  /** each sound: when it starts and ends, and the shape it makes (an index into SHAPES) */
  s: Float32Array; e: Float32Array; shape: Uint8Array;
  beats: Beat[]; pauses: Span[]; phrases: Span[]; blinks: number[];
  /** the caption's words, and when each one starts */
  words: string[]; at: Float32Array;
  env: ArrayLike<number>; d: number;
}

const TICKS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_';
const TICK = new Map([...TICKS].map((c, i) => [c, i]));
// how a sound holds the mouth: how open; wide (+) or round (-); lips pressed; teeth on the lip (+) or tongue up (-); and
// how much it insists on it over its neighbours
type Shape = readonly [open: number, wide: number, press: number, bite: number, weight: number];
const LIPS: Shape = [0, 0, 1, 0, 3], TEETH: Shape = [0.1, 0.1, 0, 1, 2.4], TONGUE: Shape = [0.2, 0.1, 0, -1, 1.5], HISS: Shape = [0.1, 0.5, 0, 0, 1.5], TAP: Shape = [0.16, 0.25, 0, -0.6, 1], HUSH: Shape = [0.17, -0.65, 0, 0, 1.6], BACK: Shape = [0.26, 0.1, 0, 0, 0.7];
const AH: Shape = [0.85, 0.1, 0, 0, 1.2], SCHWA: Shape = [0.36, 0.1, 0, 0, 0.8], EE: Shape = [0.24, 1, 0, 0, 1.2], IH: Shape = [0.34, 0.6, 0, 0, 1], EH: Shape = [0.55, 0.5, 0, 0, 1.1], OH: Shape = [0.5, -0.8, 0, 0, 1.2], AW: Shape = [0.64, -0.55, 0, 0, 1.2], OO: Shape = [0.22, -0.95, 0, 0, 1.3], UH: Shape = [0.32, -0.7, 0, 0, 1.1], UP: Shape = [0.58, 0.1, 0, 0, 1];
const REST: Shape = [0.02, 0.05, 0.15, 0, 1];
const SOUNDS: Record<string, Shape> = {
  m: LIPS, b: LIPS, p: LIPS, f: TEETH, v: TEETH, 'θ': TONGUE, 'ð': TONGUE, l: [0.26, 0.1, 0, -1, 1.1], s: HISS, z: HISS, t: TAP, d: TAP, n: TAP, 'ɾ': TAP, T: TAP, 'ʃ': HUSH, 'ʒ': HUSH, 'ʤ': HUSH, 'ʧ': HUSH,
  'ɹ': [0.22, -0.55, 0, 0, 1.2], 'ɚ': [0.28, -0.45, 0, 0, 1], 'ɜ': [0.36, -0.35, 0, 0, 1.1], k: BACK, 'ɡ': BACK, g: BACK, 'ŋ': BACK, h: [0.3, 0.05, 0, 0, 0.5], 'ʔ': BACK, w: [0.14, -1, 0, 0, 1.8], j: [0.2, 0.7, 0, 0, 0.9],
  u: OO, 'ʊ': UH, o: OH, O: OH, Q: OH, 'ɔ': AW, 'ɒ': AW, Y: AW, 'ɑ': AH, a: AH, I: AH, W: AH, 'æ': [0.84, 0.5, 0, 0, 1.3], 'ʌ': UP, 'ɐ': [0.42, 0.1, 0, 0, 0.9], 'ɛ': EH, e: [0.46, 0.65, 0, 0, 1.1], A: [0.46, 0.65, 0, 0, 1.1], i: EE, 'ɪ': IH, 'ᵻ': IH, 'ə': SCHWA, 'ᵊ': SCHWA,
};
const NAMES = Object.keys(SOUNDS), SHAPES: Shape[] = [REST, ...NAMES.map((n) => SOUNDS[n])], INDEX = new Map(NAMES.map((n, i) => [n, i + 1]));
const SHUT = new Set(['m', 'b', 'p'].map((n) => INDEX.get(n)!)), BITES = new Set(['f', 'v'].map((n) => INDEX.get(n)!));
const RINGS = new Set([...'uʊoɔɒɑaæʌɐɛeiɪᵻəɹɚɜl'].map((n) => INDEX.get(n)!));
const MARKS = ',.;:!?…—';

const ss = (a: number, b: number, x: number) => { const k = Math.max(0, Math.min(1, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
/** in from `a - i` to `a`, there until `b`, gone by `b + o` */
const win = (t: number, a: number, b: number, i: number, o: number) => ss(a - i, a, t) * (1 - ss(b, b + o, t));
/** loudness at t (0..1), between its thirtieths of a second */
export function loud(c: { env: ArrayLike<number> }, t: number) {
  const f = t * 30, i = Math.floor(f), n = c.env.length;
  return i < 0 || i >= n ? 0 : (c.env[i] + ((i + 1 < n ? c.env[i + 1] : c.env[i]) - c.env[i]) * (f - i)) / 255;
}

const kept = new WeakMap<object, Speech>();
/** What this clip says (worked out the first time it's asked, then kept with the clip) */
export function speech(c: Said): Speech {
  let sp = kept.get(c);
  if (!sp) kept.set(c, (sp = c.say && c.say.length > 1 ? fromSounds(c) : fromLoudness(c)));
  return sp;
}

function fromSounds(c: Said): Speech {
  const say = c.say!, s: number[] = [], e: number[] = [], shape: number[] = [], beats: (Beat & { i: number })[] = [], pauses: Span[] = [], marks: number[] = [];
  const spoken: number[] = [];                          // when each spoken word starts, and (in `marks`) the word each clause ends with
  let t = 0, from = -1, inWord = false;
  const word: number[] = [];                            // which spoken word each sound is in
  const quiet = (a: number, b: number, mark = false) => { const p = pauses[pauses.length - 1]; if (p && a - p.e < 0.03) { p.e = b; p.mark ||= mark; } else pauses.push({ s: a, e: b, mark }); };
  for (let k = 0; k + 1 < say.length; k += 2) {
    const p = say[k], a = t, b = (t = a + (TICK.get(say[k + 1]) ?? 0) / 100), last = s.length - 1;
    if (p === 'ˈ' || p === 'ˌ') { if (p === 'ˈ') beats.push({ t: a, a: 0, i: s.length }); if (from < 0) from = a; if (!inWord) { spoken.push(a); inWord = true; } continue; }   // the stress is the start of the vowel
    if (p === 'ː') { if (last >= 0) e[last] = b; continue; }                                          // a longer one of the same
    if (p === ' ') { if (last >= 0) e[last] = Math.max(e[last], (a + b) / 2); inWord = false; if (b - a > 0.12 || pauses[pauses.length - 1]?.e === a) quiet(a, b); continue; }
    if (p === '_') { quiet(a, b); continue; }
    const mark = MARKS.includes(p), i = INDEX.get(p);
    if (mark) { if (spoken.length && marks[marks.length - 1] !== spoken.length) marks.push(spoken.length); inWord = false; quiet(a, b, true); }
    if (!mark && !i) continue;                                                                         // quotes, brackets: no sound of their own
    if (!mark && !inWord) { spoken.push(from < 0 ? a : from); inWord = true; }
    s.push(from < 0 ? a : from); e.push(b); shape.push(i ?? 0); word.push(mark ? -1 : spoken.length); from = -1;
  }
  // how much each stressed syllable stands out: how long and how loud it is; a weaker neighbour steps back
  for (const b of beats) {
    let j = b.i;
    if (j >= s.length) continue;
    while (j + 1 < s.length && word[j + 1] === word[b.i] && RINGS.has(shape[j + 1]) && j - b.i < 2) j++;   // (two vowels, or one and an r or l, ring as one)
    b.a = ss(0.03, 0.22, e[j] - s[b.i]) * (0.4 + 0.6 * loud(c, b.t + 0.1));
  }
  return finish(c, true, s, e, shape, settle(beats), pauses, wordTimes(c, spoken, marks));
}

/** Loudness only: its peaks are the beats, its silences the pauses, and the words are spread along it */
function fromLoudness(c: Said): Speech {
  const beats: Beat[] = [], pauses: Span[] = [], n = c.env.length;
  let q = -1;
  for (let i = 0; i <= n; i++) {
    const v = i < n ? c.env[i] / 255 : 1;
    if (v < 0.14) { if (q < 0) q = i; } else if (q >= 0) { if (i - q >= 5) pauses.push({ s: q / 30, e: i / 30 }); q = -1; }
    if (i > 0 && i < n - 1 && v > 0.66 && v >= c.env[i - 1] / 255 && v > c.env[i + 1] / 255) beats.push({ t: i / 30 - 0.05, a: v });
  }
  return finish(c, false, [], [], [], settle(beats), pauses, null);
}

/** the few loudest are 1; a beat close behind a stronger one is mostly swallowed by it */
function settle(beats: Beat[]): Beat[] {
  const best = beats.map((b) => b.a).sort((a, b) => b - a).slice(0, 3), top = best.reduce((n, a) => n + a, 0) / best.length || 1;
  const out = beats.map((b) => ({ t: b.t, a: Math.min(1, b.a / top) }));
  out.forEach((b, i) => { for (const o of [out[i - 1], out[i + 1]]) if (o && Math.abs(o.t - b.t) < 0.4 && o.a > b.a) { b.a *= 0.4; break; } });
  return out.filter((b) => b.a > 0.12);
}

function finish(c: Said, timed: boolean, s: number[], e: number[], shape: number[], beats: Beat[], pauses: Span[], at: Float32Array | null): Speech {
  const phrases: Span[] = [];
  let from = 0;
  for (const p of pauses) { if (p.e - p.s < (p.mark ? 0.05 : 0.14)) continue; if (p.s - from > 0.25) phrases.push({ s: from, e: p.s }); from = p.e; }
  if (c.d - from > 0.25) phrases.push({ s: from, e: c.d });
  // people blink where the talk breaks, not in the middle of a word: at the pauses, a second or more apart, and at a gap
  // between two words when there hasn't been a pause for a while
  const words = c.t.split(/\s+/).filter(Boolean), when = at ?? spread(words, 0, c.d, new Float32Array(words.length), 0), blinks: number[] = [];
  let last = -1;
  const blink = (t: number) => { if (t - last > 1.1 && t < c.d - 0.1) { blinks.push(t); last = t; } };
  let w = 0;
  for (const p of [...pauses.filter((x) => x.s > 0.2 && x.e - x.s >= 0.1), { s: c.d, e: c.d }]) {
    for (; w < when.length && when[w] < p.s - 1.2; w++) if (when[w] - last > 3.4) blink(when[w] - 0.03);
    blink(p.s + 0.02);
  }
  return { timed, s: Float32Array.from(s), e: Float32Array.from(e), shape: Uint8Array.from(shape), beats, pauses, phrases, blinks, words, at: when, env: c.env, d: c.d };
}

/** words i.. of a clause between two times: each gets time for its length */
function spread(words: string[], t0: number, t1: number, out: Float32Array, o: number): Float32Array {
  const total = words.reduce((n, w) => n + w.length + 1, 0) || 1;
  let k = 0;
  words.forEach((w, i) => { out[o + i] = t0 + ((t1 - t0) * k) / total; k += w.length + 1; });
  return out;
}
/** When each word of the caption starts. What's spoken isn't always what's written (12% is two words): the clauses are
 *  matched by their punctuation, and a clause whose words don't pair up shares its time out by length. */
function wordTimes(c: Said, spoken: number[], marks: number[]): Float32Array {
  const words = c.t.split(/\s+/).filter(Boolean), out = new Float32Array(words.length);
  const ends: number[] = [];
  words.forEach((w, i) => { if (/[,.;:!?…—]["'”’)\]]*$/.test(w)) ends.push(i + 1); });
  const a = [...ends], b = [...marks];
  if (a[a.length - 1] !== words.length) a.push(words.length);
  if (b[b.length - 1] !== spoken.length) b.push(spoken.length);
  const pair = (w0: number, w1: number, s0: number, s1: number) => {
    const t1 = s1 < spoken.length ? spoken[s1] : c.d;
    if (w1 - w0 === s1 - s0) for (let i = 0; i < w1 - w0; i++) out[w0 + i] = spoken[s0 + i];
    else spread(words.slice(w0, w1), spoken[s0] ?? 0, t1, out, w0);
  };
  if (a.length === b.length) a.forEach((w1, i) => pair(i ? a[i - 1] : 0, w1, i ? b[i - 1] : 0, b[i])); else pair(0, words.length, 0, spoken.length);
  return out;
}

/** Where the lips are at t: [open, wide (+) or round (-), pressed, teeth on the lip (+) or tongue up (-)]. A mouth gets
 *  there a little before the sound does, and an m, b or p really closes it. */
export function mouth(sp: Speech, t0: number, out: Float64Array): Float64Array {
  const v = loud(sp, t0);
  if (!sp.timed) { out[0] = ss(0.12, 0.95, v) * 0.72; out[1] = 0.45 * Math.sin(t0 * 8.3) * Math.sin(t0 * 5.1 + 1) + 0.05; out[2] = 0.2 * (1 - v); out[3] = 0; return out; }
  const t = t0 + 0.045, n = sp.s.length;
  let lo = 0, hi = n;                                    // the first sound that ends after t - 0.2
  while (lo < hi) { const m = (lo + hi) >> 1; if (sp.e[m] < t - 0.2) lo = m + 1; else hi = m; }
  let W = 0, a = 0, b = 0, p = 0, d = 0, shut = 0, bite = 0;
  for (let i = lo; i < n && sp.s[i] <= t + 0.2; i++) {
    const g = SHAPES[sp.shape[i]], w = g[4] * win(t, sp.s[i], sp.e[i], 0.075, 0.075) + 1e-6;
    W += w; a += g[0] * w; b += g[1] * w; p += g[2] * w; d += g[3] * w;
    if (SHUT.has(sp.shape[i])) shut = Math.max(shut, win(t, sp.s[i] + 0.005, Math.max(sp.s[i] + 0.02, sp.e[i] - 0.01), 0.045, 0.04));
    else if (BITES.has(sp.shape[i])) bite = Math.max(bite, win(t, sp.s[i], sp.e[i], 0.05, 0.05));
  }
  if (!W) { out[0] = REST[0]; out[1] = REST[1]; out[2] = REST[2]; out[3] = 0; return out; }
  out[0] = (a / W) * (0.82 + 0.5 * v) * (1 - shut); out[1] = b / W; out[2] = Math.max(shut, (p / W) * 0.5); out[3] = bite > 0.05 ? bite : Math.min(0, d / W) * 0.8;
  return out;
}

/** What the beats do at t: [the head: a small lift, then a nod on the syllable; the brows, up on the strong ones; the
 *  hands: up before it, down on it] */
export function pulse(sp: Speech, t: number, out: Float64Array): Float64Array {
  out[0] = out[1] = out[2] = 0;
  for (const b of sp.beats) {
    const u = t - b.t - 0.03;
    if (u < -0.35) break;
    if (u > 0.6) continue;
    out[0] += b.a * (-0.35 * win(u, -0.12, -0.06, 0.1, 0.08) + win(u, 0.03, 0.1, 0.12, 0.32));
    if (b.a > 0.45) out[1] = Math.max(out[1], b.a * win(u, -0.02, 0.12, 0.09, 0.34));
    out[2] += b.a * (win(u, 0.0, 0.07, 0.09, 0.3) - 0.45 * win(u, -0.16, -0.08, 0.16, 0.07));
  }
  return out;
}

/** how shut the eyes are at t (0..1): fast down, slower up */
export function shut(sp: Speech, t: number) {
  for (const b of sp.blinks) { const u = t - b; if (u < 0) break; if (u < 0.24) return u < 0.075 ? ss(0, 0.075, u) : u < 0.1 ? 1 : 1 - ss(0.1, 0.24, u); }
  return 0;
}
/** which word of the caption is being said at t (-1: none yet) */
export function wordAt(sp: Speech, t: number) {
  let lo = 0, hi = sp.at.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (sp.at[m] <= t) lo = m + 1; else hi = m; }
  return lo - 1;
}
/** which phrase (a stretch between two breaths) t is in, or the next one if it's in a breath */
export function phraseAt(sp: Speech, t: number) {
  for (let i = 0; i < sp.phrases.length; i++) if (t < sp.phrases[i].e) return i;
  return sp.phrases.length - 1;
}
