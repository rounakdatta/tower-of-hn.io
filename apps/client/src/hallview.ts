// The building, drawn (FLOOR_TIMELINE): the hall that holds a whole floor (building.ts says where everything is),
// its wood floor, its glass, a high dark ceiling with a skylight, and every table with its chairs and its lamp. All
// of it is a handful of instanced draws however many tables there are, and nothing here costs the CPU per frame but
// a few numbers per table: how lit each table is (it opens dark and lights with its first comment), how lively (a
// comment brightens its lamp and the warm pool of light under it, which fades as the table goes quiet), and which
// one has the floor. Those are what you see from across the hall, or from above while scrubbing: where the
// conversation is, and how much of it there is.
//
// Coming in from the tower, the hall is first only as wide and as high as the tower's own room (the glass you flew
// through); then its walls draw back to where the floor needs them and its ceiling goes up with them, a warm line running
// out across the boards ahead, and everything beyond appears as the line passes. Everything of the hall is drawn only
// inside that circle (uClip).
import * as THREE from 'three/webgpu';
import { positionWorld, cameraPosition, normalize, vec3, fract, smoothstep, floor as tfloor, mix, float, uv, sin, uniform, instancedBufferAttribute, length, vec2, abs, min, step, positionLocal, positionGeometry, normalView } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FLOOR_H, R as TOWER_R } from './city.ts';
import { uTime, rand, randCell, stars } from './world.ts';
import { uLift } from './interior.ts';
import { SHADE_Y, uBounce, uFill, bounced } from './figure.ts';
import { SHADE_ORDER } from './people.ts';
import { MOST_POSTS, posts, type Plan, type PlanTable } from './building.ts';
import { Shared } from './util.ts';

/** towerd's floors have at most 60 tables */
export const HALL_TABLES = 64;
const HALL_CHAIRS = HALL_TABLES * 8;
/** the light over a table, and what it turns to in a row */
const LAMPLIGHT = new THREE.Color(0xffd3a6), ROW = new THREE.Color(0xff3a22);
const Y_AXIS = new THREE.Vector3(0, 1, 0);
/** a pendant lamp hangs this high over its table */
export const LAMP_Y = FLOOR_H * 0.8;
/** the ceiling of the tower's own rooms (m) */
const LOW = FLOOR_H * 0.93;
/** the tops of a table and of a high one (m) */
export const TABLE_TOP = 0.765, TALL_TOP = 1.06;

/** how a table looks right now: opened (0..1, eased), its glow (0..), whether it has the floor (0..1, eased) */
export interface TableLook { lit: number; glow: number; focus: number }

export class HallView {
  group = new THREE.Group();
  /** the hall is drawn inside this radius (room space, round the middle): the walls drawing back as you come in */
  readonly uClip = uniform(TOWER_R);
  /** the warm line at the clip's edge while it moves (0: none) */
  readonly uEdge = uniform(0);
  R = TOWER_R;
  height = LOW;
  /** how high whoever's looking is over its floor (0: they're outside) */
  eye = 0;
  /** How high the ceiling is now: as low as the tower's own rooms' until you're through the glass, then up as the walls draw
   *  back, and never down on whoever's looking. (As high as the hall's from the moment you chose a floor, it stood over the
   *  tower's roof on all its posts, a cage round the neon; and coming in to any other, the floor above was a black lid over
   *  half the picture that went in one frame.) */
  get top() { return this.ceil.position.y; }
  private floorMesh: THREE.Mesh;
  private ceil: THREE.Mesh;
  private edge: THREE.Mesh;
  private posts: THREE.InstancedMesh;
  private tables: THREE.InstancedMesh;
  private chairs: THREE.InstancedMesh;
  private lamps: THREE.InstancedMesh;
  private pools: THREE.InstancedMesh;
  /** the soft shadows under tables and chairs (the lamp is over the table: a chair's falls outward) */
  private shades: THREE.InstancedMesh;
  /** per table: [lit, glow (eased, for the light), focus, -] */
  private aTable: THREE.InstancedBufferAttribute;
  /** per chair: its table's lit (a chair of a table that hasn't opened is pushed in, in the dark) */
  private aChair: THREE.InstancedBufferAttribute;
  private chairOf: Int16Array = new Int16Array(HALL_CHAIRS);
  private postsAt = -1;
  private reveal: { from: number; to: number; at: number; dur: number } | null = null;
  /** the lift, in the hall's glass */
  readonly lift = new THREE.Group();
  /** Put the lift in the glass in the direction of (x, z) from the middle (the door the room was given), facing in. */
  setLift(x: number, z: number) {
    const d = Math.hypot(x, z) || 1, r = this.R - 0.14;
    this.lift.position.set((x / d) * r, 1.06, (z / d) * r);
    this.lift.lookAt(0, 1.06 + this.group.position.y, 0);
  }
  /** its light, which never leaves the scene, dark while there's no hall: a material is built for whatever lights there are,
   *  so lamps that came and went with the hall had everything in view built again, in the frame you started flying in */
  readonly glow = new THREE.Group();
  /** the three warm lights of the room: over the liveliest tables, moving with the conversation */
  lights: THREE.PointLight[] = [];
  private fill: THREE.HemisphereLight;

