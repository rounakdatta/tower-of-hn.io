// The audience: everyone in a room who isn't acting right now, seated at their tables or standing round them, alive
// however many there are. Each person is a few numbers in a texture (what they look like, where they are, the two poses
// they rest in), and the vertex shader does the living: they shift from one pose to the other in their own time, blink,
// talk among themselves at the tables nobody is listening to (chatter.ts), and react as one room (a laugh, a gasp, nods,
// travelling out from the table). They're drawn by the same shaders as the people who act (figure.ts), at four levels of
// detail by distance, and only those in view: every few frames the CPU sorts the room into lists of indices (a few thousand
// numbers), and every frame turns the heads of those in them to whoever is speaking (a ripple, nearest first, never in step:
// heads.ts). That is all it does.
import * as THREE from 'three/webgpu';
import {
  If, uniform, textureLoad, ivec2, int, float, vec2, vec3, vec4, sin, clamp, smoothstep, mix, step, abs, max, select, attribute, length, texture, normalize, fract, floor,
} from 'three/tsl';
import { bodyGeo, headGeo, hairGeo, shadeGeo, bodyMaterial, headMaterial, hairMaterial, shadeMaterial, euler, lookOf, writeLook, LOOK, type Lod, type N, type Person } from './figure.ts';
import { BONES, LIMBS, POSE, SEAT_LIFT, TALKS, TALK_ROW, headY, restPoses, restsOf, shifted, type Busy } from './pose.ts';
import { SHADE_ORDER } from './people.ts';
import { uTime } from './world.ts';
import type { Place } from './hall.ts';
import { TRAIL, silence, type Chat } from './chatter.ts';
import { Heads } from './heads.ts';

/** people per texture row; texels per person: their look, [x y z facing], [seated, usual pose, other pose, level (the
 *  building, all on one floor: their table)] */
const ROW = 64, TX = LOOK + 2, AT = LOOK * 4, SEAT = AT + 4;
/** levels of detail: in full under the first (m), then simpler past each of the others */
const NEAR = [4.5, 13, 30];
/** triangles everyone in view may add up to: past it, each level starts nearer, until they fit */
const BUDGET = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? 130_000 : 260_000;
/** how often the lists are rebuilt (seconds), unless the camera jumps */
const SORT_EVERY = 0.2;
/** (cos) as far as the camera turns, 3 degrees, before they're sorted again: the picture's edges are sorted a little wider than that */
const TURNED = 0.9986;

export const REACT = { none: 0, nod: 1, laugh: 2, gasp: 3, lean: 4 } as const;
/** which ripple wins when two meet (by REACT index): a gasp over a laugh over leaning in over nods */
const RANK = [0, 1, 3, 4, 2];
export type Reaction = keyof typeof REACT;

/** where someone without a place yet is (they're away: never drawn, never on the ground) */
const NOWHERE: Place = { x: 0, z: 0, y: -100, level: -1, facing: 0 };

/** FLOOR_TIMELINE's audience (building.ts): everyone on the floor, seated at their tables or standing round them; who
 *  is in the room is the floor's clock's (a flag per person, flipped as the moment moves), with a fade in the scene's
 *  own time so a jump of hours is a ripple, never a pop; and only inside the hall's clip (the walls drawing back) */
// (the hall's clip radius, a uniform node from hallview.ts)
export interface BuildingOpts { clip: ReturnType<typeof uniform<number>> }
/** a person's fade in or out of the room (s) */
const FADE = 0.45;

export class Audience {
  group = new THREE.Group();
  private readonly building: BuildingOpts | null;
  private off(i: number) { return ((Math.floor(i / ROW) * ROW * TX) + (i % ROW) * TX) * 4; }
  /** how many people the textures hold */
  n = 0;
  names: string[] = [];
  places: Place[] = [];
  private data = new Float32Array(0);
  private tex = new THREE.DataTexture(new Float32Array(4), 1, 1, THREE.RGBAFormat, THREE.FloatType);
  /** per person, changing: [when they join (narration turn; -1 always here), away at a table (0/1), since (s), -] */
  private live = new Float32Array(0);
  private liveTex = new THREE.DataTexture(new Float32Array(4), 1, 1, THREE.RGBAFormat, THREE.FloatType);
  /** ...and where their heads are */
  private heads = new Heads();
  private headTex = new THREE.DataTexture(new Float32Array(4), 1, 1, THREE.RGBAFormat, THREE.FloatType);
  /** a body, a head, hair (near enough to have its own mesh) and a shadow per level of detail, and who they're for */
  private lods: { meshes: THREE.Mesh[]; pid: THREE.InstancedBufferAttribute; tris: number }[] = [];
  /** the shaders' inputs */
  readonly u = {
    data: texture(this.tex), live: texture(this.liveTex), heads: texture(this.headTex), poses: texture(restTexture()), talk: texture(new THREE.DataTexture(new Float32Array(4), 1, 1, THREE.RGBAFormat, THREE.FloatType)),
    react: uniform(new THREE.Vector4(0, 0, -100, 0)), reactAmp: uniform(0),
    /** the playhead (in narration turns, eased): who has joined by now */
    at: uniform(1e9),
    /** 1, or 0 under prefers-reduced-motion: shifting about, the bounce, the nods and the leaning stop; where heads turn
     *  (who is speaking) and the faces' reactions stay, they are the information */
    motion: uniform(1),
    /** the highest gallery drawn: 0 from outside the glass (the hall rises through the floors above; from outside, a
     *  floor near the top of the tower would have it showing over the roof) */
    levels: uniform(99),
  };
  private lastSort = -1;
  /** 1, or less when the room is so full that everyone has to be drawn a little more simply (BUDGET) */
  private ease = 1;
  /** the view they were last sorted for: from where, which way, how wide */
  private view = { at: new THREE.Vector3(1e9, 0, 0), dir: new THREE.Vector3(), fov: 0 };
  private camDir = new THREE.Vector3();
  private frustum = new THREE.Frustum();
  private m = new THREE.Matrix4();
  private sph = new THREE.Sphere();
  private atTarget = 1e9;
  /** ground-level people bucketed by metre (the director asks who stands near a shot) */
  private grid = new Map<number, number[]>();
  /** everyone on the ground (the standing room): what walkers and you, on foot, keep clear of */
  ground: number[] = [];

