import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS, difficultyScore } from '../packages/core/src/campaign';
import { endlessStageProfile, generateLevel } from '../packages/core/src/generate';
import { buildLevel } from '../packages/core/src/levels';
import { evaluate, score, tilePorts, turnsToTileRotation } from '../packages/core/src/rules';
import { GameSession } from '../packages/core/src/session';
import { findHint, solveCircuit, solveOptimal } from '../packages/core/src/solver';
import { defaultProgress } from '../packages/core/src/save';

test('oneWay gate conducts only from inlet to outlet and blocks reverse flow', () => {
  const level = buildLevel({
    id: 0,
    name: '单向门测试',
    region: 2,
    size: 4,
    routes: [[[0, 2], [3, 2], [3, 0]]],
    obstacles: [],
    oneWay: [[1, 2]],
  });

  const gateIdx = 2 * 4 + 1;
  assert.equal(level.tiles[gateIdx].kind, 'oneWay');
  assert.equal(level.tiles[gateIdx].solution, 0); // W -> E
  assert.deepEqual(tilePorts(level.tiles[gateIdx], 0), { inMask: 8, outMask: 2 });
  assert.deepEqual(tilePorts(level.tiles[gateIdx], 2), { inMask: 2, outMask: 8 });

  const solvedRotations = level.tiles.map((t) => t.solution);
  assert.equal(evaluate(level, solvedRotations).solved, true, 'forward flow solves circuit');

  const reversed = [...solvedRotations];
  reversed[gateIdx] = (solvedRotations[gateIdx] + 2) % 4;
  const revEval = evaluate(level, reversed);
  assert.equal(revEval.solved, false, 'reverse flow must NOT light the bulb');
  assert.equal(revEval.powered.has(gateIdx), false);

  const perp = [...solvedRotations];
  perp[gateIdx] = (solvedRotations[gateIdx] + 1) % 4;
  assert.equal(evaluate(level, perp).solved, false);

  assert.equal(turnsToTileRotation(level.tiles[gateIdx], reversed[gateIdx], solvedRotations[gateIdx]), 2);
});

test('solveCircuit, solveOptimal, and findHint respect oneWay directionality', () => {
  const level = buildLevel({
    id: 1,
    name: '单向提示测试',
    region: 2,
    size: 4,
    routes: [[[0, 2], [3, 2], [3, 0]]],
    obstacles: [],
    oneWay: [[1, 2]],
  });
  const gateIdx = 2 * 4 + 1;
  const current = level.tiles.map((t) => t.solution);
  current[gateIdx] = (level.tiles[gateIdx].solution + 2) % 4;

  const sat = solveCircuit(level, current, true);
  assert.equal(sat[gateIdx], level.tiles[gateIdx].solution);
  assert.equal(evaluate(level, sat).solved, true);

  const opt = solveOptimal(level, current);
  assert.equal(opt.moves, 2);
  assert.equal(opt.rotations[gateIdx], level.tiles[gateIdx].solution);

  const hint = findHint(level, current);
  assert(hint, 'hint exists for reversed oneWay gate');
  assert.equal(hint.cell, gateIdx);
  assert.equal(hint.turns, 2);
  assert.equal(hint.solution[gateIdx], level.tiles[gateIdx].solution);

  const session = new GameSession(defaultProgress(), () => {}, true);
  session.startRun('endless', level, { steps: 10, time: null });
  for (let i = 0; i < current.length; i++) session.rotations[i] = current[i];
  const rev = session.revision;
  assert.equal(session.applyHint(hint, rev), true);
  assert.equal(session.rotate(gateIdx), true);
  assert.equal(session.circuit.solved, false, '1 click only reaches perpendicular, not solved');
  assert.equal(session.rotate(gateIdx), true);
  assert.equal(session.circuit.solved, true, '2nd click reaches forward oneWay and solves');
});

