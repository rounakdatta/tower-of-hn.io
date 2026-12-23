// Acting: how the people at one table perform what's said there, every table alike. The director (the table you
// sit at, with a camera), the mixer (every other table in earshot) and the floor's narration each give a performer what
// is scheduled, and it turns that into faces, glances, hands, stand-ups and reactions. What a speaker does comes from the
// voice itself (say.ts): lips from its sounds, a nod and a stroke of the hand on its stressed syllables, a gesture a
// phrase, a blink where it breathes; what a listener does comes from the breaths between those phrases, and from what
// kind of thing was said to them.
import * as THREE from 'three/webgpu';
import type { Sidecar, Clip, Turn } from './sync.ts';
import { relax, type Crowd, type Expr } from './people.ts';
import type { TableSpot } from './interior.ts';
import { speech, mouth, pulse, shut, phraseAt, type Speech } from './say.ts';
import { heated } from './pace.ts';
import { BODY } from './pose.ts';
import { reach, turnsTo, COMPANY } from './view.ts';

export const FACE: Record<string, Partial<Expr>> = {
  angry: { brow: -0.3, browIn: -1, smile: -0.5, lid: 0.95, lidTilt: 0.85, flush: 0.55, teeth: 0.4, lean: 0.6 },
  stern: { brow: -0.18, browIn: -0.55, smile: -0.12, lid: 0.92, lidTilt: 0.32, lean: 0.3 },
  contemplative: { brow: 0.12, browAsym: 0.5, smile: 0.06, smileAsym: 0.2, lid: 0.86 },
  excited: { brow: 0.6, smile: 0.75, lid: 1.15, blush: 0.35, teeth: 0.55, lean: 0.4 },
  joyful: { brow: 0.3, smile: 0.85, lid: 0.96, low: 0.35, blush: 0.35, teeth: 0.45, happy: 0.25 },
  mundane: { brow: 0, smile: 0.15, lid: 1 },
  nervous: { brow: 0.3, browIn: 0.6, smile: -0.05, smileAsym: 0.25, lid: 1.12, blinkRate: 1.4 },
  sad: { brow: 0.05, browIn: 0.9, smile: -0.55, lid: 0.78 },
  surprised: { brow: 1, browIn: 0.15, smile: 0.1, lid: 1.3 },
  tender: { brow: 0.15, browIn: 0.35, smile: 0.5, lid: 0.9, low: 0.2, blush: 0.3 },
};

/** a line scheduled at a table: a clip of a comment, when it plays, who says it */
export interface Line { clip: Clip; side: Sidecar; turn: Turn; start: number; end: number; who: number }
export type Gesture = 'point' | 'palms' | 'shrug' | 'chin' | 'cross' | 'arms-up' | 'facepalm';
export interface Plan { S: number; A: number; /** who they're answering (a name; they may be in the audience) */ to: string; start: number; end: number; stand: boolean; gesture: Gesture | null; gestureLen: number; laughEnd: boolean; /** all of it is here (the last of a comment still being voiced isn't its end) */ whole: boolean; E: string; I: number; ST: string; C: string[] }

/** vibe-testing only: ?force=angry|joke|question|uncertain|excited|sad|list|sarcasm makes every turn play that way */
const FORCE = new URLSearchParams(location.search).get('force');
export function tone(side: Sidecar) {
  if (!FORCE) return { E: side.emotion, I: side.intensity ?? 0.4, ST: side.stance, C: side.cues ?? [] };
  const m: Record<string, [string, string, number, string[]]> = {
    angry: ['angry', 'disagree', 0.9, ['frustrated']], joke: ['joyful', 'joke', 0.6, ['joke']], question: ['contemplative', 'question', 0.5, ['question']],
    uncertain: ['contemplative', 'inform', 0.4, ['uncertain']], excited: ['excited', 'agree', 0.85, []], sad: ['sad', 'inform', 0.6, ['frustrated']],
    list: ['mundane', 'inform', 0.4, ['list']], sarcasm: ['stern', 'disagree', 0.45, ['sarcasm']], retort: ['stern', 'retort', 0.7, []],
  };
  const [E, ST, I, C] = m[FORCE] ?? m.angry;
  return { E, I, ST, C };
}
/** a heated speaker starts getting up this long before their first word */
export const RISE_LEAD = 0.6;
export const smooth01 = (x: number) => { const c = Math.max(0, Math.min(1, x)); return c * c * (3 - 2 * c); };
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
/** the same number for the same thing, 0..1 */
const dice = (n: number) => { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); };

// ------------------------------------------------------------------------------------------------------------ hands

/** Where a hand goes: the wrist, from the middle of the head (out to its own side, up, forward: metres, the way the
 *  shoulders face); which way the palm faces; and what a stressed syllable does to it. */
