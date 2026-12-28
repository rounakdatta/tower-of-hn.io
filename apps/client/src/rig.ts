// The camera rig: film cuts, smooth glides, and a slow drift so no shot is ever dead still.
import * as THREE from 'three/webgpu';
import { easeCalm } from './util.ts';
import { DIVE, ride, turned, WHIP, type Way } from './gaze.ts';

/** how long the screen takes to go dark (index.html, #fade), s */
export const DARK = 0.315;

export class Rig {
  pos = new THREE.Vector3();
  target = new THREE.Vector3();
  private from = { p: new THREE.Vector3(), t: new THREE.Vector3() };
  private to = { p: new THREE.Vector3(), t: new THREE.Vector3() };
  private t0 = 0;
  private dur = 0;
  private drift = new THREE.Vector3();
  private driftT = 0;
  private arc = 1;
  fov = 45;
  fovTarget = 45;
  private jolt = { amp: 0, t: 0, dur: 0 };
  /** a small physical jolt (someone slams the table): decays over `dur` seconds. Not for whoever asked for less motion */
  shake(amp: number, dur: number) { if (!this.still) this.jolt = { amp, t: 0, dur }; }
  /** how many cuts the picture has made: what's drawn over it has to know a cut from a fast flight */
  cuts = 0;
  private uncounted = false;
  /** (every frame, once whoever has the camera has moved it) A cut asked for is in the picture by now: counted as it was
   *  asked for, a frame earlier, the caption found its new place in the old picture. */
  tally() { if (this.uncounted) { this.uncounted = false; this.cuts++; } }
  /** A cut asked for since the camera was moved is made now, in the picture it's asked for in: made in the next one, the old
   *  shot's last picture was already lit, focused and captioned for the new shot, a flicker at every cut. */
  settle(now: number) { if (this.uncounted) { this.update(now, 0); this.tally(); } }
  constructor(public camera: THREE.PerspectiveCamera) {}

  // (a cut or a glide takes the camera from whatever flight it was on. It used not to: sit down while the camera was still
  // crossing the hall, and it finished that flight while your table's first shots went by unseen)
  cut(p: THREE.Vector3, t: THREE.Vector3, drift = 0.18, at = 0, done?: () => void) {
    this.drop();
    if (at) { this.coming = { p: p.clone(), t: t.clone(), drift, at, done }; return; }
    this.uncounted = true;
    this.pos.copy(p); this.target.copy(t);
    this.fov = this.fovTarget;                           // (the lens with it: a close-up used to begin as a wide, and zoom in)
    this.drift.copy(t).sub(p).normalize().multiplyScalar(drift);   // dolly in slowly
    this.driftT = 0;
  }

  /** Give up wherever it was going (the camera is someone else's from here): a flight left behind ended the next time the
   *  rig had the camera, minutes later, in one frame, and told whoever had asked for it that you'd landed. */
  drop() { this.route = null; this.dur = 0; this.coming = null; }
  /** a cut to make at `at` (as the screen dips dark): the camera, and its lens, stay as they are till then */
  private coming: { p: THREE.Vector3; t: THREE.Vector3; drift: number; at: number; done?: () => void } | null = null;
  get waiting() { return !!this.coming; }

  glide(p: THREE.Vector3, t: THREE.Vector3, dur: number, now: number, drift = 0, arc = 1) {
    this.drop();
    this.arc = arc;
    // (from where the camera is: the shot it's in has drifted a little from where it began)
    this.from.p.copy(this.pos).addScaledVector(this.drift, this.drifted()); this.from.t.copy(this.target);
    this.to.p.copy(p); this.to.t.copy(t);
    this.t0 = now; this.dur = dur;
    this.drift.copy(t).sub(p).normalize().multiplyScalar(drift); this.driftT = -dur;
    this.aim(dur);
  }

  private drifted() { return Math.max(0, Math.min(1, this.driftT / 8)); }

  busy(now: number) { return this.left(now) > 0 || !!this.route || !!this.coming; }
  /** how long the move it's on still has to go (s; 0: it's on none), and where that leaves the camera */
  left(now: number) { const r = this.route; return Math.max(0, r ? r.t0 + r.dur - now : this.dur && this.t0 + this.dur - now); }
  get goal() { return this.route?.pos.points.at(-1) ?? (this.dur ? this.to.p : this.pos); }

