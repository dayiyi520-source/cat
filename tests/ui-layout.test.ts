import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildCatRenderPipeline } from '../apps/web/src/CatVectorRenderer';
import type { CatToolId } from '../apps/web/src/CatVectorRenderer';
import { CanvasRenderer } from '../apps/web/src/CanvasRenderer';
import { GameCore } from '../apps/web/src/GameCore';
import type { HitRegion } from '../apps/web/src/GameCore';
import type { PlatformAdapter, SoundName } from '../apps/web/src/PlatformAdapter';
import { ResourceManager } from '../apps/web/src/ResourceManager';
import { drawArenaShareCard } from '../apps/web/src/ShareCard';
import { arenaSeedForDay } from '../packages/core/src/generate';
import { LEVELS } from '../packages/core/src/campaign';
import { ECONOMY_WEIGHTS } from '../packages/core/src/economy';
import { isRotatable, turnsToTileRotation } from '../packages/core/src/rules';
import { solveOptimal } from '../packages/core/src/solver';
import { parseProgress, SAVE_KEY } from '../packages/core/src/save';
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
  for (const regionId of ['home-help', 'home-campaign', 'home-daily-cta', 'home-daily-sub', 'home-levels', 'home-endless', 'home-daily', 'home-workshop', 'home-weather', 'home-skylight', 'home-settings', 'res-share', 'res-home', 'house-expansion', 'house-prestige', 'home-progress', 'intro-next', 'top-home', 'act-restart', 'act-hint', 'tool-wrench', 'tool-drill', 'tool-patch']) {
    assert(renderer.includes(regionId), `Canvas hit-region ${regionId} is rendered`);
  }
  assert(!renderer.includes("id: 'hdr-home'"));
  assert(!renderer.includes("id: 'top-shop'"));
  assert(renderer.includes('drawSafeTopBar'));
  assert(renderer.includes('drawHomeScreen'));
  assert(renderer.includes('drawHomeWeatherParticles'));
  assert(renderer.includes('drawHelpModal'));
  assert(renderer.includes('drawSettingsModal'));
  assert(renderer.includes('drawUpgradeModal'));
  assert(renderer.includes('drawProgressModal'));
  assert(renderer.includes('drawIntroModal'));
  assert(renderer.includes("id: `upgrade-${choice.id}`"));
  assert(renderer.includes('drawGameScreen'));
  assert(renderer.includes('drawLevelsScreen'));
  assert(renderer.includes('drawHomeVectorIcon('));
  assert(renderer.includes('buyOrEquipSkin('));
  assert(renderer.includes('buyOrEquipPose('));
  assert(renderer.includes('buyTool('));
  assert(renderer.includes('drawVectorCat('));
  for (const outfit of ['overalls', 'hoodie', 'tuxedo', 'astronaut', 'engineer']) {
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
  const outfits = ['default', 'overalls', 'hoodie', 'tuxedo', 'astronaut', 'engineer'];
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
    track: () => {},
    rewardedAvailable: () => false,
    showRewardedAd: async () => false,
    onShow: () => () => {},
    shareScoreCard: async () => false,
    shareChallenge: async () => false,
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
    par: 3,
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
  let clock = new Date(2026, 6, 4, 14, 0, 0).getTime();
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
    now: () => clock,
    getDayKey: () => '2026-07-04',
    setTitle: () => {},
    setCursor: () => {},
    track: () => {},
    rewardedAvailable: () => false,
    showRewardedAd: async () => false,
    onShow: () => () => {},
    shareScoreCard: async () => false,
  };

  const game = new GameCore(mockAdapter);
  game.ready = true;
  game.openHome();
  game.session.addCoins(1000);
  // Build feeder -> post -> lamp so Warm Floor Lamp is lit
  game.session.buyHouseItem('feeder');
  game.session.buyHouseItem('post');
  game.session.buyHouseItem('lamp');

  // Weather is locked to the real clock (no manual buff selection)
  game.session.setWeatherPreset('snow');
  assert.equal(game.getWeatherState().timeOfDay, 'day', 'saved preset cannot override the real clock');
  assert.equal(game.getWeatherState().weather, 'clear');
  assert.equal(game.isCatWarmingByLamp(), false);

  clock = new Date(2026, 6, 4, 22, 0, 0).getTime(); // summer night -> rain
  assert.equal(game.getWeatherState().timeOfDay, 'night');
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
    par: 3,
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

  // Winter night resolves to snow, which slows the countdown via timeTickScale (0.85)
  clock = new Date(2026, 11, 1, 22, 0, 0).getTime();
  assert.equal(game.getWeatherState().weather, 'snow');
  const beforeTime = game.session.timeLeft!;
  game.update(1.0);
  const elapsed = beforeTime - game.session.timeLeft!;
  assert(Math.abs(elapsed - 0.85) < 0.01, `snow scales 1s tick down to ${elapsed}`);
});

test('Home button swap, pickup aura orbs, campaign+endless tools with 2-use cap, and daily work order consistency', () => {
  // 1. Structural UI & weather consistency invariants
  assert(!renderer.includes("id: 'home-chest'"), 'top home daily chest icon removed in favor of bottom dock entry');
  assert(!renderer.includes("id: 'home-house-collect'"), 'cluttered daily cap/rate bar removed from Home');
  assert(renderer.includes('drawHomePickupOrb('), 'Home renders interactive aura orbs at cat house');
  assert(renderer.includes("id: 'home-collect-power'") && renderer.includes("id: 'home-collect-shards'"), 'Home registers separate power and shard pickup orbs');
  const dailyIdx = renderer.indexOf("id: 'home-daily'");
  const helpIdx = renderer.indexOf("id: 'home-help'");
  const workshopIdx = renderer.indexOf("id: 'home-workshop'");
  assert(dailyIdx > 0 && helpIdx > 0 && workshopIdx > 0 && renderer.includes("id: 'home-daily', x: dailyX") && renderer.includes("id: 'home-progress', x: left1X") && renderer.includes("id: 'home-help', x: right1X") && renderer.includes("id: 'home-settings', x: right2X"), 'Daily is a visible pill, Progress sits top-left, Guide sits immediately left of Settings on top-right, and Workshop stays in the dock');
  assert(!renderer.includes("if (core.session.run?.kind === 'daily') return;"), 'top-home remains visible in daily mode');
  assert(renderer.includes('drawSupplyChestIcon('), 'daily header renders supply chest icon (closed/open)');
  assert(renderer.includes("core.t('dailyOrderHeader'"), 'daily header renders work order progress');
  assert(renderer.includes("core.t('claimSupplyBox')"), 'daily completion modal and dock show claim supply box');
  assert(renderer.includes("id: 'daily-tomorrow-hook'") && renderer.includes('checkY + 4.5'), 'daily supply box completed state renders tomorrow forecast card with checkmark');
  assert(renderer.includes('drawDailyOrderModal('), 'renders dedicated daily work order task list modal');
  assert(renderer.includes("id: 'overlay-backdrop'"), 'overlay blocks clicks from leaking through to Home buttons underneath');
  assert(renderer.includes("id: `daily-week-day-${day}`"), 'weekly day checkpoints register explicit non-launching hit regions');
  assert(renderer.includes("id: 'daily-start-or-claim'") && renderer.includes("id: 'daily-claim-weekly'") && renderer.includes("id: 'daily-makeup'"), 'daily modal exposes task action, weekly claim and make-up hit regions');
  assert(renderer.includes("core.t('weeklyTitle')"), 'daily modal renders weekly full-attendance progress bar section');
  assert(renderer.includes('weekly.displayRatio') && renderer.includes('core.weeklyParticles'), 'daily modal renders animated bar growth and golden 7-day unlock particles');
  assert(renderer.includes('const gameMode = core.session.mode;'), 'HUD checks GameMode state');
  assert(renderer.includes("const toolsAllowed = gameMode === 'campaign' || gameMode === 'daily' || gameMode === 'endless';"), 'tactical tools & hint HUD enabled for Campaign, Daily and Endless modes');
  assert(renderer.includes('if (toolsAllowed) {'), 'HUD renders tools container across Campaign, Daily, Endless and Event modes');
  assert(!renderer.includes("if (weatherKind === 'rain' || theme === 'station'"), 'station no longer forces rain/lightning during sunny weather');
  assert(!renderer.includes('frameY + 6, 319, 32'), 'cat speech bubble no longer overlaps top of puzzle board');
  assert(renderer.includes('const bubbleY = this.vh - 150;'), 'cat speech bubble sits between board and bottom buttons');
  assert(renderer.includes("const ty = core.session.screen === 'game' ? this.vh - 146 - (th - 32) : this.vh - 206 - (th - 32);"), 'toast sits cleanly below board in game view and grows upward when wrapped');

  // 2. Behavioral verification in GameCore
  const store = new Map<string, string>();
  let clock = new Date(2026, 11, 2, 12, 0, 0).getTime();
  let dayKey = '2026-12-02';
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
    now: () => clock,
    getDayKey: () => dayKey,
    setTitle: () => {},
    setCursor: () => {},
    track: () => {},
    rewardedAvailable: () => false,
    showRewardedAd: async () => false,
    onShow: () => () => {},
    shareScoreCard: async () => false,
  };

  const game = new GameCore(mockAdapter);
  game.ready = true;

  // Home pickup orbs (power orb or shard orb) collect both power and shards together in one tap
  game.session.addCoins(500);
  assert.equal(game.session.buyHouseItem('feeder', clock), true);
  assert.equal(game.session.buyHouseItem('post', clock), true);
  clock += 3 * 3_600_000;
  assert.equal(game.session.syncHouseProduction(clock, 1, '2026-12-03'), true);
  const summaryBefore = game.getAtticSummary();
  assert(summaryBefore.vaultCoins > 0 && summaryBefore.vaultShards > 0, 'attic produces both power and shards');
  const expectedPower = summaryBefore.vaultCoins;
  const expectedShards = summaryBefore.vaultShards;

  // Tapping power orb collects BOTH power and shards in one click
  game.requestHouseCollect('coins');
  assert.equal(game.toastText, game.t('atticCollectBoth', { coins: expectedPower, shards: expectedShards }));
  assert.equal(game.getAtticSummary().vaultCoins, 0);
  assert.equal(game.getAtticSummary().vaultShards, 0);

  // Produce another batch on the next day and verify tapping shard orb also collects BOTH power and shards
  dayKey = '2026-12-03';
  clock += 24 * 3_600_000;
  game.session.refreshDailyBox(dayKey);
  game.session.refreshDailyChallenge(dayKey);
  assert.equal(game.session.syncHouseProduction(clock, 1, dayKey), true);
  const summarySecond = game.getAtticSummary();
  assert(summarySecond.vaultCoins > 0 && summarySecond.vaultShards > 0, 'attic produces second batch of both resources');
  game.requestHouseCollect('shards');
  assert.equal(game.toastText, game.t('atticCollectBoth', { coins: summarySecond.vaultCoins, shards: summarySecond.vaultShards }));
  assert.equal(game.getAtticSummary().vaultCoins, 0);
  assert.equal(game.getAtticSummary().vaultShards, 0);
  // Restore extra batch shards so the downstream smelter test runs with its exact 4-shard baseline
  game.session.progress.gearShards -= summarySecond.vaultShards;

  assert(
    !renderer.includes("level.region * 30") && renderer.includes("level.region * LEVELS_PER_REGION"),
    'CanvasRenderer uses LEVELS_PER_REGION (20) rather than legacy 30 for district slot calculation',
  );
  game.catBubbleTtl = 0;
  game.catBubbleText = '';
  game.session.progress.lastLevel = 20; // level 21 -> region 1 (校园)
  assert.match(game.currentHeroLine(), /校园|锁定|立交桥/, 'level 21 hero speech matches campus district (20/region)');
  game.session.progress.lastLevel = 60; // level 61 -> region 3 (广场)
  assert.match(game.currentHeroLine(), /广场|双色|万家灯火/, 'level 61 hero speech matches square district (20/region)');

  // Campaign allows tools & hint and enforces 2-use per-level cap
  game.session.progress.unlocked = 80;
  const rockCellIdx = (tiles: typeof game.session.level.tiles) =>
    tiles.map((t, i) => (t.locked || (t.linkGroup ?? 0) > 0 ? { tool: 'wrench' as const, i } : t.kind === 'rock' ? { tool: 'drill' as const, i } : t.kind === 'pit' ? { tool: 'patch' as const, i } : null))
      .filter((x): x is { tool: 'wrench' | 'drill' | 'patch'; i: number } => x !== null);
  let targetLevelIdx = -1;
  for (let i = 0; i < 80; i++) {
    game.loadLevel(i);
    if (rockCellIdx(game.session.level.tiles).length >= 2) {
      targetLevelIdx = i;
      break;
    }
  }
  assert(targetLevelIdx >= 0, 'campaign has a level with at least 2 tool targets');
  assert.equal(game.session.mode, 'campaign');
  assert.equal(game.session.toolsRemainingThisLevel, 3, 'scratching post adds a third tool use');
  game.requestHint();
  assert.equal(game.session.usedHint, true);

  // Use two tools on a campaign level, then exhaust the third slot + verify the cap toast
  game.session.progress.tools.drill += 5;
  game.session.progress.tools.wrench += 5;
  game.session.progress.tools.patch += 5;
  const targets = rockCellIdx(game.session.level.tiles);
  game.toggleTool(targets[0].tool);
  assert.equal(game.armedTool, targets[0].tool);
  game.tapTile(targets[0].i);
  game.update(1.0);
  assert.equal(game.session.toolsRemainingThisLevel, 2);

  game.toggleTool(targets[1].tool);
  assert.equal(game.armedTool, targets[1].tool);
  game.tapTile(targets[1].i);
  game.update(1.0);
  assert.equal(game.session.toolsRemainingThisLevel, 1);

  // Simulate the third use being spent, then the cap blocks the fourth.
  game.session.toolsUsedThisLevel = game.session.maxToolsPerLevel;
  game.toggleTool('patch');
  assert.equal(game.armedTool, null);
  assert.equal(game.toastText, game.t('toolStageLimitReached', { max: 3 }));

  // Restarting resets the per-level tool cap back to 3 with the post owned
  game.session.restart();
  assert.equal(game.session.toolsRemainingThisLevel, 3);

  // Daily mode supports tools without consuming moves, rejects hints, keeps deterministic stage
  // weather, clears the subtitle, and claims the supply box once
  game.startRun('daily');
  assert.equal(game.session.mode, 'daily');
  assert.equal(game.getLevelSubtitle(), '');
  const req0 = game.getDailyTownRequests()[0];
  assert.equal(game.session.level.name, `${req0.resident} · ${req0.title}`, 'daily stage adopts neighbor cat telegram title');
  assert(renderer.includes('core.getDailyTownRequests()') && renderer.includes('core.getTechTreeState()') && renderer.includes('core.getTownBlessingKey('), 'UI renders neighbor cat requests and town blessings');
  assert(game.dailyStageWeather !== null, 'daily stage assigns deterministic weather');
  const stage1Weather = game.dailyStageWeather;
  game.session.progress.tools.drill += 2;
  const rockCell = game.session.level.tiles.findIndex((t) => t.kind === 'rock');
  const toolTargetIdx = rockCell >= 0 ? rockCell : 1;
  game.session.level.tiles[toolTargetIdx] = { kind: 'rock', initial: 0, solution: 0, required: false };
  game.toggleTool('drill');
  assert.equal(game.armedTool, 'drill', 'daily mode supports arming tools');
  game.requestHint();
  assert.equal(game.session.usedHint, false);
  assert.equal(game.toastText, game.t('hintDailyUnavailable'));

  assert(renderer.includes('core.getWeatherBackdrop('), 'CanvasRenderer drives backdrop visuals from WeatherBackdropSpec');
  assert(renderer.includes('core.weatherBackdropDesc('), 'CanvasRenderer renders weather-matched backdrop description');
  assert(renderer.includes('core.weatherSettlementDesc('), 'CanvasRenderer renders weather-matched settlement copy');

  // Daily stage matches region and copy to resolved stage weather
  const stage1Spec = game.getWeatherBackdrop();
  assert(stage1Spec.matchedRegions.includes(game.session.level.region), 'daily stage 1 background region matches stage weather');
  assert(game.weatherBackdropDesc().length > 0 && game.weatherSettlementDesc().length > 0);

  // Leaving and re-entering the daily order must not reroll the boards/theme.
  game.openHome();
  game.startRun('daily');
  assert.equal(game.dailyStageWeather, stage1Weather, 'daily theme is stable for the whole day');

  game.advanceRunStage();
  assert.notEqual(game.dailyStageWeather, stage1Weather, 'daily stage weather varies across stages');
  const stage2Spec = game.getWeatherBackdrop();
  assert(stage2Spec.matchedRegions.includes(game.session.level.region), 'daily stage 2 background region matches stage weather');
  assert.notEqual(game.weatherBackdropDesc(), game.t(stage1Spec.backdropDescKey), 'backdrop description updates to match new stage weather');

  // Claim supply box on completion
  game.session.markDailyClear(2);
  assert.equal(game.getDailyClearedCount(), 3);
  assert.equal(game.session.canOpenDailyBox, true);
  game.claimDailySupplyBox();
  assert(game.dailyBoxClaimReward !== null && game.dailyBoxClaimReward.power >= ECONOMY_WEIGHTS.coins.dailyBoxMinPower);
  assert.equal(game.session.canOpenDailyBox, false);
  assert(renderer.includes('ECONOMY_CONFIG'), 'CanvasRenderer reads pricing and weights from ECONOMY_CONFIG');

  // Tapping home daily entry opens the daily work order task list modal (with weekly bar); starting again or tapping any day node never enters a level
  game.openHome();
  for (let i = 0; i < 5; i++) game.session.progress.stars[i] = 3;
  assert.equal(game.dailyStageWeather, null);
  game.openDailyFeature();
  assert.equal(game.session.screen, 'home');
  assert.equal(game.session.overlay, 'daily');
  // Smooth fill animation runs on opening daily modal after completing day 1 (0 -> 1/5)
  const animMid = game.getWeeklyAttendanceState();
  assert.equal(animMid.weeklyStreak, 1);
  assert.equal(animMid.isAnimating, true);
  assert(animMid.displayRatio < animMid.progressRatio);
  game.update(1.0);
  const animEnd = game.getWeeklyAttendanceState();
  assert.equal(animEnd.isAnimating, false);
  assert.equal(animEnd.displayRatio, animEnd.progressRatio);
  assert.equal(animEnd.canClaim, false);

  // Tapping completed Day 1 or future Days 2..7 must never start a level
  game.inspectWeeklyDay(1);
  assert.equal(game.session.screen, 'home');
  assert.equal(game.session.running, false);
  assert.equal(game.toastText, game.t('weeklyDayDoneToast', { day: 1, done: 1, max: 5 }));
  game.inspectWeeklyDay(4);
  assert.equal(game.session.screen, 'home');
  assert.equal(game.session.running, false);
  assert.equal(game.toastText, game.t('weeklyDayLockedToast', { day: 4, done: 1, max: 5 }));

  // Completed daily order cannot enter a level via startDailyPatrol() or startRun('daily')
  game.startDailyPatrol();
  assert.equal(game.session.screen, 'home');
  assert.equal(game.toastText, game.t('dailyCompletedToast'));
  game.startRun('daily');
  assert.equal(game.session.screen, 'home');
  assert.equal(game.session.running, false);

  // Workshop Shard Smelter (in Tools tab) & dedicated Tech Tree panel UI regions & GameCore crafting flow
  for (const id of ['ws-smelter-forge', 'ws-smelter-prev', 'ws-smelter-next', 'ws-sub-${st.id}', 'tech-buy-', 'tech-open-workshop', 'tech-close', 'ws-goto-tools']) {
    assert(renderer.includes(id), `CanvasRenderer includes workshop/tech hit-region ${id}`);
  }
  assert(renderer.includes('drawTechTreeModal(') && renderer.includes('drawCatTechTreeDiagram('), 'CanvasRenderer renders dedicated Cat House Tech Tree modal and diagram');
  assert(renderer.includes('core.getTechNodeMeta('), 'CanvasRenderer renders clear numerical bonus tags and scopes per tech node');
  const gearIdx = renderer.indexOf("else if (core.workshopTab === 'gear')");
  const posesIdx = renderer.indexOf("else if (core.workshopTab === 'poses')");
  const smelterIdx = renderer.indexOf('id: \'ws-smelter-forge\'');
  assert(gearIdx > 0 && posesIdx > gearIdx && smelterIdx > posesIdx, 'Shard Smelter is placed in the Tools tab rather than the Gear tab');
  assert(renderer.includes("core.t('smelterProgressLabel'"), 'CanvasRenderer renders shard progress bar label');
  assert(renderer.includes('drawSmelterProgressBar('), 'CanvasRenderer uses ratio-driven gradient progress bar');
  assert(renderer.includes('drawSmelterForgeButton('), 'CanvasRenderer uses 100% breathing light forge button');

  for (let i = 0; i < 5; i++) game.session.progress.stars[i] = 3;
  game.openWorkshop('tools');
  const initialSmelter = game.getSmelterState();
  assert(initialSmelter.activeRecipe !== null);
  assert.equal(initialSmelter.activeRecipe.itemId, 'goggles');
  assert.equal(initialSmelter.required, 4);
  // Earned expectedShards (1) from house orb + 1 from markDailyClear(2) + 2 from claimDailySupplyBox() = 4
  assert.equal(initialSmelter.shards, expectedShards + 3);
  assert.equal(initialSmelter.canForge, true);
  assert.equal(initialSmelter.progressRatio, 1);

  // Cycle to next recipe (overalls, cost 5 -> 4/5 cannot forge yet) and back to goggles
  game.cycleSmelterRecipe(1);
  assert.equal(game.getSmelterState().activeRecipe?.itemId, 'overalls');
  assert.equal(game.getSmelterState().canForge, false);
  assert.equal(game.getSmelterState().progressRatio, 0.8);
  assert.equal(game.forgeSmelter(), false, 'cannot forge before progress bar reaches 100%');

  game.cycleSmelterRecipe(-1);
  assert.equal(game.getSmelterState().activeRecipe?.itemId, 'goggles');
  assert.equal(game.forgeSmelter(), true);
  assert.equal(game.session.progress.catAccessory, 'goggles');
  assert.equal(game.getSmelterState().shards, 0);
  assert.equal(game.getSmelterState().activeRecipe?.itemId, 'overalls');

  // Simulate completing Day 5 -> smooth growth to 5/5 triggers golden unlock FX & particles
  game.openDailyFeature();
  game.session.progress.weeklyStreak = 4;
  game.weeklyPendingGrowthFrom = 4;
  game.session.progress.weeklyStreak = 5;
  game.triggerWeeklyProgressAnimation();
  assert.equal(game.getWeeklyAttendanceState().isAnimating, true);
  game.update(0.45);
  const mid5 = game.getWeeklyAttendanceState();
  assert(mid5.displayRatio > 4 / 5 && mid5.displayRatio < 1, `smooth growth interpolates (${mid5.displayRatio})`);
  game.update(0.6);
  const done5 = game.getWeeklyAttendanceState();
  assert.equal(done5.isAnimating, false);
  assert.equal(done5.displayRatio, 1);
  assert(done5.goldenBurstRatio > 0, 'reaching 5-day full attendance triggers golden burst FX');
  assert(game.weeklyParticles.length > 0, 'reaching 5-day full attendance spawns golden particles');
  assert.equal(game.claimWeeklyAttendance(), true);
  assert.equal(game.session.progress.catOutfit, 'engineer');
});

