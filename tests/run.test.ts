import test from 'node:test';
import assert from 'node:assert/strict';
import { arenaSeedForDay, clearArenaLevelCache, generateArenaLevel, generateLevel } from '../packages/core/src/generate';
import { evaluate, isRotatable, referenceRotations } from '../packages/core/src/rules';
import { GameSession } from '../packages/core/src/session';
import { GameCore } from '../apps/web/src/GameCore';
import { buildArenaChallengeQueryString, buildArenaChallengeTitle, parseChallengeQuery } from '../apps/web/src/PlatformAdapter';
import {
  buildExponentialCurve, calculateCampaignStageReward, calculateDailyStageReward, calculateEndlessStageReward,
  ECONOMY_CONFIG, ECONOMY_COSTS, ECONOMY_WEIGHTS, exponentialCost, PRESTIGE, prestigeCost,
  WEEKLY_ATTENDANCE_TARGET, WEEKLY_MID_MILESTONE_DAY,
} from '../packages/core/src/economy';
import { CAT_ACCESSORIES, CAT_OUTFITS, CAT_POSES, defaultProgress, parseProgress, SKINS } from '../packages/core/src/save';
import {
  CAT_HOUSE_TECH_TREE, HOUSE_ITEMS, TECH_NODE_IDS, TOWN_REQUEST_POOL, applyHousePowerBonus, calculateCityElectrificationPct,
  canUnlockTechNode, computeStageModifiers, computeTechTreeBuffs, getCatHouseTechTree, getDailyTownRequests,
  getTechTreeProgress, houseBuffs, houseDailyCaps, houseProductionRates, nextCoreAtticItem,
} from '../packages/core/src/house';
import { computeWeatherEffects, cycleWeatherPreset, getWeatherBackdrop, resolveWeather, WEATHER_BACKDROP_MAP } from '../packages/core/src/weather';

const solve = (session: GameSession) => {
  const level = session.level;
  level.tiles.forEach((tile, index) => {
    if (!tile.required || !isRotatable(tile.kind)) return;
    let guard = 0;
    while (session.rotations[index] !== tile.solution && guard++ < 4) session.rotate(index);
  });
};

test('generated levels are solvable, scrambled and varied', () => {
  const bulbs = new Set<number>();
  for (let seed = 1; seed <= 120; seed++) {
    const level = generateLevel(seed * 31, { size: 4 + (seed % 4), bulbs: 1 + (seed % 4), obstacles: seed % 3 });
    assert(evaluate(level, referenceRotations(level)).solved, `seed ${seed} solvable`);
    assert(!evaluate(level, level.tiles.map((tile) => tile.initial)).solved, `seed ${seed} not pre-solved`);
    assert(level.reference > 0, `seed ${seed} reference`);
    bulbs.add(level.goals.length);
  }
  assert(bulbs.size >= 3, 'generator produces different bulb counts');
});

test('endless run tracks streak without touching campaign stars', () => {
  const progress = defaultProgress();
  const session = new GameSession(progress, () => {});
  const level = generateLevel(42, { size: 5, bulbs: 2, obstacles: 1 });
  session.startRun('endless', level, { steps: 40, time: null });
  assert.equal(session.running, true);
  assert.equal(session.mode, 'endless');
  solve(session);
  assert.equal(session.phase, 'won');
  assert.equal(session.run?.streak, 1);
  assert.deepEqual(progress.stars, defaultProgress().stars);
  session.nextRunStage(generateLevel(43, { size: 5, bulbs: 2, obstacles: 1 }), { steps: 40 });
  assert.equal(session.run?.stage, 1);
  assert.equal(session.run?.streak, 1);
});

test('step limit and timer end the run', () => {
  const session = new GameSession(defaultProgress(), () => {});
  session.startRun('daily', generateLevel(7, { size: 4, bulbs: 1, obstacles: 0 }), { steps: 1, time: null });
  const cell = session.level.tiles.findIndex((tile) => isRotatable(tile.kind));
  session.rotate(cell);
  assert.equal(session.phase, 'lost');
  assert.equal(session.lostReason, 'steps');

  const timed = new GameSession(defaultProgress(), () => {});
  timed.startRun('daily', generateLevel(8, { size: 4, bulbs: 1, obstacles: 0 }), { steps: null, time: 2 });
  timed.tick(1);
  assert.equal(timed.phase, 'playing');
  timed.tick(2);
  assert.equal(timed.phase, 'lost');
  assert.equal(timed.lostReason, 'time');
  timed.extendRun({ time: 30 });
  assert.equal(timed.phase, 'playing');
  assert(timed.timeLeft !== null && timed.timeLeft > 29);
});

test('daily progress resets by day and rewards once', () => {
  const progress = defaultProgress();
  const session = new GameSession(progress, () => {});
  assert.equal(session.refreshDailyChallenge('2026-12-01'), true);
  assert.equal(session.markDailyClear(0), 0);
  assert.equal(progress.dailyCleared, 1);
  assert.equal(session.markDailyClear(2), ECONOMY_WEIGHTS.coins.dailyCompletionBase);
  assert.equal(progress.dailyCleared, 3);
  assert.equal(progress.dailyRewarded, true);
  assert.equal(session.markDailyClear(2), 0, 'bonus is paid once per day');
  assert.equal(session.refreshDailyChallenge('2026-12-02'), true);
  assert.equal(progress.dailyCleared, 0);
});

test('shuffle never solves the board and keeps the move count', () => {
  const session = new GameSession(defaultProgress(), () => {});
  session.load(0);
  const level = session.level;
  for (let attempt = 0; attempt < 20; attempt++) {
    assert.equal(session.shuffle(), true);
    assert.equal(session.moves, 0);
    assert.equal(evaluate(session.level, session.rotations).solved, false);
  }
  void level;
});

test('daily chest grants once per day and feeds hint shards', () => {
  const session = new GameSession(defaultProgress(), () => {});
  assert.equal(session.refreshDailyBox('2026-12-02'), true);
  assert.equal(session.canOpenDailyBox, false, 'the crate needs at least one cleared stage');
  session.markDailyClear(0, '2026-12-02');
  assert.equal(session.canOpenDailyBox, true);
  const reward = session.openDailyBox();
  assert(reward);
  assert(reward.power >= ECONOMY_WEIGHTS.coins.dailyBoxMinPower && reward.power <= ECONOMY_WEIGHTS.coins.dailyBoxMaxPower);
  assert.equal(session.progress.coins, reward.power);
  assert.equal(session.progress.dailyBoxOpened, 1);
  assert.equal(session.openDailyBox(), null, 'only one free chest per day');
  session.refreshDailyBox('2026-12-02');
  assert.equal(session.canOpenDailyBox, false, 'same day stays claimed');
  session.refreshDailyChallenge('2026-12-03');
  session.refreshDailyBox('2026-12-03');
  assert.equal(session.canOpenDailyBox, false, 'new day needs a fresh cleared stage');
  session.markDailyClear(0, '2026-12-03');
  assert.equal(session.canOpenDailyBox, true, 'new day resets after a stage');
});