  /** (the building) every table's own conversation, as the shader has it: who has the word, since when, when they're done,
   *  1: listening to the floor's voice instead */
  private talk = new Float32Array(4);
  private talkTex = new THREE.DataTexture(this.talk, 1, 1, THREE.RGBAFormat, THREE.FloatType);
  /** ...and as heads turn to it: the head of whoever has the word, and of whoever had it before */
  private chats: { c: Chat; who: THREE.Vector3; before: THREE.Vector3 }[] = [];
  /** So many tables, all quiet. */
  tables(n: number) {
    n = Math.max(1, n);
    this.talkTex.dispose();
    this.talk = new Float32Array(n * 4);
    this.talkTex = new THREE.DataTexture(this.talk, n, 1, THREE.RGBAFormat, THREE.FloatType);
    this.u.talk.value = this.talkTex;
    this.chats = Array.from({ length: n }, () => ({ c: silence(), who: new THREE.Vector3(), before: new THREE.Vector3() }));
    for (let k = 0; k < n; k++) this.chat(k, this.chats[k].c);
  }
  /** Table k's conversation, as it is now. */
  chat(k: number, c: Chat) {
    const t = this.chats[k];
    t.c = c;
    if (c.who >= 0) this.headAt(c.who, t.who);
    if (c.before >= 0) this.headAt(c.before, t.before);
    this.talk.set([c.who, c.since, c.until, c.listen ? 1 : 0], k * 4);
    this.talkTex.needsUpdate = true;
  }

  constructor(building: BuildingOpts | null = null) {
    this.building = building;
    const person = () => this.person(), body = bodyMaterial(person), head = headMaterial(person), far = headMaterial(person, false), hair = hairMaterial(person), shade = shadeMaterial(person);
    for (const lod of [0, 1, 2, 3] as const satisfies readonly Lod[]) {
      const pid = new THREE.InstancedBufferAttribute(new Float32Array(1), 1);
      const parts: [THREE.BufferGeometry, THREE.Material][] = [[bodyGeo(lod), body], [headGeo(lod), lod < 2 ? head : far]];
      if (lod < 2) parts.push([hairGeo(lod as 0 | 1), hair]);
      if (lod < 3) parts.push([shadeGeo(), shade]);
      const meshes = parts.map(([g, m]) => {
        const ig = new THREE.InstancedBufferGeometry().copy(g as THREE.InstancedBufferGeometry), o = new THREE.Mesh(ig, m);
        ig.setAttribute('pid', pid); ig.instanceCount = 0;
        o.frustumCulled = false; o.renderOrder = m === shade ? SHADE_ORDER : 0; this.group.add(o);
        return o;
      });
      this.lods.push({ meshes, pid, tris: meshes.reduce((n, m) => n + m.geometry.index!.count / 3, 0) });
    }
  }

