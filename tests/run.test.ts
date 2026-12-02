import test from 'node:test';
import assert from 'node:assert/strict';
import { generateLevel } from '../packages/core/src/generate';
import { evaluate, isRotatable, referenceRotations } from '../packages/core/src/rules';
import { GameSession } from '../packages/core/src/session';
import { defaultProgress } from '../packages/core/src/save';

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
