import test from 'node:test';
import assert from 'node:assert/strict';
import { GameCore } from '../apps/web/src/GameCore';
import type { PlatformAdapter } from '../apps/web/src/PlatformAdapter';
import { AD_CONFIG } from '../packages/core/src/ads';
import { LEVELS } from '../packages/core/src/campaign';
import { TUTORIAL_FLAGS } from '../packages/core/src/save';
import { createRunUpgradeState } from '../packages/core/src/upgrades';

function makeCore(options: { rewarded?: boolean } = {}) {
  const store = new Map<string, string>();
  const events: { event: string; data: Record<string, string | number | boolean> }[] = [];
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
    track: (event, data = {}) => events.push({ event, data }),
    rewardedAvailable: () => options.rewarded === true,
    showRewardedAd: async () => options.rewarded === true,
    onShow: () => () => {},
    shareScoreCard: async () => false,
    shareChallenge: async () => false,
  };
  const game = new GameCore(adapter);
  game.ready = true;
  game.session.progress.unlocked = LEVELS.length;
  return { game, events, advanceClock: (ms: number) => { clock += ms; }, now: () => clock };
}

test('first launch walks through three onboarding pages and starts level one', () => {
  const { game } = makeCore();
  assert.equal(game.session.overlay, 'intro');
  assert.equal(game.introPage, 0);
  game.advanceIntro();
  assert.equal(game.introPage, 1);
  game.advanceIntro();
  assert.equal(game.introPage, 2);
  game.advanceIntro();
  assert.equal(game.session.overlay, null);
  assert.equal(game.session.screen, 'game');
  assert.equal(game.session.levelIndex, 0);
  assert.equal(game.session.progress.onboarded, true);
});

test('first level coach mark clears on the first rotate and persists its flag', () => {
  const { game } = makeCore();
  game.loadLevel(0);
  assert.notEqual(game.coachCell, null);
  assert(game.coachTtl > 0);

  const cell = game.coachCell!;
  game.session.rotate(cell);
  assert.equal(game.coachCell, null);
  assert.equal(game.coachTtl, 0);
  assert.equal(game.session.progress.tutorialFlags & TUTORIAL_FLAGS.rotate, TUTORIAL_FLAGS.rotate);
});

test('progress book lists goals and claims them through GameCore', () => {
  const { game } = makeCore();
  game.session.progress.stars[0] = 3;
  game.session.progress.stars[1] = 3;
  game.session.progress.stars[2] = 3;
  game.openProgress('quests');
  assert.equal(game.session.overlay, 'progress');
  assert.equal(game.progressTab, 'quests');
  const rows = game.getGoalRows('quests');
  assert.equal(rows[0].complete, true);
  assert.equal(rows[1].locked, true, 'day-2 quest is locked on install day');
  const coins = game.session.progress.coins;
  assert.equal(game.claimGoal('quests', 'q_first'), true);
  assert.equal(game.session.progress.coins, coins + 30);
  assert.equal(game.claimGoal('quests', 'q_first'), false);
  assert(game.getGoalRows('quests')[0].claimed);
  assert.equal(game.getCollectionGroups().length, 5);
});

test('local dashboard counters follow level and hint events', () => {
  const { game } = makeCore();
  game.loadLevel(0);
  assert(game.session.progress.statOpens >= 1);
  assert.equal(game.session.progress.statLevelStarts, 1);
  game.session.progress.dailyHints = 3;
  game.requestHint();
  assert.equal(game.session.progress.statHintUses, 1);
  game.toggleDashboard();
  assert.equal(game.dashboardVisible, true);
  game.toggleDashboard();
  assert.equal(game.dashboardVisible, false);
});

test('every third endless clear opens a three-choice upgrade and advances after picking', () => {
  const { game } = makeCore();
  game.session.startRun('endless', LEVELS[0], { steps: 10, time: null });
  game.session.run!.stage = 2;
  game.session.phase = 'won';

  game.advanceRunStage();
  assert.equal(game.session.overlay, 'upgrade');
  assert.equal(game.getRunUpgradeChoices().length, 3);

  const picked = game.getRunUpgradeChoices()[0];
  game.chooseRunUpgrade(picked.id);
  assert.equal(game.session.overlay, null);
  assert.equal(game.session.run?.stage, 3);
  assert.equal(game.runUpgradeState.picks.at(-1), picked.id);
});

