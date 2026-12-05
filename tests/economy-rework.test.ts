import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GameCore } from '../apps/web/src/GameCore';
import type { PlatformAdapter } from '../apps/web/src/PlatformAdapter';
import { LEVELS } from '../packages/core/src/campaign';
import { ECONOMY_COSTS, PRESTIGE, prestigeCost } from '../packages/core/src/economy';
import { evaluate, referenceRotations } from '../packages/core/src/rules';
import { defaultProgress, parseProgress } from '../packages/core/src/save';
import { GameSession } from '../packages/core/src/session';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

function makeTestCore(options: { rewarded?: boolean } = {}) {
  const store = new Map<string, string>();
  let clock = new Date(2026, 11, 3, 12, 0, 0).getTime();
  const adapter: PlatformAdapter = {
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
    rewardedAvailable: () => options.rewarded === true,
    showRewardedAd: async () => options.rewarded === true,
    showInterstitial: () => {},
    onShow: () => () => {},
    shareScoreCard: async () => false,
    shareChallenge: async () => false,
  };
  const game = new GameCore(adapter);
  game.ready = true;
  return { game, store, advanceClock: (ms: number) => { clock += ms; } };
}

test('prestige curve matches exact 8-level costs summing to 5490 and scales rewards & house yield +3%/level', () => {
  const expected = [400, 460, 530, 610, 700, 800, 930, 1060];
  assert.equal(PRESTIGE.maxLevel, 8);
  assert.equal(PRESTIGE.powerPctPerLevel, 3);
  assert.equal(PRESTIGE.housePctPerLevel, 3);
  assert.equal(expected.reduce((a, b) => a + b, 0), 5490);

  for (let i = 0; i < 8; i++) {
    assert.equal(prestigeCost(i), expected[i], `level ${i + 1} cost`);
  }
  assert.equal(prestigeCost(8), null);
  assert.equal(prestigeCost(20), null);

  // Stage reward multiplier & house hourly yield at max Lv.8 (+24%)
  const { game } = makeTestCore();
  const baseCoinsBefore = game.session.progress.coins;
  game.session.load(0);
  const level0 = game.session.level;
  const sol = referenceRotations(level0);
  for (let i = 0; i < level0.tiles.length; i++) {
    while (game.session.rotations[i] !== sol[i]) game.session.rotate(i);
  }
  assert.equal(evaluate(level0, game.session.rotations).solved, true);
  // Reset and compare campaign win reward at Lv.0 vs Lv.8
  const baseRewardEarned = game.session.progress.coins - baseCoinsBefore;
  assert(baseRewardEarned > 0);

  const maxCore = makeTestCore();
  maxCore.game.session.addCoins(5490);
  for (let i = 0; i < 8; i++) {
    assert.equal(maxCore.game.session.buyPrestige(), true);
  }
  assert.equal(maxCore.game.session.prestigeLevel, 8);
  assert.equal(maxCore.game.session.prestigeCost, null);
  assert.equal(maxCore.game.session.progress.coins, 0);

  maxCore.game.session.load(0);
  for (let i = 0; i < level0.tiles.length; i++) {
    while (maxCore.game.session.rotations[i] !== sol[i]) maxCore.game.session.rotate(i);
  }
  const maxRewardEarned = maxCore.game.session.progress.coins;
  assert.equal(maxRewardEarned, Math.round(baseRewardEarned * 1.24), 'Lv.8 prestige applies +24% stage power');

  // Cat house hourly rate and production scale +24% at Lv.8
  const t0 = 1_700_000_000_000;
  maxCore.game.session.addCoins(100);
  assert.equal(maxCore.game.session.buyHouseItem('feeder', t0), true); // 8/hr base
  assert.equal(maxCore.game.getAtticSummary().rates.coinsPerHour, 9.92, '8 * 1.24 = 9.92');
  maxCore.game.session.syncHouseProduction(t0 + 3_600_000, 1, '2026-12-03');
  assert.equal(maxCore.game.session.progress.houseVaultCoins, 9.92);
});

