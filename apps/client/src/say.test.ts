import { test } from 'node:test';
import assert from 'node:assert/strict';
import { speech, mouth, pulse, shut, wordAt, phraseAt, loud, type Said } from './say.ts';

// what the runner sent for this line (Kokoro's own timings)
const SAY = '_9m2ˈ3e2ɪ5b5i3ː2 3ð2ə3 5b2ˈ5ʌ5b5ə5l5 5p5ˈ8ɒ7p8s5,2 5m3ˈ2e3ɪ5b5i2ː3 2ɪ3t2 5d3ˈ5ʌ5z7ə5n8tA.5_6 5ɪ5z2 3ð2ˌ5a5t3ə5 5p5ɹ2ˈ5ɒ5b5l8ə5m7?5 8n5ˈAəAʊO';
const TEXT = "Maybe the bubble pops, maybe it doesn't. Is that a problem? No!";
const D = 3.49;
const clip = (o: Partial<Said> = {}): Said => ({ t: TEXT, d: D, env: Array.from({ length: Math.floor(D * 30) }, (_, i) => 150 + Math.round(60 * Math.sin(i / 2))), say: SAY, ...o });
const out = new Float64Array(4), at = (c: Said, t: number) => [...mouth(speech(c), t, out)];

test('the sounds fill the clip, in order, with no gaps running backwards', () => {
  const sp = speech(clip());
  assert.ok(sp.timed && sp.s.length > 40);
  for (let i = 0; i < sp.s.length; i++) { assert.ok(sp.e[i] >= sp.s[i]); if (i) assert.ok(sp.s[i] >= sp.s[i - 1]); }
  assert.ok(Math.abs(sp.e[sp.e.length - 1] - D) < 0.02, String(sp.e[sp.e.length - 1]));
});

test('lips meet on every m, b and p, and never on an open vowel', () => {
  const c = clip(), sp = speech(c);
  let closed = 0, open = 0, t = 0;
  for (let k = 0; k < SAY.length; k += 2) {
    const n = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_'.indexOf(SAY[k + 1]) / 100, mid = t + n / 2;
    if ('mbp'.includes(SAY[k])) { const best = Math.min(...[-0.05, -0.03, -0.01, 0.01].map((d) => mouth(sp, mid + d, out)[0])); assert.ok(best < 0.04, `${SAY[k]} at ${mid.toFixed(2)}: ${best}`); closed++; }
    if ('ʌɒ'.includes(SAY[k])) { const best = Math.max(...[-0.05, -0.02, 0, 0.02].map((d) => mouth(sp, mid + d, out)[0])); assert.ok(best > 0.18, `${SAY[k]} at ${mid.toFixed(2)}: ${best}`); open++; }
    t += n;
  }
  assert.ok(closed === 11 && open === 4, `${closed} closed, ${open} open`);
});

test('vowels shape it: wide for ee, round for oh, the lip under the teeth for v', () => {
  const say = (sound: string) => clip({ t: 'x', d: 1, say: `_Uə5${sound}U_U`, env: new Array(30).fill(200) });
  assert.ok(at(say('i'), 0.5)[1] > 0.6);
  assert.ok(at(say('o'), 0.5)[1] < -0.5);
  assert.ok(at(say('v'), 0.5)[3] > 0.8);
  assert.ok(at(say('θ'), 0.5)[3] < -0.5);
  assert.ok(at(say('ɑ'), 0.5)[0] > 2 * at(say('i'), 0.5)[0]);
});

test('a mouth never jumps: 60 looks a second are close to each other', () => {
  const sp = speech(clip()), prev = new Float64Array(4);
  let worst = 0;
  for (let t = 0; t < D; t += 1 / 60) { mouth(sp, t, out); if (t > 0) for (let k = 0; k < 4; k++) worst = Math.max(worst, Math.abs(out[k] - prev[k])); prev.set(out); }
  assert.ok(worst < 0.62 && worst > 0.05, String(worst));
});

test('every word of the caption gets its time, when it is said', () => {
  const sp = speech(clip());
  assert.deepEqual(sp.words.slice(0, 5), ['Maybe', 'the', 'bubble', 'pops,', 'maybe']);
  assert.equal(sp.at.length, sp.words.length);
  for (let i = 1; i < sp.at.length; i++) assert.ok(sp.at[i] > sp.at[i - 1], `${sp.words[i]} ${sp.at[i]}`);
  assert.equal(wordAt(sp, 0), -1);
  assert.equal(sp.words[wordAt(sp, sp.at[11] + 0.05)], 'No!');
  assert.ok(Math.abs(sp.at[4] - 1.16) < 0.02, `the second maybe starts after the comma: ${sp.at[4]}`);
});

