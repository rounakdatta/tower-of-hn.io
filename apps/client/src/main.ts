// Tower of HN: Hacker News as a living tower.
import * as THREE from 'three/webgpu';
import { pass, screenUV, screenCoordinate, smoothstep, vec3, vec4, fract, dot, float, mix, uniform, lights } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { dof } from 'three/addons/tsl/display/DepthOfFieldNode.js';
import { LiveSync, type Floor, type Head, type Turn } from './sync.ts';
import { AudioEngine } from './audio.ts';
import { floorY, FLOOR_H, R, TOWER_TOP, windows } from './city.ts';
import { buildSky, buildCity, buildSnow, Tower, uTime, uBeacon, uDry, uNeon, uNeonOf, ROOM } from './world.ts';
import { TowerCam } from './towercam.ts';
import { Interior, uLift, type TableSpot } from './interior.ts';
import { Room } from './room.ts';
import { answered, tone, type Line as Spoken } from './performer.ts';
import { rises } from './pace.ts';
import { Mixer } from './mixer.ts';
import { WalkCam, EYE } from './walk.ts';
import { Minimap } from './minimap.ts';
import { MOOD, moodOf, tableMood, rowOf } from './mood.ts';
import { you, Replies } from './you.ts';
import type { Reply, ReplyTarget, Landed } from './reply.ts';
import { Crowd, lookOf, setTimeValue } from './people.ts';
import { Audience } from './audience.ts';
import { Stage } from './stage.ts';
import { lineOf, turnAt, stepFrom, parseT, formatT, type Line } from './timeline.ts';
import { Scrubber, lineModel } from './scrubber.ts';
import { Director } from './director.ts';
import { HallView, HALL_TABLES, LAMP_Y, TABLE_TOP, TALL_TOP } from './hallview.ts';
import { tableUnder } from './building.ts';
import { clearest, facesAway, hidden, past, reach, toSee, turnsTo, COMPANY } from './view.ts';
import { Portrait } from './portrait.ts';
import { Pacer, beatOf } from './pacer.ts';
import { fingersPress } from './press.ts';
import { PlaceCards } from './placecards.ts';
import { FloorMode } from './floormode.ts';
import { FloorVoice } from './floorvoice.ts';
import { HallSound } from './hallsound.ts';
import { floorModel, type FloorModel } from './floorline.ts';
import { tOf, uOf, latest, seatFrom, tableAt, countUpTo, grown, saidBy, saidAfter, sayIn, strandOf, type FloorClock, type Strand } from './floortime.ts';
import { clamp, count, esc, get, hash32, hn } from './util.ts';
import { sayer, type Face } from './caption.ts';
import { Find, type Choice } from './find.ts';
import { topOf, heatedOf, hot, lasts, forHow } from './sift.ts';
import { Heard } from './heard.ts';
import { DARK, Rig } from './rig.ts';
import { UI } from './ui.ts';

const params = new URLSearchParams(location.search);
// development: towerd on its own port next to Vite; production: towerd serves this page, so the same origin
const DATA = params.get('data') ?? (import.meta.env.DEV ? `http://${location.hostname || 'localhost'}:8787/live/` : '/live/');
const recording = params.has('record');
const autopilot = (params.has('auto') || recording) && !params.has('manual');   // ?record&manual: recordings on foot
let leanBack = autopilot;            // hands-free: floor to floor, table to table
// the display's own beat, taken while the page gets ready and there's nothing to draw (pacer.ts)
const beats: number[] = [];
let timed = recording;
if (!timed) requestAnimationFrame(function beat(t) { beats.push(t); if (!timed) requestAnimationFrame(beat); });

// ---------------------------------------------------------------- the picture, taken away
// A device can take the picture back: a phone short of memory, a tab left for an hour, a driver that fell over. three never gets
// it again, and the voices went on in the dark. So the page starts over, and its address brings back the floor, the table and
// the moment. Twice within five minutes, and it comes back as light as it gets; three times, and it waits to be asked
const lost = ((history.state?.lost ?? []) as number[]).filter((t) => Date.now() - t < 300_000), frail = lost.length > 1;
if (history.state?.lost) history.replaceState({ ...history.state, lost: undefined }, '');
const startOver = (after: number[]) => { history.replaceState({ ...history.state, lost: after }, ''); location.reload(); };
const says = document.querySelector('#splash p')!, way = document.getElementById('enter') as HTMLButtonElement;
const asked = async () => {
  says.textContent = 'This device keeps taking the picture away. It may be short of memory: closing other tabs can help, and so can waiting a minute.';
  way.textContent = 'Try again'; way.disabled = false;
  await new Promise((press) => way.addEventListener('click', press, { once: true }));
  way.textContent = 'Waking the tower…'; way.disabled = true;
};
if (lost.length > 2) await asked();
if (lost.length) says.textContent = 'This device took the picture away for a moment, so the page started over. Come back in: it goes on from where you were.';

// ---------------------------------------------------------------- renderer + post
const renderer = new THREE.WebGPURenderer({ antialias: true, alpha: false, forceWebGL: params.has('webgl') || frail });
const gone = renderer.onDeviceLost;
renderer.onDeviceLost = (info) => {
  gone.call(renderer, info);
  // (in a tab nobody's looking at, the voices have the floor until somebody does)
  const again = () => { if (!document.hidden) startOver([...lost, Date.now()]); };
  document.addEventListener('visibilitychange', again); again();
};
const DPR_CAP = Math.min(devicePixelRatio, recording ? 1 : frail ? 1.25 : 1.75);
let dpr = DPR_CAP;
renderer.setPixelRatio(dpr);
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
document.body.prepend(renderer.domElement);
try { await renderer.init(); } catch (e) {
  renderer.domElement.remove();                           // (Chrome paints a picture it refused white: grey words on grey)
  // (just after it's been taken away, a browser may not give one for a while: Chrome, for up to two minutes)
  if (lost.length) { await asked(); startOver(lost.slice(-2)); }
  // neither WebGPU nor WebGL2: say so on the door instead of leaving it waking forever
  else way.textContent = 'This browser can’t draw the tower: try a recent Chrome, Safari or Firefox';
  throw e;
}

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x0a0e1a, 0.0052);
const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.05, 2400);
const night = new THREE.HemisphereLight(0x7080b0, 0x1a120c, 0.5), moon = new THREE.DirectionalLight(0xc3d2ff, 0.7);
moon.position.set(-60, 90, -100);
scene.add(night, moon);
// cutscene lighting: a cool rim behind whoever the camera looks at, only while seated
const rim = new THREE.DirectionalLight(0x9ec4ff, 0);
scene.add(rim, rim.target);

const scenePass = pass(scene, camera);
const color = scenePass.getTextureNode('output');
const uGrain = uniform(0);
/** how much of the glow and the grain there is (0..1): none, on a machine that can't keep up with them */
const uGlow = uniform(1);
/** 0..1 while a table turns heated: the frame closes in and warms a touch */
const uTension = uniform(0);
const vignette = smoothstep(float(0.95).sub(uTension.mul(0.2)), 0.3, screenUV.sub(0.5).length()).mul(uTension.mul(0.2).add(0.42)).add(float(0.58).sub(uTension.mul(0.2)));
const warm = vec3(uTension.mul(0.05).add(1), float(1).sub(uTension.mul(0.015)), float(1).sub(uTension.mul(0.05)));
// (a hash that stays inside what a float can hold: one over the pixel's number ran out of digits past a few hundred rows,
// and the grain came out as streaks)
const g0 = fract(vec3(screenCoordinate.x, screenCoordinate.y, screenCoordinate.x).add(vec3(uGrain.mod(61).mul(7.3), uGrain.mod(53).mul(11.7), uGrain.mod(61).mul(7.3))).floor().mul(0.1031));
const g1 = g0.add(dot(g0, g0.yzx.add(33.33)));
const grain = fract(g1.x.add(g1.y).mul(g1.z)).sub(0.5).mul(uGlow.mul(0.013));
const uFocus = uniform(2), uBokeh = uniform(0);
/** shallow focus as a lens has it: this much either side of where it's focused is sharp (m), and it's gone this much further */
const uSharp = uniform(0.2), uFall = uniform(1);
/** how much of the soft picture is in it (0..1). What's far behind is drawn at half its sharpness however little the lens is
 *  open, stars and lit windows above all: soft in its last frame, crisp in the next, the whole city twinkled */
const uSoft = uniform(0);
const offFocus = scenePass.getViewZNode().negate().sub(uFocus), softZ = uFocus.add(offFocus.sign().mul(offFocus.abs().sub(uSharp).max(0))).negate();
const bloomed = bloom(color, 0.62, 0.45, 0.63), glows = bloomed as unknown as Record<'threshold' | 'smoothWidth', { value: number }>;
// (what glows, glows more the brighter it is, from the threshold to this far above it. With no such width, as it comes, the lift's
// light went from no glow at all, half way up, to all of it in the next frame)
glows.smoothWidth.value = 0.3;
const plainOut = color.add(bloomed).mul(vignette).mul(warm).add(grain);
const dofOut = mix(color, dof(color, softZ, uFocus, uFall, uBokeh), uSoft).add(bloomed).mul(vignette).mul(warm).add(grain);
/** lite: no bloom, no shallow focus (a phone whose GPU can't keep up even at 1x gets these back as frame rate) */
const liteOut = color.mul(vignette).mul(warm);
/** the finish on the picture. Each kind keeps its own pipeline: one whose output changed was built again, bloom and all, in
 *  the frame you sat down and the frame you got up */
const pipeline = (out: typeof plainOut) => new THREE.RenderPipeline(renderer, vec4(out.rgb, 1));   // (solid: the page showed through its corners)
const plain = pipeline(plainOut), film = pipeline(dofOut), bare = pipeline(liteOut);
let dofOn = false, lite = params.has('lite') || frail;
uGlow.value = lite ? 0 : 1;
/** shallow focus only at the table: film-like close-ups, no cost elsewhere. It comes and goes as a lens is opened and closed
 *  (`shallow`, 0..1), unless the picture cuts: from one frame to the next, everything behind the table went soft as you sat
 *  down at it, and sharp as you got up */
let shallow = 0, cutsDrawn = 0;
function setDof(on: boolean) { dofOn = on; }
function goLite(on: boolean) {
  if (lite === on) return;
  lite = on;
  console.info(on ? 'render: lite (no bloom, no depth of field)' : 'render: bloom and depth of field again');
}

buildSky(scene);
buildCity(scene);
const snow = buildSnow(scene);
const tower = new Tower(scene);
// (outdoors is lit by the night and the moon alone: the lamps of a hall don't reach the street, nor should a phone work out that they don't)
const outdoors = lights([night, moon]);
scene.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.MeshStandardNodeMaterial | undefined; if (m?.isMeshStandardNodeMaterial) m.lightsNode = outdoors; });
const interior = new Interior();
const crowd = new Crowd();
scene.add(interior.group, crowd.group);

const ui = new UI();
ui.bind(camera);
const audio = new AudioEngine();
audio.virtual = recording && !params.has('realaudio');   // ?realaudio: stepped frames, a real audio clock (to check the mix)
const sync = new LiveSync(DATA);
const rig = new Rig(camera);
const director = new Director(sync, audio, crowd, rig, ui);
director.pushChair = (c, k) => interior.pushChair(c, k);
// the room: one person per commenter, who walks between tables and in from the lift; every table near you talks
const room = new Room(crowd);
const mixer = new Mixer(sync, audio, crowd, room);
mixer.pushChair = (c, k) => interior.pushChair(c, k);
director.room = room; director.ambient = true;
// CROWD_V2 (head.play "crowd", or ?play=crowd): a room that fits any crowd: tables keep a few people at their front,
// everyone else stands in the audience (galleries above, if the floor needs them) and steps forward to speak
const roomAudience = new Audience();
const roomStage = new Stage(crowd, roomAudience, interior, room);
scene.add(roomAudience.group);
roomAudience.group.visible = false;                       // (drawn, and its shaders built, only once a room uses it)
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
if (reducedMotion) { roomAudience.u.motion.value = 0; crowd.calm = rig.still = true; }
roomStage.clock = () => clock;
// FLOOR_TIMELINE (head.play "floor", with "crowd"): the whole floor in one building, every table and every person on it,
// and one line for the floor's own clock: drag it and the whole room goes to that moment (floormode.ts)
const hallView = new HallView();
scene.add(hallView.group, hallView.glow);
const hallAudience = new Audience({ clip: hallView.uClip });
scene.add(hallAudience.group);
hallAudience.group.visible = false;
if (reducedMotion) hallAudience.u.motion.value = 0;
const hallStage = new Stage(crowd, hallAudience, interior, room);
hallStage.clock = () => clock;
const floorMode = new FloorMode(hallView, hallAudience);
floorMode.ripple = !reducedMotion;
// names on the tables, in front of whoever sits there (a phone's picture is small: so is their canvas)
const cards = new PlaceCards(hallView, matchMedia('(hover: none)').matches ? 0.75 : 1, reducedMotion);
// the hall as you hear it round the voices: its echo, people talking at other tables, a laugh, a mug, steps (hallsound.ts)
const hallSound = new HallSound(audio, (k) => { const s = spots[k]; return s ? { x: s.pos.x, y: roomY + 1.25, z: s.pos.z } : null; });
const floorVoice = new FloorVoice(sync, audio, crowd, room, () => stage);
floorVoice.lens = camera.position;
floorVoice.seat = () => (mode === 'table' ? director.spot : null);
// (whoever is spoken to may be out in the audience: that's where the speaker looks)
director.where = mixer.where = (name, out) => stage.headOf(name, out);
// (the comment about to be said has happened: the room is at its moment, so its writer is in it to say it)
floorVoice.onComment = (i) => {
  const c = floorMode.clock;
  if (only) { floorJumpAt = clock; onlyAt(i); }           // (hours may have gone by since the last thing they said: nobody took the lift)
  if (c?.comments[i] && !scrubber.scrubbing && !scrubber.holding) floorShow(floorVoice.time(), true);
};
// how a line goes down: a ripple through everyone round it (seen), and in a hall, heard: they laugh, or the talk stops
director.onStir = floorVoice.onStir = (what, spot) => {
  audience.react(what.kind, spot.pos.x, spot.pos.z, clock, what.amp);
  if (!building || floorMode.people < 3) return;
  if (what.kind === 'laugh') hallSound.laugh({ x: spot.pos.x, y: roomY + 1.4, z: spot.pos.z }, what.amp);
  else if (what.kind === 'gasp') hallSound.hush(clock);
};
// (lean back in a building: when the floor has been said, on to the next floor down the ranking, as at a table)
floorVoice.onEnd = () => {
  if (only) {
    // everything there was of it has been said (but what has no voice yet: said so, not passed off as the lot): the floor
    // goes on from there, or from where you were
    const { by, done, said, then } = only, next = saidAfter(floorMode.clock!, said[said.length - 1]), n = floorVoice.unsaid;
    hearEveryone();
    ui.toast(`${by && n >= said.length ? `<b>${esc(by)}</b>’s ${n > 1 ? 'comments aren’t' : 'comment isn’t'} voiced yet` : `${done}${n ? ` (${n} not voiced yet)` : ''}`}. ${then ? 'Back to where you were' : 'Everyone again'}`);
    if (then) then(false);
    else if (builtFloor && next < floorMode.clock!.comments.length) floorVoice.start(builtFloor, floorMode.clock!, spots, next);
    return;
  }
  if (!leanBack && mode === 'floor' && liveOn() && !toldEnd) { toldEnd = true; ui.toast(UP_TO_DATE); }
  if (!leanBack || mode !== 'floor' || !sync.head) return;
  const order = sync.head.tower, next = order[(order.indexOf(activeStory) + 1) % Math.min(order.length, 10)];
  leaveFloor();
  after(2.9, () => enterFloor(next));
};
// (palms on the wood: felt too, if the camera is with them)
floorVoice.onRow = (spot, strong) => { if (follow && spot === followSpot) rig.shake(0.006 + strong * 0.008, 0.4); };
/** (seated in a building) the moment of the table's comment that's on its way: the room is there until it's said */
let seatLead = -Infinity;
director.onTurnAhead = (u) => {
  const c = floorMode.clock, i = building ? c?.byId.get(u.id) : undefined;
  if (c && i !== undefined && c.comments[i].at > seatLead && !scrubber.scrubbing && !scrubber.holding) { seatLead = c.comments[i].at; floorShow(seatLead, true); }
};
director.due = (turns) => {
  const c = building ? floorMode.clock : null, by = Math.max(...turns.map((u) => c?.comments[c.byId.get(u.id) ?? -1]?.at ?? 0));
  return c ? (i) => c.people[i].enter > floorMode.t && c.people[i].enter <= by : undefined;
};
/** the floor's line, as the scrubber has it (null: not in a building) */
let floorLine: FloorModel | null = null;
/** the floor the building was built from, and what has joined it since: its table order is the building's (the live floor's
 *  may move on) */
let builtFloor: Floor | null = null;
/** LIVE (head.play "live"): what lands on a floor while you're in it joins it, and is said (floorGrow) */
const liveOn = () => sync.play('live');
/** You're up to date with everyone, on foot, and nobody has paused it: what lands now is said now. */
const upToDate = () => building && mode === 'floor' && !only && !floorVoice.paused && floorVoice.live;
const UP_TO_DATE = 'That’s everything so far. New comments are said as they land';
let toldEnd = false;
const floorOn = () => sync.play('floor') && sync.play('crowd');
/** (FLOOR_TIMELINE) a camera move in a building: a flight, or under prefers-reduced-motion a cut (the same place, no travel) */
function moveCam(points: THREE.Vector3[], looks: THREE.Vector3[], dur: number, done?: () => void, steer?: (dt: number) => void) {
  if (reducedMotion) { rig.cut(points[points.length - 1], looks[looks.length - 1], 0); done?.(); return; }
  rig.fly(points, looks, dur, clock, done, steer);
}
/** this room is a building (FLOOR_TIMELINE), and its walls have drawn back since we came in */
let building = false, revealed = false;
/** The hall's walls draw back from the tower's glass to where the floor needs them, once you're in (with less motion: they're there). */
function reveal() { if (building && !revealed) { revealed = true; hallView.open(clock, reducedMotion ? 0 : 1.8); } }
// the room's audience and stage: the hall's (CROWD_V2) or the building's, whichever this room is
let audience = roomAudience, stage = roomStage;
director.galleries = () => interior.galleryCount;
const crowdV2 = () => sync.play('crowd');
// TIMELINE (head.play "timeline", or ?play=timeline): at a table, a line along the bottom to scrub through the
// conversation, see people join it, and listen from any point
const timelineOn = () => sync.play('timeline') && !!room.stage;
/** ?t= (12m30s, 750): a moment shared, at the table in ?table= */
let deepT = parseT(params.get('t'));
let line: Line | null = null, lineSpot: TableSpot | null = null, lineOthers = 0, lineAt = -1, lineTick = 0;
let scrubTimer = 0, keySeek = 0, keyTo = -1, lineHeld = 0, lineLast = 0;
const scrubber = new Scrubber({
  onScrubbing(on) {
    document.body.classList.toggle('scrubbing', on);
    if (building) { floorScrubbing(on); return; }
    if (!director.spot) return;
    if (on) { director.hold(true); director.establish(clock); return; }   // the wide shot: the room filling and emptying as you drag
    // a drag that ended without a seek (cancelled): the conversation goes on from where it was, the room as it was
    setTimeout(() => { if (director.spot && !scrubber.scrubbing) { director.hold(false); const p = director.position(); if (p) audience.playhead(p.k); } }, 0);
  },
  onScrub(_t, k) {
    if (building) { floorScrub(_t, k); return; }
    audience.playhead(k);                                 // people appear and disappear, as of then (a ripple)
    clearTimeout(scrubTimer);
    scrubTimer = window.setTimeout(() => director.prefetchAt(k), 150);   // where the finger rests: its words, ready
  },
  onSeek(_t, k) { clearTimeout(scrubTimer); if (building) floorSeek(k); else seekTo(k); },
  snippet: (k) => (building ? floorSnippet(k) : director.snippet(k) ?? (k === 0 ? lineSpot?.table.gist ?? null : null)),
});
/**
 * The conversation at `sp` on its own clock, and who is in the room when: everyone else on the floor is always here;
 * someone whose only comments are in this conversation joins it with their first word (so the room fills as it goes,
 * and empties as you scrub back). Their join times go to the audience's shader; the counts, to the line.
 */
function conversation(sp: TableSpot) {
  const l = lineOf(sp.table.turns), elsewhere = new Set<string>();
  for (const t of activeFloor?.tables ?? []) if (t.root !== sp.table.root) for (const u of t.turns) elsewhere.add(u.by);
  const first = new Map<string, number>();
  sp.table.turns.forEach((u, k) => { if (!elsewhere.has(u.by) && !first.has(u.by)) first.set(u.by, k); });
  let joined = 0;
  for (const mo of l.moments) { if (first.get(mo.by) === mo.k) joined++; mo.joined = joined; }
  const keys = new Float32Array(audience.n).fill(-1);
  audience.names.forEach((n, i) => { const k = first.get(n); if (k !== undefined) keys[i] = k; });
  return { line: l, others: Math.max(0, stage.people - first.size), keys };
}
function showLine(sp: TableSpot) {
  if (!timelineOn() || sp.bar) { hideLine(); return; }
  const c = conversation(sp);
  line = c.line; lineSpot = sp; lineOthers = c.others; lineAt = -1;
  // sitting down rewinds the room to where this conversation has got to: whoever hadn't joined it yet steps out, the
  // latest first (a ripple back through join order, not a pop)
  lineLast = c.keys.reduce((a, b) => Math.max(a, b), 0) + 1;
  audience.joins(c.keys);
  const p = director.position(), k = p?.k ?? 0;
  audience.playhead(lineLast, false); audience.playhead(k);
  scrubber.show(lineModel(line, lineOthers), (line.moments[k]?.start ?? 0) + (p?.into ?? 0));
  document.body.classList.add('timeline');
  // the first time ever: it rises by itself for a moment, once the letterbox is down, so there's no secret to find
  if (!localStorage.getItem('tohn-timeline')) { localStorage.setItem('tohn-timeline', '1'); after(2.2, () => { if (line) scrubber.peek(); }); }
}
/** standing up: everyone is back (the room on foot is the whole floor), rippling in in the order they joined */
function hideLine() { scrubber.hide(); document.body.classList.remove('timeline'); line = null; lineSpot = null; if (room.stage) audience.playhead(lineLast + 1); }
/** Play from comment k: the room as of then (whoever says it and the next two at the table, nobody else standing
 *  there), and its first words at once. */
function seekTo(k: number) {
  const sp = director.spot;
  if (!sp || !line) return;
  k = Math.max(0, Math.min(line.moments.length - 1, k));
  const turns = sp.table.turns, keep = new Set<string>();
  for (const u of turns.slice(k, k + 3)) keep.add(u.by);
  const to = turns[k]?.replyTo !== undefined ? turns.find((u) => u.id === turns[k].replyTo)?.by : undefined;
  if (to) keep.add(to);
  stage.instantUntil = clock + 1.2;                       // (whoever says it is simply there)
  stage.reset(sp, keep);
  audience.playhead(k);
  director.seek(k, clock);
  lineAt = -1;
  shareMoment(k);
}
// ---------------------------------------------------------------- (FLOOR_TIMELINE) the floor's line
/** The whole room to moment t (seconds since the story went up): who is in it, every table as of then. The only way
 *  the building's moment changes; the line's knob follows (a few times a second), and so does the address bar. */
let floorKnobAt = 0;
function floorShow(t: number, force = false) {
  if (!building) return;
  t = Math.max(0, Math.min(floorMode.end, t));
  floorMode.show(t, clock);
  // someone walked onto the floor as it plays: the lift chimes and its doorway lights (a crowd arriving together is one
  // chime; seated, the table's voices come first, so one every few seconds at most). Never for a drag or a jump: a seek
  // moves the room, nobody took the lift
  if (floorMode.arrived && floorPlaying() && !scrubber.scrubbing && !scrubber.holding && !floorBefore && clock - floorJumpAt > 1 && clock - chimeAt > (mode === 'table' ? 6 : 2.5)) {
    chimeAt = clock; liftTill = clock + 0.6; chimes++;
    if (!recording) audio.sfx('ding');
  }
  const c = floorMode.clock;
  if (!c || !floorLine || scrubber.scrubbing) return;
  if (!force && clock - floorKnobAt < 0.2) return;
  floorKnobAt = clock;
  scrubber.setTime(uOf(c, t), floorPlaying());
  shareFloor(t);
}
let chimeAt = -1e9, floorJumpAt = -1e9, chimes = 0;
/** somebody comes out of the lift: till then (scene clock) its light is coming up */
let liftTill = -1e9;
/** the narration is going (on foot, the floor's; seated, the director's) */
const floorPlaying = () => (mode === 'table' ? director.playing && !director.paused : floorVoice.playing && !floorVoice.paused);
/** where the room was when a drag began (its moment, and the comment being said), and how it was being watched: a drag
 *  that ends without a seek goes back there */
