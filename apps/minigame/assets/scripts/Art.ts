import { assetManager, AssetManager, Rect, Size, SpriteFrame, Texture2D, Vec2 } from 'cc';
import { ART_RES } from './generated/art-map';

export type ArtKey = string;

const frames = new Map<string, SpriteFrame>();
const bundles = new Map<string, AssetManager.Bundle>();
const inflight = new Map<string, Promise<AssetManager.Bundle>>();

export const SHARED_KEYS: string[] = Object.entries(ART_RES)
  .filter(([, entry]) => entry[0] === 'art')
  .map(([key]) => key);

export function regionKeyOf(region: string): string {
  return `region-${region}`;
}

export function bundleExists(name: string): boolean {
  return [...Object.values(ART_RES)].some((entry) => entry[0] === name);
}

export function loadBundle(name: string, onProgress?: (ratio: number) => void): Promise<AssetManager.Bundle> {
  const ready = bundles.get(name);
  if (ready) { onProgress?.(1); return Promise.resolve(ready); }
  const pending = inflight.get(name);
  if (pending) return pending;
  const task = new Promise<AssetManager.Bundle>((resolve, reject) => {
    assetManager.loadBundle(name, {
      onProgress: (finished: number, total: number) => { onProgress?.(total > 0 ? finished / total : 0); },
    }, (error: Error | null, bundle: AssetManager.Bundle) => {
      inflight.delete(name);
      if (error || !bundle) { reject(error ?? new Error(`bundle ${name} is missing`)); return; }
      bundles.set(name, bundle);
      onProgress?.(1);
      resolve(bundle);
    });
  });
  inflight.set(name, task);
  return task;
}

export async function loadKey(key: ArtKey): Promise<void> {
  if (frames.has(key)) return;
  const entry = ART_RES[key];
  if (!entry) { console.warn(`[art] unknown key ${key}`); return; }
  const [bundleName, path] = entry;
  const bundle = bundles.get(bundleName) ?? await loadBundle(bundleName);
  // Assets are imported as plain textures (headless import has no sprite-frame
  // sub-asset), so wrap the Texture2D in a SpriteFrame at runtime.
  await new Promise<void>((resolve) => {
    bundle.load(`${path}/texture`, Texture2D, (error: Error | null, texture: Texture2D) => {
      if (error || !texture) { console.warn(`[art] missing ${key} (${bundleName}/${path})`, error); resolve(); return; }
      const frame = new SpriteFrame();
      frame.texture = texture;
      frame.rect = new Rect(0, 0, texture.width, texture.height);
      frame.originalSize = new Size(texture.width, texture.height);
      frame.offset = new Vec2(0, 0);
      frames.set(key, frame);
      resolve();
    });
  });
}

export class Art {
  private constructor() {}

  static async preload(keys: string[], onProgress?: (ratio: number) => void): Promise<Art> {
    const art = new Art();
    const bundleNames: string[] = [];
    for (const key of keys) {
      const name = ART_RES[key]?.[0];
      if (name && bundleNames.indexOf(name) === -1) bundleNames.push(name);
    }
    for (const name of bundleNames) {
      await loadBundle(name, (ratio) => onProgress?.(ratio * 0.85));
    }
    let done = 0;
    await Promise.all(keys.map(async (key) => {
      await loadKey(key);
      done += 1;
      onProgress?.(0.85 + (done / keys.length) * 0.15);
    }));
    return art;
  }

  frame(key: ArtKey): SpriteFrame | null {
    return frames.get(key) ?? null;
  }

  has(key: ArtKey): boolean {
    return frames.has(key);
  }
}
