import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { image, pixelTestOptions } from './image';
import { TEXT, LANGUAGES, ENGLISH_LEVEL_NAMES, REGION_NAMES, SKIN_NAMES, text, levelName } from '../packages/core/src/i18n';
import { LEVELS } from '../packages/core/src/campaign';
import { GameSession } from '../packages/core/src/session';
import { defaultProgress, parseProgress, SKINS } from '../packages/core/src/save';
import { ART_FILES } from '../apps/web/src/art-files';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('Chinese is the default and legacy or invalid language values do not reset progress', () => {
  assert.equal(defaultProgress().language, 'zh');
  const legacy = {version: 1, unlocked: 7, stars: [3,2,1,3,2,1], muted: true, lastLevel: 5};
  for (const language of [undefined, 'fr', null, {}, 1]) {
    const saved = parseProgress(JSON.stringify({...legacy, language}));
    assert.equal(saved.language, 'zh');
    assert.equal(saved.unlocked, 7);
    assert.equal(saved.lastLevel, 5);
    assert.deepEqual(saved.stars.slice(0,6), legacy.stars);
    assert.equal(saved.muted, true);
  }
  for (const language of LANGUAGES) assert.equal(parseProgress(JSON.stringify({...legacy, language})).language, language);
});

test('language changes persist without altering the live puzzle or its scoring', () => {
  let saved = '';
  const session = new GameSession(defaultProgress(), progress => {saved = JSON.stringify(progress);});
  session.rotate(6);
  const before = {rotations:[...session.rotations], moves:session.moves, history:[...session.history], revision:session.revision};
  session.setOverlay('settings');
  const events: string[] = [];
  session.subscribe(event => events.push(event.type));
  session.setLanguage('en');
  assert.equal(session.overlay, 'settings');
  assert.equal(session.progress.language, 'en');
  assert.equal(parseProgress(saved).language, 'en');
  assert.deepEqual({rotations:session.rotations, moves:session.moves, history:session.history, revision:session.revision}, before);
  const restored = new GameSession(parseProgress(saved));
  assert.equal(restored.progress.language, 'en');
  assert.deepEqual(restored.rotations, session.rotations);
  assert.equal(restored.moves, session.moves);
  session.setLanguage('zh');
  assert.equal(parseProgress(saved).language, 'zh');
  session.setLanguage('zh');
  assert.deepEqual(events, ['settings','settings']);
});

test('both languages cover every menu key, forty levels, four regions and all skins', () => {
  assert.deepEqual(Object.keys(TEXT.en).sort(), Object.keys(TEXT.zh).sort());
  assert.equal(ENGLISH_LEVEL_NAMES.length, LEVELS.length);
  assert.equal(new Set(ENGLISH_LEVEL_NAMES).size, 120);
  for (const language of LANGUAGES) {
    assert(Object.values(TEXT[language]).every(value => value.trim().length > 0));
    assert.equal(REGION_NAMES[language].length, 4);
    for (const skin of SKINS) assert(SKIN_NAMES[language][skin.id]);
    for (const level of LEVELS) {
      const name = levelName(language, level);
      assert(name);
      if (language === 'en') assert(!/[\u4e00-\u9fff]/.test(name));
      else assert.equal(name, level.name);
    }
    assert(!text(language,'boardLabel',{size:7,count:5}).includes('{'));
    assert(!text(language,'levelLabel',{level:40,name:levelName(language,LEVELS[39]),status:text(language,'locked')}).includes('{'));
  }
});

test('English logo is transparent, unclipped and shared by runtime assets', pixelTestOptions, () => {
  const manifest = JSON.parse(read('public/art/circuit-craftsman/manifest.json'));
  assert(ART_FILES['logo-small-en'].startsWith('branding/'));
  const pixels = image('logo-small-en');
  assert.deepEqual([pixels.width, pixels.height], [512, 256]);
  const entry = manifest.assets.find((asset: any) => asset.id === 'logo-small-en');
  assert(entry);
  assert(entry.checks.transparentPixels > 0);
  assert.equal(entry.checks.edgeVisiblePixels, 0);
  assert(entry.checks.visiblePixels > pixels.width * pixels.height * .2);
  assert(!read('apps/web/src/CanvasRenderer.ts').includes("? 'logo-en' : 'logo'"));
});

test('language controls route through PlatformAdapter and exclude discarded result filler', () => {
  const adapter = read('apps/web/src/PlatformAdapter.ts');
  const core = read('apps/web/src/GameCore.ts');
  const renderer = read('apps/web/src/CanvasRenderer.ts');
  assert(adapter.includes("lang === 'zh' ? 'zh-CN' : 'en'"));
  assert(!renderer.includes('照明设施全部通电'));
  assert(!renderer.includes('All lights are on'));
  assert(renderer.includes("core.t('hintUsed')"));
});