test('cat-paw shield revives for free before asking for an ad or Power', async () => {
  const { game } = makeCore();
  game.session.startRun('endless', LEVELS[0], { steps: 4, time: null });
  game.runUpgradeState = { ...createRunUpgradeState(), shields: 1 };
  game.session.fail('steps');
  const coins = game.session.progress.coins;
  assert.equal(game.reviveLabel('run'), game.t('upgradeShieldReady'));

  await game.reviveRun();
  assert.equal(game.session.phase, 'playing');
  assert.equal(game.runUpgradeState.shields, 0);
  assert.equal(game.session.progress.coins, coins);
});

test('locked home furniture does not open the workshop', () => {
  const { game } = makeCore();
  game.interactFurniture('lamp');
  assert.notEqual(game.session.overlay, 'skins');
  assert.equal(game.toastText, game.t('atticLockedHint'));
});

test('settings modal toggles sound and reduced motion', () => {
  const { game, events } = makeCore();
  game.openSettings();
  assert.equal(game.session.overlay, 'settings');

  game.toggleMuted();
  assert.equal(game.session.progress.muted, true);
  game.toggleReducedMotion();
  assert.equal(game.session.progress.reducedMotion, true);
  assert(events.filter((e) => e.event === 'settings_change').length >= 2);
});

test('share result uses the platform share sheet and reports failure gracefully', async () => {
  const { game } = makeCore();
  game.session.load(0);
  await game.shareResult();
  assert.equal(game.toastText, game.t('shareUnavailable'));

  game.session.progress.unlocked = 80;
  game.session.load(20); // a longer level for the card copy
  await game.shareResult();
  assert.equal(game.toastText, game.t('shareUnavailable'));
});

test('hint quota keeps a coin fallback so campaign hints do not depend on ads', async () => {
  const { game } = makeCore({ rewarded: false });
  game.session.load(0);
  game.session.progress.dailyHints = 0;
  game.session.addCoins(20);
  const before = game.session.progress.coins;

  assert.equal(game.canWatchRewarded(), false);
  assert.equal(game.canBuyHintWithCoins(), true);

  game.requestHint();
  assert.equal(game.session.overlay, 'hintAsk');
  assert.equal(game.session.usedHint, false, 'no hint was applied when free quota exhausted');

  await game.watchHintAd();
  assert.equal(game.session.overlay, 'hintAsk');
  assert.equal(game.session.usedHint, false);
  assert.equal(game.toastText, game.t('adUnavailable'));

  game.buyHintWithCoins();
  assert.equal(game.session.overlay, null);
  assert.equal(game.session.usedHint, true);
  assert.equal(game.session.progress.coins, before - 20);
});

test('double reward requires rewarded ad (never spends coins at a loss) and doubles when ad is watched', async () => {
  const noAd = makeCore({ rewarded: false });
  noAd.game.session.addCoins(100);
  noAd.game.runCoinsEarned = 10;
  noAd.game.doubleClaimed = false;
  assert.equal(noAd.game.canWatchDoubleCoins(), false);

  await noAd.game.claimDoubleCoins();
  assert.equal(noAd.game.doubleClaimed, false);
  assert.equal(noAd.game.session.progress.coins, 100);
  assert.equal(noAd.game.runCoinsEarned, 10);
  assert.equal(noAd.game.toastText, noAd.game.t('adUnavailable'));
  assert.equal(noAd.events.some((e) => e.event === 'coin_spend'), false);

  const withAd = makeCore({ rewarded: true });
  withAd.game.session.addCoins(100);
  withAd.game.runCoinsEarned = 10;
  withAd.game.doubleClaimed = false;
  assert.equal(withAd.game.canWatchDoubleCoins(), true);
  assert.equal(withAd.game.doubleClaimLabel(), withAd.game.t('doubleAdBtn'));

  await withAd.game.claimDoubleCoins();
  assert.equal(withAd.game.doubleClaimed, true);
  assert.equal(withAd.game.canWatchDoubleCoins(), false);
  assert.equal(withAd.game.session.progress.coins, 110);
  assert.equal(withAd.game.runCoinsEarned, 20);
  assert(withAd.events.some((e) => e.event === 'coin_gain' && e.data.source === 'double' && e.data.amount === 10));
});

