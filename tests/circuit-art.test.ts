import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import geometry from '../packages/core/src/circuit-art-geometry.json';
import { BASE_MASK, DIRECTIONS, rotateMask } from '../packages/core/src/rules';
import type { TileKind } from '../packages/core/src/rules';
import type { ArtKey } from '../apps/web/src/assets';
import { image, pixelTestOptions } from './image';

function rotate(source: PNG): PNG {
  const target = new PNG({ width: source.width, height: source.height });
  for (let y = 0; y < source.height; y++) for (let x = 0; x < source.width; x++) {
    const input = (y * source.width + x) * 4;
    source.data.copy(target.data, (x * source.width + source.width - 1 - y) * 4, input, input + 4);
  }
  return target;
}
function section(pixels: PNG, ordinal: number): number[] {
  const edge = geometry.faceInset + 2;
  const result: number[] = [];
  for (let i = 70; i < pixels.width - 70; i++) {
    const x = ordinal === 0 || ordinal === 2 ? i : ordinal === 1 ? pixels.width - 1 - edge : edge;
    const y = ordinal === 1 || ordinal === 3 ? i : ordinal === 2 ? pixels.height - 1 - edge : edge;
    if (pixels.data[(y * pixels.width + x) * 4 + 3] > 16) result.push(i);
  }
  return result;
}

test('lit and unlit bulbs share 256x256 geometry and lit glass is visibly brighter', pixelTestOptions, () => {
  const off = image('tile-bulb-off'), on = image('tile-bulb-on');
  assert.deepEqual([on.width, on.height], [geometry.textureSize, geometry.textureSize]);
  assert.deepEqual([off.width, off.height], [on.width, on.height]);
  let glassPixels = 0, offLight = 0, onLight = 0;
  for (let y = geometry.glassTop; y <= geometry.glassBottom; y++) {
    for (let x = 70; x < off.width - 70; x++) {
      const p = (y * off.width + x) * 4;
      if (off.data[p + 3] > 128 && on.data[p + 3] > 128) {
        glassPixels++;
        offLight += .2126 * off.data[p] + .7152 * off.data[p + 1] + .0722 * off.data[p + 2];
        onLight += .2126 * on.data[p] + .7152 * on.data[p + 1] + .0722 * on.data[p + 2];
      }
    }
  }
  assert(glassPixels > 5000);
  assert((onLight - offLight) / glassPixels > 5, 'Lit bulb glass is visibly brighter than unlit bulb');
});

test('pipe, source and bulb contacts retain opaque center alignment after every rotation', pixelTestOptions, () => {
  const types: [ArtKey, TileKind][] = [['tile-straight', 'straight'], ['tile-elbow', 'elbow'], ['tile-tee', 'tee'], ['tile-cross', 'cross'], ['tile-power', 'power'], ['tile-bulb-off', 'bulb'], ['tile-bulb-on', 'bulb']];
  for (const [id, kind] of types) {
    let pixels = image(id);
    assert.deepEqual([pixels.width, pixels.height], [geometry.textureSize, geometry.textureSize]);
    for (let turns = 0; turns < 4; turns++) {
      const mask = rotateMask(BASE_MASK[kind], turns);
      DIRECTIONS.forEach((direction, ordinal) => {
        if (!(mask & direction.bit)) return;
        const locations = section(pixels, ordinal);
        assert(locations.includes(geometry.center), `${id} rotation ${turns} port ${ordinal} covers center`);
      });
      pixels = rotate(pixels);
    }
  }
});

test('finished pipe sprites differ from empty plate along each active branch', pixelTestOptions, () => {
  const plate = image('tile-empty');
  for (const kind of ['straight', 'elbow', 'tee', 'cross'] as const) {
    const pixels = image(`tile-${kind}`);
    DIRECTIONS.forEach(direction => {
      if (!(BASE_MASK[kind] & direction.bit)) return;
      let diffCount = 0;
      for (let i = geometry.center - 24; i <= geometry.center + 24; i++) {
        const x = direction.dx ? (direction.dx > 0 ? 200 : 55) : i;
        const y = direction.dy ? (direction.dy > 0 ? 200 : 55) : i;
        const p = (y * pixels.width + x) * 4;
        const dr = Math.abs(pixels.data[p] - plate.data[p]);
        const dg = Math.abs(pixels.data[p + 1] - plate.data[p + 1]);
        const db = Math.abs(pixels.data[p + 2] - plate.data[p + 2]);
        if (dr + dg + db > 45) diffCount++;
      }
      assert(diffCount >= 12, `${kind} branch ${direction.bit} shows pipe detail`);
    });
  }
});

test('manifest registration retains the runtime geometry contract', () => {
  const manifest = JSON.parse(readFileSync(new URL('../public/art/circuit-craftsman/manifest.json', import.meta.url), 'utf8'));
  assert.deepEqual(manifest.geometry, geometry);
  for (const id of ['tile-straight', 'tile-elbow', 'tile-tee', 'tile-cross', 'tile-power', 'tile-bulb-off', 'tile-bulb-on']) {
    const entry = manifest.assets.find((asset: any) => asset.id === id);
    assert.equal(entry.width, geometry.textureSize);
    assert.equal(entry.height, geometry.textureSize);
    assert.equal(entry.registration.pipeWidth, geometry.pipeWidth);
    assert.equal(entry.registration.contactWidth, geometry.collarWidth);
  }
});
