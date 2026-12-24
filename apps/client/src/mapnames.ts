// The names on the open map (minimap.ts): which words a table goes by there, and where they fit, so that no name lies over
// another, over the key or a lit table, or runs off the edge. Pure numbers: no canvas, no page.

export interface Box { x: number; y: number; w: number; h: number }
/** a table on the map: its middle, how big it's drawn there, and how wide its name is (px) */
export interface Named { x: number; y: number; r: number; w: number }

/** how tall a name is (px) */
export const NAME_H = 14;

/** A table's words, short enough for the map: cut between words, and said to be cut. Without its quotation marks: cut, it
 *  would keep one of a pair. (An apostrophe is none: a single one goes only as the second of a pair it began with.) */
export function mapName(gist: string, most = 22): string {
  const t = gist.replace(/["“”]/g, '').trim(), g = /^['‘’]/.test(t) ? t.slice(1).replace(/['’](?!\w)/, '').trim() : t;
  if (g.length <= most) return g;
  const cut = g.slice(0, most), at = /\s/.test(g[most]) ? most : cut.search(/\s\S*$/);
  return `${(at > 0 ? cut.slice(0, at) : cut).replace(/[\s,.;:–—-]+$/, '')}…`;
}

const over = (a: Box, b: Box, pad: number) => a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;
const onto = (a: Box, x: number, y: number, r: number) => Math.hypot(Math.max(a.x - x, 0, x - a.x - a.w), Math.max(a.y - y, 0, y - a.y - a.h)) < r;

/**
 * Where each name goes, the first of them first (null: there's no room for it by its table, and a map with fewer names is
 * better than one with two on top of each other): under its table, over it, or beside it, slid along to stay on the disc
 * (`s`: its middle and its radius) as long as it still touches its table's column. `keep`: what's on the map already;
 * `lit`: the tables with somebody at them, which no other name may cover.
 */
export function placeNames(names: readonly Named[], s: number, keep: readonly Box[], lit: readonly { x: number; y: number; r: number }[]): (Box | null)[] {
  const taken: Box[] = [...keep], out: (Box | null)[] = [];
  /** the furthest left a box this wide may start at this height, and the furthest right */
  const span = (y: number, w: number) => { const far = Math.max(Math.abs(y - s), Math.abs(y + NAME_H - s)), c = Math.sqrt(Math.max(0, (s - 6) ** 2 - far * far)); return [s - c, s + c - w] as const; };
  for (const n of names) {
    let put: Box | null = null;
    for (const [x0, y, slides] of [[n.x - n.w / 2, n.y + n.r + 3, true], [n.x - n.w / 2, n.y - n.r - 3 - NAME_H, true], [n.x + n.r + 4, n.y - NAME_H / 2, false], [n.x - n.r - 4 - n.w, n.y - NAME_H / 2, false]] as const) {
      const [a, b] = span(y, n.w), x = slides ? Math.max(a, Math.min(b, x0)) : x0;
      if (b < a || x < a || x > b || (slides && (x > n.x + n.r || x + n.w < n.x - n.r))) continue;
      const box = { x, y, w: n.w, h: NAME_H };
      if (taken.some((t) => over(box, t, 2)) || lit.some((t) => (t.x !== n.x || t.y !== n.y) && onto(box, t.x, t.y, t.r))) continue;
      put = box; break;
    }
    if (put) taken.push(put);
    out.push(put);
  }
  return out;
}