test('revive in a run costs Power when ads are unavailable', async () => {
  const { game } = makeCore();
  game.session.startRun('endless', LEVELS[0], { steps: 2, time: null });
  game.session.addCoins(100);
  game.session.fail('steps');
  assert.equal(game.session.phase, 'lost');

  await game.reviveSteps();
  assert.equal(game.session.phase, 'playing');
  assert.equal(game.session.progress.coins, 100 - AD_CONFIG.reviveCoinCost);
  assert.equal(game.runFreeReviveUsed, true);

  // A second revive is still possible but always paid.
  game.session.fail('steps');
  await game.reviveSteps();
  assert.equal(game.session.progress.coins, 100 - AD_CONFIG.reviveCoinCost * 2);
});

test('rewarded path grants +1 hint, records the request/result, and applies the hint', async () => {
  const { game, events } = makeCore({ rewarded: true });
  game.session.load(0);
  game.session.progress.dailyHints = 0;
  game.requestHint();
  assert.equal(game.session.overlay, 'hintAsk');

  await game.watchHintAd();
  assert(events.some((e) => e.event === 'ad_request' && e.data.reason === 'hint'));
  assert(events.some((e) => e.event === 'ad_result' && e.data.ok === true));
  assert.equal(AD_CONFIG.hintAdReward, 1);
  assert.equal(game.session.progress.adRewarded, 1);
  assert.equal(game.session.usedHint, true);
  assert.equal(game.session.progress.dailyHints, 0, 'the granted hint was immediately applied');
});

test('attic double harvest opens choice modal when rewarded ad is ready and doubles vault rewards', async () => {
  const { game, events, advanceClock, now } = makeCore({ rewarded: true });
  game.session.addCoins(500);
  assert.equal(game.session.buyHouseItem('feeder', now()), true);
  assert.equal(game.session.buyHouseItem('post', now()), true);
  advanceClock(3 * 3_600_000);
  assert.equal(game.session.syncHouseProduction(now(), 1, '2026-12-03'), true);

  const summary = game.getAtticSummary();
  assert(summary.vaultCoins > 0 && summary.vaultShards > 0);
  const coinsBefore = game.session.progress.coins;
  const shardsBefore = game.session.progress.gearShards;

  game.requestHouseCollect('coins');
  assert.equal(game.session.overlay, 'atticCollect');
  assert.equal(game.pendingAtticCollectTarget, 'all');

  assert.equal(await game.confirmAtticCollectDouble(), true);
  assert.equal(game.session.overlay, null);
  assert.equal(game.session.progress.coins, coinsBefore + summary.vaultCoins * 2);
  assert.equal(game.session.progress.gearShards, shardsBefore + summary.vaultShards * 2);
  assert.equal(game.getAtticSummary().vaultCoins, 0);
  assert.equal(game.getAtticSummary().vaultShards, 0);
  assert.equal(game.session.progress.adAtticDouble, 1);
  assert(events.some((e) => e.event === 'ad_request' && e.data.reason === 'attic-double'));
  assert(events.some((e) => e.event === 'coin_gain' && e.data.source === 'attic_double'));
});

test('attic harvest collects 1x both coins and shards immediately when ads are unavailable', () => {
  const { game, advanceClock, now } = makeCore({ rewarded: false });
  game.session.addCoins(500);
  assert.equal(game.session.buyHouseItem('feeder', now()), true);
  assert.equal(game.session.buyHouseItem('post', now()), true);
  advanceClock(3 * 3_600_000);
  game.session.syncHouseProduction(now(), 1, '2026-12-03');
  const expectedCoins = game.getAtticSummary().vaultCoins;
  const expectedShards = game.getAtticSummary().vaultShards;
  assert(expectedCoins > 0 && expectedShards > 0);
  const coinsBefore = game.session.progress.coins;
  const shardsBefore = game.session.progress.gearShards;

  game.session.setOverlay(null);
  game.requestHouseCollect('shards');
  assert.equal(game.session.overlay, null, 'no double-choice modal when ads unavailable');
  assert.equal(game.session.progress.coins, coinsBefore + expectedCoins);
  assert.equal(game.session.progress.gearShards, shardsBefore + expectedShards);
  assert.equal(game.getAtticSummary().vaultCoins, 0);
  assert.equal(game.getAtticSummary().vaultShards, 0);
});

