// A face, per pixel, from a few numbers: eyes with lids that slide over them, irises that catch the light, brows, two lips
// that close on an m and open on an ah with teeth and a tongue behind them, cheeks that colour, a beard. The features
// are sized to be read from across a table. Shared by everyone the hall draws: whoever is acting (people.ts) and
// whoever is listening (audience.ts).
import * as THREE from 'three/webgpu';
import { Fn, If, vec2, vec3, vec4, float, mix, smoothstep, length, min, max, clamp, step, fract, abs, pow, sin, floor, select, uniform } from 'three/tsl';
import { uTime } from './world.ts';

// (TSL's types fight its own swizzles; the nodes come in as whatever their makers return)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
/** The expression, five rows of four:
 *  [open wide press bite]    the mouth: how open; + wide, - round; lips pressed together; + teeth on the lip, - tongue up
 *  [lid low tilt happy]      upper lid (1 at rest, 0 shut), lower lid raised, upper lids slanted in anger, eyes closed into arcs
 *  [browL browR browIn smile] each brow up or down; inner ends up (worry) or down (cross); the corners of the mouth
 *  [smirk teeth blush flush] one corner higher (+ left); a grin or a snarl; cheeks; a face going red
 *  [gaze gazeY jaw blink]    where the eyes look (-1..1); how far the jaw has dropped; blinks: 0 as people do, more often with nerves
 *                            (to the pixels, after settled(): how far shut the eyes are in one right now) */
export interface FaceIn {
  /** where on the head this pixel is (a unit vector from its middle) */
  n: N;
  /** eye size, eye gap, brow thickness, mouth width */
  face: N; skin: N; hair: N; iris: N; beard: N; rows: N[];
  /** close enough for the small things (the iris, the lash line, the teeth)? */
  near?: boolean;
}

const S = smoothstep as unknown as (a: N, b: N, x: N) => N;
const f1 = float as unknown as (x: N) => N;

/** 1, or 0 while someone's picture is taken: nobody blinks then (one card in twenty-five had its eyes shut) */
export const uBlink = uniform(1);
/** Blinks: now and then, never on a beat, sometimes twice; everyone in their own time */
const blinks = (phase: N, rate: N): N => {
  const t = uTime.mul(f1(0.27).mul(rate.add(1))).add(phase.mul(37)), cell = floor(t), r = fract(sin(cell.mul(91.7).add(phase.mul(311))).mul(4375.5));
  const shut = (at: N) => { const u = fract(t).sub(at).div(rate.add(1)).mul(3.7); return S(0, 0.07, u).mul(f1(1).sub(S(0.09, 0.2, u))); };
  return max(shut(r.mul(0.55)), shut(r.mul(0.55).add(0.1)).mul(step(0.86, r))).mul(uBlink);
};

/** The rows as the pixels want them: worked out once per person, in the vertex shader (a pixel sees `phase` a hair
 *  differently from the next one, and a blink timed from it broke into dots): how far shut a blink has the eyes, and how
 *  heavy this person's lids are at rest (just over the top of the iris: all of it showing is a stare). */
export const settled = (rows: N[], phase: N): N[] => [rows[0], vec4(rows[1].x.mul(fract(phase.mul(17.3)).mul(0.07).add(0.75)), rows[1].yzw), rows[2], rows[3], vec4(rows[4].xyz, blinks(phase, rows[4].w))];

/** where a beard grows (a direction on the head; `kind` 1 full, 2 round the mouth, 3 a few days' worth) */
export function beardOn(d: N, kind: N): N {
  const ax = abs(d.x), top = mix(float(-0.29), float(0.02), smoothstep(0.3, 0.92, ax)).sub(smoothstep(0.12, 0.36, ax).mul(float(1).sub(smoothstep(0.36, 0.75, ax))).mul(0.16));
  // (a beard has an edge; a few days' worth thins out. Both are gone by the ear, where the face stops being drawn)
  const thin = step(2.5, kind), soft = mix(float(0.03), float(0.13), thin);
  const all = smoothstep(top.add(soft), top.sub(soft), d.y).mul(smoothstep(0.02, mix(float(0.14), float(0.45), thin), d.z)).mul(smoothstep(-1.0, -0.86, d.y));
  return all.mul(select(abs(kind.sub(2)).lessThan(0.5), smoothstep(0.29, 0.22, ax), float(1))).mul(step(0.5, kind));
}