  /**
   * Everything the shaders draw a person from: their texels; whether they're here (joined, not away at a table); the
   * pose they're resting in, or on their way to; where their head is turned; and what the room is doing to them (a
   * reaction passing through).
   */
  private person(): Person {
    const pid = int(attribute('pid', 'float')), col = pid.mod(ROW), row = pid.div(ROW), kept = new Map<number, N>();
    const look = (k: number): N => { let t = kept.get(k); if (!t) kept.set(k, (t = textureLoad(this.u.data, ivec2(col.mul(TX).add(k), row)))); return t; };
    const place = look(LOOK), seat = look(LOOK + 1), live = textureLoad(this.u.live, ivec2(col, row)) as N;
    const pos = place.xyz, facing = place.w, phase = look(0).w, height = look(1).w, width = look(2).w, sit = seat.x, motion = this.u.motion;
    // here: joined by the playhead (a ripple in join order as it moves), and not standing at a table right now
    // (the building: in the room at the floor's moment, faded in or out since the flag last flipped)
    const flipK = clamp(uTime.sub(live.w).div(FADE), 0, 1);
    const joined = this.building ? select(live.x.greaterThan(0.5), flipK, float(1).sub(flipK))
      : select(live.x.lessThan(0), float(1), smoothstep(live.x.sub(0.5), live.x.add(0.5), this.u.at));
    const awayK = clamp(uTime.sub(live.z).div(0.35), 0, 1);
    const here = joined.mul(select(live.y.greaterThan(0.5), float(1).sub(awayK), awayK.max(step(live.z, float(-50)))))
      .mul(this.building ? step(length(vec2(pos.x, pos.z)), float(this.building.clip)) : step(seat.w, this.u.levels)) as N;
    // a reaction travels out from where it happened, 4 m a second, each person a little in their own time
    // (a hall fifty metres across: it dies away over the tables further off)
    const R = this.u.react, far = length(vec2(pos.x.sub(R.x), pos.z.sub(R.y))), tl = uTime.sub(R.z).sub(far.div(4)).sub(phase.mul(0.3)) as N;
    const env = smoothstep(0, 0.25, tl).mul(float(1).sub(smoothstep(1.1, 2.1, tl))).mul(this.u.reactAmp).mul(this.building ? float(1).sub(smoothstep(8, 16, far)) : float(1)), is = (k: number): N => step(abs(R.w.sub(k)), float(0.5)).mul(env);
    const nod = is(REACT.nod), laugh = is(REACT.laugh), gasp = is(REACT.gasp), lean = is(REACT.lean);
    // how they rest: between their usual pose and their other one (pose.ts: shifted)
    const every = fract(phase.mul(7.3)).mul(12).add(16), u = uTime.div(every).add(phase.mul(9)), cell = floor(u), turned = smoothstep(0, 1, u.sub(cell).mul(every).div(1.3));
    const other = mix(float(0), mix(float(1).sub(turned), turned, step(0.5, fract(cell.mul(0.5)))), motion);
    // their height: legs, back and all when standing, only the back in a chair (the hands stay on the table)
    const tall = headTall(height, float(1)).div(headY(1, 1)), up = headTall(height, float(0)).sub(headY(1, 0)), hips = mix(float(0.8), float(0.5), sit);
    // leaning in, rocked back by a gasp, shaken by a laugh: from the hips
    const said = this.building ? this.table(int(seat.w.max(0))) : null;
    // whoever has the word at their own table: the hands go up into a gesture and back as they talk, in beats
    const mine = said ? step(abs(said.who.sub(float(pid))), float(0.5)) : float(0);
    const talk = said ? mine.mul(smoothstep(0, 0.25, uTime.sub(said.since))).mul(float(1).sub(smoothstep(-TRAIL, 0, uTime.sub(said.until)))).mul(motion).toVar() : null;
    const beat = sin(uTime.mul(5.3).add(phase.mul(31))), hands = talk ? talk.mul(smoothstep(-0.35, 0.4, sin(uTime.mul(1.7).add(phase.mul(17))).add(sin(uTime.mul(0.93).add(phase.mul(5)))))).mul(beat.mul(0.1).add(0.86)).toVar() : null;
    const how = said ? float(TALK_ROW).add(sit.mul(TALKS)).add(floor(fract(said.since.mul(7.13).add(phase.mul(3))).mul(TALKS))) : null;
    const pitch = lean.mul(0.16).add(talk ? talk.mul(0.05) : float(0)).sub(gasp.mul(0.12)).add(laugh.mul(abs(sin(tl.mul(11)))).mul(-0.05)).mul(motion), bounce = abs(sin(tl.mul(13))).mul(0.03).mul(laugh).mul(motion);
    const bent = (p: N): N => { const above = p.y.sub(hips).max(0); return vec3(p.x, p.y.add(bounce.mul(step(0.05, above))), p.z.add(above.mul(pitch))); };
    const bone = (k: N) => {
      const at = (o: number, r: N): N => textureLoad(this.u.poses, ivec2(k.mul(2).add(o), int(r)));
      const p = mix(at(0, seat.y), at(0, seat.z), other).toVar() as N, q = mix(at(1, seat.y), at(1, seat.z), other).toVar() as N;
      if (hands) If(hands.greaterThan(0.002), () => { p.xyz.assign(mix(p.xyz, at(0, how!).xyz, hands)); q.assign(mix(q, at(1, how!), hands)); });
      return { p: bent(vec3(p.x, mix(p.y.mul(tall), p.y.add(up.mul(smoothstep(0.8, 1.15, p.y))), sit), p.z)), w: p.w, q: normalize(q) };
    };
    // where they look (turnHeads()): how far round, how far down, and the eyes
    const headAt = vec3(0, mix(headTall(height, float(1)), headTall(height, float(0)), sit), 0) as N, turn = textureLoad(this.u.heads, ivec2(col, row)) as N;
    let nods = sin(tl.mul(8)).mul(0.12).mul(nod) as N;
    if (said) {
      // some of them nod along to whoever has the word at their table
      const s = uTime.sub(said.since).sub(phase.mul(0.45));
      nods = nods.add(sin(s.mul(8)).mul(0.09).mul(smoothstep(1, 1.2, s)).mul(float(1).sub(smoothstep(1.8, 2.1, s))).mul(step(0.6, fract(phase.mul(17).add(said.since.mul(3.1))))).mul(step(0, said.who)).mul(float(1).sub(mine)).mul(float(1).sub(said.listen)));
    }
    const tip = sin(uTime.mul(0.9).add(phase.mul(10.7))).mul(0.01).add(nods).add(talk ? beat.mul(0.05).mul(talk) : float(0)).sub(laugh.mul(0.14)).sub(gasp.mul(0.08)).mul(motion);
    const headQ = euler(turn.y.add(tip), turn.x, sin(uTime.mul(0.7).add(phase.mul(9))).mul(0.03).mul(motion));
    // arriving or leaving: they grow from a little smaller as they fade in (the building, under reduced motion: only the fade)
    const g = mix(float(0.8), float(1), here), size = (this.building ? mix(float(1), g, motion) : g).mul(step(0.002, here));
    const ca = facing.cos(), sa = facing.sin(), way = (v: N): N => vec3(v.x.mul(ca).add(v.z.mul(sa)), v.y, v.z.mul(ca).sub(v.x.mul(sa)));
    // the face listens: a resting smile of their own, eyes on the speaker (past the head's turn they go the rest of the
    // way), the room's reaction on it
    // (a mouth going, for whoever is talking at a table you can't make out)
    const chatty = talk ? talk.mul(abs(sin(uTime.mul(8.7).add(phase.mul(23))))).mul(abs(sin(uTime.mul(2.9).add(phase.mul(11)))).mul(0.34).add(0.16)) : float(0);
    const open = laugh.mul(0.34).add(gasp.mul(0.28)).add(chatty), z = float(0), brow = gasp.mul(0.8).add(lean.mul(0.15)).add(hands ? hands.mul(0.35) : float(0));
    const face = [vec4(open, laugh.mul(0.4).sub(gasp.mul(0.7)), z, z), vec4(gasp.mul(0.25).add(1), laugh.mul(0.35), z, laugh), vec4(brow, brow, gasp.mul(0.25), phase.mul(0.22).add(0.08).add(laugh.mul(0.85)).sub(gasp.mul(0.1))),
      vec4(z, laugh.mul(0.8), laugh.mul(0.4), z), vec4(turn.z, clamp(turn.y.mul(-0.5), -1, 1), open.mul(0.8), z)];
    return { look, bone, head: { p: bent(headAt), q: headQ }, at: (p, wide = true) => way(wide ? p.mul(vec3(width, 1, width)) : p).mul(size).add(pos), way, see: here, face, jaw: open.mul(0.8), mug: hands ? float(1).sub(hands.mul(1.5)).max(0) : undefined };
  }

