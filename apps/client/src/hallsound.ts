// The hall, heard: a crowd's murmur under everything, more of it the more people are in the room; people talking at the
// tables near you (made of this floor's own voices: roomtone.ts), hushed while someone is being listened to; a laugh going
// round when a joke lands; a mug put down somewhere; steps on the boards. All of it comes from clips already here and one
// small file of recordings (tools/roomsounds.py), fetched the first time anyone walks onto a floor.
import type { AudioEngine } from './audio.ts';
import { seamless, walla } from './roomtone.ts';
import { Shared } from './util.ts';
const kitUrl = new URL('./assets/room.ogg', import.meta.url).href;

type V3 = { x: number; y: number; z: number };

/** where each recording is in room.ogg: [start, length], s (tools/roomsounds.py prints them) */
const KIT = {
  laugh: [[0.05, 1.7], [1.87, 2.65], [4.64, 2.4]],
  step: [[7.16, 0.282], [7.562, 0.282], [7.964, 0.282], [8.366, 0.282], [8.768, 0.282]],
  mug: [[9.17, 0.392]],
  crowd: [[9.762, 13]],
} as const;

/** the tables' loops: how long (s; two lengths, so they never come round together), and how many talk at once */
const LOOPS = [9.5, 11.3], TALKERS = 6;
/** clips needed for table talk nobody can follow, and for a richer mix of it later */
const FEW = 5, PLENTY = 11;
/** how clear a table across the hall is, and one you've walked up to (Hz) */
const AFAR = 2200, CLOSE = 4200;

/** something that goes on under the voices: the crowd, or a table's talk */
interface Bed { gain: GainNode; lp: BiquadFilterNode; pan: PannerNode | null; src: AudioBufferSourceNode; level: number; hz: number }

/** What the room is like right now (main.ts, every frame) */
export interface HallNow {
  /** how many people are in it */
  people: number;
  /** the tables talking, the liveliest first (not the one you're hearing) */
  tables: readonly number[];
  /** a table you've walked up to that nobody is speaking at for you (-1: none): leaning in, you hear more of it */
  near: number;
  /** someone is being listened to */
  speaking: boolean;
  seated: boolean;
}

export class HallSound {
  private on = false;
  /** a hall we've come into whose echo isn't made yet (there may be no sound to make it for: nobody has tapped) */
  private due: [R: number, h: number] | null = null;
  private asked = false;
  private kit: AudioBuffer | null = null;
  /** everyone (no place of their own: they come back off the walls), and two tables' talk */
  private crowd: Bed | null = null;
  private talk: Bed[] = [];
  private posts = new Shared(2);
  private made = 0;
  private making = false;
  private next = 0;
  private hushed = -1;
  private mugAt = Infinity;
  private last = { step: -1, laugh: -1 };

  /** `at`: where table k is, at the height people talk */
  constructor(private audio: AudioEngine, private at: (k: number) => V3 | null) {}

  /** Onto a floor: its echo, its crowd, and (once its voices have been heard) its tables. */
  enter(R: number, h: number) {
    this.on = true; this.made = 0; this.audio.heard.length = 0; this.mugAt = Infinity; this.due = [R, h];
  }
  /** Off it: everyone's talk goes with the room. */
  leave() {
    if (!this.on) return;
    this.on = false; this.due = null; this.posts.clear();
    for (const b of [this.crowd, ...this.talk]) this.fade(b, 0.35);
    this.crowd = null; this.talk = [];
  }

