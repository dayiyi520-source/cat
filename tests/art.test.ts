import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { ART_FILES } from '../apps/web/src/art-files';
import { artBytes, jpegInfo, pngInfo, webpInfo } from './image';

const manifest = JSON.parse(readFileSync(new URL('../public/art/circuit-craftsman/manifest.json', import.meta.url), 'utf8'));

test('all runtime artwork has matching dimensions and hashes', () => {
  assert.equal(manifest.assetCount, Object.keys(ART_FILES).length);
  assert.equal(manifest.assets.length, manifest.assetCount);
  assert.equal(new Set(manifest.assets.map((asset: any) => asset.id)).size, manifest.assetCount);
  for (const [id, file] of Object.entries(ART_FILES)) {
    assert(!file.includes('..'), id);
    const bytes = artBytes(id as keyof typeof ART_FILES);
    assert(bytes.length > 1024, id);
    const info: { width: number; height: number; mode?: 'lossless' | 'lossy' } = file.endsWith('.svg')
      ? (() => {
          const svg = bytes.toString('utf8');
          const width = Number(svg.match(/<svg[^>]*\bwidth="(\d+)"/)?.[1]);
          const height = Number(svg.match(/<svg[^>]*\bheight="(\d+)"/)?.[1]);
          assert(svg.startsWith('<svg '), id);
          assert(width > 0 && height > 0, id);
          return { width, height };
        })()
      : file.endsWith('.png')
        ? pngInfo(bytes)
        : /\.(jpe?g)$/i.test(file)
          ? jpegInfo(bytes)
          : webpInfo(bytes);
    const entry = manifest.assets.find((asset: any) => asset.id === id);
    assert(entry, id);
    assert.equal(entry.file, file, id);
    assert.deepEqual([info.width, info.height], [entry.width, entry.height], id);
    assert.equal(entry.bytes, bytes.length, id);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), entry.sha256, id);
    if (file.endsWith('.webp') && !id.startsWith('background-')) {
      assert.equal(info.mode, 'lossless', id);
      assert.equal(entry.compression.mode, 'lossless', id);
      assert.equal(entry.compression.alphaChangedPixels, 0, id);
      assert.equal(entry.compression.visibleRgbChangedPixels, 0, id);
    } else if (file.endsWith('.png')) {
      assert.equal(info.mode, 'lossless', id);
      assert.equal(entry.compression.mode, 'lossless', id);
    }
  }
});

test('public images contain the runtime set and preserve retired character source art', () => {
  const root = new URL('../public/art/circuit-craftsman/', import.meta.url);
  function files(directory: URL, prefix = ''): string[] {
    return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
      const path = `${prefix}${entry.name}`;
      return entry.isDirectory() ? files(new URL(`${entry.name}/`, directory), `${path}/`) : /\.(png|webp|jpe?g|svg)$/i.test(entry.name) ? [path] : [];
    });
  }

  assert.deepEqual(files(root).sort(), [...Object.values(ART_FILES)].sort());
  assert(manifest.assets.reduce((sum: number, asset: any) => sum + asset.bytes, 0) < 6 * 1024 * 1024);
});
