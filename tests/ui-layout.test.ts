import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

const html = read('apps/web/index.html');
const main = read('apps/web/src/main.ts');
const adapter = read('apps/web/src/PlatformAdapter.ts');
const resources = read('apps/web/src/ResourceManager.ts');
const core = read('apps/web/src/GameCore.ts');
const renderer = read('apps/web/src/CanvasRenderer.ts');

test('web entry enforces single-canvas zero-DOM rendering and portrait mobile metrics', () => {
  assert(html.includes('<canvas id="game-canvas"></canvas>'));
  for (const tag of ['<div', '<button', '<span', '<dialog']) {
    assert(!html.includes(tag), `index.html omits DOM UI tag ${tag}`);
    assert(!main.includes(tag), `main.ts omits DOM UI tag ${tag}`);
    assert(!renderer.includes(tag), `CanvasRenderer.ts omits DOM UI tag ${tag}`);
  }
  assert(adapter.includes('export const LOGICAL_WIDTH = 375'));
  assert(adapter.includes('export const LOGICAL_HEIGHT = 667'));
  assert(adapter.includes('export const SAFE_TOP = 34'));
  assert(adapter.includes('devicePixelRatio'));
});

test('GameCore, ResourceManager and CanvasRenderer are strictly isolated from platform globals', () => {
  for (const [name, source] of [
    ['GameCore.ts', core],
    ['ResourceManager.ts', resources],
    ['CanvasRenderer.ts', renderer],
  ]) {
    for (const forbidden of ['window.', 'document.', 'localStorage', 'new Audio(', 'fetch(', 'HTMLImageElement']) {
      assert(!source.includes(forbidden), `${name} must not reference ${forbidden}`);
    }
  }
  assert(core.includes("this.showToast(this.t('storageError'))"), 'Storage failures still notify the player');
});

test('CanvasRenderer renders all core screens, portrait controls, cat hero and tactical tools', () => {
  for (const regionId of ['home-help', 'home-campaign', 'home-levels', 'home-endless', 'home-daily', 'home-workshop', 'top-home', 'act-hint', 'tool-wrench', 'tool-drill', 'tool-patch']) {
    assert(renderer.includes(regionId), `Canvas hit-region ${regionId} is rendered`);
  }
  assert(!renderer.includes("id: 'hdr-home'"));
  assert(!renderer.includes("id: 'top-shop'"));
  assert(renderer.includes('drawSafeTopBar'));
  assert(renderer.includes('drawHomeScreen'));
  assert(renderer.includes('drawHelpModal'));
  assert(renderer.includes('drawGameScreen'));
  assert(renderer.includes('drawLevelsScreen'));
});