  constructor() {
    const inside = this.inside();
    // the floor: the tower's warm planks, laid across the whole hall (world-space: the boards don't stretch as it grows)
    const fmat = new THREE.MeshStandardNodeMaterial({ roughness: 0.55, metalness: 0.0 });
    const plank = fract(positionWorld.x.mul(2.2)), id = tfloor(positionWorld.x.mul(2.2));
    const tone = randCell(vec3(id, tfloor(positionWorld.z.mul(0.5).add(rand(id).mul(3))), 0));
    // (dimmer toward the glass, and a little moonlight on the boards under the skylight)
    const out = uv().sub(0.5).length().mul(2);
    fmat.colorNode = mix(vec3(0.24, 0.14, 0.08), vec3(0.34, 0.2, 0.11), tone).mul(smoothstep(0.0, 0.04, plank).mul(0.25).add(0.75)).mul(smoothstep(1.02, 0.55, out).mul(0.45).add(0.55));
    fmat.emissiveNode = vec3(0.014, 0.02, 0.038).mul(smoothstep(0.42, 0.12, out)).mul(tone.mul(0.4).add(0.8));
    this.floorMesh = new THREE.Mesh(new THREE.CircleGeometry(1, 160), fmat);
    this.floorMesh.rotation.x = -Math.PI / 2; this.floorMesh.position.y = 0.012;
    // the ceiling: dark wood, a skylight over the middle of the hall (the night, with its own stars: painted on the glass they
    // were as big as a hand, and lay there like litter), a ring of warm light
    const cmat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    const rr = uv().sub(0.5).length().mul(2);
    cmat.colorNode = mix(vec3(0.075, 0.09, 0.15), vec3(0.03, 0.035, 0.06), smoothstep(0.05, 0.34, rr)).add(stars(normalize(positionWorld.sub(cameraPosition))))
      .mul(smoothstep(0.36, 0.34, rr)).add(vec3(0.045, 0.036, 0.03).mul(smoothstep(0.34, 0.36, rr)))
      .add(vec3(1.0, 0.7, 0.42).mul(smoothstep(0.01, 0.0, abs(rr.sub(0.35))).mul(1.4)));
    this.ceil = new THREE.Mesh(new THREE.CircleGeometry(1, 128), cmat);
    this.ceil.rotation.x = Math.PI / 2;
    // the warm line where the hall is being revealed
    const emat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const er = uv().sub(0.5).length().mul(2);
    emat.colorNode = vec3(1.0, 0.68, 0.38).mul(smoothstep(0.94, 1.0, er).mul(smoothstep(1.0, 0.995, er)).mul(this.uEdge).mul(2.2));
    this.edge = new THREE.Mesh(new THREE.CircleGeometry(1, 160), emat);
    this.edge.rotation.x = -Math.PI / 2; this.edge.position.y = 0.02;
    // the glass's mullions, all the way round (placed by update(): they stand at the clip's edge while the walls move)
    this.posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.07, 1, 0.09), new THREE.MeshStandardNodeMaterial({ color: 0x1b1d24, metalness: 0.8, roughness: 0.3 }), MOST_POSTS);
    this.posts.count = 0;

    // tables, chairs, lamps, and the pools of light under the tables: one instanced draw each
    this.aTable = new THREE.InstancedBufferAttribute(new Float32Array(HALL_TABLES * 4), 4);
    this.aChair = new THREE.InstancedBufferAttribute(new Float32Array(HALL_CHAIRS), 1);
    const look = instancedBufferAttribute(this.aTable);
    const lit = look.x, glow = look.y, focus = look.z, top$ = look.w;
    const top = new THREE.CylinderGeometry(1, 1, 0.05, 48); top.translate(0, 0.74, 0);
    const stem = new THREE.CylinderGeometry(0.05, 0.05, 0.7, 12); stem.translate(0, 0.37, 0);
    const foot = new THREE.CylinderGeometry(0.28, 0.32, 0.03, 24); foot.translate(0, 0.015, 0);
    const tmat = new THREE.MeshStandardNodeMaterial({ metalness: 0.05 });
    // (a table that hasn't opened yet is the same wood, a shade darker: furniture waiting, not missing)
    tmat.colorNode = mix(vec3(0.3, 0.16, 0.09), vec3(0.42, 0.24, 0.13), smoothstep(0.6, 1.0, uv().y)).mul(mix(float(0.55), float(1), lit));
    // (the stem and the foot are the same width under any top: undo the table's own scale for them)
    const below = step(positionGeometry.y, 0.71), under = below.mul(float(1).sub(top$));
    // (the top is polished; the foot isn't, or the cool light behind whoever the camera is on turns it white)
    tmat.roughnessNode = mix(float(0.42), float(0.85), below);
    tmat.positionNode = positionLocal.add(vec3(positionGeometry.x.mul(under), 0, positionGeometry.z.mul(under)));
    tmat.maskNode = inside;
    this.tables = new THREE.InstancedMesh(mergeGeometries([top, stem, foot]), tmat, HALL_TABLES);
    const seat = new THREE.BoxGeometry(0.36, 0.05, 0.36); seat.translate(0, 0.42, 0);
    const back = new THREE.BoxGeometry(0.36, 0.42, 0.04); back.translate(0, 0.64, -0.17);
    const legs = [[-0.15, -0.15], [0.15, -0.15], [-0.15, 0.15], [0.15, 0.15]].map(([x, z]) => { const g = new THREE.CylinderGeometry(0.018, 0.018, 0.42, 6); g.translate(x, 0.21, z); return g; });
    const cm = new THREE.MeshStandardNodeMaterial({ roughness: 0.6 });
    cm.colorNode = vec3(0.17, 0.13, 0.11).mul(mix(float(0.6), float(1), instancedBufferAttribute(this.aChair)));
    cm.emissiveNode = bounced();
    cm.maskNode = inside;
    this.chairs = new THREE.InstancedMesh(mergeGeometries([seat, back, ...legs]), cm, HALL_CHAIRS);
    // the lamp: none until the table opens; then warm, brighter with every comment, a touch brighter still with the floor
    const lmat = new THREE.MeshBasicNodeMaterial();
    // (the tower's own lamps burn at about 2.2: a quiet open table a little under that, a busy one a little over)
    const warmth = lit.mul(float(1.35).add(min(glow, float(2.0)).mul(0.45))).add(focus.mul(0.3));
    // (paper round a bulb: white-hot low down where the bulb is, deeper and dimmer to the top and round the sides. All one
    // brightness, it was a white triangle)
    const up = positionGeometry.y.sub(LAMP_Y - 0.1).div(0.2).clamp(0, 1), round_ = abs(normalView.z).mul(0.45).add(0.55);
    const paper = mix(vec3(1.0, 0.72, 0.42), vec3(0.62, 0.27, 0.09), up.pow(0.8)).mul(round_);
    lmat.colorNode = mix(vec3(0.05, 0.045, 0.04), paper.mul(warmth.add(sin(uTime.mul(2.0)).mul(0.02))), smoothstep(0.0, 0.08, lit));
    // (it unrolls from its tip as it lights, and rolls up again. Cut off whole when it was all but out, a dark shade hung there
    // over the boards, and in the next frame it didn't)
    lmat.maskNode = inside.and(up.greaterThan(float(1).sub(smoothstep(0, 0.7, lit).mul(1.01))));
    const shade = new THREE.ConeGeometry(0.24, 0.2, 24, 1, true); shade.translate(0, LAMP_Y, 0);
    const bulb = new THREE.SphereGeometry(0.06, 12, 8); bulb.translate(0, LAMP_Y - 0.03, 0);
    this.lamps = new THREE.InstancedMesh(mergeGeometries([shade, bulb]), lmat, HALL_TABLES);
    // the pool of light on the boards under a table: what reads from the far side of the hall (and from above)
    const pmat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const d = uv().sub(0.5).length().mul(2);
    const pool = smoothstep(1.0, 0.0, d).pow(1.6);
    pmat.colorNode = vec3(1.0, 0.62, 0.3).mul(pool.mul(lit.mul(float(0.05).add(min(glow, float(2.5)).mul(0.11))).add(focus.mul(0.08))));
    pmat.maskNode = inside;
    this.pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), pmat, HALL_TABLES);
    const smat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    smat.colorNode = vec3(0.012, 0.01, 0.014);
    smat.opacityNode = smoothstep(1.0, 0.4, uv().sub(0.5).length().mul(2)).mul(0.72);
    smat.maskNode = inside;
    this.shades = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), smat, HALL_TABLES + HALL_CHAIRS);
    for (const im of [this.posts, this.tables, this.chairs, this.lamps, this.pools, this.shades]) im.count = 0;
    this.pools.renderOrder = 1; this.shades.renderOrder = SHADE_ORDER;
    for (let i = 0; i < 3; i++) this.lights.push(new THREE.PointLight(LAMPLIGHT, 0, 9, 1.6));
    this.fill = new THREE.HemisphereLight(0xf3dfd0, 0x3a2a24, 0);
    this.glow.add(...this.lights, this.fill);
    // the lift, in the glass (setLift puts it where the door is): a dark frame round a warm doorway that brightens as
    // someone comes in (uLift, as in the tower's own room), its chime the sign someone has walked in
    const frame = new THREE.Mesh(new THREE.BoxGeometry(1.25, 2.12, 0.1), new THREE.MeshStandardNodeMaterial({ color: 0x23201d, metalness: 0.7, roughness: 0.35 }));
    const glowMat = new THREE.MeshBasicNodeMaterial();
    glowMat.colorNode = vec3(1.0, 0.74, 0.46).mul(uLift.mul(2.4).add(0.18));
    const doorway = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 1.95), glowMat);
    doorway.position.z = 0.06;
    (frame.material as THREE.MeshStandardNodeMaterial).maskNode = inside; glowMat.maskNode = inside;
    this.lift.add(frame, doorway);
    // (no cords: from above, the hall's worth of them crossed the whole picture; the lamps hang in the dark)
    this.group.add(this.floorMesh, this.edge, this.ceil, this.posts, this.tables, this.chairs, this.lamps, this.pools, this.shades, this.lift);
    this.group.traverse((o) => { o.frustumCulled = false; });      // (all round you: there's nothing to gain)
    this.group.visible = false;
  }

  /** drawn only inside the clip circle (room space: the group sits on the tower's axis) */
  inside() {
    return length(vec2(positionWorld.x, positionWorld.z)).lessThan(this.uClip);
  }

  /** Lay the hall out for a floor's plan (room space, already turned to face the way we came in). */
  build(plan: Plan, roomY: number) {
    this.R = plan.R;
    // a high hall for a wide floor (a ceiling at a man's height over fifty metres of floor is a cellar), never lower
    // than the tower's own room
    this.height = Math.max(LOW, Math.min(11, plan.R * 0.3));
    this.group.position.y = this.glow.position.y = roomY;
    for (const im of [this.tables, this.lamps, this.pools, this.chairs, this.shades]) im.count = 0;
    (this.aChair.array as Float32Array).fill(0);
    for (const t of plan.tables) this.add(t);
    this.postsAt = -1;
    this.warm3.clear();                                  // (a new floor: the lights start dark, over nothing)
    this.group.visible = true;
  }

  /** One table more, dark till its first comment (one that opens while you're here is a high one: building.ts, growPlan). */
  add(t: PlanTable) {
    const k = this.tables.count, { m, q, s, p } = this.tmp;
    if (k >= HALL_TABLES) return;
    const dark = (x: number, z: number, a: number, w: number, d: number) => { q.setFromAxisAngle(Y_AXIS, a); this.shades.setMatrixAt(this.shades.count++, m.compose(p.set(x, SHADE_Y - 0.002, z), q, s.set(w, 1, d))); };
    // (a high table stands at the elbow, with a little lamp on it instead of one over it)
    this.tables.setMatrixAt(k, m.compose(p.set(t.x, 0, t.z), q.identity(), s.set(t.r, t.tall ? TALL_TOP / TABLE_TOP : 1, t.r)));
    this.lamps.setMatrixAt(k, m.compose(p.set(t.x, t.tall ? TALL_TOP + 0.13 - LAMP_Y * 0.32 : 0, t.z), q.identity(), t.tall ? s.set(0.32, 0.32, 0.32) : s.set(1, 1, 1)));
    const pr = t.tall ? 1.5 : t.r + 2.2;
    this.pools.setMatrixAt(k, m.compose(p.set(t.x, 0.025, t.z), q.identity(), s.set(pr * 2, 1, pr * 2)));
    for (const st of t.tall ? [] : t.seats) {
      const chair = this.chairs.count;
      if (chair >= HALL_CHAIRS) break;
      q.setFromAxisAngle(Y_AXIS, st.facing);
      // (the chair sits a little back from where its sitter's body is: the seat under them, the back behind)
      this.chairs.setMatrixAt(chair, m.compose(p.set(st.x - Math.sin(st.facing) * 0.02, 0, st.z - Math.cos(st.facing) * 0.02), q, s.set(1, 1, 1)));
      this.chairOf[chair] = k; this.chairs.count++;
      const away = Math.atan2(st.x - t.x, st.z - t.z);
      dark(st.x + Math.sin(away) * 0.13, st.z + Math.cos(away) * 0.13, away, 0.62, 0.92);
    }
    const under = t.tall ? 0.8 : t.r * (LAMP_Y / (LAMP_Y - 0.74)) * 2;
    dark(t.x, t.z, 0, under * 1.12, under * 1.12);
    this.aTable.setXYZW(k, 0, 0, 0, t.r);
    this.tables.count = this.lamps.count = this.pools.count = k + 1;
    for (const im of [this.tables, this.lamps, this.pools, this.chairs, this.shades]) im.instanceMatrix.needsUpdate = true;
    this.aTable.needsUpdate = this.aChair.needsUpdate = true;
  }

  /** Every frame, the tables as they are now (what the floor's clock says, eased by the caller). */
  setTables(looks: ArrayLike<TableLook>) {
    const a = this.aTable.array as Float32Array, n = Math.min(this.tables.count, looks.length);
    let changed = false;
    for (let k = 0; k < n; k++) {
      const l = looks[k], o = k * 4;
      if (a[o] !== l.lit || a[o + 1] !== l.glow || a[o + 2] !== l.focus) { a[o] = l.lit; a[o + 1] = l.glow; a[o + 2] = l.focus; changed = true; }
    }
    if (!changed) return;
    this.aTable.needsUpdate = true;
    const c = this.aChair.array as Float32Array;
    for (let i = 0; i < this.chairs.count; i++) c[i] = a[this.chairOf[i] * 4];
    this.aChair.needsUpdate = true;
  }

  /** how much of the room's light reaches the scene (0..1): faded in as we fly up to the glass, as the tower's room is */
  presence = 0;
  private warm3 = new Shared(3);
  /** the table each of the three is over, how far up it is, and how red (tests) */
  get shining() { return this.warm3.at.map((table, i) => ({ table, up: this.warm3.up[i], red: this.red[i] })); }
  /** how red each of them is (0..1) */
  private red = [0, 0, 0];
  /** The room's three warm lights, over the tables that need them most (indices, the first the most). `dt` Infinity: at
   *  once (the camera is cutting). `row`: how heated it is at the first of them (0..1): the light over it goes red with it. */
  light(plan: Plan, want: readonly number[], dt: number, row = 0) {
    this.warm3.update(want, dt * 3.5, (i, k) => {
      const t = plan.tables[k];
      if (!t) return;
      // (whoever stands at a high table has their back to the glass: their light hangs on the room's side of it)
      const r = Math.hypot(t.x, t.z), at = t.tall && r > 1 ? 1 - 0.45 / r : 1;
      this.lights[i].position.set(t.x * at, LAMP_Y + 0.2, t.z * at);
      uBounce[i].value.set(t.x, this.group.position.y + (t.tall ? TALL_TOP : TABLE_TOP), t.z, 0);
      this.red[i] = 0;
    });
    // (an eye sees about the root of a light: turned down evenly, the last of it went in one frame, and a new one was half there in two)
    this.lights.forEach((l, i) => {
      const k = this.presence * this.warm3.up[i] ** 2, to = this.warm3.at[i] === want[0] ? row : 0;
      this.red[i] += (to - this.red[i]) * (dt === Infinity ? 1 : 1 - Math.exp(-dt * (to > this.red[i] ? 5 : 1.2)));   // (it flares, and cools)
      l.color.copy(LAMPLIGHT).lerp(ROW, this.red[i] * 0.6);
      l.intensity = 9 * k; uBounce[i].value.w = 0.3 * k;
    });
    this.fill.intensity = 0.42 * this.presence + 0.08; uFill.value = this.fill.intensity / Math.PI;
  }

  /** The walls draw back from the tower's glass to the hall's own, over `dur` seconds (0: at once). */
  open(now: number, dur = 1.8) {
    if (dur <= 0 || this.R <= TOWER_R + 0.01) { this.uClip.value = this.R + 0.6; this.reveal = null; this.uEdge.value = 0; this.place(this.R); return; }
    this.reveal = { from: TOWER_R, to: this.R + 0.6, at: now, dur };
  }
  /** ...and close in again as you fly out: the hall is the tower's room again as you reach its glass */
  close(now: number, dur: number) { this.reveal = { from: this.uClip.value, to: TOWER_R, at: now, dur }; }
  /** where the walls are, before they draw back (flying in: the tower's room) */
  shut() { this.reveal = null; this.uClip.value = TOWER_R; this.uEdge.value = 0; this.place(TOWER_R); }
  get opening() { return this.reveal !== null; }

  /** Per frame: the walls, if they're moving. */
  update(now: number) {
    const r = this.reveal;
    if (r) {
      const k = Math.min(1, Math.max(0, (now - r.at) / r.dur)), e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      this.uClip.value = r.from + (r.to - r.from) * e;
      this.uEdge.value = Math.sin(Math.PI * k) * (r.to > r.from ? 1 : 0.5);
      if (k >= 1) { this.reveal = null; this.uEdge.value = 0; }
    }
    const wall = Math.min(this.R, this.uClip.value), top = Math.min(this.height, Math.max(this.over(wall), this.eye + 0.35));
    if (Math.abs(wall - this.postsAt) > 0.01 || Math.abs(top - this.top) > 0.005) this.place(wall, top);
  }
  /** how high the ceiling is over walls `w` from the middle */
  private over(w: number) { return this.R > TOWER_R ? LOW + (this.height - LOW) * Math.max(0, Math.min(1, (w - TOWER_R) / (this.R - TOWER_R))) : this.height; }

  private tmp = { m: new THREE.Matrix4(), q: new THREE.Quaternion(), p: new THREE.Vector3(), s: new THREE.Vector3() };
  /** the floor, the ceiling, the edge line and the glass at radius w */
  private place(w: number, h = this.over(w)) {
    this.postsAt = w; this.ceil.position.y = h;
    const fr = Math.max(0.1, w - 0.02);
    this.floorMesh.scale.set(fr, fr, 1);
    this.ceil.scale.set(w, w, 1);
    this.edge.scale.set(this.uClip.value, this.uClip.value, 1);
    this.edge.visible = this.uEdge.value > 0.001;
    const { m, q, p, s } = this.tmp;
    let n = 0;
    posts(w, this.R, (turn, thick) => {
      if (thick < 0.01) return;
      const a = turn * Math.PI * 2;
      q.setFromAxisAngle(Y_AXIS, a);
      this.posts.setMatrixAt(n++, m.compose(p.set(Math.sin(a) * (w - 0.05), h / 2, Math.cos(a) * (w - 0.05)), q, s.set(thick, h, thick)));
    });
    this.posts.count = n;
    this.posts.instanceMatrix.needsUpdate = true;
  }

  /** the posts drawn: which way out from the middle each stands (in turns), and how thick it is (tests) */
  get glass() { const e = this.posts.instanceMatrix.array; return Array.from({ length: this.posts.count }, (_, i) => [(Math.atan2(e[i * 16 + 12], e[i * 16 + 14]) / (Math.PI * 2) + 1) % 1, Math.hypot(e[i * 16], e[i * 16 + 2])]); }

  hide() { this.group.visible = false; this.reveal = null; for (const l of this.lights) l.intensity = 0; for (const b of uBounce) b.value.w = 0; this.fill.intensity = uFill.value = 0; }
}