export const faceColor = (o: FaceIn): THREE.Node<'vec3'> => Fn(() => {
  const { n, skin, hair, face, iris, beard, rows: [m0, m1, m2, m3, m4], near = true } = o;
  const p = vec2(n.x, n.y) as N, ax = abs(n.x) as N, c = (skin as N).toVar();
  If(n.z.greaterThan(0.02), () => {
    // (what reddens a pale face barely shows on a dark one: lips and cheeks go by the skin they're on)
    const fair = S(0.04, 0.42, skin.r), fr = S(0.05, 0.35, n.z), lips = mix(skin.mul(vec3(1.3, 0.86, 0.95)).add(vec3(0.035, 0.008, 0.014)), mix(skin, vec3(0.6, 0.22, 0.2), 0.55), fair) as N;
    // going red, then cheeks: a little colour always, more when pleased or embarrassed, lifted by a real smile
    c.assign(mix(c, c.mul(vec3(1.16, 0.7, 0.66)), m3.w.mul(0.55).mul(fr)));
    c.assign(mix(c, skin.mul(vec3(1.22, 0.66, 0.6)).add(vec3(0.07, 0.012, 0.01).mul(fair.mul(0.85).add(0.15))), S(0.27, 0.02, length(vec2(ax.sub(0.44), p.y.add(0.17).sub(m1.w.mul(0.03)).mul(1.25)))).mul(m3.z.mul(0.55).add(0.3)).mul(fr)));
    c.mulAssign(f1(1).sub(S(0.3, 0.1, length(vec2(ax.sub(0.28), p.y.sub(0.1).mul(1.1)))).mul(0.15).mul(fr)));           // the sockets
    const lid = m1.x.mul(f1(1).sub(m4.w)), low = m1.y.add(0.16), happy = m1.w;
    const size = face.x.mul(0.45).add(0.55), R = vec2(f1(0.168).mul(size), f1(0.156).mul(size)) as N;
    for (const s of [-1, 1]) {
      const e = vec2(p.x.sub(face.y.mul(0.13).add(0.158).mul(s)), p.y.sub(0.07)) as N, u = clamp(e.x.div(R.x), -1, 1) as N, a = pow(max(f1(1).sub(u.mul(u)), 0), 0.55) as N, out = u.mul(s);
      // two lids: the upper one slides down (and slants, cross or worried), the lower one comes up with a real smile
      const slant = m1.z.mul(0.5).sub(max(m2.z, 0).mul(0.28)), rest = R.y.negate().mul(a).mul(f1(1).sub(low.mul(0.6)));
      const yl = mix(rest, R.y.mul(a).mul(0.6).sub(0.012), happy.mul(0.96));
      const open_ = max(lid.sub(max(slant, 0).mul(f1(0.62).sub(out.mul(0.7)))).sub(max(slant.negate(), 0).mul(out.mul(0.6).add(0.3))), 0);
      const yu = mix(mix(rest, R.y.mul(a), open_), R.y.mul(a).mul(0.66), happy.mul(0.96)).add(out.mul(0.012).mul(lid));
      const inX = S(1.0, 0.95, abs(e.x.div(R.x))), eye = S(yl.sub(0.006), yl.add(0.006), e.y).mul(S(yu.add(0.006), yu.sub(0.006), e.y)).mul(inX).mul(fr).mul(step(0.04, open_));
      const look = vec2(m4.x, m4.y) as N, q = e.sub(look.mul(vec2(0.055, 0.04))) as N, r = length(q).div(size.mul(1.18));
      const w = (vec3(0.95, 0.92, 0.88) as N).mul(mix(f1(near ? 0.62 : 0.8), f1(1), S(yu, yu.sub(0.075), e.y))).mul(mix(f1(0.8), f1(1), a)).toVar();
      if (near) {
        // brown for most, hazel, green, grey or blue for some
        const hue = select(iris.lessThan(0.6), vec3(0.36, 0.19, 0.08), select(iris.lessThan(0.76), vec3(0.42, 0.31, 0.12), select(iris.lessThan(0.86), vec3(0.23, 0.36, 0.2), select(iris.lessThan(0.93), vec3(0.32, 0.38, 0.42), vec3(0.2, 0.37, 0.55))))) as N;
        const ring = mix(hue, hue.mul(0.36), S(0.045, 0.082, r)).mul(mix(f1(1.3), f1(0.7), S(-0.05, 0.06, q.y)));
        w.assign(mix(w, ring, S(0.086, 0.079, r))); w.assign(mix(w, vec3(0.022, 0.018, 0.022), S(0.044, 0.037, r)));
        w.assign(mix(w, vec3(1), S(0.022, 0.014, length(e.sub(look.mul(vec2(0.03, 0.02))).sub(vec2(-0.03, 0.036))))));
      } else w.assign(mix(w, vec3(0.05, 0.035, 0.035), S(0.09, 0.074, r)));
      c.assign(mix(c, w, eye));
      const lash = S(0.02, 0.007, abs(e.y.sub(yu).sub(0.004))).mul(S(1.1, 0.95, abs(e.x.div(R.x)))).mul(fr);
      c.assign(mix(c, vec3(0.065, 0.042, 0.042), lash.mul(0.95)));
      if (near) {
        c.assign(mix(c, skin.mul(0.62), S(0.012, 0.003, abs(e.y.sub(yu).sub(a.mul(0.04)).sub(0.012))).mul(S(0.95, 0.7, abs(e.x.div(R.x)))).mul(fr).mul(0.5).mul(clamp(open_, 0, 1))));
        c.assign(mix(c, skin.mul(0.68), S(0.01, 0.003, abs(e.y.sub(yl))).mul(S(1.0, 0.7, abs(e.x.div(R.x)))).mul(fr).mul(0.45)));
      }
      // a brow: up or down on its own, its inner end up in worry, down when cross; thinner toward the temple
      const lift = s < 0 ? m2.x : m2.y, x = p.x.sub(face.y.mul(0.13).add(0.166).mul(s)).div(0.185), ox = x.mul(s);
      const y = f1(0.318).add(lift.mul(0.085)).sub(x.mul(x).mul(0.05)).sub(m2.z.mul(0.062).mul(ox.sub(0.25))).add(ox.mul(0.012)), t = face.z.mul(0.034).mul(f1(1).sub(S(-0.2, 1, ox).mul(0.5)));
      c.assign(mix(c, hair.mul(0.72).add(0.012), S(t, t.mul(0.6), abs(p.y.sub(y))).mul(S(1.0, 0.9, abs(x))).mul(fr)));
    }
    // the nose, a little pinker, and its shade on the lip (the nose itself is there)
    c.assign(mix(c, c.mul(vec3(1.08, 0.86, 0.82)), S(0.13, 0.02, length(p.sub(vec2(0, -0.14)))).mul(0.7).mul(fr)));
    c.mulAssign(f1(1).sub(S(0.085, 0.02, length(p.sub(vec2(0, -0.232)).mul(vec2(0.8, 1.9)))).mul(0.24).mul(fr)));
    // whiskers, never on the lips
    const wide = m0.y, round = max(wide.negate(), 0) as N, spread = max(wide, 0) as N, smile = m2.w, smirk = m3.x;
    const hw = face.w.mul(0.12).add(0.118).mul(f1(1).add(spread.mul(0.22)).sub(round.mul(0.42)).add(smile.mul(0.15)).add(abs(smirk).mul(0.06)));
    const x = p.x.div(hw), xx = clamp(abs(x), 0, 1) as N, pf = pow(max(f1(1).sub(xx.mul(xx)), 0), 0.62) as N;
    const cy = f1(-0.4).add(smile.mul(0.062).mul(x.mul(x))).sub(smile.mul(0.014)).add(smirk.mul(0.05).mul(x.negate()).mul(S(-0.2, 1, x.mul(smirk.sign()).negate()))).sub(spread.mul(0.008));
    // the voice opens it; a grin or a snarl shows teeth even on a closed jaw
    const grin = m3.y, H = max(m0.x.mul(0.26).mul(f1(1).add(round.mul(0.25))), grin.mul(0.062)), bite = max(m0.w, 0) as N, tongue = max(m0.w.negate(), 0) as N, press = m0.z;
    const yt = cy.add(H.mul(0.24).add(bite.mul(0.012)).mul(pf)), yb = cy.sub(H.mul(0.76).sub(bite.mul(0.016)).mul(pf));
    const up = f1(0.037).mul(f1(1).sub(press.mul(0.5))).mul(round.mul(0.35).add(1)).mul(pf).mul(f1(1).sub(S(0.22, 0, xx).mul(0.22))), lo = f1(0.052).mul(f1(1).sub(press.mul(0.45))).mul(round.mul(0.3).add(1)).mul(pf);
    const inside = S(1.02, 0.98, abs(x)).mul(fr);
    const hairy = beardOn(n, beard).mul(f1(1).sub(S(yb.sub(lo).sub(0.012), yb.sub(lo), p.y).mul(S(yt.add(up).add(0.012), yt.add(up), p.y)).mul(S(1.12, 1.0, abs(x)))));
    const w0 = sin(p.y.mul(19).add(p.x.mul(9))), whisk = sin(p.x.mul(173).add(w0.mul(1.9))).mul(0.5).add(sin(p.x.mul(281).sub(w0.mul(2.6)).add(p.y.mul(31))).mul(0.5)).mul(near ? 0.16 : 0).add(0.88) as N;
    c.assign(mix(c, hair.mul(0.8), hairy.mul(select(beard.greaterThan(2.5), f1(0.34), f1(0.94))).mul(whisk)));
    const upper = S(yt.sub(0.005), yt.add(0.003), p.y).mul(S(yt.add(up).add(0.006), yt.add(up).sub(0.004), p.y)).mul(inside), lower = S(yb.add(0.005), yb.sub(0.003), p.y).mul(S(yb.sub(lo).sub(0.006), yb.sub(lo).add(0.004), p.y)).mul(inside);
    c.mulAssign(f1(1).sub(S(0.05, 0, abs(p.y.sub(yb.sub(lo).sub(0.035)))).mul(S(0.75, 0.2, xx)).mul(0.17).mul(fr)));
    c.assign(mix(c, lips.mul(0.82), upper));
    c.assign(mix(c, lips.mul(S(0.022, 0, abs(p.y.sub(yb.sub(lo.mul(0.45))))).mul(S(0.6, 0.1, abs(x))).mul(0.24).add(1.04)), lower));
    const gap = S(yb.sub(0.004), yb.add(0.004), p.y).mul(S(yt.add(0.004), yt.sub(0.004), p.y)).mul(inside).mul(S(0.006, 0.02, yt.sub(yb)));
    const m = (mix(vec3(0.13, 0.03, 0.04), vec3(0.3, 0.07, 0.08), S(yt, yb, p.y)) as N).toVar(), ty = yb.add(yt.sub(yb).mul(mix(f1(0.3), f1(0.72), tongue)));
    m.assign(mix(m, vec3(0.74, 0.3, 0.29), S(ty.add(0.012), ty.sub(0.012), p.y.add(x.mul(x).mul(0.03))).mul(S(0.86, 0.66, xx)).mul(f1(1).sub(grin.mul(0.8)))));
    const teeth = yt.sub(0.05).sub(bite.mul(0.03)).sub(grin.mul(0.04));
    m.assign(mix(m, vec3(0.93, 0.9, 0.86).mul(mix(f1(1), f1(0.82), xx)), S(teeth.sub(0.004), teeth.add(0.004), p.y.add(x.mul(x).mul(0.012))).mul(S(0.96, 0.88, xx)).mul(f1(1).sub(round.mul(0.85)))));
    if (near) m.mulAssign(f1(1).sub(S(0.004, 0.0, abs(p.y.sub(yt.add(yb).mul(0.5)))).mul(grin).mul(S(0.12, 0.05, m0.x)).mul(0.35)));   // teeth together
    c.assign(mix(c, m, gap));
    c.assign(mix(c, vec3(0.26, 0.09, 0.085), S(0.01, 0.003, abs(p.y.sub(cy.add(yt).mul(0.5)))).mul(inside).mul(S(0.03, 0, yt.sub(yb))).mul(0.9)));
    if (near) c.assign(mix(c, skin.mul(0.56), S(0.03, 0.004, length(vec2(abs(x).sub(1.02).mul(hw), p.y.sub(cy).sub(0.004)))).mul(fr).mul(0.45)));    // corners
  });
  return c;
})() as unknown as THREE.Node<'vec3'>;
