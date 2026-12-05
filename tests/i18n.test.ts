import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TEXT, REGION_NAMES, SKIN_NAMES, text, levelName } from '../packages/core/src/i18n';
import { LEVELS } from '../packages/core/src/campaign';
import { defaultProgress, parseProgress, SKINS } from '../packages/core/src/save';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('legacy language fields are ignored without resetting progress', () => {
  const legacy = { version: 1, unlocked: 7, stars: [3, 2, 1, 3, 2, 1], muted: true, lastLevel: 5, language: 'en' };
  const saved = parseProgress(JSON.stringify(legacy));
  assert.equal(saved.unlocked, 7);
  assert.equal(saved.lastLevel, 5);
  assert.deepEqual(saved.stars.slice(0, 6), legacy.stars);
  assert.equal(saved.muted, true);
  assert.equal('language' in saved, false, 'the Chinese-only build drops the old language field');
  assert.deepEqual(defaultProgress().stars, saved.stars.map(() => 0));
});

test('Chinese copy covers every menu key, 120 levels, four regions and all skins', () => {
  assert(Object.values(TEXT).every((value) => value.trim().length > 0));
  assert.equal(REGION_NAMES.length, 4);
  for (const skin of SKINS) assert(SKIN_NAMES[skin.id]);
  for (const level of LEVELS) {
    assert.equal(levelName(level), level.name);
    assert(level.name.trim().length > 0);
  }
  assert(!text('boardLabel', { size: 7, count: 5 }).includes('{'));
  assert(!text('levelLabel', { level: 40, name: levelName(LEVELS[39]), status: text('locked') }).includes('{'));
});

test('Chinese-only build drops the language picker and keeps adapter title in zh-CN', () => {
  const adapter = read('apps/web/src/PlatformAdapter.ts');
  const renderer = read('apps/web/src/CanvasRenderer.ts');
  assert(adapter.includes("document.documentElement.lang = 'zh-CN'"));
  assert(!renderer.includes('settings-language'));
  assert(!renderer.includes('English'));
  assert(!renderer.includes('language ==='));
  assert(renderer.includes("core.t('hintUsed')"));
});
