import { ART, MAIN_PRELOAD_ART, SUBPACKAGE_KEYS, type ArtKey, type SubpackageName } from './assets';
import type { PlatformAdapter } from './PlatformAdapter';
import { SKINS } from '@circuit/core/save';

export class ResourceManager {
  private textures = new Map<string, CanvasImageSource>();
  private subpackagesLoaded = new Set<SubpackageName>();
  private subpackagePromises = new Map<SubpackageName, Promise<void>>();
  progress = 0;
  loaded = false;
  failed = false;

  constructor(private adapter: PlatformAdapter) {}

  async preload(onProgress?: (progress: number) => void): Promise<void> {
    const entries: [string, string][] = MAIN_PRELOAD_ART.map((key: ArtKey): [string, string] => [key, ART[key]]);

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

    // Non-blocking background load for subpackages / secondary art
    for (const pkg of Object.keys(SUBPACKAGE_KEYS) as SubpackageName[]) {
      void this.ensureSubpackage(pkg);
    }
  }

  ensureSubpackage(pkg: SubpackageName): Promise<void> {
    if (this.subpackagesLoaded.has(pkg)) return Promise.resolve();
    const existing = this.subpackagePromises.get(pkg);
    if (existing) return existing;

    const task = (async () => {
      const wxApi = (globalThis as unknown as {
        wx?: { loadSubpackage?: (opts: { name: string; success?: () => void; fail?: (err: unknown) => void }) => void };
      }).wx;
      if (wxApi?.loadSubpackage) {
        await new Promise<void>((resolve) => {
          wxApi.loadSubpackage!({
            name: pkg,
            success: () => resolve(),
            fail: () => resolve(),
          });
        });
      }
      const keys = SUBPACKAGE_KEYS[pkg] ?? [];
      await Promise.all(
        keys.map(async (key) => {
          if (this.textures.has(key)) return;
          try {
            const tex = await this.adapter.loadImage(ART[key]);
            this.textures.set(key, tex);
          } catch {
            // Safe fallback handled by renderers
          }
        }),
      );
      this.subpackagesLoaded.add(pkg);
    })();

    this.subpackagePromises.set(pkg, task);
    return task;
  }

  private prepareBulbSkins(): void {
    const base = this.textures.get('tile-bulb-on');
    if (!base) return;
    for (const skin of SKINS.slice(1)) {
      if (this.textures.has(`bulb-${skin.id}`)) continue;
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