test('generateLevel places functional oneWay gates on source-to-bulb routes', () => {
  for (const seed of [101, 202, 303, 404, 505]) {
    const level = generateLevel(seed, { size: 6, bulbs: 3, obstacles: 1, rocks: 1, pits: 1, bridges: 1, locked: 1, links: 1, oneWay: 2 });
    const gates = level.tiles.map((t, i) => (t.kind === 'oneWay' ? i : -1)).filter((i) => i >= 0);
    assert(gates.length >= 1, `seed ${seed} placed at least 1 oneWay gate`);
    const solved = level.tiles.map((t) => t.solution);
    assert.equal(evaluate(level, solved).solved, true);
    for (const gateIdx of gates) {
      const broken = [...solved];
      broken[gateIdx] = (broken[gateIdx] + 2) % 4;
      assert.equal(evaluate(level, broken).solved, false, `seed ${seed} gate ${gateIdx} must lie on active route`);
    }
  }
});

test('campaign 1-120 global difficulty curve progresses continuously and L91-120 combines oneWay + color', () => {
  const scores = LEVELS.map((level) => difficultyScore(level));

  assert(scores[30] >= scores[29], `L31 (${scores[30]}) >= L30 (${scores[29]})`);
  assert(scores[60] >= scores[59], `L61 (${scores[60]}) >= L60 (${scores[59]})`);
  assert(scores[80] >= scores[79], `L81 (${scores[80]}) >= L80 (${scores[79]})`);
  assert(scores[90] >= scores[89], `L91 (${scores[90]}) >= L90 (${scores[89]})`);

  // Every 10-level tier average climbs strictly from L1-10 up to L111-120
  const avg = (start: number, end: number) =>
    scores.slice(start, end).reduce((sum, s) => sum + s, 0) / (end - start);
  let prevTierAvg = 0;
  for (let tier = 0; tier < 12; tier++) {
    const tierAvg = avg(tier * 10, (tier + 1) * 10);
    assert(tierAvg > prevTierAvg, `Tier ${tier * 10 + 1}-${(tier + 1) * 10} avg (${tierAvg.toFixed(1)}) > prev (${prevTierAvg.toFixed(1)})`);
    prevTierAvg = tierAvg;
  }

  for (let i = 0; i < 10; i++) {
    assert(LEVELS[i].goals.length <= 2, `L${i + 1} <= 2 bulbs`);
    assert.equal(LEVELS[i].tiles.some((t) => t.kind === 'rock' || t.kind === 'pit' || t.locked), false);
  }
  for (let i = 0; i < 60; i++) {
    assert.equal(LEVELS[i].tiles.some((t) => t.kind === 'oneWay'), false, `L${i + 1} has no oneWay yet`);
  }
  for (let i = 0; i < 75; i++) {
    assert.equal(LEVELS[i].sources, undefined, `L${i + 1} stays monochrome`);
  }
  assert(LEVELS[60].tiles.some((t) => t.kind === 'oneWay'), 'L61 introduces oneWay');
  assert((LEVELS[75].sources?.length ?? 0) === 2, 'L76 introduces dual-color sources');

  // L91-120 combine oneWay gates + dual-color circuits cleanly
  for (let i = 90; i < 120; i++) {
    const lv = LEVELS[i];
    assert(lv.tiles.some((t) => t.kind === 'oneWay'), `L${i + 1} has oneWay`);
    assert.equal(lv.sources?.length, 2, `L${i + 1} has dual-color sources`);
    assert(lv.goalColors?.includes('red') && lv.goalColors?.includes('blue'), `L${i + 1} has both red and blue bulbs`);
    const refEval = evaluate(lv, lv.tiles.map((t) => t.solution));
    assert.equal(refEval.solved, true, `L${i + 1} reference solves cleanly`);
    assert.equal(refEval.mixed?.size ?? 0, 0, `L${i + 1} reference has no color mix`);
    assert(lv.par > 0 && lv.par <= lv.reference, `L${i + 1} valid par=${lv.par}`);
  }
});