test('new saves omit deleted currencies and old saves migrate fragments/credits & clamp prestige > 8', () => {
  const fresh = defaultProgress();
  assert.equal('toolFragments' in fresh, false);
  assert.equal('hintFragments' in fresh, false);
  assert.equal('hintCredits' in fresh, false);

  const legacyRaw = JSON.stringify({
    version: 1,
    coins: 120,
    prestigeLevel: 15,
    toolFragments: 4, // 4 * 20 = 80
    hintFragments: 3, // 3 * 10 = 30
    hintCredits: 2,   // 2 * 30 = 60
    gearShards: 7,
  });
  const migrated = parseProgress(legacyRaw);
  assert.equal(migrated.coins, 120 + 80 + 30 + 60);
  assert.equal(migrated.prestigeLevel, 8, 'prestigeLevel > 8 clamps to 8 without deducting coins');
  assert.equal(migrated.gearShards, 7);
  assert.equal('toolFragments' in migrated, false);
  assert.equal('hintFragments' in migrated, false);
  assert.equal('hintCredits' in migrated, false);

  // Negative/invalid legacy fields are ignored and coin overflow clamps cleanly
  const edgeRaw = JSON.stringify({
    version: 1,
    coins: 9_999_950,
    prestigeLevel: 20,
    toolFragments: -5,
    hintFragments: 'bad',
    hintCredits: 10, // +300 -> clamps to 10_000_000
  });
  const edge = parseProgress(edgeRaw);
  assert.equal(edge.coins, 10_000_000);
  assert.equal(edge.prestigeLevel, 8);
  assert.equal('toolFragments' in edge, false);
  assert.equal('hintFragments' in edge, false);
  assert.equal('hintCredits' in edge, false);
});

test('tools buy only with coins, gearShards stays active, and 4th hint uses ad-only modal', async () => {
  const session = new GameSession(defaultProgress(), () => {});
  session.addCoins(260);
  assert.equal(session.buyTool('drill'), true);
  assert.equal(session.buyTool('patch'), true);
  assert.equal(session.buyTool('wrench'), true);
  assert.equal(session.progress.coins, 260 - ECONOMY_COSTS.tools.drill - ECONOMY_COSTS.tools.patch - ECONOMY_COSTS.tools.wrench);

  // Gear shards still forge cosmetics via smelter
  session.addGearShards(4);
  const forged = session.forgeFromSmelter('acc:goggles');
  assert(forged && forged.itemId === 'goggles');
  assert.equal(session.progress.gearShards, 0);

  // 3 free hints work; 4th opens hintAsk
  const { game } = makeTestCore({ rewarded: true });
  game.session.load(0);
  for (let i = 0; i < 3; i++) {
    game.requestHint();
    assert.equal(game.session.overlay, null);
    // Rotate any tile so hint resets and next hint has work/can apply cleanly
    game.session.hint = null;
  }
  assert.equal(game.hintFreeLeft, 0);
  game.requestHint();
  assert.equal(game.session.overlay, 'hintAsk');

  await game.watchHintAd();
  assert.equal(game.session.overlay, null);
  assert.equal(game.session.usedHint, true);
  assert.equal(game.hintFreeLeft, 0);

  // UI invariants: no coin hint button, ad button guarded by canAd, no deleted currencies rendered
  const renderer = read('apps/web/src/CanvasRenderer.ts');
  assert(!renderer.includes('hint-ask-coins'));
  assert(!renderer.includes('toolFragments'));
  assert(!renderer.includes('hintFragments'));
  assert(!renderer.includes('hintCredits'));
  assert(renderer.includes("core.t('hintAskQuota'"));
  assert(renderer.includes('if (canAd) {') && renderer.includes("id: 'hint-ask-ad'"));
});
