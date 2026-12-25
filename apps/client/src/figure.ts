// A person, drawn: one body, one head and one head of hair, whoever they are. The meshes are the same for everybody; the
// vertex shader bends the body on its bones (pose.ts), picks the haircut out of a table of shapes, and leaves out what
// this person doesn't wear; the pixel shader dresses them (sleeves, collars, stripes, soles) and draws their face
// (face.ts). So a person is a handful of numbers in a texture, everyone in the hall is three draws per level of detail,
// and someone who gets up to speak looks exactly like the listener they were a moment ago.
import * as THREE from 'three/webgpu';
import {
  Fn, If, attribute, varying, vec2, vec3, vec4, float, int, ivec2, mix, smoothstep, step, clamp, min, max, abs, sin, fract, floor, dot, cross, normalize, select, length,
  textureLoad, texture, normalLocal, positionGeometry, normalGeometry, screenCoordinate, hash, fwidth, output, normalView, positionViewDirection,
  uniform, positionWorld, normalWorld, diffuseColor,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rngFor, pick, SKIN, OUTFIT, HAIR } from './util.ts';
import { BONE, BODY } from './pose.ts';
import { faceColor, beardOn, settled } from './face.ts';

// (TSL's types fight its own swizzles: the nodes are whatever their makers return)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type N = any;

// ---------------------------------------------------------------------------------------------------- who they are

export interface Look {
  skin: THREE.Color; outfit: THREE.Color; hair: THREE.Color; style: number; glasses: boolean; beard: boolean;
  height: number; width: number; eye: number; gap: number; brow: number; mouth: number; phase: number; hood: boolean;
  /** which haircut (CUTS), which top (TOP), the rest of the clothes, the eyes, the kind of beard and frames */
  cut: number; top: number; legs: THREE.Color; shoes: THREE.Color; trim: THREE.Color; iris: number; whiskers: number; frames: number;
}
export const TOP = { tee: 0, crew: 1, hoodie: 2, shirt: 3, vneck: 4, blazer: 5, striped: 6 } as const;
const HAIR_STYLES = 6;               // what a name picks first, as it always has: bald, short, long, bun, hat, curly
const CUTS_OF = [[0, 1, 14], [2, 3, 4, 2, 3], [5, 6, 7], [8, 9], [12, 13], [10, 11]];
const LEGS = ['#2b3647', '#38455c', '#4d5f7d', '#23262d', '#1d1f24', '#6d6250', '#8a7a60', '#4c5043', '#5a5d66'];
const SHOES = ['#e6e2da', '#22242a', '#5b3c28', '#d8d4cc', '#8d2f2a', '#2c3f63', '#3a3d44'];

export function lookOf(name: string): Look {
  const r = rngFor(name);
  const style = Math.floor(r() * HAIR_STYLES);
  const base = {
    skin: new THREE.Color(pick(r, SKIN)), outfit: new THREE.Color(pick(r, OUTFIT)),
    hair: new THREE.Color(r() < 0.06 ? pick(r, ['#3a2a4f', '#2b5e63', '#7a2f3a']) : pick(r, HAIR.slice(0, 9))),
    style, glasses: r() < 0.36, beard: r() < 0.15,
    height: 0.93 + r() * 0.14, width: 0.9 + r() * 0.22,
    eye: 0.86 + r() * 0.34, gap: 0.86 + r() * 0.26, brow: 0.8 + r() * 0.6, mouth: 0.85 + r() * 0.35, phase: r(),
    hood: r() < 0.32,
  };
  // (appended last, always: a name keeps the skin, hair, height and colours it has had since the first day)
  const cut = pick(r, CUTS_OF[style]), k = r();
  const top = base.hood ? TOP.hoodie : k < 0.26 ? TOP.tee : k < 0.44 ? TOP.crew : k < 0.66 ? TOP.shirt : k < 0.77 ? TOP.vneck : k < 0.88 ? TOP.blazer : TOP.striped;
  return { ...base, cut, top, legs: new THREE.Color(pick(r, LEGS)), shoes: new THREE.Color(pick(r, SHOES)), trim: new THREE.Color(pick(r, OUTFIT)),
    iris: r(), whiskers: base.beard ? 1 + Math.floor(r() * 3) : 0, frames: base.glasses ? 1 + Math.floor(r() * 2) : 0 };
}
/** texels a look takes, and how it's laid out in them */
export const LOOK = 7;
export function writeLook(to: Float32Array, o: number, l: Look) {
  to.set([l.skin.r, l.skin.g, l.skin.b, l.phase, l.outfit.r, l.outfit.g, l.outfit.b, l.height, l.hair.r, l.hair.g, l.hair.b, l.width,
    l.eye, l.gap, l.brow, l.mouth, l.cut, l.frames, l.whiskers, l.iris, l.legs.r, l.legs.g, l.legs.b, l.top, l.shoes.r, l.shoes.g, l.shoes.b, l.trim.r + 2 * Math.floor(l.trim.g * 255) + 512 * Math.floor(l.trim.b * 255)], o);
}

// ------------------------------------------------------------------------------------------------------- the meshes

/** what a vertex is part of */
const ZONE = { torso: 0, arm: 1, skin: 2, leg: 3, shoe: 4, hood: 5, mug: 6 } as const;
/** how much there is of someone: 0 up close, 1 across a table, 2 across the room, 3 across the hall */
export type Lod = 0 | 1 | 2 | 3;
interface Ring { y: number; x: number; z: number; cx?: number; cz?: number; /** share of the second bone */ b?: number; ao?: number }
interface Part { zone: number; a: number; b?: number; /** the second bone's origin, in the first one's space */ off?: [number, number, number]; /** cross-section: 2 an ellipse, more a soft box */ round?: number; /** shaded as if it were vertical (it runs on into the legs) */ upright?: boolean }

