import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildCatRenderPipeline } from '../apps/web/src/CatVectorRenderer';
import type { CatToolId } from '../apps/web/src/CatVectorRenderer';
import { GameCore } from '../apps/web/src/GameCore';
import type { PlatformAdapter, SoundName } from '../apps/web/src/PlatformAdapter';
import type { CatPoseId } from '../packages/core/src/save';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

const html = read('apps/web/index.html');
const main = read('apps/web/src/main.ts');
const adapter = read('apps/web/src/PlatformAdapter.ts');
const resources = read('apps/web/src/ResourceManager.ts');
const core = read('apps/web/src/GameCore.ts');
const renderer = read('apps/web/src/CanvasRenderer.ts');
const catVector = read('apps/web/src/CatVectorRenderer.ts');

test('web entry enforces single-canvas zero-DOM rendering and portrait mobile metrics', () => {
  assert(html.includes('<canvas id="game-canvas"></canvas>'));
  for (const tag of ['<div', '<button', '<span', '<dialog']) {
    assert(!html.includes(tag), `index.html omits DOM UI tag ${tag}`);
    assert(!main.includes(tag), `main.ts omits DOM UI tag ${tag}`);
    assert(!renderer.includes(tag), `CanvasRenderer.ts omits DOM UI tag ${tag}`);
    assert(!catVector.includes(tag), `CatVectorRenderer.ts omits DOM UI tag ${tag}`);
  }
  assert(adapter.includes('export const LOGICAL_WIDTH = 375'));
  assert(adapter.includes('export const LOGICAL_HEIGHT = 667'));
  assert(adapter.includes('export const SAFE_TOP = 34'));
  assert(adapter.includes('devicePixelRatio'));
});

test('GameCore, ResourceManager, CatVectorRenderer and CanvasRenderer are strictly isolated from platform globals', () => {
  for (const [name, source] of [
    ['GameCore.ts', core],
    ['ResourceManager.ts', resources],
    ['CanvasRenderer.ts', renderer],
    ['CatVectorRenderer.ts', catVector],
  ]) {
    for (const forbidden of ['window.', 'document.', 'localStorage', 'new Audio(', 'fetch(', 'HTMLImageElement']) {
      assert(!source.includes(forbidden), `${name} must not reference ${forbidden}`);
    }
  }
  assert(core.includes("this.showToast(this.t('storageError'))"), 'Storage failures still notify the player');
});

test('CanvasRenderer renders all core screens, portrait controls, layered vector cat hero and tactical tools', () => {
  for (const regionId of ['home-help', 'home-campaign', 'home-levels', 'home-endless', 'home-daily', 'home-workshop', 'home-weather', 'home-skylight', 'top-home', 'act-hint', 'tool-wrench', 'tool-drill', 'tool-patch']) {
    assert(renderer.includes(regionId), `Canvas hit-region ${regionId} is rendered`);
  }
  assert(!renderer.includes("id: 'hdr-home'"));
  assert(!renderer.includes("id: 'top-shop'"));
  assert(renderer.includes('drawSafeTopBar'));
  assert(renderer.includes('drawHomeScreen'));
  assert(renderer.includes('drawHomeWeatherParticles'));
  assert(renderer.includes('drawHelpModal'));
  assert(renderer.includes('drawGameScreen'));
  assert(renderer.includes('drawLevelsScreen'));
  assert(renderer.includes('drawVectorCat('));
  for (const outfit of ['overalls', 'hoodie', 'tuxedo', 'astronaut']) {
    assert(catVector.includes(`'${outfit}'`), `CatVectorRenderer supports ${outfit} outfit`);
  }
  for (const acc of ['cape', 'scarf', 'goggles', 'crown']) {
    assert(catVector.includes(`'${acc}'`), `CatVectorRenderer supports ${acc} accessory`);
  }
  for (const pose of ['wave', 'salute', 'celebrate']) {
    assert(catVector.includes(`'${pose}'`), `CatVectorRenderer supports ${pose} pose`);
  }
});