  /** (the building) a table's own conversation, in the shader (chat()) */
  private table(k: N) {
    const t = textureLoad(this.u.talk, ivec2(k, 0)).toVar() as N;
    return { who: t.x as N, since: t.y as N, until: t.z as N, listen: t.w as N };
  }

  /** Everyone in the hall, in the order they were placed. Their looks come from their names (as at the tables). */
  /** A new floor: everyone on it, with their places (null: none yet, see place()). Nobody joined later, nobody
   *  looking anywhere yet. */
  set(names: string[], places: (Place | null)[]) {
    this.heads = new Heads();
    this.layout(names, places.map((p) => p ?? NOWHERE));
    this.atTarget = 1e9; this.u.at.value = 1e9;
    this.voice.who = -1; this.voice.was.set(0, 0, 0); this.voice.at.set(0, 0, 0); this.voice.since = -100;
    this.lastSort = -1;
  }

  /** the textures and index lists for these people (a new floor, or the old one grown by a row) */
  private layout(names: string[], places: Place[]) {
    const n = names.length;
    this.n = n; this.names = names.slice();
    this.places = places;
    const rows = Math.max(1, Math.ceil(n / ROW));
    this.data = new Float32Array(ROW * TX * rows * 4);
    this.live = new Float32Array(ROW * rows * 4);
    this.heads.grow(ROW * rows);
    this.grid.clear(); this.ground = [];
    for (let i = 0; i < n; i++) this.write(i, names[i], this.places[i]);
    this.tex.dispose(); this.liveTex.dispose(); this.headTex.dispose();
    this.tex = new THREE.DataTexture(this.data, ROW * TX, rows, THREE.RGBAFormat, THREE.FloatType);
    this.liveTex = new THREE.DataTexture(this.live, ROW, rows, THREE.RGBAFormat, THREE.FloatType);
    this.headTex = new THREE.DataTexture(this.heads.at, ROW, rows, THREE.RGBAFormat, THREE.FloatType);
    this.tex.needsUpdate = this.liveTex.needsUpdate = this.headTex.needsUpdate = true;
    this.u.data.value = this.tex; this.u.live.value = this.liveTex; this.u.heads.value = this.headTex;
    this.lists(Math.max(1, n), true);
    this.lastSort = -1;
  }

  /** person i, new: who they are, how they rest, where, and that they're not away */
  private write(i: number, name: string, pl: Place) {
    const o = this.off(i), lk = lookOf(name), rests = restsOf(lk.phase);
    writeLook(this.data, o, lk);
    this.data.set([pl.x, pl.y, pl.z, pl.facing, pl.sit ? 1 : 0, rests[pl.sit ? 0 : 2], rests[pl.sit ? 1 : 3], this.building ? pl.table ?? -1 : pl.level], o + AT);
    this.live.set(this.building ? [0, 0, -100, -100] : [-1, 0, -100, 0], i * 4);
    if (pl.level === 0) { const k = cellKey(pl.x, pl.z); (this.grid.get(k) ?? this.grid.set(k, []).get(k)!).push(i); this.ground.push(i); }
  }
  /** the index lists, with room for `n` people (everyone, at most) */
  private lists(n: number, empty = false) {
    for (const d of this.lods) {
      if (d.pid.array.length < n || empty) {
        d.pid = new THREE.InstancedBufferAttribute(new Float32Array(n), 1).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
        for (const m of d.meshes) m.geometry.setAttribute('pid', d.pid);
      }
      if (empty) for (const m of d.meshes) { (m.geometry as THREE.InstancedBufferGeometry).instanceCount = 0; m.visible = false; }
    }
  }