/** Parts, as rings of vertices along y, joined into one mesh whose every vertex knows its bones */
class Shape {
  private geos: THREE.BufferGeometry[] = [];
  /** rings from one end to the other; an end closes to a point if `open` doesn't name it */
  tube(rings: Ring[], seg: number, p: Part, open: { start?: boolean; end?: boolean } = {}, bend?: (v: THREE.Vector3) => void) {
    const pos: number[] = [], skin: number[] = [], paint: number[] = [], idx: number[] = [], v = new THREE.Vector3(), e = 2 / (p.round ?? 2);
    const y0 = rings[0].y, y1 = rings[rings.length - 1].y;
    const add = (x: number, y: number, z: number, r: Ring, front: number) => {
      v.set(x, y, z); bend?.(v);
      pos.push(v.x, v.y, v.z); skin.push(p.a, p.b ?? p.a, r.b ?? 0, p.zone); paint.push((y - y0) / (y1 - y0), front, r.ao ?? 1, x);
    };
    for (const r of rings) for (let k = 0; k < seg; k++) {
      const a = (k / seg) * Math.PI * 2, c = Math.sin(a), s = Math.cos(a);
      add((r.cx ?? 0) + r.x * Math.sign(c) * Math.abs(c) ** e, r.y, (r.cz ?? 0) + r.z * Math.sign(s) * Math.abs(s) ** e, r, s);
    }
    for (let j = 0; j + 1 < rings.length; j++) for (let k = 0; k < seg; k++) {
      const a = j * seg + k, b = j * seg + ((k + 1) % seg);
      if (y1 < y0) idx.push(a, a + seg, b, b, a + seg, b + seg); else idx.push(a, b, a + seg, b, b + seg, a + seg);
    }
    for (const [end, j] of [[false, 0], [true, rings.length - 1]] as const) {
      if (end ? open.end : open.start) continue;
      const r = rings[j], c = pos.length / 3, down = end === y1 < y0;
      add(r.cx ?? 0, r.y, r.cz ?? 0, r, 0);
      for (let k = 0; k < seg; k++) { const a = j * seg + k, b = j * seg + ((k + 1) % seg); if (down) idx.push(c, b, a); else idx.push(c, a, b); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx); g.computeVertexNormals();
    if (p.upright) { const n = g.attributes.normal; for (let i = 0; i < n.count; i++) { v.set(n.getX(i), n.getY(i) * 0.15, n.getZ(i)).normalize(); n.setXYZ(i, v.x, v.y, v.z); } }
    const o = p.off ?? [0, 0, 0];
    g.setAttribute('second', new THREE.Float32BufferAttribute(pos.map((x, i) => x - o[i % 3]), 3));
    g.setAttribute('skin', new THREE.Float32BufferAttribute(skin, 4));
    g.setAttribute('paint', new THREE.Float32BufferAttribute(paint, 4));
    this.geos.push(g);
  }
  done() { return mergeGeometries(this.geos); }
}

/** Every `n`th ring, the first and the last always (a level of detail) */
const thin = (rings: Ring[], n: number) => rings.filter((_, i) => i % n === 0 || i === rings.length - 1);

/** The body, from the collar down. */
export function bodyGeo(lod: Lod): THREE.BufferGeometry {
  const s = new Shape(), n = [1, 2, 3, 6][lod], seg = [22, 10, 6, 5][lod], limb = [12, 6, 4, 3][lod];
  s.tube([{ y: -0.085, x: 0.05, z: 0.055, ao: 0.8 }, { y: -0.055, x: 0.108, z: 0.083, ao: 0.82 }, { y: -0.01, x: 0.137, z: 0.1, ao: 0.84 }, { y: 0.07, x: 0.135, z: 0.102, ao: 0.74 }],
    seg, { zone: ZONE.leg, a: BONE.pelvis, round: 2.3, upright: true }, { end: true });
  // the top hangs from the shoulders to just over the hips
  s.tube(thin([{ y: 0.02, x: 0.147, z: 0.113, ao: 0.82 }, { y: 0.05, x: 0.148, z: 0.114, b: 0.05 }, { y: 0.11, x: 0.142, z: 0.109, b: 0.15 }, { y: 0.17, x: 0.138, z: 0.106, b: 0.38 }, { y: 0.23, x: 0.143, z: 0.11, b: 0.65 },
    { y: 0.29, x: 0.154, z: 0.116, b: 0.88 }, { y: 0.34, x: 0.164, z: 0.117, b: 1 }, { y: 0.376, x: 0.167, z: 0.11, b: 1 }, { y: 0.404, x: 0.156, z: 0.098, b: 1 }, { y: 0.426, x: 0.127, z: 0.085, b: 1, ao: 0.96 },
    { y: 0.446, x: 0.09, z: 0.073, b: 1, ao: 0.86 }, { y: 0.458, x: 0.067, z: 0.064, b: 1, ao: 0.68 }], n), seg, { zone: ZONE.torso, a: BONE.pelvis, b: BONE.chest, off: [0, BODY.CHEST, 0], round: 2.4 }, { start: true, end: true });
  s.tube(thin([{ y: 0.02, x: 0.075, z: 0.066, ao: 0.6 }, { y: 0.062, x: 0.059, z: 0.057, ao: 0.72 }, { y: 0.1, x: 0.0535, z: 0.054, b: 0.2, ao: 0.66 }, { y: 0.145, x: 0.053, z: 0.054, b: 0.6, ao: 0.52 }, { y: 0.2, x: 0.056, z: 0.056, b: 1, ao: 0.4 }], lod ? 2 : 1),
    limb + 1, { zone: ZONE.skin, a: BONE.chest, b: BONE.head, off: [0, BODY.HEAD - BODY.HIP - BODY.CHEST, 0] }, { start: true, end: true });
  for (const side of [-1, 1]) {
    const R = side > 0;
    s.tube(thin([{ y: 0.044, x: 0.016, z: 0.018 }, { y: 0.035, x: 0.034, z: 0.037 }, { y: 0.012, x: 0.047, z: 0.051 }, { y: -0.03, x: 0.051, z: 0.053, ao: 0.95 }, { y: -0.09, x: 0.0495, z: 0.05, ao: 0.92 }, { y: -0.15, x: 0.047, z: 0.047, b: 0.06 }, { y: -0.2, x: 0.0455, z: 0.0455, b: 0.28 },
      { y: -0.232, x: 0.045, z: 0.045, b: 0.5 }, { y: -0.264, x: 0.0445, z: 0.0445, b: 0.72 }, { y: -0.31, x: 0.0435, z: 0.0435, b: 0.95 }, { y: -0.37, x: 0.039, z: 0.039, b: 1 }, { y: -0.425, x: 0.0355, z: 0.0345, b: 1, ao: 0.95 }, { y: -0.446, x: 0.036, z: 0.034, b: 1, ao: 0.8 }], n),
      limb, { zone: ZONE.arm, a: R ? BONE.upperR : BONE.upperL, b: R ? BONE.foreR : BONE.foreL, off: [0, -BODY.UPPER, 0] });
    // a hand: the palm faces +z, the fingers a little curled, the thumb toward the front
    const hand: Part = { zone: ZONE.skin, a: R ? BONE.handR : BONE.handL, round: 2.5 };
    const curl = (v: THREE.Vector3) => { const k = Math.max(0, -v.y - 0.045) / 0.08; v.z += 0.02 * k * k; };
    s.tube(thin([{ y: 0.012, x: 0.021, z: 0.019, ao: 0.75 }, { y: -0.012, x: 0.027, z: 0.0185 }, { y: -0.04, x: 0.036, z: 0.0185 }, { y: -0.068, x: 0.0385, z: 0.0165 }, { y: -0.094, x: 0.0355, z: 0.0135 }, { y: -0.114, x: 0.028, z: 0.0105 }, { y: -0.124, x: 0.014, z: 0.006 }], lod ? 3 : 1),
      [10, 6, 4, 3][lod], hand, {}, curl);
    if (lod < 2) s.tube(thin([{ y: -0.014, x: 0.0135, z: 0.0125 }, { y: -0.035, x: 0.0145, z: 0.0125 }, { y: -0.058, x: 0.0125, z: 0.0115 }, { y: -0.074, x: 0.0065, z: 0.006 }], lod ? 3 : 1), lod ? 4 : 6, hand, {},
      (v) => { const k = Math.max(0, -v.y - 0.01) / 0.06; v.x += side * (0.02 + 0.026 * k); v.z += 0.006 + 0.012 * k; v.y -= 0.004; });
    s.tube(thin([{ y: 0.06, x: 0.05, z: 0.05, ao: 0.84 }, { y: 0.03, x: 0.071, z: 0.071, ao: 0.84 }, { y: -0.02, x: 0.0755, z: 0.0765, ao: 0.84 }, { y: -0.09, x: 0.0735, z: 0.0745, ao: 0.86 }, { y: -0.17, x: 0.068, z: 0.069, ao: 0.92 }, { y: -0.26, x: 0.061, z: 0.062 }, { y: -0.335, x: 0.056, z: 0.057, b: 0.18 },
      { y: -0.385, x: 0.054, z: 0.056, b: 0.5 }, { y: -0.435, x: 0.0525, z: 0.053, b: 0.82 }, { y: -0.52, x: 0.051, z: 0.052, b: 1 }, { y: -0.63, x: 0.049, z: 0.051, b: 1 }, { y: -0.71, x: 0.0515, z: 0.057, b: 1 }, { y: -0.748, x: 0.0535, z: 0.062, b: 1, ao: 0.8 }], n),
      limb + (lod ? 0 : 1), { zone: ZONE.leg, a: R ? BONE.thighR : BONE.thighL, b: R ? BONE.shinR : BONE.shinL, off: [0, -BODY.THIGH, 0] });
    if (lod < 3) s.tube(thin([{ y: -0.055, x: 0.037, z: 0.091, cz: 0.043, ao: 0.6 }, { y: -0.052, x: 0.043, z: 0.097, cz: 0.043, ao: 0.75 }, { y: -0.034, x: 0.044, z: 0.095, cz: 0.043 }, { y: -0.014, x: 0.041, z: 0.082, cz: 0.033 }, { y: 0.006, x: 0.036, z: 0.056, cz: 0.01, ao: 0.85 }, { y: 0.03, x: 0.032, z: 0.04, cz: 0, ao: 0.6 }], lod ? 2 : 1),
      [12, 8, 5, 4][lod], { zone: ZONE.shoe, a: R ? BONE.footR : BONE.footL, round: 2.4 });
  }
  if (lod < 2) {
    // a hood, down on the shoulders: a roll of cloth round the back of the neck, thinning to nothing at the collarbones
    const rows = lod ? 9 : 27;
    s.tube(Array.from({ length: rows }, (_, k) => { const u = k / (rows - 1), w = Math.sin(Math.PI * u) ** 0.6; return { y: u, x: 0.012 + 0.032 * w, z: 0.01 + 0.03 * w, ao: 0.72 + 0.2 * w }; }), lod ? 5 : 11, { zone: ZONE.hood, a: BONE.chest }, {}, (v) => {
      const a = (v.y - 0.5) * 5.1, w = Math.cos((v.y - 0.5) * Math.PI), r = 0.078 + 0.028 * w + v.x;
      v.set(-Math.sin(a) * r * 1.12, 0.056 + 0.022 * w * w + v.z * 1.15, -Math.cos(a) * r - 0.004);
    });
  }
  // a mug, in the hand (whoever isn't holding one has it shrunk to nothing): it stands along the hand's own x
  if (lod < 2) {
    const mug: Part = { zone: ZONE.mug, a: BONE.handR }, up = (v: THREE.Vector3) => { v.set(v.y, -0.066 + v.x, 0.05 + v.z); }, sides = lod ? 7 : 14;
    s.tube([{ y: -0.045, x: 0.031, z: 0.031, ao: 0.7 }, { y: -0.041, x: 0.036, z: 0.036 }, { y: 0.045, x: 0.038, z: 0.038 }, { y: 0.043, x: 0.034, z: 0.034, ao: 0.8 }, { y: 0.028, x: 0.033, z: 0.033, ao: 0.45 }], sides, mug, {}, up);
    if (!lod) s.tube(Array.from({ length: 8 }, (_, k) => ({ y: k / 7, x: 0.0055, z: 0.0075 })), 5, mug, {}, (v) => {
      const a = (v.y - 0.5) * 2.9, q = 0.026 + v.x;                                      // its handle, round the far side
      v.set(Math.sin(a) * q, -0.066 + v.z, 0.05 + 0.034 + Math.cos(a) * q);
    });
  }
  return s.done();
}

const bump = (d: number, w: number) => Math.exp(-(d * d) / (w * w));
const ss = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Where the skin of a head is, in a direction from its middle (a unit vector); the hair is cut to the same skull. */
function skull(x: number, y: number, z: number, out: THREE.Vector3, bare = false) {
  const low = ss(0.05, -0.95, y);
  out.set(x * 0.172 * (1 + 0.05 * bump(y + 0.3, 0.3) + 0.13 * bump(y + 0.68, 0.24)) * (1 - 0.04 * ss(0.3, 1, y)), y * (y > 0 ? 0.197 : 0.209), z * (z > 0 ? 0.17 : 0.187) * (1 + 0.07 * bump(y + 0.75, 0.25) * (z > 0 ? 1 : 0) - 0.1 * low * (z > 0 ? 0 : 1)));
  if (bare || z < 0) return out;
  // brow, eyes set in a little, cheeks, the nose, lips and chin
  const side = Math.abs(x);
  let push = 0.0035 * bump(y - 0.27, 0.1) * bump(side - 0.26, 0.3) - 0.0075 * bump(side - 0.29, 0.15) * bump(y - 0.07, 0.13) + 0.006 * bump(side - 0.42, 0.18) * bump(y + 0.22, 0.17);
  push += 0.0065 * bump(x, 0.24) * bump(y + 0.4, 0.13) + 0.009 * bump(x, 0.2) * bump(y + 0.74, 0.15);
  const along = ss(0.2, -0.13, y) * (1 - ss(-0.15, -0.265, y));
  push += 0.036 * bump(x, 0.075 + 0.045 * along) * along * along + 0.008 * bump(side - 0.085, 0.045) * bump(y + 0.185, 0.05);
  const l = Math.hypot(x, y * 0.6, z) || 1;
  out.x += (x / l) * push; out.y += (y * 0.3 / l) * push; out.z += (z / l) * push;
  return out;
}
/** A head: the skull, ears, and glasses (left out of whoever doesn't wear any). `kind`: 0 face, 1 ears, 2 glasses. */
export function headGeo(lod: Lod): THREE.BufferGeometry {
  const geos: THREE.BufferGeometry[] = [], nu = [48, 18, 9, 6][lod], nv = [36, 14, 7, 5][lod];
  const tag = (g: THREE.BufferGeometry, dirs: number[], second: number[], kind: number) => {
    const c = g.attributes.position.count, own = new Float32Array(c * 4);
    for (let i = 0; i < c; i++) own.set([dirs[i * 3], dirs[i * 3 + 1], dirs[i * 3 + 2], kind], i * 4);
    g.setAttribute('skin', new THREE.BufferAttribute(own, 4)); g.setAttribute('second', new THREE.Float32BufferAttribute(second, 3));
    g.deleteAttribute('uv'); geos.push(g);
  };
  {
    // a sphere's grid, its points crowded toward the front, where the features are
    const pos: number[] = [], dir: number[] = [], idx: number[] = [], v = new THREE.Vector3(), front = lod ? 0.4 : 0.58;
    for (let j = 0; j <= nv; j++) for (let i = 0; i < nu; i++) {
      const a0 = (i / nu) * Math.PI * 2 - Math.PI, a = a0 - front * Math.sin(a0), t0 = (j / nv) * Math.PI, t = t0 + (lod ? 0 : 0.16) * Math.sin(2 * t0 - 0.35) * Math.sin(t0);
      const x = Math.sin(t) * Math.sin(a), y = Math.cos(t), z = Math.sin(t) * Math.cos(a);
      skull(x, y, z, v, lod > 1); pos.push(v.x, v.y, v.z); dir.push(x, y, z);
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * nu + i, b = j * nu + ((i + 1) % nu); idx.push(a, a + nu, b, b, a + nu, b + nu); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    // (light goes some way into skin and comes out again: what faces down on the front of a face, the underside of the nose
    // most of all, is lit as if it faced down half as steeply. A hard ball's nose is black underneath)
    const n = g.attributes.normal, up = new THREE.Vector3();
    for (let i = 0; i < n.count; i++) { const y = dir[i * 3 + 1]; up.fromBufferAttribute(n, i); if (dir[i * 3 + 2] > 0.3 && up.y < y) { up.y = y + (up.y - y) * 0.45; up.normalize(); n.setXYZ(i, up.x, up.y, up.z); } }
    tag(g, dir, pos, 0);
  }
  if (lod < 2) for (const side of [-1, 1]) {
    const g = new THREE.SphereGeometry(1, lod ? 6 : 10, lod ? 5 : 8); g.scale(0.016, 0.043, 0.029); g.rotateX(-0.15); g.rotateY(side * -0.35); g.translate(side * 0.176, -0.006, -0.016);
    const p = g.attributes.position.array as Float32Array; tag(g, [...p], [...p], 1);
  }
  if (lod < 2) {
    // frames: round, and (the second position) squared off
    const ring = (side: number) => {
      const g = new THREE.TorusGeometry(1, 0.1, lod ? 3 : 5, lod ? 10 : 22), p = g.attributes.position.array as Float32Array, sq: number[] = [];
      for (let i = 0; i < p.length; i += 3) {
        const a = Math.atan2(p[i + 1], p[i]), r = Math.hypot(p[i], p[i + 1]), box = 1 / (Math.abs(Math.cos(a)) ** 5 + Math.abs(Math.sin(a)) ** 5) ** 0.2, z = 0.186 + p[i + 2] * 0.036, c = side * 0.0515;
        sq.push(c + Math.cos(a) * r * box * 0.0385, 0.011 + Math.sin(a) * r * box * 0.0275, z - 0.014 * Math.abs(Math.cos(a) * box + side * 0.3) ** 2 * 0.5);
        p[i] = c + p[i] * 0.0365; p[i + 1] = 0.013 + p[i + 1] * 0.0355; p[i + 2] = z;
      }
      tag(g, [...p], sq, 2);
    };
    ring(-1); ring(1);
    const bar = (a: [number, number, number], b: [number, number, number], r: number) => {
      const A_ = new THREE.Vector3(...a), B_ = new THREE.Vector3(...b), g = new THREE.CylinderGeometry(r, r, A_.distanceTo(B_), 4, 1, true);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B_.clone().sub(A_).normalize())); g.translate(...A_.clone().add(B_).multiplyScalar(0.5).toArray());
      const p = g.attributes.position.array as Float32Array; tag(g, [...p], [...p], 2);
    };
    bar([-0.016, 0.017, 0.188], [0.016, 0.017, 0.188], 0.0035);
    for (const side of [-1, 1]) bar([side * 0.088, 0.016, 0.182], [side * 0.181, 0.012, -0.01], 0.0032);
  }
  return mergeGeometries(geos);
}