test('cat house items cost power, stack a daily bonus and reject duplicates', () => {
  const session = new GameSession(defaultProgress(), () => {});
  session.addCoins(200);
  assert.equal(session.buyHouseItem('post'), true);
  assert.equal(session.progress.coins, 200 - ECONOMY_COSTS.house.post);
  assert.deepEqual(session.progress.house, ['post']);
  assert.equal(session.housePowerBonus, 2);
  assert.equal(session.buyHouseItem('post'), false, 'already built');
  assert.equal(session.buyHouseItem('shelf'), false, 'cannot afford shelf');
  session.addCoins(1200);
  assert.equal(session.buyHouseItem('shelf'), true);
  assert.equal(session.housePowerBonus, 12);
  session.refreshDailyChallenge('2026-12-05');
  assert.equal(
    session.markDailyClear(2),
    ECONOMY_WEIGHTS.coins.dailyCompletionBase + 12,
    'daily completion pays configured base plus house bonus',
  );
});

test('addTool grants tactical supplies and rotation emits newlyPowered deltas', () => {
  const session = new GameSession(defaultProgress(), () => {});
  const beforeDrill = session.progress.tools.drill;
  session.addTool('drill', 2);
  assert.equal(session.progress.tools.drill, beforeDrill + 2);

  let gotPowered = false;
  session.subscribe((change) => {
    if (change.type === 'rotate' && change.newlyPowered && change.newlyPowered.length > 0) {
      gotPowered = true;
    }
  });
  const level = session.level;
  for (let i = 0; i < level.tiles.length && !gotPowered; i++) {
    if (!isRotatable(level.tiles[i].kind)) continue;
    for (let r = 0; r < 4 && !gotPowered; r++) {
      session.rotate(i);
    }
  }
  assert.equal(gotPowered, true);
});

test('attic power station tracks sequential order, hourly rates (~1 shard/hr), 1-6 daily cap scaling and tool forging', () => {
  const session = new GameSession(defaultProgress(), () => {});
  const t0 = 1_700_000_000_000;
  assert.equal(nextCoreAtticItem(session.progress.house)?.id, 'feeder');

  // Every decoration 1..6 strictly increases daily power and shard caps
  let prevCoinsCap = 0;
  let prevShardsCap = 0;
  const built: string[] = [];
  for (const item of HOUSE_ITEMS) {
    built.push(item.id);
    const caps = houseDailyCaps(built);
    assert(caps.coinsCap > prevCoinsCap, `${item.id} raises daily coin cap`);
    assert(caps.shardsCap > prevShardsCap, `${item.id} raises daily shard cap`);
    prevCoinsCap = caps.coinsCap;
    prevShardsCap = caps.shardsCap;
  }
  assert.equal(prevCoinsCap, 370);
  assert.equal(prevShardsCap, 6);
  assert.equal(houseProductionRates(built).shardsPerHour, 1);

  session.addCoins(2500);
  assert.equal(session.buyHouseItem('feeder', t0), true);
  assert.equal(nextCoreAtticItem(session.progress.house)?.id, 'post');
  assert(session.progress.unlockedItems.includes('pose:wave'));

  assert.equal(session.buyHouseItem('post', t0), true);
  assert.equal(nextCoreAtticItem(session.progress.house)?.id, 'lamp');
  assert(session.progress.unlockedItems.includes('pose:salute'));

  const rates = houseProductionRates(session.progress.house);
  assert.equal(rates.coinsPerHour, 20);
  assert.equal(rates.shardsPerHour, 0.35);

  // Build remaining items to reach 1 shard/hr and daily cap 370 power / 6 shards
  for (const id of ['lamp', 'pinwheel', 'cushion', 'shelf']) {
    assert.equal(session.buyHouseItem(id, t0), true);
  }
  assert.equal(houseProductionRates(session.progress.house).coinsPerHour, 140);
  assert.equal(houseProductionRates(session.progress.house).shardsPerHour, 1);

  // Advance 3 hours on day 1 -> +370 coins (clamped to daily cap 370), +3 gearShards (no tool auto-forging)
  const toolsBefore = session.progress.tools.drill + session.progress.tools.patch + session.progress.tools.wrench;
  assert.equal(session.syncHouseProduction(t0 + 3 * 3_600_000, 1, '2026-12-01'), true);
  const collected = session.collectHouseOutput(t0 + 3 * 3_600_000, 1, '2026-12-01');
  assert(collected);
  assert.equal(collected.coins, 370);
  assert.equal(collected.shards, 3);
  const toolsAfter = session.progress.tools.drill + session.progress.tools.patch + session.progress.tools.wrench;
  assert.equal(toolsAfter, toolsBefore, 'attic shards feed gearShards without auto-forging tools');
  assert.equal(session.progress.gearShards, 3);

  // Same day advancing 1 more hour yields 0 additional coins (capped at 370), but up to 4 shards total
  assert.equal(session.syncHouseProduction(t0 + 4 * 3_600_000, 1, '2026-12-01'), true);
  assert.equal(session.progress.houseVaultCoins, 0);
  assert.equal(session.progress.houseVaultShards, 1);

  // New day resets daily caps and allows fresh coin output
  assert.equal(session.syncHouseProduction(t0 + 5 * 3_600_000, 1, '2026-12-02'), true);
  assert.equal(session.progress.houseDailyCoins, 140);
});

test('cat outfits purchase with power, swap cleanly and survive save serialization', () => {
  const session = new GameSession(defaultProgress(), () => {});
  assert.equal(session.progress.catOutfit, 'default');
  assert.equal(session.buyOrEquipOutfit('overalls'), false, 'insufficient power');

  session.addCoins(60);
  assert.equal(session.buyOrEquipOutfit('overalls'), true);
  assert.equal(session.progress.coins, 60 - ECONOMY_COSTS.outfits.overalls);
  assert.equal(session.progress.catOutfit, 'overalls');
  assert(session.progress.unlockedItems.includes('outfit:overalls'));

  // Swapping back to default is free, and re-equipping overalls doesn't re-charge
  assert.equal(session.buyOrEquipOutfit('default'), true);
  assert.equal(session.progress.catOutfit, 'default');
  assert.equal(session.buyOrEquipOutfit('overalls'), true);
  assert.equal(session.progress.coins, 60 - ECONOMY_COSTS.outfits.overalls);

  const restored = parseProgress(JSON.stringify(session.progress));
  assert.equal(restored.catOutfit, 'overalls');
  assert(restored.unlockedItems.includes('outfit:overalls'));
});

