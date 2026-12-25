// The people who act: whoever is speaking, whoever is at the table with them, anyone on their way across the room. Each is
// a list of numbers (a face, a head, two hands, how far out of their chair they are) that eases toward what the performer
// asks for; pose.ts makes a body of them, figure.ts draws it. Everyone else in the hall is the audience (audience.ts),
// drawn by the same shaders from the same looks. Per-frame CPU work only touches people who are doing something.
import * as THREE from 'three/webgpu';
import { attribute, int, ivec2, textureLoad, texture, float, vec3 } from 'three/tsl';
import { hash32 } from './util.ts';
import { R, ROOM } from './world.ts';
import { bodyGeo, headGeo, hairGeo, shadeGeo, bodyMaterial, headMaterial, hairMaterial, shadeMaterial, lookOf, writeLook, LOOK, type Look, type N, type Person as Drawn } from './figure.ts';
import { QUICK } from './heads.ts';
import { ask, BONES, BONE, LIMBS, SEAT_LIFT, gesturing, paceOf, restInto, restsOf, shifted, solve, stance, type Busy } from './pose.ts';
export { lookOf, type Look } from './figure.ts';
/** how much of a smile someone has when nothing's going on (audience.ts says the same in the shader) */
export const restingSmile = (phase: number) => 0.08 + phase * 0.22;

export const MAX_PEOPLE = 220;
/** past this many slots, someone stepping in takes the slot of someone who stepped back out (CROWD_V2) */
const SLOTS_SOFT = 72;

export interface Pose {
  pos: THREE.Vector3; facing: number; seated: boolean;
}

/** Everything someone does, as numbers, and how each follows its target: how fast (per second), and whether it has
 *  weight (a head, a hand: it speeds up and slows down) or just goes (an eyelid, a lip). */
const EASE = {
  // the mouth (say.ts already moves it as a mouth moves): how open; wide or round; lips pressed; teeth on the lip or tongue
  // up; how far the jaw has dropped
  open: [48, 0], wide: [42, 0], press: [48, 0], bite: [48, 0], jaw: [22, 0],
  // the eyes: the upper lid (1 at rest), the lower one raised, the upper ones slanted in anger, closed into smiling arcs, a
  // blink (0..1), how much more often than usual they blink, where they look (-1..1)
  lid: [7, 0], low: [8, 0], lidTilt: [5, 0], happy: [9, 0], shut: [120, 0], blinkRate: [120, 0], gaze: [28, 0], gazeY: [28, 0],
  // brows (both; one of them: + left; inner ends up in worry, down when cross), the corners of the mouth, one corner (+ left)
  brow: [13, 0], browAsym: [9, 0], browIn: [6, 0], smile: [6, 0], smileAsym: [6, 0], teeth: [10, 0], blush: [3, 0], flush: [2.5, 0],
  // the head, then the body: turned from the feet, out of the chair, shaken by a laugh, shoulders up
  yaw: [8.5, 1], nod: [14, 1], tilt: [6.5, 1], lean: [5.5, 1], turn: [6, 1], stand: [8, 1], bounce: [9, 0], shrug: [9, 1],
  // each hand: how much it's doing something (0: at rest), where the wrist is (from the middle of the head, the way the
  // shoulders face), and which way the palm faces
  holdL: [9, 1], lx: [12, 1], ly: [12, 1], lz: [12, 1], lpx: [12, 1], lpy: [12, 1], lpz: [12, 1],
  holdR: [9, 1], rx: [12, 1], ry: [12, 1], rz: [12, 1], rpx: [12, 1], rpy: [12, 1], rpz: [12, 1],
} as const satisfies Record<string, readonly [rate: number, weight: 0 | 1]>;
type Field = keyof typeof EASE;
const FIELDS = Object.keys(EASE) as Field[], NF = FIELDS.length, RATE = FIELDS.map((f) => EASE[f][0] as number), HEAVY = FIELDS.map((f) => EASE[f][1] === 1), STAND_F = FIELDS.indexOf('stand');
/** how fast each may go, at the most (per second): a head, and slower than that the shoulders. Asked to look over their
 *  other shoulder, somebody whipped round at 700 degrees a second. (The rest: as fast as it likes) */
const TURNS = QUICK * 0.67, TOP = FIELDS.map((f) => (f === 'yaw' ? QUICK : f === 'turn' ? TURNS : 1e9));
/** Live expression of one person. The numbers live in one typed array (a plain object's fractions get re-boxed on every
 *  write in V8, which made garbage every frame), with names on them. */
export type Expr = { [K in Field]: number } & { readonly v: Float64Array };
class Numbers { readonly v = new Float64Array(NF); }
FIELDS.forEach((f, k) => Object.defineProperty(Numbers.prototype, f, { get(this: Numbers) { return this.v[k]; }, set(this: Numbers, x: number) { this.v[k] = x; } }));
export const expr = (o: Partial<Record<Field, number>> = {}): Expr => Object.assign(new Numbers() as unknown as Expr, NEUTRAL_AT, o);
const NEUTRAL_AT: Partial<Record<Field, number>> = { lid: 1, smile: 0.15 };
export const NEUTRAL: Expr = expr();
const HANDS = FIELDS.indexOf('holdL');
/** Everything a person was asked to do, taken back: a calm listener, hands at rest (where a hand was stays as it is: it
 *  goes back to its rest from there). */
export function relax(t: Expr) { const v = t.v, n = NEUTRAL.v; for (let k = 0; k < HANDS; k++) v[k] = n[k]; t.holdL = t.holdR = 0; }
/** both hands hanging at their sides, as a walker's do */
const AT_SIDES = { lx: -0.215, ly: -0.765, lz: 0.02, lpx: 1, lpy: 0, lpz: 0, rx: 0.215, ry: -0.765, rz: 0.02, rpx: -1, rpy: 0, rpz: 0 };

/** Someone on their way across the room: the points ahead of them, and what to do on arrival. Their numbers that
 *  change every frame live in `n` (a Float64Array: plain object fields holding fractions get re-boxed on every write
 *  in V8, which made garbage each frame): pace (eased: people speed up and slow down), progress toward the
 *  next point (to notice a blocked way), where this frame's step started (NaN: not stepping), which way round
 *  things they go (1: the other way, after being held up), and how fast they're turning (rad/s). */
interface Walk { path: THREE.Vector3[]; speed: number; face: number; onArrive?: () => void; n: Float64Array }
const W_V = 0, W_BEST = 1, W_STUCK = 2, W_X0 = 3, W_Z0 = 4, W_SIDE = 5, W_SPIN = 6;
interface Person {
  name: string; look: Look; pose: Pose; expr: Expr; target: Expr; walk?: Walk;
  /** how fast each number with weight is changing */
  speed: Float64Array;
  /** how far round a step they are (radians), and how long the step is (m; 0: standing still); and how far the whole of them
   *  is still turned from the way they face, just arrived somewhere, and how fast that's going (rad, rad/s) */
  gait: Float64Array;
  /** the poses they rest in (pose.ts) */
  rests: number[];
  /** a standing person stepped aside to let someone squeeze past (room space, metres); it eases back to nothing */
  shove?: { x: number; z: number };
  /** not in the room just now (CROWD_V2: back at their place in the audience, drawn there): not drawn, in nobody's
   *  way, their slot kept for when they come forward again */
  hidden?: boolean;
  /** how much of them there is to see (0..1): someone stepping out of the audience, or back into it, is a moment fading */
  see: number;
}