// ---- hair: one mesh, a table of shapes. A cut says where the hair starts and ends on the scalp, how far it stands off it
// and how far it hangs; the vertex shader reads the point its cut puts it at.
interface Cut {
  /** where it ends on the scalp (the angle from the crown), by direction (0 the front, +-pi the back) */
  edge: (a: number) => number;
  /** where it starts (0: the crown) */
  from?: (a: number) => number;
  /** how far off the scalp (metres), by direction and how far down (0 the crown, 1 the edge) */
  puff: (a: number, s: number) => number;
  /** how far down it hangs (metres below the middle of the head: one smooth hem all the way round), and how far out it
   *  swings on the way */
  hem?: (a: number) => number; swing?: number;
  /** a bun, a ponytail, a pompom: where, how big, how far it hangs */
  knob?: { at: [number, number, number]; r: [number, number, number]; tail?: number };
  /** a peak (a cap's) */
  peak?: number;
}
const side = (a: number) => Math.abs(Math.sin(a)), back = (a: number) => ss(1.2, 2.4, Math.abs(a)), front = (a: number) => 1 - ss(0.75, 1.25, Math.abs(a));
/** a natural hairline: across the forehead, down in front of the ears, round behind them to the nape */
const line = (a: number, brow = 0.86, nape = 2.42) => { const k = Math.abs(a); return brow + (1.36 - brow) * ss(0.55, 1.2, k) + 0.24 * bump(k - 1.33, 0.16) + (nape - 1.36) * ss(1.62, 2.5, k); };
/** hair that hangs lies closer to the face along its front edge */
const lie = (a: number, s: number) => (1 - 0.55 * s * bump(Math.abs(a) - 0.95, 0.38)) * (1 - 0.5 * ss(0.6, 1, s) * front(a));
/** a cut thins to nothing at its edge (round the ears and the nape most), or it sits on the head like a helmet */
const taper = (a: number, s: number) => 1 - 0.8 * ss(0.5, 1, s) * (1 - 0.6 * front(a));
const wob = (a: number, s: number, f: number) => Math.sin(a * f + s * 5) * Math.sin(a * (f * 0.6) - s * 7 + 1.7) * ss(0, 0.25, s);
/** lumps all over, no folds (the crown is smooth: every direction meets there) */
const knobs = (a: number, s: number) => Math.sin(a * 11 + Math.sin(s * 9) * 1.4) * Math.sin(s * 17 + Math.sin(a * 5) * 1.3) * ss(0.02, 0.22, s);
export const CUTS: (Cut | null)[] = [
  null,                                                                                                                      // 0 bald
  { edge: (a) => line(a, 0.9), puff: () => 0.0075 },                                                                          // 1 buzzed
  { edge: (a) => line(a, 0.84), puff: (a, s) => (0.021 + 0.0025 * wob(a, s, 7)) * taper(a, s) },               // 2 short
  { edge: (a) => line(a, 0.84) + 0.1 * Math.sin(a) * front(a), puff: (a, s) => (0.025 + 0.013 * front(a) * ss(0.2, 0.8, s) * (1 - 0.6 * Math.sin(a)) - 0.013 * bump(a + 0.55, 0.13) * (1 - 0.4 * s)) * taper(a, s) },   // 3 parted
  { edge: (a) => line(a, 0.8), puff: (a, s) => 0.017 * taper(a, s) + 0.038 * front(a) * ss(0.3, 0.95, s) + 0.012 * bump(s - 0.3, 0.3) * (1 - side(a)) },   // 4 a quiff
  { edge: (a) => line(a, 0.84, 1.75), puff: (a, s) => (0.022 + 0.01 * s * side(a) + 0.004 * wob(a, s, 5)) * lie(a, s), hem: (a) => 0.15 - 0.012 * ss(1.4, 3, Math.abs(a)), swing: 0.016 },      // 5 a bob
  { edge: (a) => line(a, 0.84, 1.75), puff: (a, s) => (0.02 + 0.006 * s * side(a)) * lie(a, s), hem: (a) => 0.185 + 0.135 * ss(1.0, 3.0, Math.abs(a)), swing: 0.012 },             // 6 long
  { edge: (a) => line(a, 0.82, 1.75), puff: (a, s) => (0.028 + 0.007 * wob(a, s, 4) + 0.008 * s * side(a)) * lie(a, s), hem: (a) => 0.17 + 0.13 * ss(1.0, 3.0, Math.abs(a)) + 0.006 * Math.sin(a * 5), swing: 0.034 },   // 7 long and wavy
  { edge: (a) => line(a, 0.86), puff: (a, s) => 0.013 + 0.002 * wob(a, s, 9), knob: { at: [0, 0.225, -0.045], r: [0.062, 0.052, 0.062] } },     // 8 a top bun
  { edge: (a) => line(a, 0.86), puff: (a, s) => 0.013 + 0.002 * wob(a, s, 9), knob: { at: [0, 0.075, -0.212], r: [0.042, 0.042, 0.042], tail: 0.24 } },   // 9 a ponytail
  { edge: (a) => line(a, 0.88, 2.2), puff: (a, s) => 0.066 + 0.0055 * knobs(a, s) - 0.03 * s * front(a) - 0.022 * ss(0.72, 1, s) * (1 - front(a)) },                       // 10 an afro
  { edge: (a) => line(a, 0.86, 2.2), puff: (a, s) => (0.037 + 0.0065 * knobs(a, s) - 0.01 * s * front(a)) * (1 - 0.6 * ss(0.62, 1, s) * (1 - 0.7 * front(a))) },                     // 11 curls
  { edge: (a) => 1.06 + 0.42 * ss(0.5, 1.5, Math.abs(a)) + 0.12 * back(a), puff: (_a, s) => 0.018 + 0.018 * bump(s, 0.35) + 0.009 * ss(0.74, 0.78, s), knob: { at: [0, 0.262, -0.006], r: [0.033, 0.03, 0.033] } },   // 12 a beanie
  { edge: (a) => 1.05 + 0.42 * ss(0.5, 1.5, Math.abs(a)), puff: (_a, s) => 0.018 + 0.01 * bump(s - 0.45, 0.4), peak: 0.125 },      // 13 a cap
  { edge: (a) => line(a, 0.9) * (1 - front(a)) + 1.2 * front(a), from: (a) => 1.2 - 0.12 * back(a), puff: (_a, s) => 0.011 * Math.sin(Math.PI * Math.min(1, s * 0.8 + 0.2)) },   // 14 gone on top
];
const HU = 44, HV = 15, KU = 12, KV = 8;          // the cap of hair (round, down), the knob
const HAIR_VERTS = HU * (HV + 2) + KU * (KV + 1);
/** where every vertex of every cut is (rgb, metres from the middle of the head) and its shade; then its normal */
function hairTable() {
  const data = new Float32Array(HAIR_VERTS * CUTS.length * 2 * 4), v = new THREE.Vector3(), idx = hairIndex();
  CUTS.forEach((c, k) => {
    if (!c) return;
    const row = new Float32Array(HAIR_VERTS * 3), shade = new Float32Array(HAIR_VERTS).fill(1);
    let n = 0;
    for (let j = 0; j < HV + 2; j++) for (let i = 0; i < HU; i++, n++) {
      const a = (i / HU) * Math.PI * 2 - Math.PI, e = c.edge(a), f = Math.min(e, c.from?.(a) ?? 0), hang = c.hem ? Math.max(0, Math.cos(e) * (e < Math.PI / 2 ? 0.197 : 0.209) + c.hem(a)) * ss(0.93, 1.38, Math.abs(a)) : 0;
      // rows down the scalp, then down what hangs, then two tucked in under it (so an edge has a thickness)
      const rows = HV - 1, u = Math.min(1, j / rows), tuck = Math.max(0, j - rows), on = c.hem ? 0.6 : 1;
      const s = Math.min(1, u / on), t = f + (e - f) * s, down = c.hem ? Math.max(0, (u - on) / (1 - on)) : 0;
      const sx = Math.sin(t) * Math.sin(a), sy = Math.cos(t), sz = Math.sin(t) * Math.cos(a);
      skull(sx, sy, sz, v, true);
      let p = c.puff(a, s);
      if (c.from) p = e - f < 0.05 ? -0.012 : p * ss(0, 0.2, s) - 0.004 * (1 - ss(0, 0.15, s));
      if (tuck) p = tuck > 1 ? -0.02 : p * 0.25;
      v.x += sx * p; v.y += sy * p; v.z += sz * p;
      if (hang) {
        const out = (c.swing ?? 0) * Math.sin(Math.PI * Math.min(1, down * 0.9)) + (k === 7 ? 0.008 * Math.sin(down * 9 + a * 3) * down : 0);
        v.y -= hang * down * (tuck ? 0.985 : 1); v.x += Math.sin(a) * out * (tuck > 1 ? 0.2 : 1); v.z += Math.cos(a) * out;
        if (tuck) { v.x *= 0.96; v.z *= 0.96; }
      }
      if (c.peak && u >= 1 && Math.abs(a) < 1.05) { const w = Math.cos((a / 1.05) * (Math.PI / 2)) ** 0.7, q = tuck === 1 ? 1 : 0; v.z += c.peak * w * q; v.y -= (0.022 * w + 0.004) * q; }
      row.set([v.x, v.y, v.z], n * 3);
      shade[n] = (c.puff(a, s) > 0.05 ? 0.8 + 0.2 * (1 - s) : 1) * (tuck ? 0.55 : 1) * (1 - 0.18 * ss(0.8, 1, s) * (c.hem ? 0 : 1)) * (1 - 0.12 * down);
    }
    for (let j = 0; j <= KV; j++) for (let i = 0; i < KU; i++, n++) {
      const q = c.knob, t = (j / KV) * Math.PI, a = (i / KU) * Math.PI * 2;
      if (!q) { row.set([0, 0, 0], n * 3); continue; }
      const hang = q.tail ? ss(0.35, 1, j / KV) : 0, thin_ = q.tail ? 1 - 0.55 * hang : 1;
      row.set([q.at[0] + Math.sin(t) * Math.sin(a) * q.r[0] * thin_, q.at[1] + Math.cos(t) * q.r[1] - (q.tail ?? 0) * hang, q.at[2] + Math.sin(t) * Math.cos(a) * q.r[2] * thin_ - (q.tail ? 0.02 * Math.sin(Math.PI * hang) - 0.03 * hang : 0)], n * 3);
      shade[n] = 1 - 0.25 * (j / KV) * (q.tail ? 0.4 : 1);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(row, 3)); g.setIndex(idx); g.computeVertexNormals();
    const nr = g.attributes.normal.array;
    for (let i = 0; i < HAIR_VERTS; i++) {
      data.set([row[i * 3], row[i * 3 + 1], row[i * 3 + 2], shade[i]], (k * 2 * HAIR_VERTS + i) * 4);
      data.set([nr[i * 3], nr[i * 3 + 1], nr[i * 3 + 2], 0], ((k * 2 + 1) * HAIR_VERTS + i) * 4);
    }
  });
  const t = new THREE.DataTexture(data, HAIR_VERTS, CUTS.length * 2, THREE.RGBAFormat, THREE.FloatType);
  t.needsUpdate = true;
  return t;
}
function hairIndex() {
  const idx: number[] = [], grid = (o: number, nu: number, rows: number) => {
    for (let j = 0; j < rows; j++) for (let i = 0; i < nu; i++) { const a = o + j * nu + i, b = o + j * nu + ((i + 1) % nu); idx.push(a, a + nu, b, b, a + nu, b + nu); }
  };
  grid(0, HU, HV + 1); grid(HU * (HV + 2), KU, KV);
  return idx;
}
let hairTex: THREE.DataTexture | null = null;
/** The hair's mesh: just which vertex each one is, and where on the head (for the strands); its shape is in the table. */
export function hairGeo(lod: 0 | 1): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry(), pos = new Float32Array(HAIR_VERTS * 3), n = new Float32Array(HAIR_VERTS * 3);
  for (let i = 0; i < HAIR_VERTS; i++) {
    const cap = i < HU * (HV + 2), j = cap ? Math.floor(i / HU) : Math.floor((i - HU * (HV + 2)) / KU);
    pos.set([i, cap ? ((i % HU) / HU) * Math.PI * 2 : ((i - HU * (HV + 2)) % KU) / KU * Math.PI * 2, cap ? j / (HV - 1) : 2 + j / KV], i * 3);
    n[i * 3 + 1] = 1;
  }
  let idx = hairIndex();
  if (lod) {
    // across the room: one in four of the same points round, every second or third row
    idx = [];
    const rows = [0, 2, 5, 8, 11, 14, 16], skip = 4;
    for (let r = 0; r + 1 < rows.length; r++) for (let i = 0; i < HU; i += skip) { const a = rows[r] * HU + i, b = rows[r] * HU + ((i + skip) % HU), c = rows[r + 1] * HU + i, d = rows[r + 1] * HU + ((i + skip) % HU); idx.push(a, c, b, b, c, d); }
    const o = HU * (HV + 2);
    for (const [r, q] of [[0, 2], [2, 5], [5, 8]]) for (let i = 0; i < KU; i += 4) { const a = o + r * KU + i, b = o + r * KU + ((i + 4) % KU), c = o + q * KU + i, d = o + q * KU + ((i + 4) % KU); idx.push(a, c, b, b, c, d); }
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(n, 3)); g.setIndex(idx);
  return g;
}