test('CatVectorRenderer separates body/clothing/accessory/prop layers with pose-driven dynamic Z-index', () => {
  const poses: CatPoseId[] = ['idle', 'wave', 'salute', 'celebrate'];
  const outfits = ['default', 'overalls', 'hoodie', 'tuxedo', 'astronaut'];
  const accessories = ['none', 'cape', 'scarf', 'goggles', 'crown'];

  for (const pose of poses) {
    for (const outfit of outfits) {
      for (const accessory of accessories) {
        const layers = buildCatRenderPipeline({ pose, outfit, accessory, x: 0, y: 0, size: 200, timeMs: 1200 });
        const z = new Map(layers.map((layer) => [layer.id, layer.zIndex]));

        // Strictly sorted ascending Z-index
        for (let i = 1; i < layers.length; i++) {
          assert(layers[i].zIndex >= layers[i - 1].zIndex, `${pose}/${outfit}/${accessory} pipeline must be Z-sorted`);
        }

        // Clothing & headgear always layer above their underlying body parts
        assert(z.get('clothing:outfit-torso')! > z.get('body:lower-torso')!);
        assert(z.get('accessory:helmet')! > z.get('body:head')!);

        if (accessory === 'cape') {
          assert(z.get('accessory:cape')! < z.get('body:tail')!);
        }
        if (accessory === 'scarf') {
          assert(z.get('accessory:scarf')! > z.get('clothing:outfit-torso')!);
          assert(z.get('accessory:scarf')! < z.get('body:head')!);
        }
        if (accessory === 'goggles') {
          assert(z.get('accessory:goggles')! > z.get('accessory:helmet')!);
        }
        if (accessory === 'crown') {
          assert(z.get('accessory:crown')! > z.get('accessory:helmet')!);
        }

        // Handheld electrician tool ALWAYS renders strictly above the cat's paw/hand layer
        assert(z.get('prop:tool-drill')! > z.get('body:right-paw')!);
        assert(z.get('body:right-paw')! > z.get('body:right-arm')!);
        if (z.has('clothing:right-sleeve')) {
          assert(z.get('clothing:right-sleeve')! > z.get('body:right-arm')!);
          assert(z.get('body:right-paw')! > z.get('clothing:right-sleeve')!);
        }

        // Pose-driven dynamic Z-index checks (zero unintended occlusion)
        if (pose === 'idle') {
          assert(z.get('body:left-paw')! < z.get('body:head')!);
          assert(z.get('body:right-paw')! < z.get('body:head')!);
        } else if (pose === 'wave') {
          assert(z.get('body:left-arm')! > z.get('accessory:helmet')!);
          assert(z.get('body:left-paw')! > z.get('accessory:helmet')!);
          assert(z.get('body:right-paw')! < z.get('body:head')!);
        } else if (pose === 'salute') {
          assert(z.get('body:salute-upper-arm')! < z.get('body:head')!);
          assert(z.get('body:salute-forearm')! > z.get('accessory:helmet')!);
          assert(z.get('body:salute-paw')! > z.get('accessory:helmet')!);
          if (z.has('clothing:salute-forearm-sleeve')) {
            assert(z.get('clothing:salute-forearm-sleeve')! > z.get('body:salute-forearm')!);
          }
        } else if (pose === 'celebrate') {
          assert(z.get('body:left-paw')! > z.get('accessory:helmet')!);
          assert(z.get('body:right-paw')! > z.get('accessory:helmet')!);
          assert(z.get('prop:tool-drill')! > z.get('body:right-paw')!);
        }
      }
    }
  }
});

