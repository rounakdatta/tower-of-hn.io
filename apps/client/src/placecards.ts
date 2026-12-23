// Place cards: in front of everyone who has a chair, a small folded card with their name on both sides, at the tables near
// you, so you can see who is who without pointing at anyone. A card stands up when its person comes in (or you come near)
// and lies down when they go. One instanced draw of four triangles a card; the names are cells of one canvas, drawn again
// only when a card changes hands.
import * as THREE from 'three/webgpu';
import { float, instanceIndex, mod, floor as tfloor, texture, uv, vec2 } from 'three/tsl';
import { cardOf, cardsNear, type Plan } from './building.ts';
import { lookOf } from './figure.ts';
import { easeOut } from './util.ts';
import { TABLE_TOP, TALL_TOP, type HallView } from './hallview.ts';

/** cards at most (four eight-seat tables' worth), and how near the lens a table's are out (m, to its middle) */
const CARDS = 32, NEAR = 7;
/** a card: half its width, its height, half its depth at the foot (m). As big as the ones on a panel's table: a dinner
 *  table's can't be read from across the room */
const HW = 0.15, H = 0.098, HD = 0.034;
/** the canvas: cells across and down, a cell's size (px; the card's own shape) */
const COLS = 4, ROWS = CARDS / COLS, CW = 256, CH = 88;

interface Card { who: number; table: number; x: number; y: number; z: number; facing: number; up: number; want: boolean }

export class PlaceCards {
  readonly mesh: THREE.InstancedMesh;
  private cards: Card[] = Array.from({ length: CARDS }, () => ({ who: -1, table: -1, x: 0, y: 0, z: 0, facing: 0, up: 0, want: false }));
  private g: CanvasRenderingContext2D;
  private tex: THREE.CanvasTexture;
  private lookIn = 0;
  private plan: Plan | null = null;
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private p = new THREE.Vector3(); private s = new THREE.Vector3();
  private yAxis = new THREE.Vector3(0, 1, 0);

