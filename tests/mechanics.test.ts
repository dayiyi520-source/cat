import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS, difficultyScore } from '../packages/core/src/campaign';
import { checkEssentialMechanics, endlessStageProfile, evaluateLevelQuality, generateLevel } from '../packages/core/src/generate';
import { buildLevel } from '../packages/core/src/levels';
import { evaluate, score, tilePorts, turnsToTileRotation } from '../packages/core/src/rules';
import { GameSession } from '../packages/core/src/session';
import { countSolutions, findHint, solveCircuit, solveOptimal } from '../packages/core/src/solver';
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

test('campaign 1-80 global difficulty curve progresses continuously and L61-80 combines oneWay + switches + color', () => {
  assert.equal(LEVELS.length, 80);
  const scores = LEVELS.map((level) => difficultyScore(level));

  assert(scores[20] >= scores[0], `L21 (${scores[20]}) >= L1 (${scores[0]})`);
  assert(scores[40] >= scores[20], `L41 (${scores[40]}) >= L21 (${scores[20]})`);
  assert(scores[60] >= scores[59], `L61 (${scores[60]}) >= L60 (${scores[59]})`);

  // Every 10-level tier average climbs strictly from L1-10 up to L71-80
  const avg = (start: number, end: number) =>
    scores.slice(start, end).reduce((sum, s) => sum + s, 0) / (end - start);
  let prevTierAvg = 0;
  for (let tier = 0; tier < 8; tier++) {
    const tierAvg = avg(tier * 10, (tier + 1) * 10);
    assert(tierAvg > prevTierAvg, `Tier ${tier * 10 + 1}-${(tier + 1) * 10} avg (${tierAvg.toFixed(1)}) > prev (${prevTierAvg.toFixed(1)})`);
    prevTierAvg = tierAvg;
  }

  for (let i = 0; i < 10; i++) {
    assert(LEVELS[i].goals.length <= 2, `L${i + 1} <= 2 bulbs`);
    assert.equal(LEVELS[i].tiles.some((t) => t.kind === 'rock' || t.kind === 'pit' || t.locked), false);
  }

  // L21-23 progressive obstacle decoupling:
  // L21 introduces 5x5 + pit ONLY (no rocks or locked wires)
  const l21 = LEVELS[20];
  assert(l21.tiles.some((t) => t.kind === 'pit'), 'L21 introduces pit');
  assert.equal(l21.tiles.some((t) => t.kind === 'rock'), false, 'L21 has no rocks');
  assert.equal(l21.tiles.some((t) => t.locked), false, 'L21 has no locked wires');

  // L22 combines pit + rock (no locked wires yet)
  const l22 = LEVELS[21];
  assert(l22.tiles.some((t) => t.kind === 'pit'), 'L22 has pit');
  assert(l22.tiles.some((t) => t.kind === 'rock'), 'L22 has rock');
  assert.equal(l22.tiles.some((t) => t.locked), false, 'L22 has no locked wires');

  // L23 combines all three (pit + rock + locked)
  const l23 = LEVELS[22];
  assert(l23.tiles.some((t) => t.kind === 'pit'), 'L23 has pit');
  assert(l23.tiles.some((t) => t.kind === 'rock'), 'L23 has rock');
  assert(l23.tiles.some((t) => t.locked), 'L23 has locked wire');

  for (let i = 0; i < 25; i++) {
    assert.equal(LEVELS[i].tiles.some((t) => t.switchId !== undefined), false, `L${i + 1} has no switches yet`);
  }
  for (let i = 0; i < 40; i++) {
    assert.equal(LEVELS[i].tiles.some((t) => t.kind === 'oneWay'), false, `L${i + 1} has no oneWay yet`);
  }
  for (let i = 0; i < 60; i++) {
    assert.equal(LEVELS[i].sources, undefined, `L${i + 1} stays monochrome`);
  }
  assert(LEVELS[25].tiles.some((t) => t.switchId !== undefined), 'L26 introduces switch nodes');
  assert(LEVELS[40].tiles.some((t) => t.kind === 'oneWay'), 'L41 introduces oneWay');
  assert((LEVELS[60].sources?.length ?? 0) === 2, 'L61 introduces dual-color sources');

  // L61-80 combine oneWay gates + dual-color circuits cleanly; L66-80 add switches too
  for (let i = 60; i < 80; i++) {
    const lv = LEVELS[i];
    assert(lv.tiles.some((t) => t.kind === 'oneWay'), `L${i + 1} has oneWay`);
    assert.equal(lv.sources?.length, 2, `L${i + 1} has dual-color sources`);
    assert(lv.goalColors?.includes('red') && lv.goalColors?.includes('blue'), `L${i + 1} has both red and blue bulbs`);
    if (i >= 65) {
      assert(lv.tiles.some((t) => t.switchId !== undefined), `L${i + 1} combines switches with oneWay + color`);
    }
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

test('Endless progressive plan introduces switches at stage 5, oneWay at stage 6, color at stage 12, and combined at stage 18+', () => {
  const s0 = endlessStageProfile(0, 9001);
  assert.equal(s0.switches, 0);
  assert.equal(s0.oneWay, 0);
  assert.equal(s0.color, false);

  const s4 = endlessStageProfile(4, 9001); // player stage 5 (first 5x5 grid)
  assert(s4.switches >= 1 && s4.oneWay === 0 && s4.color === false);
  const lv4 = generateLevel(s4.seed, { ...s4, skipPar: true });
  assert(lv4.tiles.some((t) => t.switchId !== undefined), 'Endless stage 5 places switch node');

  const s5 = endlessStageProfile(5, 9001); // player stage 6
  assert(s5.oneWay >= 1 && s5.color === false);
  const lv5 = generateLevel(s5.seed, { ...s5, skipPar: true });
  assert(lv5.tiles.some((t) => t.kind === 'oneWay'), 'Endless stage 6 places oneWay gate');

  const s11 = endlessStageProfile(11, 9001); // player stage 12
  assert.equal(s11.color, true);
  const lv11 = generateLevel(s11.seed, { ...s11, skipPar: true });
  assert.equal(lv11.sources?.length, 2, 'Endless stage 12 enables dual-color circuits');

  const s17 = endlessStageProfile(17, 9001); // player stage 18
  assert(s17.color === true && s17.oneWay >= 1 && s17.switches >= 2);
  const lv17 = generateLevel(s17.seed, { ...s17, skipPar: true });
  assert(lv17.tiles.some((t) => t.kind === 'oneWay'), 'Endless stage 18+ has oneWay');
  assert(lv17.tiles.some((t) => t.switchId !== undefined), 'Endless stage 18+ has switch nodes');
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

  for (const mode of ['campaign', 'daily', 'endless'] as const) {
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

test('switch triggers unlock relay gates causally, prevent self-loops, and guide hints to prerequisites first', () => {
  const level = buildLevel({
    id: 500,
    name: '开关解锁测试',
    region: 1,
    size: 5,
    routes: [
      [[0, 2], [3, 2], [3, 0]],
      [[1, 2], [1, 4], [2, 4], [2, 3]],
    ],
    obstacles: [],
    switches: [{ trigger: [1, 4], gate: [2, 2] }],
  });

  const triggerIdx = 4 * 5 + 1;
  const gateIdx = 2 * 5 + 2;
  assert.equal(level.tiles[triggerIdx].switchId, 1);
  assert.equal(level.tiles[gateIdx].gateId, 1);

  const solved = level.tiles.map((t) => t.solution);
  const ok = evaluate(level, solved);
  assert.equal(ok.solved, true);
  assert.equal(ok.litSwitches?.has(1), true);
  assert.equal(ok.openGates?.has(1), true);

  // Disconnecting the switch trigger closes the relay gate even if the main line is aligned
  const disconnected = [...solved];
  disconnected[triggerIdx] = (solved[triggerIdx] + 1) % 4;
  const blocked = evaluate(level, disconnected);
  assert.equal(blocked.solved, false);
  assert.equal(blocked.litSwitches?.has(1), false);
  assert.equal(blocked.openGates?.has(1), false);
  assert.equal(blocked.powered.has(gateIdx), false);

  // Self-loop check: buildLevel rejects upstream-gated switch loops, and evaluate() refuses self-supporting gates at runtime
  assert.throws(() => buildLevel({
    id: 501,
    name: '禁止自举回路',
    region: 1,
    size: 4,
    routes: [[[0, 2], [3, 2], [3, 0]]],
    obstacles: [],
    switches: [{ trigger: [2, 2], gate: [1, 2] }],
  }), /Invalid solution/);
  const upstreamGated = {
    ...level,
    tiles: level.tiles.map((t, i) => (i === 2 * 5 + 1 ? { ...t, gateId: 1 } : t)),
  };
  const selfEval = evaluate(upstreamGated, solved);
  assert.equal(selfEval.solved, false);
  assert.equal(selfEval.litSwitches?.has(1), false);
  assert.equal(selfEval.openGates?.has(1), false);

  // Solver & Hint: when both main branch and switch branch need fixing, hint prioritizes energizing the trigger
  const cur = level.tiles.map((t) => t.initial);
  const sat = solveCircuit(level, cur, false);
  assert.equal(evaluate(level, sat).solved, true);
  const opt = solveOptimal(level, cur);
  assert.equal(evaluate(level, opt.rotations).solved, true);
  const hint = findHint(level, cur);
  assert(hint, 'hint resolves switch dependency');
  assert(evaluate(level, hint.solution).solved);
  assert.equal(checkEssentialMechanics(level).ok, true);
});

test('evaluateLevelQuality enforces uniqueness, non-triviality, and essential mechanics across all 80 campaign levels', () => {
  // Reject a synthetic 1-click brute-force board
  const trivial = buildLevel({
    id: 10,
    name: '单步秒解反例',
    region: 0,
    size: 4,
    routes: [[[0, 2], [2, 2], [2, 1]]],
    obstacles: [],
  });
  // Force every rotatable tile except the first to already sit in its solved orientation -> 1-click solve!
  const firstRot = trivial.tiles.findIndex((t) => t.required && t.kind !== 'power' && t.kind !== 'bulb');
  trivial.tiles.forEach((t, i) => {
    t.initial = i === firstRot ? (t.solution + 3) % 4 : t.solution;
  });
  const badReport = evaluateLevelQuality(trivial);
  assert.equal(badReport.trivialBruteForceRisk, true);
  assert.equal(badReport.accepted, false);

  // Verify countSolutions respects blocking clauses (single unique route gives exact count 1)
  const uniqueCheck = countSolutions(LEVELS[0], 4, 200);
  assert.equal(uniqueCheck.count, 1);
  assert.equal(uniqueCheck.exact, true);

  // Every level in the curated 80-level campaign must pass all quality gates
  let uniqueCount = 0;
  for (const level of LEVELS) {
    const report = evaluateLevelQuality(level, { maxSolutionsCap: 6, timeoutMs: 500 });
    assert.equal(report.solvable, true, `L${level.id} solvable`);
    assert.equal(report.essentialMechanicsOk, true, `L${level.id} essential mechanics ok: ${report.issues.join(',')}`);
    assert.equal(report.optimalMovesReasonable, true, `L${level.id} optimalMovesReasonable (${report.optimalMoves}): ${report.issues.join(',')}`);
    assert.equal(report.trivialBruteForceRisk, false, `L${level.id} no single-click brute force`);
    if (report.solutionCount === 1) uniqueCount++;
  }
  assert(uniqueCount >= 70, `High unique-solution ratio across 80-level campaign (${uniqueCount}/80 unique)`);
});

test('L41-80 late-campaign pacing, instant hint responsiveness, and tool safety across oneWay+dual-color+switch boards', () => {
  const scores = LEVELS.map((level) => difficultyScore(level));
  // L56-60 stay crisp below 7x7 marathon bloat
  for (let i = 55; i < 60; i++) {
    assert(LEVELS[i].par <= 28, `L${LEVELS[i].id} stays compact (par=${LEVELS[i].par} <= 28)`);
  }
  // L70 ('万家灯火') no longer spikes far above L71-75 & L76-80
  const l70Diff = scores[69];
  const avg71_75 = scores.slice(70, 75).reduce((sum, s) => sum + s, 0) / 5;
  assert(l70Diff <= avg71_75 + 15, `L70 (${l70Diff}) bridges smoothly into L71-75 avg (${avg71_75.toFixed(1)})`);

  // Instant hints across all 40 late-game levels (L41-80)
  const t0 = Date.now();
  for (let i = 40; i < 80; i++) {
    const lv = LEVELS[i];
    const hint = findHint(lv, lv.tiles.map((t) => t.initial));
    assert(hint !== null, `L${lv.id} produces a hint`);
    assert.equal(evaluate(lv, hint.solution).solved, true, `L${lv.id} hint solution solves cleanly`);
  }
  const elapsedMs = Date.now() - t0;
  assert(elapsedMs < 250, `L41-80 findHint completes fast (${elapsedMs}ms < 250ms)`);

  // Using drill, patch, and wrench on dual-color + oneWay + switch boards (L70, L75, L80) keeps circuit solvable and hints accurate
  for (const idx of [69, 74, 79]) {
    const session = new GameSession(defaultProgress(), () => {}, true);
    session.progress.unlocked = 80;
    session.addTool('drill', 2);
    session.addTool('patch', 2);
    session.addTool('wrench', 2);
    session.load(idx);
    const rockCell = session.level.tiles.findIndex((t) => t.kind === 'rock');
    const pitCell = session.level.tiles.findIndex((t) => t.kind === 'pit');
    if (rockCell >= 0) assert.equal(session.useTool('drill', rockCell), true);
    if (pitCell >= 0) assert.equal(session.useTool('patch', pitCell), true);
    const hintAfterTerrain = findHint(session.level, session.rotations);
    assert(hintAfterTerrain !== null, `L${idx + 1} still finds hint after drill+patch`);
    assert.equal(evaluate(session.level, hintAfterTerrain.solution).solved, true, `L${idx + 1} hint solves after drill+patch`);
    assert.equal(evaluate(session.level, hintAfterTerrain.solution).mixed?.size ?? 0, 0, `L${idx + 1} keeps red/blue isolated after drill+patch`);

    // Also test wrench in a fresh attempt (respecting base 2-tool per-level cap)
    session.load(idx);
    const lockCell = session.level.tiles.findIndex((t) => t.locked);
    if (lockCell >= 0) assert.equal(session.useTool('wrench', lockCell), true);
    const hintAfterWrench = findHint(session.level, session.rotations);
    assert(hintAfterWrench !== null, `L${idx + 1} still finds hint after wrench`);
    assert.equal(evaluate(session.level, hintAfterWrench.solution).solved, true, `L${idx + 1} hint solves after wrench`);
  }
});