test('attic furniture grants readable in-level buffs and a third tool slot', () => {
  const none = houseBuffs([]);
  assert.deepEqual(none, {
    extraSteps: 0,
    extraTools: 0,
    powerPct: 0,
    shardOn3Star: false,
    obstacleReduction: 0,
    firstRotateFree: false,
    dailyThirdOrderShard: 0,
  });

  const feeder = houseBuffs(['feeder']);
  assert.equal(feeder.extraSteps, 1);
  assert.equal(houseBuffs(['post']).extraTools, 1);
  assert.equal(houseBuffs(['shelf']).powerPct, 15);
  assert.equal(houseBuffs(['pinwheel']).shardOn3Star, true);
  assert.equal(houseBuffs(['cushion']).obstacleReduction, 1);
  assert.equal(applyHousePowerBonus(100, ['shelf']), 115);
  assert.equal(applyHousePowerBonus(10, []), 10);

  const plain = new GameSession(defaultProgress(), () => {});
  assert.equal(plain.maxToolsPerLevel, 2);
  const furnished = new GameSession(defaultProgress(), () => {});
  furnished.addCoins(500);
  assert.equal(furnished.buyHouseItem('post'), true);
  assert.equal(furnished.maxToolsPerLevel, 3);
});

test('cat house expansion is a high-value repeated power sink that boosts production', () => {
  const session = new GameSession(defaultProgress(), () => {});
  const t0 = 1_700_000_000_000;
  const costs = [300, 600, 1000, 1500, 2500, 4000];
  session.addCoins(costs.reduce((sum, cost) => sum + cost, 0));
  for (const [index, cost] of costs.entries()) {
    assert.equal(session.houseExpansionCost, cost);
    assert.equal(session.buyHouseExpansion(t0), true);
    assert.equal(session.houseExpansionLevel, index + 1);
  }
  assert.equal(session.houseExpansionCost, null);
  assert.equal(session.buyHouseExpansion(t0), false);

  const production = new GameSession(defaultProgress(), () => {});
  production.addCoins(60 + 300);
  assert.equal(production.buyHouseItem('feeder', t0), true);
  assert.equal(production.buyHouseExpansion(t0), true);
  assert.equal(production.syncHouseProduction(t0 + 3_600_000, 1, '2026-12-03'), true);
  assert.equal(production.progress.houseVaultCoins, 8.8, '8 coins/hr * 1.10 expansion');

  const restored = parseProgress(JSON.stringify(production.progress));
  assert.equal(restored.houseExpansionLevel, 1);
});

test('cat-house prestige scales across 8 levels with +3% per level and caps cleanly at Lv.8', () => {
  const expectedCosts = [400, 460, 530, 610, 700, 800, 930, 1060];
  assert.equal(PRESTIGE.maxLevel, 8);
  assert.equal(expectedCosts.reduce((sum, c) => sum + c, 0), 5490);

  const session = new GameSession(defaultProgress(), () => {});
  const t0 = 1_700_000_000_000;
  session.addCoins(6000);
  for (let lvl = 0; lvl < PRESTIGE.maxLevel; lvl++) {
    assert.equal(prestigeCost(lvl), expectedCosts[lvl]);
    assert.equal(session.prestigeCost, expectedCosts[lvl]);
    const coinsBefore = session.progress.coins;
    assert.equal(session.buyPrestige(), true);
    assert.equal(session.prestigeLevel, lvl + 1);
    assert.equal(session.progress.coins, coinsBefore - expectedCosts[lvl]);
  }
  assert.equal(session.progress.coins, 6000 - 5490);
  assert.equal(prestigeCost(8), null);
  assert.equal(session.prestigeCost, null);
  assert.equal(session.buyPrestige(), false, 'cannot upgrade past Lv.8');

  const restoredMax = parseProgress(JSON.stringify(session.progress));
  assert.equal(restoredMax.prestigeLevel, 8);

  const production = new GameSession(defaultProgress(), () => {});
  production.addCoins(60 + 400);
  assert.equal(production.buyHouseItem('feeder', t0), true);
  assert.equal(production.buyPrestige(), true);
  assert.equal(production.syncHouseProduction(t0 + 3_600_000, 1, '2026-12-03'), true);
  assert.equal(production.progress.houseVaultCoins, 8.24, '8 coins/hr * 1.03 prestige');
});

test('dynamic weather resolves day/night/rain/snow, computes efficiency & terrain effects, and persists preset', () => {
  const winterNightSnow = new Date(2026, 11, 2, 22, 0, 0).getTime(); // Dec 2 night -> snow
  const winterNightRain = new Date(2026, 11, 3, 22, 0, 0).getTime(); // Dec 3 night -> daySlot % 3 === 0 -> rain
  const summerDay = new Date(2026, 6, 4, 14, 0, 0).getTime(); // Jul 4 afternoon -> day/clear

  assert.deepEqual(resolveWeather('auto', winterNightSnow), { preset: 'auto', timeOfDay: 'night', weather: 'snow' });
  assert.deepEqual(resolveWeather('auto', winterNightRain), { preset: 'auto', timeOfDay: 'night', weather: 'rain' });
  assert.deepEqual(resolveWeather('auto', summerDay), { preset: 'auto', timeOfDay: 'day', weather: 'clear' });
  assert.deepEqual(resolveWeather('rain', summerDay), { preset: 'rain', timeOfDay: 'night', weather: 'rain' });
  assert.deepEqual(resolveWeather('snow', summerDay), { preset: 'snow', timeOfDay: 'night', weather: 'snow' });

  // Cycle covers all presets cleanly
  let cur = cycleWeatherPreset('auto');
  const seen = new Set<string>([cur]);
  for (let i = 0; i < 4; i++) {
    cur = cycleWeatherPreset(cur);
    seen.add(cur);
  }
  assert.equal(seen.size, 5);
  assert.equal(cur, 'auto');

  const rainCold = computeWeatherEffects({ timeOfDay: 'night', weather: 'rain' }, false);
  const rainWarm = computeWeatherEffects({ timeOfDay: 'night', weather: 'rain' }, true);
  assert.equal(rainCold.pitDelta, 1);
  assert.equal(rainCold.toolSpeedScale, 1.28);
  assert(rainWarm.efficiencyMultiplier > rainCold.efficiencyMultiplier);
  assert(rainWarm.timeDeltaSec > rainCold.timeDeltaSec);

  const snowWarm = computeWeatherEffects({ timeOfDay: 'night', weather: 'snow' }, true);
  assert.equal(snowWarm.rockDelta, 1);
  assert.equal(snowWarm.lockedDelta, 1);
  assert.equal(snowWarm.efficiencyMultiplier, 1.35);
  assert(snowWarm.timeTickScale < 1);

  // Weather preset persists and scales attic production output within daily cap
  const session = new GameSession(defaultProgress(), () => {});
  const t0 = 1_700_000_000_000;
  session.addCoins(500);
  assert.equal(session.buyHouseItem('feeder', t0), true); // 8 coins/hr, daily cap 20
  session.setWeatherPreset('snow');
  assert.equal(session.progress.weatherPreset, 'snow');
  assert.equal(session.syncHouseProduction(t0 + 3_600_000, 1.35, '2026-12-03'), true); // 1 hr * 8 * 1.35 = 10.8 coins
  assert.equal(session.progress.houseVaultCoins, 10.8);
  assert.equal(session.syncHouseProduction(t0 + 4 * 3_600_000, 1.35, '2026-12-03'), true); // clamped at daily cap 20
  assert.equal(session.progress.houseVaultCoins, 20);

  const restored = parseProgress(JSON.stringify(session.progress));
  assert.equal(restored.weatherPreset, 'snow');

  // Weather backdrop mapping contract
  assert.equal(Object.keys(WEATHER_BACKDROP_MAP).length, 4);
  const daySpec = getWeatherBackdrop({ timeOfDay: 'day', weather: 'clear' });
  assert.equal(daySpec.particleMode, 'sunbeams');
  assert.equal(daySpec.lightning, false);
  assert.deepEqual(daySpec.matchedRegions, [1, 0]);
  assert.equal(daySpec.settlementDescKey, 'weatherSettleDay');

  const rainSpec = getWeatherBackdrop({ timeOfDay: 'night', weather: 'rain' });
  assert.equal(rainSpec.particleMode, 'rain');
  assert.equal(rainSpec.lightning, true);
  assert.deepEqual(rainSpec.matchedRegions, [2, 3]);
  assert.equal(rainSpec.settlementDescKey, 'weatherSettleRain');

  const snowSpec = getWeatherBackdrop({ timeOfDay: 'night', weather: 'snow' });
  assert.equal(snowSpec.particleMode, 'snow');
  assert.equal(snowSpec.lightning, false);
  assert.equal(snowSpec.settlementDescKey, 'weatherSettleSnow');

  const nightSpec = getWeatherBackdrop({ timeOfDay: 'night', weather: 'clear' });
  assert.equal(nightSpec.particleMode, 'stars');
  assert.equal(nightSpec.lightning, false);
  assert.equal(nightSpec.settlementDescKey, 'weatherSettleNight');
});

