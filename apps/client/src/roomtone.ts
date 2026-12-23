// What a hall sounds like, worked out on the spot: its echo from how big it is, and a murmur out of the voices of the
// people in it. Numbers in, samples out: no audio context, no three.js (hallsound.ts plays them).
//
// Nothing here puts words in anyone's mouth: the murmur is several of the floor's own voices at once, in scraps too
// short and too many to follow.

type Rnd = () => number;
const TAU = Math.PI * 2, SOUND = 343;

/** How long the hall rings (s, until it's a millionth of itself): Sabine's rule for a round room `R` wide and `h` high,
 *  with wood, glass, furniture and people in it. The tower's own room about half a second; a hall for hundreds, 1.4. */
export function ring(R: number, h: number) {
  const volume = Math.PI * R * R * h, walls = TAU * R * R + TAU * R * h;
  return Math.max(0.4, Math.min(1.4, (0.161 * volume) / (walls * 0.27)));
}

/** the echo's energy, against the voice itself up close: enough to hear the hall round someone, never a cathedral */
export const WET = 0.03;

/**
 * The hall's echo, left and right: what a single clap would leave behind. First the bounces you can count (the floor,
 * the ceiling, the glass on either side), then a tail that rings for ring(R, h), its top end gone in under half of that
 * (air, clothes and carpets take the treble first; a tail that keeps it hisses).
 */
export function echo(rate: number, R: number, h: number, rnd: Rnd = Math.random): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  const t60 = ring(R, h), n = Math.ceil(rate * Math.min(1.5, t60 * 1.08)), out: Float32Array<ArrayBuffer>[] = [];
  // [how much further the sound has gone (m), how loud, how far to one side]
  const up = 2 * Math.max(0.6, h - 1.55), bounces = [[1.6, 0.5, 0.1], [up, 0.42, -0.15], [R * 0.72, 0.4, 0.75], [R * 0.95, 0.36, -0.8], [R * 1.25, 0.28, 0.5], [R * 0.95 + up, 0.2, -0.45], [R * 1.7, 0.18, -0.7], [R * 1.9 + up, 0.12, 0.6]];
  const from = Math.min(0.045, up / SOUND + 0.008), low = 1 - Math.exp((-TAU * 800) / rate), rumble = 1 - Math.exp((-TAU * 130) / rate);
  for (const side of [-1, 1]) {
    const d = new Float32Array(n);
    const fall = 10 ** (-3 / (rate * t60)), top = 10 ** (-3 / (rate * t60 * 0.42)), i0 = Math.round(from * rate), swell = 0.03 * rate, end = rate * 0.05;
    let lo = 0, slow = 0, late = 0, a0 = 1.9 * fall ** i0, a1 = 0.55 * top ** i0;
    for (let i = i0; i < n; i++) {
      const w = rnd() * 2 - 1;
      lo += (w - lo) * low;
      const x = (lo * a0 + (w - lo) * a1) * Math.min(1, (i - i0) / swell) * Math.min(1, (n - i) / end);
      a0 *= fall; a1 *= top;
      slow += (x - slow) * rumble;
      d[i] = x - slow; late += d[i] * d[i];
    }
    // (the bounces are a third of it: they're what says how near the walls are)
    let early = 0;
    for (const [, g, p] of bounces) early += (g * (1 + side * p * 0.6)) ** 2;
    const a = Math.sqrt((WET * 0.66) / late), b = Math.sqrt((WET * 0.34) / early);
    for (let i = 0; i < n; i++) d[i] *= a;
    for (const [far, g, p] of bounces) {
      // each a soft tick (a wall is not a mirror), a hair earlier in the ear it's nearer to
      const at = ((far / SOUND) - side * p * 0.0003) * rate, amp = g * (1 + side * p * 0.6) * b;
      for (let k = -4; k <= 4; k++) { const i = Math.round(at) + k; if (i >= 0 && i < n) d[i] += amp * 0.68 * Math.exp(-(k * k) / 3); }
    }
    out.push(d);
  }
  return out as [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>];
}

/** a scrap of one clip in the murmur: which clip, when it starts in the loop, from where in the clip, for how long */
export interface Scrap { k: number; at: number; from: number; dur: number; gain: number; rate: number }
/**
 * Who's talking in the murmur: `people` voices going at once for `secs` seconds, each a run of scraps of the floor's
 * clips (`lengths`, s) with a breath between them. A scrap is a second or two at most and never runs on into what came
 * next in its clip, and each voice is shifted a little, so a few real voices make a roomful and nobody can be followed.
 */
export function walla(lengths: readonly number[], secs: number, people: number, rnd: Rnd = Math.random): Scrap[] {
  const out: Scrap[] = [], usable = lengths.map((d, k) => [d, k]).filter(([d]) => d > 0.9);
  if (!usable.length) return out;
  for (let p = 0; p < people; p++) {
    const rate = 0.9 + 0.2 * ((p + rnd() * 0.6) / people), gain = 0.55 + rnd() * 0.45;
    let t = -rnd() * 1.2, last = -1;
    while (t < secs) {
      let j = Math.floor(rnd() * usable.length);
      if (usable.length > 1 && usable[j][1] === last) j = (j + 1) % usable.length;
      const [d, k] = usable[j], dur = Math.min(d * 0.8, 0.7 + rnd() * 1.1), from = rnd() * (d - dur);
      last = k;
      out.push({ k, at: t, from, dur, gain, rate });
      t += dur / rate + 0.06 + rnd() * rnd() * 0.7;
    }
  }
  return out;
}

/** One loop out of a recording a little longer than it: its end runs into its own beginning, with no seam. */
export function seamless(x: Float32Array, n: number, level = 0.1): Float32Array<ArrayBuffer> {
  const out = new Float32Array(n), over = Math.min(x.length - n, n >> 1);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    out[i] = i < over ? x[i] * Math.sin((i / over) * (Math.PI / 2)) + x[n + i] * Math.cos((i / over) * (Math.PI / 2)) : x[i];
    sum += out[i] * out[i];
  }
  const g = level / Math.max(1e-5, Math.sqrt(sum / n));
  for (let i = 0; i < n; i++) out[i] *= g;
  return out;
}