type Reach = readonly [out: number, up: number, fwd: number, palmOut: number, palmUp: number, palmFwd: number, strokeOut?: number, strokeUp?: number, strokeFwd?: number];
const OFFER: Reach = [0.17, -0.35, 0.27, -0.45, 0.85, 0.1, 0.03, -0.04, 0.07], PALMS: Reach = [0.2, -0.35, 0.26, -0.3, 0.9, 0.15, 0.04, -0.05, 0.05];
const BEAT: Reach = [0.14, -0.29, 0.24, -1, 0, 0, 0, -0.085, 0.03], CHOP: Reach = [0.1, -0.31, 0.27, -1, 0, 0, 0, -0.12, 0.05], FRAME: Reach = [0.14, -0.31, 0.26, -1, 0, 0, 0, -0.1, 0.04];
/** what hands do while someone talks: the leading one, and the other (none: it stays where it rests) */
const TALK = {
  offer: [OFFER], palms: [PALMS, PALMS], beat: [BEAT], chop: [CHOP], frame: [FRAME, FRAME],
  steeple: [[0.024, -0.4, 0.21, -1, 0, 0, 0, -0.025, 0.03], [0.024, -0.4, 0.21, -1, 0, 0, 0, -0.025, 0.03]],
  count: [[0.14, -0.24, 0.24, 0, 0.15, -1, 0, 0.03, 0.04]],
  heart: [[-0.02, -0.39, 0.14, 0, 0, -1, 0.02, 0, 0.03]],
  sweep: [[0.31, -0.33, 0.2, -0.3, 0.6, 0.5, 0.08, 0.01, 0.02]],
  pat: [[0.14, -0.39, 0.26, 0, -1, 0.1, 0, -0.03, 0.03]],
  away: [[0.21, -0.23, 0.21, 0.5, 0.2, 0.7, 0.1, 0.03, 0.05]],
} as const satisfies Record<string, readonly Reach[]>;
type Talk = keyof typeof TALK;
/** what each feeling does with its hands, and how much of the time */
const REPERTOIRE: Record<string, readonly [often: number, ...Talk[]]> = {
  angry: [0.9, 'chop', 'beat', 'frame', 'away', 'chop'], stern: [0.65, 'chop', 'beat', 'steeple', 'frame', 'pat'], contemplative: [0.6, 'offer', 'steeple', 'beat', 'sweep', 'offer'],
  excited: [0.95, 'palms', 'sweep', 'frame', 'beat', 'palms'], joyful: [0.75, 'offer', 'palms', 'sweep', 'heart'], mundane: [0.6, 'beat', 'offer', 'pat', 'steeple', 'beat'],
  nervous: [0.45, 'steeple', 'pat', 'heart'], sad: [0.25, 'pat', 'heart'], surprised: [0.75, 'palms', 'offer'], tender: [0.55, 'heart', 'offer', 'pat'],
};
/** One hand (+1 or -1: which side of them) to a place, held as much as `w` says; `k`: how far into a stroke */
function hand(t: Expr, side: number, r: Reach, w: number, k = 0) {
  const x = side * (r[0] + (r[6] ?? 0) * k), y = r[1] + (r[7] ?? 0) * k, z = r[2] + (r[8] ?? 0) * k;
  if (side > 0) { t.holdR = w; t.rx = x; t.ry = y; t.rz = z; t.rpx = r[3]; t.rpy = r[4]; t.rpz = r[5]; }
  else { t.holdL = w; t.lx = x; t.ly = y; t.lz = z; t.lpx = -r[3]; t.lpy = r[4]; t.lpz = r[5]; }
}
const SHRUG: Reach = [0.27, -0.31, 0.18, 0.1, 1, 0.1], CHIN: Reach = [0.045, -0.255, 0.155, -0.2, 0.3, -1], UP: Reach = [0.25, 0.14, 0.08, 0, 0.2, 1], COVER: Reach = [0.03, -0.115, 0.2, 0, 0, -1], LIPS: Reach = [0.02, -0.19, 0.185, 0, 0, -1];
const pointing: number[] = [0, 0, 0, -1, 0, 0];
/** A signature gesture at phase k (0..1): it comes in, holds, and goes again. `aim`: where they're looking, from the
 *  shoulders; `side`: the hand they lead with; `beat`: how far into a stroke. */
export function act(g: Gesture, t: Expr, k: number, aim: number, side: number, beat = 0) {
  const w = smooth01(k / 0.12) * (1 - smooth01((k - 0.86) / 0.14));
  switch (g) {
    // at whoever it's about, from the shoulder
    case 'point': { const a = clamp(aim, -0.9, 0.9), l = 0.4 + 0.05 * beat; pointing[0] = BODY.SHOULDER + side * Math.sin(a) * l; pointing[1] = -0.2 - 0.05 * beat; pointing[2] = Math.cos(a) * l; hand(t, side, pointing as unknown as Reach, w); break; }
    case 'palms': hand(t, 1, PALMS, w, beat); hand(t, -1, PALMS, w, beat); t.tilt += side * 0.35 * w; break;
    case 'shrug': hand(t, 1, SHRUG, w); hand(t, -1, SHRUG, w); t.shrug = 0.9 * w; t.tilt += side * 0.5 * w; t.brow = Math.max(t.brow, 0.6 * w); t.smile = Math.min(t.smile, 0.15 - 0.35 * w); t.nod -= 0.15 * w; break;
    case 'chin': hand(t, side, CHIN, w); t.tilt += side * 0.22 * w; t.nod += 0.1 * w; break;
    case 'cross': hand(t, -side, [-0.09, -0.49, 0.155, 0, 0, -1], w); hand(t, side, [-0.1, -0.52, 0.17, 0, 0, -1], w); t.lean -= 0.1 * w; break;
    case 'arms-up': hand(t, 1, UP, w, beat); hand(t, -1, UP, w, beat); t.smile = Math.max(t.smile, 0.7 * w); t.shrug = 0.5 * w; break;
    case 'facepalm': hand(t, side, COVER, w); t.nod += 0.5 * w; t.shut = Math.max(t.shut, w); break;
  }
}