test('shard smelter forges outfits and accessories from collected gear shards and supports supply fallback', () => {
  const session = new GameSession(defaultProgress(), () => {});
  assert.equal(session.progress.gearShards, 0);
  assert.equal(session.forgeFromSmelter(), null, 'cannot forge with 0 shards');

  // Daily clear + daily box feed gearShards
  session.refreshDailyChallenge('2026-12-03');
  session.markDailyClear(2); // +1 gear shard
  session.refreshDailyBox('2026-12-03');
  session.openDailyBox(); // +2 gear shards
  assert.equal(session.progress.gearShards, 3);

  // Add 2 more shards -> 5 total; forge overalls (cost 5)
  session.addGearShards(2);
  assert.equal(session.progress.gearShards, 5);
  const forgedOutfit = session.forgeFromSmelter('outfit:overalls');
  assert(forgedOutfit);
  assert.equal(forgedOutfit.kind, 'outfit');
  assert.equal(forgedOutfit.itemId, 'overalls');
  assert.equal(session.progress.catOutfit, 'overalls');
  assert(session.progress.unlockedItems.includes('outfit:overalls'));
  assert.equal(session.progress.gearShards, 0);

  // Unlock all remaining cosmetics, then test supply pack fallback
  for (const r of session.getLockedSmelterRecipes()) {
    session.addGearShards(r.shardCost);
    const crafted = session.forgeFromSmelter(r.key);
    assert(crafted && crafted.key === r.key);
  }
  assert.equal(session.getLockedSmelterRecipes().length, 0);
  session.addGearShards(ECONOMY_WEIGHTS.coins.smelterFallbackShardCost);
  const toolsBefore = session.progress.tools.drill + session.progress.tools.patch + session.progress.tools.wrench;
  const coinsBefore = session.progress.coins;
  const supply = session.forgeFromSmelter();
  assert(supply);
  assert.equal(supply.kind, 'supply');
  assert.equal(session.progress.coins, coinsBefore + ECONOMY_WEIGHTS.coins.smelterFallbackCoins);
  assert.equal(session.progress.tools.drill + session.progress.tools.patch + session.progress.tools.wrench, toolsBefore + 1);
  assert.equal(session.progress.gearShards, 0);

  const restored = parseProgress(JSON.stringify({ ...session.progress, gearShards: 7 }));
  assert.equal(restored.gearShards, 7);
});

test('bulbs, poses and tools can all be purchased with power and persist cleanly', () => {
  const session = new GameSession(defaultProgress(), () => {});

  // Cannot buy without power
  assert.equal(session.buyOrEquipSkin('mint'), false);
  assert.equal(session.buyOrEquipPose('victory', 'salute'), false);
  assert.equal(session.buyTool('wrench'), false);

  // Grant 1000 power: buy mint bulb, salute pose, wrench, drill
  session.addCoins(1000);
  assert.equal(session.buyOrEquipSkin('mint'), true);
  assert.equal(session.progress.skin, 'mint');
  let expectedCoins = 1000 - ECONOMY_COSTS.bulbs.mint.costCoins;
  assert.equal(session.progress.coins, expectedCoins);
  assert(session.progress.unlockedItems.includes('skin:mint'));
  // Re-equipping is free
  assert.equal(session.buyOrEquipSkin('sunlight'), true);
  assert.equal(session.buyOrEquipSkin('mint'), true);
  assert.equal(session.progress.coins, expectedCoins);

  assert.equal(session.buyOrEquipPose('victory', 'salute'), true);
  assert.equal(session.progress.catVictoryPose, 'salute');
  expectedCoins -= ECONOMY_COSTS.poses.salute;
  assert.equal(session.progress.coins, expectedCoins);
  // Equipping already unlocked pose to fail slot is free
  assert.equal(session.buyOrEquipPose('fail', 'salute'), true);
  assert.equal(session.progress.catFailPose, 'salute');
  assert.equal(session.progress.coins, expectedCoins);

  const wrenchBefore = session.progress.tools.wrench;
  assert.equal(session.buyTool('wrench'), true);
  assert.equal(session.progress.tools.wrench, wrenchBefore + 1);
  expectedCoins -= ECONOMY_COSTS.tools.wrench;
  assert.equal(session.progress.coins, expectedCoins);

  const drillBefore = session.progress.tools.drill;
  assert.equal(session.buyTool('drill'), true);
  assert.equal(session.progress.tools.drill, drillBefore + 1);
  expectedCoins -= ECONOMY_COSTS.tools.drill;
  assert.equal(session.progress.coins, expectedCoins);

  const restored = parseProgress(JSON.stringify(session.progress));
  assert.equal(restored.skin, 'mint');
  assert.equal(restored.catVictoryPose, 'salute');
  assert.equal(restored.catFailPose, 'salute');
  assert(restored.unlockedItems.includes('skin:mint'));
  assert(restored.unlockedItems.includes('pose:salute'));
});

