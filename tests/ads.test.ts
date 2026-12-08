import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AD_CONFIG, markPlacement, markRewarded, placementReady, refreshAdDay, rewardedReady,
} from '../packages/core/src/ads';

const empty = () => ({ adDay: '', adRewarded: 0, adRewardedAt: 0 });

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