/** What a line does to the room round it: what people do, when (audio clock), and how much of it. */
export interface Stir { kind: 'nod' | 'laugh' | 'gasp' | 'lean'; at: number; amp: number }
/** Who a turn answers, by name (as its table's conversation has it); '' if that isn't there to answer */
export const answered = (spot: TableSpot, turn: Turn) => (turn.replyTo ? spot.table.turns.find((u) => u.id === turn.replyTo)?.by ?? '' : '');

/** A gasp at a heated line, a laugh as a joke ends, leaning in at a question, nods when someone agrees; null: they just
 *  listen. */
function stir(p: Plan): Stir | null {
  if (p.stand || p.ST === 'retort' || p.C.includes('insult') || (p.E === 'angry' && p.I >= 0.45)) return { kind: 'gasp', at: p.start + 0.35, amp: Math.min(1, 0.6 + p.I * 0.5) };
  if (p.laughEnd) return { kind: 'laugh', at: p.whole ? Math.max(p.start, p.end - 1) : Infinity, amp: 0.9 };
  if (p.ST === 'question' || p.C.includes('question')) return { kind: 'lean', at: p.start + 0.6, amp: 0.8 };
  if (p.ST === 'agree' || p.ST === 'praise') return { kind: 'nod', at: p.start + 0.9, amp: 0.8 };
  return null;
}
/** Each comment stirs the room once, at its own moment in the saying of it: a pause holds that moment, and a joke cut off
 *  before its end gets no laugh. (The laugh used to be set to go off as the joke began, and did, whatever had happened
 *  since: over someone else, at a table you'd left.) */
export class Stirs {
  private told = -1;
  /** comment `id` is being said: what it does to the room, if this is when */
  due(id: number, p: Plan, now: number): Stir | null {
    if (id === this.told) return null;
    const s = stir(p);
    if (s && now < s.at) return null;
    this.told = id;
    return s;
  }
  /** somewhere else, or the same again from the top */
  again() { this.told = -1; }
}

const NONE = new Map<number, string>();
const LIPS_AT = new Float64Array(4), BEATS = new Float64Array(3);

export class Performer {
  plans = new Map<number, Plan>();
  /** 0..1: how heated the table is right now (the director's frame closes in) */
  tension = 0;
  private chairK = new Map<number, number>();
  /** heads looked at this frame (kept: acting runs every frame at every table in earshot) */
  private hFocus = new THREE.Vector3();
  private hTo = new THREE.Vector3();
  private hTmp = new THREE.Vector3();
  /** the last breath between two phrases (audio clock), and how many there have been: listeners nod in them */
  private breath = -1e9;
  private breaths = 0;
  /** someone here glancing at a point (you, walking up), until a time on the audio clock */
  private looks = new Map<number, { x: number; y: number; z: number; until: number }>();
  glance(i: number, at: THREE.Vector3, until: number) { this.looks.set(i, { x: at.x, y: at.y, z: at.z, until }); }

  /** `where`: the head of someone on the floor who isn't acting (the audience's), if they're in the room */
  constructor(private crowd: Crowd, public spot: TableSpot, private ix: (name: string) => number,
    private pushChair: (chair: number, k: number) => void = () => {}, private where: (name: string, out: THREE.Vector3) => THREE.Vector3 | null = () => null) {}

  /** Chairs back in, plans forgotten (we stopped watching this table). */
  reset() {
    for (const c of this.chairK.keys()) this.pushChair(c, 0);
    this.chairK.clear(); this.plans.clear(); this.looks.clear(); this.tension = 0; this.breath = -1e9;
  }

  authorOf(id: number) {
    const t = this.spot.table.turns.find((u) => u.id === id);
    return t ? this.ix(t.by) : undefined;
  }

  /** Each turn gets a plan once: who performs it, to whom, whether they stand, their signature gesture. */
  plan(s: Line, lines: Line[]): Plan {
    let start = s.start, end = s.end, whole = !s.side.partial;
    for (const x of lines) if (x.turn.id === s.turn.id) { start = Math.min(start, x.start); if (x.end > end) { end = x.end; whole = !x.side.partial; } }
    let p = this.plans.get(s.turn.id);
    if (p) { p.start = Math.min(p.start, start); if (end >= p.end) { p.end = end; p.whole = whole; } return p; }
    const S = this.ix(s.turn.by);
    const asked = answered(this.spot, s.turn);
    let A = asked ? this.ix(asked) : -1, to = asked === s.turn.by ? '' : asked;
    if (A === S) A = -1;
    if (A < 0 && !to) {                                  // nobody to answer here: address whoever spoke last
      const prev = [...lines].reverse().find((x) => x.start < start && x.who !== S && x.who >= 0);
      A = prev?.who ?? -1; to = A >= 0 ? this.crowd.people[A].name : '';
    }
    const { E, I, ST, C } = tone(s.side);
    // a comeback that really stings gets them out of their chair, as a heated line does
    const hot = heated({ E, I, ST, C }) || (ST === 'retort' && I >= 0.62);
    let gesture: Gesture | null = null, len = 2.4;
    if (hot || ST === 'retort' || ((ST === 'disagree' || ST === 'correct') && I >= 0.5)) gesture = 'point';
    else if (C.includes('uncertain')) gesture = 'shrug';
    else if (C.includes('question') || ST === 'question') gesture = 'palms';
    else if (E === 'excited' && I >= 0.45) { gesture = 'arms-up'; len = 1.4; }
    else if (C.includes('frustrated') || E === 'sad') { gesture = 'facepalm'; len = 1.8; }
    else if (E === 'contemplative') { gesture = 'chin'; len = Math.max(1.6, Math.min(2.6, end - start - 0.4)); }
    else if (ST === 'agree' || ST === 'praise') gesture = 'palms';
    p = { S, A, to, start, end, stand: hot && S >= 0 && !!this.crowd.people[S]?.pose.seated, gesture, gestureLen: len,
      laughEnd: ST === 'joke' || C.includes('joke'), whole, E, I, ST, C };
    this.plans.set(s.turn.id, p);
    return p;
  }

