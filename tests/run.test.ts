import test from 'node:test';
import assert from 'node:assert/strict';
import { generateLevel } from '../packages/core/src/generate';
import { evaluate, isRotatable, referenceRotations } from '../packages/core/src/rules';
import { GameSession } from '../packages/core/src/session';
import { defaultProgress, parseProgress } from '../packages/core/src/save';
import { houseProductionRates, nextCoreAtticItem } from '../packages/core/src/house';
import { computeWeatherEffects, cycleWeatherPreset, resolveWeather } from '../packages/core/src/weather';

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
  assert.equal(session.markDailyClear(2), 20);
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
    assert.equal(session.history.length, 0);
    assert.equal(evaluate(session.level, session.rotations).solved, false);
  }
  void level;
});

test('daily chest grants once per day and feeds hint shards', () => {
  const session = new GameSession(defaultProgress(), () => {});
  assert.equal(session.refreshDailyBox('2026-12-02'), true);
  assert.equal(session.canOpenDailyBox, true);
  const reward = session.openDailyBox();
  assert(reward);
  assert(reward.power >= 30 && reward.power <= 50);
  assert.equal(session.progress.coins, reward.power);
  assert.equal(session.progress.dailyBoxOpened, 1);
  assert.equal(session.openDailyBox(), null, 'only one free chest per day');
  session.refreshDailyBox('2026-12-02');
  assert.equal(session.canOpenDailyBox, false, 'same day stays claimed');
  session.refreshDailyBox('2026-12-03');
  assert.equal(session.canOpenDailyBox, true, 'new day resets');
});

test('cat house items cost power, stack a daily bonus and reject duplicates', () => {
  const session = new GameSession(defaultProgress(), () => {});
  session.addCoins(200);
  assert.equal(session.buyHouseItem('post'), true);
  assert.equal(session.progress.coins, 140);
  assert.deepEqual(session.progress.house, ['post']);
  assert.equal(session.housePowerBonus, 2);
  assert.equal(session.buyHouseItem('post'), false, 'already built');
  assert.equal(session.buyHouseItem('shelf'), false, 'cannot afford 640');
  session.addCoins(1000);
  assert.equal(session.buyHouseItem('shelf'), true);
  assert.equal(session.housePowerBonus, 12);
  session.refreshDailyChallenge('2026-12-05');
  assert.equal(session.markDailyClear(2), 32, 'daily completion pays base 20 plus house bonus');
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

test('attic power station tracks sequential order, continuous yields and forges tool shards', () => {
  const session = new GameSession(defaultProgress(), () => {});
  const t0 = 1_700_000_000_000;
  assert.equal(nextCoreAtticItem(session.progress.house)?.id, 'feeder');

  session.addCoins(1000);
  assert.equal(session.buyHouseItem('feeder', t0), true);
  assert.equal(nextCoreAtticItem(session.progress.house)?.id, 'post');
  assert(session.progress.unlockedItems.includes('pose:wave'));

  assert.equal(session.buyHouseItem('post', t0), true);
  assert.equal(nextCoreAtticItem(session.progress.house)?.id, 'lamp');
  assert(session.progress.unlockedItems.includes('pose:salute'));

  const rates = houseProductionRates(session.progress.house);
  assert.equal(rates.coinsPerMin, 8);
  assert.equal(rates.shardsPerMin, 1);

  // Advance 3 minutes -> +24 coins, +3 shards -> forges 1 tactical tool
  const toolsBefore = session.progress.tools.drill + session.progress.tools.patch + session.progress.tools.wrench;
  assert.equal(session.syncHouseProduction(t0 + 180_000), true);
  const collected = session.collectHouseOutput(t0 + 180_000);
  assert(collected);
  assert.equal(collected.coins, 24);
  assert.equal(collected.shards, 3);
  assert.notEqual(collected.forgedTool, null);
  const toolsAfter = session.progress.tools.drill + session.progress.tools.patch + session.progress.tools.wrench;
  assert.equal(toolsAfter, toolsBefore + 1);
  assert.equal(session.progress.toolFragments, 0);
});

test('cat outfits purchase with power, swap cleanly and survive save serialization', () => {
  const session = new GameSession(defaultProgress(), () => {});
  assert.equal(session.progress.catOutfit, 'default');
  assert.equal(session.buyOrEquipOutfit('overalls'), false, 'insufficient power');

  session.addCoins(50);
  assert.equal(session.buyOrEquipOutfit('overalls'), true);
  assert.equal(session.progress.coins, 15);
  assert.equal(session.progress.catOutfit, 'overalls');
  assert(session.progress.unlockedItems.includes('outfit:overalls'));

  // Swapping back to default is free, and re-equipping overalls doesn't re-charge
  assert.equal(session.buyOrEquipOutfit('default'), true);
  assert.equal(session.progress.catOutfit, 'default');
  assert.equal(session.buyOrEquipOutfit('overalls'), true);
  assert.equal(session.progress.coins, 15);

  const restored = parseProgress(JSON.stringify(session.progress));
  assert.equal(restored.catOutfit, 'overalls');
  assert(restored.unlockedItems.includes('outfit:overalls'));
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

  // Weather preset persists and scales attic production output
  const session = new GameSession(defaultProgress(), () => {});
  const t0 = 1_700_000_000_000;
  session.addCoins(500);
  assert.equal(session.buyHouseItem('feeder', t0), true); // 6 coins/min
  session.setWeatherPreset('snow');
  assert.equal(session.progress.weatherPreset, 'snow');
  assert.equal(session.syncHouseProduction(t0 + 300_000, 1.35), true); // 5 min * 6 * 1.35 = 40.5 coins
  assert.equal(session.progress.houseVaultCoins, 40.5);

  const restored = parseProgress(JSON.stringify(session.progress));
  assert.equal(restored.weatherPreset, 'snow');
});
