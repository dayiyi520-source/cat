import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AD_CONFIG, interstitialDue, markInterstitial, markPlacement, markRewarded, placementReady, refreshAdDay, rewardedReady,
} from '../packages/core/src/ads';

const empty = () => ({ adDay: '', adRewarded: 0, adRewardedAt: 0, adInterstitialAt: 0 });

test('rewarded videos reset daily and honour the daily cap', () => {
  const state = empty();
  const day = '2026-12-03';
  let now = 1_000_000;
  assert.equal(refreshAdDay(state, day), true);
  for (let i = 0; i < AD_CONFIG.rewardedDailyCap; i++) {
    assert.equal(rewardedReady(state, now, day), true, `slot ${i}`);
    markRewarded(state, now, day);
    now += AD_CONFIG.rewardedCooldownMs;
  }
  assert.equal(rewardedReady(state, now, day), false, 'daily cap reached');
  assert.equal(refreshAdDay(state, '2026-12-04'), true);
  assert.equal(rewardedReady(state, now, '2026-12-04'), true, 'new day resets the cap');
});

test('rewarded videos respect the cooldown between views', () => {
  const state = empty();
  const day = '2026-12-03';
  refreshAdDay(state, day);
  markRewarded(state, 100_000, day);
  assert.equal(rewardedReady(state, 100_000 + 1_000, day), false);
  assert.equal(rewardedReady(state, 100_000 + AD_CONFIG.rewardedCooldownMs, day), true);
});

test('interstitials wait for level six, fire every third level and cool down', () => {
  const state = empty();
  const now = 5_000_000;
  for (const level of [1, 3, 5]) {
    assert.equal(interstitialDue(state, now, level), false, `level ${level} is protected`);
  }
  assert.equal(interstitialDue(state, now, 6), true);
  markInterstitial(state, now);
  assert.equal(interstitialDue(state, now + 1_000, 9), false);
  assert.equal(interstitialDue(state, now + AD_CONFIG.interstitialCooldownMs, 9), true);
  assert.equal(interstitialDue(state, now + AD_CONFIG.interstitialCooldownMs, 8), false);
});

test('rewarded placements have independent daily caps and reset with the ad day', () => {
  const state = empty();
  const day = '2026-12-03';
  refreshAdDay(state, day);
  assert.equal(placementReady(state, 'daily-revive'), true);
  assert.equal(placementReady(state, 'daily-steps'), true);
  markPlacement(state, 'daily-revive');
  assert.equal(placementReady(state, 'daily-revive'), false);
  assert.equal(placementReady(state, 'daily-steps'), true, 'steps have their own cap');
  markPlacement(state, 'tool-refill');
  markPlacement(state, 'tool-refill');
  assert.equal(placementReady(state, 'tool-refill'), false);
  for (let i = 0; i < 3; i++) {
    assert.equal(placementReady(state, 'attic-double'), true, `attic-double slot ${i}`);
    markPlacement(state, 'attic-double');
  }
  assert.equal(placementReady(state, 'attic-double'), false, 'attic-double daily cap reached');
  assert.equal(placementReady(state, 'endless-revive'), true, 'run-scoped placements are not daily-capped here');
  refreshAdDay(state, '2026-12-04');
  assert.equal(placementReady(state, 'daily-revive'), true);
  assert.equal(placementReady(state, 'tool-refill'), true);
  assert.equal(placementReady(state, 'attic-double'), true);
});

test('daily-double placement caps at 1 per day and resets with the ad day', () => {
  const state = empty();
  const day = '2026-12-03';
  refreshAdDay(state, day);
  assert.equal(placementReady(state, 'daily-double'), true);
  markPlacement(state, 'daily-double');
  assert.equal(placementReady(state, 'daily-double'), false);
  refreshAdDay(state, '2026-12-04');
  assert.equal(placementReady(state, 'daily-double'), true);
});