let floorBefore: { t: number; k: number; playing: boolean; over: boolean; heard: FloorVoice['heard']; paused: boolean; walking: boolean; pos: THREE.Vector3; yaw: number } | null = null;
let floorNoted = !!localStorage.getItem('tohn-floor-note');
function floorScrubbing(on: boolean) {
  if (on) {
    floorBefore = { t: floorMode.t, k: floorVoice.at, playing: floorVoice.playing, over: liveOn() && floorVoice.over, heard: floorVoice.heard, paused: floorVoice.paused, walking: walk.enabled, pos: walk.pos.clone(), yaw: walk.yaw };
    if (mode === 'table') { director.hold(true); director.establish(clock); }
    else { floorVoice.stop(); overview(); }
    // (the line keeps a rule HN doesn't: when people leave. Said where it shows, the first time someone scrubs)
    if (!floorNoted) { floorNoted = true; localStorage.setItem('tohn-floor-note', '1'); scrubber.note('People arrive with their first comment and leave an hour after their last: Hacker News doesn’t say when anyone stops reading.'); after(14, () => scrubber.note(null)); }
    return;
  }
  // a drag that ended without a seek (cancelled): the room goes back to where it was, the narration with it
  // (a seek, if there is one, comes straight after this and takes floorBefore: then there's nothing to go back to)
  setTimeout(() => {
    if (!building || mode === 'tower' || scrubber.scrubbing || !floorBefore) return;
    const b = floorBefore; floorBefore = null;
    floorJumpAt = clock;
    floorShow(b.t, true);
    if (mode === 'table') { director.hold(false); return; }
    if (b.walking) floorLand(b.pos, b.yaw);
    // (from the comment, not the moment: hearing one person, the clock may be minutes past what they were saying)
    // (and if it had all been said, you're up to date still: what lands next is said)
    if ((!b.playing && !b.over) || !builtFloor || !floorMode.clock) return;
    if (b.playing) floorVoice.start(builtFloor, floorMode.clock, spots, b.k); else floorVoice.rest(builtFloor, floorMode.clock, spots);
    floorVoice.heard = b.heard;
    if (b.paused) floorVoice.togglePause();
    if (!b.walking) startFollow();
  }, 0);
}
function floorScrub(u: number, k: number) {
  const c = floorMode.clock;
  if (!c) return;
  floorShow(tOf(c, u));
  clearTimeout(scrubTimer);
  // where the finger rests: that comment's words (and the next one's), fetched and decoded for a release there
  scrubTimer = window.setTimeout(() => { if (mode === 'table') director.prefetchAt(seatIndex(k)); else floorVoice.prefetchAt(k); }, 150);
}
/** Let go (or the keys settled) at comment k: the room is at its moment, and it plays from there. On foot you land
 *  beside its table, facing whoever says it; seated, your table plays its comment there (the line only offers yours). */
function floorSeek(k: number, led = true) {
  const c = floorMode.clock;
  if (!c || !builtFloor || !c.comments[k]) return;
  floorBefore = null;
  floorJumpAt = clock;
  const t = c.comments[k].at;
  floorShow(t, true);
  seatLead = t;
  stage.instantUntil = clock + 1.2;                       // (whoever says it is simply there)
  if (mode === 'table') { director.seek(seatIndex(k), clock); return; }
  floorVoice.start(builtFloor, c, spots, k);
  captionAhead(k);
  if (led) startFollow();
}
/** Comment k's caption at once (its words were fetched while a finger rested on it, or the one before was said): the voice
 *  follows a moment later. */
function captionAhead(k: number) {
  const w = floorVoice.first(k), u = floorMode.clock?.comments[k];
  if (!w || !u) return;
  const turns = spots[u.table]?.table.turns ?? [], to = u.replyTo ? turns.find((x) => x.id === u.replyTo)?.by : undefined, { name, quoting } = sayer(w, u.by);
  subLine = null;
  ui.subtitle({ name, quoting, to: w.who === u.by ? to : undefined, text: w.text, color: '#e8dccb', emotion: w.side.emotion, stance: w.side.stance, intensity: w.side.intensity, you: !!you.me && name === you.me, onWho: () => showProfile(name, u.id) });
}
/** On to the next comment (1), or back (-1): to the start of this one, or just after that to the one before. On foot in a
 *  building, whichever is next there, and the camera goes on as it was, following or in your own hands; at a table, the
 *  table's, and after its last one the next table. */
function skip(by: 1 | -1) {
  if (scrubber.holding || floorBefore) return;
  if (mode === 'table') {
    const turns = director.spot?.table.turns, k = director.skipTo(by);
    if (!turns || k < 0) return;
    if (k >= turns.length) { askNext(); return; }
    if (director.paused) director.togglePause();
    const i = building ? floorMode.clock?.byId.get(turns[k].id) : undefined;
    if (i !== undefined) floorSeek(i); else if (line) seekTo(k); else director.seek(k, clock);
    return;
  }
  if (mode !== 'floor' || !building || !floorMode.clock) return;
  const to = floorVoice.skipTo(by);
  if (to < 0) return;
  if (to >= floorMode.clock.comments.length && floorVoice.live && !floorVoice.current()) { if (floorVoice.paused) floorVoice.togglePause(); ui.toast(liveOn() ? UP_TO_DATE : 'That was the last comment'); return; }
  floorJumpAt = clock;                                    // (hours may go by between the two: nobody took the lift)
  floorVoice.hop(to);
  captionAhead(to);
}
// ---------------------------------------------------------------- (FLOOR_TIMELINE) the camera follows the floor
/** On foot, once you've let the line go somewhere, the camera follows the narration round the building: to each table as
 *  its comment is said, across the table from whoever is speaking (their face, over the table), rising over the hall for
 *  a long hop so you see where it's going. Walking (keys, the stick) or a click on the room hands the camera back. */
let follow = false, followSpot: TableSpot | null = null, followWho = -1, followHinted = false, followMisses = 0;
const followHead = new THREE.Vector3();
function startFollow() {
  overhead = false;
  if (mode !== 'floor' || !building) return;
  follow = true; followSpot = null; followWho = -1;
  if (walk.enabled) { rig.pos.copy(camera.position); rig.target.copy(walk.look); rig.matchLens(); walk.disable(); }
  rig.fovTarget = 50;
  if (!followHinted) { followHinted = true; const line = `Following the conversation · ${touch ? 'tap' : 'click'} a table to go there`; ui.hint(line); after(7, () => unsay(line)); }
}
function stopFollow() {
  if (!follow) return;
  follow = false; followSpot = null; overhead = false;
  ui.hint('');
  if (mode !== 'floor' || walk.enabled || scrubber.scrubbing) return;
  rig.drop();
  walk.begin(camera.position, Math.atan2(rig.target.x - camera.position.x, rig.target.z - camera.position.z));
}
/** As high as a flight across the hall goes: well under the ceiling, but over people's heads in the lowest of them too (well
 *  under its ceiling was as high as those heads are, and in a room of five it went through one) */
const highest = () => roomY + Math.max(hallView.height - 0.8, Math.min(2, hallView.height - 0.3));
/** The ways to `to` by a point `k` of the way there, `y` high: straight over, or further and further aside */
function aside(to: THREE.Vector3, k: number, y: number) {
  const from = camera.position, mid = from.clone().lerp(to, k).setY(y), side = new THREE.Vector3(to.z - from.z, 0, from.x - to.x).normalize();
  return [0, 0.5, -0.5, 1, -1, 1.5, -1.5, 2, -2, 2.5, -2.5, 3, -3].map((s) => mid.clone().addScaledVector(side, s)).filter((p, i) => !i || Math.hypot(p.x, p.z) < ROOM.R - 0.5).map((p) => [p, to]);
}
/** The first of these ways (from where the camera is) that leaves the most room (`berth`). (Straight to where it was going, one
 *  flight in four in a hall of a few dozen went through a lampshade.) */
function clearWay(ways: THREE.Vector3[][]) {
  let best = ways[0], most = -Infinity;
  // (they all end in the same place: with somebody there they differ by a rounding error, and that chose one 3 m aside)
  for (const way of ways) { const b = berth([camera.position.clone(), ...way]); if (b > most + 0.01) { most = b; best = way; } if (b === LAMP_BERTHS.length) break; }
  return best;
}
/** How near to the middle of a lampshade the camera goes at worst, and better if it can (m): half a metre from one, as every
 *  third flight in a low hall was, it's most of the picture's height, and white. */
const LAMP_BERTHS = [0.55, 0.8, 1, 1.2];
/** How much room a flight along these leaves. Under 0, that many metres too little: it goes through somebody, into their hair, or
 *  through the lamp over a table. Else, how many of LAMP_BERTHS it's away from every lamp. Whoever, or whatever, the camera is
 *  that close to already doesn't count. */
function berth(points: THREE.Vector3[]) {
  const way = new THREE.CatmullRomCurve3(points, false, 'centripetal'), from = points[0], q = new THREE.Vector3(), h = new THREE.Vector3(), near: number[] = [];
  const heads = crowd.shown().map((i) => crowd.headPos(i, new THREE.Vector3())), off = (a: THREE.Vector3, b: THREE.Vector3) => Math.hypot(a.x - b.x, a.z - b.z);
  const lamps = building ? floorMode.plan!.tables.filter((t, k) => !t.tall && floorMode.table(k)?.open).map((t) => new THREE.Vector3(t.x, roomY + LAMP_Y, t.z)) : [];
  let least = Infinity, lamp = Infinity;
  const past = (h: THREE.Vector3) => { if (h.y + 0.3 > q.y) least = Math.min(least, off(h, q) - Math.min(0.45, off(h, from) - 0.02)); };
  for (let k = 1; k <= 60; k++) {
    way.getPoint(k / 60, q);
    heads.forEach(past);
    for (const i of audience.near(q.x, q.z, 0.45, near)) { audience.headAt(i, h); h.y += roomY; past(h); }
    for (const l of lamps) { const d = l.distanceTo(q); if (d < lamp && d < l.distanceTo(from) - 0.02) lamp = d; }
  }
  least = Math.min(least, lamp - LAMP_BERTHS[0]);
  return least < 0 ? least : LAMP_BERTHS.filter((m) => lamp >= m).length;
}
function followFrame() {
  if (!follow || mode !== 'floor' || !building || scrubber.scrubbing || floorBefore) return;
  // the comment being said; once it's nearly said, the next one: the camera sets off so it's there as that one starts
  // (the narration leaves it the time to cross the hall: floorVoice.sight)
  const l = floorVoice.current(), nx = floorVoice.ahead(AWAY);
  const sp = nx?.spot ?? l?.spot ?? null, who = nx ? nx.who : l ? l.who : -1;
  if (!sp || rig.busy(clock) || (sp === followSpot && (who === followWho || who < 0))) return;
  const head = followHead, cam = followAim(sp, who, (nx ?? l)!.turn, head), rr = sp.radius + 1.55;
  if (sp === followSpot) {
    // someone else at the same table: in view and facing about this way, the camera turns to them; beside it or
    // behind, it goes round the table (never through it) to face them
    const unknown = followWho < 0;
    followWho = who; followHop = 0;
    const a0 = Math.atan2(camera.position.z - sp.pos.z, camera.position.x - sp.pos.x), a1 = Math.atan2(cam.z - sp.pos.z, cam.x - sp.pos.x);
    const da = Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0));
    if (unknown && Math.abs(da) >= 0.9) followMisses++;  // (it had set up for someone not in the room yet, on the wrong side)
    if (Math.abs(da) < 0.9 && headsRound(sp, who).reduce((n, h) => n + hidden(camera.position, head, h), 0) < 0.3) { moveCam([camera.position.clone(), camera.position.clone()], [rig.target.clone(), head.clone()], 0.9); return; }
    const mid = new THREE.Vector3(sp.pos.x + Math.cos(a0 + da / 2) * rr, roomY + 2.0, sp.pos.z + Math.sin(a0 + da / 2) * rr);
    moveCam([camera.position.clone(), mid, cam], [rig.target.clone(), sp.pos.clone().setY(roomY + 1.1), head.clone()], 1.0 + Math.abs(da) * 0.35);
    return;
  }
  followSpot = sp; followWho = who; overhead = false;
  const d = camera.position.distanceTo(cam);
  // a long hop goes up over the hall on the way (you see the floor, and where you're going); a short one stays low
  const [mid] = clearWay(aside(cam, 0.5, Math.min(highest(), Math.max(camera.position.y, cam.y) + Math.min(6, d * 0.2))));
  const midLook = rig.target.clone().lerp(head, 0.5);
  moveCam([camera.position.clone(), mid, cam], [rig.target.clone(), midLook, head.clone()], followHop = followTime(d));
}
/** Where the camera stands to film whoever says `turn` at a table: across it from them (their face, over the tabletop), in
 *  the table's own lane (clear by construction), a little round from there toward the one they answer, and past anybody's
 *  head that's in the way (view.ts); `head` is set to where it looks. Someone not in the room's crowd yet (just walking
 *  in, `who` -1) is aimed for by their place in the plan: their chair, or the side of the table they come from, so the
 *  camera never sets up behind them. */
function followAim(sp: TableSpot, who: number, turn: Turn, head: THREE.Vector3) {
  const a = who < 0 ? hallStage.ix.get(turn.by) : undefined, pl = a !== undefined ? floorMode.plan?.people[a] : undefined;
  if (who >= 0) crowd.headPos(who, head);
  else if (pl) head.set(pl.x, roomY + (pl.seated ? 1.15 : 1.55), pl.z);
  else head.set(sp.pos.x, roomY + 1.15, sp.pos.z);
  const away = new THREE.Vector2(sp.pos.x - head.x, sp.pos.z - head.z);
  if (away.lengthSq() < 0.04) away.set(sp.pos.x || 1, sp.pos.z);
  const rr = sp.radius + 1.55, y = roomY + 1.85, at = clearest(sp.pos, rr, y, Math.atan2(away.y, away.x), head, headsRound(sp, who), facingFor(sp, who, turn, head));
  return new THREE.Vector3(sp.pos.x + Math.cos(at) * rr, y, sp.pos.z + Math.sin(at) * rr);
}
/** which way whoever says `turn` will have their face (as the performer turns them): to the one they answer, if they turn to
 *  them at all */
function facingFor(sp: TableSpot, who: number, turn: Turn, head: THREE.Vector3) {
  const to = answered(sp, turn), h = to && to !== turn.by ? hallStage.headOf(to, new THREE.Vector3()) : null;
  if (!h) return undefined;
  const body = who >= 0 && !crowd.isWalking(who) ? crowd.people[who].pose.facing : Math.atan2(sp.pos.x - head.x, sp.pos.z - head.z), d = Math.atan2(h.x - head.x, h.z - head.z) - body, total = Math.atan2(Math.sin(d), Math.cos(d));
  return turnsTo(total, Math.hypot(h.x - sp.pos.x, h.z - sp.pos.z) > sp.radius + COMPANY) ? body + reach(total) : undefined;
}
/** everyone's head at and round a table (world), but crowd person `who`'s: what a camera has to see past */
function headsRound(sp: TableSpot, who: number) {
  const out: THREE.Vector3[] = [], reach = sp.radius + 2.6, near: number[] = [];
  crowd.people.forEach((p, i) => { if (i === who || p.hidden) return; const h = crowd.headPos(i, new THREE.Vector3()); if (Math.hypot(h.x - sp.pos.x, h.z - sp.pos.z) < reach) out.push(h); });
  for (const i of audience.near(sp.pos.x, sp.pos.z, reach, near)) { const h = new THREE.Vector3(); audience.headAt(i, h); h.y += roomY; out.push(h); }
  return out;
}
/** how long before somebody's last word (s) the camera sets off for whoever is next */
const AWAY = 0.6;
/** how long it takes to cross the hall to a table d metres off */
const followTime = (d: number) => Math.max(1.1, Math.min(3.2, 1.0 + d / 12));
/** ...and how long the hop to the table it's at took, or takes (0: it has only turned there since) */
let followHop = 0;
// (they're in the picture a little before a hop is over, a long one sooner. And one hop has to end before the next begins:
// after a word or two at one table, the camera only just coming to it, the next voice was over a second in with nobody to see)
floorVoice.sight = (sp, left) => {
  const here = sp === followSpot, free = rig.left(clock);
  if (!follow || mode !== 'floor' || (here && !followHop)) return 0;
  const hop = here ? followHop : followTime(Math.hypot(rig.goal.x - sp.pos.x, rig.goal.z - sp.pos.z));
  return (here ? free : Math.max(0, left - AWAY, free) + hop) - Math.max(0.3, hop - 2.4);
};
/** (seated) comment k on the floor is which of this table's turns (the director plays them in the order written) */
function seatIndex(k: number) {
  const id = floorMode.clock?.comments[k]?.id;
  return Math.max(0, director.spot?.table.turns.findIndex((u) => u.id === id) ?? 0);
}
function floorSnippet(k: number) {
  const c = floorMode.clock;
  if (mode === 'table') return director.snippet(seatIndex(k));
  return floorVoice.snippet(k) ?? (c && c.comments[k]?.k === 0 ? spots[c.comments[k].table]?.table.gist ?? null : null);
}
/** On foot, while dragging: up over the hall, the whole floor below (the room filling and emptying is the thing to see). */
let overhead = false;
function overview() {
  if (overhead) return;                                  // (already up there: a second drag)
  overhead = true; followSpot = null;
  const R0 = ROOM.R, d = new THREE.Vector2(camera.position.x, camera.position.z);
  if (d.lengthSq() < 0.01) d.set(Math.sin(walk.yaw + Math.PI), Math.cos(walk.yaw + Math.PI));
  d.normalize();
  const h = Math.max(2.2, Math.min(hallView.height - 0.45, Math.max(4, R0 * 0.42)));
  // (a tall screen looks more steeply down: its lens is widened upward, and would be mostly ceiling and sky)
  const tall = innerHeight > innerWidth, back = tall ? 0.38 : 0.5;
  // (from a little further round, if a lamp hangs just there, or on the way up)
  const side = Math.atan2(d.x, d.y), from = (a: number) => new THREE.Vector3(Math.sin(a) * R0 * back, roomY + h, Math.cos(a) * R0 * back);
  const [pos] = clearWay([0, 1, -1, 2, -2, 3, -3, 4, -4].map((k) => [from(side + k * 0.15)])), look = new THREE.Vector3(pos.x, 0, pos.z).multiplyScalar(-(tall ? 0.02 : 0.1) / back).setY(roomY);
  if (walk.enabled) { rig.pos.copy(camera.position); rig.target.copy(walk.look); rig.matchLens(); walk.disable(); }
  rig.fovTarget = tall ? 70 : 58;
  moveCam([camera.position.clone(), pos], [rig.target.clone(), look], Math.max(0.9, Math.min(1.8, camera.position.distanceTo(pos) / 9)));
}
/** Where you come down to your feet: at `at` if there's room round it (more than it takes to squeeze past someone), or the
 *  nearest place there is, looked for again all the way down, because they walk about meanwhile. `yaw`: which way you'll be
 *  looking, or what at. (Picked once, as you got up, it could be the inside of whoever came to stand there.) */
function landing(at: { x: number; z: number }, yaw: number | THREE.Vector3) {
  const wish = new THREE.Vector3(at.x, 0, at.z), stand = new THREE.Vector3(), look = new THREE.Vector3();
  let free = walk.near(wish, 0.2), due = 0.1;
  const set = (x: number, z: number) => {
    stand.set(x, roomY + EYE, z);
    if (typeof yaw === 'number') look.set(x + Math.sin(yaw), stand.y - 0.08, z + Math.cos(yaw)); else look.copy(yaw);
  };
  set(free.x, free.z);
  return { stand, look, begin: () => walk.begin(stand, Math.atan2(look.x - stand.x, look.z - stand.z)), steer: (dt: number) => {
    if ((due -= dt) <= 0) { due = 0.1; free = walk.near(wish, 0.2); }
    const k = 1 - Math.exp(-dt * 6);
    set(stand.x + (free.x - stand.x) * k, stand.z + (free.z - stand.z) * k);
  } };
}
/** Through the air to your feet at `at` (room space, the floor), looking along `yaw` (or at it): straight down from over the
 *  hall, up over everyone's heads on the way if it starts lower. */
function floorLand(at: THREE.Vector3, yaw: number | THREE.Vector3) {
  follow = overhead = false; followSpot = null;
  if (mode !== 'floor') return;
  const { stand, look, begin, steer } = landing(at, yaw), from = camera.position.clone(), d = Math.hypot(from.x - stand.x, from.z - stand.z);
  if (walk.enabled) { rig.pos.copy(camera.position); rig.target.copy(walk.look); rig.matchLens(); walk.disable(); }
  rig.fovTarget = 56;
  const over = Math.max((from.y + stand.y) / 2, Math.min(highest(), stand.y + Math.min(6, d * 0.2)));
  moveCam([from, clearWay(aside(stand, 0.55, over))[0], stand], [rig.target.clone(), look, look], followTime(d), () => {
    if (mode !== 'floor' || follow || scrubber.scrubbing) return;      // (asked to follow on the way down: it goes on from here)
    begin();
  }, steer);
}
/** the address bar names the floor's moment (a link starts there) */
let floorSharedAt = -2;
function shareFloor(t: number) {
  if (!activeFloor || recording || !floorMode.clock) return;
  // (named by the comment it's at, not each second: Safari allows a hundred history edits in ten seconds)
  const k = floorMode.latest;
  if (k === floorSharedAt) return;
  floorSharedAt = k;
  const s = Math.floor(k >= 0 ? floorMode.clock.comments[k].at : t);
  const q = new URLSearchParams(location.search);
  q.set('story', String(activeFloor.story.id)); q.set('t', formatT(s));
  if (mode === 'table' && director.spot) q.set('table', String(director.spot.table.root)); else q.delete('table');
  for (const x of ['record', 'manual']) q.delete(x);
  history.replaceState(history.state, '', `${location.pathname}?${q}`);
}
/** the floor's line as things are: your table's stretch of it, or the comments you've chosen to hear; and where it got heated */
function lineNow(c: FloorClock) {
  const rows = spots.flatMap((s) => s.table.turns).filter(hot).map((u) => c.byId.get(u.id) ?? -1).filter((i) => i >= 0);
  return floorModel(c, mode === 'table' && director.spot ? director.spot.index : undefined, only && floorVoice.only && { what: only.by ? `only ${only.by}` : only.name.toLowerCase(), strand: floorVoice.only }, rows);
}
/** Seated or on foot in a building: the floor's line along the bottom (seated, your table's stretch lit). */
function showFloorLine() {
  const c = floorMode.clock;
  if (!building || !c) return;
  scrubber.show(floorLine = lineNow(c), uOf(c, floorMode.t));
  document.body.classList.add('timeline', 'floorline');
  if (!localStorage.getItem('tohn-floor-line')) { localStorage.setItem('tohn-floor-line', '1'); after(2.2, () => { if (floorLine) scrubber.peek(); }); }
}
function hideFloorLine() { floorLine = null; scrubber.hide(); document.body.classList.remove('timeline', 'floorline'); }
// ---------------------------------------------------------------- some of the floor: one person, the best of it, what's new
/** What's being heard of the floor, if not all of it: one person's comments (their card's button), the top ones, the heated
 *  ones, those with a word in them, those that have just landed. In the order they were written, at whichever tables, the
 *  camera going with them. The bar at the top says which, and its button (or Esc) is everyone again. */