  /** the head of whoever this turn answers, if they turn to them for it: at the table, or out in the audience */
  private headOf(p: Plan, out: THREE.Vector3) {
    if (p.A >= 0 && !this.crowd.isHidden(p.A)) return this.crowd.headPos(p.A, out);
    const h = p.to ? this.where(p.to, out) : null, c = this.spot.pos;
    return h && (p.S < 0 || turnsTo(this.crowd.yawTo(p.S, h), Math.hypot(h.x - c.x, h.z - c.z) > this.spot.radius + COMPANY)) ? h : null;
  }
  /** which hand someone leads with */
  private lead(i: number) { return this.crowd.seed(i, 21) > 0.15 ? 1 : -1; }

  /** Getting up: lean over the table, push off it with both hands, rise, straighten. */
  private rise(i: number, t: Expr, k: number) {
    t.stand = smooth01(k);
    const push = k > 0 && k < 1.05 ? Math.sin(Math.PI * Math.min(1, k * 1.1)) : 0;
    t.lean += push * 0.5;
    if (push < 0.05) return;
    // (the hands stay on the table while the head goes up)
    const y = BODY.TABLE + 0.035 - (this.crowd.headPos(i, this.hTmp).y - this.crowd.group.position.y), w = 1 - smooth01((k - 0.45) / 0.25);
    for (const side of [1, -1]) hand(t, side, [0.21, Math.max(-0.75, y), 0.36, 0, -1, 0.1], w);
  }