/** How far each hair style reaches from the head's centre, sideways (the head itself is 0.2 m): what a head needs. */
const HEAD_ROOM = [0.2, 0.215, 0.22, 0.215, 0.23, 0.245];
const headRoom = (p: Person) => HEAD_ROOM[p.look.style] ?? 0.215;
/** How much of the floor someone's body takes (a disc): their shoulders, and a chair behind them if they're seated. */
const bodyRoom = (p: Person) => 0.215 * p.look.width + (p.pose.seated ? 0.06 : 0);
/** What a walker steers round: the wider of body and head. */
function roomOf(p: Person) { return Math.max(bodyRoom(p), headRoom(p)); }
const SHOVE_MAX = 0.25;           // how far someone standing steps aside for a passer-by
const COMING = 0.2;               // somebody with less of them than this to see is only just appearing
const HURRY = 2;                  // the fastest anybody gets out of anybody's way (m/s)
/** lengths without Math.hypot: it's a variadic built-in that optimised code doesn't inline, so every call boxed its
 *  numbers into garbage (thousands a frame here); these compile to a few multiplies and one sqrt */
const len = (x: number, z: number) => Math.sqrt(x * x + z * z);
const S_X = 0, S_Z = 1, S_ME = 2, S_WX = 3, S_WZ = 4, S_VX = 5, S_VZ = 6, S_EASE = 7, S_SIDE = 8;   // a walker's steering, in Crowd.sv
const len3 = (x: number, y: number, z: number) => Math.sqrt(x * x + y * y + z * z);

/** a row of the actors' texture: every bone (two texels each), where they stand and which way they face, the face (five) */
const T_PLACE = BONES * 2, T_FACE = T_PLACE + 1, TEXELS = T_FACE + 5;
/** how much of them is drawn: the left hand's spare number (the right hand's is its mug) */
const T_SEE = BONE.handL * 2;
/** seconds that fade takes: as long as their copy in the audience takes to do the opposite */
const FADE = 0.35;
/** radians of nod for 1 of `nod` */
const NOD = 0.35;
/** closer than this someone is drawn in full (m) */
const NEAR = 5;
/** shadows on the floor go down after the floor and its pools of light, before anything else see-through */
export const SHADE_ORDER = 2;
const blank = () => new THREE.DataTexture(new Float32Array(4), 1, 1, THREE.RGBAFormat, THREE.FloatType);

export class Crowd {
  group = new THREE.Group();
  people: Person[] = [];
  /** prefers-reduced-motion: nobody shifts about for the sake of it */
  calm = false;
  /** what's drawn, a row per person: the pose and the face (TEXELS), and the look (LOOK) */
  private act = new Float32Array(0);
  private who = new Float32Array(0);
  private rows = 0;
  private readonly u = { act: texture(blank()), who: texture(blank()) };
  /** per level of detail: a body, a head, a head of hair, and which rows they're drawn for */
  private lods: { meshes: THREE.Mesh[]; pid: THREE.InstancedBufferAttribute; tris: number }[] = [];
  private s = stance();
  private v = new THREE.Vector3();
  active = new Set<number>();          // people whose transforms update every frame
  /** standing people stepped aside for a passer-by, easing back (placed every frame until they're home) */
  private shoved = new Set<number>();
  /** people fading in, and (hidden: gone, to everything but the eye) fading out */
  private fading = new Set<number>();
  /** what walkers keep clear of besides people (the tables, the lens), room space; refreshed in place */
  keepClear: () => { x: number; z: number; r: number }[] = () => [];
  /**
   * Who is near whom, without asking everyone: people bucketed in 1 m cells once a frame (only in a frame that needs
   * it), as linked lists in typed arrays: no garbage at all. Anyone a check cares about (a metre at most) is in the
   * 3x3 cells round it. The floor is 2R across: GRID cells a side, the edges clamped.
   */
  private static readonly GRID = 2 * R + 4;
  private cellHead = new Int32Array(Crowd.GRID * Crowd.GRID).fill(-1);
  private cellNext = new Int32Array(MAX_PEOPLE).fill(-1);
  // fixed buffers and counts, never `length = 0` (that drops an array's storage in V8, and every push regrows it)
  private nearby = new Int32Array(MAX_PEOPLE);
  private nearbyN = 0;
  private near2 = new Int32Array(MAX_PEOPLE);
  private walkers = new Int32Array(MAX_PEOPLE);
  private frameNo = 0;
  private gridFrame = -1;
  private static cellAt(v: number) { const c = Math.floor(v) + Crowd.GRID / 2; return c < 0 ? 0 : c >= Crowd.GRID ? Crowd.GRID - 1 : c; }
  private bucket() {
    this.gridFrame = this.frameNo;
    this.cellHead.fill(-1);
    for (let j = 0; j < this.people.length; j++) {
      const q = this.people[j], sh = q.shove;
      if (q.hidden) continue;
      const c = Crowd.cellAt(q.pose.pos.x + (sh ? sh.x : 0)) * Crowd.GRID + Crowd.cellAt(q.pose.pos.z + (sh ? sh.z : 0));
      this.cellNext[j] = this.cellHead[c]; this.cellHead[c] = j;
    }
  }
  /** everyone in the 3x3 cells round cell (cx, cz), into `nearby` (the first `nearbyN`; copy it to keep it). Cells,
   *  not metres: whole numbers cross a call without being boxed, so the hot loops create no garbage asking. */
  private around(cx: number, cz: number) {
    if (this.gridFrame !== this.frameNo) this.bucket();   // built on first use in a frame, and only then
    const out = this.nearby, G = Crowd.GRID;
    let n = 0;
    for (let a = cx - 1; a <= cx + 1; a++) {
      if (a < 0 || a >= G) continue;
      for (let b = cz - 1; b <= cz + 1; b++) {
        if (b < 0 || b >= G) continue;
        for (let j = this.cellHead[a * G + b]; j >= 0; j = this.cellNext[j]) out[n++] = j;
      }
    }
    this.nearbyN = n;
  }