interface Hearing {
  key: string; name: string;
  /** one person's: whose */
  by?: string;
  /** what's said once they've all been heard; and what comes then, asked for or not (else the floor goes on from the last of them) */
  done: string; then?: (asked: boolean) => void;
  /** which comment you were at when you left the floor for these, to go back there after */
  from?: number;
}
let only: (Hearing & { said: ArrayLike<number>; /** where they're saying it */ table: number }) | null = null;
/** asked for at a table: once you're up from it */
let hearNext: (() => void) | null = null;
/** Once you're on your feet (out as standing up is: Back still leads where it did). */
function onFoot(go: () => void) { if (mode === 'table') { hearNext = go; stepOut(1); } else if (mode === 'floor') go(); }
function hear(what: Hearing, st: Strand | null, from = st?.said[0], led = true) {
  if (building && st?.said.length) onFoot(() => {
    if (!builtFloor) return;
    leanBack = false; chose = ui.chosen = true;
    only = { ...what, said: st.said, table: -1 }; floorVoice.only = st;
    showFloorLine();
    onlyAt(from!);
    floorSeek(from!, led);
  });
}
function hearOnly(name: string) {
  const c = floorMode.clock;
  if (c) hear({ key: 'one', name, by: name, done: `That’s all <b>${esc(name)}</b> said here` }, saidBy(c, name));
}
/** the bar: which of them this is */
function onlyAt(i: number) {
  if (!only) return;
  let at = 0;
  while (at < only.said.length - 1 && only.said[at] < i) at++;
  ui.hearing({ name: only.name, one: !!only.by, at: at + 1, of: only.said.length, back: !!only.then });
  only.table = floorMode.clock?.comments[i].table ?? -1;
}
/** From comment i on, everyone. */
function hearFrom(i: number) { onFoot(() => { leanBack = false; chose = ui.chosen = true; hearEveryone(); floorSeek(i); }); }
/** What there is to hear on this floor (the sheet: find.ts): everyone; and, if they'd save you anything, the best of it. */
function choices(): Choice[] {
  const c = floorMode.clock;
  if (!c || !activeFloor) return [];
  const turns = new Map(spots.flatMap((s) => s.table.turns).map((u) => [u.id, u]));
  const some = (key: string, name: string, ids: number[], note: (n: number) => string): Choice[] => {
    const here = ids.filter((id) => turns.has(id));
    return here.length ? [{ key, name, note: note(here.length), ids: here, secs: lasts(here.map((id) => turns.get(id)!)) }] : [];
  };
  return [
    { key: 'all', name: 'Everyone', note: `${count(c.comments.length, 'comment')}, in the order they were written`, ids: [], secs: lasts(turns.values()) },
    ...some('top', 'Top comments', topOf(activeFloor), (n) => `The ${n} that Hacker News puts first. (It doesn’t say how many points a comment has)`),
    ...some('heated', 'Heated moments', heatedOf(activeFloor), () => 'Where voices were raised, and what set them off'),
  ];
}
const DONE: Record<string, string> = { top: 'Those were the top comments', heated: 'Those were the heated moments', new: 'That’s what’s new' };
const hearSome = (w: Choice) => { if (floorMode.clock) hear({ key: w.key, name: w.name, done: DONE[w.key] ?? `Those were the ones with ${esc(w.name)}` }, strandOf(floorMode.clock, w.ids)); };
/** Straight to the newest comment that can be heard; whatever lands after it is said as it does. */
function hearLatest() {
  if (!building || !floorMode.clock?.comments.length) return;
  if (floorVoice.live && !only && mode === 'floor') { if (floorVoice.paused) floorVoice.togglePause(); ui.toast('You’re up to date. New comments are said as they land'); return; }
  sync.coming = true;                                     // (it's worth one wait, whatever came of the last: as when you sit down)
  hearFrom(Math.max(0, floorVoice.newest));
}
function hearEveryone() {
  if (!only) return;
  only = null;
  floorVoice.everyone();
  ui.hearing(null);
  if (mode === 'floor') showFloorLine();
}
/** Enough of these (the bar's button, or Esc): everyone again from here; or, off only to hear what's new, back to where you were. */
function heardEnough() { const then = only?.then; hearEveryone(); then?.(true); }
/** Everyone, asked for by name (the sheet): from here, or from where you were; at a table, up from it, and from its moment on. */
function askEveryone() {
  const from = mode === 'table' ? latest(floorMode.clock!, floorMode.t) : only?.from;
  if (from === undefined) hearEveryone(); else hearFrom(Math.max(0, from));
}
/** (FLOOR_TIMELINE) A newer revision of the floor: the voices that landed reach the building's comments (by id), the
 *  narration's and the seated table's alike; the building's own order (the order written) is kept. */
function floorVoices(f: Floor) {
  const v = new Map<number, Turn['v']>();
  for (const t of f.tables) for (const u of t.turns) if (u.v) v.set(u.id, u.v);
  const fresh = (u: Turn) => { const x = v.get(u.id); return x && (!u.v || u.v[0] !== x[0]) ? { ...u, v: x } : u; };
  const seated = mode === 'table' ? director.spot : null, rows = () => spots.reduce((n, s) => n + s.table.turns.filter(hot).length, 0), were = rows();
  for (const sp of spots) {
    if (sp === seated) continue;
    const turns = sp.table.turns.map(fresh);
    if (turns.some((u, k) => u !== sp.table.turns[k])) sp.table = { ...sp.table, turns };
  }
  floorVoice.voices(v);
  if (seated) director.voices(v);
  // (how a comment is said is known once it has its voice: one more of them said in anger is one more mark on the line)
  if (floorLine && floorMode.clock && rows() !== were) scrubber.refresh(floorLine = lineNow(floorMode.clock));
}
/** (LIVE) What has landed on Hacker News since the building was made joins it, with you in it: the table it's at has it (or
 *  a new one opens), its writer is on their way in, the line runs on to it. It's said in its turn, or, with nothing left to
 *  say, there and then. (It used to be there the next time you came: "reload the floor to hear new replies?" somebody asked) */
let grownTo: Floor | null = null;
function floorGrow() {
  const f = activeFloor, had = floorMode.clock;
  // (a hand on the line has the room at another moment: once it's let go)
  if (!f || f === grownTo || !had || !builtFloor || !liveOn() || scrubber.holding || floorBefore) return;
  grownTo = f;
  // (from the tables as they are: they have the voices that have landed since)
  const now = grown({ ...builtFloor, tables: spots.map((s) => s.table) }, had, f, HALL_TABLES);
  if (!now) return;
  const t = floorMode.t, said = floorVoice.at;
  floorMode.grow(now, Date.now() / 1000, [camera.position, rig.goal].map((p) => ({ x: p.x, z: p.z, r: 1.35 })));
  builtFloor = now;
  hallStage.grow();
  const c = floorMode.clock!, fresh = c.comments.slice(had.comments.length), here = mode === 'table' ? director.spot : null;
  if (only?.by) { floorVoice.only = saidBy(c, only.by); only.said = floorVoice.only!.said; onlyAt(Math.min(said, c.comments.length - 1)); }
  if (floorLine) scrubber.refresh(floorLine = lineNow(c));
  floorShow(t, true);
  floorVoice.grow(now, c);
  if (here) director.grew(fresh.filter((x) => x.table === here.index).map((x) => here.table.turns.find((u) => u.id === x.id)!));
  for (const x of fresh) {
    if (here?.index === x.table) continue;                // (your own table's: the director has said so)
    const to = c.comments[c.byId.get(x.replyTo ?? -1) ?? -1], me = you.me, live = upToDate();
    if (me && x.by === me) ui.toast(live ? '<b>That’s you</b>, walking in to say it' : '<b>That’s you</b>: your comment is here', live ? undefined : () => hearNew([x.id]));
    else if (me && to?.by === me && !heard.has(x.id)) { heard.add(x.id); ui.toast(`<b>${esc(x.by)}</b> replied to you`, live ? undefined : () => hearNew([to.id, x.id])); }
    else news(x.by, x.id);
  }
}
/** What has just landed, now; and then on from where you were: the comment that was being said, or was next; at your table, if you
 *  were at one. (Up to date, and only paused, there's nothing to go back to: it used to be the last comment, heard already) */
function hearNew(ids: number[]) {
  const c = floorMode.clock, st = c && strandOf(c, ids), was = only, them = floorVoice.only, sp = mode === 'table' ? director.spot : null;
  if (!st) return;
  const at = sp ? c.byId.get(sp.table.turns[director.position()!.k].id)! : floorVoice.due, heard = floorVoice.heard;
  hear({ key: 'new', name: 'Just in', done: DONE.new, ...(sp || (at < c.comments.length && !ids.includes(c.comments[at].id)) ? { from: at, then: (asked) => {
    const now = floorMode.clock, led = follow;           // (off on a walk by now: the camera is theirs, and nobody sits them back down)
    if (sp && now && (led || asked)) { floorJumpAt = clock; floorShow(now.comments[at].at, true); sit(sp, false, at); }
    else if (was) hear(was, was.by && now ? saidBy(now, was.by) : them, at, led);   // (they may have said more meanwhile)
    else {
      floorSeek(at, led);
      // (paused as somebody was speaking, but up to date: what's new isn't said again after them)
      if (heard.fresh < Infinity) floorVoice.heard = { ...heard, said: [...heard.said, ...Array.from(st.said).filter((i) => floorVoice.voiced(i))] };
    }
  } } : {}) }, st);
}
/** Is crowd person i in the middle of a comment, or on their feet only just done with it? They stay, though hours may go by
 *  to the next one meanwhile (they used to vanish when their hour was up, their voice still going; and as you got up from
 *  hearing them, if the room had moved on to whoever is next). */
function midComment(i: number) {
  if (mode !== 'table') return floorVoice.holds(i);
  const p = director.position();
  return !!p && director.spot?.table.turns[p.k]?.by === crowd.people[i].name;
}
/** (FLOOR_TIMELINE) Nobody stands at a table who isn't in the room at the floor's moment: an actor whose hour is up (a
 *  speaker lingering at a front, someone in a chair at your table) fades out where they are. What the room shows is the
 *  moment's, whoever happens to be acting. */
function floorActors() {
  for (let i = 0; i < crowd.people.length; i++) {
    const p = crowd.people[i];
    if (p.hidden) continue;
    const a = hallStage.ix.get(p.name);
    // (only just come over: once they've finished fading from where they were)
    if (a === undefined || floorMode.here(a) || midComment(i) || hallAudience.visible(a, clock)) continue;
    // (as they are: handed to the crowd's copy of them to fade, they had their hands down and their head round in one frame)
    room.leave(i); hallStage.free(i); crowd.hide(i, true);
    hallAudience.vanish(a);
    for (const sp of spots) { const k = sp.seats.findIndex((st) => st.name === p.name); if (k >= 0) sp.seats.splice(k, 1); }
  }
}
/** (record mode) how long each part of the building's frame takes, for the performance test's breakdown */
const floorCosts: Record<string, number[]> = {};
function costed<T>(name: string, f: () => T): T {
  if (!recording) return f();
  const a = performance.now(), r = f(), list = (floorCosts[name] ??= []);
  list.push(performance.now() - a); if (list.length > 120) list.shift();
  return r;
}
/** (FLOOR_TIMELINE) the map: the whole building, the tables lit as lively as they are at the floor's moment (not open
 *  yet: a faint ring), everyone in the room then, the table someone is speaking at, and you */
let mapDots = new Float32Array(0);
const mapYou = new THREE.Vector3();
let mapAt = -1;
function floorMap() {
  const c = floorMode.clock;
  // (the map draws a dozen times a second: its dots are gathered only then)
  if (!c || (clock - mapAt < 0.08 && mapAt >= 0)) return;
  mapAt = clock;
  if (mapDots.length < c.people.length * 2) mapDots = new Float32Array(c.people.length * 2);
  let n = 0;
  for (let i = 0; i < c.people.length; i++) if (floorMode.here(i)) { const p = hallAudience.places[i]; mapDots[2 * n] = p.x; mapDots[2 * n + 1] = p.z; n++; }
  const speaking = floorVoice.current()?.spot ?? null;
  if (walk.enabled) mapYou.copy(walk.pos); else mapYou.set(camera.position.x, 0, camera.position.z);
  const yaw = walk.enabled ? walk.yaw : Math.atan2(rig.target.x - camera.position.x, rig.target.z - camera.position.z);
  map.draw(clock, spots, mapYou, yaw, { focus: null, talking: (sp) => sp === speaking, dots: mapDots, dotCount: n, door: room.door, lift: uLift.value,
    lit: (sp) => { const l = floorMode.look(sp.index); return !l || l.lit < 0.5 ? 0 : 0.15 + 0.85 * Math.min(1, l.glow / 1.5); } });
}
/** Sitting down at a building's table: whoever is in its chairs now becomes an actor (the director's close-ups need
 *  faces that act and lips that move); everyone else stays in the audience. */
function seatActors(s: TableSpot) {
  for (const st of floorMode.plan?.tables[s.index]?.seats ?? []) {
    if (st.who < 0 || !floorMode.here(st.who)) continue;
    const { name, seated } = floorMode.plan!.people[st.who], i = crowd.index(name);
    const over = i >= 0 && (room.bound(i) !== s || crowd.isWalking(i) || (seated && !crowd.people[i].pose.seated));
    // (still over at another table, where they'd been called to say something, or on their way back from it: gone from
    // there, and in it. You had an empty chair in front of you for as long as it took them to cross the hall; and called
    // back to say something here, they came to stand beside it, and stood there still if you sat down after they had)
    if (over) { room.forget(i); room.leave(i); crowd.hide(i, true); }
    if (over || i < 0) hallStage.seat(name, s, over);
  }
}
/** Seated in a building: the floor keeps the director's time (your table's comment being said, gliding toward its
 *  next one as it's said: the room moves on around you), and whoever has left the room leaves your table too. */
function seatedFrame() {
  const c = floorMode.clock, sp = director.spot, p = director.position();
  if (!c || !sp || !p) return;
  const turns = sp.table.turns, u = turns[p.k], i = u ? c.byId.get(u.id) : undefined;
  if (i === undefined) return;
  const at = c.comments[i].at, nu = turns[p.k + 1], ni = nu ? c.byId.get(nu.id) : undefined;
  // (and not past the hour whoever is saying this one stays for: it can be hours to the next, and you got up from hearing
  // them to find them gone)
  const next = Math.min(ni !== undefined ? c.comments[ni].at : at + 900, c.end, c.people[c.comments[i].person].leave);
  const f = Math.min(1, p.into / Math.max(1, u.v?.[1] ?? 16));
  floorShow(Math.max(seatLead, Math.min(next - 0.001, at + f * (next - at))));
  // (someone in a chair whose hour is up: they're the audience again for the moment it takes to fade them out)
  for (let k = sp.seats.length - 1; k >= 0; k--) {
    const st = sp.seats[k], a = hallStage.ix.get(st.name);
    if (!st.seated || a === undefined || st.name === u.by || floorMode.here(a)) continue;
    const ci = crowd.index(st.name);
    if (ci >= 0) { room.leave(ci); hallStage.rejoin(ci, a); }
    // (room.leave has taken an actor's entry out already: never the neighbour's)
    const at = sp.seats.indexOf(st);
    if (at >= 0) sp.seats.splice(at, 1);
  }
  // (someone whose chair is here, just come in: an actor takes the chair, so they turn to whoever speaks, and speak
  // themselves, as the others at the table do)
  seatActors(sp);
}
/** the address bar names the moment you're at (a link to share starts there) */
function shareMoment(k: number) {
  if (!line || !activeFloor || !director.spot) return;
  const q = new URLSearchParams(location.search);
  q.set('story', String(activeFloor.story.id)); q.set('table', String(director.spot.table.root)); q.set('t', formatT(line.moments[k]?.start ?? 0));
  for (const x of ['record', 'manual']) q.delete(x);
  if (!recording) history.replaceState(history.state, '', `${location.pathname}?${q}`);
}
/** a few times a second while seated: the playhead follows the voice; people join as the conversation gets to them */
function lineFrame(dt: number) {
  if (!line || !director.spot || scrubber.scrubbing) return;
  if ((lineTick += dt) < 0.2) return;
  lineTick = 0;
  const p = director.position();
  if (!p || !line.moments[p.k]) return;
  // paused, the playhead stays exactly where it stopped (a recording's virtual clock runs on while paused)
  if (director.paused) { scrubber.setTime(lineHeld, false); return; }
  lineHeld = line.moments[p.k].start + p.into;
  scrubber.setTime(lineHeld, director.playing);
  if (p.k !== lineAt) { lineAt = p.k; audience.playhead(p.k); shareMoment(p.k); }
}
const frustum = new THREE.Frustum(), projView = new THREE.Matrix4();
// (all of them: judged by a point at their chest, whoever was at the picture's edge, half in it, was suddenly there)
const body = new THREE.Sphere(new THREE.Vector3(), 1);
roomStage.seen = hallStage.seen = (p, within = 16) => {
  projView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  frustum.setFromProjectionMatrix(projView);
  body.center.set(p.x, p.y + 0.95, p.z);
  return frustum.intersectsSphere(body) && p.distanceTo(camera.position) < within;
};
roomStage.yours = hallStage.yours = (x, z) => Math.hypot(camera.position.x - x, camera.position.z - z) < 1;
room.spawn = (name, at, facing) => {
  // out of the lift, a step apart and a step in (the doorway is at the glass): several arriving together don't stand in
  // one spot, and nobody starts outside the room (`facing` points into it)
  const a = facing + ((hash32(name, 17) % 628) / 628 - 0.5) * Math.PI, r = 0.12 + (hash32(name, 19) % 100) / 400;
  at.x += Math.sin(a) * r; at.z += Math.cos(a) * r;
  const i = crowd.add(name, { pos: at, facing, seated: false });
  if (i >= 0) { liftTill = clock + 0.6; audio.sfx('ding'); }
  return i;
};

const cam = new TowerCam(camera, renderer.domElement);
cam.still = tower.still = reducedMotion;
const walk = new WalkCam(camera, renderer.domElement, scene);
walk.lens = (f) => rig.lens(f);
// what's in the way, refreshed in place (asked for every step: no new objects each frame)
const obstacleList: { x: number; z: number; r: number }[] = [], nearList: number[] = [];
walk.obstacles = (near) => {
  let n = 0;
  const put = (x: number, z: number, r: number) => { const o = (obstacleList[n++] ??= { x: 0, z: 0, r: 0 }); o.x = x; o.z = z; o.r = r; };
  for (const s of spots) if (!s.bar) put(s.pos.x, s.pos.z, s.radius + 0.42);
  for (const p of crowd.people) if (!p.hidden) put(p.pose.pos.x + (p.shove?.x ?? 0), p.pose.pos.z + (p.shove?.z ?? 0), 0.34);   // where they stand
  // (a building's audience is the whole floor: only those within a few steps can be walked into)
  if (room.stage && building) for (const i of audience.near(near.x, near.z, 5, nearList)) { const pl = audience.places[i]; put(pl.x, pl.z, 0.34); }
  else if (room.stage) for (const i of audience.ground) { if (audience.present(i)) { const pl = audience.places[i]; put(pl.x, pl.z, 0.34); } }
  obstacleList.length = n;
  return obstacleList;
};
walk.route = (a, b) => room.route(a, b);
// what walkers keep clear of besides people: the tables (their tops), and the lens (where you stand, or the camera at
// a table), so nobody walks through you or through the shot. Refreshed in place, as the obstacles above are.
const clearList: { x: number; z: number; r: number }[] = [], nearWalk: number[] = [];
crowd.keepClear = () => {                              // asked every frame anyone animates: no closure, no new objects
  let n = 0;
  for (const s of spots) {
    if (s.bar) continue;
    const o = (clearList[n++] ??= { x: 0, z: 0, r: 0 }); o.x = s.pos.x; o.z = s.pos.z; o.r = s.radius + 0.05;
  }
  if (mode !== 'tower') { const o = (clearList[n++] ??= { x: 0, z: 0, r: 0 }); o.x = camera.position.x; o.z = camera.position.z; o.r = 0.3; }
  // (CROWD_V2) the audience on the ground: walkers keep to the lanes, never through anyone standing in their place (a
  // building's audience is the whole floor: whoever stands within a few metres of someone walking)
  if (room.stage && building) for (let w = 0; w < crowd.people.length; w++) {
    const p = crowd.people[w];
    if (p.hidden || !crowd.isWalking(w)) continue;
    for (const i of audience.near(p.pose.pos.x, p.pose.pos.z, 3, nearWalk)) { const pl = audience.places[i], o = (clearList[n++] ??= { x: 0, z: 0, r: 0 }); o.x = pl.x; o.z = pl.z; o.r = 0.27; }
  }
  else if (room.stage) for (const i of audience.ground) {
    if (!audience.present(i)) continue;
    const pl = audience.places[i], o = (clearList[n++] ??= { x: 0, z: 0, r: 0 }); o.x = pl.x; o.z = pl.z; o.r = 0.27;
  }
  if (clearList.length !== n) clearList.length = n;
  return clearList;
};
// (FLOOR_TIMELINE) a move of your own takes the camera back from following the floor
walk.led = () => follow && mode === 'floor' && !scrubber.scrubbing;
walk.onTake = stopFollow;
walk.cuts = reducedMotion;
walk.onMove = () => {
  if (walkHint) { walkHint = false; localStorage.setItem('tohn-walk', '1'); unsay(HINT_DESK, HINT_TOUCH); }
  if (touch && !localStorage.getItem('tohn-stick')) { localStorage.setItem('tohn-stick', '1'); walk.ghost(false); }
};
walk.onUse = () => { const t = beside(); if (t) sit(t, true); };
walk.onStep = (hard) => hallSound.step(hard);
// a click on someone or a table acts at once; a click on open floor takes the mouse (first person)
walk.capturable = (x, y) => !aimAt(x, y).kind;
walk.onLock = (locked) => {
  document.body.classList.toggle('fps', locked);
  if (locked) ui.profile(null);                          // back to the room: a card left open would sit under the dot
  if (mode !== 'floor') return;
  // captured: the keys, briefly (the label under the dot carries the rest); let go: nothing (they know now)
  ui.hint(locked ? HINT_KEYS : '');
  if (locked) after(6, () => unsay(HINT_KEYS));
  if (!locked) ui.aim('');
};
// ---------------------------------------------------------------- replying, by voice (reply.ts, loaded the first time)
let reply: Reply | null = null;
let sheet: Promise<Reply> | null = null;
const replies = new Replies();
let pausedForReply = false;
function replySheet() {
  return sheet ??= import('./reply.ts').then(({ Reply }) => {
    const r = reply = new Reply();
    r.onListen = (on) => audio.duck(on);
    r.onOpen = (on) => {
      document.body.classList.toggle('reply-open', on);
      // seated: the table waits while you answer (you won't miss a word), and goes on when you're done
      if (on && mode === 'table' && !director.paused) { director.togglePause(); pausedForReply = true; }
      if (!on && pausedForReply) {
        pausedForReply = false;
        if (director.paused) director.togglePause();
        else audio.wake();
      }
      if (on) { walk.release(); ui.profile(null); }
      // whoever you're answering turns to you while you do
      const by = r.to?.by ?? replyingTo;
      if (by && on) { if (mode === 'table') director.glanceAt(by, camera.position, 900); else mixer.glanceAt(by, camera.position, 900); }
      if (by && !on) { director.glanceAt(by, camera.position, 0); mixer.glanceAt(by, camera.position, 0); }
      replyingTo = on ? by : '';
    };
    r.onLanded = (l) => replyLanded(l);
    return r;
  }).catch((e) => { sheet = null; throw e; });
}
let replyingTo = '';
/** your reply is on Hacker News (the sheet says so itself, if it's open on that comment) */
function replyLanded(l: Landed) {
  if (reply?.to?.id === l.parent) return;
  ui.toast(`Your reply to <b>${esc(l.to)}</b> is on Hacker News`, () => window.open(`https://news.ycombinator.com/item?id=${l.id}`, '_blank', 'noopener'));
}
/** REPLY (head.play "reply", or ?play=…,reply): replying, and everything that knows who you are. Off, none of it shows:
 *  no Reply button, no R, no reply on a card, no notes of replies to you (you.ts is nobody) */
const replyOn = () => sync.play('reply');
function syncReplies() {
  const on = replyOn();
  document.body.classList.toggle('replies', on);
  if (!on) { you.on = false; return; }                   // (switched off while open: nobody again, at once)
  if (you.on) return;
  you.wake();
  replies.start(() => you.me);                            // (its first look now, not two minutes on)
  // back with a reply handed to HN before a reload (a phone can drop this tab while you're there): keep watching for it
  if (you.pending()) replySheet().then((r) => r.resume()).catch(() => {});
}
director.isMe = (n) => !!you.me && n === you.me;
director.onWho = (n, turn) => showProfile(n, turn);
/** The button says what it will do, whatever paused the table: itself, Space, the phone's lock screen, a reply being
 *  written; and a new table starts unpaused (each used to say so for itself: Space and the next table didn't) */