  /**
   * One frame of acting at this table: `lines` are what's scheduled here, `cur` the one being said. `upcoming`: the
   * stances of whoever speaks next (they foreshadow); `onCamera`/`cam`: the director's shot (whoever is in it cheats out).
   */
  animate(lines: Line[], cur: Line | null, at: number, _dt: number, o: { upcoming?: Map<number, string>; onCamera?: number; cam?: THREE.Vector3 } = {}) {
    if (!this.spot) return;
    // the turn in play: the current clip's, or the next one about to start (people turn before they speak)
    const live = cur ?? lines.find((x) => x.start > at && x.start - at < 0.7) ?? null;
    const plan = live ? this.plan(live, lines) : null;
    const inTurn = !!plan && at >= plan.start - 0.7 && at <= plan.end + 0.6;
    const speaking = cur?.who ?? -1, focus = speaking >= 0 ? speaking : plan?.S ?? -1;
    const focusHead = focus >= 0 ? this.crowd.headPos(focus, this.hFocus) : null;
    this.tension = plan && inTurn && (plan.stand || (plan.E === 'angry' && plan.I >= 0.45)) ? Math.min(1, 0.5 + plan.I * 0.6) : 0;
    // what the voice is doing (a head and a hand take a tenth of a second to get anywhere: they're told early)
    const sp = live ? speech(live.clip) : null, ct = live ? at - live.start : 0;
    if (sp) pulse(sp, ct + 0.11, BEATS); else BEATS.fill(0);
    // someone still on their last word as the next one comes in over them
    const under = cur ? lines.find((x) => x !== cur && x.start <= at && x.end > at && x.who >= 0 && x.who !== speaking) ?? null : null;
    if (cur && sp) for (const p of sp.phrases) if (p.e <= ct && cur.start + p.e > this.breath + 0.2) { this.breath = cur.start + p.e; this.breaths++; }
    // a heated reply about to start: its speaker is already getting up while the other one finishes
    const nextUp = lines.find((x) => x.start > at && x.start - at < RISE_LEAD + 0.1 && x.side.clips[0] === x.clip && x.turn.id !== live?.turn.id);
    const riser = nextUp ? this.plan(nextUp, lines) : null;
    const upcoming = o.upcoming ?? NONE, ci = o.onCamera ?? -1;
    const toHead = plan && inTurn ? this.headOf(plan, this.hTo) : null;
    for (const seat of this.spot.seats) {
      const i = this.ix(seat.name), t = this.crowd.target(i);
      if (!t || i < 0 || this.crowd.isWalking(i)) continue;
      this.crowd.active.add(i);                         // (someone who just walked over joins in)
      this.lens = i === ci ? o.cam ?? null : null;
      // everyone starts the frame as a calm listener, turned to whoever has the floor
      relax(t);
      // idle life: now and then a small private smile, a brow that lifts at something, never in step with anyone
      if (Math.sin(at * 0.13 + i * 1.7) > 0.93) { t.smile = 0.42; t.smileAsym = i % 2 ? 0.25 : -0.25; }
      if (Math.sin(at * 0.19 + i * 2.9) > 0.96) t.browAsym = i % 3 ? 0.35 : -0.35;
      t.lean = 0.05; t.tilt = Math.sin(at * 0.4 + i) * 0.08; t.nod = Math.sin(at * 0.9 + i * 1.7) * 0.03;
      t.yaw = Math.sin(at * 0.3 + i) * 0.3;
      if (focusHead && focus !== i) this.look(i, t, focusHead, 0.25);       // eye-lines: look up at someone standing
      let away = 0;                                      // eyes off whoever they're talking to
      const performing = !!plan && inTurn && i === plan.S;
      if (performing) away = this.speak(i, t, plan!, live!, sp!, at, ct, toHead);
      else if (riser?.stand && i === riser.S && i !== speaking) {
        const h = this.headOf(riser, this.hTmp);
        if (h) this.look(i, t, h, 0.55);
        t.lean = 0.25; this.rise(i, t, (at - (riser.start - RISE_LEAD)) / 0.85);
        t.brow = -0.2; t.browIn = -0.95; t.lidTilt = 0.75; t.lid = 0.9; t.smile = -0.3; t.flush = 0.45; t.teeth = 0.4;
      } else if (i !== speaking) this.listen(i, t, plan, inTurn, at, upcoming, toHead);
      if (i === speaking) this.voice(i, t, cur!, plan, sp!, at, ct, performing);
      else if (i === under?.who) { this.wear(t, FACE[tone(under.side).E] ?? FACE.mundane, 0.6); this.lips(t, speech(under.clip), at - under.start); }
      // someone looking at a point (you walking up, or answering them): it wins over whatever else they were doing
      const lk = this.looks.get(i);
      if (lk && at < lk.until) { this.look(i, t, this.hTmp.set(lk.x, lk.y, lk.z), 0.55); away = 0; } else if (lk) this.looks.delete(i);
      // whoever is in shot "cheats out", as actors do: the face angles toward the lens, the eyes stay on whoever
      // they're talking to (a head seen side-on has no face to read)
      let cheat = 0;
      if (i === ci && o.cam) {
        const h = this.crowd.headPos(i, this.hTmp), d0 = Math.atan2(o.cam.x - h.x, o.cam.z - h.z) - (this.crowd.people[i].pose.facing + t.turn + clamp(t.yaw, -1.1, 1.1)), d = Math.atan2(Math.sin(d0), Math.cos(d0));
        if (Math.abs(d) < 1.5) { cheat = clamp(d * 0.4, -0.5, 0.5); t.yaw += cheat; }
      }
      // eyes: they get there before the head does (and cover what the neck can't), and are never quite still
      const cell = Math.floor(at * 1.1 + i * 0.37), dx = (dice(cell + i * 7.1) - 0.5) * 0.3, dy = (dice(cell + i * 3.3 + 50) - 0.5) * 0.2, excess = t.yaw - clamp(t.yaw, -1.1, 1.1);
      t.gaze = clamp(t.yaw * 0.4 + excess * 1.6 + dx + away - cheat * 2.2, -1, 1);
      t.gazeY = clamp(-t.nod * 0.3 + dy + Math.abs(away) * 0.6, -1, 1);
      if (!performing) continue;
      const k = at - plan!.start, flip = this.crowd.seed(i, 5) > 0.5 ? 1 : -1;
      // uncertain: they look up and off to find the words
      if (plan!.C.includes('uncertain') && k > -0.35 && k < 0.75) { const w = Math.sin(Math.PI * (k + 0.35) / 1.1); t.gaze = 0.65 * flip * w; t.gazeY = 0.85 * w; t.tilt += 0.2 * w * flip; }
      // sarcasm: an eye-roll, once, early on
      if (plan!.C.includes('sarcasm') && k > 1.1 && k < 1.8) { const u = (k - 1.1) / 0.7; t.gazeY = Math.sin(Math.PI * u); t.gaze = Math.cos(Math.PI * u) * 0.8 * flip; t.nod -= 0.15 * Math.sin(Math.PI * u); }
    }
    // someone still walking over as their first words are heard: their face says them on the way
    const w = cur && speaking < 0 && cur.clip.who === cur.turn.by ? this.crowd.index(cur.turn.by) : -1;
    if (w >= 0 && this.crowd.isWalking(w)) { const t = this.crowd.target(w)!; relax(t); this.voice(w, t, cur!, null, sp!, at, ct, false); this.crowd.active.add(w); }
  }