  /** One more person (someone new on the floor, out of the lift earlier): at the end of the list; the textures grow by a
   *  row when they're full (64 people), so this is cheap. Their index. */
  append(name: string, place: Place): number {
    const i = this.n, rows = Math.ceil((i + 1) / ROW);
    if (rows * ROW * TX * 4 > this.data.length) {
      const names = this.names.concat(name), places = this.places.concat(place), live = this.live.slice(0, i * 4);
      this.layout(names, places);
      this.live.set(live); this.liveTex.needsUpdate = true;
      return i;
    }
    this.write(i, name, place);
    this.names.push(name); this.places.push(place); this.n++;
    if (this.lods[0].pid.array.length < this.n) this.lists(this.n + 64);
    this.tex.needsUpdate = this.liveTex.needsUpdate = true;
    this.lastSort = -1;
    return i;
  }

  /** has person i a place of their own yet? (someone at a table since the room was laid out gets theirs when they first
   *  step back) */
  placed(i: number) { return i >= 0 && i < this.n && this.places[i].level >= 0; }
  /** Person i's place, given now: written into their texels (where they stand, which gallery), and into the ground's lists. */
  place(i: number, pl: Place) {
    const d = this.off(i);
    this.places[i] = pl;
    this.data[d + AT] = pl.x; this.data[d + AT + 1] = pl.y; this.data[d + AT + 2] = pl.z; this.data[d + AT + 3] = pl.facing; this.data[d + SEAT + 3] = this.building ? pl.table ?? -1 : pl.level;
    if (pl.level === 0) { const k = cellKey(pl.x, pl.z); (this.grid.get(k) ?? this.grid.set(k, []).get(k)!).push(i); this.ground.push(i); }
    this.tex.needsUpdate = true;
    this.lastSort = -1;
  }

  /** Person i (an index into set()'s names) steps out to a table (true), or back to their place (false). `fade`: seconds. */
  away(i: number, away: boolean, now: number, fade = true) {
    if (i < 0 || i >= this.n) return;
    const o = i * 4;
    if ((this.live[o + 1] > 0.5) === away) return;
    this.live[o + 1] = away ? 1 : 0;
    this.live[o + 2] = fade ? now : -100;
    this.liveTex.needsUpdate = true;
    this.lastSort = -1;
  }
  isAway(i: number) { return this.live[i * 4 + 1] > 0.5; }

  /** When each person joins (a narration turn; null: everyone is here, as on the floor), and where the playhead is. */
  joins(keys: ArrayLike<number> | null) {
    for (let i = 0; i < this.n; i++) this.live[i * 4] = keys ? keys[i] : -1;
    this.liveTex.needsUpdate = true;
    this.lastSort = -1;
  }
  /** the playhead, in turns: eased toward it (scrubbing ripples people in and out in join order), or set at once */
  playhead(k: number, ease = true) { this.atTarget = k; if (!ease) this.u.at.value = k; this.lastSort = -1; }
  /** is person i in the room right now (joined, and not away at a table)? */
  present(i: number) { const o = i * 4; return this.live[o + 1] < 0.5 && (this.building ? this.live[o] > 0.5 : this.live[o] < 0 || this.live[o] <= this.u.at.value + 0.5); }

  /** (the building) Person i is in the room at the floor's moment (on), or not: a fade from wherever the last one had
   *  got to (scrubbing back and forth over someone never pops them), after `delay` s when it starts from nothing (a
   *  ripple: those nearest their table first). True if it changed. */
  presence(i: number, on: boolean, now: number, delay = 0) {
    const o = i * 4, was = this.live[o] > 0.5;
    if (was === on || i < 0 || i >= this.n) return false;
    const k = Math.min(1, Math.max(0, (now - this.live[o + 3]) / FADE)), vis = was ? k : 1 - k;
    this.live[o] = on ? 1 : 0;
    // (visible `vis` now, going the other way: the fade's start is set so it continues from there)
    this.live[o + 3] = on ? (vis <= 0.001 ? now + delay : now - vis * FADE) : (vis >= 0.999 ? now + delay : now - (1 - vis) * FADE);
    this.liveTex.needsUpdate = true;
    if (on) this.soon = true;
    return true;
  }
  /** someone came in: sort again soon (not every frame of a drag: their fade takes longer than the wait) */
  private soon = false;
  /** (the building) Person i, an actor until now (away at a table), isn't in the room at the floor's moment: their place is
   *  empty. */
  vanish(i: number) {
    if (i < 0 || i >= this.n) return;
    this.live.set([0, 0, -100, -100], i * 4);
    this.liveTex.needsUpdate = true;
    this.lastSort = -1;
  }
  /** Nobody is half way: whoever was coming is here, and whoever was going has gone (the picture cuts). */
  whole(now: number) {
    let some = false;
    for (let o = 2; o < this.n * 4; o += 4) for (const k of [o, o + 1]) if (now - this.live[k] < FADE) { this.live[k] = -100; some = true; }
    if (some) { this.liveTex.needsUpdate = true; this.lastSort = -1; }
  }