test('color circuits keep red/blue isolated across bridges, detect mixed collisions, and reject wrong bulb colors', () => {
  const level = buildLevel({
    id: 0,
    name: '双色立交桥',
    region: 2,
    size: 5,
    routes: [
      [[0, 2], [4, 2], [4, 1]],
      [[0, 4], [2, 4], [2, 0]],
    ],
    routeColors: ['red', 'blue'],
    bridges: [[2, 2]],
    obstacles: [],
  });

  assert.equal(level.sources?.length, 2);
  const redGoalPos = level.goals.indexOf(1 * 5 + 4);
  const blueGoalPos = level.goals.indexOf(0 * 5 + 2);
  assert(redGoalPos >= 0 && blueGoalPos >= 0);
  assert.equal(level.goalColors?.[redGoalPos], 'red');
  assert.equal(level.goalColors?.[blueGoalPos], 'blue');
  const bridgeIdx = 2 * 5 + 2;
  assert.equal(level.tiles[bridgeIdx].kind, 'bridge');

  const solved = level.tiles.map((t) => t.solution);
  const res = evaluate(level, solved);
  assert.equal(res.solved, true);
  assert.equal(res.mixed?.size, 0);
  assert.equal(res.lit.size, 2);
  assert.equal(res.redReach?.has(level.goals[redGoalPos]), true);
  assert.equal(res.blueReach?.has(level.goals[blueGoalPos]), true);
  assert.equal(res.redChannels?.get(bridgeIdx)?.h, true);
  assert.equal(res.redChannels?.get(bridgeIdx)?.v, false);
  assert.equal(res.blueChannels?.get(bridgeIdx)?.v, true);
  assert.equal(res.blueChannels?.get(bridgeIdx)?.h, false);

  const mixLevel = buildLevel({
    id: 1,
    name: '混接测试',
    region: 2,
    size: 4,
    routes: [
      [[0, 1], [3, 1], [3, 0]],
      [[0, 3], [2, 3], [2, 2]],
    ],
    routeColors: ['red', 'blue'],
    obstacles: [],
  });
  mixLevel.tiles[1 * 4 + 1] = { kind: 'tee', initial: 0, solution: 2, required: true };
  mixLevel.tiles[2 * 4 + 1] = { kind: 'straight', initial: 1, solution: 1, required: true, locked: true };
  mixLevel.tiles[3 * 4 + 1] = { kind: 'tee', initial: 0, solution: 0, required: true };
  const cleanRot = mixLevel.tiles.map((t) => t.solution);
  assert.equal(evaluate(mixLevel, cleanRot).solved, true);
  assert.equal(evaluate(mixLevel, cleanRot).mixed?.size, 0);

  const mixedRot = [...cleanRot];
  mixedRot[1 * 4 + 1] = 0;
  mixedRot[3 * 4 + 1] = 2;
  const mixedEval = evaluate(mixLevel, mixedRot);
  assert.equal(mixedEval.solved, false);
  assert((mixedEval.mixed?.size ?? 0) > 0, 'red+blue meeting on [1,2] triggers mixed state');
  assert.equal(mixedEval.mixed?.has(2 * 4 + 1), true);
  assert.equal(mixedEval.bulbStates?.get(mixLevel.goals[0]), 'mixed');
  assert.equal(mixedEval.bulbStates?.get(mixLevel.goals[1]), 'mixed');

  const fixedSat = solveCircuit(mixLevel, mixedRot, false);
  assert.equal(evaluate(mixLevel, fixedSat).solved, true);
  assert.equal(evaluate(mixLevel, fixedSat).mixed?.size, 0);
  const opt = solveOptimal(mixLevel, mixedRot);
  assert.equal(evaluate(mixLevel, opt.rotations).solved, true);
  assert.equal(evaluate(mixLevel, opt.rotations).mixed?.size, 0);
  const hint = findHint(mixLevel, mixedRot);
  assert(hint, 'hint resolves mixed color state');
  assert.equal(evaluate(mixLevel, hint.solution).solved, true);
});

test('generateLevel creates valid non-mixing dual-color circuits for color: true', () => {
  for (const seed of [17, 29, 53, 89]) {
    const level = generateLevel(seed, {
      size: 6,
      bulbs: 4,
      obstacles: 2,
      rocks: 1,
      pits: 1,
      bridges: 1,
      locked: 1,
      links: 1,
      color: true,
    });
    assert.equal(level.sources?.length, 2, `seed ${seed} has 2 colored sources`);
    assert(level.goalColors?.includes('red') && level.goalColors?.includes('blue'), `seed ${seed} has both red and blue bulbs`);
    const ref = level.tiles.map((t) => t.solution);
    const refEval = evaluate(level, ref);
    assert.equal(refEval.solved, true);
    assert.equal(refEval.mixed?.size, 0);
    const opt = solveOptimal(level);
    assert.equal(opt.moves, level.par);
    assert.equal(evaluate(level, opt.rotations).solved, true);
    assert.equal(evaluate(level, opt.rotations).mixed?.size, 0);
  }
});