  /** the lens, while the one being moved is in shot */
  private lens: THREE.Vector3 | null = null;
  /** Whether turning to `at` keeps their face where the lens can see it. People in shot stay open to it, as actors do: a
   *  glance at someone behind their shoulder would leave us looking at the back of a head */
  private open(i: number, at: THREE.Vector3) {
    if (!this.lens) return true;
    const d = this.crowd.yawTo(i, this.lens) - reach(this.crowd.yawTo(i, at));
    return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) < 1;
  }
  /** Where the one who says this has their face for most of it, from how they're sat (radians): on whoever they answer.
   *  Null: nobody in particular. */
  toward(p: Plan) { const h = p.S >= 0 ? this.headOf(p, this.hTmp) : null; return h ? reach(this.crowd.yawTo(p.S, h)) : null; }

  /** Turned to a point: the shoulders `body` of the way, the head the rest */
  private look(i: number, t: Expr, at: THREE.Vector3, body: number) {
    const total = this.crowd.yawTo(i, at);
    t.turn = clamp(total * body, -0.85, 0.85); t.yaw = total - t.turn;
    t.nod += this.crowd.pitchTo(i, at);
  }

  /** Whoever has the floor: who they face, how they hold themselves, their hands. How far their eyes are off whoever
   *  they're talking to. */
  private speak(i: number, t: Expr, plan: Plan, live: Line, sp: Speech, at: number, ct: number, to: THREE.Vector3 | null): number {
    const em = FACE[plan.E] ?? FACE.mundane, clipNo = live.side.clips.indexOf(live.clip), side = this.lead(i), ph = Math.max(0, phraseAt(sp, ct + 0.16)), phrase = sp.phrases[ph];
    const id = (live.turn.id % 9973) + clipNo * 31, roll = (salt: number, n = ph) => dice(id + n * 7.7 + salt), first = clipNo === 0 && ph === 0, last = clipNo === live.side.clips.length - 1 && ph >= sp.phrases.length - 1;
    // a long answer is for the whole table: now and then a phrase goes to someone else here (all of it does, when turning to
    // the one they answer would leave us with the back of their head)
    let h = to && this.open(i, to) ? to : null;
    if (!first && !last && roll(1) < 0.24) for (let n = 0, m = this.spot.seats.length, o = Math.floor(roll(2) * m); n < m; n++) { const j = this.ix(this.spot.seats[(o + n) % m].name); if (j >= 0 && j !== i && j !== plan.A && this.open(i, this.crowd.headPos(j, this.hTmp))) { h = this.hTmp; break; } }
    t.nod = 0;
    if (h) this.look(i, t, h, 0.55); else { const total = Math.sin(at * 0.35 + i) * 0.45; t.turn = total * 0.55; t.yaw = total - t.turn; }
    const alive = at > plan.start - 0.1 && at < plan.end ? 1 : 0;
    t.lean = (em.lean ?? 0.12) + (plan.stand ? 0.2 : 0) + alive * (roll(3) - 0.5) * 0.12; t.tilt += alive * (roll(4) - 0.5) * 0.34;
    if (plan.stand) this.rise(i, t, (at - (plan.start - RISE_LEAD)) / 0.85);
    // the breath before the first word: shoulders up, lips apart, a look
    if (at < plan.start) { const w = smooth01((at - plan.start + 0.45) / 0.3); t.shrug = 0.45 * w; t.open = 0.14 * w; t.brow = 0.18 * w; t.lean += 0.06; this.wear(t, em, 0.5); return 0; }
    if (at >= plan.end) this.wear(t, em, 0.6);
    // the head lands on what's stressed, and says no along with a no
    t.nod += BEATS[0] * (0.24 + plan.I * 0.3); t.lean += BEATS[0] * 0.05;
    if ((plan.ST === 'disagree' || plan.ST === 'correct') && roll(5) < 0.4) t.yaw += Math.sin(at * 8.5) * 0.09;
    // hands: the turn's own gesture first, then one a phrase or so, as much as the feeling moves them; each stressed
    // syllable is a stroke of it
    const gk = (at - plan.start - 0.2) / plan.gestureLen, stroke = BEATS[2] * (0.85 + plan.I * 0.6);
    if (plan.gesture && gk >= 0 && gk <= 1 && (!plan.stand || t.stand > 0.6)) act(plan.gesture, t, gk, t.yaw, side, stroke);
    else if (plan.C.includes('list') && clipNo >= 0 && ct < 0.9) hand(t, clipNo % 2 ? side : -side, TALK.count[0], 1, stroke);
    else if (phrase && at < plan.end - 0.15 && t.holdL + t.holdR === 0) {
      const [often, ...kinds] = REPERTOIRE[plan.E] ?? REPERTOIRE.mundane, n = ph >> 1;
      if (roll(6) < often && phrase.e - phrase.s > 0.35) {
        const g = TALK[kinds[Math.floor(roll(7, n) * kinds.length)]] as readonly Reach[], s = roll(8, n) < 0.78 ? side : -side;
        hand(t, s, g[0], 1, stroke);
        if (g[1]) hand(t, -s, g[1], 1, stroke);
      }
    }
    if (plan.E === 'sad') { t.lean -= 0.2; t.nod += 0.22; t.lid = Math.min(t.lid, 0.8); }                // slumped
    // people look away to think, as a phrase starts, and back at whoever it's for as it ends
    const from = phrase ? ct - phrase.s : 1, shy = plan.E === 'contemplative' || plan.E === 'nervous' ? 0.6 : plan.E === 'angry' ? 0.05 : 0.28;
    return !last && from > -0.15 && from < 0.75 && roll(9) < shy ? (roll(10) < 0.5 ? 0.6 : -0.6) * (1 - smooth01((from - 0.45) / 0.3)) : 0;
  }

  /** a feeling, on a face, as much as `w` */
  private wear(t: Expr, em: Partial<Expr>, w: number) {
    t.brow += (em.brow ?? 0) * w; t.browIn = (em.browIn ?? 0) * w; t.browAsym = (em.browAsym ?? 0) * w; t.smileAsym = (em.smileAsym ?? 0) * w;
    t.lidTilt = (em.lidTilt ?? 0) * w; t.low = (em.low ?? 0) * w; t.blush = (em.blush ?? 0) * w; t.flush = (em.flush ?? 0) * w;
    t.smile += ((em.smile ?? 0.15) - t.smile) * w; t.lid += ((em.lid ?? 1) - t.lid) * w;
  }

  private lips(t: Expr, sp: Speech, ct: number) {
    mouth(sp, ct, LIPS_AT);
    t.open = LIPS_AT[0]; t.wide = LIPS_AT[1] + Math.max(0, t.smile) * 0.25; t.press = LIPS_AT[2]; t.bite = LIPS_AT[3]; t.jaw = t.open * 0.9;
    t.shut = Math.max(t.shut, shut(sp, ct));
  }

  /** Whoever's voice it is: the mouth, and the face round it. (A quoted line is said by whoever is quoted.) */
  private voice(i: number, t: Expr, cur: Line, plan: Plan | null, sp: Speech, at: number, ct: number, performing: boolean) {
    const em = FACE[tone(cur.side).E] ?? FACE.mundane, flip = this.crowd.seed(i, 5) > 0.5 ? 1 : -1;
    this.wear(t, em, 1); this.lips(t, sp, ct);
    const open = t.open;
    t.blinkRate = em.blinkRate ?? -0.95;                 // (they blink in the breaths: say.ts)
    t.brow += BEATS[1] * (0.28 + (plan?.I ?? 0.4) * 0.3);
    t.flush *= 0.5 + (plan?.I ?? 0.5) * 0.7;
    // teeth on loud syllables: a grin when pleased, a snarl when angry
    t.teeth = (em.teeth ?? 0) * smooth01(open * 2.2); t.happy = (em.happy ?? 0) * smooth01(open * 2);
    if (!performing && plan) { const h = plan.S >= 0 ? this.crowd.headPos(plan.S, this.hTmp) : null; if (h) { t.nod = BEATS[0] * 0.3; this.look(i, t, h, 0.4); } }   // a quoted line, said to its quoter
    if (!plan) return;
    const last = cur.side.clips[cur.side.clips.length - 1] === cur.clip;
    // sarcasm: a smirk and one doubting brow; a question rises at its end; a joke breaks into a grin
    if (plan.C.includes('sarcasm')) { t.smileAsym = 0.75 * flip; t.browAsym = 0.65 * flip; t.smile = Math.max(t.smile, 0.25); }
    // a comeback: eyes narrowed, a half smile that isn't friendly, leaning in at the one they're answering
    if (plan.ST === 'retort') { t.lidTilt = Math.max(t.lidTilt, 0.55); t.lid = Math.min(t.lid, 0.88); t.smileAsym = 0.6 * flip; t.smile = Math.max(t.smile, 0.12); t.browIn = Math.min(t.browIn, -0.45); t.lean += 0.14; }
    if ((plan.ST === 'question' || plan.C.includes('question')) && last && at > cur.end - 1.3) { t.brow += 0.45; t.browAsym += 0.25 * flip; t.tilt += 0.22 * flip; t.lean += 0.08; }
    if (plan.E === 'angry' && open > 0.5) t.teeth = Math.max(t.teeth, 0.85);
    // happy and excited people bounce a little on their loud syllables (seen from across the room, like a stand-up)
    if ((plan.E === 'excited' || plan.E === 'joyful') && BEATS[0] > 0.4) t.bounce = 0.3 + 0.4 * plan.I;
    if (plan.laughEnd && plan.whole && at > plan.end - 1.1) this.laugh(i, t, at, true);
  }

  /** Laughing: shoulders going, eyes shut into arcs, the mouth open on every "ha"; some throw their heads back */
  private laugh(i: number, t: Expr, at: number, own = false) {
    const k = this.crowd.seed(i, 17);
    t.bounce = 1; t.smile = 1; t.happy = 1; t.teeth = 0.9; t.blush = 0.5; t.brow = Math.max(t.brow, 0.3);
    t.open = Math.max(t.open, 0.28 + 0.24 * Math.abs(Math.sin(at * 13 + k * 6))); t.jaw = t.open;
    t.nod += k < 0.4 ? -0.5 : 0.25; t.lean += k < 0.4 ? -0.18 : 0.12;
    if (!own && k > 0.78) hand(t, this.lead(i), LIPS, 1);                    // a hand over the mouth
    else if (!own && k > 0.6) hand(t, this.lead(i), TALK.pat[0], 1, Math.abs(Math.sin(at * 8)));   // slapping the table
  }

  /** Whoever is listening: what's being said shows on them, and whom it's said to shows it most. */
  private listen(i: number, t: Expr, plan: Plan | null, inTurn: boolean, at: number, upcoming: Map<number, string>, to: THREE.Vector3 | null) {
    const flip = this.crowd.seed(i, 5) > 0.5 ? 1 : -1, coming = upcoming.get(i);
    if (plan && inTurn) {
      const { ST, E, I, C } = plan, k = at - plan.start, mine = i === plan.A;
      const strong = I >= 0.6, pushback = ST === 'disagree' || ST === 'correct' || ST === 'retort' || E === 'angry';
      // they nod in the breaths: more when they agree with it, hardly at all when it's aimed at them
      const u = at - this.breath - 0.06 - 0.32 * this.crowd.seed(i, 31), r = dice(this.breaths * 3.1 + i * 5.7);
      if (u > 0 && u < 1 && r < (pushback ? (mine ? 0.05 : 0.22) : ST === 'agree' || ST === 'praise' ? 0.8 : 0.45)) {
        const n = r * 7 % 1 < 0.4 ? 2 : 1, len = 0.42 * n;
        if (u < len) t.nod += 0.42 * Math.sin((2 * Math.PI * u) / 0.42) * (1 - 0.3 * u);
      }
      // eyes drift to whoever it's being said to, and all of them go there when it stings
      if (to && !mine && ((ST === 'retort' && k > 0.5 && k < 1.9) || dice(Math.floor(at * 0.4 + i * 0.61) + i * 11) < 0.14) && this.open(i, to)) { t.nod = 0; this.look(i, t, to, 0.2); }
      if (ST === 'retort' && k > 0.4) {
        // a comeback lands: its target is stung; everyone else goes "oooh" (brows up, a half smile, back in their seats)
        if (mine) { t.brow = -0.1; t.browIn = -0.75; t.lidTilt = 0.5; t.flush = 0.35; t.smile = -0.25; t.press = 0.6; t.lean = -0.18; }
        else { t.brow = 0.55; t.lid = 1.16; t.smile = 0.22; t.smileAsym = this.crowd.seed(i, 6) > 0.5 ? 0.35 : -0.35; t.lean = -0.14; if (k < 1.5) { t.open = 0.2; t.wide = -0.7; } }
      } else if (mine) {
        if (pushback && E === 'angry' && strong) { t.brow = 0.55; t.browIn = 0.35; t.lid = 1.22; t.lean = -0.3; t.smile = -0.1; t.flush = 0.2; }     // taken aback
        else if (pushback) { t.brow = -0.15; t.browIn = -0.6; t.lidTilt = 0.3; t.smile = -0.15; t.smileAsym = -0.2; t.press = 0.4; t.lean = -0.12; if (ST === 'correct' || I < 0.45) act('cross', t, 0.5, 0, this.lead(i)); }
        else if (ST === 'agree' || ST === 'praise') { t.smile = 0.65; t.happy = 0.25; t.low = 0.3; t.blush = 0.25; }
        else if (ST === 'question' || C.includes('question')) {
          t.tilt += 0.3 * flip; t.brow = 0.25;
          const w = smooth01((at - (plan.end - 1.6)) / 0.45);                        // the question lands: they start thinking
          if (w > 0) { hand(t, this.lead(i), CHIN, w); t.nod += 0.1 * w; }
        }
      } else if (E === 'angry' && strong) { t.brow = 0.45; t.browIn = 0.3; t.lid = 1.15; t.lean = -0.2; }                // whoa
      else if (ST === 'joke' || E === 'joyful') { t.smile = 0.6; t.low = 0.3; t.happy = this.crowd.seed(i, 9) < 0.5 ? 0.3 : 0; }
      else if (E === 'sad' || E === 'tender') { t.browIn = 0.5; t.smile = E === 'tender' ? 0.3 : -0.05; t.tilt += 0.12; }   // sympathy
      else if (ST === 'question') { t.tilt += 0.16 * flip; t.browAsym = this.crowd.seed(i, 4) > 0.5 ? 0.3 : -0.3; }
      else if (strong || C.includes('story')) { t.lean = 0.24; t.brow = Math.max(t.brow, 0.12); }                    // leaning in
      // an insult lands: the table gasps (a hand to the mouth, some of them); its target goes stony
      if (C.includes('insult') && k > 0.6 && k < 2.6) {
        const w = smooth01((k - 0.6) / 0.25) * (1 - smooth01((k - 2.2) / 0.4));
        if (mine) { t.brow = -0.2 * w; t.browIn = -0.9 * w; t.lidTilt = 0.6 * w; t.flush = 0.4 * w; t.smile = -0.35 * w; t.lid = 1 - 0.1 * w; t.press = 0.7 * w; }
        else { t.brow = Math.max(t.brow, 0.85 * w); t.open = 0.32 * w; t.jaw = 0.3 * w; t.wide = -0.6 * w; t.lean = -0.25 * w; t.lid = 1 + 0.25 * w; if (this.crowd.seed(i, 18) < 0.3) hand(t, this.lead(i), LIPS, w); }
      }
      // praise: the one praised lights up, a hand to the chest
      if ((ST === 'praise' || C.includes('praise')) && mine && k > 0.4) { t.smile = 0.85; t.blush = 0.6; t.happy = 0.45; t.nod += 0.12; if (k < 3.2) hand(t, this.lead(i), TALK.heart[0], 1); }
      if (plan.laughEnd && plan.whole && at > plan.end - 1.1 && this.crowd.seed(i, 7) < 0.65) this.laugh(i, t, at);
      // it's their turn next: a breath in, a little forward, a look that says so
      else if (coming !== undefined && plan.end - at < 1.1) { t.lean += 0.14; t.brow = Math.max(t.brow, 0.2); t.open = Math.max(t.open, 0.1); t.shrug = 0.25; }
    }
    if ((coming === 'disagree' || coming === 'correct') && t.brow >= 0 && i !== plan?.A) {
      // foreshadowing: whoever is about to push back already doubts it, one brow up, the mouth pulled aside
      t.browAsym = 0.55 * flip; t.browIn = -0.3; t.lid = 0.85; t.smileAsym = -0.2 * flip;
      if (Math.sin(at * 0.8 + i * 2.1) > 0.9) t.yaw += Math.sin(at * 10) * 0.16;                      // a small head shake
    }
  }

  /** Chairs follow whoever stands up out of them. */
  chairs() {
    for (const seat of this.spot.seats ?? []) {
      if (seat.chair === undefined) continue;
      const i = this.ix(seat.name), k = i >= 0 ? this.crowd.people[i].expr.stand : 0;
      const last = this.chairK.get(seat.chair) ?? 0;
      if (Math.abs(k - last) < 0.004) continue;
      this.chairK.set(seat.chair, k);
      this.pushChair(seat.chair, k);
    }
  }
}