// -------------------------------------------------------------------------------------------------------- the shaders

/** v turned by the quaternion q */
export const turn = (q: N, v: N): N => v.add(cross(q.xyz, cross(q.xyz, v).add(v.mul(q.w))).mul(2));
/** the quaternion of a yaw, then a pitch, then a roll */
export const euler = (pitch: N, yaw: N, roll: N): N => {
  const c1 = pitch.mul(0.5).cos(), s1 = pitch.mul(0.5).sin(), c2 = yaw.mul(0.5).cos(), s2 = yaw.mul(0.5).sin(), c3 = roll.mul(0.5).cos(), s3 = roll.mul(0.5).sin();
  return vec4(s1.mul(c2).mul(c3).add(c1.mul(s2).mul(s3)), c1.mul(s2).mul(c3).sub(s1.mul(c2).mul(s3)), c1.mul(c2).mul(s3).sub(s1.mul(s2).mul(c3)), c1.mul(c2).mul(c3).add(s1.mul(s2).mul(s3)));
};
/** What a mesh needs to know of the person it's drawing (built inside the vertex shader). `see`: how much of them is
 *  there (0 nobody, 1 all of them: they come and go through a dither). */
export interface Person {
  look: (k: number) => N;
  /** a bone: where, how turned, and its spare number (the hips': how far out of a chair; the right hand's: a mug) */
  bone: (k: N) => { p: N; q: N; w: N };
  /** their head: its middle, its rotation (person space) */
  head: { p: N; q: N };
  /** person space to the room's: a point, a direction */
  at: (p: N) => N; way: (n: N) => N;
  see: N;
  /** the face: five rows of numbers (face.ts) */
  face: N[];
  /** how far the jaw has dropped */
  jaw: N;
  /** how much of the mug is left, if any of it goes as their hands do something else */
  mug?: N;
}