test('economy config enforces smooth exponential upgrade curves and bounded power/coin acquisition weights', () => {
  // Exponential curve monotonicity & accelerating marginal steps across all upgrade tracks
  const tracks: { name: string; costs: number[] }[] = [
    { name: 'house', costs: HOUSE_ITEMS.map((i) => i.cost) },
    { name: 'accessories', costs: CAT_ACCESSORIES.filter((i) => i.costCoins > 0).map((i) => i.costCoins) },
    { name: 'outfits', costs: CAT_OUTFITS.filter((i) => i.costCoins > 0).map((i) => i.costCoins) },
    { name: 'poses', costs: CAT_POSES.filter((i) => i.costCoins > 0).map((i) => i.costCoins) },
    { name: 'bulbs', costs: SKINS.filter((i) => i.costCoins > 0).map((i) => i.costCoins) },
  ];

  for (const track of tracks) {
    assert(track.costs.length >= 2, `${track.name} has multiple paid tiers`);
    let prevDelta = 0;
    for (let i = 1; i < track.costs.length; i++) {
      const ratio = track.costs[i] / track.costs[i - 1];
      const delta = track.costs[i] - track.costs[i - 1];
      assert(track.costs[i] > track.costs[i - 1], `${track.name} strictly increasing at tier ${i + 1}`);
      assert(ratio >= 1.65 && ratio <= 2.05, `${track.name} smooth exponential ratio (${ratio.toFixed(2)})`);
      assert(delta > prevDelta, `${track.name} marginal cost step accelerates smoothly`);
      prevDelta = delta;
    }
  }

  // Verify helper formula matches table values
  assert.equal(exponentialCost(0, 1.8, 0), 0);
  assert.deepEqual(
    buildExponentialCurve(ECONOMY_CONFIG.curves.house, 6),
    HOUSE_ITEMS.map((i) => i.cost),
  );

  // Explicit acquisition weights curb replay farming & balance passive vs active yields
  const replay = calculateCampaignStageReward(3, false, 0);
  const first3Star = calculateCampaignStageReward(3, true, 0);
  const dailyStage0 = calculateDailyStageReward(0, 0);
  const endlessStage0 = calculateEndlessStageReward(0, false, 0);
  assert(replay < first3Star, 'campaign replay yields strictly less than first clear');
  assert(dailyStage0 >= first3Star || ECONOMY_WEIGHTS.power.dailyStageWeight > ECONOMY_WEIGHTS.power.campaignFirstClearWeight);
  assert(endlessStage0 >= replay);
  assert(ECONOMY_WEIGHTS.coins.atticIdleWeight < ECONOMY_WEIGHTS.power.campaignFirstClearWeight);
  assert.equal(calculateCampaignStageReward(3, true, 50), calculateCampaignStageReward(3, true, 25), 'weather bonus weight is capped');
});

test('weekly attendance stamps once per day, rewards at five days, supports one make-up and resets next week', () => {
  const session = new GameSession(defaultProgress(), () => {});
  // Exclusive weekly outfit cannot be bought with coins before unlocking
  session.addCoins(500);
  assert.equal(session.buyOrEquipOutfit('engineer'), false);

  // One cleared stage is enough to stamp the day.
  assert.equal(session.refreshDailyChallenge('2026-12-01'), true);
  assert.equal(session.markDailyClear(0, '2026-12-01'), 0);
  assert.equal(session.progress.weeklyStreak, 1);
  assert.equal(session.progress.dailyStreak, 0, 'full completion is not required for a stamp');

  // Completing all three stages the same day must not stamp twice; it pays the
  // usual completion bonus.
  const fullBonus = session.markDailyClear(2, '2026-12-01');
  assert(fullBonus > 0);
  assert.equal(session.progress.weeklyStreak, 1);
  assert.equal(session.progress.dailyStreak, 1);

  for (let day = 2; day <= WEEKLY_ATTENDANCE_TARGET; day++) {
    const key = `2026-12-0${day}`;
    session.refreshDailyChallenge(key);
    session.markDailyClear(0, key);
    assert.equal(session.progress.weeklyStreak, day);
    if (day === WEEKLY_MID_MILESTONE_DAY) {
      assert.equal(session.progress.weeklyMidClaimed, true);
    }
  }

  assert.equal(session.progress.weeklyStreak, WEEKLY_ATTENDANCE_TARGET);
  assert.equal(session.canClaimWeeklyReward, true);
  assert.equal(session.canClaimWeeklyMakeup, false, 'no make-up needed once the target is reached');

  // Claim the five-day grand reward -> unlocks and equips rare 'engineer' outfit.
  const grand = session.claimWeeklyReward();
  assert(grand);
  assert.equal(grand.unlockedOutfitId, 'engineer');
  assert.equal(grand.power, ECONOMY_WEIGHTS.coins.weeklyGrandPower);
  assert.equal(grand.shards, ECONOMY_WEIGHTS.coins.weeklyGrandShards);
  assert.equal(session.progress.catOutfit, 'engineer');
  assert(session.progress.unlockedItems.includes('outfit:engineer'));
  assert.equal(session.progress.weeklyRewardClaimed, true);

  const restored = parseProgress(JSON.stringify(session.progress));
  assert.equal(restored.weeklyStreak, WEEKLY_ATTENDANCE_TARGET);
  assert.equal(restored.weeklyMidClaimed, true);
  assert.equal(restored.weeklyRewardClaimed, true);
  assert(restored.unlockedItems.includes('outfit:engineer'));

  // A new Monday resets the weekly bar; a missed day inside the week does not.
  assert.equal(session.refreshDailyChallenge('2026-12-07'), true);
  assert.equal(session.progress.weeklyStreak, 0);
  assert.equal(session.progress.weeklyRewardClaimed, false);
  assert.equal(session.progress.weeklyMidClaimed, false);
});

