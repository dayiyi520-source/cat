import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  RUN_UPGRADES, RUN_UPGRADE_LIMITS, applyRunUpgrade, createRunUpgradeState, maxedRunUpgrades, rollRunUpgrades,
} from '../packages/core/src/upgrades';
import { ECONOMY_COSTS, calculateEndlessStageReward } from '../packages/core/src/economy';
import { buildLevel } from '../packages/core/src/levels';
import { GameCore } from '../apps/web/src/GameCore';
import type { PlatformAdapter } from '../apps/web/src/PlatformAdapter';

function makeAdapter(rewardedOk: () => boolean, getNow: () => number = () => 1_700_000_000_000): PlatformAdapter {
  const store = new Map<string, string>();
  return {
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
    now: getNow,
    getDayKey: () => '2026-12-03',
    setTitle: () => {},
    setCursor: () => {},
    track: () => {},
    rewardedAvailable: rewardedOk,
    showRewardedAd: async () => rewardedOk(),
    onShow: () => () => {},
    shareScoreCard: async () => false,
    shareChallenge: async () => false,
  };
}

test('endless upgrade roll offers three distinct choices and can avoid ids', () => {
  const roll = rollRunUpgrades(3, [], () => 0.1);
  assert.equal(roll.length, 3);
  assert.equal(new Set(roll).size, 3);

  const avoided = rollRunUpgrades(3, roll, () => 0.3);
  assert.equal(avoided.some((id) => roll.includes(id)), false);
});

test('endless numeric and synergy upgrades update state cleanly', () => {
  let state = createRunUpgradeState();
  for (let i = 0; i < 20; i++) state = applyRunUpgrade(state, 'steps');
  assert.equal(state.stepBonus, RUN_UPGRADE_LIMITS.stepBonus);

  for (let i = 0; i < 20; i++) state = applyRunUpgrade(state, 'time');
  assert.equal(state.timeBonus, RUN_UPGRADE_LIMITS.timeBonus);

  for (let i = 0; i < 20; i++) state = applyRunUpgrade(state, 'power');
  assert.equal(state.powerPct, RUN_UPGRADE_LIMITS.powerPct);

  for (let i = 0; i < 20; i++) state = applyRunUpgrade(state, 'shield');
  assert.equal(state.shields, RUN_UPGRADE_LIMITS.shields);

  state = applyRunUpgrade(state, 'bulbStep');
  state = applyRunUpgrade(state, 'noHintPower');
  assert.equal(state.bulbStep, true);
  assert.equal(state.noHintPower, true);
  assert.equal(state.picks.length, 82);
});

test('tool prices are rebalanced against early stage income', () => {
  assert.equal(ECONOMY_COSTS.tools.drill, 80);
  assert.equal(ECONOMY_COSTS.tools.patch, 80);
  assert.equal(ECONOMY_COSTS.tools.wrench, 100);
});

test('bulbStep refunds +1 step per newly lit bulb (max 2/stage, saves on last step) and resets next stage', () => {
  const level = buildLevel({
    id: 0,
    name: '返步测试',
    region: 1,
    size: 4,
    routes: [[[0, 2], [3, 2], [3, 0]], [[1, 2], [1, 1]], [[2, 2], [2, 1]]],
    obstacles: [],
  });
  const game = new GameCore(makeAdapter(() => false));
  game.ready = true;
  game.startRun('endless');
  game.runUpgradeState = applyRunUpgrade(createRunUpgradeState(), 'bulbStep');

  // Set up stage where only [1,2], [2,2], and [3,2] are rotated off by 1 click, with 3 bulbs total and only 1 step!
  const solved = level.tiles.map((t) => t.solution);
  level.tiles.forEach((tile, idx) => {
    tile.initial = solved[idx];
  });
  const c1 = 2 * 4 + 1;
  const c2 = 2 * 4 + 2;
  const c3 = 2 * 4 + 3;
  // Rotate [3,2] off -> blocks c3's bulb AND c2? Let's break [1,2], [2,2], [3,2] individually cleanly:
  // Actually let's set [1,2], [2,2], [3,2] each 1 click behind solution (on c1, it feeds both c2 and c3 unless c1 stays open East)
  // Better: break [1,1] bulb branch (no, bulbs don't rotate); make [1,2] straight? No, [1,2] is tee!
  // Let's keep [1,2] & [2,2] solved? No, if [1,2] is T (N,E,W) = solution, rotating 1 step breaks N AND W/E.
  // Use a 5x5 board with 3 separate 1-turn branches off a solved trunk, each 1 click from lighting its bulb!
  const bLevel = buildLevel({
    id: 1,
    name: '三灯返步',
    region: 1,
    size: 5,
    routes: [
      [[0, 3], [4, 3], [4, 1]],
      [[1, 3], [1, 2], [0, 2], [0, 1]],
      [[2, 3], [2, 2], [2, 0]],
      [[3, 3], [3, 1]],
    ],
    obstacles: [],
  });
  // Solve trunk [1,3], [2,3], [3,3], [4,3], [4,2]; break leaves [1,2], [2,1], [3,2] by 1 turn!
  const bSolved = bLevel.tiles.map((t) => t.solution);
  bLevel.tiles.forEach((t, i) => { t.initial = bSolved[i]; });
  const leaf1 = 2 * 5 + 1; // straight/elbow before bulb (0,1)? wait (1,3)->(1,2)->(0,2)->(0,1)
  const leaf2 = 1 * 5 + 2; // straight between (2,2) and (2,0)
  const leaf3 = 2 * 5 + 3; // straight between (3,3) and (3,1)
  bLevel.tiles[leaf1].initial = (bSolved[leaf1] + 3) % 4;
  bLevel.tiles[leaf2].initial = (bSolved[leaf2] + 3) % 4;
  bLevel.tiles[leaf3].initial = (bSolved[leaf3] + 3) % 4;

  // Start with steps = 1: first click spends move 1/1 AND lights bulb 1 -> refunds +1 so steps becomes 2 and player survives!
  game.session.startRun('endless', bLevel, { steps: 1, time: null });
  game.tapTile(leaf1);
  assert.equal(game.session.phase, 'playing', 'bulbStep refund prevents losing on step 1/1');
  assert.equal(game.session.run?.steps, 2);

  // Second click lights bulb 2 -> refunds +1 (now at max 2/stage), steps = 3
  game.tapTile(leaf2);
  assert.equal(game.session.phase, 'playing');
  assert.equal(game.session.run?.steps, 3);
  assert.equal(game.bulbStepRefundedThisStage, 2);

  // Completing stage 0 and entering next stage resets per-stage refund counter
  game.tapTile(leaf3);
  assert.equal(game.session.phase, 'won');
  game.session.nextRunStage(bLevel, { steps: 4 });
  assert.equal(game.bulbStepRefundedThisStage, 0);
});