  /** `scale`: of the canvas (a phone's picture has no use for all of it); `calm`: cards appear, they don't stand up */
  constructor(private hall: HallView, scale = 1, private calm = false) {
    const c = document.createElement('canvas');
    c.width = COLS * CW * scale; c.height = ROWS * CH * scale;
    this.g = c.getContext('2d')!;
    this.g.scale(scale, scale);
    this.g.fillStyle = PAPER; this.g.fillRect(0, 0, COLS * CW, ROWS * CH);
    this.tex = new THREE.CanvasTexture(c);
    this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 4;
    const geo = new THREE.BufferGeometry(), at = (side: 1 | -1) => [-HW * side, 0, HD * side, HW * side, 0, HD * side, HW * side, H, 0, -HW * side, H, 0];
    const slope = Math.hypot(H, HD), up = HD / slope, out = H / slope;
    geo.setAttribute('position', new THREE.Float32BufferAttribute([...at(1), ...at(-1)], 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute([1, -1].flatMap((side) => [0, 1, 2, 3].flatMap(() => [0, up, out * side])), 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1], 2));
    geo.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
    const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.9 });
    const i = float(instanceIndex), cell = vec2(mod(i, COLS), float(ROWS - 1).sub(tfloor(i.div(COLS))));
    mat.colorNode = texture(this.tex, cell.add(uv()).div(vec2(COLS, ROWS))).rgb;
    mat.maskNode = hall.inside();
    this.mesh = new THREE.InstancedMesh(geo, mat, CARDS);
    this.mesh.frustumCulled = false; this.mesh.count = 0;
    hall.group.add(this.mesh);
  }

  /** Every frame: whose cards are out (looked at four times a second), each on its way up or down. */
  update(plan: Plan | null, eye: THREE.Vector3, here: (who: number) => boolean, now: number, dt: number) {
    if (plan !== this.plan) { this.plan = plan; this.lookIn = 0; for (const c of this.cards) { c.who = c.table = -1; c.up = 0; } this.mesh.count = 0; }
    if (!plan) return;
    if (now >= this.lookIn || now < this.lookIn - 1) { this.lookIn = now + 0.25; this.choose(plan, eye, here); }
    let moved = false, n = 0;
    this.cards.forEach((c, i) => {
      if (c.who < 0) return;
      const up = this.calm ? +c.want : Math.max(0, Math.min(1, c.up + (c.want ? dt : -dt) / 0.4));
      if (up !== c.up) { c.up = up; this.place(i, c); moved = true; }
      if (!c.want && !up) c.who = c.table = -1; else n = i + 1;
    });
    if (moved) { this.mesh.instanceMatrix.needsUpdate = true; this.mesh.count = n; }
  }
  private choose(plan: Plan, eye: THREE.Vector3, here: (who: number) => boolean) {
    const want = cardsNear(plan, eye.x, eye.z, NEAR, CARDS, here, (k) => this.cards.some((c) => c.table === k && c.want));
    for (const c of this.cards) c.want = c.who >= 0 && want.some((w) => w.who === c.who);
    for (const w of want) {
      if (this.cards.some((c) => c.who === w.who)) continue;
      const i = this.cards.findIndex((c) => c.who < 0);
      if (i < 0) break;                                    // (all still lying down: next time)
      const t = plan.tables[w.table], at = cardOf(t, t.seats[w.seat]);
      Object.assign(this.cards[i], at, { who: w.who, table: w.table, y: t.tall ? TALL_TOP : TABLE_TOP, up: 0, want: true });
      this.write(i, plan.people[w.who].name, t.tall ? LAMPLIT : PAPER);
    }
  }
  private place(i: number, c: Card) {
    this.mesh.setMatrixAt(i, this.m.compose(this.p.set(c.x, c.y, c.z), this.q.setFromAxisAngle(this.yAxis, c.facing), this.s.set(1, Math.max(1e-4, easeOut(c.up)), 1)));
  }
  /** the name, as large as fits, over a line in the colour they wear (as their name has in the caption) */
  private write(i: number, name: string, paper: string) {
    const g = this.g, x = (i % COLS) * CW, y = Math.floor(i / COLS) * CH;
    g.fillStyle = paper; g.fillRect(x, y, CW, CH);
    g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    let size = 48;
    const font = () => { g.font = `650 ${size}px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif`; };
    font();
    const wide = g.measureText(name).width;
    if (wide > CW - 28) { size = Math.max(20, Math.floor((size * (CW - 28)) / wide)); font(); }
    g.fillStyle = '#2a211b'; g.fillText(name, x + CW / 2, y + 39 + size * 0.34, CW - 16);
    const w = Math.min(CW - 40, g.measureText(name).width * 0.7);
    g.fillStyle = `#${lookOf(name).outfit.getHexString()}`; g.fillRect(x + (CW - w) / 2, y + 69, w, 4);
    this.tex.needsUpdate = true;
  }

  /** Whose card a ray (world space) meets first, and how far along; null: none. */
  pick(ray: THREE.Ray): { who: number; far: number } | null {
    let best: { who: number; far: number } | null = null;
    const y0 = this.hall.group.position.y, { origin: o, direction: d } = ray;
    for (const c of this.cards) {
      if (c.who < 0 || c.up < 0.5) continue;
      // the upright plane through its fold: across it, and up it
      const nx = Math.sin(c.facing), nz = Math.cos(c.facing), k = d.x * nx + d.z * nz, far = k ? ((c.x - o.x) * nx + (c.z - o.z) * nz) / k : -1;
      if (far <= 0 || (best && far > best.far)) continue;
      const x = o.x + d.x * far - c.x, z = o.z + d.z * far - c.z, y = o.y + d.y * far - y0 - c.y;
      if (Math.abs(x * nz - z * nx) < HW + 0.01 && y > -0.01 && y < H + 0.015) best = { who: c.who, far };
    }
    return best;
  }

  /** (for checks) the cards that are out: whose, at which table, where, and how far up */
  state() { return this.cards.filter((c) => c.who >= 0).map((c) => ({ name: this.plan!.people[c.who].name, table: c.table, x: c.x, z: c.z, up: c.up, want: c.want })); }
}

const PAPER = '#ece2d0';
/** at a high table a card stands right under the light: the same paper came out white, and the name burnt away with it */
const LAMPLIT = '#8b8172';