test('weekly make-up stamp fills one missed day and is consumed once per week', () => {
  const session = new GameSession(defaultProgress(), () => {});
  session.refreshDailyChallenge('2026-12-01');
  session.markDailyClear(0, '2026-12-01');
  session.refreshDailyChallenge('2026-12-02');
  session.markDailyClear(0, '2026-12-02');
  session.refreshDailyChallenge('2026-12-03'); // missed a stage today
  assert.equal(session.progress.weeklyStreak, 2, 'a missed day does not wipe the week');
  assert.equal(session.canClaimWeeklyMakeup, true);

  const makeup = session.claimWeeklyMakeup();
  assert.deepEqual(makeup, { streak: 3 });
  assert.equal(session.progress.weeklyMakeupUsed, true);
  assert.equal(session.canClaimWeeklyMakeup, false);
  assert.equal(session.claimWeeklyMakeup(), null);
  assert.equal(session.progress.weeklyMidClaimed, true, 'make-up can reach the day-3 milestone');
});

test('daily town requests rotate deterministically by day with 3 distinct neighbor telegrams across 3 districts and city electrification tracks progress', () => {
  assert(TOWN_REQUEST_POOL.length >= 6);
  const a1 = getDailyTownRequests('2026-12-05');
  const a2 = getDailyTownRequests('2026-12-05');
  assert.deepEqual(a1, a2, 'same day produces identical neighbor telegrams');
  assert.equal(new Set(a1.map((r) => r.id)).size, 3, 'all 3 daily neighbor requests are distinct');
  assert.equal(new Set(a1.map((r) => r.district)).size, 3, 'all 3 daily neighbor requests bind 3 distinct districts');
  for (const day of ['2026-12-06', '2026-07-04', '2027-01-01']) {
    const picked = getDailyTownRequests(day);
    assert.equal(new Set(picked.map((r) => r.district)).size, 3, `${day} covers 3 distinct districts`);
  }
  for (const req of a1) {
    assert(req.resident.length > 0 && req.title.length > 0 && req.telegram.length > 0 && req.thankYou.length > 0);
    assert(['street', 'campus', 'station', 'square'].includes(req.district));
  }

  const b = getDailyTownRequests('2026-12-06');
  assert.notDeepEqual(a1.map((r) => r.id), b.map((r) => r.id), 'different days rotate neighbor requests');

  assert.equal(calculateCityElectrificationPct(0, []), 0);
  assert(calculateCityElectrificationPct(0, [], 1) > 0, 'completing a daily order advances city electrification');
  assert.equal(calculateCityElectrificationPct(80, TECH_NODE_IDS), 100);

  // Town Order Log records completions per day+stage, deduplicates, summarizes residents, and persists cleanly
  const logSession = new GameSession(defaultProgress(), () => {});
  logSession.refreshDailyChallenge('2026-12-04');
  logSession.markDailyClear(0, '2026-12-04');
  logSession.refreshDailyChallenge('2026-12-05');
  logSession.markDailyClear(0, '2026-12-05');
  logSession.markDailyClear(2, '2026-12-05');
  logSession.recordTownOrderLog({
    day: '2026-12-05',
    stage: 0,
    requestId: a1[0].id,
    power: 42,
    shards: 0,
    weather: 'rain',
  });

  const summary = logSession.townOrderSummary;
  assert.equal(summary.totalOrders, 3, 'logs 1 order on 12-04 + 2 orders on 12-05 without duplicate for upserted entry');
  assert.equal(summary.totalResidents, TOWN_REQUEST_POOL.length);
  assert(summary.uniqueResidents >= 2);
  assert.equal(summary.recentEntries[0].day, '2026-12-05');
  assert.equal(summary.recentEntries[0].stage, 2);
  assert.equal(summary.recentEntries[1].power, 42);
  assert.equal(summary.recentEntries[1].weather, 'rain');

  const restored = parseProgress(JSON.stringify({
    ...logSession.progress,
    townOrderLog: [
      ...logSession.progress.townOrderLog,
      { day: 'bad-date', stage: 0, requestId: 'cafe-neon', power: 10, shards: 0, weather: 'clear' },
      { day: '2026-12-05', stage: 9, requestId: 'cafe-neon', power: 10, shards: 0, weather: 'clear' },
    ],
  }));
  assert.equal(restored.townOrderLog.length, 3, 'invalid log entries are filtered during save parsing');
  assert.equal(restored.townOrderLog[1].power, 42);
});

test('cat house tech tree defines numerical + rule buffs, prerequisite chain, and session integration', () => {
  assert.equal(CAT_HOUSE_TECH_TREE.length, 8);
  assert.deepEqual(computeTechTreeBuffs([]), {
    extraSteps: 0,
    extraTools: 0,
    powerPct: 0,
    shardOn3Star: false,
    obstacleReduction: 0,
    weatherShieldPct: 0,
    firstRotateFree: false,
    dailyThirdOrderShard: 0,
  });

  const allBuffs = computeTechTreeBuffs(TECH_NODE_IDS);
  assert.deepEqual(allBuffs, {
    extraSteps: 1,
    extraTools: 1,
    powerPct: 15,
    shardOn3Star: true,
    obstacleReduction: 1,
    weatherShieldPct: 10,
    firstRotateFree: true,
    dailyThirdOrderShard: 1,
  });

  const emptyTree = getCatHouseTechTree([]);
  assert.equal(emptyTree.find((n) => n.node.id === 'feeder')?.available, true);
  assert.equal(emptyTree.find((n) => n.node.id === 'post')?.prereqMet, false);
  assert.equal(emptyTree.find((n) => n.node.id === 'post')?.available, false);
  assert.equal(emptyTree.find((n) => n.node.id === 'shelf')?.available, true);
  assert.equal(emptyTree.find((n) => n.node.id === 'flywheel')?.available, true);
  assert.equal(emptyTree.find((n) => n.node.id === 'collector')?.available, true);

  const session = new GameSession(defaultProgress(), () => {});
  session.addCoins(5000);
  assert.equal(session.buyHouseItem('feeder'), true);
  assert.equal(session.techBuffs.extraSteps, 1);
  assert.equal(session.techTree.find((n) => n.node.id === 'post')?.available, true);
  assert.equal(session.buyHouseItem('lamp'), true);
  assert.equal(session.techBuffs.weatherShieldPct, 10);
  assert.equal(session.buyHouseItem('shelf'), true);
  assert.equal(session.techBuffs.powerPct, 15);
  assert.equal(applyHousePowerBonus(100, session.progress.house), 115);

  // Tech Tree progress, prerequisite enforcement via unlockTechNode, and stage modifier injection
  const gated = new GameSession(defaultProgress(), () => {});
  gated.addCoins(5000);
  assert.equal(gated.techProgress.unlockedCount, 0);
  assert.equal(gated.techProgress.totalCount, 8);
  assert.equal(gated.techProgress.completionRatio, 0);
  assert.equal(gated.techProgress.nextCoreNode?.node.id, 'feeder');
  assert.equal(canUnlockTechNode(gated.progress.house, 'post'), false);
  assert.equal(gated.unlockTechNode('post'), false, 'core node post requires feeder first');
  assert.equal(gated.unlockTechNode('lamp'), false, 'core node lamp requires post first');
  assert.equal(gated.unlockTechNode('shelf'), true, 'independent grid branch node unlocks anytime');
  assert.equal(gated.unlockTechNode('feeder'), true);
  assert.equal(canUnlockTechNode(gated.progress.house, 'post'), true);
  assert.equal(gated.unlockTechNode('post'), true);
  assert.equal(gated.techProgress.unlockedCount, 3);
  assert.equal(gated.techProgress.completionRatio, 3 / 8);
  assert.equal(gated.techProgress.nextCoreNode?.node.id, 'lamp');

  const mods = computeStageModifiers(
    { steps: 12, obstacles: 2, powerReward: 100, firstClear3Star: true },
    TECH_NODE_IDS,
  );
  assert.deepEqual(mods, {
    steps: 13,
    obstacles: 1,
    powerReward: 115,
    bonusShards: 1,
    extraTools: 1,
    weatherShieldPct: 10,
  });

  // weatherShieldPct alone shields rain/snow weather penalties cleanly
  const unshieldedRain = computeWeatherEffects({ timeOfDay: 'night', weather: 'rain' }, false, 0);
  const shieldedRain = computeWeatherEffects({ timeOfDay: 'night', weather: 'rain' }, false, 10);
  assert(shieldedRain.efficiencyMultiplier > unshieldedRain.efficiencyMultiplier);
  assert(shieldedRain.timeDeltaSec > unshieldedRain.timeDeltaSec);
});