test('noHintPower grants +30% power only when winning without hints', () => {
  const level = buildLevel({
    id: 0,
    name: '无提示增伤测试',
    region: 1,
    size: 4,
    routes: [[[0, 2], [3, 2], [3, 0]]],
    obstacles: [],
  });
  const game = new GameCore(makeAdapter(() => false));
  game.ready = true;
  game.startRun('endless');
  game.runUpgradeState = applyRunUpgrade(createRunUpgradeState(), 'noHintPower');
  game.runModifier = 'none';

  // Win without hint -> +30% power
  const solved = level.tiles.map((t) => t.solution);
  level.tiles.forEach((t, i) => { t.initial = solved[i]; });
  const pivot = 2 * 4 + 3;
  level.tiles[pivot].initial = (solved[pivot] + 3) % 4;
  game.session.startRun('endless', level, { steps: 10, time: null });
  game.tapTile(pivot);
  assert.equal(game.session.phase, 'won');
  const baseReward = calculateEndlessStageReward(0, false, game.getWeatherEffects().powerBonusPct);
  assert.equal(game.runCoinsEarned, Math.round(baseReward * 1.3));

  // Win WITH hint used -> no +30% bonus
  game.session.startRun('endless', level, { steps: 10, time: null });
  game.requestHint();
  assert.equal(game.session.usedHint, true);
  game.tapTile(pivot);
  assert.equal(game.session.phase, 'won');
  assert.equal(game.runCoinsEarned, baseReward);
});

test('upgrade ad reroll is available once per run when rewarded ad ready and hidden otherwise', async () => {
  const rendererSrc = readFileSync(new URL('../apps/web/src/CanvasRenderer.ts', import.meta.url), 'utf8');
  assert(rendererSrc.includes('core.canRerollRunUpgrade()') && rendererSrc.includes("id: 'upgrade-reroll'"));

  // Ad unavailable -> hidden
  const noAdGame = new GameCore(makeAdapter(() => false));
  noAdGame.ready = true;
  noAdGame.startRun('endless');
  noAdGame.session.run!.stage = 2;
  noAdGame.advanceRunStage();
  assert.equal(noAdGame.session.overlay, 'upgrade');
  assert.equal(noAdGame.canRerollRunUpgrade(), false);
  assert.equal(await noAdGame.rerollRunUpgrades(), false);

  // Ad available -> allowed once per run, yields 3 fresh choices, then disables
  let now = 1_700_000_000_000;
  const adGame = new GameCore(makeAdapter(() => true, () => now));
  adGame.ready = true;
  adGame.startRun('endless');
  adGame.session.run!.stage = 2;
  adGame.advanceRunStage();
  assert.equal(adGame.session.overlay, 'upgrade');
  const firstChoices = [...adGame.upgradeChoices];
  assert.equal(firstChoices.length, 3);
  assert.equal(adGame.canRerollRunUpgrade(), true);

  assert.equal(await adGame.rerollRunUpgrades(), true);
  assert.equal(adGame.upgradeChoices.length, 3);
  assert.equal(adGame.upgradeChoices.some((id) => firstChoices.includes(id)), false, 'reroll supplies fresh distinct choices');
  assert.equal(adGame.canRerollRunUpgrade(), false, 'cannot reroll twice in the same run');
  assert.equal(await adGame.rerollRunUpgrades(), false);

  // Starting a fresh run (after ad cooldown) restores reroll availability
  now += 60_000;
  adGame.startRun('endless');
  adGame.session.run!.stage = 2;
  adGame.advanceRunStage();
  assert.equal(adGame.canRerollRunUpgrade(), true);
});