  /**
   * One continuous flight through several points (a centripetal Catmull-Rom spline: no stop and no kink at any
   * of them), the gaze moving through its own points alongside. Speed eases in and out over the whole flight.
   * `steer` is asked every frame on the way: it may move the points it gave (a little, and smoothly: where you come down).
   * `evenly`: the camera turns from what it looks at first to what it looks at last at an even pace, whatever it flies past.
   */
  private route: { pos: THREE.CatmullRomCurve3; look: THREE.CatmullRomCurve3; t0: number; dur: number; done?: () => void; steer?: (dt: number) => void } | null = null;
  /** Whoever asked for as little motion as may be isn't flown anywhere: they're there, as the screen dips dark. */
  still = false;
  fly(points: THREE.Vector3[], looks: THREE.Vector3[], dur: number, now: number, done?: () => void, steer?: (dt: number) => void, evenly = false) {
    this.drop();
    if (this.still) { this.cut(points.at(-1)!, looks.at(-1)!, 0, now + DARK, done); return; }
    this.route = { pos: new THREE.CatmullRomCurve3(points, false, 'centripetal'), look: new THREE.CatmullRomCurve3(looks, false, 'centripetal'), t0: now, dur, done, steer };
    this.drift.set(0, 0, 0); this.driftT = 0;
    if (evenly) { this.gaze = 'turn'; this.way = {}; } else this.aim(dur);
  }
  /** how long the flight just begun takes to be `there` for good (s) */
  until(there: (p: THREE.Vector3) => boolean) {
    const r = this.route, p = new THREE.Vector3();
    let k = r ? 60 : 0;
    while (k && there(r!.pos.getPointAt(easeCalm(k / 60), p))) k--;
    return r ? (r.dur * k) / 60 : 0;
  }
  /** How the move just begun takes the camera's gaze from its first thing to its last (gaze.ts): it slides there, unless that
   *  would whip the picture round or dive at the floor. Then it turns: on to it, if that's as smooth, or to where it will be. */
  private gaze: 'slide' | 'on' | 'turn' = 'slide';
  private way: Way = {};
  private aim(dur: number) {
    const p = new THREE.Vector3(), t = new THREE.Vector3();
    const by = (gaze: typeof this.gaze) => { this.gaze = gaze; this.way = {}; return ride((k) => { this.place(k, p, t); return { p, t }; }, dur); };
    const slide = by('slide');
    if (slide.swing <= WHIP && slide.dive <= DIVE) return;
    const turn = by('turn').swing, on = by('on').swing;
    this.gaze = slide.dive <= DIVE && slide.swing <= Math.min(on, turn) ? 'slide' : on <= Math.max(WHIP, turn * 1.2) ? 'on' : 'turn';
    this.way = {};
  }
  /** Where the move it's on has the camera, `k` of its time gone, and what the camera looks at there. */
  private place(k: number, pos: THREE.Vector3, look: THREE.Vector3) {
    const e = easeCalm(k), r = this.route, { from, to } = this;
    if (r) { r.pos.getPointAt(e, pos); r.look.getPointAt(e, look); }
    else {
      pos.lerpVectors(from.p, to.p, e); look.lerpVectors(from.t, to.t, e);
      // arc the path upward a little, like a crane, so glides never clip through things
      pos.y += Math.sin(Math.PI * k) * 0.35 * this.arc * from.p.distanceTo(to.p) / 10;
    }
    // (the route's own ends, read as they are: `steer` moves where it comes down)
    if (this.gaze !== 'slide') turned(e, r?.pos.points[0] ?? from.p, r?.look.points[0] ?? from.t, r?.pos.points.at(-1) ?? to.p, r?.look.points.at(-1) ?? to.t, pos, this.gaze === 'on', look, this.way);
  }
  /** 0..1 along the current flight (1 when there is none) */
  progress(now: number) { return this.route ? Math.min(1, (now - this.route.t0) / this.route.dur) : 1; }

  update(now: number, dt: number) {
    const c = this.coming;
    if (c && now >= c.at) { this.cut(c.p, c.t, c.drift); c.done?.(); }
    if (this.route) {
      const r = this.route, k = Math.min(1, (now - r.t0) / r.dur);
      r.steer?.(dt);
      this.place(k, this.pos, this.target);
      if (k >= 1) { this.route = null; r.done?.(); }
    } else if (this.dur > 0) {
      const k = Math.min(1, (now - this.t0) / this.dur);
      this.place(k, this.pos, this.target);
      if (k >= 1) this.dur = 0;
    }
    this.driftT += dt;
    this.camera.position.copy(this.pos).addScaledVector(this.drift, this.drifted());
    if (this.jolt.dur) {
      const j = this.jolt;
      j.t += dt;
      const k = 1 - j.t / j.dur;
      if (k <= 0) j.dur = 0;
      else {
        const a = j.amp * k * k;
        this.camera.position.x += Math.sin(j.t * 71) * a; this.camera.position.y += Math.sin(j.t * 53 + 1) * a; this.camera.position.z += Math.sin(j.t * 61 + 2) * a * 0.5;
      }
    }
    this.camera.lookAt(this.target);
    if (!this.coming) this.fov += (this.fovTarget - this.fov) * (1 - Math.exp(-dt * 3));
    const v = this.lens(this.fov);
    if (Math.abs(this.camera.fov - v) > 0.01) { this.camera.fov = v; this.camera.updateProjectionMatrix(); }
  }

  /** Shots are composed for 16:9; on a tall phone the lens widens so the framing (not the crop) stays the same. */
  private widen() { const a = this.camera.aspect; return a < 1.6 ? Math.min(2.3, 1.6 / a) : 1; }
  /** the camera's vertical field of view for a shot composed at `fov` */
  lens(fov: number) { return Math.min(88, (2 * Math.atan(Math.tan((fov * Math.PI) / 360) * this.widen()) * 180) / Math.PI); }
  /** half the horizontal field of view a shot composed at `fov` will really have (radians) */
  halfWidth(fov: number) { return Math.atan(Math.tan((this.lens(fov) * Math.PI) / 360) * this.camera.aspect); }
  /** Take over the lens as it is (from the tower's camera) instead of jumping to a widened one. */
  matchLens() { this.fov = this.fovTarget = (2 * Math.atan(Math.tan((this.camera.fov * Math.PI) / 360) / this.widen()) * 180) / Math.PI; }
}