/** The light a lit table throws back up: what fills in under a nose, a brow and a chin when the lamp is overhead (they were
 *  black). The three lit tables' tops (world) and how bright they are: whoever hangs the lamps sets them. */
export const uBounce = [0, 1, 2].map(() => uniform(new THREE.Vector4()));
export const bounced = Fn(() => {
  const s = float(0).toVar();
  for (const u of uBounce) { const d = u.xyz.sub(positionWorld), q = dot(d, d).add(0.3); s.addAssign(u.w.mul(clamp(dot(normalWorld, d).div(q.sqrt()).mul(0.6).add(0.4), 0, 1)).div(q)); }
  return diffuseColor.rgb.mul(vec3(1, 0.6, 0.36)).mul(s);
});

/** What fills in where no lamp reaches: how bright it is (whoever lights the room sets it) */
export const uFill = uniform(0);
/** Darker skin is given more of that light, as any film crew gives it: with only its share, the side of a face away from the
 *  lamp was black, mouth and all, where a paler one could still be read. It's the night's, through the glass all round. On
 *  skin alone: eyes and clothes gain no more than the skin does. */
const fairly = (skin: N) => min(diffuseColor.rgb, skin).mul(clamp(float(0.3).div(dot(skin, vec3(0.2126, 0.7152, 0.0722))).sub(1), 0, 7)).mul(mix(vec3(0.16, 0.18, 0.24), vec3(0.66, 0.78, 1), normalWorld.y.mul(0.5).add(0.5))).mul(uFill);