const pauseButton = document.getElementById('pause')!, pauseWord = pauseButton.querySelector('span')!, latestButton = document.getElementById('latest')!;
function pauseSays() {
  const says = onHold() ? 'Play' : 'Pause';
  if (pauseWord.textContent !== says) { pauseWord.textContent = says; pauseButton.classList.toggle('held', onHold()); }
  // (and whether you're up to date: what's said next is what lands next)
  const live = String(upToDate());
  if (latestButton.getAttribute('aria-pressed') !== live) latestButton.setAttribute('aria-pressed', live);
}
/** Answer `by`: their comment at the table you're at, else at the nearest table they've spoken at, the latest. */
function replyTo(by: string, prefer?: number) {
  if (!activeFloor || !replyOn()) return;
  const at = (mode === 'table' ? director.spot : nearTable()) ?? null;
  const theirs = (s: TableSpot) => s.table.turns.filter((u) => u.by === by);
  let id = prefer;
  if (!id) {
    const here = at ? theirs(at) : [];
    const pool = here.length ? here : spots.filter((s) => !s.bar).sort((a, b) => Math.hypot(a.pos.x - walk.pos.x, a.pos.z - walk.pos.z) - Math.hypot(b.pos.x - walk.pos.x, b.pos.z - walk.pos.z)).flatMap(theirs);
    id = pool.reduce((m, u) => Math.max(m, u.id), 0) || undefined;
  }
  if (!id) return;
  const t: ReplyTarget = { id, by, story: activeFloor.story.id, title: activeFloor.story.title };
  const u = spots.flatMap((s) => s.table.turns).find((x) => x.id === id);
  replySheet().then((r) => {
    r.show(t);
    if (u?.v) sync.sidecar(u.v[0]).then((side) => r.said(id, side.clips.map((c) => c.t).join(' '))).catch(() => {});
  }, () => ui.toast('Couldn’t open the reply sheet: check your connection'));
}
/** Seated: answer whoever is speaking (or spoke last). */
function replyHere() {
  if (mode !== 'table' || !director.spot) return;
  const line = director.line, turns = director.spot.table.turns, last = turns[Math.max(0, director.turnAt - 1)];
  const u = line?.turn ?? last;
  if (u) replyTo(u.by, u.id);
}
document.getElementById('answer')?.addEventListener('click', (e) => { e.stopPropagation(); replyHere(); });
if (!matchMedia('(hover: none)').matches) { const b = document.getElementById('answer'); if (b) b.innerHTML = 'Reply <kbd>R</kbd>'; }
// a reply to you somewhere else on Hacker News: a note (the floor you're on handles its own, below)
const heard = new Set<number>();
replies.onReply = (r) => {
  if (heard.has(r.id)) return;
  if (spots.some((s) => !s.bar && s.table.turns.some((u) => u.id === r.parent))) return;   // it'll walk in here (the floor announces it)
  heard.add(r.id);
  ui.toast(`<b>${esc(r.by)}</b> replied to you on Hacker News`, () => window.open(`https://news.ycombinator.com/item?id=${r.id}`, '_blank', 'noopener'));
};
replies.start(() => you.me);

// the floor at a glance: tap a table there to walk over
const map = new Minimap();
map.onPick = (s) => walkToTable(s);
map.onWalk = (x, z) => {
  const p = new THREE.Vector3(x, 0, z);
  if (walk.enabled) { chose = ui.chosen = true; walk.goTo(p); }
  else if (mode === 'floor' && !scrubber.scrubbing) { chose = ui.chosen = true; floorLand(p, Math.atan2(x - camera.position.x, z - camera.position.z)); }
};
/** Go up to a table (from its sign, the map, or a tap on it), beside it and facing it: on foot if it's close by, over the
 *  hall if it's far (a stroll across a big one took thirteen seconds) or if that's where the camera is. */
function walkToTable(s: TableSpot) {
  if (s.bar) { sit(s, true); return; }
  if (mode !== 'floor' || scrubber.scrubbing) return;      // (getting up, or on the way to another: this one instead)
  chose = ui.chosen = true;
  const from = walk.enabled ? walk.pos : camera.position, p = standAt(s, from), look = facing(s, 1.3);
  if (walk.enabled && !(building && Math.hypot(p.x - from.x, p.z - from.z) > STROLL)) walk.goTo(p, Math.atan2(look.x - p.x, look.z - p.z));
  else floorLand(p, look);
}
/** further than this (m), you're taken there */
const STROLL = 8;
const HINT_TOUCH = 'Tap a table to go there';
const HINT_DESK = 'Click a table to go there · click the floor to look around';
const HINT_KEYS = 'WASD walk · E sit · Esc frees the mouse';
/** A line comes down by itself, or once it's been done: that line only. (One floor's timer wiped what the next one had to say) */
const unsay = (...lines: string[]) => { if (lines.includes($id('hint').textContent!)) ui.hint(''); };
const HOME = { pos: new THREE.Vector3(96, 58, 128), target: new THREE.Vector3(0, TOWER_TOP * 0.5, 0) };
camera.position.copy(HOME.pos); camera.lookAt(HOME.target);

// ---------------------------------------------------------------- state
type Mode = 'tower' | 'floor' | 'table';
let mode: Mode = 'tower';
let entered = false;                     // past the splash: the tower is in your hands
const touch = matchMedia('(hover: none)').matches;
let clock = 0;
let activeStory = -1, activeFloor: Floor | null = null, roomY = 0, roomYaw = 0;
let spots: TableSpot[] = [];
let lastBlip = 0, deepLinked = false;
/** scene-clock timers: identical in live viewing and in deterministic recordings */
const timers: { at: number; fn: () => void }[] = [];
const after = (secs: number, fn: () => void) => timers.push({ at: clock + secs, fn });

const camDir2 = () => new THREE.Vector2(camera.position.x, camera.position.z).normalize();

/** the line under the name: it's live, and how busy. How many comments that is */
function sayLive(h: Head) {
  const act = Object.values(h.act).reduce((a, b) => a + b, 0);
  ui.live(`${innerWidth < 380 ? '' : 'live · '}${count(act, 'new comment')} in 15 min`);   // a small phone: the green dot says live
  return act;
}
// (it went on saying live, with nobody at the other end)
sync.onLink = (up) => { if (!sync.head) return; if (up) sayLive(sync.head); else ui.live('Reconnecting…', false); };
/** The tower's floors in the front page's order. As long as you're in one, or on your way in or out, they stay as they are: the
 *  hall is where its floor was when you came, and with that gone up or down meanwhile you came out through another's shut windows.
 *  (And every change draws their signs anew, 16 MB of them, in the middle of a conversation.) They go to their places once
 *  you're back outside. */
function reorder(now = mode === 'tower' && doorSlot < 0, h = sync.head) {
  if (!h || !now) return;
  tower.setOrder(h.tower, h.stories, h.act, clock, camDir2(), h.people, h.heat);
  // the focus is a story, not a height: when the front page reorders, it follows its story
  const r = focusSid >= 0 ? h.tower.indexOf(focusSid) : -1;
  if (r >= 0 && r !== cam.rank) { cam.rank = r; cam.yTarget = floorY(r); }
  else if (r < 0 && cam.rank >= 0 && h.tower[cam.rank] !== undefined) focusSid = h.tower[cam.rank];
  if (cam.enabled) showFocus();
}
sync.onHead = (h: Head, prev) => {
  syncReplies(); document.body.classList.toggle('joins', liveOn());
  cam.floors = h.tower.length;
  reorder();
  const act = sayLive(h);
  const talking = h.tower.reduce((n, id) => n + (h.stories[id]?.[2] ?? 0), 0);
  const st = document.getElementById('stats');
  if (st) st.textContent = `${h.tower.length} floors · ${count(talking, 'comment')} · ${act} landed in the last 15 minutes`;
  // a floor where voices are raised says so from the street, once (not the one in focus: its card already does)
  for (const [k, id] of h.tower.entries()) {
    if ((h.heat?.[id] ?? 0) < 0.4 || rowSeen.has(id)) continue;
    if (k === cam.rank && mode === 'tower') { rowSeen.add(id); continue; }
    if (towerNote(`<b>Floor ${k + 1}</b> is heated: voices are raised`, id)) rowSeen.add(id);
    break;
  }
  if (prev && mode !== 'tower' && activeStory >= 0 && !h.tower.includes(activeStory)) ui.hint('This story just left the front page.');
  // (CROWD_V2) the story's points went up while we're in its room: the hall nods along, out from the table we're with
  const up = room.stage && prev && activeStory >= 0 ? (h.stories[activeStory]?.[1] ?? 0) - (prev.stories[activeStory]?.[1] ?? 0) : 0;
  if (up > 0) {
    const at = mode === 'table' ? director.spot : mixer.focus;
    if (at && !at.bar) audience.react('nod', at.pos.x, at.pos.z, clock + 0.2, Math.min(1, 0.35 + up * 0.08));
  }
};
sync.onDelta = (d) => {
  if (d.turns?.length) {
    uBeacon.value = 1;
    for (const t of d.turns) tower.pulse(t.story);
    if (mode === 'tower' && clock - lastBlip > 1.2) { audio.sfx('blip'); lastBlip = clock; }
    // the window that just flashed, named: the first few times, so the flash and the blip mean something
    const t = d.turns[0], r = sync.head?.tower.indexOf(t.story) ?? -1;
    if (landed < 3 && r >= 0 && towerNote(`<b>${esc(t.turn.by)}</b> just commented on floor ${r + 1}`, t.story)) landed++;
  }
};
/** The tower's notes (a named landing, a heated floor): only outside, one at a time, never a stream. Tap to go. */
let towerNoteAt = -1e9, landed = 0;
const rowSeen = new Set<number>();
function towerNote(html: string, sid: number) {
  if (recording || mode !== 'tower' || !entered || arriving || leanBack || clock - towerNoteAt < 20 || $id('toast').classList.contains('show')) return false;   // never over a reply to you
  towerNoteAt = clock;
  ui.toast(html, () => { const r = sync.head?.tower.indexOf(sid) ?? -1; if (r >= 0 && mode === 'tower') cam.focus(r); });
  return true;
}
tower.onMove = () => { if (mode === 'tower') audio.sfx('rumble'); };

// ---------------------------------------------------------------- the tower: the floor in focus
let focusSid = -1;
const $id = (id: string) => document.getElementById(id)!;
let arriving = false;                    // the swoop down from the sky: the card and the rail wait until it lands
function showFocus() {
  const h = sync.head;
  if (!h || focusSid < 0 || mode !== 'tower') return;
  const s = h.stories[focusSid], rank = h.tower.indexOf(focusSid);
  if (!s || rank < 0) return;
  tower.setSelected(tower.slotOf.get(focusSid) ?? -1);
  $id('focus').classList.toggle('first', navHint);
  // while arriving, the card is filled but not shown, so the camera can frame for it and land without a jump
  ui.focusCard({ id: focusSid, rank: rank + 1, title: s[0], url: s[4], score: s[1], comments: s[2], act: h.act[focusSid] ?? 0, people: h.people?.[focusSid], heat: h.heat?.[focusSid] }, () => enterFloor(focusSid, true, true), !arriving);
  frameCard();
  if (arriving) return;
  ui.elevator(h.tower.length, rank, h.tower.map((id) => h.act[id] ?? 0), (k) => cam.focus(k), h.tower.map((id) => h.people?.[id] ?? 0), h.tower.map((id) => h.heat?.[id] ?? 0));
}
/** The card covers the bottom of a phone: the floor in focus sits in the middle of what's left. Where the card
 *  sits at one side instead (a wide screen, a phone on its side), the tower stands clear of it on the other. */
function frameCard() {
  // (its place, not where it is while it's still sliding there: the tower stood 6 px off, and jumped them when next asked)
  const card = $id('focus'), beside = card.offsetWidth < innerWidth * 0.66;
  cam.lift = beside ? 0.03 : Math.max(0.03, Math.min(0.16, (innerHeight - card.offsetTop) / innerHeight / 2));
  cam.shift = !beside ? 0 : card.offsetLeft < innerWidth * 0.3 ? 0.12 : -0.2;
}
cam.onFocus = (rank) => {
  const sid = sync.head?.tower[rank];
  if (sid === undefined) return;
  focusSid = sid;
  hush();
  showFocus();
  if (mode === 'tower') { audio.sfx('tick'); if (touch && cam.dragging) navigator.vibrate?.(5); }   // a detent per floor under the finger (Android)
  warmSoon(sid);
};
cam.onTouch = () => { ui.tip(null); if (navHint) { navHint = false; localStorage.setItem('tohn-nav', '1'); $id('focus').classList.remove('first'); } };
let navHint = !localStorage.getItem('tohn-nav');
cam.onTap = (x, y) => {
  ptr.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
  ray.setFromCamera(ptr, camera);
  const theirs = tower.hn(ray);
  if (theirs) { window.open(hn(theirs.to), '_blank', 'noopener'); return; }
  const slot = ray.intersectObject(tower.floors)[0]?.instanceId;
  const sid = slot !== undefined ? tower.slots[slot].sid : null;
  if (sid === null || !sync.head) return;
  const rank = sync.head.tower.indexOf(sid);
  if (rank === cam.rank) enterFloor(sid, true, true);     // the floor you're facing: in you go
  else cam.focus(rank);                                   // another: it comes to you first
};

// Pre-emption: voicing starts before anyone asks. A floor you stop on (not one you scroll past) has its tables'
// first words voiced and fetched; walking onto a floor goes further. By the time you sit, someone can speak.
const warmedAt = new Map<string, number>();
let warmTimer = 0;
function warmSoon(sid: number) { clearTimeout(warmTimer); warmTimer = window.setTimeout(() => { prewarm(sid, 1); peek(sid); }, 650); }

// Voices through the glass: stop on a floor and someone inside is heard, muffled, before you go in ("Listen in" is
// literal). One line, from a clip prewarm fetches anyway, so it costs nothing; it stops when you move on or go in.
let preview: { stop(): void } | undefined, peekSeq = 0;
function hush() { peekSeq++; preview?.stop(); preview = undefined; }
async function peek(sid: number) {
  if (recording || !audio.live || document.hidden) return;
  const me = ++peekSeq;                  // a newer peek, or a hush, makes this one stand down
  const f = await sync.floor(sid);
  const ready = f?.tables.filter((t) => t.turns.length >= 2 && t.turns[0].v).slice(0, 3) ?? [];
  const v = ready[Math.floor(Math.random() * ready.length)]?.turns[0].v;
  if (!v) return;
  try {
    const clip = (await sync.sidecar(v[0])).clips[0];
    const buf = clip && await audio.load(sync.url(clip.u));
    if (!buf || me !== peekSeq || mode !== 'tower' || focusSid !== sid || arriving || leanBack || document.hidden) return;
    preview?.stop();
    // straight ahead and still: the tower camera drifts round on its own, and a voice placed in the world would slide off
    preview = audio.murmur(buf, audio.now() + 0.1, null, 0.09);
  } catch { /* nothing voiced there yet: the glass stays quiet */ }
}
async function prewarm(sid: number, level: 1 | 2) {
  if (recording) return;
  const key = `${sid}:${level}`;
  if (performance.now() - (warmedAt.get(key) ?? -1e9) < 55_000) return;
  warmedAt.set(key, performance.now());
  sync.warm(sid, level);
  const f = await sync.floor(sid);
  if (!f || !audio.live) return;
  // fetch and decode what's already voiced at the best tables, so the first line plays the moment you sit
  for (const t of f.tables.filter((x) => x.turns.length >= 2).slice(0, level === 2 ? 6 : 3)) {
    const v = t.turns[0].v;
    if (v) sync.sidecar(v[0]).then((side) => side.clips.slice(0, 2).forEach((c) => audio.load(sync.url(c.u)).catch(() => {}))).catch(() => {});
  }
}

// ---------------------------------------------------------------- navigation
// Every step in that someone takes is a history entry, so the back gesture (the first thing a phone user tries)
// steps back out: table, then floor, then the tower. Steps the autopilot takes replace the entry instead.
let depth = 0;                                           // entries we've pushed, so we never step back off the site
function nav(url: string, push: boolean) {
  if (recording) return;
  if (push) { history.pushState({ tohn: ++depth }, '', url); } else history.replaceState(history.state, '', url);
}
/** Step out `steps` levels: through history when we put the entries there, directly otherwise. */
function stepOut(steps: number) {
  if (!recording && depth >= steps) { history.go(-steps); return; }   // popstate does the rest
  depth = Math.max(0, depth - steps);
  if (mode === 'table' && steps === 1) standUp(); else leaveFloor();
}
addEventListener('popstate', () => {
  depth = Math.max(0, (history.state?.tohn as number | undefined) ?? 0);
  const q = new URLSearchParams(location.search);
  if (!q.get('story')) { if (mode !== 'tower') { leanBack = false; leaveFloor(); } }
  else if (!q.get('table') && mode === 'table') standUp();
});

/** the floor whose glass is clearing as we fly in or out (-1: none) */
let doorSlot = -1;
/** they picked a table themselves (hands-free and deep links otherwise sit at the best one) */
let chose = false;
let walkHint = !localStorage.getItem('tohn-walk');
/** the floors asked for so far (one more, and whichever is still on its way isn't wanted); and the one a link asked for */
let entering = 0;
const linked = Number(params.get('story') ?? 0);
/**
 * Into a floor. The room is built before we leave (behind its glass), so nothing pops in: one unbroken flight
 * to the window, through glass that clears as we come close (people already talking inside), to where you'll
 * stand. Then you're on foot. `listen` is what they asked for (Listen in): the room is already talking.
 */
async function enterFloor(sid: number, push = false, listen = false) {
  void listen;
  hush();
  if (!sync.head) return;
  const nth = ++entering;
  // (a button that seems to do nothing is pressed again, or given up on)
  const slow = setTimeout(() => ui.toast('Opening the floor…'), 700), floor = await sync.floor(sid), h = sync.head, rank = h.tower.indexOf(sid);
  clearTimeout(slow);
  if (nth !== entering) return;                            // (another floor picked while this one was on its way, or you've left: that, then)
  if (!floor && rank >= 0) ui.toast('That floor isn’t answering. Try again', () => enterFloor(sid, push, listen));
  if (!floor || rank < 0) return;
  if (mode === 'tower') { flyIn(sid, floor, h, push); return; }
  // straight from another floor (nobody was on it): the screen dips, and you're outside this one's windows. (You flew there up or
  // down the inside of the tower: half a second of black, and then the street)
  const a = Math.atan2(camera.position.x, camera.position.z), y = floorY(rank) - FLOOR_H * 0.47, from = new THREE.Vector3(Math.sin(a) * (R + 22), y + 4, Math.cos(a) * (R + 22)), look = new THREE.Vector3(0, y + 1.1, 0);
  walk.disable(); walk.ghost(false); map.show(false); ui.clearLabels(); ui.hint('');
  rig.cut(from, look, 0, clock + DARK, () => { camera.position.copy(from); cam.look.copy(look); flyIn(sid, floor, h, push); tower.settle(); });
}
/** From where the camera is, outside, in through the glass of this floor, where the front page `h` has it. */
function flyIn(sid: number, floor: Floor, h: Head, push: boolean) {
  const nth = entering, rank = h.tower.indexOf(sid);
  reorder(true, h);                                        // (straight from another, or on the way out of it, it was still to come)
  if (linked && linked !== sid) deepT = null;              // (a link's moment is its own floor's)
  if (activeStory >= 0 && activeStory !== sid) sync.unwatch(activeStory);
  activeStory = sid; activeFloor = floor; focusSid = sid;
  roomY = floorY(rank) - FLOOR_H * 0.47;
  const slot = tower.slotOf.get(sid) ?? -1;
  prewarm(sid, 2);
  // (a link goes on saying where it leads until you're there)
  nav(deepLinked && sid === linked ? location.search : `?story=${sid}`, push && mode === 'tower');
  mode = 'floor'; ui.mode('floor'); cam.enabled = false; walk.disable(); awake();
  ui.tip(null); ui.hint(''); ui.sitDown(null);
  const out = new THREE.Vector2(camera.position.x, camera.position.z).normalize();
  roomYaw = Math.atan2(out.x, out.y);           // the room's front (its tables) faces the way we came in
  interior.group.position.y = roomY; crowd.group.position.y = roomY; walk.roomY = roomY;
  // (FLOOR_TIMELINE) the whole floor in one building, if the floor says when its comments were written
  const fl = floorOn() ? floorMode.build(floor, roomYaw, roomY, Date.now() / 1000) : null;
  building = !!fl; revealed = false; overhead = false; follow = false; floorSharedAt = -2; lastNear = null; toldEnd = false; grownTo = floor;
  const v2 = building || crowdV2();
  if (fl) {
    audience = hallAudience; stage = hallStage;
    ROOM.R = floorMode.plan!.R;
    interior.group.visible = false; roomAudience.group.visible = false; roomAudience.set([], []); interior.galleries(0);
    spots = fl;
    room.stage = hallStage; director.audience = hallAudience; hallAudience.group.visible = true;
    crowd.set([]);                                        // (actors only where the camera works: everyone is in the audience)
    hallStage.build(floorMode.plan!, spots, roomY);
    const door = new THREE.Vector3(Math.cos(Math.PI) * (ROOM.R - 0.6), 0, Math.sin(Math.PI) * (ROOM.R - 0.6)).applyAxisAngle(new THREE.Vector3(0, 1, 0), roomYaw);
    room.reset(spots, door);
    hallView.setLift(door.x, door.z);
    room.present = (name) => floorMode.here(hallStage.ix.get(name) ?? -1);
    mixer.exclude = null;
    mixer.start(floor, []);                               // (no table plays on its own: the floor has one narration)
    hallView.shut();
    builtFloor = floor;
    // (the building keeps the table order it was built in; voicing is asked of the server's current floor, by root)
    const liveAt = (root: number, id: number): [number, number] => {
      const lf = activeFloor, k = lf ? lf.tables.findIndex((t) => t.root === root) : -1;
      return k < 0 ? [-1, -1] : [k, lf!.tables[k].turns.findIndex((u) => u.id === id)];
    };
    director.live = (sp, turn) => liveAt(sp.table.root, turn.id);
    // (the tables' signs say how far each has got at the floor's moment; a table not open yet has none)
    const asOf = { turns: 0, people: 0 };
    ui.asOf = (sp) => { const c = floorMode.clock, n = floorMode.table(sp.index); if (!c || !n?.open) return null; asOf.turns = n.turns; asOf.people = countUpTo(c.tables[sp.index].firsts, floorMode.t); return asOf; };
    floorJumpAt = clock;
    floorShow(deepT ?? floorMode.start, true);
    deepT = null;
    if (!recording || params.has('narrate')) floorVoice.open(floor, floorMode.clock!, spots, Math.max(0, latest(floorMode.clock!, floorMode.t)));
    // (the echo of a hall this size is worked out on the way in: a few ms, when there's nothing else to do)
    const RH = [ROOM.R, hallView.height];
    after(0.6, () => { if (building && mode !== 'tower') hallSound.enter(RH[0], RH[1]); });
  } else {
    audience = roomAudience; stage = roomStage; ROOM.R = R; ui.asOf = null; room.present = null; director.live = null; builtFloor = null;
    hallSound.leave(); audio.hall(7, 2.23);
    hallAudience.group.visible = false; floorMode.leave();
    interior.group.visible = true; interior.presence(0);
    const lay = interior.layout(floor, roomYaw, deepTable);
    spots = lay.spots;
    room.stage = v2 ? stage : null; director.audience = v2 ? audience : null; audience.group.visible = v2;
    crowd.set(v2 ? stage.trim(spots, lay.people) : lay.people);
    if (!v2) { audience.set([], []); interior.galleries(0); }
    room.reset(spots, interior.door);
    mixer.exclude = null;
    mixer.start(floor, spots);
  }
  doorSlot = slot; tower.setDoor(slot, 0);
  ui.floorHeader({ rank: rank + 1, title: floor.story.title, id: floor.story.id, url: floor.story.url });
  const at = (r: number, h: number) => new THREE.Vector3(out.x * r, roomY + h, out.y * r);
  const centre = new THREE.Vector3(0, roomY + 1.05, 0);
  // where you'll stand: just in from the glass, clear of anyone (a head right in front of the lens is no welcome)
  const free = (q: THREE.Vector3) => crowd.people.every((pp) => pp.hidden || Math.hypot(pp.pose.pos.x - q.x, pp.pose.pos.z - q.z) > 0.75)
    && spots.every((sp) => sp.bar || Math.hypot(sp.pos.x - q.x, sp.pos.z - q.z) > sp.radius + 1.5);
  // (search near where we come in: a little either side along the glass, a little further in)
  let stand = at(R - 1.7, EYE);
  if (building) { const q = floorMode.landing(roomYaw); stand = new THREE.Vector3(q.x, roomY + EYE, q.z); }
  else for (let k = 1; k < 30 && !free(stand); k++) {
    const a = roomYaw + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.12, r = R - 1.5 - (k % 3) * 0.45;
    stand = new THREE.Vector3(Math.sin(a) * r, roomY + EYE, Math.cos(a) * r);
  }
  // (CROWD_V2) everyone else on the floor takes their place in the hall, clear of where you land and of the bar and lift
  if (v2 && !building) stage.fill(floor, [...interior.keepClear(), { x: stand.x, z: stand.z, r: 1.35 }, { x: out.x * (R - 0.6), z: out.y * (R - 0.6), r: 1.2 }], roomY);
  rig.pos.copy(camera.position); rig.target.copy(cam.look);
  rig.matchLens(); rig.fovTarget = 56;                     // the flight starts with the lens as it is: no pop
  // (in through the window in front of where you'll stand)
  const way = building ? Math.atan2(stand.x, stand.z) : windows(roomYaw)[0], by = (r: number, h: number) => new THREE.Vector3(Math.sin(way) * r, roomY + h, Math.cos(way) * r);
  const far = camera.position.distanceTo(by(R + 14, 3.2));
  // evenly spaced and level on the way in: a long first leg made the spline dip a floor before the glass
  // through the middle of the windows (they run from 0.3 to 1.6 m), never the title sign above them
  rig.fly([camera.position.clone(), by(R + 14, 2.4), by(R + 5.5, 1.35), by(R + 1.6, 1.15), by(R, 1.17), stand],
    [cam.look.clone(), new THREE.Vector3(0, roomY + 1.1, 0), new THREE.Vector3(0, roomY + 1.0, 0), centre, centre.clone(), centre.clone()],
    Math.max(2.6, Math.min(4.0, 2.0 + far / 26)), clock, () => {
      if (activeStory !== sid || mode !== 'floor') return;
      // (FLOOR_TIMELINE) a building: on up into the wide shot, the whole floor below as its walls draw back; the camera
      // then follows the narration down to whoever speaks first (a move of your own takes it back)
      // (with "reduce motion" on nobody comes through the glass, and the wide shot is further out than the tower's: it was the
      // street you saw, till somebody near the middle had something to say)
      if (building) { reveal(); overview(); follow = true; followSpot = null; }
      else walk.begin(stand, Math.atan2(-stand.x, -stand.z));     // facing into the room
      // (CROWD_V2) the honest count: everyone who commented, the people the hall holds
      ui.card(`Floor ${rank + 1} · ${floor.story.comments ? count(floor.story.comments, 'comment') : 'no comments yet'}${v2 && stage.people > 1 ? ` · ${count(stage.people, 'person', 'people')}` : ''}`, floor.story.title);
      ui.tableLabels(spots, roomY, walkToTable, bestSpot(false));
      ui.showLabels(true); map.show(true);
      chose = ui.chosen = false;
      metNoted.clear(); lampLine.clear();
      const first = bestSpot(false);
      if (first && !first.bar && !building) lampNow.set(first, [1, 0.42, 0.1, 1]);
      // (FLOOR_TIMELINE) the floor's line along the bottom, and its narration from the moment shown (the first comment, or ?t=)
      if (building && floorMode.clock) {
        showFloorLine();
        stage.instantUntil = clock + 1.2;
        if (!recording || params.has('narrate')) floorVoice.start(builtFloor!, floorMode.clock, spots, Math.max(0, latest(floorMode.clock, floorMode.t)));
        media(floor.story.title);
        if (toMeet?.sid === sid) hearOnly(toMeet.name); else if (!recording) after(9, () => { if (nth === entering) offerTop(); });
        toMeet = null;
      }
      const empty = !spots.some((x) => !x.bar), remarks = spots.some((x) => x.bar);
      // nobody here yet (a story that's just gone up): say so, with the way on (wayOn); lean back takes it by itself. Otherwise, the
      // first time only: on a phone the ghost stick teaches walking and, a few seconds in, one line says how to go
      // somewhere; at a desk, one line, until the first walk or click
      if (empty) ui.hint(remarks ? 'Only one-liners so far: they’re at the bar' : 'Nobody has commented here yet');
      else if (walkHint && !touch) ui.hint(HINT_DESK);
      else if (walkHint && touch) after(4, () => { if (nth === entering && mode === 'floor' && walkHint) { ui.hint(HINT_TOUCH); after(8, () => unsay(HINT_TOUCH)); } });
      else ui.hint('');
      if (empty && leanBack) after(3, () => { if (mode === 'floor' && leanBack && sync.head) { const o = sync.head.tower; enterFloor(o[(o.indexOf(activeStory) + 1) % Math.min(o.length, 10)], true); } });
      if (touch && !localStorage.getItem('tohn-stick')) walk.ghost(true);
      // (a building: lean back is the camera following the floor; a shared moment opens the floor at it, on foot; only
      // a link that names a table sits you down)
      if ((leanBack || deepLinked) && (!building || deepTable)) after(deepLinked ? 1.2 : 2.4, () => { if (mode === 'floor' && !chose) sit(bestSpot()); deepLinked = false; });
      else deepLinked = false;
    });
  audio.sfx('whoosh');
  audio.setMode('floor');
  sync.watch(sid, (f) => {
    activeFloor = f;
    // (FLOOR_TIMELINE) a building keeps the order it was built in: voices that land reach its comments (the narration and
    // the tables play them); comments, people and tables that arrive meanwhile join it after the rest (floorGrow, with the
    // next frame; without LIVE, the next time you come in)
    if (building) { floorVoices(f); return; }
    if (!spots.length && f.tables.length && mode === 'floor') ui.hint('');   // (nobody was here, and now somebody is: wayOn says who)
    // the room keeps up with the floor (new turns, audio that just landed): a table you sit at next starts current
    for (const sp of spots) {
      if (sp.bar && sp.index < 0) continue;
      const k = f.tables.findIndex((t) => t.root === sp.table.root);
      if (k < 0) continue;
      const seated = mode === 'table' && director.spot === sp;
      if (seated) continue;
      if (!sp.bar) {
        // a comment that just landed on Hacker News: its author comes in by the lift (or over from their table)
        // and says it next, as they would in a real room
        const known = new Set(sp.table.turns.map((u) => u.id));
        for (const u of f.tables[k].turns) {
          if (known.has(u.id)) continue;
          mixer.breaking(sp, u);
          // (CROWD_V2) a reply just landed on HN: the hall leans in toward that table
          if (room.stage) audience.react('lean', sp.pos.x, sp.pos.z, clock + 0.3, 0.7);
          const me = you.me, parent = u.replyTo !== undefined ? f.tables[k].turns.find((x) => x.id === u.replyTo) : undefined;
          if (me && u.by === me) { mixer.spotlight(sp, u.id); ui.toast(`<b>That’s you</b>, walking in to say it`, () => walkToTable(sp)); continue; }
          if (me && parent?.by === me && !heard.has(u.id)) {
            // someone answered you: said next at its table, and brought to your ears wherever you are on the floor
            heard.add(u.id);
            mixer.spotlight(sp, u.id);
            ui.toast(`<b>${esc(u.by)}</b> replied to you`, () => walkToTable(sp));
            continue;
          }
          news(u.by);
        }
      }
      sp.table = f.tables[k]; sp.index = k;
    }
    if (mode === 'table' && !params.has('freeze')) {
      director.refresh(f);     // ?freeze: a take that live HN can't rewrite mid-shot
      if (line && lineSpot && lineSpot === director.spot) { const c = conversation(lineSpot); line = c.line; lineOthers = c.others; audience.joins(c.keys); scrubber.refresh(lineModel(line, lineOthers)); }
    }
    else if (mode === 'floor') ui.tableLabels(spots, roomY, walkToTable, bestSpot(false));
    if (mode === 'floor') prewarm(sid, 2);              // still standing here a minute on: keep the first words coming
  }, floor.rev);
}