test('daily 60s arena seeds are deterministic per day, cached safely, and lock official score once per day', () => {
  clearArenaLevelCache();
  const s1 = arenaSeedForDay('2026-12-05');
  const s2 = arenaSeedForDay('2026-12-05');
  const sNext = arenaSeedForDay('2026-12-06');
  assert.equal(s1, s2, 'same calendar day produces identical arena seed');
  assert.notEqual(s1, sNext, 'different calendar days produce different arena seeds');

  const lvlA = generateArenaLevel(s1);
  const lvlB = generateArenaLevel(s1);
  assert.equal(lvlA.size, 5);
  assert.equal(lvlA.id, lvlB.id);
  assert(evaluate(lvlA, referenceRotations(lvlA)).solved, 'arena level is solvable');
  assert.notEqual(lvlA, lvlB, 'cached arena generator returns cloned instances');
  const origInitial = lvlB.tiles[0]!.initial;
  lvlA.tiles[0]!.initial = (origInitial + 1) % 4;
  assert.equal(generateArenaLevel(s1).tiles[0]!.initial, origInitial);
  assert.deepEqual(generateArenaLevel(s1).goals, lvlB.goals);

  // Official score locks on first win of the day; practice wins do not overwrite
  const session = new GameSession(defaultProgress(), () => {});
  const first = session.recordArenaOfficialResult('2026-12-05', 18.4, 9, 8);
  assert.equal(first.recordedOfficial, true);
  assert.equal(first.rewardType, 'first');
  assert.equal(first.isNewRecord, false);
  assert.equal(session.progress.arenaDay, '2026-12-05');
  assert.equal(session.progress.arenaBestSeconds, 18.4);
  assert.equal(session.progress.arenaBestMoves, 9);
  assert.equal(session.progress.arenaBestPar, 8);

  const practice = session.recordArenaOfficialResult('2026-12-05', 12.1, 8, 8);
  assert.equal(practice.recordedOfficial, false, 'repeat clear same day does not overwrite official best');
  assert.equal(practice.isNewRecord, true);
  assert.equal(practice.recordDeltaSeconds, 6.3);
  assert.equal(practice.rewardType, 'record');
  assert.equal(practice.recordRewardsUsed, 1);
  assert.equal(session.progress.arenaBestSeconds, 18.4);
  assert.equal(session.progress.arenaBestMoves, 9);
  assert.equal(session.progress.arenaTopRecords.length, 2);
  assert.equal(session.progress.arenaTopRecords[0]!.seconds, 12.1);

  const slower = session.recordArenaOfficialResult('2026-12-05', 15.0, 9, 8);
  assert.equal(slower.isNewRecord, false);
  assert.equal(slower.rewardType, 'none');
  session.recordArenaOfficialResult('2026-12-05', 22.0, 11, 8);
  assert.equal(session.progress.arenaTopRecords.length, 3);
  assert.deepEqual(session.progress.arenaTopRecords.map((r) => r.seconds), [12.1, 15.0, 18.4]);

  // Additional record breaks respect daily cap (3/day)
  assert.equal(session.recordArenaOfficialResult('2026-12-05', 11.0, 8, 8).rewardType, 'record');
  assert.equal(session.recordArenaOfficialResult('2026-12-05', 10.0, 8, 8).rewardType, 'record');
  const capped = session.recordArenaOfficialResult('2026-12-05', 9.0, 8, 8);
  assert.equal(capped.isNewRecord, true);
  assert.equal(capped.rewardType, 'cap');
  assert.equal(session.progress.arenaRecordRewardCount, 3);

  // Next calendar day allows a new official result and resets daily record-break quota
  const nextDay = session.recordArenaOfficialResult('2026-12-06', 21.7, 10, 8);
  assert.equal(nextDay.recordedOfficial, true);
  assert.equal(nextDay.rewardType, 'first');
  assert.equal(nextDay.recordRewardsUsed, 0);
  assert.equal(session.progress.arenaDay, '2026-12-06');
  assert.equal(session.progress.arenaBestSeconds, 21.7);
  assert.equal(session.progress.arenaTopRecords.length, 1);
  assert.equal(session.recordArenaOfficialResult('2026-12-06', 19.5, 9, 8).rewardType, 'record');

  // parseProgress preserves and validates arena official, top3, and record reward count fields
  const parsed = parseProgress(JSON.stringify(session.progress));
  assert.equal(parsed.arenaDay, '2026-12-06');
  assert.equal(parsed.arenaBestSeconds, 21.7);
  assert.equal(parsed.arenaBestMoves, 10);
  assert.equal(parsed.arenaBestPar, 8);
  assert.equal(parsed.arenaTopRecords.length, 2);
  assert.equal(parsed.arenaTopRecords[0]!.seconds, 19.5);
  assert.equal(parsed.arenaRecordRewardCount, 1);
});

test('parseChallengeQuery extracts seed/seconds/moves from URL strings and WeChat query objects safely', () => {
  assert.deepEqual(
    parseChallengeQuery('?seed=123456&seconds=18.4&moves=9'),
    { seed: 123456, seconds: 18.4, moves: 9 },
  );
  assert.deepEqual(
    parseChallengeQuery({ seed: '987654', score: '24.5', moves: '12' }),
    { seed: 987654, seconds: 24.5, moves: 12 },
  );
  assert.deepEqual(
    parseChallengeQuery({ seed: '42' }),
    { seed: 42, seconds: null, moves: null },
  );
  assert.equal(parseChallengeQuery(''), null);
  assert.equal(parseChallengeQuery('?seconds=18.4'), null);
  assert.equal(parseChallengeQuery({ seed: 'abc' }), null);
  assert.equal(parseChallengeQuery({ seed: '0' }), null);
});