/** fading in or out: an ordered dither on the pixel grid (nothing transparent to sort, no flicker frame to frame) */
const dither = (see: N) => see.greaterThan(hash(screenCoordinate.x.add(screenCoordinate.y.mul(57)).floor()).mul(0.98).add(0.01));
/** People have a shoulder, like film: brightness above a knee rolls off instead of clipping, so a face close under a lamp stays
 *  a face, and white hair stays hair (it was one flat white shape, bright enough to glow). And a little light comes round the
 *  edge of everyone, from the windows behind them. */
function finish(rim: number) {
  const edge = float(1).sub(clamp(dot(normalView, positionViewDirection), 0, 1)), c0 = output.rgb.add(output.rgb.mul(1.4).add(vec3(0.012, 0.015, 0.024)).mul(edge.mul(edge).mul(edge)).mul(rim));
  const l = dot(c0, vec3(0.2126, 0.7152, 0.0722)).max(1e-4), over = l.sub(0.45).max(0);
  return vec4(c0.mul(over.div(over.mul(3).add(1)).add(min(l, 0.45)).div(l)), output.a);
}

/** the trim's colour, packed in one number by writeLook */
const unpack = (t: N): N => { const b = floor(t.div(512)), g = floor(t.sub(b.mul(512)).div(2)); return vec3(t.sub(b.mul(512)).sub(g.mul(2)), g.div(255), b.div(255)); };