  update(now: number, dt: number, o: HallNow) {
    const ctx = this.audio.ctx;
    if (!this.on || !ctx || this.audio.virtual) return;
    if (this.due) { this.audio.hall(...this.due); this.due = null; }
    if (!this.asked) { this.asked = true; this.audio.effect(kitUrl).then((b) => { this.kit = b; }, () => { /* (a hall without its crowd, laughs and mugs) */ }); }
    if (this.kit && !this.crowd) { const [from, len] = KIT.crowd[0]; this.crowd = this.bed(this.kit, 3000, null, from, len); this.next = 0; }
    const heard = this.audio.heard;
    if (!this.making && heard.length >= FEW && (this.made < FEW || (this.made < PLENTY && heard.length >= PLENTY))) this.make(heard.slice());
    const want = o.near >= 0 ? [o.near, ...o.tables.filter((k) => k !== o.near)] : o.tables;
    this.posts.update(want, dt * 1.6, (i, k) => { const p = this.at(k); if (p) this.move(this.talk[i], p); });
    if (now < this.next) return;
    this.next = now + 0.12;
    // as many as are here; under someone who's being listened to, and up a little in the gaps; nearly gone at a hush
    const full = Math.sqrt(Math.max(0, Math.min(1, (o.people - 3) / 60))), calm = (o.speaking ? 0.62 : 1) * (o.seated ? 0.6 : 1) * (now < this.hushed ? 0.22 : 1);
    if (this.crowd) this.set(this.crowd, full * calm * 0.19, 3000);
    this.talk.forEach((b, i) => {
      const near = o.near >= 0 && this.posts.at[i] === o.near;
      this.set(b, this.posts.up[i] * calm * (near ? 0.42 : 0.07 + 0.1 * full), near ? CLOSE : AFAR);
    });
    // someone puts a mug down, now and then
    if (this.mugAt === Infinity) this.mugAt = now + 4 + Math.random() * 6;
    if (now > this.mugAt && o.tables.length) {
      this.mugAt = now + 6 + (Math.random() * 16) / (0.4 + full);
      const p = this.at(o.tables[Math.floor(Math.random() * o.tables.length)]);
      if (p) this.play('mug', p, 0.4 + Math.random() * 0.2, 5000);
    }
  }

  /** A joke lands at p: whoever is round it laughs, and someone a little further off a moment after. */
  laugh(p: V3, amp = 1) {
    this.play('laugh', p, 0.34 * amp, 3600, 0.15);
    if (Math.random() < 0.6) this.play('laugh', { x: p.x * 0.7, y: p.y, z: p.z * 0.7 }, 0.12 * amp, 1500, 0.37);
  }
  /** Something was said that stops the talk round it. */
  hush(now: number, secs = 1.8) { this.hushed = Math.max(this.hushed, now + secs); this.next = 0; }
  /** Your own foot on the boards (under you, so nowhere in particular); `hard`: 0 strolling, 1 hurrying. (Measured: about
   *  6 dB over the murmur of thirty people, 14 under a voice. At half that it was there and nobody could have heard it.) */
  step(hard = 0) { this.play('step', null, 0.11 + 0.07 * hard, 1500 + 900 * hard); }
  /** Someone else's, over there */
  stepAt(p: V3) { this.play('step', p, 0.24, 2600); }

  private play(what: 'laugh' | 'step' | 'mug', p: V3 | null, gain: number, hz: number, after = 0) {
    const ctx = this.audio.ctx, buf = this.kit;
    if (!ctx || !buf || !this.on || this.audio.virtual || ctx.state !== 'running') return;
    const parts = KIT[what], was = what === 'mug' ? -1 : this.last[what];
    let k = Math.floor(Math.random() * parts.length);
    if (parts.length > 1 && k === was) k = (k + 1) % parts.length;
    if (what !== 'mug') this.last[what] = k;
    const [from, len] = parts[k], src = ctx.createBufferSource(), g = ctx.createGain(), lp = ctx.createBiquadFilter();
    src.buffer = buf; src.playbackRate.value = 0.94 + Math.random() * 0.12;
    lp.type = 'lowpass'; lp.frequency.value = hz; g.gain.value = gain;
    src.connect(lp).connect(g);
    g.connect(p ? this.place(p) : this.audio.dry); g.connect(this.audio.wet);
    src.start(ctx.currentTime + after, from, len);
  }

