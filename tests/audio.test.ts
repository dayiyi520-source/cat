import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GameCore } from '../apps/web/src/GameCore';
import { CanvasRenderer } from '../apps/web/src/CanvasRenderer';
import { ResourceManager } from '../apps/web/src/ResourceManager';
import type { PlatformAdapter, SoundName } from '../apps/web/src/PlatformAdapter';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

function createHarness() {
  const store = new Map<string, string>();
  const sounds: SoundName[] = [];
  const soundCalls: { name: SoundName; pitchScale?: number }[] = [];
  const mutedCalls: boolean[] = [];

  const adapter: PlatformAdapter = {
    getCanvas: () => ({
      canvas: {} as HTMLCanvasElement,
      ctx: {} as CanvasRenderingContext2D,
      width: 375,
      height: 667,
      dpr: 2,
      safeTop: 34,
    }),
    onTouchStart: () => () => {},
    onTouchMove: () => () => {},
    onTouchEnd: () => () => {},
    onScroll: () => () => {},
    onKeyDown: () => () => {},
    saveData: (k, v) => { store.set(k, v); return true; },
    loadData: (k) => store.get(k) ?? null,
    playSound: (s, pitchScale) => {
      sounds.push(s);
      soundCalls.push({ name: s, pitchScale });
    },
    setMuted: (m) => { mutedCalls.push(m); },
    requestFrame: () => 0,
    loadImage: async () => ({} as never),
    createOffscreenCanvas: () => null,
    now: () => 1_700_000_000_000,
    getDayKey: () => '2026-12-11',
    setTitle: () => {},
    setCursor: () => {},
    track: () => {},
    rewardedAvailable: () => false,
    showRewardedAd: async () => false,
    onShow: () => () => {},
    shareScoreCard: async () => false,
  };

  const game = new GameCore(adapter);
  game.ready = true;
  game.splashActive = false;

  const regions: { id: string; x: number; y: number; w: number; h: number; onTap: () => void }[] = [];
  const origClear = game.clearRegions.bind(game);
  const origAdd = game.addRegion.bind(game);
  game.clearRegions = () => {
    regions.length = 0;
    origClear();
  };
  game.addRegion = (region) => {
    regions.push({ id: region.id, x: region.x, y: region.y, w: region.w, h: region.h, onTap: region.onTap });
    origAdd(region);
  };

  const renderer = new CanvasRenderer();
  const res = new ResourceManager(adapter);
  res.loaded = true;
  const gradMock = () => ({ addColorStop() {} });
  const ctx = new Proxy({}, {
    get: (_target, key) => {
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return gradMock;
      if (key === 'measureText') return () => ({ width: 32 });
      return () => undefined;
    },
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;

  return { game, renderer, res, ctx, sounds, soundCalls, mutedCalls, regions };
}

test('Circuit rotations and custom editor trigger mechanical rotate, electric connect and bulb light SFX', () => {
  const { game, sounds } = createHarness();

  game.session.startRun('endless', {
    id: 950,
    name: 'Audio Test Circuit',
    region: 0,
    size: 4,
    source: 4,
    goals: [2],
    reference: 2,
    par: 2,
    tiles: [
      { kind: 'empty', initial: 0, solution: 0, required: false },
      { kind: 'empty', initial: 0, solution: 0, required: false },
      { kind: 'bulb', initial: 0, solution: 0, required: true },
      { kind: 'empty', initial: 0, solution: 0, required: false },
      { kind: 'power', initial: 0, solution: 0, required: true },
      { kind: 'straight', initial: 1, solution: 0, required: true },
      { kind: 'elbow', initial: 1, solution: 2, required: true },
      ...Array.from({ length: 9 }, () => ({ kind: 'empty' as const, initial: 0, solution: 0, required: false })),
    ],
  }, { steps: 10, time: null }, 0);

  sounds.length = 0;
  // Rotating tile 5 horizontally connects power from cell 4 without lighting bulb 2 yet -> rotate + connect
  game.tapTile(5);
  assert(sounds.includes('rotate'), 'rotating tile plays mechanical click');
  assert(sounds.includes('connect'), 'establishing live current triggers electric connect SFX');
  assert(!sounds.includes('light'), 'bulb is not lit yet');

  sounds.length = 0;
  // Rotating elbow 6 to W|N connects power up to bulb 2 (South port) -> rotate + light + complete
  game.tapTile(6);
  assert(sounds.includes('rotate'));
  assert(sounds.includes('light'), 'lighting a bulb plays light SFX');
  assert(sounds.includes('complete'), 'solving puzzle plays complete SFX');

  // Custom editor live connection & bulb illumination SFX
  sounds.length = 0;
  game.openEditor();
  game.clearEditor();
  sounds.length = 0;
  game.setEditorTool('power');
  game.tapEditorCell(4); // (0,1) facing East
  game.setEditorTool('bulb');
  game.tapEditorCell(1); // (1,0) facing South
  game.setEditorTool('elbow');
  game.tapEditorCell(5); // (1,1) placed at rot 0 (E|S) -> disconnected from West cell 4
  assert.equal(sounds.includes('connect'), false);
  game.tapEditorCell(5); // rotate to rot 1 (S|W) -> connects to power at cell 4
  assert(sounds.includes('rotate'));
  assert(sounds.includes('connect'), 'editor wire connecting to power triggers connect SFX');
  sounds.length = 0;
  game.tapEditorCell(5); // rotate to rot 2 (W|N) -> illuminates bulb at cell 1
  assert(sounds.includes('light'), 'editor bulb connecting to live circuit triggers light SFX');
});

test('Sound and BGM mute toggle stays unified inside Settings modal across viewports', () => {
  const { game, renderer, res, ctx, mutedCalls, regions } = createHarness();

  for (const viewport of [
    { width: 375, height: 667, safeTop: 34 },
    { width: 414, height: 896, safeTop: 44 },
  ]) {
    // 1. No redundant mute buttons cluttering Home, Game Header or Custom Editor
    game.openHome();
    renderer.render(ctx, game, res, 1000, viewport);
    assert.equal(regions.find((r) => r.id === 'home-mute'), undefined);

    game.playCampaign();
    renderer.render(ctx, game, res, 1200, viewport);
    assert.equal(regions.find((r) => r.id === 'top-mute'), undefined);

    game.openEditor();
    renderer.render(ctx, game, res, 1400, viewport);
    assert.equal(regions.find((r) => r.id === 'editor-mute'), undefined);
    game.closeEditor();

    // 2. Unified Settings modal sound switch toggles both BGM and SFX mute state
    game.openHome();
    game.openSettings();
    renderer.render(ctx, game, res, 1600, viewport);
    const settingsSound = regions.find((r) => r.id === 'settings-sound');
    assert(settingsSound, 'Settings modal exposes unified settings-sound switch');
    assert(settingsSound.y >= viewport.safeTop);
    assert(settingsSound.x >= 0 && settingsSound.x + settingsSound.w <= viewport.width);

    const wasMuted = game.session.progress.muted;
    settingsSound.onTap();
    assert.equal(game.session.progress.muted, !wasMuted);
    assert.equal(mutedCalls[mutedCalls.length - 1], !wasMuted);
    settingsSound.onTap();
    assert.equal(game.session.progress.muted, wasMuted);
    assert.equal(mutedCalls[mutedCalls.length - 1], wasMuted);
    game.closeOverlay();
  }
});

test('Web and WeChat adapters share healing 72 BPM BGM and tactile circuit SFX without breaking isolation', () => {
  const webAdapter = read('apps/web/src/PlatformAdapter.ts');
  const wxAdapter = read('apps/web/src/platform/WeChatAdapter.ts');

  for (const [label, src] of [['PlatformAdapter.ts', webAdapter], ['WeChatAdapter.ts', wxAdapter]] as const) {
    assert(src.includes('60 / 72'), `${label} uses slow 72 BPM healing BGM tempo`);
    assert(src.includes('createBiquadFilter'), `${label} softens BGM highs via lowpass filter`);
    assert(src.includes('1900'), `${label} warms audio spectrum`);
    assert(src.includes('connect'), `${label} implements circuit connection SFX`);
    assert(src.includes('pitchScale'), `${label} supports pentatonic pitch scaling for bulb chimes`);
  }
});

test('Lighting multiple bulbs steps light chime pitch upward along C major pentatonic scale', () => {
  const { game, soundCalls } = createHarness();

  // Power at (0,1)=cell 4 (East); bulb1 at (1,0)=cell 1 (South); bulb2 at (2,1)=cell 6 (West)
  game.session.startRun('endless', {
    id: 953,
    name: 'Pentatonic Progression',
    region: 0,
    size: 4,
    source: 4,
    goals: [6, 13],
    reference: 2,
    par: 2,
    tiles: [
      ...Array.from({ length: 4 }, () => ({ kind: 'empty' as const, initial: 0, solution: 0, required: false })),
      { kind: 'power', initial: 0, solution: 0, required: true }, // cell 4: port E
      { kind: 'tee', initial: 3, solution: 0, required: true }, // cell 5: rot3=N|E|S -> tap once -> rot0=E|S|W (lights cell 6!)
      { kind: 'bulb', initial: 1, solution: 1, required: true }, // cell 6: port W
      { kind: 'empty', initial: 0, solution: 0, required: false },
      { kind: 'empty', initial: 0, solution: 0, required: false },
      { kind: 'straight', initial: 0, solution: 1, required: true }, // cell 9: rot0=E|W -> tap once -> rot1=N|S (lights cell 13!)
      { kind: 'empty', initial: 0, solution: 0, required: false },
      { kind: 'empty', initial: 0, solution: 0, required: false },
      { kind: 'empty', initial: 0, solution: 0, required: false },
      { kind: 'bulb', initial: 2, solution: 2, required: true }, // cell 13: port N (bulb rot0=S, rot1=W, rot2=N)
      { kind: 'empty', initial: 0, solution: 0, required: false },
      { kind: 'empty', initial: 0, solution: 0, required: false },
    ],
  }, { steps: 10, time: null }, 0);

  soundCalls.length = 0;
  game.tapTile(5); // Lights 1st bulb (cell 6)
  game.tapTile(9); // Lights 2nd bulb (cell 13)
  const lightCalls = soundCalls.filter((c) => c.name === 'light');
  assert.equal(lightCalls.length, 2, 'Two bulbs lit across two moves emit two light chimes');
  assert(
    typeof lightCalls[0].pitchScale === 'number'
      && typeof lightCalls[1].pitchScale === 'number'
      && lightCalls[1].pitchScale > lightCalls[0].pitchScale,
    `Second lit bulb steps up pentatonic pitch (${lightCalls[0].pitchScale} -> ${lightCalls[1].pitchScale})`,
  );
});

