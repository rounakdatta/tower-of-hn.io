// What stands between you and the tower.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { above, blocks, floorY, LOBBY_H, PANES, POSTS, R, TOWER_TOP, windows, type Block } from './city.ts';

/** does the way from p to q go through this building */
function through(b: Block, p: number[], q: number[]) {
  const c = Math.cos(b.turn), s = Math.sin(b.turn), to = (v: number[]) => { const x = v[0] - b.x, z = v[2] - b.z; return [x * c - z * s, v[1], x * s + z * c]; };
  const from = to(p), at = to(q), lo = [-b.w / 2, 0, -b.d / 2], hi = [b.w / 2, b.h, b.d / 2]; let t0 = 0, t1 = 1;
  for (let k = 0; k < 3; k++) {
    const d = at[k] - from[k]; if (!d) { if (from[k] < lo[k] || from[k] > hi[k]) return false; continue; }
    const a = (lo[k] - from[k]) / d, e = (hi[k] - from[k]) / d; t0 = Math.max(t0, Math.min(a, e)); t1 = Math.min(t1, Math.max(a, e));
  }
  return t0 <= t1;
}

test('whichever floor you look at, from whichever side and however far off, no building stands in front of it or round you; and it\'s a city still', () => {
  const city = blocks(), hidden: string[] = [];
  for (const out of [20, 32, 42, 44, 50, 56, 62, 70, 80, 95, 120]) {
    const near = city.filter((b) => Math.hypot(b.x, b.z) < out + 9);
    for (const floor of [0, 9, 17, 21, 25, 28, 29]) for (let n = 0; n < 240; n++) {
      const a = (n / 240) * Math.PI * 2, y = floorY(floor), you = [Math.sin(a) * out, y + above(y, out), Math.cos(a) * out];
      for (const side of [-0.7, 0, 0.7]) if (near.some((b) => through(b, you, [Math.sin(a + side) * R, y, Math.cos(a + side) * R]))) { hidden.push(`floor ${floor + 1} from ${out} m, ${Math.round(a * 180 / Math.PI)}°`); break; }
    }
  }
  assert.deepEqual(hidden.slice(0, 5), [], `hidden from ${hidden.length} places`);
  // (three thousand people's hall is 43 m from its middle to its glass: building.ts)
  assert.deepEqual(city.filter((b) => Math.hypot(b.x, b.z) - Math.hypot(b.w, b.d) / 2 < 43 && b.h > LOBBY_H).map((b) => b.h), [], 'none of it inside a hall, on any floor');
  // (nothing in the way is easy with no city: it stands close round the tower, and high further off)
  assert.ok(city.filter((b) => Math.hypot(b.x, b.z) < 60).length > 25, 'buildings round the tower');
  assert.ok(city.filter((b) => b.h > 30).length > 50 && Math.max(...city.map((b) => b.h)) > TOWER_TOP * 0.6, 'high ones');
});

test('from whichever side you come, there\'s a window close by to go in through: the middle of its glass, and no post behind it', () => {
  const TAU = Math.PI * 2, m = (turn: number) => turn * TAU * R; let furthest = 0;
  for (let n = -400; n <= 400; n++) {
    const yaw = (n / 400) * TAU * 1.5, ways = windows(yaw);
    furthest = Math.max(furthest, Math.abs(ways[0] - yaw) * R);
    ways.forEach((w, k) => {
      const turn = w / TAU, pane = (((turn * PANES) % 1) + 1) % 1, post = Math.abs(turn * POSTS - Math.round(turn * POSTS)) / POSTS;
      assert.ok(Math.abs(pane - 0.5) < 1e-6, `yaw ${yaw}: ${pane} of the way across its window`); assert.ok(m(post) > 0.2, `yaw ${yaw}: a post ${m(post)} m off`);
      if (k) assert.ok(Math.abs(w - yaw) >= Math.abs(ways[k - 1] - yaw) - 1e-9, 'the nearest first');
    });
    assert.ok(ways.length > PANES / 3 && new Set(ways.map((w) => w.toFixed(6))).size === ways.length, `${ways.length} of them, each once`);
    assert.ok(Math.max(...ways) - Math.min(...ways) < TAU, 'once round');
  }
  assert.ok(furthest < 0.55, `${furthest} m along the glass at most`);
});
