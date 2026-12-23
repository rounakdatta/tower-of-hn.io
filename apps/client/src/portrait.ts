// Someone's picture, for their card: taken where they are, that moment, by a second lens held up in front of them. It sees
// the room as it is (what they're wearing, the face they're making, whoever is behind them), but for anybody standing in
// front of them, drawn by the shaders that are drawing it already: nothing new to compile, one small extra picture, and
// read back without waiting for it.
import * as THREE from 'three/webgpu';
import { uBlink } from './face.ts';

/** the picture (px a side: a card shows it 72 CSS px wide), and how far off the lens is (m): anything nearer than half of
 *  that, a back or a lamp, isn't in it */
const SIZE = 160, FAR = 1.1;

export class Portrait {
  private film: THREE.RenderTarget | null = null;
  private lens = new THREE.PerspectiveCamera(34, 1, FAR * 0.5, 90);
  /** `flash`: a light the scene has anyway, borrowed for the picture (one more would change every shader) */
  constructor(private renderer: THREE.WebGPURenderer, private scene: THREE.Scene, private flash: THREE.DirectionalLight) {}

  /** `head`: its middle; `yaw`: the way it's turned; `aim`: tell whoever draws people that this lens is looking, and to
   *  leave out anyone nearer to it than `clear` (in a crowd, one picture in five was of the head in between). */
  async take(head: THREE.Vector3, yaw: number, aim: (lens: THREE.PerspectiveCamera, clear: number) => void): Promise<HTMLCanvasElement> {
    const { renderer, scene, flash, lens } = this;
    const film = (this.film ??= new THREE.RenderTarget(SIZE, SIZE, { type: THREE.HalfFloatType, samples: renderer.samples }));
    const a = yaw + 0.32, x = Math.sin(a), z = Math.cos(a), was = { up: flash.intensity, hue: flash.color.getHex(), at: flash.position.clone(), to: flash.target.position.clone() };
    lens.position.set(head.x + x * FAR, head.y + 0.03, head.z + z * FAR);
    lens.lookAt(head.x, head.y - 0.03, head.z); lens.updateMatrixWorld();
    // (from over the lens, a little to one side: a face lit flat has no shape)
    flash.color.setHex(0xffeedd); flash.intensity = 1.1;
    flash.target.position.copy(head); flash.position.set(lens.position.x + z * 0.9, head.y + 1, lens.position.z - x * 0.9);
    aim(lens, FAR - 0.15);
    const before = renderer.getRenderTarget();
    uBlink.value = 0; renderer.setRenderTarget(film); renderer.render(scene, lens); renderer.setRenderTarget(before); uBlink.value = 1;
    flash.intensity = was.up; flash.color.setHex(was.hue); flash.position.copy(was.at); flash.target.position.copy(was.to);
    const px = await renderer.readRenderTargetPixelsAsync(film, 0, 0, SIZE, SIZE) as Uint16Array;
    const c = document.createElement('canvas'), g = c.getContext('2d')!, img = g.createImageData(SIZE, SIZE), up = renderer.coordinateSystem === THREE.WebGLCoordinateSystem;
    c.width = c.height = SIZE;
    for (let k = 0, y = 0; y < SIZE; y++) for (let i = 0; i < SIZE; i++, k += 4) {
      const o = ((up ? SIZE - 1 - y : y) * SIZE + i) * 4, r = Math.hypot(i / SIZE - 0.5, y / SIZE - 0.42);
      develop(px, o, renderer.toneMappingExposure * (1 - 0.9 * Math.max(0, r - 0.24)), img.data, k);
    }
    g.putImageData(img, 0, 0);
    return c;
  }
}

const half = THREE.DataUtils.fromHalfFloat, fit = (v: number) => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081);
const srgb = (v: number) => 255 * (v <= 0.0031308 ? Math.max(0, v) * 12.92 : 1.055 * Math.min(1, v) ** (1 / 2.4) - 0.055);
/** light to picture, exactly as the room's own is (three's ACESFilmicToneMapping, then sRGB) */
function develop(px: Uint16Array, o: number, exposure: number, out: Uint8ClampedArray, k: number) {
  const e = exposure / 0.6, r = half(px[o]) * e, g = half(px[o + 1]) * e, b = half(px[o + 2]) * e;
  const R = fit(0.59719 * r + 0.35458 * g + 0.04823 * b), G = fit(0.076 * r + 0.90834 * g + 0.01566 * b), B = fit(0.0284 * r + 0.13383 * g + 0.83777 * b);
  out[k] = srgb(1.60475 * R - 0.53108 * G - 0.07367 * B);
  out[k + 1] = srgb(-0.10208 * R + 1.10813 * G - 0.00605 * B);
  out[k + 2] = srgb(-0.00327 * R - 0.07276 * G + 1.07602 * B);
  out[k + 3] = 255;
}