test('what is said is not always what is written: a clause that does not pair up shares its time', () => {
  // "12%" is said as two words; the clause after it still starts on time
  const c = clip({ t: '12% off, now', d: 1.9, say: 'tAwAɛAlAvA ApAəAɹA AˈAɔAfA,A AnAˈAaAʊA' }), sp = speech(c);
  assert.equal(sp.at[0], 0);
  assert.ok(sp.at[1] > 0.2 && sp.at[1] < 1, String(sp.at[1]));
  assert.ok(Math.abs(sp.at[2] - 1.5) < 0.02, String(sp.at[2]));
});

test('beats land on the stressed syllables, the loudest counts most, and two close together do not both shout', () => {
  const sp = speech(clip());
  assert.ok(sp.beats.length >= 4 && sp.beats.length <= 8, String(sp.beats.length));
  assert.equal(Math.max(...sp.beats.map((b) => b.a)), 1);
  const p = new Float64Array(3), strong = sp.beats.find((b) => b.a === 1)!;
  assert.ok(pulse(sp, strong.t + 0.1, p)[0] > 0.6 && p[1] > 0.6 && p[2] > 0.5);
  assert.ok(pulse(sp, strong.t - 0.1, p)[2] < 0, 'the hand comes up before it comes down');
  for (let i = 1; i < sp.beats.length; i++) if (sp.beats[i].t - sp.beats[i - 1].t < 0.4) assert.ok(Math.min(sp.beats[i].a, sp.beats[i - 1].a) < 0.45);
});

test('eyes shut at the breaks, over a second apart, and open again', () => {
  const sp = speech(clip());
  assert.ok(sp.blinks.length >= 1 && sp.blinks.length <= 3, String(sp.blinks));
  for (const b of sp.blinks) { assert.ok(shut(sp, b + 0.085) === 1); assert.equal(shut(sp, b + 0.3), 0); }
  for (let i = 1; i < sp.blinks.length; i++) assert.ok(sp.blinks[i] - sp.blinks[i - 1] > 1.1);
  const long = speech(clip({ t: Array(60).fill('word').join(' '), d: 14, say: Array(60).fill('wAˈAɜAdA 1').join(''), env: new Array(420).fill(180) }));
  assert.ok(long.blinks.length >= 2 && long.blinks.length <= 6, `someone who never pauses still blinks: ${long.blinks.length}`);
});

test('phrases are what is said between two breaths', () => {
  const sp = speech(clip());
  assert.ok(sp.phrases.length >= 2, JSON.stringify(sp.phrases));
  assert.equal(phraseAt(sp, 0.5), 0);
  assert.equal(phraseAt(sp, D), sp.phrases.length - 1);
});

test('a clip from before the voice kept its timings still talks, blinks and nods', () => {
  const env = Array.from({ length: 180 }, (_, i) => (i > 70 && i < 82 ? 5 : 120 + Math.round(110 * Math.abs(Math.sin(i / 4))))), c = clip({ say: undefined, d: 6, env }), sp = speech(c);
  assert.ok(!sp.timed && sp.beats.length > 5 && sp.pauses.length === 1 && sp.phrases.length === 2 && sp.blinks.length >= 1);
  assert.ok(at(c, 2.6)[0] < 0.05 && Math.max(...[0.1, 0.2, 0.3, 0.4].map((t) => at(c, t)[0])) > 0.4);
  assert.equal(sp.at[0], 0); assert.ok(sp.at[sp.at.length - 1] < 6);
  assert.ok(loud(c, 100) === 0);
});

test('nonsense from the wire never breaks a face', () => {
  for (const say of ['', 'x', '🙂🙂', 'mm', '((((', 'm', '_'.repeat(999)]) {
    const c = clip({ say }), sp = speech(c);
    for (let t = -1; t < 5; t += 0.21) for (const v of mouth(sp, t, out)) assert.ok(Number.isFinite(v), `${say} ${t}`);
    assert.equal(sp.at.length, sp.words.length);
  }
  const none = speech({ t: '', d: 0, env: [] });
  assert.equal(none.words.length, 0); assert.ok(Number.isFinite(mouth(none, 0, out)[0]));
});