  /** the voice the floor is hearing: whose (a crowd index), where their head is, since when, and where the one before was */
  readonly voice = { who: -1, at: new THREE.Vector3(), since: -100, was: new THREE.Vector3() };
  /** Heads turn to whoever is speaking now (a world point), a ripple from those nearest. `now`: the scene clock. */
  focus(at: THREE.Vector3, now: number, who = -1) {
    const v = this.voice, y = at.y - this.group.position.y;
    // (the same speaker, moving (walking up to the table): heads follow them)
    const same = who >= 0 ? who === v.who : Math.abs(v.at.x - at.x) + Math.abs(v.at.y - y) + Math.abs(v.at.z - at.z) < 0.15;
    if (!same) { v.was.copy(v.at); v.who = who; v.since = now; }
    v.at.set(at.x, y, at.z);
  }
  /** A reaction ripples out from (x, z) through everyone here: a laugh, a gasp, nods, leaning in. */
  react(kind: Reaction, x: number, z: number, now: number, amp = 1) {
    // one ripple at a time: a smaller one (nods for points) never cuts off a bigger one still going through the room
    const r = this.u.react.value, k = REACT[kind];
    if (now - r.z < 2.6 && now >= r.z - 0.5 && RANK[k] < RANK[r.w | 0]) return;
    r.set(x, z, now, k); this.u.reactAmp.value = amp;
  }

  /** Once a frame: ease the playhead; every SORT_EVERY seconds sort who is drawn how, and at once when the camera has moved,
   *  turned or widened past what they were sorted for (a cut to a lens close by, turned another way, left out whoever was
   *  behind the new face, and then there they all were); and turn their heads. */
  update(camera: THREE.PerspectiveCamera, now: number, dt: number) {
    if (!this.n) return;
    const at = this.u.at.value, to = this.atTarget;
    if (at !== to) this.u.at.value = Math.abs(to - at) < 0.02 ? to : at + (to - at) * Math.min(1, dt * 6);
    camera.getWorldDirection(this.camDir);
    const v = this.view, jumped = camera.position.distanceToSquared(v.at) > 0.36 || this.camDir.dot(v.dir) < TURNED || camera.fov > v.fov * 1.1;
    if (jumped || this.lastSort < 0 || now - this.lastSort >= (this.soon ? 0.05 : SORT_EVERY)) {
      this.soon = false;
      this.lastSort = now; v.at.copy(camera.position); v.dir.copy(this.camDir); v.fov = camera.fov;
      this.sort(camera, now);
    }
    this.turnHeads(now);
  }

  /** Every head that's drawn comes round a little further to what it's looking at: those far off, a third of them a frame. */
  private turnHeads(now: number) {
    if (now !== this.turned) { this.turned = now; this.frame++; }
    this.lods.forEach((d, l) => {
      const ids = d.pid.array, n = (d.meshes[0].geometry as THREE.InstancedBufferGeometry).instanceCount;
      for (let k = 0; k < n; k++) { const due = this.heads.due(ids[k], this.frame); if (due || l < 2) this.turnHead(ids[k], now); }
    });
    this.headTex.needsUpdate = true;
  }
  private frame = 0;
  private turned = -1;
  private turnHead(i: number, now: number) {
    const to = this.lookingAt(i, now), phase = this.data[this.off(i) + 3];
    this.heads.look(i, to.yaw, to.down, now, 0.85 + ((phase * 3.7) % 1) * 0.4);
  }

  /** What person i has to look at now: how far round it is from the way they face, and how far down. */
  private lookingAt(i: number, now: number) {
    const o = this.off(i), d = o + AT, D = this.data, phase = D[o + 3], out = this.to, idle = Math.sin(now * 0.2 + phase * 40);
    const t = this.building && D[d + 7] >= 0 ? this.chats[D[d + 7]] : null, mine = t?.c.who === i;
    // one in eight are elsewhere, as people in a crowd are
    if (phase <= 0.125 && !mine) { out.yaw = idle * 0.6; out.down = 0.05; return out; }
    // whoever is speaking: those nearest the voice first, each in their own time (nobody turns to where they've just been
    // heard from themselves)
    const h = this.headAt(i, this.pc), v = this.voice;
    let at: THREE.Vector3 | null = now - v.since > h.distanceTo(v.at) * 0.05 + phase * 0.45 + 0.12 || beside(h, v.was) ? v.at : v.was;
    // (the building) a hall doesn't all turn to one voice: a table listens to it, or keeps to its own talk, turned to whoever
    // has the word there (they look back at whoever had it before, and round the table); a gasp turns everyone
    if (t && t.c.listen !== now - t.c.turned > phase * 0.6 && this.gasping(d, phase, now) < 0.5) {
      const c = t.c, before = c.before >= 0 ? t.before : null;
      at = mine || (c.before !== i && now - c.since < phase * 0.45) ? before : c.who >= 0 ? t.who : null;
    }
    if (!at || beside(h, at)) { out.yaw = idle * 0.35; out.down = 0.1; }
    else {
      const x = at.x - h.x, z = at.z - h.z, yaw = Math.atan2(x, z) - D[d + 3];
      out.yaw = yaw - Math.round(yaw / (2 * Math.PI)) * 2 * Math.PI;
      out.down = Math.max(-0.45, Math.min(0.75, Math.atan2(h.y - at.y, Math.hypot(x, z))));
    }
    if (mine) out.yaw += Math.sin(now * 0.8 + phase * 12) * 0.32;
    return out;
  }
  private to = { yaw: 0, down: 0 };