/** Whoever you're on your way to another floor to hear (from their card) */
let toMeet: { sid: number; name: string } | null = null;
function meetOn(sid: number, name: string) {
  // (up from your table first, as Back would have it: left from there, the table's step stayed behind, and the first Back on
  // the other floor did nothing)
  onFoot(() => {
    leaveFloor();
    toMeet = { sid, name };
    after(2.9, () => { if (toMeet?.name === name && mode === 'tower') void enterFloor(sid); });
  });
}
/** A floor that would take the best part of an hour says so, and what the best of it takes: on the first few of them you come to. */
function offerTop() {
  const told = Number(localStorage.getItem('tohn-top') ?? 0), [all, top] = choices();
  if (told >= 3 || only || leanBack || mode !== 'floor' || top?.key !== 'top' || all.secs < 45 * 60) return;
  localStorage.setItem('tohn-top', String(told + 1));
  ui.toast(`All of it takes ${forHow(all.secs)}. The top ${top.ids.length} take ${forHow(top.secs)}: hear those`, () => hearSome(top));
}

/** New comments on this floor, in a note: one at a time is news; a hot thread's flood is one note every 45 seconds
 *  ("X and 3 others just commented"), never a stack of them. With something else still to hear before them (`id`: which it
 *  is, in a building), the note is the way to them now. */
let newsAt = 0, newsQ: { by: string; id: number }[] = [], newsDue = false, newsFloor = -1;
function news(by: string, id = 0) {
  if (newsFloor !== activeStory) { newsQ = []; newsFloor = activeStory; }
  newsQ.push({ by, id });
  if (newsDue) return;
  newsDue = true;
  after(Math.max(0.8, newsAt - clock), () => {
    newsDue = false; newsAt = clock + 45;
    const q = [...new Set(newsQ.map((x) => x.by))], ids = newsQ.map((x) => x.id); newsQ = [];
    if (!q.length || mode === 'tower' || newsFloor !== activeStory) return;
    const later = building && !upToDate();
    ui.toast(`${q.length === 1 ? `<b>${esc(q[0])}</b> just commented` : `<b>${esc(q[0])}</b> and ${q.length - 1} other${q.length > 2 ? 's' : ''} just commented`}${later ? ': hear it now' : q.length === 1 ? ' on Hacker News' : ''}`, later ? () => hearNew(ids) : undefined);
  });
}

let deepTable = Number(params.get('table') ?? 0);
let deepFrom = Number(params.get('from') ?? 0);
/** The table to start at: a deep link's, else the first lively one whose first words are ready (or soonest). */
function bestSpot(consume = true): TableSpot {
  const convo = spots.filter((s) => !s.bar);
  if (deepTable) { const d = spots.find((s) => s.table.root === deepTable); if (consume) deepTable = 0; if (d) return d; }
  return convo.find((s) => s.table.turns.filter((t) => t.v).length >= 2) ?? convo.find((s) => s.table.turns[0].v) ?? convo[0] ?? spots[0];
}

/** (FLOOR_TIMELINE) a high table: one person's, with nowhere to sit, so you join them at it */
const highTable = (s: TableSpot | null | undefined) => building && !!s && !s.bar && !!floorMode.plan?.tables[s.index]?.tall;
/** What you're looking at, standing by a table, `y` up: the middle of it; at a high table, as much whoever is at it. */
function facing(sp: TableSpot, y: number) {
  const one = highTable(sp) ? floorMode.plan!.tables[sp.index].seats[0] : null;
  return new THREE.Vector3(one ? (sp.pos.x + one.x) / 2 : sp.pos.x, roomY + y, one ? (sp.pos.z + one.z) / 2 : sp.pos.z);
}
/** Where you stand at a table: at its edge, toward `from`, inside the glass. In a building the edge is where whoever has the
 *  floor stands (you'd be inside them): there it's the clear lane behind them, where you can see the table past everyone. */
function standAt(sp: TableSpot, from: THREE.Vector3) {
  const round = building && !sp.bar, r = sp.radius + (round && !highTable(sp) ? 1.55 : 1.05), dx = from.x - sp.pos.x, dz = from.z - sp.pos.z;
  let a = dx * dx + dz * dz < 1e-4 ? Math.atan2(sp.pos.z, sp.pos.x || 1) : Math.atan2(dz, dx);
  if (round) a = clearest(sp.pos, r, roomY + EYE, a, { x: sp.pos.x, y: roomY + 1.1, z: sp.pos.z }, headsRound(sp, -1));
  const p = new THREE.Vector3(sp.pos.x + Math.cos(a) * r, 0, sp.pos.z + Math.sin(a) * r), out = Math.hypot(p.x, p.z);
  if (out > ROOM.R - 0.65) p.multiplyScalar((ROOM.R - 0.65) / out);
  return p;
}

/** `back`: to the comment that was being said, or waited for, as you left (an index into the floor's) */
function sit(s: TableSpot | undefined, push = false, back?: number) {
  if (!s || !activeFloor) return;
  const fromFloor = mode === 'floor';
  chose = true;
  // always the table as the floor has it now (its turns and audio move on while we stand here)
  if (!s.bar && !building) {
    const k = activeFloor.tables.findIndex((t) => t.root === s!.table.root);
    if (k >= 0) { s.table = activeFloor.tables[k]; s.index = k; }
  }
  // (FLOOR_TIMELINE) a building's table plays its comments in the order they were written (the room keeps one clock:
  // the floor's), from where the floor has got to; whoever is in its chairs now becomes an actor (the close-ups)
  let floorFrom = -1;
  if (building) floorJumpAt = clock;                    // (the room may jump to your table's moment: nobody took the lift)
  if (building && !s.bar && floorMode.clock) {
    const c = floorMode.clock, tb = c.tables[s.index], byId = new Map(s.table.turns.map((u) => [u.id, u]));
    s.table = { ...s.table, turns: Array.from(tb.said, (i) => byId.get(c.comments[i].id)!).filter(Boolean) };
    // (the newest have no voice yet, more often than not: whoever spoke just before them does. Somebody you've just seen waited
    // for there still is)
    const here = (k: number) => floorMode.here(c.comments[k].person);
    let i = back ?? seatFrom(tb, floorMode.t, (k) => (floorVoice.playing && k === floorVoice.at) || !!byId.get(c.comments[k].id)?.v, here);
    // (whoever is at your table already stays, and whoever is on their way there comes: turned back half way as you sat down,
    // they'd be called over again a moment later. The rest go back to theirs)
    floorVoice.stop(crowd.shown().filter((i) => room.bound(i) === s)); hearEveryone(); floorBefore = null; follow = false; overhead = false;
    // whoever would be speaking isn't in the room (this table's talk is over and they've gone, or it hasn't begun): the
    // room goes to where it began, and you hear it from the start. A table of empty chairs never talks
    if (i >= 0 && !here(i)) { i = tb.said[0]; floorShow(c.comments[i].at, true); }
    floorFrom = Math.max(0, i >= 0 ? s.table.turns.findIndex((u) => u.id === c.comments[i].id) : 0);
    seatLead = floorMode.t;
    seatActors(s);
  }
  if (s.bar && !s.tableOf) {
    // the bar plays its one-liners in turn, each from its own table
    const remarks = spots.filter((x) => x.bar);
    const c = remarks.reduce((v, x) => v.add(x.pos), new THREE.Vector3()).divideScalar(remarks.length);
    s = { index: -1, bar: true, pos: c, radius: 1.3, seats: remarks.flatMap((x) => x.seats),
      table: { root: -1, seated: [], standing: remarks.map((x) => x.table.turns[0].by), turns: remarks.map((x, k) => ({ ...x.table.turns[0], gapMs: k ? 750 : 0 })) },
      tableOf: new Map(remarks.map((x) => [x.table.turns[0].id, x.index])) };
  }
  // the table we leave (next table) goes back to the room where we left it; this one comes to the director from
  // where the room had got to: the conversation you were overhearing goes on
  if (mode === 'table' && director.spot && !director.spot.bar && director.spot !== s) mixer.handBack(director.spot, director.said);
  const from = s.bar ? 0 : floorFrom >= 0 ? floorFrom : mixer.take(s);
  mixer.exclude = s;
  if (walk.enabled) { rig.pos.copy(camera.position); rig.target.copy(walk.look); rig.matchLens(); walk.disable(); }
  walk.ghost(false);
  ui.aim('');
  ui.sitDown(null);
  mode = 'table'; ui.mode('table'); audio.setMode('table'); audio.sfx('sit'); ui.showLabels(false); map.show(false); awake();
  if (replyOn()) (window.requestIdleCallback ?? setTimeout)(() => replySheet().catch(() => {}));   // seated: the reply sheet, ready (it isn't in the first load)
  subLine = null; ui.subtitle(null);
  setDof(true);
  nav(`?story=${activeFloor.story.id}&table=${s.table.root}`, fromFloor && depth === 1);
  media(activeFloor.story.title, s.table.turns[0]?.by);
  // (short: it shares the bottom with the seat's controls)
  const up = highTable(s) ? 'Step away' : 'Stand up';
  document.getElementById('leave')!.textContent = up;
  ui.hint(touch ? '' : `Esc ${up.toLowerCase()} · Space pause · N next${replyOn() ? ' · R reply' : ''}`);
  // (a building has no murmur from other tables: it would be a comment from another moment)
  director.others = building ? [] : spots.filter((x) => !x.bar && x !== s).map((x) => ({ pos: x.pos, turns: x.table.turns }));
  director.jumpTo = deepFrom; deepFrom = 0;
  director.skipIds = new Set((params.get('skip') ?? '').split(',').filter(Boolean).map(Number));
  director.start(activeFloor, s, roomY, clock, from, building ? crowd.shown() : []);
  if (building) showFloorLine();
  else if (deepT !== null && timelineOn() && !s.bar) {             // a moment shared: straight there
    const k = turnAt(lineOf(s.table.turns), deepT);
    deepT = null;
    showLine(s);
    if (k > 0) seekTo(k);
  } else showLine(s);
}

/** when the table you were at last finished, and you were taken on to the next */
let takenOn = -9;
/** On to the next table, because you asked. (Asked just as you're being taken on anyway, that was it: you'd be past the next
 *  one before you had seen it, two dips into the dark with one picture between them) */
function askNext() { if (clock - takenOn > 1) nextTable(); }
function nextTable() {
  if (!director.spot) return;
  const convo = spots.filter((s) => !s.bar);
  const k = convo.findIndex((s) => s.table.root === director.spot!.table.root);
  sit(convo[(k + 1) % convo.length]);
}
director.onEnd = () => {
  if (mode !== 'table') return;
  const convo = spots.filter((s) => !s.bar && s.table.turns.some((t) => t.v));
  const k = convo.findIndex((s) => s.table.root === director.spot?.table.root);
  if (leanBack && sync.head && (k < 0 || k >= Math.min(convo.length, 3) - 1)) {
    // done with this floor's best tables: ride to the next floor down the ranking
    const order = sync.head.tower, next = order[(order.indexOf(activeStory) + 1) % Math.min(order.length, 10)];
    leaveFloor();
    after(2.9, () => enterFloor(next));
  } else { takenOn = clock; nextTable(); }
};
director.onNewReply = (by) => ui.toast(you.me && by === you.me ? '<b>That’s you</b>, by the lift: here it comes' : `<b>${esc(by)}</b> just replied on Hacker News`);

/** Up from the table and on your feet beside it, facing it: the room plays on, this table where you left it. */
function standUp() {
  leanBack = false;
  hideLine();
  const sp = director.spot, said = director.said, table = sp ?? { pos: new THREE.Vector3(0, 0, 0), radius: 0.6 } as TableSpot;
  let at = standAt(table, camera.position);
  // (a building: nobody goes anywhere because you got up. They're at their ease, and back in the audience a little later, as
  // after any comment on the floor; swapped at once, somebody who had come over to say something was gone from in front of
  // you. And whoever was on their feet, saying it, you still face)
  const acting = building ? crowd.shown() : [], who = director.line?.who ?? -1;
  const heard = acting.includes(who), face = heard && !crowd.people[who].pose.seated ? crowd.headPos(who) : facing(table, highTable(sp) ? 1.25 : 1.0);
  // (their face: a close-up is taken from inside the circle, and up toward the camera from there was up behind them)
  if (heard && facesAway(at, crowd.headPos(who), table.pos)) at = standAt(table, followAim(table, who, director.line!.turn, new THREE.Vector3()));
  // (well inside the picture: a phone held upright sees little to either side of the middle of a table)
  if (heard) {
    const from = walk.near(at, 0.2), way = toSee(from, face, crowd.headPos(who), Math.atan(0.5 * Math.tan(rig.halfWidth(56)))), far = Math.hypot(face.x - from.x, face.z - from.z);
    face.x = from.x + Math.sin(way) * far; face.z = from.z + Math.cos(way) * far;
  }
  if (building) lastNear = sp;                           // (and its lamp stays on over you both)
  director.stop(acting); setDof(false);
  if (!building && sp && !sp.bar) mixer.handBack(sp, said);
  mixer.exclude = null;
  mode = 'floor'; ui.mode('floor'); audio.setMode('floor'); awake();
  ui.hint('');
  // (FLOOR_TIMELINE) on your feet: the floor's line again (no table lit on it), and the floor's narration from here
  if (building && builtFloor && floorMode.clock) { showFloorLine(); floorVoice.start(builtFloor, floorMode.clock, spots, Math.max(0, latest(floorMode.clock, floorMode.t)), acting); floorVoice.linger(acting); }
  const { stand, look, begin, steer } = landing(at, face);
  rig.pos.copy(camera.position);
  // (the signs and the map as you rise, whatever becomes of the way up: they came with the landing, and a hand on the
  // line, up over the hall instead, left you without them)
  ui.tableLabels(spots, roomY, walkToTable, bestSpot(false)); ui.showLabels(true); map.show(true);
  if (hearNext) { const go = hearNext; hearNext = null; go(); return; }     // (off to hear someone: the camera goes there, not to your feet)
  // (up over whoever is between: they've stood closer round since you sat down. And beside the lamp, not through it)
  const via = past(table.pos, camera.position, stand, 0.6);
  moveCam([camera.position.clone(), new THREE.Vector3(via.x, roomY + (building ? 2.15 : EYE), via.z), stand], [rig.target.clone(), look, look], 1.3, () => { if (mode === 'floor' && !follow) begin(); }, steer);
}

/** The way from `p`, in this room, out through the tower's windows, backwards (`at`: so far behind you, so high): over
 *  everybody's heads, if it's any distance and there's room for that under the ceiling, or straight. Null: there isn't one. A
 *  hall is wider and higher than the tower: from out there, or up there, it's through a wall; and it's never through anybody. */
function wayOut(p: THREE.Vector3, at: (r: number, h: number) => THREE.Vector3) {
  const cr = Math.hypot(p.x, p.z);
  if (cr > (building ? hallView.uClip.value : R)) return [];   // (you were still on your way in: just back again)
  if (cr > R - 0.3 || p.y > roomY + 2.6) return null;
  const exit = at(R, 1.65), far = Math.hypot(exit.x - p.x, exit.z - p.z), over = (k: number) => p.clone().lerp(exit, k).setY(roomY + 2.4);
  const ways = far > 2.5 && building && hallView.height > 2.8 ? [far < 5 ? [over(0.5)] : [over(1.6 / far), over(1 - 1.6 / far)], []] : [[]];
  return ways.map((up) => [...up, ...(far > 0.5 ? [exit] : []), at(R + 6, 2.3)]).find((way) => berth([p, ...way]) >= 0) ?? null;
}
/** Back out through the glass, still facing the room: the tower comes into view as you pull away, and the glass closes
 *  behind you before the room goes (frame() clears it once you're well out). If there's no way out like that, the screen dips
 *  and you're outside. */
function leaveFloor() {
  entering++;
  hideLine(); find.close(false); toMeet = null;
  // (a drag in hand ends with the line, and there's no floor to go back to: it used to start the narration again, over the tower)
  if (building) { floorVoice.stop(); hearEveryone(); hideFloorLine(); floorBefore = null; follow = false; overhead = false; }
  const look0 = walk.enabled ? walk.look.clone() : rig.target.clone();
  director.stop(building ? crowd.shown() : []); setDof(false); mixer.exclude = null;
  nav(location.pathname, false);
  const left = activeStory;
  if (activeStory >= 0) sync.unwatch(activeStory);
  activeStory = -1; activeFloor = null;
  mode = 'tower'; ui.mode('tower'); audio.setMode('tower'); awake();
  hallSound.leave();
  walk.disable(); walk.ghost(false); ui.aim('');
  ui.floorHeader(null); ui.clearLabels(); map.show(false); ui.hint(''); ui.sitDown(null); ui.profile(null);
  subLine = null; ui.subtitle(null);
  const r = Math.max(0, sync.head?.tower.indexOf(left) ?? cam.rank);
  focusSid = sync.head?.tower[r] ?? focusSid;
  if (tower.slotOf.has(left)) doorSlot = tower.slotOf.get(left)!;
  showFocus();                                             // (come by a link, or from another floor, you had the last one's card till you were out, and a button to this)
  // backwards, the way you're facing: the room, and then the tower, are in front of you all along. (It used to be out through
  // the glass on your side of the room, and from a table by the window you looked at the night until you'd turned round)
  const p = camera.position.clone(), dir = new THREE.Vector3(p.x - look0.x, 0, p.z - look0.z);
  if (dir.lengthSq() < 1e-4) dir.set(Math.sin(cam.theta), 0, Math.cos(cam.theta));
  const by = windows(Math.atan2(dir.x, dir.z))[0], at = (r: number, h: number) => new THREE.Vector3(Math.sin(by) * r, roomY + h, Math.cos(by) * r), { pos, look } = cam.poseAt(r, by);
  // (with the tower's camera close to it, a big hall's walls were further out than you were: you were still in it)
  const land = () => { if (mode === 'tower') { if (building) hallView.shut(); cam.resume(r, by); reorder(true); } };
  rig.pos.copy(p); rig.target.copy(look0); rig.matchLens(); rig.fovTarget = 45;
  const way = wayOut(p, at);
  if (way || rig.still) {
    rig.fly([p, ...(way ?? []), pos], [look0, look], 2.8, clock, land, undefined, true);
    // (its walls close in as you go. They were the tower's from the first frame: everything further out than its glass, tables,
    // people, half the floor, was gone from in front of you before you had moved)
    if (building && !rig.still) hallView.close(clock, Math.max(0.35, rig.until((q) => Math.hypot(q.x, q.z) > R)));
  } else {
    const out = at(R + 2, 1.6);                            // just outside the windows, looking in, and still backing away
    rig.cut(out, at(0, 1.2), 0, clock + DARK, () => { if (building) hallView.shut(); rig.fly([out, at(R + 9, 2.4), pos], [at(0, 1.2), look], 2.4, clock, land, undefined, true); });
  }
  audio.sfx('whoosh');
}