/** The body: bent on its bones, dressed by the pixel shader. */
export function bodyMaterial(person: () => Person): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
  const vSee = varying(float(0)), vMain = varying(vec4(0)), vSkin = varying(vec4(0)), vTrim = varying(vec4(0)), vPaint = varying(vec4(0)), vRest = varying(vec4(0));
  mat.positionNode = Fn(() => {
    const p = person(), sk = attribute('skin', 'vec4') as N, paint = attribute('paint', 'vec4') as N, zone = sk.w;
    const L0 = p.look(0), L1 = p.look(1), L2 = p.look(2), L5 = p.look(5), L6 = p.look(6), kind = L5.w;
    const is = (z: number) => step(abs(zone.sub(z)), float(0.5));
    // sleeves: short ones end above the elbow, and an arm out of its sleeve is thinner
    const ends = select(kind.lessThan(0.5).or(kind.greaterThan(5.5)), float(0.4), select(abs(kind.sub(3)).lessThan(0.5).and(L0.w.greaterThan(0.45)), float(0.66), float(2)));
    const bare = is(ZONE.arm).mul(step(ends, paint.x)), thin_ = mix(vec3(1), vec3(0.8, 1, 0.8), bare), worn = float(1).sub(is(ZONE.hood).mul(step(0.5, abs(kind.sub(2)))));
    const a = p.bone(int(sk.x)), b = p.bone(int(sk.y)), size = mix(worn, p.mug ? a.w.mul(p.mug) : a.w, is(ZONE.mug));
    const w = sk.z, v = mix(turn(a.q, positionGeometry.mul(thin_).mul(size)).add(a.p), turn(b.q, (attribute('second', 'vec3') as N).mul(thin_).mul(size)).add(b.p), w);
    const n = normalize(mix(turn(a.q, normalGeometry), turn(b.q, normalGeometry), w));
    normalLocal.assign(p.way(n));
    vSee.assign(p.see);
    vMain.assign(vec4(select(zone.lessThan(1.5).or(zone.greaterThan(4.5)), L1.xyz, select(zone.lessThan(2.5), L0.xyz, select(zone.lessThan(3.5), L5.xyz, L6.xyz))), kind));
    vSkin.assign(vec4(L0.xyz, ends));
    vTrim.assign(vec4(unpack(L6.w), fract(L0.w.mul(31.7))));
    vPaint.assign(vec4(paint.x, paint.y, paint.z, zone)); vRest.assign(vec4(positionGeometry, L2.w));
    return p.at(v);
  })();
  mat.colorNode = Fn(() => {
    // (how much of each a pixel covers, for edges without stairs: taken here, derivatives aren't allowed in a branch)
    const py = fwidth(vRest.y).max(1e-5).toVar(), pt = fwidth(vPaint.x).max(1e-5).toVar();
    const over = (e: N, x: N, p: N): N => clamp(x.sub(e).div(p).add(0.5), 0, 1);
    const stripe = (x: N, n: number, p: N): N => clamp(float(0.21).sub(abs(fract(x.mul(n).add(0.29)).sub(0.5))).div(p.mul(n)).add(0.5), 0, 1);
    const zone = vPaint.w, t = vPaint.x, r = vRest.xyz, kind = vMain.w, front_ = smoothstep(0.05, 0.3, r.z.div(0.11)), ax = abs(r.x);
    const c = vMain.xyz.toVar(), is = (k: number) => abs(kind.sub(k)).lessThan(0.5);
    If(zone.lessThan(0.5), () => {
      // the top: a neckline (a crew's curve, a V, an open collar), and what's down the middle of it
      const y = r.y, ahead = smoothstep(-0.05, 0.5, r.z.div(0.1)), neck = float(0.447).sub(smoothstep(-0.5, 0.9, r.z.div(0.1)).mul(0.026)), v = mix(neck, float(0.302).add(ax.mul(1.9)), ahead);
      const lap = float(0.2).add(ax.mul(2.6));
      If(is(TOP.vneck), () => { c.assign(mix(c, mix(c.mul(0.82), vSkin.xyz, over(v.add(0.011), y, py)), over(v, y, py))); })
        .ElseIf(is(TOP.blazer), () => {
          c.assign(mix(c, mix(vec3(0.8, 0.8, 0.78), vTrim.xyz.mul(0.75), step(ax, float(0.012).add(float(0.42).sub(y).mul(0.045)))), over(lap, y, py).mul(front_)));
          c.mulAssign(float(1).sub(smoothstep(0.006, 0.0, abs(y.sub(lap))).mul(0.4).mul(front_)).sub(smoothstep(0.004, 0.0, ax).mul(front_).mul(step(y, 0.2)).mul(0.45)));
          c.assign(mix(c, c.mul(0.78), smoothstep(0.0, 0.004, lap.sub(y)).mul(step(lap.sub(y), float(0.05))).mul(front_).mul(step(0.24, y))));
        })
        .ElseIf(is(TOP.shirt), () => {
          c.assign(mix(c, vSkin.xyz, over(mix(neck, float(0.38).add(ax.mul(1.75)), ahead), y, py)));
          c.mulAssign(float(1).sub(smoothstep(0.003, 0.0, abs(ax.sub(0.013))).mul(front_).mul(0.25)));
          c.assign(mix(c, vec3(0.86), smoothstep(0.0055, 0.0035, length(vec2(r.x, fract(y.mul(14)).sub(0.5).div(14)))).mul(front_).mul(step(y, 0.38))));
        })
        .ElseIf(is(TOP.hoodie), () => {
          c.assign(mix(c, vTrim.xyz, over(neck.sub(0.004), y, py).mul(front_)));
          c.assign(mix(c, vec3(0.8, 0.79, 0.76), smoothstep(0.0042, 0.0026, abs(ax.sub(0.026))).mul(front_).mul(step(0.3, y)).mul(step(y, 0.415))));
          c.mulAssign(float(1).sub(smoothstep(0.005, 0.0, abs(y.sub(0.07).sub(max(ax.sub(0.05), 0).mul(-1.1)).sub(0.06))).mul(step(ax, 0.095)).mul(front_).mul(0.3)));
        })
        .Else(() => {
          c.assign(mix(c, vTrim.xyz, is(TOP.striped).select(stripe(y, 15, py), float(0))));
          c.mulAssign(float(1).sub(smoothstep(0.012, 0.008, neck.sub(y)).mul(step(y, neck)).mul(0.2)));
          c.assign(mix(c, vSkin.xyz, over(neck, y, py)));
        });
      c.mulAssign(float(1).sub(smoothstep(0.035, 0.02, y).mul(0.14)));           // the hem
      c.mulAssign(float(0.94).add(sin(y.mul(34).add(r.x.mul(21)).add(vTrim.w.mul(20))).mul(sin(r.x.mul(31).sub(y.mul(13)))).mul(0.06).mul(smoothstep(0.32, 0.1, y))));   // folds at the waist
    }).ElseIf(zone.lessThan(1.5), () => {
      c.assign(mix(c, vTrim.xyz, is(TOP.striped).select(stripe(t, 8, pt), float(0))));
      c.mulAssign(float(1).sub(smoothstep(0.035, 0.015, abs(vSkin.w.sub(0.03).sub(t))).mul(0.16)).sub(smoothstep(0.94, 0.95, t).mul(0.2)));
      c.mulAssign(float(1).sub(sin(t.mul(70).add(vPaint.y.mul(3))).mul(0.09).mul(smoothstep(0.12, 0.0, abs(t.sub(0.56))))));   // creases at the elbow
      c.assign(mix(c, vSkin.xyz, over(vSkin.w, t, pt)));
    }).ElseIf(zone.lessThan(2.5), () => {
      // fingers, by the lines between them
      const f = abs(fract(r.x.add(0.019).mul(52)).sub(0.5));
      c.mulAssign(float(1).sub(smoothstep(0.1, 0.0, float(0.5).sub(f)).mul(0.28).mul(smoothstep(-0.062, -0.075, r.y)).mul(step(abs(r.x), 0.034))));
    }).ElseIf(zone.lessThan(3.5), () => {
      c.mulAssign(float(1).sub(sin(t.mul(60).add(vPaint.y.mul(2.5))).mul(0.08).mul(smoothstep(0.1, 0.0, abs(t.sub(0.55))))).sub(smoothstep(0.955, 0.965, t).mul(0.18)));
    }).ElseIf(zone.lessThan(4.5), () => {
      c.assign(mix(c, vec3(0.78, 0.76, 0.72), smoothstep(-0.034, -0.037, r.y)));   // soles
    }).ElseIf(zone.lessThan(5.5), () => { c.mulAssign(0.86); })
      .Else(() => { c.assign(mix(mix(vec3(0.82, 0.8, 0.76), vTrim.xyz, step(0.45, vTrim.w)), vec3(0.05, 0.028, 0.016), step(0.97, t).mul(step(vPaint.z, 0.55)))); });
    return c.mul(vPaint.z);
  })();
  mat.roughnessNode = select(vPaint.w.greaterThan(1.5).and(vPaint.w.lessThan(2.5)), float(0.55), select(vPaint.w.greaterThan(3.5).and(vPaint.w.lessThan(4.5)), float(0.45), float(0.82)));
  mat.maskNode = dither(vSee);
  mat.emissiveNode = bounced().add(fairly(vSkin.xyz));
  mat.outputNode = finish(1);
  return mat;
}

