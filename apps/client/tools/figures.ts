// A bench for people: a row of them, whoever and however you like, under a lamp, without the hall round them.
// tools/figures.html?names=a,b,c&pose=0,1,2&shot=face|bust|body|line&face={"m0":[...]}&yaw=0.4 (dev server only: not in the build)
import * as THREE from 'three/webgpu';
import { attribute, int, ivec2, textureLoad, texture, vec4, vec3, float, uniform } from 'three/tsl';
import { bodyGeo, headGeo, hairGeo, shadeGeo, bodyMaterial, headMaterial, hairMaterial, shadeMaterial, lookOf, writeLook, turn, euler, LOOK, type Lod, type N, type Person } from '../src/figure.ts';
import { restPoses, POSE, BONES, BONE, STANDING, SITTING } from '../src/pose.ts';
import { uTime } from '../src/world.ts';
const q = new URLSearchParams(location.search), W = innerWidth, H = innerHeight;
const names = (q.get('names') ?? 'tptacek,patio11,pg,dang,simonw,jacquesm,cperciva,userbinator').split(',');
const poses = (q.get('pose') ?? '').split(',').filter(Boolean).map(Number), shot = q.get('shot') ?? 'line', lod = +(q.get('lod') ?? 0) as Lod;
const faces: Record<string, number[][]> = {
  rest: [[0, 0, 0, 0], [1, 0, 0, 0], [0, 0, 0, 0.18], [0, 0, 0, 0], [0, 0, 0, 0]],
  ah: [[0.85, 0.1, 0, 0], [1, 0, 0, 0], [0.4, 0.4, 0, 0.15], [0, 0, 0, 0], [0, 0, 0.8, 0]],
  oo: [[0.25, -0.95, 0, 0], [1, 0, 0, 0], [0.1, 0.1, 0, 0.1], [0, 0, 0, 0], [0.4, 0, 0.25, 0]],
  ee: [[0.28, 0.9, 0, 0], [1, 0, 0, 0], [0.1, 0.1, 0, 0.3], [0, 0, 0, 0], [0, 0, 0.2, 0]],
  m: [[0, 0, 1, 0], [1, 0, 0, 0], [0, 0, 0, 0.1], [0, 0, 0, 0], [0, 0, 0, 0]],
  f: [[0.16, 0.1, 0, 1], [1, 0, 0, 0], [0, 0, 0, 0.1], [0, 0, 0, 0], [0, 0, 0.1, 0]],
  angry: [[0.5, 0.3, 0, 0], [0.92, 0.3, 0.8, 0], [-0.25, -0.25, -1, -0.45], [0, 0.7, 0, 0.6], [0, 0, 0.4, 0]],
  laugh: [[0.55, 0.5, 0, 0], [0.9, 0.5, 0, 1], [0.4, 0.4, 0, 1], [0, 1, 0.6, 0], [0, 0, 0.5, 0]],
  smile: [[0, 0.2, 0, 0], [0.95, 0.35, 0, 0.35], [0.25, 0.25, 0, 0.9], [0, 0, 0.4, 0], [0, 0, 0, 0]],
  sad: [[0, 0, 0, 0], [0.78, 0, 0, 0], [0.05, 0.05, 0.9, -0.55], [0, 0, 0, 0], [0, -0.5, 0, 0]],
  wow: [[0.35, -0.6, 0, 0], [1.3, 0, 0, 0], [1, 1, 0.15, 0.1], [0, 0, 0, 0], [0, 0, 0.35, 0]],
  smirk: [[0, 0.1, 0, 0], [0.86, 0.3, 0.2, 0], [0.7, -0.1, -0.2, 0.25], [0.8, 0, 0, 0], [0.5, 0, 0, 0]],
};
const list = (k: string) => (q.get(k) ?? '').split(',').filter(Boolean).map(Number), cuts = list('cut'), tops = list('top');
const want = (q.get('face') ?? 'rest').split(','), yaws = (q.get('yaw') ?? '0').split(',').map(Number);
const n = Math.max(cuts.length, tops.length, names.length, want.length, yaws.length, poses.length), who = Array.from({ length: n }, (_, i) => names[i % names.length]);
const rest = restPoses(), rows = STANDING.length + SITTING.length, poseTex = new THREE.DataTexture(rest, BONES * 2, rows, THREE.RGBAFormat, THREE.FloatType); poseTex.needsUpdate = true;
const T = LOOK + 7, data = new Float32Array(T * n * 4), gap = shot === 'face' ? 0.52 : shot === 'bust' ? 0.62 : 0.8;
who.forEach((name, i) => {
  const l = lookOf(name), o = i * T * 4; if (cuts.length) l.cut = cuts[i % cuts.length]; if (tops.length) l.top = tops[i % tops.length]; if (q.has('beard')) l.whiskers = i % 4;
  const pose = poses[i % Math.max(1, poses.length)] ?? (shot === 'line' ? i % rows : 0);
  writeLook(data, o, l);
  data.set([(i - (n - 1) / 2) * gap, 0, 0, yaws[i % yaws.length], pose, l.height, l.width, 0], o + LOOK * 4);
  faces[want[i % want.length]].forEach((r, k) => data.set(r, o + (LOOK + 2 + k) * 4));
});
const tex = new THREE.DataTexture(data, T, n, THREE.RGBAFormat, THREE.FloatType); tex.needsUpdate = true;
const headTurn = uniform(0);
const person = (): Person => {
  const pid = int(attribute('pid', 'float')), at = (k: number): N => textureLoad(texture(tex), ivec2(int(k), pid)), P = at(LOOK), Q = at(LOOK + 1), pose = int(Q.x);
  const bone = (k: N) => { const p = textureLoad(texture(poseTex), ivec2(k.mul(2), pose)) as N; return { p: p.xyz, q: textureLoad(texture(poseTex), ivec2(k.mul(2).add(1), pose)) as N, w: p.w }; };
  const spin = euler(float(0), P.w, float(0)), size = (p: N) => vec3(p.x.mul(Q.z), p.y, p.z.mul(Q.z));
  return { look: at, bone, head: { p: bone(int(BONE.head)).p, q: euler(float(0), headTurn, float(0)) }, at: (p) => turn(spin, size(p)).add(P.xyz), way: (v) => turn(spin, v), see: float(1),
    face: [0, 1, 2, 3, 4].map((k) => at(LOOK + 2 + k)), jaw: (at(LOOK + 6) as N).z };
};
const scene = new THREE.Scene(); scene.background = new THREE.Color(q.has('bg') ? '#' + q.get('bg') : '#171a26');
const mesh = (g: THREE.BufferGeometry, m: THREE.Material) => { const ig = new THREE.InstancedBufferGeometry().copy(g as THREE.InstancedBufferGeometry); ig.setAttribute('pid', new THREE.InstancedBufferAttribute(Float32Array.from({ length: n }, (_, i) => i), 1)); ig.instanceCount = n; const o = new THREE.Mesh(ig, m); o.frustumCulled = false; scene.add(o); return o; };
const ms = [mesh(bodyGeo(lod), bodyMaterial(person)), mesh(headGeo(lod), headMaterial(person, lod < 2))]; if (lod < 2) ms.push(mesh(hairGeo(lod as 0 | 1), hairMaterial(person)));
mesh(shadeGeo(), shadeMaterial(person)).renderOrder = 2;
const floor = new THREE.Mesh(new THREE.CircleGeometry(12, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardNodeMaterial({ color: '#4a3526', roughness: 0.8 })); scene.add(floor);
if (q.has('table')) { const t = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.035, 40), new THREE.MeshStandardNodeMaterial({ color: '#6b4326', roughness: 0.5 })); t.position.set(0, 0.7225, 0.9); scene.add(t); }
scene.add(new THREE.HemisphereLight(0x9fb4ff, 0x6b4a33, 0.9));
const lamp = new THREE.PointLight(0xffc48a, 26, 14, 2); lamp.position.set(-1.1, 3.0, 2.2); scene.add(lamp);
const fillL = new THREE.PointLight(0x8fa6ff, 7, 12, 2); fillL.position.set(2.8, 2.2, -2.2); scene.add(fillL);
const cam = new THREE.PerspectiveCamera(shot === 'face' ? 16 : 24, W / H, 0.05, 50), wide = (n * gap) / 2;
const seated = poses.length && poses[0] >= STANDING.length, hy = seated ? 1.19 : 1.52;
const dist = { face: Math.max(1.9, wide / Math.tan((8 * Math.PI) / 180) / (W / H)), bust: Math.max(2.4, wide / Math.tan((12 * Math.PI) / 180) / (W / H)), body: Math.max(4.6, wide / Math.tan((12 * Math.PI) / 180) / (W / H)), line: Math.max(4.6, wide / Math.tan((12 * Math.PI) / 180) / (W / H)) }[shot] ?? 5;
const ly = { face: hy, bust: hy - 0.22, body: 0.88, line: 0.88 }[shot] ?? 0.9, az = +(q.get('az') ?? 0);
cam.position.set(Math.sin(az) * dist, ly + (shot === 'face' ? 0.02 : 0.25), Math.cos(az) * dist); cam.lookAt(0, ly, 0);
const r = new THREE.WebGPURenderer({ antialias: true, forceWebGL: !q.has('webgpu') });
r.setPixelRatio(+(q.get('dpr') ?? 1)); r.setSize(W, H); r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05; document.body.append(r.domElement);
await r.init(); uTime.value = +(q.get('t') ?? 3); headTurn.value = +(q.get('look') ?? 0);
void vec4; void POSE;
await r.compileAsync(scene, cam); r.render(scene, cam); r.render(scene, cam);
Object.assign(window, { __ready: true, __tris: ms.map((m) => (m.geometry.index!.count / 3)) });