  /** somewhere in the room (plain panning: it's only the voices you listen to that get the full treatment) */
  private place(p: V3) {
    const pan = this.audio.ctx!.createPanner();
    pan.panningModel = 'equalpower'; pan.refDistance = 2.5; pan.rolloffFactor = 1;
    pan.positionX.value = p.x; pan.positionY.value = p.y; pan.positionZ.value = p.z;
    pan.connect(this.audio.dry);
    return pan;
  }
  private move(b: Bed | undefined, p: V3) { if (b?.pan) { b.pan.positionX.value = p.x; b.pan.positionY.value = p.y; b.pan.positionZ.value = p.z; } }
  private set(b: Bed, level: number, hz: number) {
    const t = this.audio.ctx!.currentTime;
    if (Math.abs(level - b.level) > 0.004) { b.gain.gain.setTargetAtTime(level, t, 0.18); b.level = level; }
    if (hz !== b.hz) { b.lp.frequency.setTargetAtTime(hz, t, 0.4); b.hz = hz; }
  }
  private fade(b: Bed | null, over: number) {
    if (!b) return;
    const t = this.audio.ctx!.currentTime;
    b.gain.gain.setTargetAtTime(0, t, over); b.src.stop(t + over * 6);
  }
  /** Something going round and round, silent until it's given a level: `from` s into the buffer, `len` s long. */
  private bed(buf: AudioBuffer, hz: number, p: V3 | null, from = 0, len = buf.duration): Bed {
    const ctx = this.audio.ctx!, src = ctx.createBufferSource(), lp = ctx.createBiquadFilter(), gain = ctx.createGain();
    src.buffer = buf; src.loop = true; src.loopStart = from; src.loopEnd = from + len;
    lp.type = 'lowpass'; lp.frequency.value = hz; lp.Q.value = 0.4; gain.gain.value = 0;
    src.connect(lp).connect(gain);
    const pan = p ? this.place(p) : null;
    gain.connect(pan ?? this.audio.dry); gain.connect(this.audio.wet);
    src.start(ctx.currentTime, from + Math.random() * len);
    return { gain, lp, pan, src, level: 0, hz };
  }

  /** Table talk, mixed from these clips off to the side (an offline context: none of it on the page's own thread). */
  private make(clips: AudioBuffer[]) {
    const ctx = this.audio.ctx!, rate = ctx.sampleRate, extra = 1.5;
    this.making = true;
    Promise.all(LOOPS.map(async (secs) => {
      const off = new OfflineAudioContext(1, Math.ceil((secs + extra) * rate), rate), hp = off.createBiquadFilter(), lp = off.createBiquadFilter();
      // (no chest in it: a lot of low voices at once is a rumble, not people)
      hp.type = 'highpass'; hp.frequency.value = 280; lp.type = 'lowpass'; lp.frequency.value = 4000; lp.Q.value = 0.4;
      hp.connect(lp).connect(off.destination);
      for (const s of walla(clips.map((c) => c.duration), secs + extra, TALKERS)) {
        const src = off.createBufferSource(), g = off.createGain(), at = Math.max(0, s.at), skip = (at - s.at) * s.rate, dur = s.dur - skip;
        if (dur < 0.15) continue;
        src.buffer = clips[s.k]; src.playbackRate.value = s.rate;
        const end = at + dur / s.rate;
        g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(s.gain, at + 0.06); g.gain.setValueAtTime(s.gain, Math.max(at + 0.06, end - 0.1)); g.gain.linearRampToValueAtTime(0, end);
        src.connect(g).connect(hp);
        src.start(at, s.from + skip, dur);
      }
      const x = (await off.startRendering()).getChannelData(0), n = Math.floor(secs * rate), loop = ctx.createBuffer(1, n, rate);
      loop.copyToChannel(seamless(x, n), 0);
      return loop;
    })).then((loops) => {
      this.made = clips.length;
      if (!this.on) return;
      for (const b of this.talk) this.fade(b, 0.5);      // (the new mix comes up as the old one goes)
      this.talk = loops.map((buf, i) => this.bed(buf, AFAR, (this.posts.at[i] >= 0 && this.at(this.posts.at[i])) || { x: 0, y: 0, z: 0 }));
      this.next = 0;
    }, () => { this.made = PLENTY; /* (a browser that won't mix offline goes without) */ }).finally(() => { this.making = false; });
  }

  /** (tests) what's playing under the voices */
  state() {
    const level = (b: Bed | null) => (b ? +b.level.toFixed(3) : null);
    return { on: this.on, kit: !!this.kit, crowd: level(this.crowd), made: this.made, talk: this.talk.map((b, i) => ({ table: this.posts.at[i], level: level(b), hz: b.hz })) };
  }
}