test('rule-changing tech nodes alter move cost and daily stage 3 shard payout', () => {
  let saved = '';
  const session = new GameSession(defaultProgress(), (next) => { saved = JSON.stringify(next); });
  session.addCoins(5000);
  assert.equal(session.unlockTechNode('flywheel'), true);
  assert.equal(session.unlockTechNode('collector'), true);
  assert.equal(session.techBuffs.firstRotateFree, true);
  assert.equal(session.techBuffs.dailyThirdOrderShard, 1);

  // Flywheel: first rotation costs 0 moves, subsequent rotations cost 1 move
  session.load(0);
  const rotatableCell = session.level.tiles.findIndex((t) => isRotatable(t.kind));
  assert(rotatableCell >= 0);
  assert.equal(session.firstRotateFreeUsed, false);
  assert.equal(session.rotate(rotatableCell), true);
  assert.equal(session.firstRotateFreeUsed, true);
  assert.equal(session.moves, 0, 'first rotation does not consume a move');

  assert.equal(session.rotate(rotatableCell), true);
  assert.equal(session.moves, 1, 'second rotation consumes 1 move');

  assert.equal(session.rotate(rotatableCell), true);
  assert.equal(session.moves, 2);

  // Resume preserves firstRotateFreeUsed flag cleanly
  const restored = new GameSession(parseProgress(saved), () => {});
  assert.equal(restored.firstRotateFreeUsed, true);
  restored.restart();
  assert.equal(restored.firstRotateFreeUsed, false, 'restart restores free first rotate for new attempt');

  // Collector: daily stage 3 pays +1 extra gear shard (1 base + 1 collector = 2)
  session.refreshDailyChallenge('2026-12-05');
  assert.equal(session.markDailyClear(0, '2026-12-05'), 0);
  assert.equal(session.markDailyClear(1, '2026-12-05'), 0);
  const shardsBefore = session.progress.gearShards;
  const bonus = session.markDailyClear(2, '2026-12-05');
  assert(bonus > 0);
  assert.equal(session.progress.gearShards - shardsBefore, 2, 'daily 3rd order awards base 1 + collector 1 gear shards');
});

test('first daily order provides gentle 4x4 starter experience with zero hazards and generous steps', () => {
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
  const game = new GameCore(adapter as never);
  game.ready = true;
  for (let i = 0; i < 5; i++) game.session.progress.stars[i] = 3;

  // Test across multiple calendar days including 2026-12-08 from screenshot
  for (const day of ['2026-12-01', '2026-12-05', '2026-12-08', '2026-12-10', '2026-12-25']) {
    (adapter as { getDayKey: () => string }).getDayKey = () => day;
    game.startRun('daily');
    assert.equal(game.session.mode, 'daily');
    assert.equal(game.session.level.size, 4, `${day} daily stage 0 is 4x4`);
    assert.equal(game.session.level.goals.length, 1, `${day} daily stage 0 has strictly 1 bulb`);
    assert.equal(game.runModifier, 'none', `${day} daily stage 0 has no tight/crowded modifier`);
    assert.equal(game.session.level.tiles.some((t) => t.kind === 'rock'), false, `${day} has no rocks`);
    assert.equal(game.session.level.tiles.some((t) => t.kind === 'pit'), false, `${day} has no pits`);
    assert.equal(game.session.level.tiles.some((t) => t.locked), false, `${day} has no locked wires`);
    assert.equal(game.session.level.tiles.some((t) => t.switchId !== undefined), false, `${day} has no switches`);
    assert(game.session.level.par <= 6, `${day} daily stage 0 par <= 6 (was ${game.session.level.par})`);
    assert(game.session.threeStarTarget <= 7, `${day} daily stage 0 threeStarTarget <= 7`);
    assert((game.session.stepLimit ?? 0) <= 18, `${day} daily stage 0 stepLimit <= 18 (was ${game.session.stepLimit})`);
    assert(
      (game.session.stepLimit ?? 0) >= game.session.level.reference + 4,
      `${day} has generous step allowance: limit=${game.session.stepLimit} ref=${game.session.level.reference}`,
    );
    game.openHome();
  }
});

test('parseChallengeQuery and arena challenge builders support multi-round return payloads without polluting round 1', () => {
  assert.deepEqual(
    parseChallengeQuery('?seed=555666&seconds=14.2&moves=8&round=3&prevSeconds=18.4&prevMoves=10'),
    { seed: 555666, seconds: 14.2, moves: 8, round: 3, prevSeconds: 18.4, prevMoves: 10 },
  );
  assert.deepEqual(
    parseChallengeQuery({ seed: '555666', seconds: '14.2', moves: '8', round: '1', prevSeconds: '0' }),
    { seed: 555666, seconds: 14.2, moves: 8 },
  );
  assert.deepEqual(
    parseChallengeQuery({ seed: '555666', seconds: '14.2', round: '150' }),
    { seed: 555666, seconds: 14.2, moves: null },
  );
  assert.deepEqual(
    parseChallengeQuery({ seed: '555666', seconds: '14.2', round: '99' }),
    { seed: 555666, seconds: 14.2, moves: null, round: 99 },
  );

  const r1Query = buildArenaChallengeQueryString({ seed: 12345, seconds: 18.4, moves: 9 });
  assert.equal(r1Query, 'seed=12345&score=18.4&moves=9');

  const r2Query = buildArenaChallengeQueryString({
    seed: 12345,
    seconds: 14.2,
    moves: 8,
    round: 2,
    friendSeconds: 18.4,
    friendMoves: 9,
    deltaSeconds: -4.2,
  });
  assert.equal(r2Query, 'seed=12345&score=14.2&moves=8&round=2&prevSeconds=18.4&prevMoves=9');

  const parsedR2 = parseChallengeQuery(`?${r2Query}`);
  assert.deepEqual(parsedR2, {
    seed: 12345,
    seconds: 14.2,
    moves: 8,
    round: 2,
    prevSeconds: 18.4,
    prevMoves: 9,
  });

  const replyTitle = buildArenaChallengeTitle({
    seed: 12345,
    seconds: 14.2,
    moves: 8,
    round: 2,
    friendSeconds: 18.4,
    deltaSeconds: -4.2,
  });
  assert(replyTitle.includes('反超你的 18.4 秒'));
  assert(replyTitle.includes('快 4.2 秒'));
});