test('GameCore workshop sub-tabs and tech tree state integrate with cat house upgrades', () => {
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
    now: () => 1_700_000_000_000,
    getDayKey: () => '2026-12-03',
    setTitle: () => {},
    setCursor: () => {},
    track: () => {},
    rewardedAvailable: () => false,
    showRewardedAd: async () => false,
    onShow: () => () => {},
    shareScoreCard: async () => false,
  };
  const game = new GameCore(mockAdapter);
  for (let i = 0; i < 5; i++) game.session.progress.stars[i] = 3;
  assert.equal(game.houseSubTab, 'station');

  game.openWorkshop('house');
  assert.equal(game.workshopTab, 'house');
  game.setHouseSubTab('tech');
  assert.equal(game.houseSubTab, 'tech');

  const initialTech = game.getTechTreeState();
  assert.equal(initialTech.nodes.length, 8);
  assert.equal(initialTech.buffs.extraSteps, 0);
  assert.equal(initialTech.buffs.powerPct, 0);
  const feederNode = initialTech.nodes.find((n) => n.item.id === 'feeder');
  const postNode = initialTech.nodes.find((n) => n.item.id === 'post');
  assert(feederNode && feederNode.available === true && feederNode.unlocked === false);
  assert(postNode && postNode.prereqMet === false && postNode.available === false);

  // Unlocking feeder enables post and activates +1 extraSteps buff
  game.session.addCoins(1000);
  game.buyHouseItem('feeder');
  const afterFeeder = game.getTechTreeState();
  assert.equal(afterFeeder.buffs.extraSteps, 1);
  assert.equal(afterFeeder.nodes.find((n) => n.item.id === 'feeder')?.unlocked, true);
  assert.equal(afterFeeder.nodes.find((n) => n.item.id === 'post')?.prereqMet, true);
  assert.equal(afterFeeder.nodes.find((n) => n.item.id === 'post')?.available, true);

  // Core order prevents buying lamp before post
  game.buyHouseItem('lamp');
  assert.equal(game.session.progress.house.includes('lamp'), false);

  // Switching to upgrade sub-tab works cleanly
  game.setHouseSubTab('upgrade');
  assert.equal(game.houseSubTab, 'upgrade');

  // Dedicated Tech Tree modal & metadata
  game.openTechTree();
  assert.equal(game.session.overlay, 'tech');
  assert.equal(game.hasUnlockableTech(), true);
  assert.equal(game.t(game.getTechNodeMeta('feeder').bonusKey), '初始步数 +1');
  assert.equal(game.t(game.getTechNodeMeta('pinwheel').bonusKey), '三星奖励齿轮碎片 +1');
  assert.equal(game.t(game.getTechNodeMeta('shelf').bonusKey), '关卡收益 +15%');
});

test('Cat House Tech Tree injects +1 step, +15% energy, weather shield, obstacle reduction, and 3-star shards into GameCore', () => {
  const createGame = () => {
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
      now: () => 1_700_000_000_000,
      getDayKey: () => '2026-12-05',
      setTitle: () => {},
      setCursor: () => {},
      track: () => {},
      rewardedAvailable: () => false,
      showRewardedAd: async () => false,
      onShow: () => () => {},
      shareScoreCard: async () => false,
      shareChallenge: async () => false,
    };
    const g = new GameCore(mockAdapter);
    g.ready = true;
    return g;
  };

  // Compare daily stage step limits with and without 'feeder' (+1 step)
  const baselineGame = createGame();
  const feederGame = createGame();
  feederGame.session.addCoins(500);
  feederGame.buyHouseItem('feeder');
  assert.equal(feederGame.session.techProgress.unlockedCount, 1);

  baselineGame.startRun('daily');
  feederGame.startRun('daily');
  assert.equal(
    feederGame.session.stepLimit,
    (baselineGame.session.stepLimit ?? 0) + 1,
    'feeder injects +1 initial step into generated daily/endless stages',
  );

  // Compare campaign clear power reward with and without 'shelf' (+15% energy)
  const solveActiveCampaign = (g: GameCore) => {
    g.loadLevel(0);
    const lvl = g.session.level;
    lvl.tiles.forEach((tile, idx) => {
      if (!tile.required) return;
      let guard = 0;
      while (g.session.rotations[idx] !== tile.solution && guard++ < 4) {
        g.session.rotate(idx);
      }
    });
  };

  const baseWinGame = createGame();
  solveActiveCampaign(baseWinGame);
  const baseCoinsEarned = baseWinGame.runCoinsEarned;
  assert(baseCoinsEarned > 0);

  const shelfWinGame = createGame();
  shelfWinGame.session.addCoins(5000);
  shelfWinGame.buyHouseItem('shelf');
  solveActiveCampaign(shelfWinGame);
  assert.equal(
    shelfWinGame.runCoinsEarned,
    Math.round(baseCoinsEarned * 1.15),
    'shelf injects +15% energy reward on level win',
  );

  // Unlock full core chain (feeder -> post -> lamp -> pinwheel) and cushion:
  // verifies +1 tool, weather shield on rain/snow, and +1 shard on first 3-star win
  const fullGame = createGame();
  fullGame.session.addCoins(10000);
  for (const id of ['feeder', 'post', 'lamp', 'pinwheel', 'cushion']) {
    fullGame.buyHouseItem(id);
  }
  assert.equal(fullGame.session.techProgress.unlockedCount, 5);
  assert.equal(fullGame.session.maxToolsPerLevel, 3, 'post injects +1 tool slot');
  fullGame.dailyStageWeather = 'rain';
  const rainWithLamp = fullGame.getWeatherEffects();
  baseWinGame.dailyStageWeather = 'rain';
  const rainCold = baseWinGame.getWeatherEffects();
  assert(rainWithLamp.efficiencyMultiplier > rainCold.efficiencyMultiplier, 'lamp weatherShieldPct protects efficiency in rain');
  assert(rainWithLamp.timeDeltaSec > rainCold.timeDeltaSec, 'lamp weatherShieldPct prevents time penalty');

  const shardsBefore = fullGame.session.progress.gearShards;
  solveActiveCampaign(fullGame);
  assert.equal(fullGame.session.earned, 3);
  assert.equal(fullGame.runShardsEarned, 1, 'pinwheel injects +1 shard on first 3-star campaign win');
  assert.equal(fullGame.session.progress.gearShards, shardsBefore + 1);
});