test('weekly make-up check-in requires rewarded ad when enabled and falls back cleanly otherwise', async () => {
  const withAd = makeCore({ rewarded: true });
  withAd.game.session.refreshDailyChallenge('2026-12-01');
  withAd.game.session.markDailyClear(0, '2026-12-01');
  withAd.game.session.refreshDailyChallenge('2026-12-02');
  withAd.game.session.markDailyClear(0, '2026-12-02');
  withAd.game.session.refreshDailyChallenge('2026-12-03');
  assert.equal(withAd.game.canWatchWeeklyMakeup(), true);

  assert.equal(await withAd.game.requestWeeklyMakeup(), true);
  assert.equal(withAd.game.session.progress.weeklyStreak, 3);
  assert.equal(withAd.game.session.progress.weeklyMakeupUsed, true);
  assert.equal(withAd.game.session.progress.adRewarded, 1);
  assert(withAd.events.some((e) => e.event === 'ad_request' && e.data.reason === 'weekly-makeup'));

  const noAd = makeCore({ rewarded: false });
  noAd.game.session.refreshDailyChallenge('2026-12-01');
  noAd.game.session.markDailyClear(0, '2026-12-01');
  noAd.game.session.refreshDailyChallenge('2026-12-02');
  assert.equal(await noAd.game.requestWeeklyMakeup(), true);
  assert.equal(noAd.game.session.progress.weeklyStreak, 2);
  assert.equal(noAd.game.session.progress.weeklyMakeupUsed, true);
});

test('daily supply box reward opens double choice modal and triggers double burst animation', async () => {
  const { game, events } = makeCore({ rewarded: true });
  game.session.refreshDailyChallenge('2026-12-03');
  game.session.markDailyClear(0, '2026-12-03');
  game.session.markDailyClear(1, '2026-12-03');
  game.session.markDailyClear(2, '2026-12-03');
  assert.equal(game.session.canOpenDailyBox, true);
  assert.equal(game.canWatchDailyDouble(), true);

  // Requesting box reward opens the dedicated settlement modal
  game.requestDailyBoxReward();
  assert.equal(game.session.overlay, 'dailyReward');

  const coinsBefore = game.session.progress.coins;
  const shardsBefore = game.session.progress.gearShards;

  // Confirm watching rewarded ad for double
  const ok = await game.confirmDailyRewardDouble();
  assert.equal(ok, true);
  assert.equal(game.session.overlay, null);
  assert.equal(game.session.canOpenDailyBox, false);
  assert.equal(game.session.progress.adDailyDouble, 1);
  assert.equal(game.session.progress.gearShards, shardsBefore + 4, 'doubled fragments (2x2)');
  assert(game.session.progress.coins >= coinsBefore + 40, 'doubled power coins (2x20~35)');

  // Verifies time double burst animation was triggered
  assert(game.doubleBurstTtl > 0);
  assert.equal(game.doubleBurstKind, 'daily');
  assert(game.doubleBurstParticles.length > 0);
  assert(events.some((e) => e.event === 'ad_request' && e.data.reason === 'daily-double'));

  // Dismiss burst clears TTL and particles
  game.dismissDoubleBurst();
  assert.equal(game.doubleBurstTtl, 0);
  assert.equal(game.doubleBurstParticles.length, 0);
});

test('daily supply box falls back to 1x when ads unavailable or normal confirm chosen', () => {
  const { game } = makeCore({ rewarded: false });
  game.session.refreshDailyChallenge('2026-12-03');
  game.session.markDailyClear(0, '2026-12-03');
  game.session.markDailyClear(1, '2026-12-03');
  game.session.markDailyClear(2, '2026-12-03');
  assert.equal(game.canWatchDailyDouble(), false);

  game.session.setOverlay(null);
  // Directly claims 1x when ad is not available
  game.requestDailyBoxReward();
  assert.equal(game.session.overlay, null);
  assert.equal(game.session.canOpenDailyBox, false);
});