test('Endless progressive plan introduces oneWay at stage 6, color at stage 12, and combined at stage 18+', () => {
  const s0 = endlessStageProfile(0, 9001);
  assert.equal(s0.oneWay, 0);
  assert.equal(s0.color, false);

  const s5 = endlessStageProfile(5, 9001); // player stage 6
  assert(s5.oneWay >= 1 && s5.color === false);
  const lv5 = generateLevel(s5.seed, { ...s5, skipPar: true });
  assert(lv5.tiles.some((t) => t.kind === 'oneWay'), 'Endless stage 6 places oneWay gate');

  const s11 = endlessStageProfile(11, 9001); // player stage 12
  assert.equal(s11.color, true);
  const lv11 = generateLevel(s11.seed, { ...s11, skipPar: true });
  assert.equal(lv11.sources?.length, 2, 'Endless stage 12 enables dual-color circuits');

  const s17 = endlessStageProfile(17, 9001); // player stage 18
  assert(s17.color === true && s17.oneWay >= 1);
  const lv17 = generateLevel(s17.seed, { ...s17, skipPar: true });
  assert(lv17.tiles.some((t) => t.kind === 'oneWay'), 'Endless stage 18+ has oneWay');
  assert.equal(lv17.sources?.length, 2, 'Endless stage 18+ has dual-color');
  const solved = evaluate(lv17, lv17.tiles.map((t) => t.solution));
  assert.equal(solved.solved, true);
  assert.equal(solved.mixed?.size ?? 0, 0);
});

test('using tools does not consume moves and is supported in daily mode', () => {
  const level = buildLevel({
    id: 0,
    name: '道具不耗步数测试',
    region: 1,
    size: 4,
    routes: [[[0, 2], [3, 2], [3, 0]]],
    obstacles: [],
  });
  const session = new GameSession(defaultProgress(), () => {});
  session.addTool('drill', 2);
  session.startRun('daily', level, { steps: 10, time: null });
  assert.equal(session.mode, 'daily');
  const rockIdx = 2 * 4 + 1;
  session.level.tiles[rockIdx] = { kind: 'rock', initial: 0, solution: 0, required: false };
  assert.equal(session.level.tiles[rockIdx].kind, 'rock');
  assert.equal(session.canUseTool('drill', rockIdx), true);
  const movesBefore = session.moves;
  assert.equal(session.useTool('drill', rockIdx), true);
  assert.equal(session.moves, movesBefore, 'using tool does NOT increment moves');
  assert.equal(session.toolsUsedThisLevel, 1);
  assert.equal(session.level.tiles[rockIdx].kind, 'cross');
});

test('tools never consume moves or trigger step loss at 1 step left, and preserve 3-star par scoring separately from hint', () => {
  const level = buildLevel({
    id: 0,
    name: '道具与三星评分测试',
    region: 0,
    size: 4,
    routes: [[[0, 1], [3, 1]]],
    obstacles: [],
  });
  const rockIdx = 1 * 4 + 1;
  level.tiles[rockIdx] = { kind: 'rock', initial: 0, solution: 0, required: false };

  for (const mode of ['campaign', 'daily', 'endless', 'event'] as const) {
    const session = new GameSession(defaultProgress(), () => {});
    session.addTool('drill', 2);
    if (mode === 'campaign') {
      session.load(0);
      session.level.tiles[rockIdx] = { kind: 'rock', initial: 0, solution: 0, required: false };
    } else {
      session.startRun(mode, level, { steps: 1, time: null });
      session.level.tiles[rockIdx] = { kind: 'rock', initial: 0, solution: 0, required: false };
    }
    const beforeMoves = session.moves;
    assert.equal(session.useTool('drill', rockIdx), true, `${mode} allows using tool`);
    assert.equal(session.moves, beforeMoves, `${mode} does not consume moves`);
    assert.equal(session.phase, 'playing', `${mode} does not trigger step-exhaustion loss on tool use`);
    assert.equal(session.usedHint, false, `${mode} tool use does not set usedHint`);
  }

  // Par & hint scoring separation: optimal moves without hint = 3 stars; with hint = capped at 2 stars
  assert.equal(score(4, 4, false), 3);
  assert.equal(score(4, 4, true), 2);
});
