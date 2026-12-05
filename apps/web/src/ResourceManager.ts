import { ART, CAT_ART, PRELOAD_ART } from './assets';
import type { ArtKey, CatPoseKey } from './assets';
import type { PlatformAdapter } from './PlatformAdapter';
import { SKINS } from '@circuit/core/save';

export class ResourceManager {
  private textures = new Map<string, CanvasImageSource>();
  progress = 0;
  loaded = false;
  failed = false;

  constructor(private adapter: PlatformAdapter) {}

  async preload(onProgress?: (progress: number) => void): Promise<void> {
    const entries: [string, string][] = [
      ...PRELOAD_ART.map((key: ArtKey): [string, string] => [key, ART[key]]),
      ...(Object.entries(CAT_ART) as [CatPoseKey, string][]).map(([pose, url]): [string, string] => [`cat-${pose}`, url]),
    ];

    let done = 0;
    const total = entries.length;
    this.failed = false;

    await Promise.all(
      entries.map(async ([key, url]) => {
        const tex = await this.adapter.loadImage(url);
        this.textures.set(key, tex);
        done++;
        this.progress = done / total;
        onProgress?.(this.progress);
      }),
    );

    this.prepareBulbSkins();
    this.loaded = true;
    this.progress = 1;
    onProgress?.(1);
  }

  private prepareBulbSkins(): void {
    const base = this.textures.get('tile-bulb-on');
    if (!base) return;
    for (const skin of SKINS.slice(1)) {
      const surface = this.adapter.createOffscreenCanvas(256, 256);
      if (!surface) continue;
      const { canvas, ctx } = surface;
      ctx.drawImage(base, 0, 0, 256, 256);
      const imgData = ctx.getImageData(0, 0, 256, 256);
      const hex = skin.color.replace('#', '');
      const cr = parseInt(hex.slice(0, 2), 16);
      const cg = parseInt(hex.slice(2, 4), 16);
      const cb = parseInt(hex.slice(4, 6), 16);
      for (let i = 0; i < imgData.data.length; i += 4) {
        const r = imgData.data[i];
        const g = imgData.data[i + 1];
        const b = imgData.data[i + 2];
        if (i >= 216 * 256 * 4 || r < 160 || g < 95 || b > g * 0.86 || r < g * 0.9) continue;
        const bright = Math.max(r, g, b) / 255;
        imgData.data[i] = Math.round(cr * bright);
        imgData.data[i + 1] = Math.round(cg * bright);
        imgData.data[i + 2] = Math.round(cb * bright);
      }
      ctx.putImageData(imgData, 0, 0);
      this.textures.set(`bulb-${skin.id}`, canvas);
    }
  }

  get(key: string): CanvasImageSource | undefined {
    return this.textures.get(key);
  }
}
