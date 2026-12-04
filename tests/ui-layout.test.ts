import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildCatRenderPipeline } from '../apps/web/src/CatVectorRenderer';
import type { CatToolId } from '../apps/web/src/CatVectorRenderer';
import { GameCore } from '../apps/web/src/GameCore';
import type { PlatformAdapter, SoundName } from '../apps/web/src/PlatformAdapter';
import { ECONOMY_WEIGHTS } from '../packages/core/src/economy';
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
  for (const regionId of ['home-help', 'home-campaign', 'home-levels', 'home-endless', 'home-daily', 'home-workshop', 'home-weather', 'home-skylight', 'home-settings', 'res-share', 'res-home', 'house-expansion', 'house-prestige', 'home-progress', 'home-event', 'event-start', 'intro-next', 'top-home', 'act-hint', 'tool-wrench', 'tool-drill', 'tool-patch']) {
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
  assert(renderer.includes('drawEventModal'));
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
    showInterstitial: () => {},
    onShow: () => () => {},
    shareScoreCard: async () => false,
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
    showInterstitial: () => {},
    onShow: () => () => {},
    shareScoreCard: async () => false,
  };

  const game = new GameCore(mockAdapter);
  game.ready = true;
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
  assert(dailyIdx > 0 && helpIdx > 0 && workshopIdx > 0 && renderer.includes("id: 'home-daily', x: dailyX") && renderer.includes("id: 'home-help', x: left1X") && renderer.includes("id: 'home-settings', x: right2X"), 'Daily is a visible pill, Guide sits top-left, Settings sits top-right, and Workshop stays in the dock');
  assert(!renderer.includes("if (core.session.run?.kind === 'daily') return;"), 'top-home remains visible in daily mode');
  assert(renderer.includes('drawSupplyChestIcon('), 'daily header renders supply chest icon (closed/open)');
  assert(renderer.includes("core.t('dailyOrderHeader'"), 'daily header renders work order progress');
  assert(renderer.includes("core.t('claimSupplyBox')"), 'daily completion modal and dock show claim supply box');
  assert(renderer.includes('// Completed state: button removed, directly represented by a clean checkmark'), 'daily supply box completed state renders checkmark without button');
  assert(renderer.includes('drawDailyOrderModal('), 'renders dedicated daily work order task list modal');
  assert(renderer.includes("id: 'overlay-backdrop'"), 'overlay blocks clicks from leaking through to Home buttons underneath');
  assert(renderer.includes("id: `daily-week-day-${day}`"), 'weekly day checkpoints register explicit non-launching hit regions');
  assert(renderer.includes("id: 'daily-start-or-claim'") && renderer.includes("id: 'daily-claim-weekly'") && renderer.includes("id: 'daily-makeup'"), 'daily modal exposes task action, weekly claim and make-up hit regions');
  assert(renderer.includes("core.t('weeklyTitle')"), 'daily modal renders weekly full-attendance progress bar section');
  assert(renderer.includes('weekly.displayRatio') && renderer.includes('core.weeklyParticles'), 'daily modal renders animated bar growth and golden 7-day unlock particles');
  assert(renderer.includes('const gameMode = core.session.mode;'), 'HUD checks GameMode state');
  assert(renderer.includes("const toolsAllowed = gameMode === 'campaign' || gameMode === 'endless' || gameMode === 'event';"), 'tactical tools & hint HUD enabled for Campaign, Endless and Event modes');
  assert(renderer.includes('if (toolsAllowed) {'), 'HUD renders tools container for Campaign & Endless and hides in Daily mode');
  assert(!renderer.includes("if (weatherKind === 'rain' || theme === 'station'"), 'station no longer forces rain/lightning during sunny weather');
  assert(!renderer.includes('frameY + 6, 319, 32'), 'cat speech bubble no longer overlaps top of puzzle board');
  assert(renderer.includes('const bubbleY = this.vh - 146;'), 'cat speech bubble sits between board and bottom buttons');
  assert(renderer.includes("const ty = core.session.screen === 'game' ? this.vh - 146 : this.vh - 206;"), 'toast sits cleanly below board in game view');

  // 2. Behavioral verification in GameCore
  const store = new Map<string, string>();
  let clock = new Date(2026, 11, 3, 12, 0, 0).getTime();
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
    getDayKey: () => '2026-12-03',
    setTitle: () => {},
    setCursor: () => {},
    track: () => {},
    rewardedAvailable: () => false,
    showRewardedAd: async () => false,
    showInterstitial: () => {},
    onShow: () => () => {},
    shareScoreCard: async () => false,
  };

  const game = new GameCore(mockAdapter);
  game.ready = true;

  // Home selective pickup orbs (power orb vs shard orb)
  game.session.addCoins(500);
  assert.equal(game.session.buyHouseItem('feeder', clock), true);
  assert.equal(game.session.buyHouseItem('post', clock), true);
  clock += 3 * 3_600_000;
  assert.equal(game.session.syncHouseProduction(clock, 1, '2026-12-03'), true);
  const summaryBefore = game.getAtticSummary();
  assert(summaryBefore.vaultCoins > 0 && summaryBefore.vaultShards > 0, 'attic produces both power and shards');
  const expectedPower = summaryBefore.vaultCoins;
  const expectedShards = summaryBefore.vaultShards;

  // Tap power orb -> collects only power and displays gained amount, leaves shards intact
  game.collectHouseOutput('coins');
  assert.equal(game.toastText, game.t('atticCollect', { coins: expectedPower }));
  assert.equal(game.getAtticSummary().vaultCoins, 0);
  assert.equal(game.getAtticSummary().vaultShards, expectedShards);

  // Tap shard orb -> collects only shards and displays gained shard amount
  game.collectHouseOutput('shards');
  assert.equal(game.toastText, game.t('atticCollectShards', { shards: expectedShards }));
  assert.equal(game.getAtticSummary().vaultShards, 0);

  // Campaign allows tools & hint and enforces 2-use per-level cap
  game.session.progress.unlocked = 120;
  const rockCellIdx = (tiles: typeof game.session.level.tiles) =>
    tiles.map((t, i) => (t.locked || (t.linkGroup ?? 0) > 0 ? { tool: 'wrench' as const, i } : t.kind === 'rock' ? { tool: 'drill' as const, i } : t.kind === 'pit' ? { tool: 'patch' as const, i } : null))
      .filter((x): x is { tool: 'wrench' | 'drill' | 'patch'; i: number } => x !== null);
  let targetLevelIdx = -1;
  for (let i = 0; i < 120; i++) {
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

  // Daily mode still rejects tools and hint, keeps a deterministic stage
  // weather, clears the subtitle, and claims the supply box once
  game.startRun('daily');
  assert.equal(game.session.mode, 'daily');
  assert.equal(game.getLevelSubtitle(), '');
  assert(game.dailyStageWeather !== null, 'daily stage assigns deterministic weather');
  const stage1Weather = game.dailyStageWeather;
  game.toggleTool('wrench');
  assert.equal(game.armedTool, null);
  assert.equal(game.toastText, game.t('toolOnlyEndless'));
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

  // Workshop Shard Smelter UI regions & GameCore crafting flow
  for (const id of ['ws-smelter-forge', 'ws-smelter-prev', 'ws-smelter-next', 'ws-house-smelter']) {
    assert(renderer.includes(id), `CanvasRenderer includes smelter hit-region ${id}`);
  }
  assert(renderer.includes("core.t('smelterProgressLabel'"), 'CanvasRenderer renders shard progress bar label');
  assert(renderer.includes('drawSmelterProgressBar('), 'CanvasRenderer uses ratio-driven gradient progress bar');
  assert(renderer.includes('drawSmelterForgeButton('), 'CanvasRenderer uses 100% breathing light forge button');

  game.openWorkshop('gear');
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