test('Dedicated drill, wrench, and screwdriver tool sequences keep tools above hand and sync with circuit interaction', () => {
  const tools: CatToolId[] = ['drill', 'wrench', 'screwdriver'];
  for (const tool of tools) {
    // 1. Grab from toolbox phase (progress < 0.38)
    const grabLayers = buildCatRenderPipeline({
      pose: 'salute',
      outfit: 'hoodie',
      accessory: 'scarf',
      x: 0,
      y: 0,
      size: 200,
      timeMs: 900,
      toolAction: { tool, progress: 0.25 },
    });
    const gz = new Map(grabLayers.map((l) => [l.id, l.zIndex]));
    assert(gz.has('prop:toolbox'), `${tool} grab shows open toolbox`);
    assert(gz.get(`prop:tool-${tool}`)! > gz.get('body:right-paw')!, `${tool} stays strictly above paw during grab`);

    // 2. Operate tool phase (progress >= 0.38)
    const opLayers = buildCatRenderPipeline({
      pose: 'idle',
      outfit: 'astronaut',
      accessory: 'crown',
      x: 0,
      y: 0,
      size: 200,
      timeMs: 1400,
      toolAction: { tool, progress: 0.72 },
    });
    const oz = new Map(opLayers.map((l) => [l.id, l.zIndex]));
    assert(!oz.has('prop:toolbox'), 'toolbox fades away by peak operate phase');
    assert(oz.get('body:right-paw')! > oz.get('accessory:helmet')!, `${tool} working hand promotes above helmet`);
    assert(oz.get(`prop:tool-${tool}`)! > oz.get('body:right-paw')!, `${tool} stays strictly above hand during operate`);
  }

  // 3. Synchronized GameCore flow: toggleTool -> tapTile -> grab -> operate impact -> board mutation
  const sounds: SoundName[] = [];
  const store = new Map<string, string>();
  const mockAdapter: PlatformAdapter = {
    getCanvas: () => ({} as never),
    onTouchStart: () => () => {},
    onTouchMove: () => () => {},
    onTouchEnd: () => () => {},
    onScroll: () => () => {},
    onKeyDown: () => () => {},
    saveData: (k, v) => { store.set(k, v); return true; },
    loadData: (k) => store.get(k) ?? null,
    playSound: (s) => { sounds.push(s); },
    setMuted: () => {},
    requestFrame: () => 0,
    loadImage: async () => ({} as never),
    createOffscreenCanvas: () => null,
    now: () => 1000000,
    getDayKey: () => '2026-12-02',
    setTitle: () => {},
    setCursor: () => {},
  };

  const game = new GameCore(mockAdapter);
  game.ready = true;
  game.session.startRun('endless', {
    id: 901,
    name: 'Test Tactical',
    region: 1,
    size: 4,
    source: 0,
    goals: [3],
    reference: 3,
    tiles: [
      { kind: 'power', initial: 0, solution: 0, required: true },
      { kind: 'rock', initial: 0, solution: 0, required: false },
      { kind: 'pit', initial: 0, solution: 0, required: false },
      { kind: 'bulb', initial: 0, solution: 0, required: true },
      ...Array.from({ length: 12 }, () => ({ kind: 'empty' as const, initial: 0, solution: 0, required: false })),
    ],
  }, { steps: 10, time: 30 }, 0);

  // Use drill on rock cell (1)
  game.toggleTool('drill');
  assert.equal(game.armedTool, 'drill');
  assert.equal(game.getCatToolAction()?.tool, 'drill');

  game.tapTile(1);
  assert.equal(game.armedTool, null);
  assert(game.toolSequence, 'tapping valid target launches synchronized tool sequence');
  assert.equal(game.toolSequence.applied, false);
  assert.equal(game.session.level.tiles[1].kind, 'rock', 'board stays intact during toolbox grab');

  // Advance through grab phase (0.20s -> progress ~0.29)
  game.update(0.2);
  assert.equal(game.toolSequence?.applied, false);
  assert(game.getCatToolAction()!.progress < 0.38);

  // Advance across strike frame (total 0.42s -> progress ~0.62 >= 0.56)
  game.update(0.22);
  assert.equal(game.toolSequence?.applied, true);
  assert.equal(game.session.level.tiles[1].kind, 'cross', 'rock shatters into 4-way wire synchronously on strike frame');
  assert(sounds.includes('drill'), 'tool sound fires right on synchronized strike frame');

  // Use patch (screwdriver action) on pit cell (2)
  game.update(0.4); // finish follow-through
  assert.equal(game.toolSequence, null);
  game.toggleTool('patch');
  assert.equal(game.getCatToolAction()?.tool, 'screwdriver');
  game.tapTile(2);
  game.update(0.42);
  assert.equal(game.session.level.tiles[2].kind, 'cross', 'pit repairs synchronously with screwdriver strike');
  assert(sounds.includes('patch'));
});