  constructor() {
    const person = () => this.drawn(), body = bodyMaterial(person), head = headMaterial(person), hair = hairMaterial(person), shade = shadeMaterial(person);
    for (const lod of [0, 1] as const) {
      const pid = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PEOPLE), 1).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
      const meshes = ([[bodyGeo(lod), body], [headGeo(lod), head], [hairGeo(lod), hair], [shadeGeo(), shade]] as const).map(([g, m]) => {
        const ig = new THREE.InstancedBufferGeometry().copy(g as THREE.InstancedBufferGeometry), o = new THREE.Mesh(ig, m);
        ig.setAttribute('pid', pid); ig.instanceCount = 0;
        o.frustumCulled = false; o.renderOrder = m === shade ? SHADE_ORDER : 0; this.group.add(o);
        return o;
      });
      this.lods.push({ meshes, pid, tris: meshes.reduce((n, m) => n + m.geometry.index!.count / 3, 0) });
    }
    this.grow(32);
  }

  /** Room in the textures for this many people (they grow by half again, and never shrink) */
  private grow(n: number) {
    if (n <= this.rows) return;
    this.rows = Math.min(MAX_PEOPLE, Math.max(n, Math.ceil(this.rows * 1.5)));
    const act = new Float32Array(this.rows * TEXELS * 4), who = new Float32Array(this.rows * LOOK * 4);
    act.set(this.act); who.set(this.who);
    this.act = act; this.who = who;
    for (const [node, data, w] of [[this.u.act, act, TEXELS], [this.u.who, who, LOOK]] as const) {
      const old = node.value, t = new THREE.DataTexture(data, w, this.rows, THREE.RGBAFormat, THREE.FloatType);
      t.needsUpdate = true; node.value = t; old.dispose();
    }
  }

  /** what the shaders draw someone from: their row of each texture */
  private drawn(): Drawn {
    const pid = int(attribute('pid', 'float')), at = (k: N): N => textureLoad(this.u.act, ivec2(k, pid)), look = (k: number): N => textureLoad(this.u.who, ivec2(int(k), pid));
    const place = at(int(T_PLACE)), ca = place.w.cos(), sa = place.w.sin(), width = look(2).w;
    const bone = (k: N) => { const p = at(k.mul(2)) as N; return { p: p.xyz, w: p.w, q: at(k.mul(2).add(1)) }; };
    const spin = (v: N): N => vec3(v.x.mul(ca).add(v.z.mul(sa)), v.y, v.z.mul(ca).sub(v.x.mul(sa))), face = [0, 1, 2, 3, 4].map((k) => at(int(T_FACE + k)));
    return { look, bone, head: bone(int(BONE.head)), at: (p, wide = true) => spin(wide ? p.mul(vec3(width, 1, width)) : p).add(place.xyz), way: spin, see: at(int(T_SEE)).w, face, jaw: face[4].z };
  }

  private newcomer(name: string, pose: Pose): Person {
    const look = lookOf(name);
    return { name, look, pose, expr: expr(), target: expr(), speed: new Float64Array(NF), gait: new Float64Array(4), rests: restsOf(look.phase), see: 1 };
  }
  /** person i's look, into their row */
  private dress(i: number) { writeLook(this.who, i * LOOK * 4, this.people[i].look); this.u.who.value.needsUpdate = true; }

  /** Replace everyone on the floor. */
  set(people: { name: string; pose: Pose }[]) {
    this.active.clear(); this.shoved.clear(); this.fading.clear();
    this.people = people.slice(0, MAX_PEOPLE).map(({ name, pose }) => this.newcomer(name, pose));
    this.grow(this.people.length);
    this.byName = new Map(this.people.map((p, k) => [p.name, k]));
    for (let i = 0; i < this.people.length; i++) { this.dress(i); this.place(i); }
    this.flush();
  }

  /** Everyone (or just `only`) back to a neutral, listening face, at once (no frozen open mouths): walkers keep going. */
  settle(only?: number[]) {
    const set = only ? new Set(only.filter((i) => this.active.has(i))) : this.active;
    for (const i of set) {
      const p = this.people[i];
      if (!p || p.walk) continue;                         // someone on their way somewhere keeps going
      this.calmDown(p);
      this.place(i);
    }
    this.flush();
    if (only) { for (const i of set) if (!this.people[i]?.walk) this.active.delete(i); }
    else this.active = new Set([...this.active].filter((i) => this.people[i]?.walk));
  }
  private calmDown(p: Person) { p.expr.v.set(NEUTRAL.v); p.target.v.set(NEUTRAL.v); p.speed.fill(0); p.gait.fill(0); }

  private byName = new Map<string, number>();
  index(name: string) { const i = this.byName.get(name); return i === undefined || this.people[i].hidden ? -1 : i; }

  /** Someone steps into the room (CROWD_V2): their old slot if they had one, else a new one, else the slot of someone
   *  long gone (hidden). Their index, or -1 if the room's crowd is full of people who are all here. `was`: how they were as
   *  one of the audience, which they take over from: where their head was turned, and what their hands were doing. */
  show(name: string, pose: Pose, was?: { yaw: number; down: number; busy?: Busy }): number {
    let i = this.byName.get(name) ?? -1;
    if (i >= 0 && !this.people[i].hidden) return i;
    if (this.fading.has(i)) i = -1;                       // (still fading where they were: this is them somewhere else)
    if (i < 0) {
      // a slot someone left (back in the audience) is reused before the crowd grows: the crowd stays the size of who is
      // here, not of everyone who has ever spoken (an hour at a big table had grown it to 135 slots for 55 people)
      if (this.people.length >= SLOTS_SOFT || this.people.length >= MAX_PEOPLE) i = this.people.findIndex((p, k) => p.hidden && !this.fading.has(k));
      if (i < 0 && this.people.length >= MAX_PEOPLE) return -1;
      if (i < 0) { i = this.people.length; this.grow(i + 1); this.active.add(i); } else if (this.byName.get(this.people[i].name) === i) this.byName.delete(this.people[i].name);
      this.people[i] = this.newcomer(name, pose);
      this.byName.set(name, i);
      this.dress(i);
    }
    const p = this.people[i];
    p.hidden = false; p.pose = { ...pose, pos: pose.pos.clone() }; p.walk = undefined; p.shove = undefined;
    p.see = 1; this.fading.delete(i);
    this.calmDown(p);
    if (was) {
      const e = p.expr, busy = was.busy;
      e.yaw = p.target.yaw = was.yaw; e.nod = p.target.nod = was.down / NOD; e.smile = restingSmile(p.look.phase);
      // (in the middle of a gesture: an arm that was up was hanging at their side in the next frame)
      if (busy) { e.lean = busy.talk * 0.2; for (const [n, k] of [F_LX, F_RX].entries()) { e.v[k - 1] = busy.up; gesturing(busy.how, n, p.look.height, p.look.width, e.v, k); } }
    }
    this.place(i); this.flush();
    return i;
  }
  /** ...where they'd be seen to appear: not all at once */
  fadeIn(i: number, from = 0) { this.people[i].see = from; this.fading.add(i); }
  /** Nobody is half way: whoever was coming is here, and whoever was going has gone (the picture cuts). */
  whole() { for (const i of this.fading) { const p = this.people[i]; p.see = p.hidden ? 0 : 1; } this.fading.clear(); }
  /** Person i leaves the room for their place in the audience (not drawn, or with `fade`, not for long; their slot is
   *  kept). */
  hide(i: number, fade = false) {
    const p = this.people[i];
    if (!p || p.hidden) return;
    p.hidden = true; p.walk = undefined; p.shove = undefined;
    this.active.delete(i); this.shoved.delete(i);
    if (fade) this.fading.add(i); else this.fading.delete(i);
  }
  /** how much of person i is drawn (0..1) */
  visible(i: number) { const p = this.people[i]; return !p || (p.hidden && !this.fading.has(i)) ? 0 : p.see; }
  isHidden(i: number) { return !!this.people[i]?.hidden; }
  /** is somebody (other than `but`) where a body at (x, z) would be, or against it? */
  someone(x: number, z: number, but = -1) { return this.people.some((p, i) => i !== but && !p.hidden && len(p.pose.pos.x + (p.shove?.x ?? 0) - x, p.pose.pos.z + (p.shove?.z ?? 0) - z) < 0.5); }
  /** everyone who isn't back in the audience (their indices) */
  shown() { return this.people.flatMap((p, i) => (p.hidden ? [] : [i])); }

  /** Someone new takes person i's place (a newcomer to a long conversation), half-standing: they sit down into it (the
   *  chair tucks in with them). Everyone else keeps their pose and expression. */
  recast(i: number, name: string) {
    const was = this.people[i];
    if (!was || was.name === name) return;
    const p = (this.people[i] = this.newcomer(name, was.pose));
    if (was.pose.seated) p.expr.stand = 0.65;
    this.byName.delete(was.name); this.byName.set(name, i);
    this.dress(i); this.place(i); this.flush();
  }

  /** One more person on the floor (someone who just came in): everyone else keeps their place, pose, face and walk. */
  add(name: string, pose: Pose): number {
    const i = this.people.length;
    if (i >= MAX_PEOPLE) return -1;
    this.grow(i + 1);
    this.people.push(this.newcomer(name, pose));
    this.byName.set(name, i); this.active.add(i);
    this.dress(i); this.place(i); this.flush();
    return i;
  }

  /** The person under a ray (their head or body), or -1. */
  pick(ray: THREE.Raycaster) {
    const { origin: o, direction: d } = ray.ray, h = this.v2, y0 = this.group.position.y;
    let best = -1, bestT = Infinity;
    this.people.forEach((p, i) => {
      if (p.hidden) return;
      this.headPos(i, h);
      // two balls, a head and a chest, and the rest of them down to the floor as an upright post
      for (const [y, r] of [[h.y, 0.22], [h.y - 0.42, 0.24]] as const) {
        const t = (h.x - o.x) * d.x + (y - o.y) * d.y + (h.z - o.z) * d.z;
        if (t > 0 && t < bestT && Math.hypot(o.x + d.x * t - h.x, o.y + d.y * t - y, o.z + d.z * t - h.z) < r) { bestT = t; best = i; }
      }
      const px = p.pose.pos.x + (p.shove?.x ?? 0), pz = p.pose.pos.z + (p.shove?.z ?? 0), dd = d.x * d.x + d.z * d.z;
      const t = dd > 1e-6 ? ((px - o.x) * d.x + (pz - o.z) * d.z) / dd : -1, y = o.y + d.y * t;
      if (t > 0 && t < bestT && y > y0 && y < h.y - 0.3 && Math.hypot(o.x + d.x * t - px, o.z + d.z * t - pz) < 0.18) { bestT = t; best = i; }
    });
    return best;
  }

  /** Has person i done as they were asked, near enough: nothing about them still on its way? */
  still(i: number) { const { expr: { v: e }, target: { v: t } } = this.people[i]; for (let k = 0; k <= HANDS + 7; k += k < HANDS ? 1 : 7) if (Math.abs(e[k] - t[k]) > 0.06) return false; return true; }

  /** stop updating someone every frame (they've eased back to rest) */
  release(i: number) { if (!this.people[i]?.walk) this.active.delete(i); }
  /** Just the height of person i's head (what headPos gives as y), at a sixth of the cost: one cosine. A seated head
   *  and a standing one are usually far enough apart in height that their sideways positions never need working out. */
  private headY(i: number) {
    const p = this.people[i], st = p.pose.seated ? p.expr.stand : 1;
    return this.group.position.y + p.pose.pos.y + SEAT_LIFT * (1 - st) + 0.54 * p.look.height * (1 + 1.5 * st) * Math.cos(p.expr.lean * 0.25) + 0.17;
  }

  headPos(i: number, out = new THREE.Vector3()) {
    const p = this.people[i];
    if (!p) return out.set(0, 0, 0);
    // seated people can stand: the chair steps back and the body rises (inlined, no garbage: this is asked a few
    // thousand times a frame while people walk and lean)
    const st = p.pose.seated ? p.expr.stand : 1, back = p.pose.seated ? 0.06 * st : 0;
    const yb = p.pose.facing + p.gait[2] + p.expr.turn, bodyH = 0.54 * p.look.height * (1 + 1.5 * st), pitch = p.expr.lean * 0.25;
    const off = Math.sin(pitch) * bodyH;
    return out.set(p.pose.pos.x + (p.shove?.x ?? 0) - Math.sin(p.pose.facing) * back + Math.sin(yb) * off,
      this.group.position.y + p.pose.pos.y + SEAT_LIFT * (1 - st) + bodyH * Math.cos(pitch) + 0.17,
      p.pose.pos.z + (p.shove?.z ?? 0) - Math.cos(p.pose.facing) * back + Math.cos(yb) * off);
  }

  /** How far person i tips their head to look at world point `t` (in `nod` units: negative looks up). */
  pitchTo(i: number, t: THREE.Vector3) {
    const h = this.headPos(i, this.v2);
    const up = Math.atan2(t.y - h.y, len(t.x - h.x, t.z - h.z));
    return Math.max(-1.3, Math.min(1.3, -up / NOD));
  }
  private v2 = new THREE.Vector3();

  /** Where person i should look to face world point `t` (yaw relative to their body). */
  yawTo(i: number, t: THREE.Vector3) {
    const p = this.people[i];
    const a = Math.atan2(t.x - p.pose.pos.x - (p.shove?.x ?? 0), t.z - p.pose.pos.z - (p.shove?.z ?? 0)) - p.pose.facing;
    return Math.atan2(Math.sin(a), Math.cos(a));
  }

  target(i: number) { return this.people[i]?.target; }

  /** Which way person i's head is turned (in the world), and how far down. */
  headWay(i: number) { const { pose, gait, expr: e } = this.people[i]; return { way: pose.facing + gait[2] + e.turn + clampYaw(e.yaw), down: e.nod * NOD + e.lean * 0.1 }; }

  /** ...and where their elbows, hands, knees and feet are, as they're drawn (the room's space; for checks) */
  limbs(i: number) {
    const a = this.act, o = i * TEXELS * 4, q = o + T_PLACE * 4, s = Math.sin(a[q + 3]), c = Math.cos(a[q + 3]), w = this.people[i].look.width;
    return LIMBS.map((k) => { const x = a[o + k * 8] * w, z = a[o + k * 8 + 2] * w; return [a[q] + x * c + z * s, a[q + 1] + a[o + k * 8 + 1], a[q + 2] + z * c - x * s]; });
  }

  /** Person i's row: every bone from where their head is and what their hands and feet are doing, and their face. */
  private place(i: number) {
    const p = this.people[i];
    if (p.hidden) return;
    const { pose, look, expr: e } = p, s = this.s, t = _t, st = pose.seated ? e.stand : 1, back = pose.seated ? 0.06 * st : 0;
    const bodyH = 0.54 * look.height * (1 + 1.5 * st), pitch = e.lean * 0.25, off = Math.sin(pitch) * bodyH;
    const stride = p.gait[0], going = Math.min(1, p.gait[1] / 0.26), laugh = e.bounce * Math.abs(Math.sin(t * 13 + look.phase * 5)) * 0.03;
    // the head, exactly where headPos says it is (and the small bobs of a laugh or a footstep)
    s.stand = st; s.height = look.height; s.width = look.width; s.turn = e.turn;
    s.hx = Math.sin(e.turn) * off; s.hz = Math.cos(e.turn) * off;
    s.hy = SEAT_LIFT * (1 - st) + bodyH * Math.cos(pitch) + 0.17 + laugh - 0.034 * going * Math.cos(stride) ** 2;
    s.hp = e.nod * NOD + e.lean * 0.1 - e.bounce * 0.22; s.hw = e.turn + clampYaw(e.yaw); s.hr = e.tilt * 0.32 + Math.sin(t * 0.7 + look.phase * 9) * 0.03;
    s.shrug = e.shrug * 0.045 + laugh * 0.8 + Math.sin(t * 1.6 + look.phase * 6.28) * 0.0025;
    s.stride = stride; s.reach = p.gait[1];
    const mug = restInto(s, p.rests, this.calm ? 0 : shifted(look.phase, t)), swing = going * Math.cos(stride) * 0.15;
    // hands: at rest, or wherever they've been asked to be
    for (let n = 0; n < 2; n++) {
      const h = n ? s.r : s.l, k = n ? F_RX : F_LX;
      if (e.v[k - 1] > 0.002) ask(s, n, e.v, k, e.v[k - 1]);
      h[2] += n ? swing : -swing; h[1] += Math.abs(swing) * 0.22;
    }
    const o = i * TEXELS * 4, a = this.act;
    solve(a, o, s);
    a[o + BONE.handR * 8 + 3] = mug * Math.max(0, 1 - e.holdR * 1.5); a[o + T_SEE * 4 + 3] = p.see;
    const q = o + T_PLACE * 4;
    a[q] = pose.pos.x + (p.shove?.x ?? 0) - Math.sin(pose.facing) * back; a[q + 1] = pose.pos.y; a[q + 2] = pose.pos.z + (p.shove?.z ?? 0) - Math.cos(pose.facing) * back; a[q + 3] = pose.facing + p.gait[2];
    // the face: five rows (face.ts)
    a[q + 4] = e.open; a[q + 5] = e.wide; a[q + 6] = e.press; a[q + 7] = e.bite;
    a[q + 8] = e.lid * (1 - e.shut); a[q + 9] = e.low; a[q + 10] = e.lidTilt; a[q + 11] = e.happy;
    a[q + 12] = e.brow + Math.max(0, e.browAsym) * 0.9; a[q + 13] = e.brow + Math.max(0, -e.browAsym) * 0.9; a[q + 14] = e.browIn; a[q + 15] = e.smile;
    a[q + 16] = e.smileAsym; a[q + 17] = e.teeth; a[q + 18] = e.blush; a[q + 19] = e.flush;
    a[q + 20] = Math.max(-1, Math.min(1, e.gaze)); a[q + 21] = Math.max(-1, Math.min(1, e.gazeY)); a[q + 22] = e.jaw; a[q + 23] = e.blinkRate;
  }

  /**
   * Walk person i along `path` (room space, on the floor). Someone seated gets up first; on arrival they stand,
   * facing `face`. Walkers stay active (updated every frame) until they arrive.
   */
  walkTo(i: number, path: THREE.Vector3[], face: number, onArrive?: () => void, speed = 1.25) {
    const p = this.people[i];
    if (!p || !path.length) return;
    if (p.shove) { p.pose.pos.x += p.shove.x; p.pose.pos.z += p.shove.z; p.shove.x = p.shove.z = 0; }   // set off from where they stand
    p.pose.facing += p.gait[2]; p.gait[2] = p.gait[3] = 0;                                               // (and the way they're turned)
    const n = new Float64Array(7);
    if (p.walk) { n[W_V] = p.walk.n[W_V]; n[W_SPIN] = p.walk.n[W_SPIN]; }
    n[W_BEST] = Infinity; n[W_X0] = n[W_Z0] = NaN;
    p.walk = { path: path.map((v) => v.clone()), speed, face, onArrive, n };
    this.active.add(i);
  }
  isWalking(i: number) { return !!this.people[i]?.walk; }

  /**
   * Advance everyone on the move: rise out of the chair, then walk the path as people do. They speed up and slow
   * down, and nobody walks through anybody: each walker bends round whoever is near (a push away, a slide past on the
   * side they're already passing, a slower step in a crowd), and then, for certain, no two bodies overlap. Seated
   * people and tables don't move; someone standing steps aside a little to let a walker squeeze by, and eases back.
   * Only walkers do this work (a few at a time), against everyone on the floor: a few thousand sums a frame.
   */
  private stepWalkers(dt: number) {
    let clear: { x: number; z: number; r: number }[] | null = null;   // asked for once someone actually steps
    const walkers = this.walkers;                         // once a frame: the active set is walked once, not six times
    let nw = 0;
    for (const i of this.active) if (this.people[i]?.walk) walkers[nw++] = i;
    for (let wi = 0; wi < nw; wi++) {
      const i = walkers[wi], p = this.people[i], w = p.walk!;
      if (p.pose.seated) {                                // up out of the chair first
        p.target.stand = 1;
        if (p.expr.stand < 0.92) continue;
        p.pose.seated = false; p.expr.stand = p.target.stand = 0;
      }
      clear ??= this.clearNow;
      const pos = p.pose.pos, next = w.path[0], me = roomOf(p);
      const dx = next.x - pos.x, dz = next.z - pos.z, d = len(dx, dz);
      const wx = d > 1e-3 ? dx / d : 0, wz = d > 1e-3 ? dz / d : 0;   // where they mean to go
      const sv = this.sv;
      sv[S_X] = pos.x; sv[S_Z] = pos.z; sv[S_ME] = me; sv[S_WX] = wx; sv[S_WZ] = wz; sv[S_VX] = wx; sv[S_VZ] = wz; sv[S_EASE] = 1; sv[S_SIDE] = w.n[W_SIDE];
      this.around(Crowd.cellAt(pos.x), Crowd.cellAt(pos.z));
      const nb = this.nearby, nn = this.nearbyN;
      for (let k = 0; k < nn; k++) {
        const j = nb[k];
        if (j === i) continue;
        const q = this.people[j], sh = q.shove;
        this.steer(q.pose.pos.x + (sh ? sh.x : 0), q.pose.pos.z + (sh ? sh.z : 0), roomOf(q));
      }
      for (let k = 0; k < clear.length; k++) this.steer(clear[k].x, clear[k].z, clear[k].r);
      let vx = sv[S_VX], vz = sv[S_VZ];
      const ease = sv[S_EASE], vl = len(vx, vz);
      if (vl > 1e-4) { vx /= vl; vz /= vl; }
      // their pace: up to speed at about two metres a second squared, slowing in a crowd and for the last metre, and only
      // just off the spot till they've turned to the way they're going
      const last = w.path.length === 1, ahead = Math.max(0, vx * Math.sin(p.pose.facing) + vz * Math.cos(p.pose.facing));
      const want = w.speed * ease * (last ? Math.max(0.3, Math.min(1, d / 0.8)) : 1) * (0.25 + 0.75 * ahead);
      const wn = w.n;
      wn[W_V] += Math.max(-2.6 * dt, Math.min(2.2 * dt, want - wn[W_V]));
      const step = Math.min(wn[W_V] * dt, d + 0.05);
      wn[W_X0] = pos.x; wn[W_Z0] = pos.z;
      pos.x += vx * step; pos.z += vz * step;
    }
    if (!clear) return;
    // then nobody inside anybody: a few rounds over every walker together (one fix can make another, in a jam);
    // done as soon as a round has nothing left to fix
    this.sidle = HURRY * dt / 4;
    for (let round = 0; round < 4; round++) {
      let fixed = 0;
      for (let wi = 0; wi < nw; wi++) { const p = this.people[walkers[wi]]; if (p.walk && !p.pose.seated) { this.separate(walkers[wi], clear); fixed += this.moved[0]; } }
      if (fixed < 1e-3) break;
    }
    for (let wi = 0; wi < nw; wi++) {
      const i = walkers[wi], p = this.people[i], w = p.walk;
      if (!w || p.pose.seated || Number.isNaN(w.n[W_X0])) continue;
      const wn = w.n, x0 = wn[W_X0], z0 = wn[W_Z0];
      const pos = p.pose.pos, next = w.path[0];
      let moved = len(pos.x - x0, pos.z - z0);
      // (nobody is somewhere else from one frame to the next. Setting off from against the glass, or with somebody suddenly in
      // their way, they get clear of it within a few)
      const most = HURRY * dt / moved;
      if (most < 1 && p.see > COMING) { pos.x = x0 + (pos.x - x0) * most; pos.z = z0 + (pos.z - z0) * most; moved *= most; }
      if (moved > 1e-4) {                                 // face the way they actually move
        const head = Math.atan2(pos.x - x0, pos.z - z0), da = Math.atan2(Math.sin(head - p.pose.facing), Math.cos(head - p.pose.facing));
        // (a body gathers way as it turns: somebody setting off home was the other way round in three frames)
        const to = Math.max(-5, Math.min(5, da * 7)), was = wn[W_SPIN];
        wn[W_SPIN] = to * was < 0 || Math.abs(to) > Math.abs(was) ? was + Math.max(-25 * dt, Math.min(25 * dt, to - was)) : to;
        const by = wn[W_SPIN] * dt;
        p.pose.facing += by * da > 0 && Math.abs(by) > Math.abs(da) ? da : by;
      }
      wn[W_X0] = NaN;
      // steps as long as their pace, so a foot on the floor stays where it is
      const want = 0.09 + 0.18 * Math.min(1, wn[W_V] / 1.15), g = p.gait;
      g[1] += (want - g[1]) * Math.min(1, dt * 6);
      g[0] += moved / paceOf(Math.max(0.05, g[1]));
      Object.assign(p.target, AT_SIDES);
      p.target.holdL = p.target.holdR = 1; p.target.lean = 0.1; p.target.turn = 0; p.target.yaw = 0;
      // a detour round a table is passed within a step or so (people cut corners); their place at the table, exactly.
      // A way that stays blocked (no 10 cm gained in 2.5 s: someone stood in it): on to the next point, or, near their
      // place, stop where they are (a second is enough to see it's taken)
      const left = len(next.x - pos.x, next.z - pos.z), last = w.path.length === 1;
      if (left < wn[W_BEST] - 0.1) { wn[W_BEST] = left; wn[W_STUCK] = 0; }
      else if ((wn[W_STUCK] += dt) >= 1 && wn[W_STUCK] - dt < 1) wn[W_SIDE] = 1 - wn[W_SIDE];   // a second held up (pressed
      // into a pocket by whatever they're going round, on the side nearer their way): round the other side
      if (left < (last ? 0.06 : 0.35) || wn[W_STUCK] > (last && left < 0.6 ? 1 : 2.5)) {
        w.path.shift(); wn[W_BEST] = Infinity; wn[W_STUCK] = 0; wn[W_SIDE] = 0;
        if (!w.path.length) {
          p.walk = undefined;
          p.target.holdL = p.target.holdR = 0; p.target.lean = 0.05;
          // turned to the table from here on, and all of them comes round to it (update()): only their shoulders did, over
          // feet that had turned as much as half way round in one frame
          const d = p.pose.facing - w.face;
          p.pose.facing = w.face; g[2] = Math.atan2(Math.sin(d), Math.cos(d)); g[3] = wn[W_SPIN];
          w.onArrive?.();
        }
      }
    }
  }

  /** a walker's steering, accumulated (a Float64Array, reused: no closure, no boxed numbers per walker per frame) */
  private sv = new Float64Array(9);
  /** Bend the walker in `sv` round one thing at (ox, oz) of radius r: a push away, a slide past on the side they're
   *  already nearer, a slower step when it's close ahead. */
  private steer(ox: number, oz: number, r: number) {
    const v = this.sv, ax = v[S_X] - ox, az = v[S_Z] - oz, dist = len(ax, az), reach = v[S_ME] + r + 0.45;
    if (dist >= reach || dist < 1e-4) return;
    const wx = v[S_WX], wz = v[S_WZ], nx = ax / dist, nz = az / dist, push = (reach - dist) / reach, ahead = -(nx * wx + nz * wz);
    v[S_VX] += nx * push * 1.4; v[S_VZ] += nz * push * 1.4;
    if (ahead > 0) {                                      // in the way: round them, on the side already nearer
      let tx = -nz, tz = nx;
      const along = tx * wx + tz * wz;
      // an exact tie (head-on) keeps it: each passes on its own side. Held up that way, they try the other.
      if ((along < 0) !== (v[S_SIDE] > 0.5)) { tx = -tx; tz = -tz; }
      v[S_VX] += tx * push * ahead * 1.6; v[S_VZ] += tz * push * ahead * 1.6;
      v[S_EASE] = Math.min(v[S_EASE], 0.35 + 0.65 * (dist / reach));
    }
  }

  /** Walker i out of everyone (and every table, and the lens), exactly: two walkers share the correction; someone
   *  standing gives way a little (up to SHOVE_MAX, and it eases back); the seated, the tables and the lens don't. */
  private moved = new Float64Array(1);                    // how far the last separate() moved its walker
  private sidle = 0;                                      // how far somebody standing goes for it, at the most
  private separate(i: number, clear: { x: number; z: number; r: number }[]) {
    const p = this.people[i], pos = p.pose.pos, me = roomOf(p), mb = bodyRoom(p), mh = headRoom(p), hi = this.hA, hj = this.hB;
    const x0 = pos.x, z0 = pos.z;
    {
      this.headPos(i, hi);
      const near = this.near2;                          // a copy (freeAt asks around() again inside the loop)
      this.around(Crowd.cellAt(pos.x), Crowd.cellAt(pos.z));
      const nn = this.nearbyN, nb = this.nearby;
      for (let k = 0; k < nn; k++) near[k] = nb[k];
      for (let k = 0; k < nn; k++) {
        const j = near[k];
        if (j === i) continue;
        const q = this.people[j], sx = q.shove?.x ?? 0, sz = q.shove?.z ?? 0;
        const ax = pos.x - (q.pose.pos.x + sx), az = pos.z - (q.pose.pos.z + sz), dist = len(ax, az);
        if (dist >= me + roomOf(q) + 0.4) continue;       // nowhere near (a standing lean moves a head up to ~0.3 m)
        // bodies need their shoulders apart; heads, a lean apart from their bodies, need their hair apart, but only
        // sideways as much as their heights don't already part them (a seated head below a standing one)
        let over = mb + bodyRoom(q) + 0.02 - dist, nx = dist > 1e-5 ? ax / dist : 1, nz = dist > 1e-5 ? az / dist : 0;
        const rr = mh + headRoom(q) + 0.01, dy = Math.abs(hi.y - this.headY(j));
        if (dy < rr) {                                    // heads at nearly the same height: where exactly are they?
          this.headPos(j, hj);
          const hx = hi.x - hj.x, hz = hi.z - hj.z, hd = len(hx, hz), oh = Math.sqrt(rr * rr - dy * dy) - hd;
          // heads (a lean ahead of their bodies) apart along the line between them: they move with their bodies
          if (oh > over) { over = oh; if (hd > 1e-5) { nx = hx / hd; nz = hz / hd; } }
        }
        if (over <= 0) continue;
        // (whoever has only just appeared there makes way for those you can see, all of it: called over as the last to speak
        // was leaving, they pushed them a quarter of a metre aside in the frame they came)
        const give = over * (p.see < COMING === q.see < COMING ? 0.5 : p.see < COMING ? 0 : 1);
        if (q.walk && !q.pose.seated) {                   // both moving: each gives half (someone still getting up
                                                          // out of their chair is seated until they're up)
          pos.x += nx * (over - give); pos.z += nz * (over - give); q.pose.pos.x -= nx * give; q.pose.pos.z -= nz * give;
        } else if (!q.pose.seated) {                      // standing: they shift aside, as far as they will, into free room
          const by = q.see < COMING ? give : Math.min(give, this.sidle);
          let tx = sx - nx * by, tz = sz - nz * by;
          const want = len(tx, tz);
          if (want > SHOVE_MAX) { tx *= SHOVE_MAX / want; tz *= SHOVE_MAX / want; }
          this.at[0] = q.pose.pos.x + tx; this.at[1] = q.pose.pos.z + tz;
          if (!this.freeAt(j, i)) { tx = sx; tz = sz; }   // hemmed in: they can't
          const gave = len(tx - sx, tz - sz);
          if (gave > 0) { const sh = (q.shove ??= { x: 0, z: 0 }); sh.x = tx; sh.z = tz; this.shoved.add(j); }
          pos.x += nx * (over - gave); pos.z += nz * (over - gave);
        } else { pos.x += nx * over; pos.z += nz * over; }
        this.headPos(i, hi);                              // they moved: their head with them
      }
      for (let k = 0; k < clear.length; k++) {
        const o = clear[k], ax = pos.x - o.x, az = pos.z - o.z, dist = len(ax, az), min = me + o.r;
        if (dist < min && dist > 1e-5) { pos.x = o.x + (ax / dist) * min; pos.z = o.z + (az / dist) * min; }
      }
      const r = len(pos.x, pos.z);                 // inside the glass
      if (r > ROOM.R - 0.6) { pos.x *= (ROOM.R - 0.6) / r; pos.z *= (ROOM.R - 0.6) / r; }
    }
    this.moved[0] = len(pos.x - x0, pos.z - z0);
  }
  private hA = new THREE.Vector3();
  private hB = new THREE.Vector3();

  /** Is there room for person j at `this.at` (x, z), apart from `but` (the one pushing them): for their body, and for
   *  their head, which goes where the body goes? (The point comes in a reused object: numbers passed to a call that
   *  isn't inlined get boxed into garbage.) */
  private at = new Float64Array(2);
  private freeAt(j: number, but: number) {
    const q = this.people[j], r = bodyRoom(q), hr = headRoom(q), x = this.at[0], z = this.at[1], hj = this.hC, hk = this.hD;
    this.headPos(j, hj);
    hj.x += x - q.pose.pos.x - (q.shove?.x ?? 0); hj.z += z - q.pose.pos.z - (q.shove?.z ?? 0);
    this.around(Crowd.cellAt(x), Crowd.cellAt(z));
    const nb = this.nearby, nn = this.nearbyN;
    for (let n = 0; n < nn; n++) {
      const k = nb[n];
      if (k === j || k === but) continue;
      const o = this.people[k], d = len(x - o.pose.pos.x - (o.shove?.x ?? 0), z - o.pose.pos.z - (o.shove?.z ?? 0));
      if (d < r + bodyRoom(o) + 0.02) return false;
      const rr = hr + headRoom(o) + 0.01;                 // heads: as separate() and roomToLean() see them
      if (d > rr + 0.37 || Math.abs(hj.y - this.headY(k)) >= rr) continue;
      this.headPos(k, hk);
      if (len3(hj.x - hk.x, hj.y - hk.y, hj.z - hk.z) < rr) return false;
    }
    const clear = this.clearNow;                           // never into a table, nor into the lens
    for (let c = 0; c < clear.length; c++) if (len(x - clear[c].x, z - clear[c].z) < r + clear[c].r) return false;
    return true;
  }
  /** what's kept clear this frame (keepClear(), asked once a frame while anyone walks or eases back) */
  private clearNow: { x: number; z: number; r: number }[] = [];
  private hC = new THREE.Vector3();
  private hD = new THREE.Vector3();

  /** How much room person i takes (for checks): their body's disc, their head's ball. */
  extent(i: number) { const p = this.people[i]; return p ? { body: bodyRoom(p), head: headRoom(p), shoveX: p.shove?.x ?? 0, shoveZ: p.shove?.z ?? 0 } : null; }

  /**
   * Leaning in only as far as there's room: someone leaning toward the table (or toward whoever they're answering)
   * stops short of the head in front of them, as people do, instead of leaning into it. Heads are balls (with their
   * hair) at their real heights, so a seated head below a standing one is no obstacle. Only for people leaning.
   */
  private roomToLean(i: number) {
    const p = this.people[i], e = p.expr, hi = this.hA, hj = this.hB, mh = headRoom(p);
    for (let tries = 0; tries < 3 && e.lean > 0.02; tries++) {
      this.headPos(i, hi);
      let worst = 0;
      this.around(Crowd.cellAt(hi.x), Crowd.cellAt(hi.z));
      const nb = this.nearby, nn = this.nearbyN;
      for (let k = 0; k < nn; k++) {
        const j = nb[k];
        if (j === i) continue;
        const q = this.people[j];
        // a head is never more than ~0.35 m (a full standing lean) from its body: far bodies cost no trigonometry
        if (len(q.pose.pos.x + (q.shove?.x ?? 0) - hi.x, q.pose.pos.z + (q.shove?.z ?? 0) - hi.z) > mh + headRoom(q) + 0.37) continue;
        if (Math.abs(hi.y - this.headY(j)) >= mh + headRoom(q) + 0.01) continue;   // a head well above or below
        this.headPos(j, hj);
        const over = mh + headRoom(q) + 0.01 - len3(hi.x - hj.x, hi.y - hj.y, hi.z - hj.z);
        if (over > worst) worst = over;
      }
      if (worst <= 0) return;
      // the lean moves the head forward by about sin(0.25 * lean) * body height: give back that much, and a little
      const body = 0.54 * p.look.height * (1 + 1.5 * (p.pose.seated ? e.stand : 1));
      const reach = Math.sin(e.lean * 0.25) * body, keep = Math.max(0, reach - worst - 0.01);
      e.lean = keep > 0 ? Math.asin(Math.min(1, keep / body)) / 0.25 : 0;
    }
  }

  /** Someone who stepped aside drifts back to their place (over a second or two), unless still pressed. */
  private settleShoves(dt: number) {
    const k = Math.exp(-dt * 1.6);
    for (const j of this.shoved) {
      const p = this.people[j], sh = p?.shove;
      if (!sh) { this.shoved.delete(j); continue; }
      this.at[0] = p.pose.pos.x + sh.x * k; this.at[1] = p.pose.pos.z + sh.z * k;
      if (this.freeAt(j, -1)) {                          // back toward their place, unless someone's in the way
        sh.x *= k; sh.z *= k;
        if (len(sh.x, sh.z) < 0.002) { sh.x = sh.z = 0; this.shoved.delete(j); }   // kept (zero): no garbage next time
      }
      if (!this.active.has(j)) this.place(j);            // drawn where they stand, pressed or easing back
    }
  }

  update(dt: number) {
    if (!this.active.size && !this.shoved.size && !this.fading.size) return;
    this.frameNo++;
    this.clearNow = this.keepClear();
    this.stepWalkers(dt);
    this.settleShoves(dt);
    for (let k = 0; k < NF; k++) DECAY[k] = Math.exp(-RATE[k] * dt);
    const sit = Math.exp(-4.2 * dt), stop = Math.exp(-9 * dt), round = Math.exp(-6 * dt);
    for (const i of this.active) {
      const p = this.people[i];
      if (!p || p.hidden) continue;
      const e = p.expr.v, t = p.target.v, sp = p.speed;
      // a hand that was at rest starts from there toward whatever it's asked for (not from the last thing it did)
      for (let k = HANDS; k < NF; k += 7) if (e[k] < 0.02) for (let j = 1; j < 7; j++) { e[k + j] = t[k + j]; sp[k + j] = 0; }
      for (let k = 0; k < NF; k++) {
        const x = e[k] - t[k];
        if (!HEAVY[k]) { e[k] = t[k] + x * DECAY[k]; continue; }
        // a spring, exactly damped: it speeds up, slows down, never overshoots (sitting down is slower than getting up)
        const down = k === STAND_F && x > 0, w = down ? 4.2 : RATE[k], z = down ? sit : DECAY[k], c = sp[k] + w * x, top = TOP[k], most = top * dt;
        e[k] += Math.max(-most, Math.min(most, (x + c * dt) * z - x)); sp[k] = Math.max(-top, Math.min(top, (sp[k] - c * w * dt) * z));
      }
      const g = p.gait;
      if (!p.walk && g[1] > 0) g[1] = g[1] < 0.004 ? 0 : g[1] * stop;                       // the last step closes up
      if (g[2]) {                                                                           // coming round, in small steps
        const c = g[3] + 6 * g[2], most = TURNS * dt, by = Math.max(-most, Math.min(most, (g[2] + c * dt) * round - g[2]));
        g[3] = Math.max(-TURNS, Math.min(TURNS, (g[3] - c * 6 * dt) * round)); g[2] += by; g[0] += Math.abs(by) * 2; g[1] = Math.max(g[1], Math.min(0.06, Math.abs(g[3]) * 0.03));
        if (Math.abs(g[2]) < 0.002) g[2] = g[3] = 0;
      }
      if (p.expr.lean > 0.02 && !p.walk) this.roomToLean(i);
      this.place(i);
    }
    for (const i of this.fading) {
      const p = this.people[i], to = p.hidden ? 0 : 1;
      p.see = this.act[i * TEXELS * 4 + T_SEE * 4 + 3] = p.hidden ? Math.max(0, p.see - dt / FADE) : Math.min(1, p.see + dt / FADE);
      if (p.see === to) this.fading.delete(i);
    }
    this.flush();
  }

  /** nobody further out than this is drawn (m from the middle): a building's walls, drawing back or closing in (the audience
   *  is cut off there as the boards are) */
  within = Infinity;
  /** Once a frame, after the camera has moved: who is in view, and who is close enough to be drawn in full. Nobody nearer
   *  the camera than `clear` is drawn, but for `but`: whose picture it is. (Leaning back, or pushed back by someone
   *  squeezing past, they could be left out of it themselves.) */
  view(camera: THREE.PerspectiveCamera, clear = 0, but = -1) {
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const c = camera.position, y = this.group.position.y + 0.9, counts = [0, 0];
    this.people.forEach((p, i) => {
      if (!this.visible(i)) return;
      const at = this.ball.center.set(p.pose.pos.x + (p.shove?.x ?? 0), y + p.pose.pos.y, p.pose.pos.z + (p.shove?.z ?? 0));
      if (!this.frustum.intersectsSphere(this.ball) || Math.hypot(at.x, at.z) > this.within || (i !== but && Math.hypot(at.x - c.x, at.z - c.z) < clear)) return;
      const l = at.distanceToSquared(c) < NEAR * NEAR ? 0 : 1;
      this.lods[l].pid.array[counts[l]++] = i;
    });
    this.lods.forEach((d, l) => {
      const n = counts[l];
      if (n) { d.pid.clearUpdateRanges(); d.pid.addUpdateRange(0, n); d.pid.needsUpdate = true; }
      for (const m of d.meshes) { (m.geometry as THREE.InstancedBufferGeometry).instanceCount = n; m.visible = n > 0; }
    });
  }
  private frustum = new THREE.Frustum();
  private m = new THREE.Matrix4();
  private ball = new THREE.Sphere(new THREE.Vector3(), 1.2);
  /** how many are drawn in full, and simply; and the triangles they send the GPU (for checks) */
  drawnNow() { return this.lods.map((d) => (d.meshes[0].geometry as THREE.InstancedBufferGeometry).instanceCount); }
  triangles() { return this.drawnNow().reduce((n, c, l) => n + c * this.lods[l].tris, 0); }

  private flush() { this.u.act.value.needsUpdate = true; }

  /** Stable per-person randomness for gestures and reactions. */
  seed(i: number, salt: number) { return (hash32(this.people[i]?.name ?? '', salt) % 1000) / 1000; }
}

const DECAY = new Float64Array(NF), F_LX = FIELDS.indexOf('lx'), F_RX = FIELDS.indexOf('rx');
const clampYaw = (y: number) => Math.max(-1.1, Math.min(1.1, y));
let _t = 0;
export function setTimeValue(t: number) { _t = t; }