/** The head: the face is drawn on it, the jaw drops with the voice, a beard stands off it. */
export function headMaterial(person: () => Person, near = true): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
  const vSee = varying(float(0)), vDir = varying(vec4(0)), vSkin = varying(vec4(0)), vHair = varying(vec4(0)), vFace = varying(vec4(0)), vWhich = varying(vec4(0));
  const rows = [0, 1, 2, 3, 4].map(() => varying(vec4(0)));
  mat.positionNode = Fn(() => {
    const p = person(), own = attribute('skin', 'vec4') as N, d = own.xyz, kind = own.w, L4 = p.look(4), L0 = p.look(0);
    const wears = step(0.5, L4.y), square = step(1.5, L4.y);
    const v = mix(positionGeometry, attribute('second', 'vec3') as N, square.mul(step(1.5, kind))).mul(mix(float(1), wears, step(1.5, kind))).toVar();
    const face = step(kind, 0.5), low = smoothstep(-0.12, -0.8, d.y).mul(face);
    v.y.subAssign(low.mul(p.jaw).mul(0.021)); v.z.addAssign(low.mul(p.jaw).mul(-0.006));
    v.addAssign(d.mul(beardOn(d, L4.z).mul(0.011).mul(face).mul(step(L4.z, 2.5))));
    normalLocal.assign(p.way(turn(p.head.q, normalGeometry)));
    vSee.assign(p.see); vDir.assign(vec4(d, kind)); vSkin.assign(L0); vHair.assign(vec4(p.look(2).xyz, L4.x)); vFace.assign(p.look(3)); vWhich.assign(L4);
    settled(p.face, L0.w).forEach((r, k) => rows[k].assign(r));
    return p.at(turn(p.head.q, v).add(p.head.p));
  })();
  mat.colorNode = Fn(() => {
    const c = vec3(0.03, 0.032, 0.04).toVar();                                    // frames
    If(vDir.w.lessThan(0.5), () => {
      const n = normalize(vDir.xyz);
      c.assign(faceColor({ n, face: vFace, skin: vSkin.xyz, hair: vHair.xyz, iris: vWhich.w, beard: vWhich.z, rows, near }));
      if (!near) c.assign(painted(c, n, vHair, vWhich.y));
      else {
        // the scalp under the hair (a parting, a fade): the hair's own colour, darker
        const s = vHair.w, buzzed = step(0.5, s).mul(step(s, 11.5)), top_ = smoothstep(0.63, 0.72, n.y.add(smoothstep(0.1, -0.5, n.z).mul(0.9)).sub(smoothstep(0.75, 0.95, abs(n.x)).mul(0.2)));
        c.assign(mix(c, vHair.xyz.mul(0.55), top_.mul(buzzed).mul(0.85)));
      }
      c.mulAssign(mix(float(0.7), float(1), smoothstep(-0.98, -0.5, n.y)));       // under the chin
    }).ElseIf(vDir.w.lessThan(1.5), () => { c.assign(vSkin.xyz.mul(vec3(0.92, 0.82, 0.8)).mul(mix(float(0.75), float(1), smoothstep(0.17, 0.186, abs(vDir.x))))); });
    return c;
  })();
  mat.roughnessNode = select(vDir.w.greaterThan(1.5), float(0.35), float(0.58));
  mat.maskNode = dither(vSee);
  mat.emissiveNode = bounced().add(fairly(vSkin.xyz));
  mat.outputNode = finish(1.1);
  return mat;
}
/** hair and glasses on a head too far away for their own meshes */
function painted(col: N, n: N, hair: N, frames: N): N {
  const s = hair.w, has = step(0.5, s), long = step(4.5, s).mul(step(s, 7.5)), line_ = mix(float(0.62), float(-0.25), smoothstep(0.35, -0.2, n.z)).sub(long.mul(smoothstep(0.6, 0.1, n.z)).mul(0.6));
  const gone = step(13.5, s), c = mix(col, hair.xyz.mul(0.85), smoothstep(line_.sub(0.04), line_.add(0.04), n.y).mul(has).mul(float(1).sub(gone.mul(step(0.3, n.y)))));
  const p = vec2(abs(n.x).sub(0.29), n.y.sub(0.07)), rim = smoothstep(0.05, 0.02, abs(length(p).sub(0.2))).mul(step(0.2, n.z)).mul(step(0.5, frames));
  return mix(c, vec3(0.05), rim.mul(0.8));
}

/** The hair (and hats): the shape is the cut's row of the table, the pixel shader combs it. */
export function hairMaterial(person: () => Person): THREE.MeshStandardNodeMaterial {
  hairTex ??= hairTable();
  const mat = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
  const vSee = varying(float(0)), vHair = varying(vec4(0)), vAt = varying(vec4(0));
  mat.positionNode = Fn(() => {
    const p = person(), L4 = p.look(4), cut = int(L4.x), k = int(positionGeometry.x), at = textureLoad(texture(hairTex!), ivec2(k, cut.mul(2))) as N, n = textureLoad(texture(hairTex!), ivec2(k, cut.mul(2).add(1))) as N;
    normalLocal.assign(p.way(turn(p.head.q, n.xyz)));
    vSee.assign(p.see); vHair.assign(vec4(mix(p.look(2).xyz, unpack(p.look(6).w), step(11.5, L4.x).mul(step(L4.x, 13.5))), L4.x)); vAt.assign(vec4(positionGeometry.y, positionGeometry.z, at.w, p.look(0).w));
    return p.at(turn(p.head.q, at.xyz).add(p.head.p));
  })();
  mat.colorNode = Fn(() => {
    const cut = vHair.w, a = vAt.x, s = vAt.y, hat = step(11.5, cut).mul(step(cut, 13.5)), curly = step(9.5, cut).mul(step(cut, 11.5));
    // strands from the crown to the edge, finer than a pixel from a few steps away (so they fade there, not shimmer)
    const w = sin(s.mul(3.1).add(a.mul(2)).add(vAt.w.mul(23))).mul(0.9), da = fwidth(a.mul(1)).max(1e-5), fine = (n: number, k: number): N => clamp(float(1.15).sub(da.mul(n * 0.36)), 0, 1).mul(k);
    const strands = sin(a.mul(71).add(w.mul(2.1))).mul(fine(71, 0.34)).add(sin(a.mul(163).sub(w.mul(3.7))).mul(fine(163, 0.36))).add(sin(a.mul(271).add(w.mul(5.3))).mul(fine(271, 0.3))).add(sin(a.mul(19).add(w).add(vAt.w.mul(17))).mul(0.42));
    // curls: rings packed over the head, light on their crests and dark between them
    const cu = a.mul(15).add(sin(s.mul(11).add(a.mul(3))).mul(0.8)), cv = s.mul(24).add(sin(a.mul(7).add(vAt.w.mul(30))).mul(0.9)).add(floor(cu.div(3.14159)).mul(1.7));
    const curls = abs(sin(cu)).mul(abs(sin(cv))).sub(0.42).mul(1.5).add(sin(cu.mul(4).add(sin(cv).mul(2.4))).mul(clamp(float(1.2).sub(da.mul(24)), 0, 1)).mul(0.2));
    const sheen = smoothstep(0.14, 0.0, abs(s.sub(0.4).add(sin(a.mul(3)).mul(0.04)))).mul(0.55).mul(strands.mul(0.4).add(0.8));
    const hairC = vHair.xyz.mul(float(1).add(mix(strands.mul(0.13), curls.mul(0.26), curly)).add(sheen.mul(float(1).sub(curly))));
    const ribs = sin(a.mul(74)).mul(0.1).mul(step(cut, 12.5)), band = step(0.74, s).mul(step(cut, 12.5)).mul(0.1);
    return mix(hairC, vHair.xyz.mul(float(1).add(ribs).sub(band)), hat).mul(vAt.z);
  })();
  mat.roughnessNode = mix(float(0.62), float(0.9), step(11.5, vHair.w));
  mat.maskNode = dither(vSee);
  mat.emissiveNode = bounced();
  mat.outputNode = finish(1.2);
  mat.side = THREE.DoubleSide;
  return mat;
}

/** shadows lie just over the floor and its pools of light */
export const SHADE_Y = 0.03;
/** The soft shadow someone stands (or sits) in: a flat square on the floor, darkest at their feet and falling away behind
 *  them (whoever is at a table faces its lamp). */
export function shadeGeo(): THREE.BufferGeometry { const g = new THREE.PlaneGeometry(2, 2); g.rotateX(-Math.PI / 2); g.deleteAttribute('uv'); return g; }
export function shadeMaterial(person: () => Person): THREE.MeshBasicNodeMaterial {
  const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  const vAt = varying(vec4(0));
  mat.positionNode = Fn(() => {
    const p = person(), sit = float(1).sub(p.bone(int(BONE.pelvis)).w), g = positionGeometry;
    vAt.assign(vec4(g.x, g.z, p.see, mix(float(0.72), float(0.5), sit)));
    return p.at(vec3(g.x.mul(mix(float(0.36), float(0.46), sit)), SHADE_Y, g.z.mul(mix(float(0.5), float(0.52), sit)).add(mix(float(-0.12), float(0.02), sit))));
  })();
  mat.colorNode = vec3(0.012, 0.01, 0.014);
  mat.opacityNode = smoothstep(1, 0.12, length(vAt.xy)).mul(vAt.w).mul(vAt.z);
  return mat;
}