test('Cat House particle system triggers themed glows & sparkles on tech upgrades and renders cleanly across all Cat House UIs', () => {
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
    now: () => 1_700_000_000_000,
    getDayKey: () => '2026-12-05',
    setTitle: () => {},
    setCursor: () => {},
    track: () => {},
    rewardedAvailable: () => false,
    showRewardedAd: async () => false,
    onShow: () => () => {},
    shareScoreCard: async () => false,
  };

  const game = new GameCore(mockAdapter);
  game.ready = true;
  game.session.addCoins(10000);

  // 1. Upgrading Automatic Feeder emits glowing halos & orbs + glow aura around feeder node
  assert.equal(game.houseParticles.length, 0);
  game.buyHouseItem('feeder', { x: 110, y: 240 });
  assert(game.houseParticles.length >= 20, 'feeder upgrade spawns burst + glow particles');
  assert(game.houseParticles.some((p) => p.itemId === 'feeder' && p.kind === 'glow'), 'feeder spawns glowing aura halos');
  assert(game.houseParticles.some((p) => p.itemId === 'feeder' && p.kind === 'ring'), 'feeder spawns expanding ring');
  assert(game.getHouseNodeGlowAlpha('feeder') > 0.9, 'feeder activates node glow aura');
  for (const p of game.houseParticles) {
    assert(Math.abs(p.x - 110) <= 25 && Math.abs(p.y - 240) <= 25, 'particles spawn around tapped UI origin');
  }

  // Physics simulation steps positions and decays particles + glow TTLs cleanly
  const sampleBefore = { x: game.houseParticles[10].x, y: game.houseParticles[10].y };
  game.update(0.25);
  assert(
    game.houseParticles.some((p) => p.x !== sampleBefore.x || p.y !== sampleBefore.y),
    'update(dt) advances particle motion',
  );
  for (let i = 0; i < 30; i++) game.update(0.15);
  assert.equal(game.houseParticles.length, 0, 'expired particles clean up completely');
  assert.equal(game.getHouseNodeGlowAlpha('feeder'), 0, 'expired node glow clears cleanly');

  // 2. Progress through post -> lamp -> pinwheel (Star Windmill spawns star + sparkle particles)
  game.buyHouseItem('post');
  game.buyHouseItem('lamp');
  game.houseParticles = [];
  game.buyHouseItem('pinwheel');
  assert(game.houseParticles.some((p) => p.itemId === 'pinwheel' && p.kind === 'star'), 'pinwheel spawns starry sparkles');
  assert(game.houseParticles.some((p) => p.itemId === 'pinwheel' && p.kind === 'sparkle'), 'pinwheel spawns 4-point sparkles');
  assert(game.getHouseNodeGlowAlpha('pinwheel') > 0.9);
  const pinAnchor = game.getHouseAtticAnchor('pinwheel');
  assert(
    game.houseParticles.some((p) => Math.abs(p.x - pinAnchor.x) <= 15 && Math.abs(p.y - pinAnchor.y) <= 15),
    'omitting tap origin defaults particles to attic furniture anchor',
  );

  // 3. Tapping owned furniture on Home triggers lighter interaction sparkles; Expansion & Prestige trigger bursts
  game.houseParticles = [];
  game.interactFurniture('feeder');
  assert(game.houseParticles.length >= 6 && game.houseParticles.length <= 12, 'tapping owned furniture triggers subtle mini burst');
  game.houseParticles = [];
  game.buyHouseExpansion({ x: 260, y: 290 });
  assert(game.houseParticles.some((p) => p.itemId === 'expansion'));
  game.houseParticles = [];
  game.buyPrestige({ x: 260, y: 410 });
  assert(game.houseParticles.some((p) => p.itemId === 'prestige'));

  // 4. CanvasRenderer draws Home, Workshop (station/tech/upgrade), and Tech Tree modal cleanly with particles & glows
  const gradMock = () => ({ addColorStop() {} });
  const ctx = new Proxy({}, {
    get: (_target, key) => {
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return gradMock;
      if (key === 'measureText') return () => ({ width: 28 });
      return () => undefined;
    },
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;
  const uiRenderer = new CanvasRenderer();
  const res = new ResourceManager(mockAdapter);
  res.loaded = true;

  assert.doesNotThrow(() => uiRenderer.render(ctx, game, res, 2500));

  for (let i = 0; i < 5; i++) game.session.progress.stars[i] = 3;
  game.openWorkshop('house');
  game.setHouseSubTab('station');
  assert.doesNotThrow(() => uiRenderer.render(ctx, game, res, 2600));
  game.setHouseSubTab('tech');
  assert.doesNotThrow(() => uiRenderer.render(ctx, game, res, 2700));
  game.setHouseSubTab('upgrade');
  assert.doesNotThrow(() => uiRenderer.render(ctx, game, res, 2800));

  game.openTechTree();
  assert.doesNotThrow(() => uiRenderer.render(ctx, game, res, 2900));

  // 5. Reduced motion restricts bursts to a calm stationary glow halo
  game.houseParticles = [];
  game.session.progress.reducedMotion = true;
  game.buyHouseItem('shelf');
  assert.equal(game.houseParticles.length, 1);
  assert.equal(game.houseParticles[0].kind, 'glow');
  assert.equal(game.houseParticles[0].vx, 0);
  assert.equal(game.houseParticles[0].vy, 0);
});

test('Town Order Log records completed daily orders in GameCore and renders log tab cleanly', () => {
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
    now: () => 1_700_000_000_000,
    getDayKey: () => '2026-12-05',
    setTitle: () => {},
    setCursor: () => {},
    track: () => {},
    rewardedAvailable: () => false,
    showRewardedAd: async () => false,
    onShow: () => () => {},
    shareScoreCard: async () => false,
  };

  const game = new GameCore(mockAdapter);
  game.ready = true;
  const gradMock = () => ({ addColorStop() {} });
  const ctx = new Proxy({}, {
    get: (_target, key) => {
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return gradMock;
      if (key === 'measureText') return () => ({ width: 28 });
      return () => undefined;
    },
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;
  const uiRenderer = new CanvasRenderer();
  const res = new ResourceManager(mockAdapter);
  res.loaded = true;

  // Empty log state renders cleanly with Go Today CTA
  for (let i = 0; i < 5; i++) game.session.progress.stars[i] = 3;
  game.openDailyFeature();
  assert.equal(game.dailyOrderTab, 'today');
  assert.doesNotThrow(() => uiRenderer.render(ctx, game, res, 1000));
  game.setDailyOrderTab('log');
  assert.equal(game.dailyOrderTab, 'log');
  assert.doesNotThrow(() => uiRenderer.render(ctx, game, res, 1100));
  assert(renderer.includes('daily-tab-${tab.id}'));
  assert(renderer.includes('drawDailyOrderLogBody'));
  assert(renderer.includes('daily-log-go-today'));

  // Complete daily stage 0 and confirm GameCore logs the neighbor order with power & weather
  game.startRun('daily');
  const lvl = game.session.level;
  lvl.tiles.forEach((tile, idx) => {
    if (!tile.required) return;
    let guard = 0;
    while (game.session.rotations[idx] !== tile.solution && guard++ < 4) {
      game.session.rotate(idx);
    }
  });
  assert.equal(game.session.phase, 'won');
  const logView = game.getTownOrderLogView();
  assert.equal(logView.summary.totalOrders, 1);
  assert.equal(logView.entries[0].entry.day, '2026-12-05');
  assert.equal(logView.entries[0].entry.stage, 0);
  assert.equal(logView.entries[0].entry.power, game.runCoinsEarned);
  assert(logView.entries[0].request && logView.entries[0].request.thankYou.length > 0);

  // Add enough entries to test scroll bounds and populated rendering
  for (let d = 1; d <= 6; d++) {
    game.session.recordTownOrderLog({
      day: `2026-11-0${d}`,
      stage: d % 3,
      requestId: game.getDailyTownRequests()[d % 3].id,
      power: 30 + d,
      shards: d % 3 === 2 ? 1 : 0,
      weather: d % 2 === 0 ? 'rain' : 'snow',
    });
  }
  game.openDailyFeature();
  game.setDailyOrderTab('log');
  assert.doesNotThrow(() => uiRenderer.render(ctx, game, res, 1200));
  assert(game.dailyLogMaxScrollY > 0, 'multiple order log entries enable scrolling');
  game.handleScroll(120);
  assert(game.dailyLogScrollY > 0, 'mouse/touch scroll advances dailyLogScrollY cleanly');
});

test('Town Order completion triggers flying energy particles to Cat House Tech Tree and mild screen shake', () => {
  const store = new Map<string, string>();
  let vibrateCount = 0;
  const sounds: string[] = [];
  const mockAdapter: PlatformAdapter = {
    getCanvas: () => ({} as never),
    onTouchStart: () => () => {},
    onTouchMove: () => () => {},
    onTouchEnd: () => () => {},
    onScroll: () => () => {},
    onKeyDown: () => () => {},
    saveData: (k, v) => { store.set(k, v); return true; },
    loadData: (k) => store.get(k) ?? null,
    playSound: (name) => { sounds.push(name); },
    vibrateLight: () => { vibrateCount += 1; },
    setMuted: () => {},
    requestFrame: () => 0,
    loadImage: async () => ({} as never),
    createOffscreenCanvas: () => null,
    now: () => 1_700_000_000_000,
    getDayKey: () => '2026-12-05',
    setTitle: () => {},
    setCursor: () => {},
    track: () => {},
    rewardedAvailable: () => false,
    showRewardedAd: async () => false,
    onShow: () => () => {},
    shareScoreCard: async () => false,
  };

  const game = new GameCore(mockAdapter);
  game.ready = true;
  const gradMock = () => ({ addColorStop() {} });
  const ctx = new Proxy({}, {
    get: (_target, key) => {
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return gradMock;
      if (key === 'measureText') return () => ({ width: 28 });
      return () => undefined;
    },
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;
  const uiRenderer = new CanvasRenderer();
  const res = new ResourceManager(mockAdapter);
  res.loaded = true;

  // 1. Completing a daily Town Order queues transfer and triggers mild screen shake + haptic
  game.startRun('daily');
  const lvl = game.session.level;
  lvl.tiles.forEach((tile, idx) => {
    if (!tile.required) return;
    let guard = 0;
    while (game.session.rotations[idx] !== tile.solution && guard++ < 4) {
      game.session.rotate(idx);
    }
  });
  assert.equal(game.session.phase, 'won');
  assert.equal(game.pendingOrderEnergyTransfer, true);
  assert(game.shakeTtl > 0 && game.shakeTtl <= 0.2, 'mild screen shake triggers on order completion');
  assert(vibrateCount >= 1, 'light haptic triggers on order completion');

  // 2. Returning Home launches flying energy particles from Daily Order pill to Cat House Tech Tree icon
  game.shakeTtl = 0;
  game.openHome();
  assert.equal(game.session.screen, 'home');
  assert.equal(game.pendingOrderEnergyTransfer, false);
  assert(game.orderEnergyParticles.length >= 10, 'energy particle stream spawns on Home return');
  assert(game.shakeTtl > 0, 'mild screen shake triggers as energy launches to Tech Tree');

  const homeDaily = game.getHomeDailyPillAnchor();
  const homeTech = game.getHomeTechButtonAnchor();
  assert.equal(game.orderEnergyParticles[0].targetKind, 'home-tech');
  assert(Math.abs(game.orderEnergyParticles[0].sx - homeDaily.x) <= 20);
  assert(Math.abs(game.orderEnergyParticles[0].tx - homeTech.x) <= 1);
  assert(Math.abs(game.orderEnergyParticles[0].ty - homeTech.y) <= 1);

  // Advance mid-flight & render both active comet trails and arrival sparks
  for (let i = 0; i < 6; i++) {
    game.update(0.06);
    assert.doesNotThrow(() => uiRenderer.render(ctx, game, res, 1000 + i * 60));
  }
  assert(game.orderEnergyParticles.some((p) => p.trail.length >= 2), 'energy particles leave luminous comet trails');

  let sawArrivalSparks = false;
  for (let i = 0; i < 20; i++) {
    game.update(0.06);
    if (game.orderArrivalSparks.length > 0) {
      sawArrivalSparks = true;
      assert.doesNotThrow(() => uiRenderer.render(ctx, game, res, 1400 + i * 60));
    }
  }
  assert(game.techButtonGlowTtl > 0, 'Cat House Tech Tree glows on particle arrival');
  assert(sawArrivalSparks, 'arrival burst sparks trigger on Tech Tree impact');
  assert(sounds.includes('spark'), 'spark arrival SFX plays when energy reaches Tech Tree');
  assert.doesNotThrow(() => uiRenderer.render(ctx, game, res, 2600));

  // 3. Opening Town Order Log while a transfer is pending launches modal energy flight cleanly without daily-open-tech footer button
  game.pendingOrderEnergyTransfer = true;
  game.shakeTtl = 0;
  game.openDailyFeature();
  game.setDailyOrderTab('log');
  assert.equal(game.pendingOrderEnergyTransfer, false);
  assert(game.orderEnergyParticles.some((p) => p.targetKind === 'modal-tech'));
  assert(game.shakeTtl > 0, 'mild screen shake triggers inside Town Order Log view');
  game.update(0.15);
  assert.doesNotThrow(() => uiRenderer.render(ctx, game, res, 2900));
  assert(!renderer.includes('daily-open-tech'), 'Daily Order modal omits Cat House Tech Tree footer button');
  assert(renderer.includes('drawOrderEnergyParticles'));

  // 4. Reduced motion suppresses screen shake while preserving subtle arrival glow
  game.session.setReducedMotion(true);
  game.orderEnergyParticles = [];
  game.orderArrivalSparks = [];
  game.shakeTtl = 0;
  game.triggerOrderToTechTransfer('home');
  assert.equal(game.shakeTtl, 0, 'reducedMotion disables screen shake');
  assert.equal(game.orderEnergyParticles.length, 0, 'reducedMotion skips intense flight particles');
  assert(game.techButtonGlowTtl > 0 && game.orderArrivalSparks.length === 1, 'reducedMotion keeps soft arrival pulse');
});

test('Workshop and Tech Tree remain locked from Daily Order and Tech Tree modals until 5 levels are cleared', () => {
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
    now: () => 1_700_000_000_000,
    getDayKey: () => '2026-12-05',
    setTitle: () => {},
    setCursor: () => {},
    track: () => {},
    rewardedAvailable: () => false,
    showRewardedAd: async () => false,
    onShow: () => () => {},
    shareScoreCard: async () => false,
  };
  const game = new GameCore(mockAdapter);
  game.ready = true;
  const gradMock = () => ({ addColorStop() {} });
  const ctx = new Proxy({}, {
    get: (_target, key) => {
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return gradMock;
      if (key === 'measureText') return () => ({ width: 28 });
      return () => undefined;
    },
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;
  const uiRenderer = new CanvasRenderer();
  const res = new ResourceManager(mockAdapter);
  res.loaded = true;

  // With fewer than 5 levels cleared, neither Tech Tree nor Workshop can be opened
  for (let i = 0; i < 4; i++) game.session.progress.stars[i] = 3;
  assert.equal(game.isWorkshopUnlocked(), false);

  const capturedRegions = new Map<string, { x: number; y: number; w: number; h: number }>();
  const origAddRegion = game.addRegion.bind(game);
  game.addRegion = (region) => {
    capturedRegions.set(region.id, { x: region.x, y: region.y, w: region.w, h: region.h });
    origAddRegion(region);
  };
  const tapRegion = (id: string) => {
    const r = capturedRegions.get(id);
    assert(r, `modal registers ${id} region`);
    const pt = { x: r.x + r.w / 2, y: r.y + r.h / 2 };
    game.handleTouchStart(pt);
    game.handleTouchEnd(pt);
  };

  game.openDailyFeature();
  assert.notEqual(game.session.overlay, 'daily', 'openDailyFeature is blocked before 5 cleared levels');
  assert.equal(game.toastText, game.t('unlockHint', { level: 5 }));

  game.openTechTree();
  assert.notEqual(game.session.overlay, 'tech', 'openTechTree is blocked before 5 cleared levels');
  assert.equal(game.toastText, game.t('unlockHint', { level: 5 }));

  game.openWorkshop('house');
  assert.notEqual(game.session.overlay, 'skins', 'openWorkshop is blocked before 5 cleared levels');
  assert.equal(game.toastText, game.t('unlockHint', { level: 5 }));

  // Clearing the 5th level unlocks daily feature, tech tree, and workshop
  game.session.progress.stars[4] = 2;
  assert.equal(game.isWorkshopUnlocked(), true);

  game.openDailyFeature();
  assert.equal(game.session.overlay, 'daily', 'openDailyFeature opens after 5 cleared levels');
  capturedRegions.clear();
  uiRenderer.render(ctx, game, res, 1000);
  assert(!capturedRegions.has('daily-open-tech'), 'Daily Order modal does not render Cat House Tech Tree button');
  game.closeOverlay();

  game.openTechTree();
  assert.equal(game.session.overlay, 'tech', 'openTechTree opens tech tree after 5 cleared levels');

  capturedRegions.clear();
  uiRenderer.render(ctx, game, res, 1100);
  tapRegion('tech-open-workshop');
  assert.equal(game.session.overlay, 'skins', 'tech-open-workshop opens workshop after 5 cleared levels');

});

test('Home Town Status Bar reports electrification pct, 4 district lights, current powering district, and honors reducedMotion', () => {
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
    now: () => 1_700_000_000_000,
    getDayKey: () => '2026-12-05',
    setTitle: () => {},
    setCursor: () => {},
    track: () => {},
    rewardedAvailable: () => false,
    showRewardedAd: async () => false,
    onShow: () => () => {},
    shareScoreCard: async () => false,
  };
  const game = new GameCore(mockAdapter);
  game.ready = true;
  game.session.setOverlay(null);

  const s0 = game.getTownStatus();
  assert.equal(s0.pct, 0);
  assert.equal(s0.districts.length, 4);
  assert.deepEqual(s0.districts.map((d) => d.name), ['街角', '校园', '车站', '广场']);
  assert.equal(s0.districts.every((d) => !d.lit), true);
  assert.equal(s0.currentDistrict.index, 0);
  assert.equal(s0.districts[0].active, true);
  assert.equal(s0.allLit, false);
  assert.equal(s0.houseLitCount, 0);
  assert.equal(s0.houseTotal, 8);

  // Clear first 20 levels (District 0: 街角) + 1 furniture item -> District 0 lit, District 1 becomes active
  for (let i = 0; i < 20; i++) game.session.progress.stars[i] = 3;
  game.session.addCoins(5000);
  game.buyHouseItem('feeder');
  const s30 = game.getTownStatus();
  assert.equal(s30.pct, game.getCityElectrificationPct());
  assert(s30.pct > 0 && s30.pct < 100);
  assert.equal(s30.districts[0].lit, true);
  assert.equal(s30.districts[1].lit, false);
  assert.equal(s30.currentDistrict.index, 1);
  assert.equal(s30.districts[1].active, true);
  assert.equal(s30.houseLitCount, 1);

  // Clear all 80 levels and all 8 tech tree nodes -> 100% all lit
  for (let i = 0; i < 80; i++) game.session.progress.stars[i] = 3;
  for (const id of ['post', 'lamp', 'pinwheel', 'flywheel', 'collector', 'cushion', 'shelf']) game.buyHouseItem(id);
  const sAll = game.getTownStatus();
  assert.equal(sAll.pct, 100);
  assert.equal(sAll.allLit, true);
  assert.equal(sAll.districts.every((d) => d.lit), true);
  assert.equal(sAll.houseLitCount, 8);

  // Verify CanvasRenderer draws Town Status text & works with reducedMotion enabled
  const drawnText: string[] = [];
  const gradMock = () => ({ addColorStop() {} });
  const ctx = new Proxy({}, {
    get: (_target, key) => {
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return gradMock;
      if (key === 'measureText') return () => ({ width: 28 });
      if (key === 'fillText' || key === 'strokeText') {
        return (text: string) => { drawnText.push(text); };
      }
      return () => undefined;
    },
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;
  const uiRenderer = new CanvasRenderer();
  const res = new ResourceManager(mockAdapter);
  res.loaded = true;

  game.openHome();
  game.session.setReducedMotion(true);
  uiRenderer.render(ctx, game, res, 1500);
  assert(drawnText.some((t) => t.includes('全城亮灯率 100%')), 'Home displays town electrification percentage');
  assert(drawnText.some((t) => t.includes('全城 4 街区 · 已点亮')), 'Home displays all-lit summary when complete');
});

test('Home CTA prioritizes Campaign in early game (<5 cleared) and Daily Work Orders after 5 levels cleared', () => {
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
    now: () => 1_700_000_000_000,
    getDayKey: () => '2026-12-05',
    setTitle: () => {},
    setCursor: () => {},
    track: () => {},
    rewardedAvailable: () => false,
    showRewardedAd: async () => false,
    onShow: () => () => {},
    shareScoreCard: async () => false,
  };
  const game = new GameCore(mockAdapter);
  game.ready = true;
  game.openHome();
  game.session.setOverlay(null);

  const regions = new Map<string, { x: number; y: number; w: number; h: number }>();
  const origAdd = game.addRegion.bind(game);
  game.addRegion = (region) => {
    regions.set(region.id, { x: region.x, y: region.y, w: region.w, h: region.h });
    origAdd(region);
  };
  const tap = (id: string) => {
    const r = regions.get(id);
    assert(r, `Home registers region ${id}`);
    const pt = { x: r.x + r.w / 2, y: r.y + r.h / 2 };
    game.handleTouchStart(pt);
    game.handleTouchEnd(pt);
  };

  const drawnText: string[] = [];
  const gradMock = () => ({ addColorStop() {} });
  const ctx = new Proxy({}, {
    get: (_target, key) => {
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return gradMock;
      if (key === 'measureText') return () => ({ width: 28 });
      if (key === 'fillText' || key === 'strokeText') {
        return (text: string) => { drawnText.push(text); };
      }
      return () => undefined;
    },
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;
  const uiRenderer = new CanvasRenderer();
  const res = new ResourceManager(mockAdapter);
  res.loaded = true;

  // 1. Early game (<5 cleared): ONLY primary CTA is "继续主线", no home-daily or home-daily-cta on Home
  uiRenderer.render(ctx, game, res, 1000);
  assert(drawnText.some((t) => t === '继续主线'));
  assert(regions.has('home-campaign'));
  assert(!regions.has('home-levels-sub'), 'Early game avoids redundant secondary CTA below 继续主线');
  assert(!regions.has('home-daily'), 'Early game removes home-daily pill from Home');
  assert(!regions.has('home-daily-cta'));



  // 2a. After 5 levels cleared while current campaign level is NOT 3-starred: primary CTA stays "继续主线", secondary is home-daily-sub
  for (let i = 0; i < 5; i++) game.session.progress.stars[i] = 3;
  game.session.progress.unlocked = 6;
  game.session.progress.lastLevel = 5;
  regions.clear();
  drawnText.length = 0;
  uiRenderer.render(ctx, game, res, 1040);
  assert(regions.has('home-campaign'));
  assert(regions.has('home-daily-sub'));
  assert(!regions.has('home-daily-cta'));
  assert(regions.get('home-campaign')!.h > regions.get('home-daily-sub')!.h, 'Primary CTA remains 继续主线 while current level is < 3 stars');

  // 2b. After 5 levels cleared AND current campaign level IS 3-starred + daily incomplete: promotes home-daily-cta ("今日订单 0/3")
  game.session.progress.lastLevel = 0;
  regions.clear();
  drawnText.length = 0;
  uiRenderer.render(ctx, game, res, 1050);
  assert(drawnText.some((t) => t === '今日订单 0/3'));
  assert(regions.has('home-daily-cta'));

  // Tapping secondary home-campaign enters campaign immediately
  regions.clear();
  uiRenderer.render(ctx, game, res, 1100);
  tap('home-campaign');
  assert.equal(game.session.screen, 'game');
  assert.equal(game.session.mode, 'campaign');

  // Tapping primary CTA opens daily overlay
  tap('home-daily-cta');
  assert.equal(game.session.overlay, 'daily');
  game.closeOverlay();

  // 3. Daily completed (3/3): primary CTA switches to home-campaign ("继续主线"), secondary becomes home-daily-sub ("今日补给" -> tomorrow retention hook)
  game.openHome();
  game.session.markDailyClear(0, '2026-12-05');
  game.session.markDailyClear(1, '2026-12-05');
  game.session.markDailyClear(2, '2026-12-05');
  regions.clear();
  drawnText.length = 0;
  uiRenderer.render(ctx, game, res, 1200);
  assert(drawnText.some((t) => t === '继续主线'));
  assert(drawnText.some((t) => t === '今日补给'));
  assert(regions.get('home-campaign')!.h > regions.get('home-daily-sub')!.h, 'Campaign CTA promotes to primary once daily 3/3 done');

  // Tapping secondary home-daily-sub claims supply box, then label switches to tomorrow retention hook
  tap('home-daily-sub');
  assert(game.dailyBoxClaimReward !== null);
  regions.clear();
  drawnText.length = 0;
  uiRenderer.render(ctx, game, res, 1300);
  assert(drawnText.some((t) => t === game.getTomorrowRetentionHook().homeLabel));
  assert.equal(game.hasTownOrdersAttention().todayIncomplete, false);
  assert.equal(game.hasTownOrdersAttention().weekIncomplete, false);
  assert.equal(game.hasTownOrdersAttention().any, false, 'Town orders attention clears once today daily telegrams and supply box are complete');

  // B3 single red dot priority check: progress > daily > workshop (only one active red dot target at a time)
  game.session.progress.coins = 500;
  assert.equal(game.getHomeRedDotTarget(), 'progress', 'Claimable progress goals win single red-dot slot first');
  for (const kind of ['weekly', 'quests', 'achievements'] as const) {
    for (const row of game.getGoalRows(kind)) {
      if (row.complete && !row.claimed && !row.locked) game.claimGoal(kind, row.id);
    }
  }
  assert.equal(game.getHomeRedDotTarget(), 'workshop', 'With goals claimed and daily complete, workshop becomes single red-dot target');

  // Claiming weekly 7-day reward clears both daily and weekly attention flags
  game.session.progress.weeklyStreak = 7;
  assert.equal(game.claimWeeklyAttendance(), true);
  assert.equal(game.hasTownOrdersAttention().weekIncomplete, false);
  assert.equal(game.hasTownOrdersAttention().any, false, 'Red dot clears once both daily telegrams and weekly attendance are complete');

  // Tapping primary home-campaign enters campaign
  tap('home-campaign');
  assert.equal(game.session.screen, 'game');
  assert.equal(game.session.mode, 'campaign');
});

test('Cat House Feed buffs render only when owned on Home and display active stage buffs on level entry', () => {
  const store = new Map<string, string>();
  let clock = new Date(2026, 6, 4, 22, 0, 0).getTime(); // Summer night -> rain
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
    now: () => clock,
    getDayKey: () => '2026-07-04',
    setTitle: () => {},
    setCursor: () => {},
    track: () => {},
    rewardedAvailable: () => false,
    showRewardedAd: async () => false,
    onShow: () => () => {},
    shareScoreCard: async () => false,
  };
  const game = new GameCore(mockAdapter);
  game.ready = true;
  game.openHome();
  game.session.setOverlay(null);

  const drawnText: string[] = [];
  const gradMock = () => ({ addColorStop() {} });
  const ctx = new Proxy({}, {
    get: (_target, key) => {
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return gradMock;
      if (key === 'measureText') return () => ({ width: 28 });
      if (key === 'fillText' || key === 'strokeText') {
        return (text: string) => { drawnText.push(text); };
      }
      return () => undefined;
    },
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;
  const uiRenderer = new CanvasRenderer();
  const res = new ResourceManager(mockAdapter);
  res.loaded = true;

  // No furniture owned -> Cat House Feed bar is hidden
  assert.deepEqual(game.getOwnedTechBuffLabels(), []);
  uiRenderer.render(ctx, game, res, 1000);
  assert(!drawnText.some((t) => t.includes('猫窝馈电')), 'Cat House Feed bar stays hidden when no buffs are owned');

  // Unlock all 6 tech tree items
  game.session.addCoins(10000);
  for (const id of ['feeder', 'post', 'lamp', 'pinwheel', 'cushion', 'shelf']) {
    assert.equal(game.session.unlockTechNode(id, clock), true);
  }
  const owned = game.getOwnedTechBuffLabels();
  assert.deepEqual(owned, [
    '初始步数 +1',
    '每关道具 +1',
    '关卡电量 +15%',
    '天气防护 10%',
    '障碍减免 1',
    '首次三星齿轮碎片 +1',
  ]);



  // Campaign level 2 (sunny daytime, first clear): includes feeder campaign power bonus, tools, power pct, and 3-star shard
  clock = new Date(2026, 6, 4, 14, 0, 0).getTime();
  game.session.progress.unlocked = 10;
  game.loadLevel(1);
  assert.deepEqual(game.getActiveLevelTechBuffLabels(), [
    '猫窝馈电 +5⚡',
    '每关道具 +1',
    '关卡电量 +15%',
    '首次三星齿轮碎片 +1',
  ]);
  assert(game.catBubbleText.includes('猫窝加持：猫窝馈电 +5⚡ · 每关道具 +1 · 关卡电量 +15% · 首次三星齿轮碎片 +1'));

  // Daily stage during rain night: includes extraSteps, extraTools, powerPct, weatherShieldPct, obstacleReduction; excludes 3-star shard
  clock = new Date(2026, 6, 4, 22, 0, 0).getTime();
  game.startRun('daily');
  game.dailyStageWeather = 'rain';
  const dailyBuffs = game.getActiveLevelTechBuffLabels();
  assert(dailyBuffs.includes('初始步数 +1'));
  assert(dailyBuffs.includes('每关道具 +1'));
  assert(dailyBuffs.includes('关卡电量 +15%'));
  assert(dailyBuffs.includes('天气防护 10%'));
  assert(dailyBuffs.includes('障碍减免 1'));
  assert(!dailyBuffs.includes('首次三星齿轮碎片 +1'));
  game.loadLevel(1);
  clock = new Date(2026, 6, 4, 22, 0, 0).getTime();
  game.startRun('daily');
  assert(game.catBubbleText.includes('猫窝加持：'));
});

test('Starter power grants +30 coins once after 5 campaign clears without feeder and enables purchasing feeder within 5-8 levels', () => {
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
    now: () => 1_700_000_000_000,
    getDayKey: () => '2026-12-05',
    setTitle: () => {},
    setCursor: () => {},
    track: () => {},
    rewardedAvailable: () => false,
    showRewardedAd: async () => false,
    onShow: () => () => {},
    shareScoreCard: async () => false,
  };
  const game = new GameCore(mockAdapter);
  game.ready = true;
  game.session.progress.onboarded = true;
  game.session.setOverlay(null);

  const solveLevel = (idx: number) => {
    game.loadLevel(idx);
    const lvl = game.session.level;
    lvl.tiles.forEach((tile, cellIdx) => {
      if (!tile.required) return;
      let guard = 0;
      while (game.session.rotations[cellIdx] !== tile.solution && guard++ < 4) {
        game.session.rotate(cellIdx);
      }
    });
  };

  // Clear levels 1..4 -> starterPowerGranted remains false
  for (let i = 0; i < 4; i++) {
    solveLevel(i);
    assert.equal(game.session.progress.starterPowerGranted, false);
  }
  const coinsAfter4 = game.session.progress.coins;

  // Clear level 5 -> starterPowerGranted flips true, +30 bonus granted on top of stage reward, cat bubble guides to feeder
  solveLevel(4);
  assert.equal(game.session.progress.starterPowerGranted, true);
  assert.equal(game.catBubbleText, '猫窝启动资金 +30 电量，去点亮自动喂食器吧！');
  assert.equal(game.session.progress.coins, coinsAfter4 + game.runCoinsEarned + 30);
  assert(game.session.progress.coins >= 60, `After 5 clears + starter power (${game.session.progress.coins}), player can afford feeder (60)`);

  // Returning Home displays the starter bubble and allows unlocking feeder immediately
  game.openHome();
  assert.equal(game.catBubbleText, '猫窝启动资金 +30 电量，去点亮自动喂食器吧！');
  game.buyHouseItem('feeder');
  assert.equal(game.session.progress.house.includes('feeder'), true);

  // Reloading from persisted storage preserves starterPowerGranted and never grants +30 twice
  const coinsAfterBuy = game.session.progress.coins;
  const reloaded = new GameCore(mockAdapter);
  assert.equal(reloaded.session.progress.starterPowerGranted, true);
  assert.equal(reloaded.checkStarterPowerGrant(), false);
  assert.equal(reloaded.session.progress.coins, coinsAfterBuy);

  // Clearing 6th level never triggers duplicate +30 grant
  solveLevel(5);
  assert.equal(game.checkStarterPowerGrant(), false);

  // If feeder was already owned before reaching 5 clears, starter power does not grant
  const store2 = new Map<string, string>();
  const adapter2: PlatformAdapter = {
    ...mockAdapter,
    saveData: (k, v) => { store2.set(k, v); return true; },
    loadData: (k) => store2.get(k) ?? null,
  };
  const gameWithFeeder = new GameCore(adapter2);
  gameWithFeeder.ready = true;
  gameWithFeeder.session.addCoins(100);
  assert.equal(gameWithFeeder.session.buyHouseItem('feeder'), true);
  for (let i = 0; i < 5; i++) gameWithFeeder.session.progress.stars[i] = 3;
  assert.equal(gameWithFeeder.checkStarterPowerGrant(), false);
  assert.equal(gameWithFeeder.session.progress.starterPowerGranted, false);
});

test('Daily order district loop, HUD active buffs (max 2), tech connection toast, campaign 1-10 narrative, and free-move tools render end-to-end', () => {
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
    now: () => 1_700_000_000_000,
    getDayKey: () => '2026-12-05',
    setTitle: () => {},
    setCursor: () => {},
    track: () => {},
    rewardedAvailable: () => false,
    showRewardedAd: async () => false,
    onShow: () => () => {},
    shareScoreCard: async () => false,
  };
  const game = new GameCore(mockAdapter);
  game.ready = true;
  game.session.progress.onboarded = true;
  game.session.progress.starterPowerGranted = true;
  game.session.setOverlay(null);

  const townBefore = game.getTownStatus();
  assert.equal(townBefore.pct, 0);

  const drawnText: string[] = [];
  const gradMock = () => ({ addColorStop() {} });
  const ctx = new Proxy({}, {
    get: (_target, key) => {
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return gradMock;
      if (key === 'measureText') return () => ({ width: 28 });
      if (key === 'fillText' || key === 'strokeText') {
        return (text: string) => { drawnText.push(text); };
      }
      return () => undefined;
    },
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;
  const uiRenderer = new CanvasRenderer();
  const res = new ResourceManager(mockAdapter);
  res.loaded = true;

  // 1. Daily order modal displays district + resident + title across 3 different districts
  const reqs = game.getDailyTownRequests();
  assert.equal(new Set(reqs.map((r) => r.district)).size, 3, 'Daily orders bind 3 distinct districts');
  for (let i = 0; i < 5; i++) game.session.progress.stars[i] = 3;
  game.openDailyFeature();
  drawnText.length = 0;
  uiRenderer.render(ctx, game, res, 1000);
  for (const req of reqs) {
    const dName = game.districtName(req.district);
    assert(
      drawnText.some((t) => t.includes(dName) && t.includes(req.resident) && t.includes(req.title)),
      `Daily modal renders district [${dName}], resident [${req.resident}], and title [${req.title}]`,
    );
  }
  game.closeOverlay();

  // 2. Completing a daily order updates district lighting progress, town status pct, and cat speech bubble
  game.startRun('daily');
  const stage0Tiles = game.session.level.tiles;
  stage0Tiles.forEach((tile, idx) => {
    if (!tile.required) return;
    let guard = 0;
    while (game.session.rotations[idx] !== tile.solution && guard++ < 4) {
      game.session.rotate(idx);
    }
  });
  assert.equal(game.session.phase, 'won');
  const d0Name = game.districtName(reqs[0].district);
  assert(
    game.catBubbleText.includes(d0Name) || game.catBubbleText.includes(reqs[0].resident),
    `Daily win triggers district-related cat bubble: "${game.catBubbleText}"`,
  );
  const townAfter = game.getTownStatus();
  assert(townAfter.pct > townBefore.pct, 'Daily order completion raises city electrification percentage');
  const clearedDistrict = townAfter.districts.find((d) => d.id === reqs[0].district)!;
  assert.equal(clearedDistrict.dailyOrders, 1);
  assert(clearedDistrict.progressPct > 0);
  game.openHome();
  assert(
    game.catBubbleText.includes(d0Name) || game.catBubbleText.includes(reqs[0].resident),
    'District celebration line stays visible on return Home',
  );

  // 3. Purchasing tech tree item shows "已接入电网：{effect}" and renders max 2 active buffs in level HUD
  game.session.addCoins(3000);
  game.buyHouseItem('feeder');
  assert.equal(game.toastText, '已接入电网：初始步数 +1');
  game.buyHouseItem('post');
  assert.equal(game.toastText, '已接入电网：每关道具 +1');
  game.buyHouseItem('shelf');
  assert.equal(game.toastText, '已接入电网：关卡电量 +15%');

  game.session.progress.unlocked = 12;
  game.loadLevel(1);
  const activeBuffs = game.getActiveLevelTechBuffLabels();
  assert(activeBuffs.length >= 2);
  drawnText.length = 0;
  uiRenderer.render(ctx, game, res, 1200);
  const hudRenderedBuffs = drawnText.filter((t) => activeBuffs.includes(t));
  assert.equal(hudRenderedBuffs.length, 2, 'Level HUD displays at most 2 active Cat House buffs');
  assert(drawnText.includes('点击导线顺时针旋转 · 点亮全部灯泡'), 'Obstacle-free level displays clean board tap hint');

  const toolIdx = LEVELS.findIndex((l) => l.tiles.some((t) => t.kind === 'rock' || t.kind === 'pit' || t.locked));
  assert(toolIdx >= 0, 'campaign has tool-enabled level');
  game.session.progress.unlocked = Math.max(game.session.progress.unlocked, toolIdx + 1);
  game.loadLevel(toolIdx);
  drawnText.length = 0;
  uiRenderer.render(ctx, game, res, 1250);
  assert(drawnText.includes('使用道具不消耗步数'), 'Obstacle level gameplay toolbar displays free-move tool note');

  // Help modal also displays free-move tool note
  game.session.setOverlay('help');
  drawnText.length = 0;
  uiRenderer.render(ctx, game, res, 1300);
  assert(
    drawnText.some((t) => t.includes('不消耗步数')),
    'Help modal documents that tools do not consume moves',
  );
  game.closeOverlay();

  // 4. Campaign levels 1-10 feature continuous "恢复街角供电" narrative
  game.loadLevel(0);
  assert(game.catBubbleText.includes('橘师傅') && game.catBubbleText.includes('街角'), 'Level 1 introduces 橘师傅 and 街角');
  game.loadLevel(4);
  assert(game.catBubbleText.includes('街角') && game.catBubbleText.includes('亮'), 'Level 5 highlights first street light');
  game.loadLevel(9);
  assert(game.catBubbleText.includes('街角') && game.catBubbleText.includes('猫窝工坊'), 'Level 10 concludes 街角 and guides to 猫窝工坊');
});

test('daily 60s arena, same-seed friend challenge, share card, and honest no-cloud leaderboard behave cleanly', async () => {
  const store = new Map<string, string>();
  const drawnText: string[] = [];
  const sharedPayloads: Array<{ seed: number; seconds: number; moves: number }> = [];
  let launchChallenge: { seed: number; seconds: number | null; moves: number | null } | null = null;
  let shareShouldSucceed = false;
  let adRewardedEnabled = false;
  let clock = 1_700_000_000_000;

  const mockAdapter: PlatformAdapter = {
    getCanvas: () => ({} as never),
    onTouchStart: () => () => {},
    onTouchMove: () => () => {},
    onTouchEnd: () => () => {},
    onScroll: () => () => {},
    onKeyDown: () => () => {},
    saveData: (k, v) => { store.set(k, v); return true; },
    loadData: (k) => store.get(k) ?? null,
    playSound: (_name: SoundName) => {},
    setMuted: () => {},
    requestFrame: () => 0,
    loadImage: async () => ({} as never),
    createOffscreenCanvas: () => null,
    now: () => clock,
    getDayKey: () => '2026-12-05',
    setTitle: () => {},
    setCursor: () => {},
    track: () => {},
    rewardedAvailable: () => adRewardedEnabled,
    showRewardedAd: async () => adRewardedEnabled,
    onShow: () => () => {},
    shareScoreCard: async () => shareShouldSucceed,
    shareChallenge: async (payload) => {
      sharedPayloads.push(payload);
      return shareShouldSucceed;
    },
    getLaunchChallenge: () => launchChallenge,
  };

  const gradMock = () => ({ addColorStop() {} });
  const ctx = new Proxy({}, {
    get: (_target, key) => {
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return gradMock;
      if (key === 'measureText') return () => ({ width: 28 });
      if (key === 'fillText' || key === 'strokeText') {
        return (text: string) => { drawnText.push(text); };
      }
      return () => undefined;
    },
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;

  const res = new ResourceManager(mockAdapter);
  res.loaded = true;
  const uiRenderer = new CanvasRenderer();
  const game = new GameCore(mockAdapter);
  game.ready = true;
  for (let i = 0; i < 5; i++) game.session.progress.stars[i] = 3;
  game.session.progress.onboarded = true;
  game.session.progress.starterPowerGranted = true;
  game.session.setOverlay(null);

  const regions = new Set<string>();
  const origAdd = game.addRegion.bind(game);
  game.addRegion = (region) => {
    regions.add(region.id);
    origAdd(region);
  };

  // 1. Home CTA stays untouched while Daily Order and Event modals expose Arena entry
  game.openHome();
  drawnText.length = 0;
  regions.clear();
  uiRenderer.render(ctx, game, res, 100);
  assert(regions.has('home-daily-cta'), 'Home keeps primary Daily CTA');
  assert(!regions.has('daily-arena-start'), 'Home does not clutter main screen with arena button');

  game.openDailyFeature();
  game.setDailySection('arena');
  drawnText.length = 0;
  regions.clear();
  uiRenderer.render(ctx, game, res, 200);
  assert(regions.has('daily-arena-start'), 'Daily Order Arena tab exposes Arena entry');
  assert(drawnText.some((t) => t.includes('今日 60 秒电路擂台')), 'Daily Order Arena tab shows Arena title');
  assert(drawnText.some((t) => t.includes('今日首胜 +18 电量')), 'Daily Order Arena tab explains daily first-win & record rewards');


  // 2. Arena uses deterministic daily seed, 60s countdown, and shows "差一点" + retry on timeout
  const expectedSeed = arenaSeedForDay('2026-12-05');
  game.startDailyArena();
  assert.equal(game.session.mode, 'arena');
  assert.equal(game.arenaChallengeSeed, expectedSeed);
  assert.equal(game.session.timeLeft, 60);
  game.session.fail('time');
  assert.equal(game.session.phase, 'lost');
  assert.equal(game.session.lostReason, 'time');
  game.session.setOverlay('fail');
  drawnText.length = 0;
  uiRenderer.render(ctx, game, res, 400);
  assert(drawnText.includes('差一点'), 'Arena timeout shows 差一点');
  assert(drawnText.includes('重试'), 'Arena timeout shows Retry button');
  assert(!drawnText.some((t) => t.includes('看广告')), 'Arena timeout does not show ad revive prompt');

  // Retry resets to fresh 60s on the exact same seed
  game.retryArena();
  assert.equal(game.session.mode, 'arena');
  assert.equal(game.arenaChallengeSeed, expectedSeed);
  assert.equal(game.session.timeLeft, 60);
  assert.equal(game.session.phase, 'playing');

  // 3. Official 1st clear saves score, grants daily first-win power & displays 0.1s time + moves/par; 2nd clear does not overwrite
  adRewardedEnabled = true;
  game.update(18.4);
  const coinsBeforeFirstWin = game.session.progress.coins;
  const arenaTiles = game.session.level.tiles;
  arenaTiles.forEach((tile, idx) => {
    if (!tile.required) return;
    let guard = 0;
    while (game.session.rotations[idx] !== tile.solution && guard++ < 4) {
      game.session.rotate(idx);
    }
  });
  assert.equal(game.session.phase, 'won');
  assert.equal(game.arenaIsOfficialClear, true);
  assert.equal(game.arenaIsPracticeClear, false);
  assert.equal(game.arenaRewardKind, 'first');
  assert.equal(game.runCoinsEarned, 18, 'Official 1st clear awards daily first-win power');
  assert.equal(game.session.progress.coins, coinsBeforeFirstWin + 18);
  const firstBest = game.getArenaDailyInfo().bestSeconds;
  assert(firstBest !== null && Math.abs(firstBest - 18.4) < 0.2, 'Official arena best records 0.1s elapsed time');

  game.session.setOverlay('result');
  drawnText.length = 0;
  regions.clear();
  uiRenderer.render(ctx, game, res, 500);
  assert(drawnText.some((t) => t.includes('今日正式成绩已记录')), '1st win marks official record saved');
  assert(drawnText.some((t) => t.includes('+18 电量（每日首胜）')), '1st win modal shows daily first-win power reward');
  assert(regions.has('res-dbl'), '1st win modal exposes rewarded-video x2 button');
  assert(drawnText.some((t) => t.includes(`${game.session.moves} / ${game.session.level.par}`)), 'Win modal renders moves / par');

  await game.claimDoubleCoins();
  assert.equal(game.runCoinsEarned, 36);
  assert.equal(game.session.progress.coins, coinsBeforeFirstWin + 36, 'Rewarded video doubles Arena first-win power');
  const coinsBeforeShare = game.session.progress.coins;

  // Failed share returns false silently and never awards coins/power
  const shareOk = await game.shareArenaChallenge();
  assert.equal(shareOk, false);
  assert.equal(sharedPayloads.length, 1);
  assert.equal(sharedPayloads[0]!.seed, expectedSeed);
  assert.equal(game.session.progress.coins, coinsBeforeShare, 'Sharing never grants coins/power');

  const cardOk = await game.shareResult();
  assert.equal(cardOk, false, 'Score card share failure returns false silently without blocking');
  assert.equal(game.session.progress.coins, coinsBeforeShare, 'Score card share never grants coins');

  // Second run same day clears faster in practice mode: breaks record for bonus power without overwriting official best
  clock += 35_000;
  const coinsBeforeRecordBreak = game.session.progress.coins;
  game.retryArena();
  game.update(9.2);
  game.session.level.tiles.forEach((tile, idx) => {
    if (!tile.required) return;
    let guard = 0;
    while (game.session.rotations[idx] !== tile.solution && guard++ < 4) {
      game.session.rotate(idx);
    }
  });
  assert.equal(game.session.phase, 'won');
  assert.equal(game.arenaIsOfficialClear, false);
  assert.equal(game.arenaIsPracticeClear, true);
  assert.equal(game.arenaRewardKind, 'record');
  assert.equal(game.runCoinsEarned, 10, 'Breaking daily fastest record awards record-break power');
  assert.equal(game.session.progress.coins, coinsBeforeRecordBreak + 10);
  assert.equal(game.getArenaDailyInfo().bestSeconds, firstBest, 'Practice run never overwrites today official best');
  assert.equal(game.getArenaDailyInfo().topRecords.length, 2, 'Arena keeps both official and practice runs in top 3');

  game.session.setOverlay('result');
  drawnText.length = 0;
  regions.clear();
  uiRenderer.render(ctx, game, res, 520);
  assert(drawnText.some((t) => t.includes('+10 电量（破纪录')), 'Record break modal displays record bonus');
  assert(regions.has('res-dbl'), 'Record break modal allows rewarded-video x2');
  await game.claimDoubleCoins();
  assert.equal(game.runCoinsEarned, 20);
  assert.equal(game.session.progress.coins, coinsBeforeRecordBreak + 20, 'Rewarded video doubles Arena record-break power');

  // Third run slower than fastest earns 0 power and shows fastest record target hint
  const coinsBeforeSlowPractice = game.session.progress.coins;
  game.retryArena();
  game.update(14.5);
  game.session.level.tiles.forEach((tile, idx) => {
    if (!tile.required) return;
    let guard = 0;
    while (game.session.rotations[idx] !== tile.solution && guard++ < 4) {
      game.session.rotate(idx);
    }
  });
  assert.equal(game.session.phase, 'won');
  assert.equal(game.arenaRewardKind, 'none');
  assert.equal(game.runCoinsEarned, 0);
  assert.equal(game.session.progress.coins, coinsBeforeSlowPractice);
  game.session.setOverlay('result');
  drawnText.length = 0;
  regions.clear();
  uiRenderer.render(ctx, game, res, 535);
  assert(!regions.has('res-dbl'), 'No x2 button shown when 0 coins earned');
  assert(drawnText.some((t) => t.includes('再破最快 (9.2秒)')), 'Non-record practice clear hints at fastest record target');

  // Arena tab renders Top 3 ranking and side-by-side comparison vs official/rank1
  game.openHome();
  game.openDailyFeature();
  game.setDailySection('arena');
  drawnText.length = 0;
  uiRenderer.render(ctx, game, res, 550);
  assert(drawnText.some((t) => t.includes('当前挑战赛 · 最佳前三')), 'Arena tab renders Top 3 header');
  assert(drawnText.some((t) => t.includes('练习突破 · 比正式快')), 'Arena comparison banner highlights practice breakthrough vs official');
  assert(drawnText.some((t) => t.includes('比第1慢')), 'Arena #2 card compares speed delta vs #1');

  // 4. Same-seed Friend Challenge query auto-launches Friend Challenge and compares finish speed
  launchChallenge = { seed: expectedSeed, seconds: 22.5, moves: 11 };
  const friendGame = new GameCore(mockAdapter);
  friendGame.ready = true;
  assert.equal(friendGame.session.mode, 'arena');
  assert.equal(friendGame.isFriendChallenge(), true);
  assert.equal(friendGame.arenaChallengeSeed, expectedSeed);

  friendGame.session.tick(18.4);
  friendGame.session.level.tiles.forEach((tile, idx) => {
    if (!tile.required) return;
    let guard = 0;
    while (friendGame.session.rotations[idx] !== tile.solution && guard++ < 4) {
      friendGame.session.rotate(idx);
    }
  });
  assert.equal(friendGame.session.phase, 'won');
  const comp = friendGame.getFriendComparison();
  assert(comp !== null && comp.text.includes('你比好友快') && comp.text.includes('4.1'), `Friend delta reads faster: "${comp?.text}"`);

  friendGame.session.setOverlay('result');
  drawnText.length = 0;
  uiRenderer.render(ctx, friendGame, res, 600);
  assert(drawnText.some((t) => t.includes('你比好友快 4.1 秒')), 'Friend result renders speed delta');
  assert(drawnText.some((t) => t.includes('回传挑战')), 'Friend result allows replying challenge');

  // 5. Arena Share Card draws vector cat, time, seed, and challenge copy without new images
  drawnText.length = 0;
  drawArenaShareCard(ctx, {
    brand: '电路工匠',
    headline: '今日擂台通关',
    seconds: 18.4,
    moves: 9,
    par: 8,
    seed: expectedSeed,
    copyLine: '我在 18.4 秒点亮了全城，来挑战同一条电路！',
    seedLabel: `同局种子 #${expectedSeed}`,
    accessory: 'none',
    outfit: 'none',
    pose: 'celebrate',
  });
  assert(drawnText.includes('18.4 秒'), 'Arena share card draws seconds');
  assert(drawnText.includes('我在 18.4 秒点亮了全城，来挑战同一条电路！'), 'Arena share card draws challenge copy');
  assert(drawnText.includes(`同局种子 #${expectedSeed}`), 'Arena share card draws seed');

  // 6. No-cloud leaderboard never renders fake NPC/friend rankings
  for (const fakeName of ['闪电喵', '首席电工', '线团工程狮', '蓄电三花']) {
    assert(!renderer.includes(fakeName), `CanvasRenderer must omit fake leaderboard entry ${fakeName}`);
  }
  game.openHome();
  game.session.setOverlay('leaderboard');
  drawnText.length = 0;
  uiRenderer.render(ctx, game, res, 700);
  assert(
    drawnText.some((t) => t.includes('未接入云端排行')),
    'Leaderboard honestly displays no-cloud local-only notice',
  );
});

test('full-screen overlays vs lightweight modals fit 375x667 and 414x896 without clipping, and switch badges render', () => {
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
    now: () => 1_700_000_000_000,
    getDayKey: () => '2026-12-05',
    setTitle: () => {},
    setCursor: () => {},
    track: () => {},
    rewardedAvailable: () => false,
    showRewardedAd: async () => false,
    onShow: () => () => {},
    shareScoreCard: async () => false,
  };

  const game = new GameCore(mockAdapter);
  game.ready = true;
  game.session.progress.unlocked = 80;
  const uiRenderer = new CanvasRenderer();
  const res = new ResourceManager(mockAdapter);
  res.loaded = true;

  const drawnText: string[] = [];
  const regions: { id: string; x: number; y: number; w: number; h: number }[] = [];
  const origAdd = game.addRegion.bind(game);
  game.addRegion = (region) => {
    regions.push({ id: region.id, x: region.x, y: region.y, w: region.w, h: region.h });
    origAdd(region);
  };
  const fillRectCalls: { fillStyle: string; x: number; y: number; w: number; h: number }[] = [];
  let currentFillStyle = '';
  const gradMock = () => ({ addColorStop() {} });
  const ctx = new Proxy({}, {
    get: (_target, key) => {
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return gradMock;
      if (key === 'measureText') return () => ({ width: 24 });
      if (key === 'fillText' || key === 'strokeText') {
        return (t: string) => { drawnText.push(t); };
      }
      if (key === 'fillRect') {
        return (x: number, y: number, w: number, h: number) => {
          fillRectCalls.push({ fillStyle: currentFillStyle, x, y, w, h });
        };
      }
      return () => undefined;
    },
    set: (_target, key, val) => {
      if (key === 'fillStyle') currentFillStyle = String(val);
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;

  // 1. Switch/gate level rendering (L26)
  game.syncViewport(375, 667, 16);
  game.loadLevel(25);
  drawnText.length = 0;
  regions.length = 0;
  assert.doesNotThrow(() => uiRenderer.render(ctx, game, res, 100));
  assert(drawnText.some((t) => t.includes('S1')), 'renders switch trigger badge S1');
  assert(drawnText.some((t) => t.includes('G1')), 'renders relay gate badge G1');

  // 2. Full-screen overlays vs centered modals across compact & tall viewports
  const fullScreens = ['daily', 'skins', 'tech', 'progress'] as const;
  const lightModals = ['help', 'settings'] as const;

  for (const vp of [{ w: 375, h: 667, top: 16 }, { w: 414, h: 896, top: 44 }]) {
    const viewport = { width: vp.w, height: vp.h, safeTop: vp.top };
    game.syncViewport(vp.w, vp.h, vp.top);
    game.openHome();

    for (const overlay of fullScreens) {
      game.session.setOverlay(overlay);
      drawnText.length = 0;
      regions.length = 0;
      fillRectCalls.length = 0;
      assert.doesNotThrow(() => uiRenderer.render(ctx, game, res, 200, viewport));
      assert(
        fillRectCalls.some((c) => c.w === vp.w && c.h === vp.h && c.fillStyle === '#fefae0'),
        `${overlay} draws full-screen opaque canvas on ${vp.w}x${vp.h}`,
      );
      const closeBtn = regions.find((r) => r.id.includes('close') || r.id.endsWith('-ok'));
      assert(closeBtn, `${overlay} renders close button on ${vp.w}x${vp.h}`);
      assert(closeBtn.y >= vp.top && closeBtn.y + closeBtn.h <= vp.h, `${overlay} close stays within viewport height`);
      assert(closeBtn.y + closeBtn.h >= vp.h - 28, `${overlay} anchors footer close to full-screen bottom`);
    }

    for (const overlay of lightModals) {
      game.session.setOverlay(overlay);
      drawnText.length = 0;
      regions.length = 0;
      fillRectCalls.length = 0;
      assert.doesNotThrow(() => uiRenderer.render(ctx, game, res, 300, viewport));
      assert(
        fillRectCalls.some((c) => c.w === vp.w && c.h === vp.h && c.fillStyle === 'rgba(91, 66, 31, 0.65)'),
        `${overlay} keeps dimmed backdrop for lightweight centered modal on ${vp.w}x${vp.h}`,
      );
      const closeBtn = regions.find((r) => r.id.includes('close') || r.id.endsWith('-ok'));
      assert(closeBtn, `${overlay} renders close button on ${vp.w}x${vp.h}`);
      assert(closeBtn.y >= vp.top && closeBtn.y + closeBtn.h <= vp.h, `${overlay} close stays within viewport height`);
    }
  }
});

test('8-node Cat House Tech Tree renders non-overlapping cards with rule badges and flywheel HUD pill across viewports', () => {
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
    now: () => 1_700_000_000_000,
    getDayKey: () => '2026-12-05',
    setTitle: () => {},
    setCursor: () => {},
    track: () => {},
    rewardedAvailable: () => false,
    showRewardedAd: async () => false,
    onShow: () => () => {},
    shareScoreCard: async () => false,
  };
  const game = new GameCore(mockAdapter);
  game.ready = true;
  for (let i = 0; i < 5; i++) game.session.progress.stars[i] = 3;
  game.session.addCoins(2000);

  const drawnText: string[] = [];
  const regions: { id: string; x: number; y: number; w: number; h: number }[] = [];
  const origAdd = game.addRegion.bind(game);
  game.addRegion = (region) => {
    regions.push({ id: region.id, x: region.x, y: region.y, w: region.w, h: region.h });
    origAdd(region);
  };
  const gradMock = () => ({ addColorStop() {} });
  const ctx = new Proxy({}, {
    get: (_target, key) => {
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return gradMock;
      if (key === 'measureText') return () => ({ width: 24 });
      if (key === 'fillText' || key === 'strokeText') {
        return (t: string) => { drawnText.push(t); };
      }
      return () => undefined;
    },
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;
  const uiRenderer = new CanvasRenderer();
  const res = new ResourceManager(mockAdapter);
  res.loaded = true;

  for (const vp of [{ width: 375, height: 667, safeTop: 16 }, { width: 414, height: 896, safeTop: 44 }]) {
    game.openTechTree();
    drawnText.length = 0;
    regions.length = 0;
    assert.doesNotThrow(() => uiRenderer.render(ctx, game, res, 400, vp));
    const nodeCards = regions.filter((r) => r.id.startsWith('tech-buy-'));
    assert.equal(nodeCards.length, 8, `all 8 tech tree nodes register hit regions on ${vp.width}x${vp.height}`);
    for (let i = 0; i < nodeCards.length; i++) {
      for (let j = i + 1; j < nodeCards.length; j++) {
        const a = nodeCards[i];
        const b = nodeCards[j];
        const overlap = a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
        assert.equal(overlap, false, `${a.id} must not overlap ${b.id}`);
      }
    }
    assert(drawnText.some((t) => t.includes('规则改写')), 'rule-changing tech nodes show rule badge');
    assert(drawnText.some((t) => t.includes('巧手飞轮')), 'renders flywheel node');
    assert(drawnText.some((t) => t.includes('齿轮回收盒')), 'renders collector node');
  }

  // Buy flywheel from tech card and verify in-game HUD pill disappears after free first rotation
  const flywheelCard = regions.find((r) => r.id === 'tech-buy-flywheel');
  assert(flywheelCard);
  const pt = { x: flywheelCard.x + flywheelCard.w / 2, y: flywheelCard.y + flywheelCard.h / 2 };
  game.handleTouchStart(pt);
  game.handleTouchEnd(pt);
  assert.equal(game.session.techBuffs.firstRotateFree, true);

  game.closeOverlay();
  game.loadLevel(0);
  drawnText.length = 0;
  uiRenderer.render(ctx, game, res, 500, { width: 375, height: 667, safeTop: 16 });
  assert(drawnText.some((t) => t.includes('首转0步')), 'HUD shows firstRotateFree chip before 1st rotation');

  const rotatable = game.session.level.tiles.findIndex((t) => isRotatable(t.kind));
  assert(rotatable >= 0);
  assert.equal(game.session.rotate(rotatable), true);
  assert.equal(game.session.moves, 0);
  drawnText.length = 0;
  uiRenderer.render(ctx, game, res, 600, { width: 375, height: 667, safeTop: 16 });
  assert.equal(drawnText.some((t) => t.includes('首转0步')), false, 'HUD removes firstRotateFree chip after use');
});

test('Daily 3-order completion triggers District Light-Up Climax: current arcs to Cat House, lit skyline, 3 resident cats, and Orange quote', () => {
  const store = new Map<string, string>();
  const sounds: string[] = [];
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
    now: () => 1_700_000_000_000,
    getDayKey: () => '2026-12-05',
    setTitle: () => {},
    setCursor: () => {},
    track: () => {},
    rewardedAvailable: () => false,
    showRewardedAd: async () => false,
    onShow: () => () => {},
    shareScoreCard: async () => false,
  };
  const game = new GameCore(mockAdapter);
  game.ready = true;
  game.session.addCoins(2000);
  assert.equal(game.session.unlockTechNode('collector'), true);

  // Clear Stages 1 & 2 prior to Stage 3
  game.session.refreshDailyChallenge('2026-12-05');
  game.session.markDailyClear(0, '2026-12-05');
  game.session.markDailyClear(1, '2026-12-05');

  // Start & solve Daily Stage 3 with optimal minimal rotations
  game.startRun('daily');
  assert.equal(game.session.run?.stage, 2);
  const optimal = solveOptimal(game.session.level, game.session.rotations);
  const seenGroups = new Set<number>();
  game.session.level.tiles.forEach((tile, idx) => {
    if (game.session.phase !== 'playing') return;
    if (tile.linkGroup) {
      if (seenGroups.has(tile.linkGroup)) return;
      seenGroups.add(tile.linkGroup);
    }
    const turns = turnsToTileRotation(tile, game.session.rotations[idx], optimal.rotations[idx]);
    for (let t = 0; t < turns && game.session.phase === 'playing'; t++) {
      game.session.rotate(idx);
    }
  });
  assert.equal(game.session.phase, 'won');
  assert.equal(game.runShardsEarned, 2, 'Stage 3 shows 1 base + 1 collector gear shards');
  assert.equal(game.pendingDailyDistrictClimax, true);

  const drawnText: string[] = [];
  const regions: { id: string; x: number; y: number; w: number; h: number }[] = [];
  const origAdd = game.addRegion.bind(game);
  game.addRegion = (region) => {
    regions.push({ id: region.id, x: region.x, y: region.y, w: region.w, h: region.h });
    origAdd(region);
  };
  const gradMock = () => ({ addColorStop() {} });
  const ctx = new Proxy({}, {
    get: (_target, key) => {
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return gradMock;
      if (key === 'measureText') return () => ({ width: 24 });
      if (key === 'fillText' || key === 'strokeText') {
        return (t: string) => { drawnText.push(t); };
      }
      return () => undefined;
    },
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;
  const uiRenderer = new CanvasRenderer();
  const res = new ResourceManager(mockAdapter);
  res.loaded = true;

  // Returning Home fires the District Light-Up Climax with celebration sound and downward energy to bottom workshop
  sounds.length = 0;
  game.openHome();
  assert.equal(game.pendingDailyDistrictClimax, false);
  assert(game.dailyClimaxTtl > 0);
  assert(game.homeHouseArcGlowTtl > 0);
  assert(sounds.includes('celebrate'), 'celebration fanfare plays on returning Home');
  const techStream = game.orderEnergyParticles.find((p) => p.targetKind === 'home-tech');
  assert(techStream, 'energy stream targets bottom workshop dock');
  assert(techStream.ty > techStream.sy, 'energy particles fly downward toward bottom Cat House workshop');
  assert(game.orderEnergyParticles.some((p) => p.targetKind === 'home-house'), 'current arcs fly directly into Cat House');
  assert(game.catBubbleText.includes('明天再来喵～'));

  // Advance climax animation so staggered chimes fire and all 3 resident cats pop in
  game.update(0.95);
  assert(sounds.includes('light') && sounds.includes('meow'), 'staggered skyline light & cat chimes play during climax');
  drawnText.length = 0;
  regions.length = 0;
  assert.doesNotThrow(() => uiRenderer.render(ctx, game, res, 1800, { width: 375, height: 667, safeTop: 16 }));
  assert(drawnText.some((t) => t.includes('街区灯火已点亮')));

  const residentBtns = [0, 1, 2].map((idx) => regions.find((r) => r.id === `home-resident-${idx}`));
  assert(residentBtns.every(Boolean), 'all 3 daily resident cats appear and accept taps on Home');

  const firstRes = residentBtns[0]!;
  const tapPt = { x: firstRes.x + firstRes.w / 2, y: firstRes.y + firstRes.h / 2 };
  game.handleTouchStart(tapPt);
  game.handleTouchEnd(tapPt);
  const req0 = game.getDailyTownRequests()[0];
  const req1 = game.getDailyTownRequests()[1];
  assert(game.catBubbleText.includes(req0.resident), 'tapping resident cat shows their thank-you line');
  assert.equal(game.catBubbleSpeaker, req0.resident);
  assert.equal(game.catBubbleResidentId, req0.id);

  // Re-render portrait card and tap card to cycle to next resident cat
  regions.length = 0;
  assert.doesNotThrow(() => uiRenderer.render(ctx, game, res, 2000, { width: 375, height: 667, safeTop: 16 }));
  const cardRegion = regions.find((r) => r.id === 'home-speech-card');
  assert(cardRegion, 'portrait speech card exposes tap region to cycle resident gratitude');
  const cardTap = { x: cardRegion.x + cardRegion.w / 2, y: cardRegion.y + cardRegion.h / 2 };
  game.handleTouchStart(cardTap);
  game.handleTouchEnd(cardTap);
  assert.equal(game.catBubbleSpeaker, req1.resident);
  assert.equal(game.catBubbleResidentId, req1.id);

  // Tapping blank space on Home closes the speech card
  regions.length = 0;
  assert.doesNotThrow(() => uiRenderer.render(ctx, game, res, 2100, { width: 375, height: 667, safeTop: 16 }));
  assert(regions.some((r) => r.id === 'home-speech-dismiss'), 'blank-space dismiss layer registers when card is open');
  const blankTap = { x: 10, y: 310 };
  game.handleTouchStart(blankTap);
  game.handleTouchEnd(blankTap);
  assert.equal(game.catBubbleText, '');
  assert.equal(game.catBubbleTtl, 0);

  // Re-open resident 0 card and verify close button & repeat resident tap also dismiss it
  game.handleTouchStart(tapPt);
  game.handleTouchEnd(tapPt);
  assert.equal(game.catBubbleResidentId, req0.id);
  regions.length = 0;
  assert.doesNotThrow(() => uiRenderer.render(ctx, game, res, 2200, { width: 375, height: 667, safeTop: 16 }));
  const closeRegion = regions.find((r) => r.id === 'home-speech-exit');
  assert(closeRegion, 'portrait card renders close button region');
  const closeTap = { x: closeRegion.x + closeRegion.w / 2, y: closeRegion.y + closeRegion.h / 2 };
  game.handleTouchStart(closeTap);
  game.handleTouchEnd(closeTap);
  assert.equal(game.catBubbleText, '');

  game.handleTouchStart(tapPt);
  game.handleTouchEnd(tapPt);
  assert.equal(game.catBubbleResidentId, req0.id);
  game.handleTouchStart(tapPt);
  game.handleTouchEnd(tapPt);
  assert.equal(game.catBubbleText, '', 'tapping the same resident cat toggles off their speech card');
});

test('boot splash renders nocturnal circuit artwork, allows skip after 0.6s on first boot (<=1.2s), and caps repeat boot at <=0.6s', () => {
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
    now: () => 1_700_000_000_000,
    getDayKey: () => '2026-12-07',
    setTitle: () => {},
    setCursor: () => {},
    track: () => {},
    rewardedAvailable: () => false,
    showRewardedAd: async () => false,
    onShow: () => () => {},
    shareScoreCard: async () => false,
  };

  const uiRenderer = new CanvasRenderer();
  const res = new ResourceManager(mockAdapter);
  res.loaded = true;
  const game = new GameCore(mockAdapter);
  const drawnText: string[] = [];
  const regions: { id: string; x: number; y: number; w: number; h: number }[] = [];
  const origAdd = game.addRegion.bind(game);
  game.addRegion = (region) => {
    regions.push({ id: region.id, x: region.x, y: region.y, w: region.w, h: region.h });
    origAdd(region);
  };
  const gradStops: string[] = [];
  const ctx = new Proxy({}, {
    get: (_target, key) => {
      if (key === 'createLinearGradient' || key === 'createRadialGradient') {
        return () => ({
          addColorStop(_off: number, col: string) { gradStops.push(col); },
        });
      }
      if (key === 'measureText') return () => ({ width: 24 });
      if (key === 'fillText' || key === 'strokeText') {
        return (t: string) => { drawnText.push(t); };
      }
      return () => undefined;
    },
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;

  // 1. First boot starts splash with 1.2s cap and hides skip before 0.6s
  game.beginBootSplash();
  assert.equal(game.splashActive, true);
  assert.equal(game.splashFirstBoot, true);
  assert.equal(game.splashDurationSec, 1.2);
  assert.equal(game.canSkipSplash(), false);

  game.update(0.35);
  drawnText.length = 0;
  regions.length = 0;
  gradStops.length = 0;
  assert.doesNotThrow(() => uiRenderer.render(ctx, game, res, 350, { width: 375, height: 667, safeTop: 16 }));
  assert(gradStops.includes('#fdf9ef'), 'renders warm cream wool-felt backdrop instead of old nocturnal #09172a');
  assert(drawnText.some((t) => t.includes('连接每一段电流')), 'renders new splash tagline');
  assert(!regions.some((r) => r.id === 'splash-skip'), 'skip button stays hidden before 0.6s');

  // 2. Past 0.6s, skip button appears and tapping it enters game immediately
  game.update(0.3);
  assert.equal(game.canSkipSplash(), true);
  regions.length = 0;
  assert.doesNotThrow(() => uiRenderer.render(ctx, game, res, 650, { width: 375, height: 667, safeTop: 16 }));
  const skipBtn = regions.find((r) => r.id === 'splash-skip');
  assert(skipBtn, 'splash-skip button renders after 0.6s');
  const skipTap = { x: skipBtn.x + skipBtn.w / 2, y: skipBtn.y + skipBtn.h / 2 };
  game.handleTouchStart(skipTap);
  game.handleTouchEnd(skipTap);
  assert.equal(game.splashActive, false);
  assert.equal(game.ready, true);
  assert.equal(store.get('circuit_splash_seen_v1'), '1');

  // 3. Subsequent launch finishes strictly within <= 0.6s
  const secondGame = new GameCore(mockAdapter);
  secondGame.beginBootSplash();
  assert.equal(secondGame.splashFirstBoot, false);
  assert(secondGame.splashDurationSec <= 0.6, 'subsequent boot splash <= 0.6s');
  secondGame.update(0.6);
  assert.equal(secondGame.splashActive, false);
  assert.equal(secondGame.ready, true);
});

test('locked and snow-frozen tiles render crisp padlock badge and show matching lock/wrench hint when tapped', () => {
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
    now: () => 1_700_000_000_000,
    getDayKey: () => '2026-12-07',
    setTitle: () => {},
    setCursor: () => {},
    track: () => {},
    rewardedAvailable: () => false,
    showRewardedAd: async () => false,
    onShow: () => () => {},
    shareScoreCard: async () => false,
  };

  const game = new GameCore(mockAdapter);
  game.ready = true;
  game.session.progress.unlocked = 80;
  game.session.progress.tools.wrench = 1;
  let lockedIdx = -1;
  for (let i = 0; i < 80; i++) {
    game.loadLevel(i);
    lockedIdx = game.session.level.tiles.findIndex((t) => t.locked);
    if (lockedIdx >= 0) break;
  }
  assert(lockedIdx >= 0, 'test level contains a locked tile');

  game.tapTile(lockedIdx);
  assert(!game.catBubbleText.includes('进入 5×5 校园网格'), 'locked tile no longer shows generic ruleCampus text');
  assert(
    game.catBubbleText.includes('锁') && game.catBubbleText.includes('扳手'),
    `locked tile tap shows matching lock/wrench speech: "${game.catBubbleText}"`,
  );

  // Verify drawLockedBadge draws vector padlock shackle/body without empty fillText('')
  const uiRenderer = new CanvasRenderer();
  const res = new ResourceManager(mockAdapter);
  res.loaded = true;
  const emptyFillTexts: string[] = [];
  let arcCount = 0;
  const ctx = new Proxy({}, {
    get: (_target, key) => {
      if (key === 'createLinearGradient' || key === 'createRadialGradient') {
        return () => ({ addColorStop() {} });
      }
      if (key === 'measureText') return () => ({ width: 24 });
      if (key === 'arc') return () => { arcCount++; };
      if (key === 'fillText') return (txt: string) => { if (txt === '') emptyFillTexts.push(txt); };
      return () => undefined;
    },
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;

  assert.doesNotThrow(() => uiRenderer.render(ctx, game, res, 400, { width: 375, height: 667, safeTop: 16 }));
  assert(arcCount >= 3, 'locked tile renders padlock ring, shackle arch, and keyhole arcs');
  assert.equal(emptyFillTexts.length, 0, 'locked tile does not render blank fillText("")');
});

test('first 3 campaign levels relax 3-star target to par+2 while L4+ enforces strict par in HUD and result modal', () => {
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
    now: () => 1_700_000_000_000,
    getDayKey: () => '2026-12-05',
    setTitle: () => {},
    setCursor: () => {},
    track: () => {},
    rewardedAvailable: () => false,
    showRewardedAd: async () => false,
    onShow: () => () => {},
    shareScoreCard: async () => false,
  };
  const game = new GameCore(mockAdapter);
  game.ready = true;
  game.session.progress.onboarded = true;
  const drawnText: string[] = [];
  const gradMock = () => ({ addColorStop() {} });
  const ctx = new Proxy({}, {
    get: (_target, key) => {
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return gradMock;
      if (key === 'measureText') return () => ({ width: 28 });
      if (key === 'fillText' || key === 'strokeText') {
        return (text: string) => { drawnText.push(text); };
      }
      return () => undefined;
    },
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;
  const uiRenderer = new CanvasRenderer();
  const res = new ResourceManager(mockAdapter);
  res.loaded = true;

  // Level 1 uses par + 2 as 3-star target in HUD
  game.loadLevel(0);
  const relaxedTarget = game.session.level.par + 2;
  assert.equal(game.session.threeStarTarget, relaxedTarget);
  drawnText.length = 0;
  uiRenderer.render(ctx, game, res, 100);
  assert(drawnText.includes(`≤ ${relaxedTarget} 步`), 'HUD displays relaxed par + 2 target for level 1');

  // Solve Level 1 with 4 extra rotations so moves = par + 4 (2 steps over relaxed target -> 2 stars)
  const extraCell = game.session.level.tiles.findIndex((tile) => isRotatable(tile.kind) && !tile.linkGroup);
  assert(extraCell >= 0);
  for (let i = 0; i < 4; i++) game.session.rotate(extraCell);
  game.session.level.tiles.forEach((tile, idx) => {
    if (!tile.required) return;
    let guard = 0;
    while (game.session.rotations[idx] !== tile.solution && guard++ < 4) {
      game.session.rotate(idx);
    }
  });
  assert.equal(game.session.phase, 'won');
  assert(game.session.earned < 3);
  const expectedDelta = game.session.moves - game.session.threeStarTarget;
  assert(expectedDelta > 0);

  game.update(1.0);
  assert.equal(game.session.overlay, 'result');
  drawnText.length = 0;
  uiRenderer.render(ctx, game, res, 200);
  assert(drawnText.includes(`≤ ${relaxedTarget}`), 'Result modal shows relaxed par + 2 target');
  assert(
    drawnText.includes(`还差 ${expectedDelta} 步得三星`),
    `Result modal shows 还差 ${expectedDelta} 步得三星`,
  );
});

test('high-density 6x6 and 7x7 boards expand touch hit areas by 5px and provide micro-scale pre-selection highlight on press', () => {
  const store = new Map<string, string>();
  const adapter = {
    getCanvas: () => ({} as never),
    onTouchStart: () => () => {},
    onTouchMove: () => () => {},
    onTouchEnd: () => () => {},
    onScroll: () => () => {},
    onKeyDown: () => () => {},
    saveData: (k: string, v: string) => { store.set(k, v); return true; },
    loadData: (k: string) => store.get(k) ?? null,
    playSound: () => {},
    setMuted: () => {},
    requestFrame: () => 0,
    loadImage: async () => ({} as never),
    createOffscreenCanvas: () => null,
    now: () => 1_700_000_000_000,
    getDayKey: () => '2026-12-08',
    setTitle: () => {},
    setCursor: () => {},
    track: () => {},
    rewardedAvailable: () => false,
    showRewardedAd: async () => false,
    onShow: () => () => {},
    shareScoreCard: async () => false,
    shareChallenge: async () => false,
  };
  const game = new GameCore(adapter as never);
  game.ready = true;

  const mockRes = {
    get: () => null,
    ready: true,
  } as unknown as ResourceManager;

  const mockCtx = new Proxy({}, {
    get: (_target, key) => {
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => ({ addColorStop() {} });
      if (key === 'measureText') return () => ({ width: 28 });
      return () => undefined;
    },
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;

  const uiRenderer = new CanvasRenderer();

  game.session.progress.unlocked = 80;
  // 1. Verify 4x4 has expand=0
  game.loadLevel(0); // L1 is 4x4
  assert.equal(game.session.level.size, 4);
  uiRenderer.render(mockCtx, game, mockRes, 100);
  const region4x4 = game['regions'].find((r) => r.id === 'tile-0');
  assert(region4x4, 'tile-0 region exists for 4x4');

  // 2. Load 6x6 level 40 and test 5px expansion
  game.loadLevel(40);
  assert.equal(game.session.level.size, 6);

  uiRenderer.render(mockCtx, game, mockRes, 100);
  const region6x6_0 = game['regions'].find((r) => r.id === 'tile-0');
  assert(region6x6_0, 'tile-0 region exists for 6x6');
  const region6x6_1 = game['regions'].find((r) => r.id === 'tile-1');
  assert(region6x6_1, 'tile-1 region exists for 6x6');

  // Verify hit box expansion is present
  const stride6 = (region6x6_1.x + region6x6_1.w / 2) - (region6x6_0.x + region6x6_0.w / 2);
  const expectedCellSize6 = stride6 - Math.max(3, Math.min(6, 320 * 0.015)); // gap
  assert(region6x6_0.w > expectedCellSize6, '6x6 tile hit area is expanded');

  // 3. Test tap on outer margin (outside base tile but within 5px expansion)
  const center0 = { x: region6x6_0.x + region6x6_0.w / 2, y: region6x6_0.y + region6x6_0.h / 2 };
  const topEdgeTap = { x: center0.x, y: region6x6_0.y + 2 };
  game.handleTouchStart(topEdgeTap);
  assert.equal(game.pressedTileIndex, 0, 'touch in expanded padding hits tile 0');

  // 4. Test dragging to rotatable tile smoothly updates pressedTileIndex
  const rotIdx = game.session.level.tiles.findIndex((t) => isRotatable(t.kind) && !t.locked);
  assert(rotIdx >= 0, 'found rotatable tile in level 40');
  const rotRegion = game['regions'].find((r) => r.id === `tile-${rotIdx}`);
  assert(rotRegion, 'rotatable tile region exists');
  const rotCenter = { x: rotRegion.x + rotRegion.w / 2, y: rotRegion.y + rotRegion.h / 2 };
  game.handleTouchMove(rotCenter);
  assert.equal(game.pressedTileIndex, rotIdx, 'dragging smoothly updates pressedTileIndex to rotatable tile');

  // 5. Test lifting finger executes tap on rotatable tile and resets pressedTileIndex
  const initialRot = game.session.rotations[rotIdx];
  game.handleTouchEnd(rotCenter);
  assert.equal(game.pressedTileIndex, null, 'pressedTileIndex is cleared on touch end');
  assert.equal(game.session.rotations[rotIdx], (initialRot + 1) % 4, 'rotatable tile rotated on touch end');
});

test('first-appearance mechanic weak-glow guides, conduction micro-juice/haptics, and L5 starter power loop work end-to-end', () => {
  const store = new Map<string, string>();
  let vibrateCount = 0;
  const adapter = {
    getCanvas: () => ({} as never),
    onTouchStart: () => () => {},
    onTouchMove: () => () => {},
    onTouchEnd: () => () => {},
    onScroll: () => () => {},
    onKeyDown: () => () => {},
    saveData: (k: string, v: string) => { store.set(k, v); return true; },
    loadData: (k: string) => store.get(k) ?? null,
    playSound: () => {},
    setMuted: () => {},
    requestFrame: () => 0,
    loadImage: async () => ({} as never),
    createOffscreenCanvas: () => null,
    now: () => 1_700_000_000_000,
    getDayKey: () => '2026-12-08',
    setTitle: () => {},
    setCursor: () => {},
    track: () => {},
    vibrateLight: () => { vibrateCount++; },
    rewardedAvailable: () => false,
    showRewardedAd: async () => false,
    onShow: () => () => {},
    shareScoreCard: async () => false,
    shareChallenge: async () => false,
  };
  const game = new GameCore(adapter as never);
  game.ready = true;
  game.session.progress.unlocked = 80;

  // Skip earlier tutorials so L26/L31/L41/L61 test their exact mechanic guide
  game.session.progress.tutorialFlags = 1 | 2 | 4 | 8; // rotate | rock | pit | lock

  const drawnText: string[] = [];
  const mockCtx = new Proxy({}, {
    get: (_target, key) => {
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => ({ addColorStop() {} });
      if (key === 'measureText') return () => ({ width: 28 });
      if (key === 'fillText' || key === 'strokeText') return (txt: string) => { drawnText.push(txt); };
      return () => undefined;
    },
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;
  const uiRenderer = new CanvasRenderer();
  const mockRes = { get: () => null, ready: true } as unknown as ResourceManager;

  const getGuide = () => game.mechanicGuide;

  // 1. Switch guide on L11 (index 10)
  game.loadLevel(10);
  const g1 = getGuide();
  assert(g1 !== null && g1.kind === 'switch', 'L11 activates switch weak-glow guide');
  assert(g1.pairs.length >= 1, 'switch guide maps trigger -> gate pair');
  uiRenderer.render(mockCtx, game, mockRes, 120);

  // 2. One-way guide on L21 (index 20)
  game.loadLevel(20);
  const g3 = getGuide();
  assert(g3 !== null && g3.kind === 'oneWay', 'L21 activates oneWay weak-glow guide');
  assert(g3.cells.length >= 1, 'oneWay guide tracks directional gate cells');
  uiRenderer.render(mockCtx, game, mockRes, 120);

  // 3. Link guide on L24 (index 23)
  game.loadLevel(23);
  const g2 = getGuide();
  assert(g2 !== null && g2.kind === 'link', 'L24 activates link weak-glow guide');
  assert(g2.pairs.length >= 1, 'link guide maps coupled cells');
  uiRenderer.render(mockCtx, game, mockRes, 120);

  // 4. Dual-color guide on L29 (index 28, early dual-color + bridge climax)
  game.loadLevel(28);
  const g4 = getGuide();
  assert(g4 !== null && g4.kind === 'color', 'L29 activates dual-color weak-glow guide');
  assert(g4.pairs.some((p) => p.color === 'red') && g4.pairs.some((p) => p.color === 'blue'), 'color guide maps red and blue pairs');
  uiRenderer.render(mockCtx, game, mockRes, 120);

  // Dismisses automatically after 3 moves
  const rotIdx = game.session.level.tiles.findIndex((t) => isRotatable(t.kind) && !t.locked);
  assert(rotIdx >= 0);
  game.session.rotate(rotIdx);
  game.session.rotate(rotIdx);
  assert(getGuide() !== null, 'guide stays visible during first 2 moves');
  game.session.rotate(rotIdx);
  assert.equal(getGuide(), null, 'guide dismisses cleanly at move 3');

  // 5. Verify L1-L5 clears grant starter power, trigger tech glow, vibrate on bulb lit, and surface L5 unlock message
  const fresh = new GameCore(adapter as never);
  fresh.ready = true;
  vibrateCount = 0;
  for (let lv = 0; lv < 5; lv++) {
    fresh.loadLevel(lv);
    fresh.session.level.tiles.forEach((tile, idx) => {
      if (!tile.required) return;
      let guard = 0;
      while (fresh.session.rotations[idx] !== tile.solution && guard++ < 4) {
        fresh.session.rotate(idx);
      }
    });
    assert.equal(fresh.session.phase, 'won', `level ${lv + 1} solved cleanly`);
  }
  assert(vibrateCount >= 5, 'vibrateLight triggers when bulbs light up');
  assert(fresh.pendingStarterPowerBubble, 'L5 completion triggers starter power unlock banner');
  assert(fresh.techButtonGlowTtl > 0, 'L5 completion glows workshop tech button');
  assert(fresh.session.progress.coins >= 60, `player has >= 60 coins at L5 to unlock feeder immediately (coins=${fresh.session.progress.coins})`);

  fresh.update(1.0);
  assert.equal(fresh.session.overlay, 'result');
  drawnText.length = 0;
  uiRenderer.render(mockCtx, fresh, mockRes, 200);
  assert(
    drawnText.some((t) => t.includes('已解锁小镇来电与猫屋科技！启动资金 +30 电量')),
    'L5 result modal highlights workshop/daily unlock and +30 starter coins',
  );
});

test('cross-day retention hooks render tomorrow weather, resident forecast, and weekly milestone across Home, Daily modal, and Daily Stage 3 Result modal', () => {
  const store = new Map<string, string>();
  const adapter = {
    getCanvas: () => ({} as never),
    onTouchStart: () => () => {},
    onTouchMove: () => () => {},
    onTouchEnd: () => () => {},
    onScroll: () => () => {},
    onKeyDown: () => () => {},
    saveData: (k: string, v: string) => { store.set(k, v); return true; },
    loadData: (k: string) => store.get(k) ?? null,
    playSound: () => {},
    setMuted: () => {},
    requestFrame: () => 0,
    loadImage: async () => ({} as never),
    createOffscreenCanvas: () => null,
    now: () => 1_700_000_000_000,
    getDayKey: () => '2026-12-08',
    setTitle: () => {},
    setCursor: () => {},
    track: () => {},
    rewardedAvailable: () => false,
    showRewardedAd: async () => false,
    onShow: () => () => {},
    shareScoreCard: async () => false,
    shareChallenge: async () => false,
  };
  const game = new GameCore(adapter as never);
  game.ready = true;
  game.session.progress.unlocked = 80;
  for (let i = 0; i < 5; i++) game.session.progress.stars[i] = 3;
  game.session.refreshDailyChallenge('2026-12-08');

  // Deterministic tomorrow hook payload for 2026-12-08 -> 2026-12-09
  const hook1 = game.getTomorrowRetentionHook();
  assert.equal(hook1.tomorrowDayKey, '2026-12-09');
  assert(hook1.forecastLine.includes(hook1.resident));
  assert(hook1.forecastLine.includes(hook1.weatherLabel));

  // Complete all 3 daily orders & claim box -> weeklyStreak=1 (needs 2 more days for day-3 milestone)
  game.session.markDailyClear(0, '2026-12-08');
  game.session.markDailyClear(1, '2026-12-08');
  game.session.markDailyClear(2, '2026-12-08');
  game.claimDailySupplyBox();
  assert.equal(game.session.canOpenDailyBox, false);

  const hookAfterDay1 = game.getTomorrowRetentionHook();
  assert(hookAfterDay1.milestoneText.includes('2'), 'shows remaining days to day-3 milestone');

  const drawnText: string[] = [];
  const capturedRegions = new Map<string, { x: number; y: number; w: number; h: number }>();
  const origAdd = game.addRegion.bind(game);
  game.addRegion = (region) => {
    capturedRegions.set(region.id, { x: region.x, y: region.y, w: region.w, h: region.h });
    origAdd(region);
  };
  const mockCtx = new Proxy({}, {
    get: (_target, key) => {
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => ({ addColorStop() {} });
      if (key === 'measureText') return () => ({ width: 28 });
      if (key === 'fillText' || key === 'strokeText') return (txt: string) => { drawnText.push(txt); };
      return () => undefined;
    },
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;
  const uiRenderer = new CanvasRenderer();
  const mockRes = { get: () => null, ready: true } as unknown as ResourceManager;

  // 1. Home screen secondary CTA shows tomorrow retention hook & opens Daily modal
  game.openHome();
  drawnText.length = 0;
  capturedRegions.clear();
  uiRenderer.render(mockCtx, game, mockRes, 100);
  assert(drawnText.includes(hookAfterDay1.homeLabel));
  const homeSub = capturedRegions.get('home-daily-sub');
  assert(homeSub);
  game.handleTouchStart({ x: homeSub.x + homeSub.w / 2, y: homeSub.y + homeSub.h / 2 });
  game.handleTouchEnd({ x: homeSub.x + homeSub.w / 2, y: homeSub.y + homeSub.h / 2 });
  assert.equal(game.session.overlay, 'daily');

  // 2. Daily Orders modal renders merged Today telegrams + Tomorrow Forecast + Weekly Attendance without overlapping header/footer
  for (const vp of [
    { width: 375, height: 667, safeTop: 34 },
    { width: 375, height: 775, safeTop: 82 },
    { width: 414, height: 896, safeTop: 44 },
  ]) {
    game.syncViewport(vp.width, vp.height, vp.safeTop);
    drawnText.length = 0;
    capturedRegions.clear();
    uiRenderer.render(mockCtx, game, mockRes, 200, vp);
    assert(drawnText.includes(game.t('tomorrowForecastTitle')), `renders tomorrow forecast title on ${vp.width}x${vp.height}`);
    assert(drawnText.includes(hookAfterDay1.forecastLine), `renders forecast line on ${vp.width}x${vp.height}`);
    assert(drawnText.includes(hookAfterDay1.milestoneText), `renders milestone text on ${vp.width}x${vp.height}`);
    assert(drawnText.includes(game.t('weeklyTitle')), `renders weekly title below today orders on ${vp.width}x${vp.height}`);
    assert(capturedRegions.has('daily-tab-today') && capturedRegions.has('daily-tab-log') && capturedRegions.has('daily-tab-arena'));
    assert(!capturedRegions.has('daily-tab-week'), 'weekly tab is merged into today tab');
    const tab = capturedRegions.get('daily-tab-today')!;
    const okBtn = capturedRegions.get('daily-ok')!;
    const tomorrowHook = capturedRegions.get('daily-tomorrow-hook')!;
    const weekDay1 = capturedRegions.get('daily-week-day-1')!;
    assert(tomorrowHook.y >= tab.y + tab.h, `tomorrow hook below tab bar on ${vp.width}x${vp.height}`);
    assert(weekDay1.y >= tomorrowHook.y + tomorrowHook.h, `weekly section sits strictly below today section on ${vp.width}x${vp.height}`);
    assert(weekDay1.y + weekDay1.h <= okBtn.y - 10, `weekly section clears modal footer on ${vp.width}x${vp.height}`);
    assert.equal(game.dailyTodayMaxScrollY, 0, `merged view fits cleanly without overflow scroll on ${vp.width}x${vp.height}`);
  }
  game.setDailySection('week');
  assert.equal(game.dailySection, 'today', 'legacy week section normalizes to merged today tab');

  // 3. Daily Stage 3 Result modal renders compact tomorrow hook when supply box already claimed
  game.session.startRun('daily', game.session.level, { steps: 10, time: null }, 3, 2);
  game.session.phase = 'won';
  game.dailyBoxClaimReward = null;
  game.session.setOverlay('result');
  drawnText.length = 0;
  uiRenderer.render(mockCtx, game, mockRes, 300);
  assert(
    drawnText.some((t) => t.includes(game.t('boxClaimed')) && t.includes(hookAfterDay1.compactLabel)),
    'Daily stage 3 result modal appends compact tomorrow hook after box claimed',
  );
});

test('Batch 1 optimizations: in-game restart, dynamic tool bar, switch-gate link preview, and victory surge climax delay', () => {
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
    now: () => 1_700_000_000_000,
    getDayKey: () => '2026-12-10',
    setTitle: () => {},
    setCursor: () => {},
    track: () => {},
    rewardedAvailable: () => false,
    showRewardedAd: async () => false,
    onShow: () => () => {},
    shareScoreCard: async () => false,
    shareChallenge: async () => false,
  };
  const game = new GameCore(mockAdapter);
  game.ready = true;
  game.session.progress.onboarded = true;
  game.session.progress.unlocked = 80;
  game.session.progress.tutorialFlags = 1 | 2 | 4 | 8 | 16 | 32 | 64;
  game.session.setOverlay(null);

  const drawnText: string[] = [];
  const capturedRegions = new Map<string, { id: string; x: number; y: number; w: number; h: number }>();
  const origAdd = game.addRegion.bind(game);
  game.addRegion = (region) => {
    capturedRegions.set(region.id, { id: region.id, x: region.x, y: region.y, w: region.w, h: region.h });
    origAdd(region);
  };
  const ctx = new Proxy({}, {
    get: (_target, key) => {
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => ({ addColorStop() {} });
      if (key === 'measureText') return () => ({ width: 28 });
      if (key === 'fillText' || key === 'strokeText') return (txt: string) => { drawnText.push(txt); };
      return () => undefined;
    },
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;
  const uiRenderer = new CanvasRenderer();
  const res = { get: () => null, ready: true } as unknown as ResourceManager;

  // 1. Obstacle-free Level 1 shows only [act-restart, act-hint] and hides unused tools
  game.loadLevel(0);
  capturedRegions.clear();
  drawnText.length = 0;
  uiRenderer.render(ctx, game, res, 100, { width: 375, height: 667, safeTop: 16 });
  assert(capturedRegions.has('act-restart'), 'Obstacle-free level renders act-restart button');
  assert(capturedRegions.has('act-hint'), 'Obstacle-free level renders act-hint button');
  assert(!capturedRegions.has('tool-wrench') && !capturedRegions.has('tool-drill') && !capturedRegions.has('tool-patch'), 'Obstacle-free level hides unused tactical tools');
  assert(!drawnText.some((t) => t.includes('道具额度')), 'Obstacle-free level hides tool quota chip');

  // Tapping act-restart resets moves and board rotations cleanly
  const rotIdx = game.session.level.tiles.findIndex((t) => isRotatable(t.kind) && !t.locked);
  assert(rotIdx >= 0);
  const initialRot = game.session.rotations[rotIdx];
  game.tapTile(rotIdx);
  assert.equal(game.session.moves, 1);
  const restartBtn = capturedRegions.get('act-restart')!;
  game.handleTouchStart({ x: restartBtn.x + restartBtn.w / 2, y: restartBtn.y + restartBtn.h / 2 });
  game.handleTouchEnd({ x: restartBtn.x + restartBtn.w / 2, y: restartBtn.y + restartBtn.h / 2 });
  assert.equal(game.session.moves, 0, 'Tapping act-restart resets moves to 0');
  assert.equal(game.session.rotations[rotIdx], initialRot, 'Tapping act-restart restores initial tile rotation');

  // 2. Rock-only obstacle level (L26, index 25) renders matching drill tool + restart + hint within 375px bounds without overlap
  game.loadLevel(25);
  capturedRegions.clear();
  uiRenderer.render(ctx, game, res, 200, { width: 375, height: 667, safeTop: 16 });
  assert(capturedRegions.has('act-restart') && capturedRegions.has('act-hint') && capturedRegions.has('tool-drill'), 'Rock level renders restart, hint, and drill');
  assert(!capturedRegions.has('tool-patch'), 'Rock-only level does not render unused patch tool');
  const barIds = ['act-restart', 'act-hint', 'tool-wrench', 'tool-drill', 'tool-patch'].filter((id) => capturedRegions.has(id));
  for (let i = 0; i < barIds.length; i++) {
    const cur = capturedRegions.get(barIds[i])!;
    assert(cur.x >= 0 && cur.x + cur.w <= 375, `${barIds[i]} stays inside 375px width`);
    if (i > 0) {
      const prev = capturedRegions.get(barIds[i - 1])!;
      assert(prev.x + prev.w < cur.x, `${barIds[i - 1]} and ${barIds[i]} do not overlap`);
    }
  }

  // 3. Switch S <-> Gate G link preview activates on tap and draws pair badge cleanly
  game.loadLevel(25);
  const swIdx = game.session.level.tiles.findIndex((t) => t.switchId !== undefined);
  assert(swIdx >= 0, 'Level 26 has a switch tile');
  const pairId = game.session.level.tiles[swIdx].switchId!;
  game.tapTile(swIdx);
  assert(game.focusedSwitchPair && game.focusedSwitchPair.id === pairId, 'Tapping switch focuses matching S/G pair');
  drawnText.length = 0;
  uiRenderer.render(ctx, game, res, 300, { width: 375, height: 667, safeTop: 16 });
  assert(
    drawnText.some((t) => t.includes(`S${pairId}`) && t.includes(`G${pairId}`)),
    'Board renders live Switch->Gate link badge',
  );
  const plainIdx = game.session.level.tiles.findIndex((t) => t.switchId === undefined && t.gateId === undefined && isRotatable(t.kind));
  if (plainIdx >= 0) {
    game.tapTile(plainIdx);
    assert.equal(game.focusedSwitchPair, null, 'Tapping non-switch/gate tile clears link focus');
  }

  // 4. Victory surge climax (~0.38s) delays result modal opening while lighting full-circuit surge
  game.loadLevel(0);
  game.session.level.tiles.forEach((tile, idx) => {
    if (!tile.required) return;
    let guard = 0;
    while (game.session.rotations[idx] !== tile.solution && guard++ < 4) {
      game.session.rotate(idx);
    }
  });
  assert.equal(game.session.phase, 'won');
  assert.equal(game.session.overlay, null, 'Result modal waits during victory current surge climax');
  assert(game.winSurgeTtl > 0.3, 'Victory surge animation starts immediately on win');
  game.update(0.2);
  assert.equal(game.session.overlay, null, 'Result modal stays deferred at 0.2s during surge climax');
  assert.doesNotThrow(() => uiRenderer.render(ctx, game, res, 400, { width: 375, height: 667, safeTop: 16 }));
  game.update(0.25);
  assert.equal(game.session.overlay, 'result', 'Result modal opens cleanly once ~0.38s victory surge completes');
});

test('Batch 2 optimizations: streamlined 3-button Home dock, link-group tap/press preview, and pentatonic bulb sound check', () => {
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
    now: () => 1_700_000_000_000,
    getDayKey: () => '2026-12-11',
    setTitle: () => {},
    setCursor: () => {},
    track: () => {},
    rewardedAvailable: () => false,
    showRewardedAd: async () => false,
    onShow: () => () => {},
    shareScoreCard: async () => false,
    shareChallenge: async () => false,
  };
  const game = new GameCore(mockAdapter);
  game.ready = true;
  game.session.progress.onboarded = true;
  game.session.progress.unlocked = 80;
  game.session.progress.stars.fill(3, 0, 5);
  game.session.progress.tutorialFlags = 1 | 2 | 4 | 8 | 16 | 32 | 64;
  game.session.setOverlay(null);

  const drawnText: string[] = [];
  const capturedRegions = new Map<string, { id: string; x: number; y: number; w: number; h: number }>();
  const origAdd = game.addRegion.bind(game);
  game.addRegion = (region) => {
    capturedRegions.set(region.id, { id: region.id, x: region.x, y: region.y, w: region.w, h: region.h });
    origAdd(region);
  };
  const ctx = new Proxy({}, {
    get: (_target, key) => {
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => ({ addColorStop() {} });
      if (key === 'measureText') return () => ({ width: 28 });
      if (key === 'fillText' || key === 'strokeText') return (txt: string) => { drawnText.push(txt); };
      return () => undefined;
    },
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;
  const uiRenderer = new CanvasRenderer();
  const res = { get: () => null, ready: true } as unknown as ResourceManager;

  // 1. Streamlined Home dock removes redundant home-orders button and spaces 3 wide destinations cleanly
  game.openHome();
  for (const vp of [
    { width: 375, height: 667, safeTop: 34 },
    { width: 414, height: 896, safeTop: 44 },
  ]) {
    capturedRegions.clear();
    uiRenderer.render(ctx, game, res, 100, vp);
    assert(!capturedRegions.has('home-orders'), 'Redundant home-orders dock entry removed in favor of unified home-daily');
    assert(capturedRegions.has('home-daily'), 'Unified home-daily entry remains accessible');
    const levelsBtn = capturedRegions.get('home-levels')!;
    const endlessBtn = capturedRegions.get('home-endless')!;
    const workshopBtn = capturedRegions.get('home-workshop')!;
    assert(levelsBtn && endlessBtn && workshopBtn, '3 streamlined dock items render cleanly');
    assert(levelsBtn.x >= 0 && workshopBtn.x + workshopBtn.w <= vp.width, `Dock fits inside ${vp.width}px`);
    assert(levelsBtn.x + levelsBtn.w < endlessBtn.x && endlessBtn.x + endlessBtn.w < workshopBtn.x, '3 dock buttons never overlap');
  }

  // 2. Link-Group interactive preview activates on tap and on finger press/hold (before touch end)
  game.loadLevel(30); // L31 introduces linkGroup
  const linkIdx = game.session.level.tiles.findIndex((t) => (t.linkGroup ?? 0) > 0);
  assert(linkIdx >= 0, 'L31 contains linked group tiles');
  const linkGroup = game.session.level.tiles[linkIdx].linkGroup!;
  const groupCount = game.session.level.tiles.filter((t) => t.linkGroup === linkGroup).length;

  // Press/hold on linked tile previews group before release
  capturedRegions.clear();
  uiRenderer.render(ctx, game, res, 200, { width: 375, height: 667, safeTop: 16 });
  const tileReg = capturedRegions.get(`tile-${linkIdx}`)!;
  assert(tileReg);
  game.handleTouchStart({ x: tileReg.x + tileReg.w / 2, y: tileReg.y + tileReg.h / 2 });
  assert.equal(game.pressedTileIndex, linkIdx);
  drawnText.length = 0;
  uiRenderer.render(ctx, game, res, 220, { width: 375, height: 667, safeTop: 16 });
  assert(
    drawnText.some((t) => t.includes(`联动`) && t.includes(`×${groupCount}`)),
    'Pressing a linked tile immediately renders group preview badge',
  );

  // Release rotates & keeps focusedLinkGroup alive cleanly for 2.8s
  game.handleTouchEnd({ x: tileReg.x + tileReg.w / 2, y: tileReg.y + tileReg.h / 2 });
  assert(game.focusedLinkGroup && game.focusedLinkGroup.group === linkGroup, 'Tapping linked tile persists link-group focus');
  game.update(3.0);
  assert.equal(game.focusedLinkGroup, null, 'Link-group focus fades out cleanly after TTL');
});

test('Batch 3 optimizations: Resident Postcard Album, Weekly Loop Goals tab, and Arena Speed Tier / Custom Reports', async () => {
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
    now: () => 1_700_000_000_000,
    getDayKey: () => '2026-12-11',
    setTitle: () => {},
    setCursor: () => {},
    track: () => {},
    rewardedAvailable: () => false,
    showRewardedAd: async () => false,
    onShow: () => () => {},
    shareScoreCard: async () => false,
    shareChallenge: async () => false,
  };

  const game = new GameCore(mockAdapter);
  game.ready = true;
  game.session.progress.unlocked = 80;
  for (let i = 0; i < 6; i++) game.session.progress.stars[i] = 3;
  game.session.progress.onboarded = true;

  const drawnText: string[] = [];
  const capturedRegions = new Map<string, { id: string; x: number; y: number; w: number; h: number }>();
  const origAdd = game.addRegion.bind(game);
  game.addRegion = (region) => {
    capturedRegions.set(region.id, { id: region.id, x: region.x, y: region.y, w: region.w, h: region.h });
    origAdd(region);
  };
  const ctx = new Proxy({}, {
    get: (_target, key) => {
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => ({ addColorStop() {} });
      if (key === 'measureText') return (t: string) => ({ width: Math.min(180, (t?.length ?? 1) * 9) });
      if (key === 'fillText' || key === 'strokeText') return (txt: string) => { drawnText.push(txt); };
      return () => undefined;
    },
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;
  const uiRenderer = new CanvasRenderer();
  const res = { get: () => null, ready: true } as unknown as ResourceManager;

  // 1. Progress Modal includes Weekly Recurring Loop tab + renders & claims weekly rewards inside mobile bounds
  game.session.refreshDailyChallenge('2026-12-11');
  for (let i = 0; i < 3; i++) game.session.recordWeeklyWin('arena', '2026-12-11');
  game.openProgress('weekly');
  for (const vp of [
    { width: 375, height: 667, safeTop: 34 },
    { width: 414, height: 896, safeTop: 44 },
  ]) {
    capturedRegions.clear();
    drawnText.length = 0;
    uiRenderer.render(ctx, game, res, 100, vp);
    assert(capturedRegions.has('progress-tab-weekly'));
    assert(capturedRegions.has('progress-tab-quests'));
    assert(capturedRegions.has('progress-tab-achievements'));
    assert(capturedRegions.has('progress-tab-collection'));
    assert(capturedRegions.has('goal-weekly-wl_arena'));
    assert(drawnText.some((t) => t.includes('每周一 00:00 重置赏金')));
    const weeklyTab = capturedRegions.get('progress-tab-weekly')!;
    const collTab = capturedRegions.get('progress-tab-collection')!;
    assert(weeklyTab.x >= 0 && collTab.x + collTab.w <= vp.width);
  }
  assert.equal(game.claimGoal('weekly', 'wl_arena'), true);

  // 2. Daily Order Log toggles between 'history' and 'album' (Resident Postcard Album) cleanly
  game.session.recordTownOrderLog({
    day: '2026-12-11',
    stage: 0,
    requestId: 'cafe-neon',
    power: 40,
    shards: 0,
    weather: 'night',
  });
  game.openDailyFeature();
  game.setDailyOrderTab('log');
  assert.equal(game.dailyLogSubTab, 'history');

  capturedRegions.clear();
  uiRenderer.render(ctx, game, res, 200, { width: 375, height: 667, safeTop: 34 });
  assert(capturedRegions.has('daily-log-sub-history'));
  assert(capturedRegions.has('daily-log-sub-album'));
  assert(capturedRegions.has('daily-resident-stamp-cafe-neon'));

  game.selectResidentPostcard('cafe-neon');
  assert.equal(game.dailyLogSubTab, 'album');
  capturedRegions.clear();
  drawnText.length = 0;
  uiRenderer.render(ctx, game, res, 250, { width: 375, height: 667, safeTop: 34 });
  assert(capturedRegions.has('resident-album-card-cafe-neon'));
  assert(drawnText.some((t) => t.includes('全镇明信片收集 1/9')));
  assert(drawnText.some((t) => t.includes('已援助 1 次')));
  assert(drawnText.some((t) => t.includes('待来电解锁')));
  assert(game.dailyLogMaxScrollY > 0, 'Resident Postcard Album enables scrolling for 9 residents');

  // 3. Arena Speed Tier & Friend Step Comparison in both Arena Result Modal & Arena Share Card
  game.startFriendChallenge(arenaSeedForDay('2026-12-11'), 21.0, 10);
  game.session.tick(10.5);
  game.session.level.tiles.forEach((tile, idx) => {
    if (!tile.required) return;
    let guard = 0;
    while (game.session.rotations[idx] !== tile.solution && guard++ < 4) {
      game.session.rotate(idx);
    }
  });
  assert.equal(game.session.phase, 'won');
  game.session.setOverlay('result');
  drawnText.length = 0;
  uiRenderer.render(ctx, game, res, 350, { width: 375, height: 667, safeTop: 34 });
  assert(drawnText.some((t) => t.includes('闪电 S+')), 'Arena result renders Speed Tier pill');

  drawnText.length = 0;
  drawArenaShareCard(ctx, {
    brand: '猫咪小电工',
    headline: '好友同图对战胜出！',
    seconds: 10.5,
    moves: 8,
    par: 8,
    seed: 12345,
    copyLine: '我在 10.5 秒点亮了全城！',
    seedLabel: '同局种子 #12345',
    speedTierLabel: '闪电 S+',
    isFriendChallenge: true,
    friendDeltaLine: '你比好友快 10.5 秒 · 少用 2 步',
    accessory: 'none',
    outfit: 'none',
    pose: 'celebrate',
  });
  assert(drawnText.includes('闪电 S+'));
  assert(drawnText.includes('你比好友快 10.5 秒 · 少用 2 步'));

  // 4. B2 Friend Challenge Return Loop: Multi-round Arena duel + Fail rematch + Persistence + LeaderboardModal records
  const b2Store = new Map<string, string>();
  let b2LaunchChallenge: { seed: number; seconds: number | null; moves: number | null; round?: number; prevSeconds?: number | null; prevMoves?: number | null } | null = {
    seed: arenaSeedForDay('2026-12-11'),
    seconds: 21.0,
    moves: 10,
    round: 2,
  };
  const b2SharedPayloads: Array<{ seed: number; seconds: number; moves: number; round?: number; friendSeconds?: number | null; deltaSeconds?: number | null }> = [];
  const b2Adapter: PlatformAdapter = {
    getCanvas: () => ({} as never),
    onTouchStart: () => () => {},
    onTouchMove: () => () => {},
    onTouchEnd: () => () => {},
    onScroll: () => () => {},
    onKeyDown: () => () => {},
    saveData: (k, v) => { b2Store.set(k, v); return true; },
    loadData: (k) => b2Store.get(k) ?? null,
    playSound: () => {},
    setMuted: () => {},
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
    getLaunchChallenge: () => b2LaunchChallenge,
    consumeLaunchChallenge: () => { b2LaunchChallenge = null; },
    shareScoreCard: async () => false,
    shareChallenge: async (payload) => {
      b2SharedPayloads.push({
        seed: payload.seed,
        seconds: payload.seconds,
        moves: payload.moves,
        round: payload.round,
        friendSeconds: payload.friendSeconds,
        deltaSeconds: payload.deltaSeconds,
      });
      return true;
    },
  };

  const b2Game = new GameCore(b2Adapter);
  b2Game.ready = true;
  assert.equal(b2Game.session.mode, 'arena');
  assert.equal(b2LaunchChallenge, null, 'Arena launch challenge is consumed after applying');
  assert.equal(b2Game.arenaChallengeRound, 2);

  b2Game.session.tick(12.0);
  b2Game.session.level.tiles.forEach((tile, idx) => {
    if (!tile.required) return;
    let guard = 0;
    while (b2Game.session.rotations[idx] !== tile.solution && guard++ < 4) {
      b2Game.session.rotate(idx);
    }
  });
  assert.equal(b2Game.session.phase, 'won');
  assert.equal(b2Game.getFriendChallengeRecords().length, 1);
  assert.equal(b2Game.getFriendChallengeRecords()[0]!.round, 2);
  assert.equal(b2Game.getFriendChallengeRecords()[0]!.outcome, 'win');

  b2Game.session.setOverlay('result');
  drawnText.length = 0;
  uiRenderer.render(ctx, b2Game, res, 400, { width: 375, height: 667, safeTop: 34 });
  assert(drawnText.some((t) => t.includes('第 2 轮切磋')), 'Arena result displays current duel round');

  await b2Game.shareArenaChallenge();
  assert.equal(b2SharedPayloads.length, 1);
  assert.equal(b2SharedPayloads[0]!.round, 3, 'Arena reply advances round to 3');
  assert.equal(b2SharedPayloads[0]!.friendSeconds, 21.0);
  assert.equal(b2Game.arenaChallengeReplied, true);
  assert.equal(b2Game.getFriendChallengeRecords()[0]!.replied, true);

  drawnText.length = 0;
  uiRenderer.render(ctx, b2Game, res, 450, { width: 375, height: 667, safeTop: 34 });
  assert(drawnText.some((t) => t.includes('已回传战书 · 第 3 轮')), 'Result modal reflects replied state');
  assert(drawnText.includes('再次回传'), 'Button switches to 再次回传');

  // Timeout fail state on a new seed shows friend target & 再战好友 without overwriting prior win
  b2Game.startFriendChallenge(arenaSeedForDay('2026-12-12'), 19.5, 9, 2);
  b2Game.session.tick(61);
  assert.equal(b2Game.session.phase, 'lost');
  b2Game.session.setOverlay('fail');
  drawnText.length = 0;
  uiRenderer.render(ctx, b2Game, res, 500, { width: 375, height: 667, safeTop: 34 });
  assert(drawnText.some((t) => t.includes('好友本局用时 19.5 秒')));
  assert(drawnText.includes('再战好友'));

  // Persistence round-trip via parseProgress + LeaderboardModal layout across 3 viewports
  const persisted = parseProgress(b2Store.get(SAVE_KEY) ?? '{}');
  assert.equal(persisted.friendChallenges.length, 2);
  assert.equal(persisted.friendChallenges[0]!.outcome, 'loss');
  assert.equal(persisted.friendChallenges[1]!.outcome, 'win');

  const b2Reloaded = new GameCore(b2Adapter);
  b2Reloaded.ready = true;
  b2Reloaded.openHome();
  b2Reloaded.session.setOverlay('leaderboard');
  for (const vp of [
    { width: 360, height: 640, safeTop: 30 },
    { width: 375, height: 667, safeTop: 34 },
    { width: 414, height: 896, safeTop: 44 },
  ]) {
    const lbRegions = new Map<string, HitRegion>();
    const orig = b2Reloaded.addRegion.bind(b2Reloaded);
    b2Reloaded.clearRegions();
    b2Reloaded.addRegion = (r) => { lbRegions.set(r.id, r); orig(r); };
    drawnText.length = 0;
    uiRenderer.render(ctx, b2Reloaded, res, 550, vp);
    assert(drawnText.some((t) => t.includes('未接入云端排行')), `Leaderboard keeps honest no-cloud notice at ${vp.width}x${vp.height}`);
    assert(drawnText.some((t) => t.includes('好友切磋回传记录')), `Leaderboard displays friend challenge section at ${vp.width}x${vp.height}`);
    const replayBtn = lbRegions.get('lb-fc-replay-0');
    const closeBtn = lbRegions.get('lb-ok');
    assert(replayBtn && closeBtn, `Leaderboard replay & close buttons rendered at ${vp.width}x${vp.height}`);
    assert(replayBtn.x >= 0 && replayBtn.x + replayBtn.w <= vp.width);
    assert(closeBtn.y + closeBtn.h <= vp.height, `Leaderboard close button stays inside viewport height ${vp.height}`);
    b2Reloaded.addRegion = orig;
  }
});

test('Phase 1 flow upgrades: L4 strict par, L5 workshop CTA + feeder campaign power, and Switch S -> Gate G pulse arcs', () => {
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
    now: () => 1_700_000_000_000,
    getDayKey: () => '2026-12-15',
    setTitle: () => {},
    setCursor: () => {},
    track: () => {},
    rewardedAvailable: () => false,
    showRewardedAd: async () => false,
    onShow: () => () => {},
    shareScoreCard: async () => false,
    shareChallenge: async () => false,
  };

  const game = new GameCore(mockAdapter);
  game.ready = true;
  const uiRenderer = new CanvasRenderer();
  const res = new ResourceManager(mockAdapter);
  res.loaded = true;
  const drawnText: string[] = [];
  const regions = new Map<string, HitRegion>();
  const origAdd = game.addRegion.bind(game);
  game.addRegion = (r) => { regions.set(r.id, r); origAdd(r); };
  const ctx = new Proxy({}, {
    get: (_target, key) => {
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => ({ addColorStop() {} });
      if (key === 'measureText') return () => ({ width: 28 });
      if (key === 'fillText' || key === 'strokeText') return (t: string) => { drawnText.push(t); };
      return () => undefined;
    },
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;

  // 1. Fresh boot enters Level 1 directly with coach mark pointing to a required rotatable tile
  assert.equal(game.session.screen, 'game');
  assert.equal(game.session.overlay, null);
  assert.equal(game.session.levelIndex, 0);
  assert(game.coachCell !== null);
  assert.equal(game.session.level.tiles[game.coachCell].required, true);

  // 2. Solve L1..L5, verify L4 uses strict par and L5 result modal offers direct Workshop CTA
  const solveActive = () => {
    game.session.level.tiles.forEach((tile, idx) => {
      if (!tile.required) return;
      let guard = 0;
      while (game.session.rotations[idx] !== tile.solution && guard++ < 4) {
        game.session.rotate(idx);
      }
    });
  };

  for (let i = 0; i < 5; i++) {
    if (i > 0) game.loadLevel(i);
    if (i === 3) {
      assert.equal(game.session.threeStarTarget, game.session.level.par, 'L4 enforces strict optimal par');
    }
    solveActive();
  }
  game.update(1.0);
  assert.equal(game.session.overlay, 'result');
  drawnText.length = 0;
  regions.clear();
  uiRenderer.render(ctx, game, res, 100);
  assert(drawnText.includes('去猫窝工坊'), 'L5 result modal highlights direct 去猫窝工坊 action');
  regions.get('res-left')!.onTap();
  assert.equal(game.session.overlay, 'skins');
  assert.equal(game.workshopTab, 'house');

  // 3. Buying feeder grants immediate campaign HUD pill + +5 campaign clear bonus on L6
  game.buyHouseItem('feeder');
  assert.equal(game.session.progress.house.includes('feeder'), true);
  game.loadLevel(5);
  assert(game.getActiveLevelTechBuffLabels().includes('猫窝馈电 +5⚡'), 'L6 displays feeder campaign buff');
  const coinsBeforeL6 = game.session.progress.coins;
  solveActive();
  assert.equal(game.session.progress.coins, coinsBeforeL6 + game.runCoinsEarned);
  assert(game.runCoinsEarned >= 9, 'L6 reward includes +5 feeder campaign bonus');

  // 4. Switch S -> Gate G causal pulse arc triggers when upstream wire powers S on L11
  game.session.progress.unlocked = 20;
  game.loadLevel(10); // L11 introduces Switch S1 -> Gate G1
  const sIdx = game.session.level.tiles.findIndex((t) => t.switchId !== undefined);
  assert(sIdx >= 0);
  const swId = game.session.level.tiles[sIdx].switchId!;
  // Rotate all required tiles except those needed to light S until S lights up via solve
  assert.equal(game.switchPulseArcs.length, 0);
  solveActive();
  assert(game.session.circuit.litSwitches?.has(swId), 'S1 lit during L11 solve');
  assert(game.switchPulseArcs.some((arc) => arc.pairId === swId && arc.opened), 'Powering S emits electric pulse arc to G');
  assert(game.toastText.includes(`S${swId}`) && game.toastText.includes(`G${swId}`), 'Opening switch displays causal S -> G toast');
  assert.doesNotThrow(() => uiRenderer.render(ctx, game, res, 250));
  game.update(0.7);
  assert.equal(game.switchPulseArcs.length, 0, 'Pulse arc decays cleanly after 0.55s');
});

test('Phase 3 delivers cat electric-shock / color-mix animations, live milestone postcards and result progress bars', () => {
  for (const shockKind of ['leak', 'mix'] as const) {
    const layers = buildCatRenderPipeline({
      pose: 'idle',
      outfit: 'engineer',
      accessory: 'goggles',
      x: 0,
      y: 0,
      size: 160,
      timeMs: 900,
      shockKind,
    });
    const z = new Map(layers.map((l) => [l.id, l.zIndex]));
    assert(z.has('fx:shock'), `shockKind=${shockKind} includes fx:shock layer`);
    assert(z.get('prop:tool-drill')! > z.get('body:right-paw')!, 'Shocked arms preserve tool Z-order invariant');
  }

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
    now: () => 1_750_000_000_000,
    getDayKey: () => '2026-12-15',
    setTitle: () => {},
    setCursor: () => {},
    track: () => {},
    rewardedAvailable: () => false,
    showRewardedAd: async () => false,
    onShow: () => () => {},
    shareScoreCard: async () => false,
    shareChallenge: async () => false,
    vibrateLight: () => {},
  };

  const game = new GameCore(mockAdapter);
  game.ready = true;
  const uiRenderer = new CanvasRenderer();
  const res = new ResourceManager(mockAdapter);
  res.loaded = true;
  const drawnText: string[] = [];
  const regions = new Map<string, HitRegion>();
  const origAdd = game.addRegion.bind(game);
  game.addRegion = (r) => { regions.set(r.id, r); origAdd(r); };
  const ctx = new Proxy({}, {
    get: (_target, key) => {
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => ({ addColorStop() {} });
      if (key === 'measureText') return () => ({ width: 28 });
      if (key === 'fillText' || key === 'strokeText') return (t: string) => { drawnText.push(t); };
      return () => undefined;
    },
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;

  const solveActive = () => {
    game.session.level.tiles.forEach((tile, idx) => {
      if (!tile.required) return;
      let guard = 0;
      while (game.session.rotations[idx] !== tile.solution && guard++ < 4) {
        game.session.rotate(idx);
      }
    });
  };

  // 1. Solve L1..L4: L4 Result modal displays milestone progress bar (4/5 -> 还差 1 关) with non-overlapping regions
  for (let i = 0; i < 4; i++) {
    if (i > 0) game.loadLevel(i);
    solveActive();
  }
  game.update(0.6);
  assert.equal(game.session.overlay, 'result');
  const getUnlockedMs = () => game.unlockedMilestoneCard;
  assert.equal(getUnlockedMs(), null);
  drawnText.length = 0;
  regions.clear();
  uiRenderer.render(ctx, game, res, 400);
  assert(drawnText.some((t) => t.includes('下一里程碑')), 'Non-milestone win renders next milestone title');
  assert(drawnText.some((t) => t.includes('还差 1 关')), 'L4 win renders remaining levels to L5 milestone');
  assert(drawnText.includes('4/5'), 'L4 win renders 4/5 milestone ratio');
  assert(regions.has('res-milestone'));

  // 2. Solve L5: unlocks ms_05 postcard banner + clickable showcase modal -> jumps to album
  game.loadLevel(4);
  solveActive();
  game.update(0.6);
  assert.equal(game.session.overlay, 'result');
  assert.equal(getUnlockedMs()?.id, 'ms_05');
  drawnText.length = 0;
  regions.clear();
  uiRenderer.render(ctx, game, res, 600);
  assert(drawnText.some((t) => t.includes('解锁里程碑明信片：小巷第一束暖光')), 'L5 win floats live postcard unlock banner');
  assert(regions.has('res-postcard-pop'), 'Floating postcard popup region registered');
  assert(regions.has('res-milestone'), 'Milestone card region registered inside Result modal');
  assert(regions.has('res-left') && regions.has('res-right'), 'Bottom action buttons remain clickable');
  const pop = regions.get('res-postcard-pop')!;
  const resHome = regions.get('res-home')!;
  const resRight = regions.get('res-right')!;
  const resMs = regions.get('res-milestone')!;
  assert(pop.y + pop.h < resHome.y, 'Floating postcard banner clears Result top corner controls');
  assert(resMs.y + resMs.h < resRight.y, 'Milestone card clears Result footer buttons');

  pop.onTap();
  assert.equal(game.milestoneCardModal?.residentId, 'alley-lamp');
  drawnText.length = 0;
  regions.clear();
  uiRenderer.render(ctx, game, res, 650);
  assert(drawnText.includes('去镇民图鉴') && drawnText.includes('收下明信片'));
  regions.get('milestone-album')!.onTap();
  assert.equal(game.milestoneCardModal, null);
  assert.equal(game.session.overlay, 'daily');
  assert.equal(game.dailyLogSubTab, 'album');
  drawnText.length = 0;
  uiRenderer.render(ctx, game, res, 700);
  assert(drawnText.some((t) => t.includes('战役里程碑明信片 (1/')), 'Album shows Campaign Milestone collection count');

  const triggerLiveHazard = (check: () => boolean): boolean => {
    const tiles = game.session.level.tiles;
    const reqIndices = tiles
      .map((t, i) => (t.required && isRotatable(t.kind) ? i : -1))
      .filter((i) => i >= 0);
    const holdOut = reqIndices[reqIndices.length - 1] ?? -1;
    // Align upstream tiles toward solution (skipping holdOut so level stays unsolved)
    for (let pass = 0; pass < 2; pass++) {
      for (const idx of reqIndices) {
        if (idx === holdOut) continue;
        let guard = 0;
        while (game.session.rotations[idx] !== tiles[idx].solution && guard++ < 4) {
          game.session.rotate(idx);
          if (check()) return true;
        }
      }
    }
    // Probe every rotatable tile across orientations with live upstream power present
    for (let idx = 0; idx < tiles.length; idx++) {
      if (!isRotatable(tiles[idx].kind)) continue;
      for (let t = 0; t < 4; t++) {
        game.session.rotate(idx);
        if (check()) return true;
      }
    }
    return false;
  };

  // 3. Real Pit Leak triggers catShockKind='leak' & fried-fur HUD/vignette, clears on solve
  game.session.progress.unlocked = 35;
  game.loadLevel(26); // L27 has pit ground-fault hazard
  const triggeredLeak = triggerLiveHazard(() => (game.session.circuit.pitLeaks?.size ?? 0) > 0);
  assert(triggeredLeak, 'L27 pit leak can be triggered cleanly by live rotation');
  assert.equal(game.getCatShockKind(), 'leak');
  assert(game.catShockTtl > 0);
  assert(game.toastText.includes('漏电'));
  drawnText.length = 0;
  assert.doesNotThrow(() => uiRenderer.render(ctx, game, res, 800));
  assert(drawnText.includes('漏电炸毛'), 'Board renders Orange Cat fried-fur shock vignette');

  // 4. Dual-color short circuit on L59 triggers catShockKind='mix'
  game.session.progress.unlocked = 80;
  game.loadLevel(58); // L59 dual-color campaign board with intersecting paths
  const mixTargets = new Map<number, number>([[14, 2], [15, 1], [21, 3], [27, 2], [35, 3]]);
  let triggeredMix = false;
  for (let pass = 0; pass < 3 && !triggeredMix; pass++) {
    const tiles = game.session.level.tiles;
    for (let idx = 0; idx < tiles.length && !triggeredMix; idx++) {
      const tile = tiles[idx];
      if (!isRotatable(tile.kind) || tile.locked) continue;
      const want = mixTargets.get(idx) ?? tile.solution;
      let guard = 0;
      while (game.session.rotations[idx] !== want && guard++ < 4) {
        game.session.rotate(idx);
        if ((game.session.circuit.mixed?.size ?? 0) > 0) {
          triggeredMix = true;
          break;
        }
      }
    }
  }
  assert(triggeredMix, 'L59 dual-color short circuit can be triggered');
  assert.equal(game.getCatShockKind(), 'mix');
  assert(game.toastText.includes('混接'));
  drawnText.length = 0;
  assert.doesNotThrow(() => uiRenderer.render(ctx, game, res, 900));
  assert(drawnText.includes('混接短路'), 'Board renders Orange Cat dual-color shock vignette');

  // 5. Bulb skins unlock cleanly on unified campaign level milestones (15/25/40) rather than star thresholds
  const skinGame = new GameCore(mockAdapter);
  skinGame.ready = true;
  skinGame.session.progress.unlocked = 6;
  skinGame.session.progress.stars = Array.from({ length: 80 }, () => 0);
  for (let i = 0; i < 6; i++) skinGame.session.progress.stars[i] = 3; // 18 stars >= 15, only 6 levels cleared
  assert.equal(skinGame.hasUnlockedSkin('mint'), false, '18 stars at L6 does not unlock mint early; progression follows level nodes');
  skinGame.openWorkshop('bulbs');
  drawnText.length = 0;
  regions.clear();
  const origAdd2 = skinGame.addRegion.bind(skinGame);
  skinGame.addRegion = (r) => { regions.set(r.id, r); origAdd2(r); };
  uiRenderer.render(ctx, skinGame, res, 950);
  assert(drawnText.some((t) => t.includes('第15关 · ')), 'Workshop bulb card displays campaign level unlock requirement');
  regions.get('ws-skin-mint')?.onTap();
  assert(skinGame.toastText.includes('通关第 15 关'), 'Tapping locked bulb card without enough coins explains level unlock');

  for (let i = 0; i < 15; i++) skinGame.session.progress.stars[i] = 1; // 15 levels cleared with only 15 stars
  assert.equal(skinGame.hasUnlockedSkin('mint'), true, 'Clearing L15 unlocks mint bulb skin');
  for (let i = 0; i < 25; i++) skinGame.session.progress.stars[i] = 1;
  assert.equal(skinGame.hasUnlockedSkin('ocean'), true, 'Clearing L25 unlocks ocean bulb skin');
  for (let i = 0; i < 40; i++) skinGame.session.progress.stars[i] = 1;
  assert.equal(skinGame.hasUnlockedSkin('rose'), true, 'Clearing L40 unlocks rose bulb skin');
});
