fingersPress();
document.getElementById('back')!.onclick = () => { if (only) { heardEnough(); return; } leanBack = false; stepOut(mode === 'table' ? 2 : 1); };
document.getElementById('lean')!.onclick = () => {
  audio.ensure();
  const h = sync.head;
  if (!h) return;
  leanBack = true;
  const busiest = h.tower.slice(0, 10).reduce((a, b) => ((h.act[b] ?? 0) > (h.act[a] ?? 0) ? b : a), h.tower[0]);
  enterFloor(busiest, true);
};
document.getElementById('leave')!.onclick = () => stepOut(1);
document.getElementById('next')!.onclick = askNext;
pauseButton.onclick = () => (mode === 'table' ? director : floorVoice).togglePause();
document.getElementById('skip')!.onclick = () => skip(1);
latestButton.onclick = hearLatest;
if (!matchMedia('(hover: none)').matches) document.getElementById('skip')!.insertAdjacentHTML('beforeend', ' <kbd>J</kbd>');
/** the sheet: a word to look for, a person, or what there is to hear (find.ts) */
const find = new Find({
  story: () => activeStory, choices, hearing: () => (mode === 'table' ? '' : only?.key ?? 'all'), people: () => (floorMode.clock?.people ?? []).map((p) => ({ name: p.name, said: p.comments })),
  about: (id) => { const x = floorMode.clock?.comments[floorMode.clock.byId.get(id) ?? -1], u = x && spots[x.table]?.table.turns.find((u) => u.id === id); return u ? { by: x.by, when: sayIn(x.at), secs: lasts([u]) } : null; },
  hear: (w) => { if (w.key === 'top') localStorage.setItem('tohn-top', '9'); hearSome(w); }, everyone: askEveryone, person: hearOnly,
  go: (id) => { const i = floorMode.clock?.byId.get(id); if (i !== undefined) hearFrom(i); },
}, document.getElementById('look')!);
/** (a hand on the mouse, first person: the mouse is yours again, to press things with) */
function look() { if (!building || mode === 'tower') return; if (walk.locked) document.exitPointerLock(); ui.profile(null); find.show(); }
document.getElementById('look')!.onclick = () => (find.open ? find.close() : look());
/** Is Space somebody else's? A field's, or the button's that the Tab key is on. One that was clicked keeps the focus too, and
 *  there it's still the pause: it isn't pressed a second time */
let tabbed = false;
addEventListener('pointerdown', () => { tabbed = false; }, true);
const spaceTaken = (on: EventTarget | null) => !!(on as HTMLElement | null)?.closest?.(tabbed ? 'button, input, textarea' : 'input, textarea');
addEventListener('keydown', (e) => {
  if (reply?.open) { if (e.key === 'Escape') reply.escape(); return; }      // typing a reply never drives the room
  if (e.key === 'Tab') tabbed = true;
  // (an Esc that gave the mouse back is only that: it doesn't also leave the floor)
  if (e.key === 'Escape' && document.body.classList.contains('card-open')) { ui.profile(null); return; }   // one thing at a time
  if (e.key === 'Escape' && map.opened) { map.open(false); return; }
  if (e.key === 'Escape') { if (walk.locked || performance.now() - walk.unlockedAt < 500) return; if (mode === 'table') stepOut(1); else if (only) heardEnough(); else if (mode === 'floor') { leanBack = false; stepOut(1); } }
  else if (e.key === ' ' && (mode === 'table' || (mode === 'floor' && building)) && !spaceTaken(e.target)) { e.preventDefault(); (mode === 'table' ? director : floorVoice).togglePause(); }
  else if (line && mode === 'table' && /^(ArrowLeft|ArrowRight|Home|End)$/.test(e.key) && !(e.target as HTMLElement)?.closest?.('[role=slider], input, textarea')) {
    // (seated, the arrows step through the conversation: one comment, ten with Shift; Home and End: its ends)
    e.preventDefault();
    // (from where the keys have got to, while a step is still settling: → then Shift+→ is eleven, not ten)
    const p = director.position(), from = keyTo >= 0 ? keyTo : p?.k ?? 0, now = line.moments[from]?.start ?? 0;
    const k = e.key === 'Home' ? 0 : e.key === 'End' ? line.moments.length - 1 : turnAt(line, stepFrom(line, now, (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 10 : 1)));
    keyTo = k;
    scrubber.setTime(line.moments[k].start, false);
    audience.playhead(k);
    clearTimeout(keySeek);
    keySeek = window.setTimeout(() => { keyTo = -1; seekTo(k); }, 350);
  }
  else if ((e.key === 'n' || e.key === 'N') && mode === 'table') askNext();
  else if (/^[jk]$/i.test(e.key) && mode !== 'tower' && !e.metaKey && !e.ctrlKey && !e.altKey && !(e.target as HTMLElement)?.closest?.('input, textarea')) skip(/j/i.test(e.key) ? 1 : -1);
  else if (building && mode === 'table' && /^Arrow(Left|Right)$/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey && !(e.target as HTMLElement)?.closest?.('[role=slider], input, textarea')) { e.preventDefault(); skip(e.key === 'ArrowRight' ? 1 : -1); }
  else if (e.key === '/' && building && mode !== 'tower' && !e.metaKey && !e.ctrlKey && !e.altKey && !(e.target as HTMLElement)?.closest?.('input, textarea')) { e.preventDefault(); look(); }
  else if (e.key === 'm' || e.key === 'M') audio.setMuted(!audio.muted);
  else if ((e.key === 'r' || e.key === 'R') && replyOn() && !e.metaKey && !e.ctrlKey && !e.altKey && !reply?.open && !(e.target as HTMLElement)?.closest?.('input, textarea')) {
    e.preventDefault();
    if (mode === 'table') replyHere();
    else if (mode === 'floor' && walk.locked) { const a = aimAt(innerWidth / 2, innerHeight / 2); const who = nameAt(a); if (who) replyTo(who); }
  }
  else if (mode === 'tower' && cam.enabled && (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'Enter') && document.activeElement?.id !== 'elevator') {
    e.preventDefault();
    if (e.key === 'Enter') { if (focusSid >= 0) enterFloor(focusSid, true, true); return; }
    cam.focus(cam.rank + (e.key === 'ArrowUp' ? -1 : 1));
  }
});

// hover (a mouse: touch has no hover, so a tap on the tower focuses first) and taps in the room
const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
let hoverSlot = -1, downAt = 0, downXY = [0, 0], hoverAt = 0;
renderer.domElement.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse' || cam.dragging) return;
  ptr.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(ptr, camera);
  if (mode === 'floor') {
    if (walk.locked || performance.now() - hoverAt < 50) return;   // captured: the dot aims instead; else 20 checks a second
    hoverAt = performance.now();
    // someone under the mouse: their name, and a click opens their card; a table: a click walks over; open floor:
    // a click takes the mouse (first person)
    const a = aimAt(e.clientX, e.clientY);
    renderer.domElement.style.cursor = a.kind ? 'pointer' : 'crosshair';
    ui.aim(nameAt(a) ?? '');
    const tag = document.getElementById('aim')!;
    if (nameAt(a)) { tag.style.left = `${e.clientX}px`; tag.style.top = `${e.clientY + 18}px`; }
    return;
  }
  if (mode !== 'tower' || !cam.enabled) return;
  const theirs = tower.hn(ray);
  tower.point(theirs);
  if (theirs) { tower.over.project(camera); ui.tip(hn(theirs.to), (tower.over.x + 1) / 2 * innerWidth, (1 - tower.over.y) / 2 * innerHeight); renderer.domElement.style.cursor = 'pointer'; return; }
  const slot = ray.intersectObject(tower.floors)[0]?.instanceId ?? -1;
  const sid = slot >= 0 ? tower.slots[slot].sid : null;
  const h = sync.head;
  if (slot !== hoverSlot) hoverSlot = slot;
  if (sid !== null && sid !== focusSid && h?.stories[sid]) {
    const s = h.stories[sid];
    ui.tip({ rank: h.tower.indexOf(sid) + 1, title: s[0], url: s[4], score: s[1], comments: s[2], act: h.act[sid] ?? 0 }, e.clientX, e.clientY);
  } else ui.tip(null);
  renderer.domElement.style.cursor = sid !== null ? 'pointer' : 'grab';
});
renderer.domElement.addEventListener('pointerleave', () => { ui.tip(null); tower.point(null); });
// (looking round isn't choosing: only walking somewhere, a sign, the map or sitting down puts "start here" away)
renderer.domElement.addEventListener('pointerdown', (e) => { downAt = performance.now(); downXY = [e.clientX, e.clientY]; });
// at a table, a tap on someone opens their card
renderer.domElement.addEventListener('pointerup', (e) => {
  if (mode !== 'table' || performance.now() - downAt > 400 || Math.hypot(e.clientX - downXY[0], e.clientY - downXY[1]) > 8) return;
  ptr.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(ptr, camera);
  const who = whoUnder();
  if (who) showProfile(who);
});
const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hitPoint = new THREE.Vector3(), seenHead = new THREE.Vector3(), rayFrom = new THREE.Vector3();
/** Who's under the ray: someone, or the card with their name on it, whichever is nearer. */
function whoUnder(): string | null {
  const i = crowd.pick(ray), a = i < 0 && room.stage ? audience.pick(ray.ray) : -1, card = building ? cards.pick(ray.ray) : null;
  if (i >= 0) crowd.headPos(i, seenHead); else if (a >= 0) { audience.headAt(a, seenHead); seenHead.y += roomY; }
  if (card && ((i < 0 && a < 0) || seenHead.distanceTo(ray.ray.origin) > card.far)) return floorMode.plan!.people[card.who].name;
  return i >= 0 ? crowd.people[i].name : a >= 0 ? audience.names[a] : null;
}
/** What's at a point on the screen: someone, a table, or the floor (and where). */
function aimAt(x: number, y: number): { kind: 'person'; name: string } | { kind: 'table'; spot: TableSpot } | { kind: 'floor' | null; at?: THREE.Vector3 } {
  ptr.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
  ray.setFromCamera(ptr, camera);
  const name = whoUnder();
  if (name) return { kind: 'person', name };
  if (building) {
    const hit = floorMode.plan && tableUnder(floorMode.plan, rayFrom.copy(ray.ray.origin).setY(ray.ray.origin.y - roomY), ray.ray.direction, (t) => (t.tall ? TALL_TOP : TABLE_TOP));
    if (hit && ui.asOf?.(spots[hit.table])) return { kind: 'table', spot: spots[hit.table] };
  } else {
    const hit = ray.intersectObject(interior.tableMesh)[0], sp = hit?.instanceId !== undefined ? spots.filter((x) => !x.bar)[hit.instanceId] : undefined;
    if (sp && hit.distance < 14) return { kind: 'table', spot: sp };
  }
  floorPlane.constant = -roomY;
  return { kind: null, at: ray.ray.intersectPlane(floorPlane, hitPoint) ? hitPoint.clone() : undefined };
}
/** has `name` said something at one of this room's tables (so R can answer it here)? */
function canReply(name: string) { return replyOn() && spots.some((s) => !s.bar && s.table.turns.some((t) => t.by === name)); }
/** whoever is at a point on the screen, by name */
function nameAt(a: ReturnType<typeof aimAt>) { return a.kind === 'person' ? a.name : null; }
/** (led, the camera is with whoever is speaking, not with whoever began the table: naming them would puzzle) */
function offerSeat(t: TableSpot | null) {
  const on = t || spots.length || !walk.enabled ? null : wayOn();
  seatOffered = !!(t || on);
  ui.sitDown(t ? { label: highTable(t) ? `Join ${t.table.turns[0]?.by}` : walk.enabled ? `Sit down with ${t.table.turns[0]?.by}` : 'Sit down here', go: () => sit(t, true), key: !touch } : on);
}
/** On a floor nobody had commented on when you came: in to the first who has, once they can be heard; till then, on to the next
 *  floor down with people on it. (It used to say new comments walk in by the lift. Nobody did: a floor with no tables has none
 *  to add them to.) */
function wayOn() {
  const first = activeFloor?.tables.flatMap((t) => t.turns).find((u) => u.v), h = sync.head;
  if (first) return { label: `${first.by} just commented: listen in`, go: () => { void enterFloor(activeStory); } };
  if (!h) return null;
  const { tower: ids, people = {} } = h, here = ids.indexOf(activeStory), k = ids.map((_, n) => (here + 1 + n) % ids.length).find((n) => people[ids[n]]);
  return k === undefined ? null : { label: `On to floor ${k + 1} · ${count(people[ids[k]], 'person', 'people')}`, go: () => { void enterFloor(ids[k]); } };
}
let seatOffered = false;
/** the table you're standing beside (close enough to sit), if any */
function nearTable() {
  let best: TableSpot | null = null, bd = building ? 1.9 : 1.45;      // (a building's: anywhere in a table's lane)
  for (const s of spots) { if (s.bar) continue; const d = Math.hypot(s.pos.x - walk.pos.x, s.pos.z - walk.pos.z) - s.radius; if (d < bd) { bd = d; best = s; } }
  return best;
}
/** the table to sit down at from here: the one you stand beside or, led, the one the camera has come to */
function beside() { return walk.enabled ? nearTable() : follow && !rig.busy(clock) ? followSpot : null; }
walk.onTap = (x, y) => {
  const a = aimAt(x, y);
  if (a.kind !== 'person') { chose = ui.chosen = true; unsay(HINT_TOUCH); }
  if (a.kind === 'person') { walk.release(); showProfile(a.name); return; }
  if (a.kind === 'table') {
    if (beside() === a.spot) sit(a.spot, true);                                 // already beside it: sit down
    else walkToTable(a.spot);
    return;
  }
  if (!a.at) return;
  if (walk.enabled) { walk.goTo(a.at); return; }
  floorLand(a.at, Math.atan2(a.at.x - camera.position.x, a.at.z - camera.position.z));   // (led: you're set down there, looking on)
};

// ---------------------------------------------------------------- commenters: who they are
const portrait = new Portrait(renderer, scene, rim);
/** a picture of someone as they are right now, if they're in the room */
function pictureOf(name: string) {
  const at = new THREE.Vector3(), i = crowd.index(name), p = crowd.people[i], a = room.stage ? stage.ix.get(name) ?? -1 : -1;
  let yaw = 0;
  if (mode === 'tower') return null;
  if (p && !p.hidden) { crowd.headPos(i, at); yaw = crowd.headWay(i).way; }
  else if (a >= 0 && audience.present(a)) { audience.headAt(a, at); at.y += roomY; yaw = audience.places[a].facing + audience.headTurn(a, clock).yaw; }
  else return null;
  // (who is drawn, and how finely, is worked out for the lens that's looking: this one, and then ours again)
  return portrait.take(at, yaw, (lens, clear) => { crowd.view(lens, clear, i); if (a >= 0) audience.forPhoto(lens, clock, clear); });
}
// (one voice each, wherever they speak: the first time you hear somebody here whom you've heard on another floor, it says so,
// for as long as it takes to read: a comment is several captions, and a skip has the first one up before the voice)
const known = new Heard((() => { try { return localStorage; } catch { return null; } })()), again = { name: '', on: 0, says: '', till: 0 };
ui.again = (name) => {
  if (name === again.name && activeStory === again.on && clock < again.till) return again.says;
  const was = activeStory < 0 ? 0 : known.hear(name, activeStory), floor = was ? (sync.head?.tower.indexOf(was) ?? -1) + 1 : 0;
  Object.assign(again, { name, on: activeStory, says: floor ? `heard on floor ${floor}` : '', till: clock + 10 });
  return again.says;
};
const profiles = new Map<string, Promise<unknown>>();
function showProfile(name: string, prefer?: number) {
  const here = spots.filter((s) => s.table.turns.some((t) => t.by === name));
  const said = here.reduce((n, s) => n + s.table.turns.filter((t) => t.by === name).length, 0);
  let p = profiles.get(name);
  if (!p) {
    // busy writing other cards: once more after a moment. Nothing at all: the card stays, without the summary
    const ask = (again: boolean): Promise<unknown> => get(`/profile/${encodeURIComponent(name)}`, 60)
      .then((r) => (r.ok ? r.json() : r.status === 503 && again ? new Promise((ok) => setTimeout(ok, 3000)).then(() => ask(false)) : null))
      .catch(() => null);
    p = ask(true);
    profiles.set(name, p);
    p.then((x) => { if (!x) profiles.delete(name); });
  }
  ui.meet(name);
  ui.picture(name, pictureOf(name));
  // the card leads somewhere: to their table (the nearest one they've spoken at), when that's not where you are
  const near = here.slice().sort((a, b) => Math.hypot(a.pos.x - walk.pos.x, a.pos.z - walk.pos.z) - Math.hypot(b.pos.x - walk.pos.x, b.pos.z - walk.pos.z))[0];
  const go = mode === 'floor' && near && nearTable() !== near ? () => walkToTable(near) : undefined;
  const hear = building && said && only?.by !== name ? () => hearOnly(name) : undefined;
  const answer = said && replyOn() ? () => replyTo(name, prefer) : undefined;
  // (and to the other floors they're talking on, in the voice you know them by)
  const also = (on: [number, number][] = []) => on.flatMap(([sid, n]) => {
    const floor = (sync.head?.tower.indexOf(sid) ?? -1) + 1;
    return sid === activeStory || !floor ? [] : [{ floor, title: sync.head!.stories[sid]?.[0] ?? '', said: n, go: () => meetOn(sid, name) }];
  }).sort((a, b) => a.floor - b.floor).slice(0, 3);
  ui.profile({ name, said, tables: here.length, go, hear, reply: answer, data: null });
  p.then((data) => ui.profile({ name, said, tables: here.length, go, hear, reply: answer, also: also((data as { on?: [number, number][] } | null)?.on), data: (data ?? {}) as never }, true));
}
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); ui.resized(); showFocus(); });

/** (a layer of the scene: what's being tried on, and the lights) */
const BACKSTAGE = 31;
/** how many things are still off stage (for checks) */
let backstage = 0;
/**
 * Everything indoors (the clearing glass, the hall, its people and their faces, the names on the tables) is made ready while
 * you're still outside: flying in, sitting down and getting up never wait for a shader. In the order it's needed, and a few
 * at a time: asked for all at once, whatever the browser itself has to draw waits in line behind them (on a cold machine,
 * seconds without a frame just after the door was opened). Each is then drawn once, into one pixel nobody sees: a driver
 * leaves the last of a shader, and sending the thing it draws, until the first time it's really used.
 *
 * Until it's ready a thing is in the scene, but off stage: whoever is quicker than all this (a link straight to a floor, a
 * slow machine) sees it appear a moment later. Built in the frame they first came into view, the last of them held that
 * frame up for three seconds.
 */
async function warmShaders() {
  const hall = floorOn(), v2 = !hall && crowdV2(), gal = v2 ? interior.warmGalleries() : null, target = scenePass.renderTarget;
  // (what shares a material shares its shader)
  const sets = new Map<unknown, THREE.Mesh[]>();
  for (const o of [tower.door, ...(hall ? [hallView.group, hallAudience.group] : v2 ? [interior.group, audience.group] : [interior.group]), crowd.group, walk.marker]) o.traverse((x) => {
    if (!('material' in x)) return;
    x.layers.disableAll();
    const s = sets.get(x.material); if (s) s.push(x as THREE.Mesh); else sets.set(x.material, [x as THREE.Mesh]);
  });
  scene.traverse((o) => { if ((o as THREE.Light).isLight) o.layers.enable(BACKSTAGE); });
  const all = [...sets.values()];
  backstage = all.length;
  /** `some`, and nothing else, is there to be seen for as long as `f` runs (never when a frame could show it), and drawn into
   *  what the scene is drawn into (a shader is built for that) */
  const on = <T>(some: THREE.Mesh[], f: () => T) => {
    const undo: (() => void)[] = [], put = <O, K extends keyof O>(o: O, k: K, v: O[K]) => { const was = o[k]; if (was !== v) { o[k] = v; undo.push(() => { o[k] = was; }); } };
    for (const o of some) {
      for (let p: THREE.Object3D | null = o; p; p = p.parent) put(p, 'visible', true);
      put(o as THREE.Object3D, 'frustumCulled', false);
      const g = o.geometry as THREE.InstancedBufferGeometry, im = o as THREE.InstancedMesh;
      if (g.isInstancedBufferGeometry && !g.instanceCount) put(g, 'instanceCount', 1);
      if (im.isInstancedMesh && !im.count) put(im, 'count', 1);
      o.layers.enable(BACKSTAGE);
    }
    camera.layers.set(BACKSTAGE); renderer.setRenderTarget(target);
    try { return f(); } finally { renderer.setRenderTarget(null); camera.layers.set(0); for (const o of some) o.layers.disable(BACKSTAGE); for (const u of undo) u(); }
  };
  // (WebGPU builds them on threads of their own)
  const few = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 3 : 1;
  while (all.length) {
    const some = all.splice(0, few).flat();
    try {
      await on(some, () => renderer.compileAsync(scene, camera));
      // (a picture between one lot and the next, always: three.js waits for one only after 8 ms of building, and not for long)
      await new Promise((r) => requestAnimationFrame(r));
      if (mode === 'tower') on(some, () => { target.viewport.set(0, 0, 1, 1); try { renderer.render(scene, camera); } finally { target.viewport.set(0, 0, target.width, target.height); } });
    } catch { /* then it's built when it's first drawn */ }
    for (const o of some) o.layers.set(0);
    backstage = all.length;
  }
  gal?.removeFromParent();
}

// ---------------------------------------------------------------- the lock screen and control centre: what's playing
function media(title: string, by?: string) {
  const ms = navigator.mediaSession;
  if (!ms || recording || typeof MediaMetadata === 'undefined') return;
  ms.metadata = new MediaMetadata({ title, artist: by ? `${by} and others, on Tower of HN` : 'Tower of HN', album: 'Hacker News, live' });
}
if (navigator.mediaSession && !recording) {
  const ms = navigator.mediaSession;
  const toggle = (want: boolean) => {
    if (mode === 'table' && director.paused === want) director.togglePause();
    else if (mode === 'floor' && building && floorVoice.playing && floorVoice.paused === want) floorVoice.togglePause();
  };
  ms.setActionHandler('play', () => { toggle(true); audio.wake(); });
  ms.setActionHandler('pause', () => toggle(false));
  for (const [key, by] of [['nexttrack', 1], ['previoustrack', -1]] as const) try { ms.setActionHandler(key, () => skip(by)); } catch { /* not offered */ }
}

// ---------------------------------------------------------------- the screen stays on while there's something to hear
// (phones dim and lock after half a minute untouched, which ended conversations mid-sentence)
let wake: { release(): Promise<void> } | null = null;
async function awake() {
  const want = mode !== 'tower' || leanBack;
  const wl = (navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void>; addEventListener(e: string, f: () => void): void }> } }).wakeLock;
  if (!wl || recording) return;
  if (want && !wake && document.visibilityState === 'visible') {
    try { const w = await wl.request('screen'); wake = w; w.addEventListener('release', () => { if (wake === w) wake = null; }); } catch { /* refused (battery saver): the old behaviour */ }
  } else if (!want && wake) { const w = wake; wake = null; w.release().catch(() => {}); }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') awake(); });

// ---------------------------------------------------------------- the sound, taken away
// a phone takes it for a call, an alarm, another app, and doesn't always give it back: a hall of people talking, and not a word.
// Coming back to the page fetches it, or the next touch (or the play button on the lock screen), unless it was here that it
// was put on hold
const onHold = () => (mode === 'table' ? director.paused : floorVoice.paused);
if (!recording) for (const k of ['visibilitychange', 'touchend', 'click', 'keydown']) addEventListener(k, () => { if (!document.hidden && !onHold()) audio.wake(); }, { capture: true, passive: true });

// ---------------------------------------------------------------- the neon sign
// it catches when you come in, stutters, holds; now and then its orange "of" buzzes. Steady if motion is reduced.
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const neon = { at: -1, buzzAt: 9, n: 0 };
function neonTick(now: number) {
  if (neon.at < 0) { uNeon.value = uNeonOf.value = 0; return; }
  if (reduceMotion) { uNeon.value = uNeonOf.value = 1; return; }
  const k = now - neon.at;
  const step = (seq: [number, number][]) => seq.reduce((v, [t, x]) => (k >= t ? x : v), 0);
  let base = step([[0, 0], [0.12, 1], [0.2, 0.15], [0.3, 0.85], [0.36, 0.2], [0.5, 1]]);
  let of = step([[0, 0], [0.55, 0.4], [0.62, 0], [0.7, 1]]);
  if (now > neon.buzzAt) { neon.buzzAt = now + 7 + ((neon.n++ * 7919) % 9); }
  const b = now - (neon.buzzAt - 7 - (((neon.n - 1) * 7919) % 9));
  if (k > 1 && b >= 0 && b < 0.49) of = [1, 0.2, 1, 0.35, 1, 0.1, 1][Math.floor(b / 0.07)] ?? 1;
  const hum = 1 + Math.sin(now * 37) * 0.015;
  base *= hum; of *= hum;
  uNeon.value = base; uNeonOf.value = of;
}

