// The audience: everyone in a room who isn't acting right now, seated at their tables or standing round them, alive
// however many there are. Nobody here costs the CPU a thing per frame: each person is a few numbers in a texture (what
// they look like, where they are, the two poses they rest in), and the vertex shader does the living: they shift from one
// pose to the other in their own time, blink, turn their heads to whoever is speaking (a ripple, nearest first, never in
// step), talk among themselves at the tables nobody is listening to (chatter.ts), and react as one room (a laugh, a gasp,
// nods, travelling out from the table). They're drawn by the same shaders
// as the people who act (figure.ts), at four levels of detail by distance, and only those in view: every few frames the
// CPU sorts the room into lists of indices (a few thousand numbers), and that is all.
import * as THREE from 'three/webgpu';
import {
  If, uniform, textureLoad, ivec2, int, float, vec2, vec3, vec4, sin, atan, clamp, smoothstep, mix, step, abs, max, select, attribute, length, texture, normalize, fract, floor,
} from 'three/tsl';
import { bodyGeo, headGeo, hairGeo, shadeGeo, bodyMaterial, headMaterial, hairMaterial, shadeMaterial, euler, lookOf, writeLook, LOOK, type Lod, type N, type Person } from './figure.ts';
import { BONES, SEAT_LIFT, TALKS, TALK_ROW, headY, restPoses, restsOf } from './pose.ts';
import { SHADE_ORDER } from './people.ts';
import { uTime } from './world.ts';
import type { Place } from './hall.ts';
import { TRAIL, silence, type Chat } from './chatter.ts';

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
/** how far a head turns before the eyes go the rest of the way (radians) */
const TURN = 1.05;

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
  /** a body, a head, hair (near enough to have its own mesh) and a shadow per level of detail, and who they're for */
  private lods: { meshes: THREE.Mesh[]; pid: THREE.InstancedBufferAttribute; tris: number }[] = [];
  /** the shaders' inputs */
  readonly u = {
    data: texture(this.tex), live: texture(this.liveTex), poses: texture(restTexture()), talk: texture(new THREE.DataTexture(new Float32Array(4), 1, 1, THREE.RGBAFormat, THREE.FloatType)),
    focusA: uniform(new THREE.Vector3()), focusB: uniform(new THREE.Vector3()), focusT: uniform(-100),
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

  /** (the building) every table's own conversation, three texels each: [the head of whoever has the word, since when], [the
   *  head of whoever had it before, when this one is done], [who, 1: listening to the floor's voice, since when, who before] */
  private talk = new Float32Array(12);
  private talkTex = new THREE.DataTexture(this.talk, 3, 1, THREE.RGBAFormat, THREE.FloatType);
  /** So many tables, all quiet. */
  tables(n: number) {
    this.talkTex.dispose();
    this.talk = new Float32Array(Math.max(1, n) * 12);
    this.talkTex = new THREE.DataTexture(this.talk, Math.max(1, n) * 3, 1, THREE.RGBAFormat, THREE.FloatType);
    this.u.talk.value = this.talkTex;
    for (let k = 0, c = silence(); k < Math.max(1, n); k++) this.chat(k, c);
  }
  /** Table k's conversation, as it is now. */
  chat(k: number, c: Chat) {
    const o = k * 12, t = this.talk, h = this.pc;
    if (c.who >= 0) { this.headAt(c.who, h); t[o] = h.x; t[o + 1] = h.y; t[o + 2] = h.z; }
    if (c.before >= 0) { this.headAt(c.before, h); t[o + 4] = h.x; t[o + 5] = h.y; t[o + 6] = h.z; }
    t[o + 3] = c.since; t[o + 7] = c.until;
    t[o + 8] = c.who; t[o + 9] = c.listen ? 1 : 0; t[o + 10] = c.turned; t[o + 11] = c.before;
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
      // (what's in their hand stays in it)
      if (hands) If(hands.greaterThan(0.002), () => { p.xyz.assign(mix(p.xyz, at(0, how!).xyz, hands)); q.assign(mix(q, at(1, how!), hands)); });
      return { p: bent(vec3(p.x, mix(p.y.mul(tall), p.y.add(up.mul(smoothstep(0.8, 1.15, p.y))), sit), p.z)), w: p.w, q: normalize(q) };
    };
    // where they look: whoever is speaking (from A to B, a beat later the further they are, each in their own time);
    // one in eight are elsewhere, as people in a crowd are (headTurn() says the same, for whoever takes over from them)
    const headAt = vec3(0, mix(headTall(height, float(1)), headTall(height, float(0)), sit), 0) as N, eyes = pos.add(headAt);
    const lag = length(pos.sub(this.u.focusB)).mul(0.05).add(phase.mul(0.45)).add(0.12), F = mix(this.u.focusA, this.u.focusB, smoothstep(0, 0.9, uTime.sub(this.u.focusT).sub(lag)));
    const aim = (at: N) => { const to = at.sub(eyes) as N, raw = atan(to.x, to.z).sub(facing); return vec2(atan(sin(raw), raw.cos()), atan(to.y.negate(), length(vec2(to.x, to.z))).clamp(-0.45, 0.75)) as N; };
    const idle = sin(uTime.mul(0.2).add(phase.mul(40))), elsewhere = step(phase, float(0.125)).mul(float(1).sub(mine));
    let look2 = aim(F) as N, nods = sin(tl.mul(8)).mul(0.12).mul(nod) as N;
    if (said) {
      // (the building) a hall doesn't all turn to one voice: a table listens to it, or keeps to its own talk, turned to
      // whoever has the word there (they look back at whoever had it before, and round the table); a gasp turns everyone
      const rest = vec2(idle.mul(0.35), 0.1), s = uTime.sub(said.since).sub(phase.mul(0.45)), was = mix(rest, aim(said.last), step(0, said.before)) as N;
      const now = mix(mix(rest, aim(said.head), step(0, said.who)), was.add(vec2(sin(uTime.mul(0.8).add(phase.mul(12))).mul(0.32), 0)), mine) as N;
      const turned = smoothstep(0, 0.9, uTime.sub(said.turned).sub(phase.mul(0.6)));
      look2 = mix(mix(was, now, smoothstep(0, 0.55, s)), look2, max(mix(float(1).sub(turned), turned, said.listen), gasp.min(1))) as N;
      // some of them nod along
      nods = nods.add(sin(s.mul(8)).mul(0.09).mul(smoothstep(1, 1.2, s)).mul(float(1).sub(smoothstep(1.8, 2.1, s))).mul(step(0.6, fract(phase.mul(17).add(said.since.mul(3.1))))).mul(step(0, said.who)).mul(float(1).sub(mine)).mul(float(1).sub(said.listen)));
    }
    const yawTo = look2.x, pitchTo = look2.y, yaw = mix(clamp(yawTo, -TURN, TURN), idle.mul(0.6), elsewhere);
    const tip = sin(uTime.mul(0.9).add(phase.mul(10.7))).mul(0.01).add(nods).add(talk ? beat.mul(0.05).mul(talk) : float(0)).sub(laugh.mul(0.14)).sub(gasp.mul(0.08)).mul(motion);
    const headQ = euler(mix(pitchTo, float(0.05), elsewhere).add(tip), yaw, sin(uTime.mul(0.7).add(phase.mul(9))).mul(0.03).mul(motion));
    // arriving or leaving: they grow from a little smaller as they fade in (the building, under reduced motion: only the fade)
    const g = mix(float(0.8), float(1), here), size = (this.building ? mix(float(1), g, motion) : g).mul(step(0.002, here));
    const ca = facing.cos(), sa = facing.sin(), way = (v: N): N => vec3(v.x.mul(ca).add(v.z.mul(sa)), v.y, v.z.mul(ca).sub(v.x.mul(sa)));
    // the face listens: a resting smile of their own, eyes on the speaker (past the head's turn they go the rest of the
    // way), the room's reaction on it
    // (a mouth going, for whoever is talking at a table you can't make out)
    const chatty = talk ? talk.mul(abs(sin(uTime.mul(8.7).add(phase.mul(23))))).mul(abs(sin(uTime.mul(2.9).add(phase.mul(11)))).mul(0.34).add(0.16)) : float(0);
    const open = laugh.mul(0.34).add(gasp.mul(0.28)).add(chatty), z = float(0), brow = gasp.mul(0.8).add(lean.mul(0.15)).add(hands ? hands.mul(0.35) : float(0));
    const gaze = clamp(yawTo.sub(clamp(yawTo, -TURN, TURN)).mul(1.6).add(yaw.mul(0.3)), -1, 1).mul(float(1).sub(elsewhere));
    const face = [vec4(open, laugh.mul(0.4).sub(gasp.mul(0.7)), z, z), vec4(gasp.mul(0.25).add(1), laugh.mul(0.35), z, laugh), vec4(brow, brow, gasp.mul(0.25), phase.mul(0.22).add(0.08).add(laugh.mul(0.85)).sub(gasp.mul(0.1))),
      vec4(z, laugh.mul(0.8), laugh.mul(0.4), z), vec4(gaze, clamp(pitchTo.negate().mul(0.5), -1, 1), open.mul(0.8), z)];
    return { look, bone, head: { p: bent(headAt), q: headQ }, at: (p, wide = true) => way(wide ? p.mul(vec3(width, 1, width)) : p).mul(size).add(pos), way, see: here, face, jaw: open.mul(0.8) };
  }

  /** (the building) a table's own conversation, in the shader (chat()) */
  private table(k: N) {
    const at = (n: number): N => textureLoad(this.u.talk, ivec2(k.mul(3).add(n), 0)).toVar() as N, a = at(0), b = at(1), c = at(2);
    return { head: a.xyz as N, since: a.w as N, last: b.xyz as N, until: b.w as N, who: c.x as N, listen: c.y as N, turned: c.z as N, before: c.w as N };
  }

  /** Everyone in the hall, in the order they were placed. Their looks come from their names (as at the tables). */
  /** A new floor: everyone on it, with their places (null: none yet, see place()). Nobody joined later, nobody
   *  looking anywhere yet. */
  set(names: string[], places: (Place | null)[]) {
    this.layout(names, places.map((p) => p ?? NOWHERE));
    this.atTarget = 1e9; this.u.at.value = 1e9;
    this.focusWho = -1; this.u.focusA.value.set(0, 0, 0); this.u.focusB.value.set(0, 0, 0); this.u.focusT.value = -100;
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
    this.grid.clear(); this.ground = [];
    for (let i = 0; i < n; i++) this.write(i, names[i], this.places[i]);
    this.tex.dispose(); this.liveTex.dispose();
    this.tex = new THREE.DataTexture(this.data, ROW * TX, rows, THREE.RGBAFormat, THREE.FloatType);
    this.liveTex = new THREE.DataTexture(this.live, ROW, rows, THREE.RGBAFormat, THREE.FloatType);
    this.tex.needsUpdate = this.liveTex.needsUpdate = true;
    this.u.data.value = this.tex; this.u.live.value = this.liveTex;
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
  /** (the building) Person i, an actor until now (away at a table), isn't in the room at the floor's moment: their
   *  instance takes over where the actor stood and fades out from there (no pop: sorted at once, or their chair was empty
   *  for a moment, and then there they were again, fading). */
  vanish(i: number, now: number, fade = true) {
    if (i < 0 || i >= this.n) return;
    const o = i * 4;
    this.live[o] = 0; this.live[o + 1] = 0; this.live[o + 2] = -100; this.live[o + 3] = fade ? now : now - 10;
    this.liveTex.needsUpdate = true;
    this.lastSort = -1;
  }


  /** Heads turn to whoever is speaking now (a world point), a ripple from those nearest. `now`: the scene clock. */
  focus(at: THREE.Vector3, now: number, who = -1) {
    const u = this.u, y = at.y - this.group.position.y;
    // the same speaker, moving (walking up to the table): heads follow them, the turn already under way carries on
    if (who >= 0 && who === this.focusWho) {
      u.focusB.value.set(at.x, y, at.z);
      if (now - u.focusT.value > 2.5) u.focusA.value.copy(u.focusB.value);   // (long since turned: nothing to blend from)
      return;
    }
    if (who < 0 && Math.abs(u.focusB.value.x - at.x) + Math.abs(u.focusB.value.y - y) + Math.abs(u.focusB.value.z - at.z) < 0.15) return;
    this.focusWho = who;
    const k = smooth01((now - u.focusT.value - 0.12) / 1.2);
    u.focusA.value.lerpVectors(u.focusA.value, u.focusB.value, k);           // from wherever heads had got to
    u.focusB.value.set(at.x, y, at.z); u.focusT.value = now;
  }
  private focusWho = -1;
  /** A reaction ripples out from (x, z) through everyone here: a laugh, a gasp, nods, leaning in. */
  react(kind: Reaction, x: number, z: number, now: number, amp = 1) {
    // one ripple at a time: a smaller one (nods for points) never cuts off a bigger one still going through the room
    const r = this.u.react.value, k = REACT[kind];
    if (now - r.z < 2.6 && now >= r.z - 0.5 && RANK[k] < RANK[r.w | 0]) return;
    r.set(x, z, now, k); this.u.reactAmp.value = amp;
  }

  /** Once a frame: ease the playhead; every SORT_EVERY seconds sort who is drawn how, and at once when the camera has moved,
   *  turned or widened past what they were sorted for (a cut to a lens close by, turned another way, left out whoever was
   *  behind the new face, and then there they all were). Nobody nearer the camera than `clear` is drawn. */
  update(camera: THREE.PerspectiveCamera, now: number, dt: number, clear = 0) {
    if (!this.n) return;
    const at = this.u.at.value, to = this.atTarget;
    if (at !== to) this.u.at.value = Math.abs(to - at) < 0.02 ? to : at + (to - at) * Math.min(1, dt * 6);
    camera.getWorldDirection(this.camDir);
    const v = this.view, jumped = camera.position.distanceToSquared(v.at) > 0.36 || this.camDir.dot(v.dir) < TURNED || camera.fov > v.fov * 1.1;
    if (!jumped && now - this.lastSort < (this.soon ? 0.05 : SORT_EVERY) && this.lastSort >= 0) return;
    this.soon = false;
    this.lastSort = now; v.at.copy(camera.position); v.dir.copy(this.camDir); v.fov = camera.fov;
    this.sort(camera, now, clear);
  }

  private sort(camera: THREE.PerspectiveCamera, now: number, clear: number) {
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
  /** Which way person i's head is turned right now (yaw from the way they face, and how far down), as person() has it in
   *  the shader: whoever takes over from them, or hands back to them, does it there. */
  headTurn(i: number, now: number): { yaw: number; down: number } {
    const o = this.off(i), d = o + AT, D = this.data, phase = D[o + 3], u = this.u, h = this.headAt(i, this.pc), A = u.focusA.value, B = u.focusB.value;
    const c = this.building && D[d + 7] >= 0 ? D[d + 7] * 12 : -1, T = this.talk, mine = c >= 0 && T[c + 8] === i;
    if (phase <= 0.125 && !mine) return { yaw: Math.sin(now * 0.2 + phase * 40) * 0.6, down: 0.05 };
    const aim = (x: number, y: number, z: number): [number, number] => {
      const raw = Math.atan2(x - h.x, z - h.z) - D[d + 3];
      return [Math.atan2(Math.sin(raw), Math.cos(raw)), Math.max(-0.45, Math.min(0.75, Math.atan2(h.y - y, Math.hypot(x - h.x, z - h.z))))];
    };
    const mixed = (p: [number, number], q: [number, number], k: number): [number, number] => [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k];
    const lag = Math.hypot(D[d] - B.x, D[d + 1] - B.y, D[d + 2] - B.z) * 0.05 + phase * 0.45 + 0.12, w = smooth01((now - u.focusT.value - lag) / 0.9);
    let look = aim(A.x + (B.x - A.x) * w, A.y + (B.y - A.y) * w, A.z + (B.z - A.z) * w);
    if (c >= 0) {                                          // (the building: their own table's talk, unless it's listening)
      const rest: [number, number] = [Math.sin(now * 0.2 + phase * 40) * 0.35, 0.1], was = T[c + 11] >= 0 ? aim(T[c + 4], T[c + 5], T[c + 6]) : rest;
      const to = mine ? [was[0] + Math.sin(now * 0.8 + phase * 12) * 0.32, was[1]] as [number, number] : T[c + 8] >= 0 ? aim(T[c], T[c + 1], T[c + 2]) : rest;
      const t = smooth01((now - T[c + 10] - phase * 0.6) / 0.9);
      look = mixed(mixed(was, to, smooth01((now - T[c + 3] - phase * 0.45) / 0.55)), look, Math.max(T[c + 9] > 0.5 ? t : 1 - t, this.gasping(d, phase, now)));
    }
    return { yaw: Math.max(-TURN, Math.min(TURN, look[0])), down: look[1] };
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
const smooth01 = (x: number) => { const c = Math.max(0, Math.min(1, x)); return c * c * (3 - 2 * c); };
