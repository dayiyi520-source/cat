import test from 'node:test';
import assert from 'node:assert/strict';
import { generateLevel } from '../packages/core/src/generate';
import { GameSession } from '../packages/core/src/session';
import { defaultProgress, parseProgress } from '../packages/core/src/save';
import { ACHIEVEMENTS, FIRST_WEEK_QUESTS, goalState, metricValue } from '../packages/core/src/goals';

test('goal metrics derive from campaign, daily, endless and collection progress', () => {
  const progress = defaultProgress();
  progress.stars[0] = 3;
  progress.stars[1] = 2;
  progress.stars[2] = 1;
  progress.totalDailyStages = 4;
  progress.bestEndless = 6;
  progress.house = ['feeder'];
  progress.totalToolsUsed = 2;
  progress.unlockedItems = ['acc:goggles', 'outfit:overalls'];

  assert.equal(metricValue(progress, 'levelsCleared'), 3);
  assert.equal(metricValue(progress, 'starsEarned'), 6);
  assert.equal(metricValue(progress, 'threeStarLevels'), 1);
  assert.equal(metricValue(progress, 'dailyStages'), 4);
  assert.equal(metricValue(progress, 'bestEndless'), 6);
  assert.equal(metricValue(progress, 'houseItems'), 1);
  assert.equal(metricValue(progress, 'toolsUsed'), 2);
  assert.equal(metricValue(progress, 'collectionCount'), 2);

  const first = FIRST_WEEK_QUESTS[0];
  const state = goalState(progress, first, []);
  assert.equal(state.value, 3);
  assert.equal(state.complete, true);
  assert.equal(state.claimed, false);
});

test('first-week quests unlock by install day', () => {
  const session = new GameSession(defaultProgress(), () => {});
  session.progress.stars[0] = 3;
  session.progress.stars[1] = 3;
  session.progress.stars[2] = 3;
  session.progress.stars[3] = 3;
  assert.equal(session.claimQuest('q_three', 2), null, 'day-3 quest is locked on day 2');
  assert.equal(session.claimQuest('q_three', 3)?.power, 50);
  assert.equal(session.progress.installDay, '');
});

test('quests and achievements can be claimed once with their rewards', () => {
  const session = new GameSession(defaultProgress(), () => {});
  session.progress.stars[0] = 3;
  session.progress.stars[1] = 3;
  session.progress.stars[2] = 3;

  const before = session.progress.coins;
  const reward = session.claimQuest('q_first');
  assert(reward);
  assert.equal(session.progress.coins, before + reward.power);
  assert(session.progress.questClaimed.includes('q_first'));
  assert.equal(session.claimQuest('q_first'), null, 'second claim is rejected');

  const three = session.claimQuest('q_three');
  assert(three);
  assert.equal(three.shards, 1);
  assert.equal(session.progress.gearShards, 1);

  session.progress.bestEndless = 10;
  const achievement = session.claimAchievement('a_endless10');
  assert(achievement);
  assert.equal(session.progress.achievementClaimed.includes('a_endless10'), true);
  assert.equal(session.claimAchievement('a_endless10'), null);
});

test('daily orders and tool uses feed the new counters', () => {
  const session = new GameSession(defaultProgress(), () => {});
  session.refreshDailyChallenge('2026-12-03');
  session.markDailyClear(0, '2026-12-03');
  session.markDailyClear(1, '2026-12-03');
  session.markDailyClear(2, '2026-12-03');
  assert.equal(session.progress.totalDailyStages, 3);

  const level = generateLevel(1234, { size: 4, bulbs: 1, obstacles: 0, rocks: 1 });
  session.startRun('endless', level, { steps: 20, time: null });
  const rock = level.tiles.findIndex((tile) => tile.kind === 'rock');
  assert(rock >= 0);
  assert.equal(session.useTool('drill', rock), true);
  assert.equal(session.progress.totalToolsUsed, 1);
});

test('claimed goal ids survive save round-trips and unknown ids are dropped', () => {
  const session = new GameSession(defaultProgress(), () => {});
  session.progress.questClaimed = ['q_first', 'bogus'];
  session.progress.achievementClaimed = ['a_clear10', 'nope'];
  const restored = parseProgress(JSON.stringify(session.progress));
  assert.deepEqual(restored.questClaimed, ['q_first']);
  assert.deepEqual(restored.achievementClaimed, ['a_clear10']);
  assert.deepEqual(ACHIEVEMENTS.map((def) => def.id).length, 8);
});