// ---------------------------------------------------------------- the loop
const fwd = new THREE.Vector3(), focusAt = new THREE.Vector3();
let aimTick = 0, lampTick = 0, rowToastAt = 0;
let lastNear: TableSpot | null = null;
/** On foot, the table you're with is subtitled (as the one you sit at is): you can follow it, and see how it's said. */
let subLine: object | null = null;
function walkSubtitles() {
  const fl = building ? floorVoice.current() : null;
  const l = building ? fl : mixer.focus ? mixer.speaking(mixer.focus) : null;
  if (l === subLine) return;
  subLine = l;
  if (!l) { ui.subtitle(null); return; }
  const look = crowd.people[l.who]?.look;
  const turnsHere = fl ? fl.spot.table.turns : mixer.focus!.table.turns;
  const to = l.clip.who === l.turn.by && l.turn.replyTo ? turnsHere.find((u) => u.id === l.turn.replyTo)?.by : undefined;
  const { name, quoting } = sayer(l.clip, l.turn.by, crowd.people[l.who]?.name), turn = l.turn;
  ui.subtitle({ name, to, quoting, text: l.clip.t, clip: l.clip, color: look ? `#${look.outfit.clone().lerp(new THREE.Color(1, 1, 1), 0.45).getHexString()}` : '#ff9a3c', emotion: l.side.emotion, stance: l.side.stance, intensity: l.side.intensity,
    you: !!you.me && name === you.me, onWho: () => showProfile(name, turn.by === name ? turn.id : undefined) });
}
/** Each table's lamp wears its mood: a hot line (a row, laughter) flares on its first frame and settles warm; quiet
 *  moods stay quiet (cool light pools badly in a warm room); a table's history is only a faint tint. A row breaking
 *  out across the room is heard (palms on a table) and gets a note; so does someone you've met, talking elsewhere. */
const lampNow = new Map<TableSpot, [number, number, number, number]>();
const lampLine = new Map<TableSpot, object | null>();
const HOT = new Set(['heated', 'tense', 'playful', 'upbeat']);
let noteAt = 0;
const metNoted = new Set<string>();
function lampMoods(dt: number) {
  let k = 0;
  for (const s of spots) {
    if (s.bar) continue;
    const line = mode === 'table' && director.spot === s ? director.line : mixer.speaking(s);
    const cur = lampNow.get(s) ?? [1, 0.9, 0.8, 0];
    let rgb: [number, number, number] = MOOD.calm.rgb, a = 0;
    const fresh = !!line && lampLine.get(s) !== line.turn;   // a new comment started here (per comment, not per clip)
    if (fresh && you.me && line!.turn.by === you.me) { cur[0] = 1; cur[1] = 0.42; cur[2] = 0.1; cur[3] = 0.95; }   // there you are
    if (line) {
      const m = moodOf(line.side.emotion, line.side.stance, line.side.intensity);
      if (m !== 'calm') {
        rgb = MOOD[m].rgb; a = HOT.has(m) ? 0.55 : 0.3;
        if (fresh && HOT.has(m)) { cur[0] = rgb[0]; cur[1] = rgb[1]; cur[2] = rgb[2]; cur[3] = 0.95; }
      }
      const away = mode === 'floor' && s !== mixer.focus, d = Math.hypot(s.pos.x - walk.pos.x, s.pos.z - walk.pos.z);
      if (fresh && away && m === 'heated' && (line.side.intensity ?? 0) >= 0.6) {
        if (d < 9) audio.sfxAt('thump', { x: s.pos.x, y: roomY + 0.76, z: s.pos.z }, audio.now() + 0.05);
        if (d > 2.5 && clock > rowToastAt && clock > noteAt) {
          rowToastAt = clock + 90; noteAt = clock + 20;
          const sp = s, row = rowOf(s.table.turns);
          ui.toast(row ? `<b>${esc(row[0])}</b> ⇄ <b>${esc(row[1])}</b> are going at it` : `<b>${esc(line.turn.by)}</b> is getting heated at a table nearby`, () => walkToTable(sp));
        }
      } else if (fresh && away && d > 2.5 && ui.met.has(line.turn.by) && !metNoted.has(line.turn.by) && clock > noteAt) {
        metNoted.add(line.turn.by); noteAt = clock + 20;
        const sp = s;
        ui.toast(`<b>${esc(line.turn.by)}</b> is talking at a table nearby (you met them)`, () => walkToTable(sp));
      }
    } else { const m = tableMood(s.table.turns).mood; if (m !== 'calm') { rgb = MOOD[m].rgb; a = 0.15; } }
    lampLine.set(s, line ? line.turn : null);
    const e = Math.min(1, dt * 2.5);
    for (let c = 0; c < 3; c++) cur[c] += (rgb[c] - cur[c]) * e;
    cur[3] += (a - cur[3]) * e;
    lampNow.set(s, cur);
    interior.lampMood(k++, cur[0], cur[1], cur[2], cur[3]);
  }
}
function frame(dt: number, draw = true) {
  clock += dt;
  for (let k = timers.length - 1; k >= 0; k--) if (timers[k].at <= clock) { const t = timers.splice(k, 1)[0]; t.fn(); }
  uTime.value = clock; setTimeValue(clock);
  uBeacon.value = Math.max(0, uBeacon.value - dt * 0.9);
  uGrain.value = (clock * 60) % 1000;
  uTension.value += ((mode === 'table' ? director.tension : 0) - uTension.value) * Math.min(1, dt * 1.2);
  // at a table, skin never blooms (a face under a lamp was glowing white); the lamps, windows and the city still do
  glows.threshold.value += ((mode === 'table' ? 1.2 : mode === 'tower' ? 0.77 : 0.63) - glows.threshold.value) * Math.min(1, dt * 3);
  const ev = 1.08 * (mode === 'table' ? director.exposure : 1);
  renderer.toneMappingExposure += (ev - renderer.toneMappingExposure) * Math.min(1, dt * 8);
  if (recording) audio.vclock = clock;
  sync.relaxed = mode === 'tower'; sync.listening = mode === 'table' || (mode === 'floor' && floorPlaying());
  if (mode === 'tower' && (cam.enabled || !entered)) cam.update(dt);
  else if (mode === 'floor' && walk.enabled) walk.update(dt);
  else rig.update(clock, dt);
  rig.tally();
  if (activeFloor || doorSlot >= 0) { camera.getWorldDirection(fwd); mixer.update(camera.position, fwd, dt); }
  uLift.value = clock < liftTill ? Math.min(1, uLift.value + dt / 0.6) : Math.max(0, uLift.value - dt * 0.45);
  // the floor we fly into (or out of): its glass clears as we come close; inside, there is no slab at all; well
  // out again, behind closed glass, the room goes
  if (doorSlot >= 0) {
    const p = camera.position, cr = Math.hypot(p.x, p.z), rad = cr - R;
    // inside: within the glass (a building's, wider than the tower), and between this floor and the top of its hall (a
    // floor with galleries rises through the floors above it; so does a building's high ceiling)
    const wall = building ? Math.max(R, hallView.uClip.value) : R;
    const top = building ? hallView.height + 0.6 : interior.galleryCount ? interior.hallTop() : FLOOR_H * 0.8 + 1.2;
    const inside = cr - wall < -0.1 && p.y > roomY + 1.2 - FLOOR_H * 0.8 && p.y < roomY + top;
    uDry.value.set(wall, inside ? 1e4 : TOWER_TOP);      // (a hall is wider than the tower, and on the top floor higher than its roof)
    if (audience.u.levels.value !== (inside ? 99 : 0)) { audience.u.levels.value = inside ? 99 : 0; audience.resort(); }
    interior.hallShown(inside);
    if (inside && mode === 'floor') reveal();              // (through the glass)
    hallView.eye = inside ? p.y - roomY : 0;
    if (inside) { tower.hidden = doorSlot; tower.inside = building || interior.galleryCount > 0; interior.presence(1); hallView.presence = 1; }
    else {
      tower.hidden = -1; tower.inside = false;
      const k = Math.max(0, Math.min(1, (9 - rad) / 7.5));
      tower.setDoor(doorSlot, k * k * (3 - 2 * k));
      interior.presence(Math.max(0, Math.min(1, (12 - rad) / 9)));
      hallView.presence = Math.max(0, Math.min(1, (12 - rad) / 9));
      if (mode === 'tower' && rad > 11) {
        tower.setDoor(-1); doorSlot = -1;
        interior.group.visible = false; crowd.set([]); mixer.stop(); spots = [];
        audience.set([], []); interior.galleries(0); room.stage = null; director.audience = null;
        if (building) { floorMode.leave(); building = false; hallAudience.group.visible = false; audience = roomAudience; stage = roomStage; ROOM.R = R; room.present = null; ui.asOf = null; }
      }
    }
  }
  // (once it's known where you are: drawn as of the frame before, there was no tower in the first picture from outside it)
  tower.update(clock, dt, camera.position);
  // on foot beside a table: offer to sit down there
  if (mode === 'floor' && walk.enabled) {
    const here = nearTable();
    if (here && here !== lastNear) mixer.greet(here, camera.position);                     // they notice you
    lastNear = here;
    offerSeat(walk.walking ? null : here);
    if (building) floorSigns(walk.pos);
    else ui.signs(walk.pos, mixer.focus, (s) => mixer.speaking(s));
    walkSubtitles();
    if (building) floorMap(); else map.draw(clock, spots, walk.pos, walk.yaw, { focus: mixer.focus, talking: (s) => !!mixer.speaking(s), people: crowd.people, door: interior.door, lift: uLift.value });
    // first person at a desk: what the dot in the middle is on, and what a click would do
    if (walk.locked && ++aimTick % 6 === 0) {
      const a = aimAt(innerWidth / 2, innerHeight / 2);
      ui.aim(nameAt(a) ? `${nameAt(a)} · click to meet them${canReply(nameAt(a)!) ? ' · R to reply' : ''}` : a.kind === 'table' ? (nearTable() === a.spot ? `Click or E to ${highTable(a.spot) ? 'join them' : 'sit down'}` : 'Click to walk over') : '');
    }
  } else if (mode === 'floor') {
    offerSeat(beside());
    if (building) { walkSubtitles(); costed('map', floorMap); mapYou.set(camera.position.x, 0, camera.position.z); costed('signs', () => floorSigns(mapYou)); }
  }
  neonTick(clock);
  if ((mode === 'floor' || mode === 'table') && !building && ++lampTick % 4 === 0) lampMoods(dt * 4);
  director.update(clock, dt); rig.settle(clock); pauseSays();
  // (a cut is a picture made anew: nothing in it is still on its way, no lamp half up and nobody half there; and nothing
  // but a cut may have it so. A jump along the line had the lamp over you out, and people gone, before the camera had left)
  const cut = rig.cuts !== cutsDrawn; cutsDrawn = rig.cuts;
  if (building) costed('tables', () => floorMode.frame(clock, dt, mode === 'table' && director.spot ? director.spot.index : floorVoice.current()?.spot.index ?? only?.table ?? -1, cut, mode === 'floor' && !follow ? lastNear?.index ?? -1 : -1, rowNow()));
  if (line) lineFrame(dt);
  if (building) {
    floorGrow();
    costed('actors', floorActors);
    followFrame();
    costed('voice', () => floorVoice.update(audio.now(), dt));
    awaiting(mode === 'floor' ? floorVoice.awaited : null);
    costed('sound', () => hallHears(dt));
    if (!scrubber.scrubbing && !scrubber.holding && !floorBefore) {
      if (mode === 'floor' && floorVoice.playing) floorShow(floorVoice.time());
      else if (mode === 'table') seatedFrame();
    }
  }
  if (cut) { crowd.whole(); audience.whole(clock); }
  crowd.update(dt);
  if (room.stage && (interior.group.visible || building)) {
    stage.tidy(audio.now());
    // on foot, heads turn to whoever is speaking at the table you're with (seated, the director says who)
    if (mode === 'floor' && building) { const l = floorVoice.current(); if (l && l.who >= 0) audience.focus(crowd.headPos(l.who, focusAt), clock, l.who); }
    else if (mode === 'floor' && mixer.focus) { const l = mixer.speaking(mixer.focus); if (l && l.who >= 0) audience.focus(crowd.headPos(l.who, focusAt), clock, l.who); }
    if (building) costed('audience', () => audience.update(camera, clock, dt)); else audience.update(camera, clock, dt);
  }
  cards.update(building ? floorMode.plan : null, camera.position, (who) => floorMode.here(who), clock, dt);
  crowd.within = building ? hallView.uClip.value : Infinity;
  crowd.view(camera);
  ui.update();
  // (a machine that can't keep up loses the glow and the soft focus as a lamp is turned down: gone in one frame, the picture blinked)
  const by = dt / 0.7, open = dofOn && !lite;
  shallow = cut ? +open : clamp(shallow + (open ? by : -by));
  uGlow.value = clamp(uGlow.value + (lite ? -by : by)); bloomed.strength.value = 0.62 * uGlow.value;
  if (shallow) {
    // the more of the room is in the picture, the deeper the focus: a face alone for a close-up, everyone at the table for
    // a wide shot (how tall a slice of the room the picture holds where it's focused, squared: what a real lens does)
    const far = camera.position.distanceTo(rig.target), tall = 2 * far * Math.tan((camera.fov * Math.PI) / 360);
    uFocus.value = far; uSharp.value = Math.min(5, 0.34 * tall * tall); uFall.value = (0.7 + tall) / shallow; uBokeh.value = 2.4 * shallow; uSoft.value = Math.min(1, 2 * shallow);
  }
  rim.intensity += ((mode === 'table' ? 1.1 : 0) - rim.intensity) * Math.min(1, dt * 3);
  if (rim.intensity > 0.01) {
    const away = rig.target.clone().sub(camera.position).setY(0).normalize();
    rim.position.copy(rig.target).addScaledVector(away, 3).add(new THREE.Vector3(0, 1.6, 0));
    rim.target.position.copy(rig.target);
  }
  camera.getWorldDirection(fwd);
  audio.listener(camera.position, fwd, camera.up);
  captionFrame(dt);
  // (a cut waiting for the screen to be dark: the people and the light are the next shot's already, so nothing more is drawn
  // of this one. Its last picture is what goes dark)
  if (rig.waiting) { ui.dark(true); return; }
  if (draw) finish();
  ui.dark(false);
}
/** the picture, with its finish */
function finish() {
  // (said every time: shaders being built off the frame leave set what they're built for, and the picture went there instead)
  renderer.setRenderTarget(null);
  (!uGlow.value ? bare : shallow ? film : plain).render();
}

for (let a = 0; ; a++) {
  try { await sync.start(); break; } catch {
    const b = document.getElementById('enter') as HTMLButtonElement | null;
    if (b && a >= 1) b.textContent = 'Reaching Hacker News…';
    await new Promise((r) => setTimeout(r, Math.min(15000, 1500 * 2 ** a)));
  }
}
ui.mode('tower');
// the caption goes beside whoever is talking (subtitles.ts): where their head is on the screen, and the faces it mustn't
// cover (those at the table, and anyone close to the lens; the crowd in the distance it may)
const talker: Face = { x: 0, y: 0, r: 0 }, faces: Face[] = [], faceAt = new THREE.Vector3(), nearFaces: number[] = [];
const onScreen = (p: THREE.Vector3, out: Face) => {
  const far = p.distanceTo(camera.position);
  p.project(camera);
  if (p.z >= 1) return false;
  out.x = (p.x * 0.5 + 0.5) * innerWidth; out.y = (0.5 - p.y * 0.5) * innerHeight; out.r = (0.19 * innerHeight) / (2 * Math.tan((camera.fov * Math.PI) / 360) * Math.max(0.3, far));
  return true;
};
const picture = { x: 24, y: 0, w: 0, h: 0 };
let cutsSeen = 0;
/** everyone's head that's big enough on the screen to be a face (but crowd person `but`'s), into `out`; how many */
function facesSeen(out: Face[], but = -1) {
  let n = 0;
  const face = (p: THREE.Vector3) => { const q = (out[n] ??= { x: 0, y: 0, r: 0 }); if (onScreen(p, q) && q.r > innerHeight * 0.034) n++; };
  for (let i = 0; i < crowd.people.length; i++) if (i !== but && !crowd.people[i].hidden) face(crowd.headPos(i, faceAt));
  // (everyone out in the room as far as their face is that big: further through a long lens)
  if (room.stage) for (const i of audience.near(camera.position.x, camera.position.z, Math.min(9, 2.8 / Math.tan((camera.fov * Math.PI) / 360)), nearFaces)) { audience.headAt(i, faceAt); faceAt.y += roomY; face(faceAt); }
  return n;
}
/** (a building, on foot) the tables' signs: none of them across the face of somebody nearer than its table */
const inFront: Face[] = [];
function floorSigns(you: THREE.Vector3) {
  const l = floorVoice.current();
  inFront.length = facesSeen(inFront);
  ui.signs(you, null, (s) => (l && l.spot === s ? l : null), inFront);
}
function captionFrame(dt: number) {
  const l = mode === 'table' ? director.line : mode !== 'floor' ? null : building ? floorVoice.current() : mixer.focus ? mixer.speaking(mixer.focus) : null;
  if (l) { ui.subs.said(l.clip, audio.now() - l.start); ui.at(l.turn.id); }
  const cut = rig.cuts !== cutsSeen; cutsSeen = rig.cuts;
  if (!l || l.who < 0 || !onScreen(crowd.headPos(l.who, faceAt), talker)) { ui.subs.place(null, faces, picture, dt, cut); return; }
  let n = facesSeen(faces, l.who);
  // (nor over the lamp of the table they're at: pale words on a bright shade can't be read)
  const at = !building ? null : mode === 'table' ? director.spot : floorVoice.current()?.spot;
  if (at && !floorMode.plan?.tables[at.index]?.tall) { const q = (faces[n] ??= { x: 0, y: 0, r: 0 }); if (onScreen(faceAt.set(at.pos.x, roomY + LAMP_Y, at.pos.z), q)) { q.r *= 1.7; n++; } }
  // (the floor's plan is a face too, as far as this goes)
  if (mode === 'floor') { const q = (faces[n++] ??= { x: 0, y: 0, r: 0 }); const m = ui.map; q.x = m.x + m.w / 2; q.y = m.y + m.h / 2; q.r = m.w / 2 + 9; }
  faces.length = n;
  const bar = innerHeight * (mode === 'table' ? 0.085 : 0.06), card = scrubber.raised, rail = touch ? innerHeight * 0.0425 + 40 : innerHeight * 0.085;
  // (clear of the line along the bottom, of its card while that's up, and of the button that's there when it isn't)
  picture.y = Math.max(bar, 62) + 8; picture.w = innerWidth - 48;
  picture.h = innerHeight - picture.y - (card ? rail + card + 8 : mode === 'floor' && seatOffered ? rail + 74 : bar + 64);
  ui.subs.place(talker, faces, picture, dt, cut, mode === 'floor' ? ui.rects : ui.over);
}

/** How heated what's being said is (0..1): the lamp over it says so too */
function rowNow() {
  const l: Spoken | null = mode === 'table' ? director.line : floorVoice.current(), f = l && tone(l.side);
  return f && rises(f) ? Math.min(1, 0.45 + f.I * 0.55) : 0;
}
/** (a building, on foot) three dots over whoever is being waited for, as at a table */
let awaited: string | null = null;
function awaiting(name: string | null) {
  if (name === awaited) return;
  awaited = name;
  ui.waiting(name ? stage.headOf(name, new THREE.Vector3()) : null);
}

/** (a building, every frame) the hall as you hear it: which tables are talking round you, whether one is close enough to
 *  lean in to, and the steps of whoever walks past */
const hallNow = { people: 0, tables: [] as number[], near: -1, speaking: false, seated: false }, trod: number[] = [];
function hallHears(dt: number) {
  const seated = mode === 'table', lit = floorMode.liveliest, here = !seated && walk.enabled ? nearTable() : null;
  const said = seated ? director.spot?.index ?? -1 : floorVoice.current()?.spot.index ?? -1;
  hallNow.people = floorMode.people; hallNow.seated = seated; hallNow.speaking = seated ? !!director.line : said >= 0;
  hallNow.tables.length = 0;
  for (const k of lit) if (k !== lit[0] && k !== said && floorMode.chatting(k)) hallNow.tables.push(k);
  hallNow.near = here && here.index !== said && floorMode.chatting(here.index) ? here.index : -1;
  hallSound.update(clock, dt, hallNow);
  for (let i = 0; i < crowd.people.length; i++) {
    const p = crowd.people[i];
    if (!p.walk) continue;
    const n = Math.floor(p.gait[0] / Math.PI), was = trod[i], q = p.pose.pos;
    trod[i] = n;                                         // (a foot comes down every half turn of the stride)
    if (n === was || p.hidden || p.gait[1] < 0.05 || Math.hypot(q.x - camera.position.x, roomY - camera.position.y, q.z - camera.position.z) > 8) continue;
    hallSound.stepAt({ x: q.x, y: roomY + 0.05, z: q.z });
  }
}

