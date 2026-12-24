// Captions as they're said: a comment's words a line at a time, each line short enough to take in at a glance and broken
// where the sentence breaks, and where on the screen they go: beside whoever is talking, never over anyone's face, or under
// everything when there's no room. Numbers only: ui.ts writes them.

/** words from..to (not including `to`) */
export interface Line { from: number; to: number }

/** a line may end after these without a jolt: a sentence, then a clause */
const FULL = /[.!?…]["'”’)\]]*$/, PART = /[,;:—–-]["'”’)\]]*$/;
/** and just before these: they start what comes next */
const OPENS = new Set('and but or so because that which who when where while if than as with without for from into about after before until like though although unless'.split(' '));

/**
 * The words in lines of at most `most` letters: as few breaks as it takes, at the ends of sentences and clauses first,
 * and no line left with a word or two of its own. Always the same lines for the same words.
 */
export function captionLines(words: readonly string[], most: number): Line[] {
  const n = words.length, best = new Float64Array(n + 1).fill(Infinity), cut = new Int32Array(n + 1);
  best[0] = 0;
  for (let to = 1; to <= n; to++) {
    let len = -1, over = 0;                              // (sentences that end inside the line: the next one is better off on its own)
    for (let from = to - 1; from >= 0; from--) {
      len += words[from].length + 1;
      if (from < to - 1 && FULL.test(words[from])) over++;
      if (len > most && from < to - 1) break;            // (one word longer than a line has a line to itself)
      const w = words[to - 1], end = to === n ? 0 : FULL.test(w) ? 0 : PART.test(w) ? 0.7 : OPENS.has(words[to].toLowerCase()) ? 1.6 : 3.4;
      // (short lines cost, the shorter the more: a line is worth having for about half its length)
      const slack = Math.max(0, 1 - len / (most * 0.62)), cost = best[from] + 1.15 + end + over * 2 + slack * slack * 4;
      if (cost < best[to]) { best[to] = cost; cut[to] = from; }
    }
  }
  const out: Line[] = [];
  for (let to = n; to > 0; to = cut[to]) out.push({ from: cut[to], to });
  return out.reverse();
}
/** which of the lines word k is in */
export function lineOfWord(lines: readonly Line[], k: number) {
  for (let i = 0; i < lines.length; i++) if (k < lines[i].to) return i;
  return lines.length - 1;
}

/**
 * Whose name goes with a line: whoever's mouth is moving. Words quoted from the comment they answer come in that person's
 * voice: at a table with them there they say them themselves, anywhere else whoever is quoting reads them out, and the
 * caption says whose they are (it used to give the quoted name to the face beside it).
 */
export const sayer = (clip: { who: string }, by: string, mouth?: string): { name: string; quoting?: string } =>
  clip.who === by || clip.who === mouth ? { name: clip.who } : { name: by, quoting: clip.who };

/** a head on the screen: its middle and radius (px) */
export interface Face { x: number; y: number; r: number }
export interface Box { x: number; y: number; w: number; h: number }
const over = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const hits = (b: Box, q: Face) => { const dx = q.x - Math.max(b.x, Math.min(q.x, b.x + b.w)), dy = q.y - Math.max(b.y, Math.min(q.y, b.y + b.h)); return dx * dx + dy * dy < q.r * q.r; };
/** How much of the most covered face a box lies over (0..1), of those bigger than `nearer`: heads nearer than what the box is
 *  about. A sign over a table is on the page, so it was written across the forehead of whoever stood in front of the table. */
export function across(b: Box, faces: readonly Face[], nearer: number): number {
  let most = 0;
  for (const f of faces) {
    if (f.r <= nearer) continue;
    const w = Math.min(b.x + b.w, f.x + f.r) - Math.max(b.x, f.x - f.r), h = Math.min(b.y + b.h, f.y + f.r) - Math.max(b.y, f.y - f.r);
    if (w > 0 && h > 0) most = Math.max(most, (w * h) / (4 * f.r * f.r));
  }
  return most;
}
/** Where a caption can be, best first: beside the head, beside it but up over the neighbours, or above it. The number is kept
 *  between calls: odd ones are on the right (or above), even ones on the left; 0 is nowhere yet. */
export type Spot = 0 | 1 | 2 | 3 | 4 | 5;
export const leftOf = (s: Spot) => s === 2 || s === 4;
/**
 * Where a caption w by h goes for whoever is talking: where it is already (`was`), if that still works; otherwise beside
 * them, on the side with more room first. Not over anyone's face, nor a table's sign, and inside `safe`. Null: nowhere good
 * (it goes under everything).
 */
export function besideHead(w: number, h: number, head: Face, others: readonly Face[], safe: Box, was: Spot, signs: readonly Box[] = []): { spot: Spot; x: number; y: number } | null {
  if (head.x < safe.x || head.x > safe.x + safe.w || head.y < safe.y - head.r || head.y > safe.y + safe.h + head.r) return null;
  const gap = Math.max(14, head.r * 0.32), right = head.x < safe.x + safe.w / 2, order: Spot[] = right ? [1, 2, 3, 4, 5] : [2, 1, 4, 3, 5];
  const at = (s: Spot, low = 0) => {
    const x = s === 5 ? head.x - w / 2 : leftOf(s) ? head.x - head.r - gap - w : head.x + head.r + gap;
    const y = s === 5 ? head.y - head.r - gap - h : s > 2 ? head.y - head.r * 0.35 - h : head.y - h / 2 + low;
    // (above them it may slide along to stay in the picture; beside them, up and down)
    const bx = s === 5 ? Math.max(safe.x, Math.min(safe.x + safe.w - w, x)) : x, by = s < 3 ? Math.max(safe.y, Math.min(safe.y + safe.h - h, y)) : y;
    if (bx < safe.x || bx + w > safe.x + safe.w || by < safe.y || by + h > safe.y + safe.h) return null;
    const box = { x: bx, y: by, w, h };
    return others.some((q) => hits(box, q)) || signs.some((q) => over(box, q)) ? null : { spot: s, x: bx, y: by };
  };
  // (words taller than the head they're beside can start level with the top of it instead: their table's lamp, or a sign over
  // them, is in the way of the first line only)
  const down = h / 2 - head.r, lower = (s: Spot) => (s < 3 && down > 0 ? at(s, down) : null);
  if (was) { const p = at(was) ?? lower(was); if (p) return p; }
  for (const s of order.slice(0, 2)) { const p = at(s); if (p) return p; }
  for (const s of order) { const p = lower(s) ?? at(s); if (p) return p; }
  return null;
}
