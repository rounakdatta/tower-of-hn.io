// The tower's measurements, the city it stands in, and how high you stand to look over that. (No three.js: city.test.ts.)
import { smooth01 } from './util.ts';

export const FLOORS = 30, FLOOR_H = 2.4, R = 7, LOBBY_H = 4.2;
/** the posts in the glass of its own rooms, and the windows a floor has seen from outside, all the way round */
export const POSTS = 56, PANES = 132;
/** The ways through the tower's glass, the nearest to `yaw` first (which way out from the middle each is): the middle of every
 *  window that has no post behind it. (Two flights in five went through the frame, or a post: for a moment that was all there was.) */
export function windows(yaw: number): number[] {
  const turn = yaw / (2 * Math.PI), first = Math.floor(turn * PANES) - PANES / 2;
  return Array.from({ length: PANES }, (_, k) => (first + k + 0.5) / PANES)
    .filter((w) => Math.abs(w * POSTS - Math.round(w * POSTS)) / POSTS > 0.2 / (2 * Math.PI * R))
    .sort((a, b) => Math.abs(a - turn) - Math.abs(b - turn)).map((w) => w * 2 * Math.PI);
}
export const floorY = (rank: number) => LOBBY_H + (FLOORS - 1 - rank) * FLOOR_H + FLOOR_H / 2;
export const TOWER_TOP = LOBBY_H + FLOORS * FLOOR_H;

/** a building: where its middle stands, how wide, deep and high it is, and how far it's turned */
export interface Block { x: number; z: number; w: number; d: number; h: number; turn: number }

/** The city's buildings, the same ones every time. None is higher than the eye of whoever stands just beyond it and looks at
 *  the tower's bottom floor: as high beside the tower as anywhere, they hid that floor from nearly half of all sides, and
 *  from one side in ten you were inside one. The nearest are lower than any floor: a hall, once you're in it, is wider than
 *  the tower, and stands over them. */
export function blocks(n = 640): Block[] {
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  return Array.from({ length: n }, () => {
    let x = 0, z = 0;
    for (let tries = 0; tries < 20; tries++) {
      // snap to blocks between streets so buildings never sit on a road
      x = (Math.round((rnd() - 0.5) * 34) + 0.5) * 14 + (rnd() - 0.5) * 6;
      z = (Math.round((rnd() - 0.5) * 34) + 0.5) * 14 + (rnd() - 0.5) * 6;
      if (Math.hypot(x, z) > 30) break;
    }
    const far = Math.hypot(x, z), w = 5 + rnd() * 6, d = 5 + rnd() * 6;
    const h = 5 + Math.pow(rnd(), 2.3) * (far < 90 ? 30 : 46) + (far > 160 ? rnd() * 20 : 0);
    return { x, z, w, d, h: Math.min(h, Math.max(4, far * 0.6 - 26.4)), turn: rnd() < 0.85 ? 0 : rnd() * 0.5 };
  });
}

/** How far above the height it looks at (`y`) the tower's camera stands, `d` metres out. Further out than usual the city's
 *  roofs come between, so it's higher there; by the upper floors it's over them anyway. */
export const above = (y: number, d: number) => d * 0.1 + Math.max(0, d - 44) * 0.45 * (1 - smooth01((y - floorY(FLOORS - 1)) / 34));
