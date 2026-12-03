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
    showInterstitial: () => {},
    onShow: () => () => {},
    shareScoreCard: async () => false,
  };
  const game = new GameCore(adapter);
  game.ready = true;
  game.session.progress.unlocked = LEVELS.length;
  return { game, events, advanceClock: (ms: number) => { clock += ms; } };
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

test('event run finishes after three stages, awards the badge and opens the event board', () => {
  const { game } = makeCore();
  const event = game.getActiveEvent();
  assert(event);
  game.session.startRun('event', LEVELS[0], { steps: 10, time: null }, 3, 2);
  game.session.run!.stage = 2;
  game.session.phase = 'won';

  game.advanceRunStage();
  assert.equal(game.session.overlay, 'event');
  assert.equal(game.session.running, false);
  assert(game.session.progress.eventBadges.includes(event.badgeId));
  assert.equal(game.getEventState().badgeOwned, true);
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
  assert.equal(game.getCollectionGroups().length, 6);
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

  game.session.progress.unlocked = 120;
  game.session.load(20); // a longer level for the card copy
  await game.shareResult();
  assert.equal(game.toastText, game.t('shareUnavailable'));
});

test('hint quota is enforced and the hint modal offers a Power fallback', () => {
  const { game } = makeCore();
  game.session.load(0);
  game.session.progress.dailyHints = 0;
  game.session.progress.hintCredits = 0;

  game.requestHint();
  assert.equal(game.session.overlay, 'hintAsk');
  assert.equal(game.session.usedHint, false, 'no hint was applied without paying');

  game.buyHintWithCoins();
  assert.equal(game.session.overlay, 'hintAsk', 'insufficient Power keeps the modal open');
  assert.equal(game.session.progress.coins, 0);

  game.session.addCoins(AD_CONFIG.hintCoinCost);
  game.buyHintWithCoins();
  assert.equal(game.session.progress.coins, 0);
  assert.equal(game.session.overlay, null);
  assert.equal(game.session.usedHint, true, 'paid hint applies immediately');
});

test('double reward falls back to Power when no rewarded ad exists', async () => {
  const { game, events } = makeCore();
  game.session.addCoins(100);
  game.runCoinsEarned = 10;
  game.doubleClaimed = false;

  await game.claimDoubleCoins();
  assert.equal(game.doubleClaimed, true);
  assert.equal(game.session.progress.coins, 100 - AD_CONFIG.doubleCoinCost + 10);
  assert.equal(game.runCoinsEarned, 20);
  assert(events.some((e) => e.event === 'coin_spend' && e.data.source === 'double'));
  assert(events.some((e) => e.event === 'coin_gain' && e.data.source === 'double'));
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

test('rewarded path grants the ad reward and records the request/result', async () => {
  const { game, events } = makeCore({ rewarded: true });
  game.session.load(0);
  game.session.progress.dailyHints = 0;
  game.session.progress.hintCredits = 0;
  game.requestHint();
  assert.equal(game.session.overlay, 'hintAsk');

  await game.watchHintAd();
  assert(events.some((e) => e.event === 'ad_request' && e.data.reason === 'hint'));
  assert(events.some((e) => e.event === 'ad_result' && e.data.ok === true));
  assert.equal(game.session.progress.adRewarded, 1);
  assert.equal(game.session.usedHint, true);
  assert.equal(game.session.progress.hintCredits, AD_CONFIG.hintAdReward - 1, 'one of the granted hints was consumed');
});