/** Inside: the sign lights, the camera comes down to the top floor, and (first visit) how to move is shown. */
function arrive() {
  entered = true;
  neon.at = clock;
  towerNoteAt = clock - 12;                   // the tower's first note waits until you've had a look
  $id('fhint').textContent = touch ? 'or drag the tower to change floors' : 'or scroll to change floors';
  // the door opens, the camera comes down and the sign catches; then the card rises, and the floor speaks
  arriving = true;
  cam.arrive(0);
  const land = () => { if (!arriving) return; arriving = false; showFocus(); peek(focusSid); };
  after(1.6, land);
  if (!recording) setTimeout(land, 2600);   // slow first frames (shaders compiling) never hold the card back for long
}
// ?probe: decode one clip exactly as playback does, and describe it (tests the native and the WebAssembly Opus paths)
if (params.has('probe')) (window as any).__probe = async (url: string) => {
  audio.ensure();
  const b = await audio.load(url);
  let peak = 0;
  for (const x of b.getChannelData(0)) peak = Math.max(peak, Math.abs(x));
  return { seconds: b.duration, rate: b.sampleRate, channels: b.numberOfChannels, peak };
};
// ?debug: a few handles on the live page (real audio, real time), for checking the room's mix
if (params.has('debug')) (window as any).__dbg = {
  enter: (rank: number) => enterFloor(sync.head!.tower[rank]),
  mix: () => ({ focus: mixer.focus ? spots.filter((x) => !x.bar).indexOf(mixer.focus) : -1, levels: mixer.levels(), mode, ctx: audio.ctx?.state }),
  tables: () => spots.filter((sp) => !sp.bar).map((sp, k) => ({ k, x: sp.pos.x, z: sp.pos.z })),
  walkTo: (x: number, z: number) => walk.goTo(new THREE.Vector3(x, 0, z)),
  lookAt: (x: number, z: number) => { walk.yaw = Math.atan2(x - walk.pos.x, z - walk.pos.z); },
  sit: () => sit(bestSpot()),
  profile: (name: string) => showProfile(name),
  peeking: () => !!preview,
  /** things indoors whose shaders aren't built yet */
  backstage: () => backstage,
  /** the cuts the picture has made: anything else that jumps from one frame to the next is a fault */
  cuts: () => rig.cuts,
};
if (recording) {
  (window as any).__tohn = {
    frame: (dt: number, draw = true) => frame(dt, draw),
    enter: (rank: number) => enterFloor(sync.head!.tower[rank]),
    orbit: (a: number, r = 150, _h = 62, ty?: number) => { cam.theta = a; cam.d = cam.dTarget = r; cam.y = cam.yTarget = ty ?? TOWER_TOP * 0.5; },
    focus: (rank: number) => cam.focus(rank),
    leave: () => leaveFloor(),
    walkTo: (x: number, z: number) => walk.goTo(new THREE.Vector3(x, 0, z)),
    /** debug: call someone (or a stranger, who comes by lift) over to the k-th table */
    callOver: (name: string, k: number) => room.callOver(name, spots.filter((sp) => !sp.bar)[k], audio.now()),
    tables: () => spots.filter((sp) => !sp.bar).map((sp, k) => ({ k, x: +sp.pos.x.toFixed(2), z: +sp.pos.z.toFixed(2), people: sp.seats.map((st) => st.name), lamp: !floorMode.plan?.tables[sp.index]?.tall && !!floorMode.table(sp.index)?.open })),
    lookAt: (x: number, z: number, pitch = walk.pitch) => { walk.yaw = Math.atan2(x - walk.pos.x, z - walk.pos.z); walk.pitch = pitch; },
    ensureAudio: () => audio.ensure(),
    /** what a frame costs the GPU: draw calls, triangles, and what's held */
    info: () => { const i = (renderer as unknown as { info: { render: Record<string, number>; memory: Record<string, number> } }).info; return { render: { ...i.render }, memory: { ...i.memory }, dpr: renderer.getPixelRatio(), audioRate: audio.ctx?.sampleRate ?? 0, lite }; },
    /** replying: seated, to whoever is speaking; or to someone by name */
    replyHere: () => replyHere(),
    replyTo: (name: string) => replyTo(name),
    setMe: (name: string) => you.set(name),
    /** a reply to you landing at the k-th table: brought to your ears wherever you stand */
    spotlight: (k: number) => { const sp = spots.filter((x) => !x.bar)[k]; const u = sp?.table.turns.find((x) => !x.v) ?? sp?.table.turns[0]; if (sp && u) mixer.spotlight(sp, u.id); },
    where: () => ({ x: +walk.pos.x.toFixed(2), z: +walk.pos.z.toFixed(2), yaw: +walk.yaw.toFixed(2), walking: walk.walking, locked: walk.locked, aim: document.getElementById('aim')?.textContent ?? '' }),
    // (`floors`: how many of them are drawn; `faces`: which way its titles do; `roof`: how far round the Y up there is)
    towerDebug: () => ({ roomY, doorSlot, hidden: tower.hidden, cam: camera.position.toArray().map((v) => +v.toFixed(2)),
      floors: tower.slots.filter((_, i) => tower.bands.instanceMatrix.array[i * 16 + 5] > 0).length, faces: (tower as unknown as { faceYaw: number }).faceYaw, roof: (tower as unknown as { y: THREE.Mesh }).y.rotation.y,
      slots: tower.slots.map((sl, i) => ({ i, sid: sl.sid, rank: sync.head?.tower.indexOf(sl.sid ?? -1), y: +sl.y.toFixed(2), label: (tower as unknown as { drawn: string[] }).drawn[i] })).filter((x) => x.rank !== undefined && x.rank >= 0 && x.rank < 5) }),
    standUp: () => standUp(),
    sit: (k?: number) => sit(k === undefined ? bestSpot() : spots[k]),
    goTo: (k: number) => walkToTable(spots[k]),
    profile: (name: string) => showProfile(name),
    /** what of the floor is being heard, if not all of it (one person, the top comments...): its name, which comments, and their marks */
    hearing: () => (only ? { key: only.key, name: only.name, said: Array.from(only.said), marks: Number(document.querySelector<SVGElement>('.tl-mark')?.dataset.marks ?? 0) } : null),
    people: () => crowd.people.map((p, i) => { const e = crowd.extent(i)!; return { i, name: p.name, x: p.pose.pos.x + e.shoveX, z: p.pose.pos.z + e.shoveZ, walking: crowd.isWalking(i), body: e.body, head: e.head, hidden: !!p.hidden }; }).filter((p) => !p.hidden),
    /** for timing the crowd's own work (record mode only), and for having somebody handed over at a moment of the test's own */
    crowd, stage: () => room.stage,
    /** every head in the room now (world): at the tables (not hidden) and the audience on the ground and in the
     *  galleries (present), with who they are; and who is speaking at the table you're at */
    heads: () => {
      const out: { name: string; x: number; y: number; z: number; table: boolean }[] = [], v = new THREE.Vector3();
      crowd.people.forEach((p, i) => { if (!p.hidden) { crowd.headPos(i, v); out.push({ name: p.name, x: v.x, y: v.y, z: v.z, table: true }); } });
      if (room.stage) for (let i = 0; i < audience.n; i++) if (audience.present(i)) { audience.headAt(i, v); out.push({ name: audience.names[i], x: v.x, y: v.y + roomY, z: v.z, table: false }); }
      return out;
    },
    /** everybody there is to see, and how much of them (0..1): the crowd's people, and the audience's copies of them */
    shown: () => [...crowd.people.map((p, i) => ({ name: p.name, x: p.pose.pos.x, z: p.pose.pos.z, see: crowd.visible(i) })), ...audience.places.map((p, i) => ({ name: audience.names[i], x: p.x, z: p.z, see: audience.visible(i, clock) }))].filter((p) => p.see > 0),
    /** ...by their heads: where each is, which way it's turned, whether it's in the picture, and who draws it (an actor, or
     *  the crowd's copy of them); and of those in it, where their arms and legs are */
    everybody: () => {
      const out: { name: string; as: string; x: number; y: number; z: number; way: number; see: number; in: boolean; limbs?: number[][] }[] = [], h = new THREE.Vector3(), q = { x: 0, y: 0, r: 0 };
      const add = (name: string, as: string, way: number, see: number, within: number, limbs: () => number[][]) => {
        const { x, y, z } = h; if (see <= 0 || Math.hypot(x, z) > within) return;
        const on = onScreen(h, q) && Math.abs(q.x - innerWidth / 2) < innerWidth / 2 + q.r && Math.abs(q.y - innerHeight / 2) < innerHeight / 2 + q.r;
        out.push({ name, as, x, y, z, way, see, in: on, limbs: on ? limbs() : undefined });
      };
      crowd.people.forEach((p, i) => { crowd.headPos(i, h); add(p.name, 'actor', crowd.headWay(i).way, crowd.visible(i), crowd.within, () => crowd.limbs(i)); });
      audience.places.forEach((p, i) => { audience.headAt(i, h); h.y += roomY; add(audience.names[i], 'crowd', p.facing + audience.headDrawn(i), audience.visible(i, clock), building ? hallView.uClip.value : Infinity, () => audience.limbs(i, clock)); });
      return out;
    },
    /** whose voice is heard now, in which comment, whose mouth is saying it (nobody's, if they aren't there), and how much of the line is left (s) */
    saying: () => { const l = mode === 'table' ? director.line : building ? floorVoice.current() : null; return l ? { who: l.clip.who, by: l.turn.by, id: l.turn.id, left: l.end - audio.now(), mouth: l.who < 0 || crowd.isHidden(l.who) ? null : crowd.people[l.who]?.name ?? null } : null; },
    speaking: () => { const l = director.line; return l && l.who >= 0 ? { name: crowd.people[l.who]?.name ?? '', i: l.who } : null; },
    /** (TIMELINE) where the table has got to, its turns, and the comment at t seconds into the conversation */
    position: () => director.position(),
    turns: () => director.spot?.table.turns.map((u) => ({ id: u.id, by: u.by })) ?? [],
    lineAt: (t: number) => (line ? turnAt(line, t) : -1),
    /** (CROWD_V2) what the audience's shaders are told: where heads turn, the last reaction (x, z, start, kind) */
    audienceState: () => ({ focus: audience.voice.at.toArray(), focusAt: audience.voice.since, react: audience.u.react.value.toArray(), at: audience.u.at.value }),
    /** debug: the lens anywhere (room space: y from the floor), looking at a point, with a field of view */
    lens: (x: number, y: number, z: number, tx: number, ty: number, tz: number, fov = 50) => {
      const p = new THREE.Vector3(x, roomY + y, z), at = new THREE.Vector3(tx, roomY + ty, tz);
      rig.fovTarget = fov;
      // (held there, asked every frame: one cut, not one a frame)
      if (rig.pos.equals(p) && rig.target.equals(at)) rig.drop(); else rig.cut(p, at, 0);
    },
    /** a plan of the room from above (for checks): tables, the people at them, the audience on the ground, the lens */
    plan: () => ({ R, tables: spots.filter((s) => !s.bar).map((s) => [+s.pos.x.toFixed(2), +s.pos.z.toFixed(2), +s.radius.toFixed(2)]),
      crowd: crowd.people.map((p, i) => [+(p.pose.pos.x + (p.shove?.x ?? 0)).toFixed(2), +(p.pose.pos.z + (p.shove?.z ?? 0)).toFixed(2), p.pose.seated ? 1 : 0, crowd.isWalking(i) ? 1 : 0, p.hidden ? 1 : 0, +(crowd.extent(i)?.body ?? 0.2).toFixed(2)]),
      audience: audience.places.map((p, i) => [+p.x.toFixed(2), +p.z.toFixed(2), p.level, audience.present(i) ? 1 : 0]),
      cam: [+camera.position.x.toFixed(2), +(camera.position.y - roomY).toFixed(2), +camera.position.z.toFixed(2)], target: [+rig.target.x.toFixed(2), +rig.target.z.toFixed(2)], galleries: interior.galleryCount }),
    /** (CROWD_V2) the hall: galleries, everyone on the floor, the audience, how many are drawn at each level of detail */
    hall: () => ({ on: !!room.stage, tiers: interior.galleryCount, people: stage.people, audience: audience.n, drawn: audience.drawn(),
      present: Array.from({ length: audience.n }, (_, i) => audience.present(i)).filter(Boolean).length,
      crowd: crowd.people.filter((p) => !p.hidden).length, slots: crowd.people.length,
      triangles: { audience: audience.triangles(), crowd: crowd.triangles() } }),
    fov: () => camera.fov,
    /** who is acting right now (anyone the crowd is animating), and how far: stand, arms, lean, mouth */
    acting: () => [...crowd.active].map((i) => { const p = crowd.people[i], e = p?.expr; return e ? { name: p.name, stand: +e.stand.toFixed(2), handL: +e.holdL.toFixed(2), handR: +e.holdR.toFixed(2), lean: +e.lean.toFixed(2), open: +e.open.toFixed(2), smile: +e.smile.toFixed(2), flush: +e.flush.toFixed(2) } : null; }).filter(Boolean),
    /** the table you're with (heard clearly), and what each nearby table is saying */
    plans: () => mixer.plans(),
    mix: () => ({ levels: mixer.levels(), focus: mixer.focus ? spots.filter((x) => !x.bar).indexOf(mixer.focus) : -1, speaking: spots.filter((x) => !x.bar).map((sp, k) => { const l = mixer.speaking(sp); return l ? { k, by: l.turn.by, who: l.who, emotion: l.side.emotion } : null; }).filter(Boolean) }),
    /** debug: hold a face (any Expr fields) on someone, for the face sheet */
    face: (name: string, e: Record<string, number>) => { const i = crowd.index(name); if (i < 0) return false; crowd.active.add(i); Object.assign(crowd.target(i)!, e); return true; },
    clock: () => clock,
    timeline: () => director.timeline(),
    mode: () => mode,
    shot: () => director.shot,
    /** debug: stand someone up (outside a table scene the director leaves them be) */
    stand: (name: string, k = 1) => { const i = crowd.index(name); if (i < 0) return false; crowd.active.add(i); crowd.target(i)!.stand = k; return true; },
    /** debug: put the lens straight in front of someone's face (angle off their nose, metres away) */
    look: (name: string, off = 0, dist = 1.2) => {
      const i = crowd.index(name); if (i < 0) return null;
      const p = crowd.people[i], h = crowd.headPos(i), a = crowd.headWay(i).way + off;
      rig.fovTarget = 31; rig.cut(new THREE.Vector3(h.x + Math.sin(a) * dist, h.y, h.z + Math.cos(a) * dist), h, 0);
      return { look: p.look.style, glasses: p.look.glasses, hood: p.look.hood, expr: p.expr };
    },
    scene: () => ({
      cam: camera.position.toArray(), target: rig.target.toArray(), fov: camera.fov,
      table: director.spot ? { pos: director.spot.pos.toArray(), r: director.spot.radius } : null,
      people: crowd.people.map((p, i) => ({ name: p.name, head: crowd.headPos(i).toArray(), seated: p.pose.seated, stand: p.expr.stand, facing: p.pose.facing, turn: p.expr.turn, yaw: p.expr.yaw, at: director.spot?.seats.some((s) => s.name === p.name) })),
    }),
    /** the picture: who's in it and isn't drawn, how far what's lit is from the middle of what's sharp (m); whether it's drawn at
     *  all, or waits for the dark; and how open the lens is, how much glow there is, and how bright the lift (0..1) */
    picture: () => ({ missing: audience.missing(camera, clock).map((i) => audience.names[i]), off: camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(uFocus.value).add(camera.position).distanceTo(rim.target.position),
      drawn: !rig.waiting, soft: shallow, glow: uGlow.value, lift: uLift.value }),
    /** a machine that can't keep up (or can again) */
    lite: goLite,
    swap: () => { const h = sync.head!; const t = h.tower.slice(); [t[2], t[7]] = [t[7], t[2]]; tower.setOrder(t, h.stories, h.act, clock, camDir2(), h.people, h.heat); },
    /** (FLOOR_TIMELINE) the building: is this room one, how big, the moment shown, and what's in it then */
    floor: () => {
      const c = floorMode.clock, k = floorMode.latest;
      return { on: building, webgpu: !!(renderer as unknown as { backend?: { isWebGPUBackend?: boolean } }).backend?.isWebGPUBackend, R: +ROOM.R.toFixed(2), height: +hallView.height.toFixed(2), top: +hallView.top.toFixed(3), clip: +hallView.uClip.value.toFixed(2), revealed, t: floorMode.t, end: floorMode.end, u: floorMode.u(),
        tables: spots.length, people: c?.people.length ?? 0, here: c ? Array.from({ length: c.people.length }, (_, i) => floorMode.here(i)).filter(Boolean).length : 0,
        drawn: hallAudience.drawn(), said: k, by: c && k >= 0 ? c.comments[k].by : null, playing: floorPlaying(), mode, line: !!floorLine, band: floorLine?.band() ?? null,
        valuetext: document.querySelector('#timeline .tl-knob')?.getAttribute('aria-valuetext') ?? '', flipped: floorMode.flipped, looked: floorMode.looked };
    },
    /** the snow, falling or not (what it falls in front of, it falls in front of) */
    snow: (on: boolean) => { snow.visible = on; },
    /** where none falls: this far from the middle, below this height */
    dry: () => uDry.value.toArray(),
    /** the three lamps that light people: the table each is over, and how far up it is (0..1) */
    lamps: () => hallView.shining,
    glass: () => hallView.glass,
    /** the tables' signs that are up: whose, and where */
    signs: () => ui.shownSigns(),
    /** what colour hair they have ('' for a bald head, or one with a hat on) */
    hairOf: (name: string) => { const l = lookOf(name); return l.style === 0 || l.style === 4 ? '' : `#${l.hair.getHexString()}`; },
    /** the open map: every name on it and where, the key, and how big it is */
    mapNames: () => ({ open: map.opened, names: map.names.slice(), key: map.key, size: document.getElementById('map')!.clientWidth }),
    /** the caption: where it sits, its line and the word being said (subtitles.ts) */
    caption: () => ui.subs.state(),
    /** these words in the caption, now, all of them lit */
    subtitle: (text: string) => ui.subs.show({ name: 'somebody', text, color: '#fff', emotion: 'neutral' }),
    /** what's under the voices (hallsound.ts), and the tables talking among themselves (chatter.ts): who has the word */
    sound: () => ({ ...hallSound.state(), now: { ...hallNow, tables: hallNow.tables.slice() } }),
    chatter: () => floorMode.talk.map((c, k) => ({ k, who: c.who, before: c.before, listen: c.listen, talking: floorMode.chatting(k), x: spots[k]?.pos.x, z: spots[k]?.pos.z, r: spots[k]?.radius, at: hallAudience.places[c.who] ?? null })),
    /** (FLOOR_TIMELINE) what the building's own per-frame work costs, by part (ms, mean over the last 120 frames) */
    floorCost: () => Object.fromEntries(Object.entries(floorCosts).map(([k, v]) => [k, +(v.reduce((a, b) => a + b, 0) / Math.max(1, v.length)).toFixed(4)])),
    /** (FLOOR_TIMELINE) the room to moment t, as a drag would put it there */
    floorAt: (t: number) => floorShow(t, true),
    /**
     * (FLOOR_TIMELINE) everything the room shows at its moment, as one string to hash: who the audience draws as in the
     * room, every table (opened, its comments, its latest, its lamp settled), the floor's latest comment and the
     * slider's words. `fresh`: the same, worked out from scratch for the moment shown (no history): a path through the
     * line that left anything behind makes the two differ.
     */
    floorHash: (fresh = false, settled = false) => {
      const c = floorMode.clock;
      if (!c) return '';
      const t = floorMode.t, parts: string[] = [`t${t.toFixed(3)}`];
      if (fresh) {
        const here = c.people.map((p) => (p.enter <= t && t < p.leave ? 1 : 0)).join('');
        parts.push(here);
        for (let k = 0; k < c.tables.length; k++) { const n = tableAt(c, k, t); parts.push(`${n.open ? 1 : 0}:${n.turns}:${n.last}${settled ? `:${n.open ? 1 : 0}` : ''}`); }
        parts.push(`said${latest(c, t)}`);
      } else {
        parts.push(Array.from({ length: c.people.length }, (_, i) => (hallAudience.present(i) || hallAudience.isAway(i) ? 1 : 0)).join(''));
        for (let k = 0; k < c.tables.length; k++) { const n = floorMode.table(k), l = floorMode.look(k); parts.push(`${n.open ? 1 : 0}:${n.turns}:${n.last}${settled ? `:${Math.round(l.lit)}` : ''}`); }
        parts.push(`said${floorMode.latest}`);
      }
      return parts.join('|');
    },
    /** (FLOOR_TIMELINE) the line, as numbers: where a moment is on it, and the moment at a point of it */
    floorU: (t: number) => (floorMode.clock ? uOf(floorMode.clock, t) : 0),
    floorT: (u: number) => (floorMode.clock ? tOf(floorMode.clock, u) : 0),
    /** (FLOOR_TIMELINE) the floor's comments in the order written (for tests: their moments, tables, writers) */
    floorComments: () => floorMode.clock?.comments.map((x) => ({ i: x.i, id: x.id, at: x.at, table: x.table, by: x.by })) ?? [],
    floorSpeaking: () => { const l = floorVoice.current(); return l ? { by: l.turn.by, id: l.turn.id, table: l.spot.index, seated: l.who >= 0 ? !!crowd.people[l.who]?.pose.seated : null, at: l.who >= 0 && !crowd.isHidden(l.who) ? { x: crowd.people[l.who].pose.pos.x, z: crowd.people[l.who].pose.pos.z } : null } : null; },
    floorHeld: () => floorVoice.held,
    /** on to the next comment, or back; whether the narration has caught up with what's been written; what there is to hear, and
     *  the offer of the best of it; and how red the light over the table being heard is (0..1) */
    skip, caughtUp: () => floorVoice.live, newest: () => floorVoice.newest, choices, offerTop, row: rowNow,
    /** (FLOOR_TIMELINE) the camera on foot: where it is (x, z), which way it looks, whether it's on its way somewhere, whether it's following */
    floorView: () => ({ cam: [camera.position.x, camera.position.z], dir: camera.getWorldDirection(new THREE.Vector3()).toArray(), busy: rig.busy(clock), following: follow, misses: followMisses, cuts: rig.cuts }),
    /** where the camera would stand for `name` speaking at table k before they're in the room (x, z) */
    floorAim: (k: number, name: string) => { const sp = spots[k], u = sp?.table.turns.find((x) => x.by === name), c = u ? followAim(sp, -1, u, new THREE.Vector3()) : null; return c ? [c.x, c.z] : null; },
    /** the name cards that are out: whose, at which table, where, how far up */
    cards: () => cards.state(),
    /** where a point of the room (y from the floor) is on the screen, px; null behind the lens */
    project: (x: number, y: number, z: number) => { const q = { x: 0, y: 0, r: 0 }; return onScreen(new THREE.Vector3(x, roomY + y, z), q) ? q : null; },
    /** what a click there would act on */
    under: (x: number, y: number) => { const a = aimAt(x, y); return { kind: a.kind, on: a.kind === 'person' ? a.name : a.kind === 'table' ? a.spot.index : null }; },
    /** where the hall's lift is (world x, z) */
    floorLift: () => { const p = hallView.lift.getWorldPosition(new THREE.Vector3()); return { x: p.x, z: p.z }; },
    /** the lift's chimes so far (someone walked in as the floor played) */
    floorChimes: () => chimes,
    /** where each person's place is in the building (a chair, or a place in a ring) */
    floorPlace: (name: string) => { const a = hallStage.ix.get(name), p = a === undefined ? null : floorMode.plan?.people[a]; return p ? { x: p.x, z: p.z, seated: p.seated, home: p.home, here: floorMode.here(a!) } : null; },
  };
  const door = document.getElementById('splash')!; door.classList.remove('show'); door.style.display = 'none';   // recordings start inside
  document.body.classList.remove('door');
  arrive();
  (window as any).__ready = true;
} else {
  // when to draw, and how sharp: pacer.ts
  // ?fps: what a real device manages, in a corner (median frames a second over the last two, and what's drawn): the
  // number to read on a phone when checking a big room by hand
  const fpsTag = params.has('fps') ? Object.assign(document.body.appendChild(document.createElement('div')), { id: 'fps' }) : null;
  fpsTag?.setAttribute('aria-hidden', 'true');             // (a reading for whoever is checking, not part of the page)
  if (fpsTag) fpsTag.style.cssText = 'position:fixed;left:8px;top:calc(env(safe-area-inset-top) + 56px);z-index:9;font:600 11px/1.3 ui-monospace,monospace;color:#cfe;background:rgba(0,0,0,.55);padding:3px 6px;border-radius:6px;pointer-events:none;font-variant-numeric:tabular-nums';
  const gaps: number[] = [];
  let fpsAt = 0;
  const fpsTick = (ms: number) => {
    gaps.push(ms); if (gaps.length > 120) gaps.shift();
    const t = performance.now();
    if (t - fpsAt < 500 || !fpsTag) return;
    fpsAt = t;
    const s = gaps.slice().sort((a, b) => a - b), med = s[s.length >> 1] || 16.7;
    const people = room.stage ? audience.drawn().reduce((a, b) => a + b, 0) + crowd.people.filter((p) => !p.hidden).length : crowd.people.length;
    fpsTag.textContent = `${Math.round(1000 / med)} fps · ${people.toLocaleString('en-US')} drawn · ${Math.floor((audience.triangles() + crowd.triangles()) / 1000)}k tris`;
  };
  const pacer = new Pacer(beatOf(beats), DPR_CAP, touch, (p) => { goLite(p.lite); if (p.dpr !== dpr) renderer.setPixelRatio((dpr = p.dpr)); });
  pacer.lite = pacer.tried = lite; timed = true;
  if (params.has('debug')) (window as any).__dbg.pacer = pacer;
  let shown = 0;
  // the tower first, off the frame: it comes up whole, and the door answers meanwhile. Then its first frame has every kind of
  // finish built (one is seen; a machine the glow is too much for stood still for a third of a second when it went), and
  // what's indoors follows while you're still at the door
  let frames = 0, seen!: () => void;
  const there = new Promise<void>((r) => { seen = r; });
  // (nobody waits at the door for ever; but nothing is drawn in a tab nobody's looking at, and that's no part of the wait)
  let giveUp = 0;
  const waiting = () => { clearTimeout(giveUp); if (!document.hidden) giveUp = window.setTimeout(seen, 15_000); };
  document.addEventListener('visibilitychange', waiting); waiting();
  scenePass.compileAsync(renderer).catch(() => { /* then it's built as it's drawn */ }).then(() => {
    let first = !lite;
    renderer.setAnimationLoop((t) => {
      const dt = pacer.tick(t, mode === 'table' || (mode === 'floor' && walk.enabled && !walk.busy));
      if (!dt) return;
      if (first) { first = false; frame(0, false); renderer.setRenderTarget(null); film.render(); bare.render(); }
      frame(dt);
      // (the tower's there once the graphics card is done with it, and a pixel can be read back: on a cold machine three frames
      // had been asked for while it was still building the first, and the door opened on a picture that stood still for 4 s)
      if (++frames === 3) renderer.readRenderTargetPixelsAsync(scenePass.renderTarget, 0, 0, 1, 1).then(seen, seen);
      if (fpsTag) fpsTick(t - shown);
      shown = t;
    });
    pacer.building = true;
    warmShaders().finally(() => { pacer.building = false; });
  });
  // (a browser wakes its sound engine when the first one's made: 600 ms on a cold Mac, and the knock took that long to be
  // answered. So one is made and thrown away while the door is still shut; the next takes 2 ms)
  if (!touch) there.then(() => { if (!audio.live) new AudioContext().close(); }).catch(() => { /* none to wake */ });
  ui.splash(() => audio.ensure(), there, () => {
    arrive();
    if (linked && sync.head?.tower.includes(linked)) { deepLinked = true; after(1.2, () => enterFloor(linked)); }
    else if (autopilot) after(4, () => sync.head && enterFloor(sync.head.tower[0]));
  }, lost.length ? 'Come back in' : 'Enter the tower');
  // keep the conversation going when the tab is hidden (rAF stops; a timer keeps scheduling audio); and, if you're up to date
  // with it, wait there for the next to say something
  let bg = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && (mode === 'table' || (mode === 'floor' && building && (floorVoice.playing || (liveOn() && floorVoice.live))))) bg = window.setInterval(() => frame(0.25, false), 250);
    else clearInterval(bg);
  });
}