  /** (nobody nearer the camera than `clear` is drawn) */
  private sort(camera: THREE.PerspectiveCamera, now: number, clear = 0) {
    // a slightly wider frustum than the lens, so a glide between sorts never shows anyone missing at the edges
    const fov = camera.fov;
    camera.updateMatrixWorld();                           // (the rig has just moved it: this frame's view, not the last one's)
    camera.fov = Math.min(170, fov * 1.25); camera.updateProjectionMatrix();
    this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.m);
    camera.fov = fov; camera.updateProjectionMatrix();
    const y0 = this.group.position.y, cx = camera.position.x, cy = camera.position.y, cz = camera.position.z;
    const lists = this.lods.map((d) => d.pid.array as Float32Array), counts = [0, 0, 0, 0], [n0, n1, n2] = NEAR.map((d) => d * this.ease);
    for (let i = 0; i < this.n; i++) {
      const o = i * 4;
      if (this.live[o + 1] > 0.5 && (this.live[o + 2] < -50 || now - this.live[o + 2] > 0.4)) continue;   // away (faded out, or never shown)
      if (this.building ? this.live[o] < 0.5 && now - this.live[o + 3] > FADE + 0.05 : this.live[o] >= 0 && this.live[o] > Math.max(this.u.at.value, this.atTarget) + 0.6) continue;   // not joined yet (the building: not in the room, faded out)
      const d = this.off(i) + AT;
      if (!this.building && this.data[d + 7] > this.u.levels.value) continue;          // a gallery, seen from outside the glass
      const x = this.data[d], y = this.data[d + 1] + y0 + 0.9, z = this.data[d + 2];
      this.sph.center.set(x, y, z); this.sph.radius = 1.1;
      if (!this.frustum.intersectsSphere(this.sph) || Math.hypot(x - cx, z - cz) < clear) continue;
      const dist = Math.hypot(x - cx, y - cy, z - cz), l = dist < n0 ? 0 : dist < n1 ? 1 : dist < n2 ? 2 : 3;
      lists[l][counts[l]++] = i;
    }
    this.lods.forEach((d, l) => {
      const n = counts[l];
      if (n) { d.pid.clearUpdateRanges(); d.pid.addUpdateRange(0, n); d.pid.needsUpdate = true; }
      for (const m of d.meshes) { (m.geometry as THREE.InstancedBufferGeometry).instanceCount = n; m.visible = n > 0; }
    });
    const tris = this.triangles();
    this.ease = tris > BUDGET ? Math.max(0.3, this.ease * 0.85) : tris < BUDGET * 0.7 ? Math.min(1, this.ease * 1.06) : this.ease;
  }

  /** sort again at the next update (what's drawn just changed: the galleries came into view) */
  resort() { this.lastSort = -1; }
  /** Who is drawn, and how finely, in one picture through another lens: somebody's photo. The room's is worked out afresh
   *  after it, and nobody in it is any different for it. (Every head the lens saw was turned a frame or two further round) */
  forPhoto(lens: THREE.PerspectiveCamera, now: number, clear: number) {
    const { ease } = this;
    this.sort(lens, now, clear);
    this.ease = ease; this.headTex.needsUpdate = true;
    this.resort();
  }

  /** how much of person i is drawn (0..1), as the shader has it: person() (for checks) */
  visible(i: number, now: number) {
    const o = i * 4, since = (t: number, d: number) => Math.min(1, Math.max(0, (now - t) / d)), flip = since(this.live[o + 3], FADE), away = since(this.live[o + 2], 0.35);
    return (this.live[o] > 0.5 ? flip : 1 - flip) * (this.isAway(i) ? 1 - away : away);
  }
  /** who's in the picture and isn't drawn: here, or enough of them to see (for checks) */
  missing(camera: THREE.PerspectiveCamera, now: number) {
    const drawn = new Set(this.lods.flatMap((d, l) => [...(d.pid.array as Float32Array).subarray(0, this.drawn()[l])])), out: number[] = [];
    this.frustum.setFromProjectionMatrix(this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (let i = 0; i < this.n; i++) {
      this.headAt(i, this.pc).y += this.group.position.y;
      if (!drawn.has(i) && this.visible(i, now) > 0.15 && this.frustum.containsPoint(this.pc)) out.push(i);
    }
    return out;
  }
  /** how many are drawn at each level of detail (for checks) */
  drawn() { return this.lods.map((d) => (d.meshes[0].geometry as THREE.InstancedBufferGeometry).instanceCount); }
  /** triangles the audience sends the GPU this frame (the budget is in triangles, not people) */
  triangles() { return this.drawn().reduce((n, c, l) => n + c * this.lods[l].tris, 0); }

  /** The person whose head is under a ray (anyone here), or -1. */
  pick(ray: THREE.Ray) {
    let best = -1, bestT = Infinity;
    const c = this.pc, q = this.pq, y0 = this.group.position.y;
    for (let i = 0; i < this.n; i++) {
      if (!this.present(i) || this.places[i].level > this.u.levels.value) continue;
      this.headAt(i, c); c.y += y0;
      const t = ray.closestPointToPoint(c, q).distanceTo(c) < 0.24 ? ray.origin.distanceTo(c) : Infinity;
      if (t < bestT) { bestT = t; best = i; }
    }
    return best;
  }
  private pc = new THREE.Vector3();
  private pq = new THREE.Vector3();
  /** person i's head, room space (their resting pose) */
  headAt(i: number, out: THREE.Vector3) {
    const o = this.off(i), d = o + AT;
    return out.set(this.data[d], this.data[d + 1] + headY(this.data[o + 7], this.data[d + 4] > 0.5 ? 0 : 1), this.data[d + 2]);
  }
  /** Which way person i's head is turned (yaw from the way they face, and how far down), as it was last drawn, and what their
   *  hands are doing: whoever takes over from them does it there. (Out of the picture, nobody has looked after their head:
   *  where it has got to since) */
  headTurn(i: number, now: number): { yaw: number; down: number; busy?: Busy } {
    if (this.heads.behind(i, now)) this.turnHead(i, now);
    return { yaw: this.heads.at[i * 4], down: this.heads.at[i * 4 + 1], busy: this.busy(i, now) };
  }
  /** What person i is doing with their hands, if they have the word at their table: as person() has the shader draw it. */
  busy(i: number, now: number): Busy | undefined {
    const o = this.off(i), d = this.data, phase = d[o + 3], c = this.building && this.chats[d[o + SEAT + 3]]?.c;
    if (!c || c.who !== i || !this.u.motion.value) return undefined;
    const talk = smooth01((now - c.since) / 0.25) * (1 - smooth01((now - c.until) / TRAIL + 1)), sway = Math.sin(now * 1.7 + phase * 17) + Math.sin(now * 0.93 + phase * 5);
    return { talk, up: talk * smooth01((sway + 0.35) / 0.75) * (Math.sin(now * 5.3 + phase * 31) * 0.1 + 0.86), how: d[o + SEAT] * TALKS + (Math.floor((c.since * 7.13 + phase * 3) * TALKS) % TALKS) };
  }
  /** ...and which way it's drawn (for checks: asked where it is now, it goes there) */
  headDrawn(i: number) { return this.heads.at[i * 4]; }
  /** ...and where their elbows, hands, knees and feet are (the room's space; for checks): what person() has the shader do, in
   *  numbers, all but the leaning */
  limbs(i: number, now: number) {
    const d = this.data, o = this.off(i), a = o + AT, height = d[o + 7], w = d[o + 11], s = Math.sin(d[a + 3]), c = Math.cos(d[a + 3]), sit = d[a + 4] > 0.5;
    const rows = (this.u.poses.value.image as { data: Float32Array }).data, busy = this.busy(i, now), other = this.u.motion.value ? shifted(d[o + 3], now) : 0;
    return LIMBS.map((k) => {
      const at = (row: number, q: number) => rows[row * POSE + k * 8 + q];
      const [x, y, z] = [0, 1, 2].map((q) => { const rest = at(d[a + 5], q) * (1 - other) + at(d[a + 6], q) * other; return busy ? rest + (at(TALK_ROW + busy.how, q) - rest) * busy.up : rest; });
      const up = sit ? y + (headY(height, 0) - headY(1, 0)) * smooth01((y - 0.8) / 0.35) : (y * headY(height, 1)) / headY(1, 1);
      return [d[a] + (x * c + z * s) * w, d[a + 1] + up, d[a + 2] + (z * c - x * s) * w];
    });
  }
  /** ...and person i takes over from whoever has been acting for them, whose head is turned like this (`way`: in the world) */
  turnedFrom(i: number, way: number, down: number, now: number) {
    const yaw = way - this.places[i].facing;
    this.heads.set(i, yaw - Math.round(yaw / (2 * Math.PI)) * 2 * Math.PI, down, now);
  }
  /** how far into a gasp someone is, if one is going through the room (it turns everyone to the floor's speaker) */
  private gasping(d: number, phase: number, now: number) {
    const r = this.u.react.value, far = Math.hypot(this.data[d] - r.x, this.data[d + 2] - r.y), t = now - r.z - far / 4 - phase * 0.3;
    return r.w === REACT.gasp ? Math.min(1, smooth01(t / 0.25) * (1 - smooth01(t - 1.1)) * this.u.reactAmp.value * (1 - smooth01((far - 8) / 8))) : 0;
  }
  /** everyone here on the ground within r of (x, z), and those not here yet who are `due`: their indices (for the
   *  director: who could block a shot) */
  near(x: number, z: number, r: number, out: number[], due?: (i: number) => boolean) {
    out.length = 0;
    const k0 = Math.floor(x - r), k1 = Math.floor(x + r), j0 = Math.floor(z - r), j1 = Math.floor(z + r);
    for (let a = k0; a <= k1; a++) for (let b = j0; b <= j1; b++) for (const i of this.grid.get(cellKey(a + 0.5, b + 0.5)) ?? []) {
      if (!this.present(i) && !due?.(i)) continue;
      const p = this.places[i];
      if (Math.hypot(p.x - x, p.z - z) <= r) out.push(i);
    }
    return out;
  }
}

/** pose.ts's headY, in the shader */
const headTall = (height: N, stand: N): N => height.mul(0.54).mul(stand.mul(1.5).add(1)).add(float(1).sub(stand).mul(SEAT_LIFT)).add(0.17);
/** the resting poses (pose.ts), a row each: two texels a bone */
function restTexture() {
  const p = restPoses(), t = new THREE.DataTexture(p, BONES * 2, p.length / (BONES * 8), THREE.RGBAFormat, THREE.FloatType);
  t.needsUpdate = true;
  return t;
}
const cellKey = (x: number, z: number) => (Math.floor(x) + 64) * 256 + (Math.floor(z) + 64);
/** is this their own head, or as good as? */
const beside = (a: THREE.Vector3, b: THREE.Vector3) => Math.abs(a.x - b.x) + Math.abs(a.z - b.z) < 0.3;
const smooth01 = (x: number) => { const c = Math.max(0, Math.min(1, x)); return c * c * (3 - 2 * c); };