test('Dynamic weather equips raincoat, activates lamp warming mood, scales tool speed, and affects run timer', () => {
  // 1. CatVectorRenderer raincoat + lamp warming layer ordering
  const rainWarmLayers = buildCatRenderPipeline({
    pose: 'idle',
    outfit: 'overalls',
    accessory: 'goggles',
    x: 0,
    y: 0,
    size: 200,
    timeMs: 1200,
    weatherMood: { weather: 'rain', timeOfDay: 'night', warmingByLamp: true },
  });
  for (let i = 1; i < rainWarmLayers.length; i++) {
    assert(rainWarmLayers[i].zIndex >= rainWarmLayers[i - 1].zIndex, 'rain warm layers strictly Z-sorted');
  }
  const rwz = new Map(rainWarmLayers.map((l) => [l.id, l.zIndex]));
  assert(rwz.has('clothing:weather-raincoat'), 'rain adds waterproof raincoat torso');
  assert(rwz.has('clothing:weather-rainhood'), 'rain adds waterproof rainhood');
  assert(rwz.has('fx:weather-mood'), 'lamp warming emits warmth mood particles');
  assert(rwz.get('clothing:weather-raincoat')! > rwz.get('clothing:outfit-torso')!);
  assert(rwz.get('clothing:weather-rainhood')! > rwz.get('accessory:helmet')!);
  assert(rwz.get('accessory:goggles')! > rwz.get('clothing:weather-rainhood')!);
  assert(rwz.get('body:right-paw')! > rwz.get('clothing:right-raincoat-sleeve')!);
  assert(rwz.get('prop:tool-drill')! > rwz.get('body:right-paw')!);

  const saluteRainLayers = buildCatRenderPipeline({
    pose: 'salute',
    outfit: 'hoodie',
    accessory: 'none',
    x: 0,
    y: 0,
    size: 200,
    timeMs: 1200,
    weatherMood: { weather: 'rain', timeOfDay: 'night', warmingByLamp: false },
  });
  const srz = new Map(saluteRainLayers.map((l) => [l.id, l.zIndex]));
  assert(srz.get('clothing:salute-upper-raincoat')! > srz.get('clothing:salute-upper-sleeve')!);
  assert(srz.get('clothing:salute-forearm-raincoat')! > srz.get('clothing:salute-forearm-sleeve')!);
  assert(srz.get('body:salute-paw')! > srz.get('clothing:salute-forearm-raincoat')!);
  assert(!renderer.includes('stageCx - 48'), 'Home cat stays centered on golden cushion during weather warming');

  // 2. GameCore weather cycling, lamp warming state, faster tools in rain, slower timer in snow
  const store = new Map<string, string>();
  const mockAdapter: PlatformAdapter = {
    getCanvas: () => ({} as never),
    onTouchStart: () => () => {},
    onTouchMove: () => () => {},
    onTouchEnd: () => () => {},
    onScroll: () => () => {},
    onKeyDown: () => () => {},
    saveData: (k, v) => { store.set(k, v); return true; },
    loadData: (k) => store.get(k) ?? null,
    playSound: () => {},
    setMuted: () => {},
    requestFrame: () => 0,
    loadImage: async () => ({} as never),
    createOffscreenCanvas: () => null,
    now: () => new Date(2026, 6, 4, 14, 0, 0).getTime(),
    getDayKey: () => '2026-07-04',
    setTitle: () => {},
    setCursor: () => {},
  };

  const game = new GameCore(mockAdapter);
  game.ready = true;
  game.session.addCoins(1000);
  // Build feeder -> post -> lamp so Warm Floor Lamp is lit
  game.session.buyHouseItem('feeder');
  game.session.buyHouseItem('post');
  game.session.buyHouseItem('lamp');

  // Cycle from auto -> day -> night -> rain
  game.cycleWeather(); // day
  assert.equal(game.getWeatherState().timeOfDay, 'day');
  assert.equal(game.isCatWarmingByLamp(), false);

  game.cycleWeather(); // night
  assert.equal(game.getWeatherState().timeOfDay, 'night');

  game.cycleWeather(); // rain
  assert.equal(game.getWeatherState().weather, 'rain');
  assert.equal(game.isCatWarmingByLamp(), true);
  assert.equal(game.getCatWeatherMood().warmingByLamp, true);
  assert.equal(game.getWeatherEffects().efficiencyMultiplier, 1.25);

  // Rain boosts tool strike speed (shorter duration than baseline 0.68s)
  game.session.startRun('endless', {
    id: 902,
    name: 'Rain Speed',
    region: 1,
    size: 4,
    source: 0,
    goals: [3],
    reference: 3,
    tiles: [
      { kind: 'power', initial: 0, solution: 0, required: true },
      { kind: 'rock', initial: 0, solution: 0, required: false },
      { kind: 'empty', initial: 0, solution: 0, required: false },
      { kind: 'bulb', initial: 0, solution: 0, required: true },
      ...Array.from({ length: 12 }, () => ({ kind: 'empty' as const, initial: 0, solution: 0, required: false })),
    ],
  }, { steps: 10, time: 30 }, 0);
  game.toggleTool('drill');
  game.tapTile(1);
  assert(game.toolSequence && game.toolSequence.duration < 0.65, 'rain speeds up tactical tool animation');

  // Snow slows countdown timer via timeTickScale (0.85)
  game.cycleWeather(); // snow
  assert.equal(game.getWeatherState().weather, 'snow');
  const beforeTime = game.session.timeLeft!;
  game.update(1.0);
  const elapsed = beforeTime - game.session.timeLeft!;
  assert(Math.abs(elapsed - 0.85) < 0.01, `snow scales 1s tick down to ${elapsed}`);
});