test('levels and speedrun races have zero tool drops and upgrade pool excludes tool', () => {
  // 1. RUN_UPGRADES pool excludes any tool drop upgrade
  assert.equal(RUN_UPGRADES.some((u) => u.id === 'tool'), false, 'RUN_UPGRADES does not offer tool drops');

  // 2. Endless mode stage completion (streak % 3 === 0 and tactical modifier) never drops tools
  const game = new GameCore(makeAdapter(() => false));
  game.ready = true;
  const initialTools = { ...game.session.progress.tools };

  game.startRun('endless');
  game.session.run!.streak = 3;
  game.runModifier = 'tactical';
  // Simulate level win
  game.session.phase = 'playing';
  (game.session as any).emit({ type: 'win', newlyLit: [] });
  assert.equal(game.runToolEarned, null, 'no tool awarded on endless win');
  assert.deepEqual(game.session.progress.tools, initialTools, 'player tools count unchanged');

  // 3. Campaign level completion never awards tools
  game.loadLevel(0);
  (game.session as any).emit({ type: 'win', newlyLit: [] });
  assert.equal(game.runToolEarned, null, 'no tool awarded on campaign win');
  assert.deepEqual(game.session.progress.tools, initialTools, 'campaign win leaves tool count unchanged');
});

test('maxedRunUpgrades filters capped upgrades, hint grants +12 coins, and Endless larger grids receive time grace', () => {
  let state = createRunUpgradeState();
  for (let i = 0; i < 4; i++) state = applyRunUpgrade(state, 'steps'); // stepBonus = 12 (max)
  for (let i = 0; i < 5; i++) state = applyRunUpgrade(state, 'time'); // timeBonus = 30 (max)
  for (let i = 0; i < 4; i++) state = applyRunUpgrade(state, 'power'); // powerPct = 60 (max)
  for (let i = 0; i < 2; i++) state = applyRunUpgrade(state, 'shield'); // shields = 2 (max)
  state = applyRunUpgrade(state, 'bulbStep');
  state = applyRunUpgrade(state, 'noHintPower');

  const maxed = maxedRunUpgrades(state);
  assert.deepEqual(new Set(maxed), new Set(['steps', 'time', 'power', 'shield', 'bulbStep', 'noHintPower']));

  const game = new GameCore(makeAdapter(() => false));
  game.ready = true;
  game.startRun('endless');
  game.runUpgradeState = { ...state };
  game.session.run!.stage = 2;
  game.advanceRunStage();
  assert.equal(game.session.overlay, 'upgrade');
  let partial = createRunUpgradeState();
  for (let i = 0; i < 4; i++) partial = applyRunUpgrade(partial, 'steps');
  for (let i = 0; i < 5; i++) partial = applyRunUpgrade(partial, 'time');
  for (let i = 0; i < 4; i++) partial = applyRunUpgrade(partial, 'power');
  // Remaining unmaxed: shield, hint, bulbStep, noHintPower (4 options >= 3)
  game.runUpgradeState = partial;
  game.runUpgradeRerollUsed = false;
  (game as any).openRunUpgrade();
  assert.equal(game.upgradeChoices.length, 3);
  for (const id of game.upgradeChoices) {
    assert.equal(['steps', 'time', 'power'].includes(id), false, `openRunUpgrade avoids capped ${id}`);
  }

  // Choosing hint grants +1 daily hint AND +12 coins
  const hintsBefore = game.session.progress.dailyHints;
  const coinsBefore = game.session.progress.coins;
  game.upgradeChoices = ['hint', 'shield', 'bulbStep'];
  game.chooseRunUpgrade('hint');
  assert.equal(game.session.progress.dailyHints, hintsBefore + 1);
  assert.equal(game.session.progress.coins, coinsBefore + 12);

  // Choosing a capped stat upgrade defends via +15 fallback coins
  game.runUpgradeState = { ...state };
  game.upgradeChoices = ['steps', 'time', 'power'];
  const coinsPreCap = game.session.progress.coins;
  game.chooseRunUpgrade('steps');
  assert.equal(game.session.progress.coins, coinsPreCap + 15);
  assert.equal(game.toastText, game.t('upgradeFallbackCoins', { count: 15 }));

  // Larger Endless grids (stage 8, stage 12) receive sizeGrace time
  game.session.progress.weatherPreset = 'day';
  const plan8 = (game as any).stagePlan('endless', 8);
  const plan12 = (game as any).stagePlan('endless', 12);
  assert(plan8.time !== null && plan8.time >= 38, `stage 8 timed/tactical plan preserves generous clock (${plan8.time}s)`);
  assert(plan12.time !== null && plan12.time >= 36, `stage 12 preserves generous clock on larger board (${plan12.time}s)`);
});


