import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS, difficultyScore } from '../packages/core/src/campaign';
import { checkEssentialMechanics, endlessStageProfile, evaluateLevelQuality, generateLevel } from '../packages/core/src/generate';
import { buildLevel } from '../packages/core/src/levels';
import { canRotateTile, evaluate, referenceRotations, score, threeStarPar, tilePorts, turnsToTileRotation } from '../packages/core/src/rules';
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

  // L1-25 keep boards clean of decorative rock/pit terrain; L1-20 have no locked tiles
  for (let i = 0; i < 25; i++) {
    assert.equal(LEVELS[i].tiles.some((t) => t.kind === 'rock' || t.kind === 'pit'), false, `L${i + 1} has no rock/pit`);
  }
  for (let i = 0; i < 20; i++) {
    assert.equal(LEVELS[i].tiles.some((t) => t.locked), false, `L${i + 1} has no locked wire`);
  }

  // Real-mechanic pacing milestones:
  // L1-10: pure rotation + topological forks (no switches/oneWay/links/dual-color)
  for (let i = 0; i < 10; i++) {
    assert.equal(LEVELS[i].tiles.some((t) => t.switchId !== undefined), false, `L${i + 1} has no switches`);
    assert.equal(LEVELS[i].tiles.some((t) => t.kind === 'oneWay'), false, `L${i + 1} has no oneWay`);
    assert.equal(LEVELS[i].tiles.some((t) => (t.linkGroup ?? 0) > 0), false, `L${i + 1} has no linkGroup`);
  }
  // L11 introduces switches; L16 introduces dual switches; L21 introduces oneWay + 5x5 cleanly (zero fake mechanics);
  // L29-30 previews dual-color + true insulated bridges; L31-45 returns to monochrome mastery; L46-80 full dual-color + bridge; no fake monochrome bridges anywhere.
  assert(LEVELS[10].tiles.some((t) => t.switchId !== undefined), 'L11 introduces switch nodes');
  for (let i = 15; i < 20; i++) {
    assert(LEVELS[i].tiles.filter((t) => t.switchId !== undefined).length >= 2, `L${i + 1} has dual switches`);
  }
  for (let i = 0; i < 20; i++) {
    assert.equal(LEVELS[i].tiles.some((t) => t.kind === 'oneWay'), false, `L${i + 1} has no oneWay yet`);
  }
  assert(LEVELS[20].tiles.some((t) => t.kind === 'oneWay'), 'L21 introduces oneWay');
  assert.equal(LEVELS[20].tiles.some((t) => t.locked), false, 'L21 stays clean without locked wires');

  for (let i = 0; i < 28; i++) {
    assert.equal(LEVELS[i].sources, undefined, `L${i + 1} stays monochrome`);
    assert.equal(LEVELS[i].tiles.some((t) => t.kind === 'bridge'), false, `L${i + 1} has no monochrome fake bridge`);
  }
  for (let i = 28; i <= 29; i++) {
    assert.equal(LEVELS[i].sources?.length ?? 0, 2, `L${i + 1} introduces early dual-color climax`);
    assert(LEVELS[i].tiles.some((t) => t.kind === 'bridge'), `L${i + 1} uses true dual-color bridge`);
  }
  for (let i = 30; i < 45; i++) {
    assert.equal(LEVELS[i].sources, undefined, `L${i + 1} stays monochrome`);
    assert.equal(LEVELS[i].tiles.some((t) => t.kind === 'bridge'), false, `L${i + 1} has no monochrome fake bridge`);
  }
  assert.equal(LEVELS[45].sources?.length ?? 0, 2, 'L46 resumes dual-color sources');
  assert(LEVELS[45].tiles.some((t) => t.kind === 'bridge'), 'L46 resumes true dual-color bridge');

  // L46-80 combine dual-color + bridges + oneWay + switches + linkGroups cleanly
  for (let i = 45; i < 80; i++) {
    const lv = LEVELS[i];
    assert(lv.tiles.some((t) => t.kind === 'oneWay'), `L${i + 1} has oneWay`);
    assert(lv.tiles.some((t) => t.switchId !== undefined), `L${i + 1} has switches`);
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

test('pit ground-fault leakage blocks solving in evaluate and solver until avoided or patched', () => {
  // 4x4 board: power(0,0)->E -> tee(1,0)->E+S+W -> straight(2,0)->E-W -> bulb(3,0) facing W? Wait bulb faces S (4).
  // Simpler 4x4:
  // (0,0) power(E), (1,0) tee, (2,0) elbow(W-S), (2,1) bulb(N? Wait bulb always faces S=4!)
  // So put bulb at (2,0) and power at (0,1):
  // (0,1) power(E) -> (1,1) tee [at rot=2: N+E+W -> N connects (1,0), E connects (2,1); at rot=3: N+E+S -> S leaks into pit at (1,2)!]
  //Wait: bulb at (2,0) accepts S(4), so (2,1) elbow(W-N, sol=3) feeds bulb(2,0).
  // Let's trace: (0,1) power(E=2) -> (1,1) tee -> (2,1) elbow(W-N) -> (2,0) bulb(S), plus pit at (1,0) directly above (1,1)!
  // At (1,1) tee rot=3 (N+E+S): W=0? Wait tee base ports are E+S+W (0: N=0? Let's use buildLevel!).
  const level = buildLevel({
    id: 901,
    name: '漏电测试',
    region: 1,
    size: 4,
    routes: [[[0, 2], [1, 2], [2, 2], [2, 1], [2, 0]]],
    obstacles: [],
    pits: [[1, 1]],
  }, { skipPar: true });
  const teeIdx = 2 * 4 + 1;
  level.tiles[teeIdx] = { kind: 'tee', initial: 1, solution: 0, required: true };

  // Verify base level solves cleanly with no leak (tee rot=0 = E+S+W, avoids north pit at (1,1))
  const solRots = referenceRotations(level);
  const cleanRes = evaluate(level, solRots);
  assert.equal(cleanRes.solved, true);
  assert.equal(cleanRes.pitLeaks?.size ?? 0, 0);

  // Rotate tee at (1,2) so its branch points N into pit (1,1) (rot=2 => W+N+E)
  const leakRots = [...solRots];
  leakRots[teeIdx] = 2;
  const leakRes = evaluate(level, leakRots);
  assert.equal(leakRes.lit.size, 1, 'bulb receives power yet pit leak still trips the circuit');
  assert.equal(leakRes.solved, false, 'pit leak prevents solving');
  assert.equal(leakRes.pitLeaks?.has(1 * 4 + 1), true, 'pitLeaks records leaking pit cell');
  assert.equal((leakRes.leakEdges?.length ?? 0) > 0, true, 'leakEdges records [wire, pit]');

  // Bridge unpowered perpendicular channel pointing at pit does NOT leak
  const bridgeTestLevel = buildLevel({
    id: 902,
    name: '立交无漏电',
    region: 2,
    size: 4,
    routes: [[[0, 1], [1, 1], [2, 1], [2, 0]]],
    obstacles: [],
    bridges: [[1, 1]],
    pits: [[1, 0]],
  }, { skipPar: true });
  const bridgeRes = evaluate(bridgeTestLevel, referenceRotations(bridgeTestLevel));
  assert.equal(bridgeRes.solved, true, 'unpowered vertical channel on bridge does not leak into north pit');
  assert.equal(bridgeRes.pitLeaks?.size ?? 0, 0);

  // Solver & hint never propose leaking configuration; patch tool clears pit leak
  const solved = solveCircuit(level, leakRots);
  assert(solved !== null);
  assert.equal(evaluate(level, solved).pitLeaks?.size ?? 0, 0);
  const opt = solveOptimal(level);
  assert(opt.moves >= 1);
  assert.equal(evaluate(level, opt.rotations).solved, true);
  const hint = findHint(level, leakRots);
  assert(hint !== null);
  assert.equal(evaluate(level, hint.solution).solved, true);

  const patchLevel = {
    ...level,
    tiles: level.tiles.map((t, i) => (i === teeIdx ? { ...t, initial: 1 } : { ...t, initial: t.solution })),
  };
  const session = new GameSession(defaultProgress(), () => {}, true);
  session.addTool('patch', 1);
  session.startRun('daily', patchLevel);
  // Rotate tee from initial=1 -> rot=2 (leaking into pit while lighting bulb)
  assert.equal(session.rotate(teeIdx), true);
  assert.equal(session.circuit.lit.size, 1);
  assert.equal(session.circuit.pitLeaks?.has(1 * 4 + 1), true);
  assert.equal(session.circuit.solved, false);
  assert.equal(session.useTool('patch', 1 * 4 + 1), true);
  assert.equal(session.circuit.pitLeaks?.size ?? 0, 0);
  assert.equal(session.circuit.solved, true, 'patching leaking pit clears leak and completes circuit');
});

test('counter-rotating heterogeneous linkGroup preserves turns, hints, shuffle, and wrench cleanup', () => {
  const level = buildLevel({
    id: 903,
    name: '异型反向联动',
    region: 1,
    size: 4,
    routes: [[[0, 2], [1, 2], [2, 2], [2, 1], [2, 0]]],
    obstacles: [],
    linkGroups: [[[1, 2], [2, 2]]], // straight at (1,2), elbow at (2,2)
    reverseLinks: [[2, 2]],
  }, { skipPar: true });

  const sIdx = 2 * 4 + 1; // straight, linkDir = undefined (+1)
  const eIdx = 2 * 4 + 2; // elbow, linkDir = -1 (-1)
  assert.equal(level.tiles[sIdx].linkGroup, 1);
  assert.equal(level.tiles[eIdx].linkGroup, 1);
  assert.equal(level.tiles[eIdx].linkDir, -1);

  const session = new GameSession(defaultProgress(), () => {}, true);
  session.addTool('wrench', 1);
  session.startRun('daily', level);

  const beforeS = session.rotations[sIdx];
  const beforeE = session.rotations[eIdx];
  assert.equal(session.rotate(sIdx), true);
  assert.equal(session.rotations[sIdx], (beforeS + 1) % 4, 'positive link tile rotates CW');
  assert.equal(session.rotations[eIdx], (beforeE + 3) % 4, 'reverse link tile rotates CCW');

  // Solver & hint agree with exact turnsToTileRotation even on heterogeneous straight+elbow counter-link
  const opt = solveOptimal(level);
  assert(opt.moves >= 1);
  assert.equal(evaluate(level, opt.rotations).solved, true);
  assert(countSolutions(level, 4).count >= 1);

  session.startRun('daily', level);
  const hint = findHint(session.level, session.rotations);
  assert(hint !== null);
  assert.equal(evaluate(session.level, hint.solution).solved, true);

  // Shuffle keeps board valid; wrench detaches linkDir cleanly
  assert.equal(session.shuffle(), true);
  assert.equal(session.useTool('wrench', eIdx), true);
  assert.equal(session.level.tiles[eIdx].linkGroup, undefined);
  assert.equal(session.level.tiles[eIdx].linkDir, undefined);
});

test('0 道具可解门禁: 80 关全部关卡纯靠旋转必可通关，0 道具使用率达成三星', () => {
  assert.equal(LEVELS.length, 80);
  for (const level of LEVELS) {
    // 1. Reference solution must solve without leaks or tool usage
    const ref = referenceRotations(level);
    const ev = evaluate(level, ref);
    assert.equal(ev.solved, true, `L${level.id} reference solution must be solved`);
    assert.equal(ev.pitLeaks?.size ?? 0, 0, `L${level.id} reference solution must not leak into pits`);
    assert.equal(ev.mixed?.size ?? 0, 0, `L${level.id} reference solution must not mix colors`);

    // 2. Structural non-dependency on tools:
    // - Rock tiles must never be traversed or powered (no need for drill)
    // - Pit tiles must never receive open conductor ports (no need for patch)
    // - Locked tiles must remain in their original orientation (no need for wrench)
    for (let i = 0; i < level.tiles.length; i++) {
      const tile = level.tiles[i];
      if (tile.kind === 'rock') {
        assert.equal(ev.powered.has(i), false, `L${level.id} rock at cell ${i} must not be powered`);
      }
      if (tile.kind === 'pit') {
        assert.equal(ev.powered.has(i), false, `L${level.id} pit at cell ${i} must not be powered`);
      }
      if (tile.locked) {
        assert.equal(ref[i], tile.initial, `L${level.id} locked tile at cell ${i} must stay in initial rotation`);
      }
    }

    // 3. Optimal solver finds solution with 0 tools and matching par
    const opt = solveOptimal(level);
    assert(opt.moves >= 1, `L${level.id} has valid optimal moves`);
    assert.equal(evaluate(level, opt.rotations).solved, true, `L${level.id} optimal solution solves cleanly`);

    // 4. Simulated session with tools = 0 must reach 3 stars with pure rotations
    const progress = defaultProgress();
    progress.tools = { drill: 0, patch: 0, wrench: 0 };
    const session = new GameSession(progress, () => {}, true);
    session.load(level.id - 1);
    for (let c = 0; c < level.tiles.length; c++) {
      const tile = level.tiles[c];
      if (!canRotateTile(tile)) continue;
      const turns = turnsToTileRotation(tile, session.rotations[c], opt.rotations[c]);
      for (let t = 0; t < turns; t++) {
        session.rotate(c);
      }
    }
    assert.equal(session.circuit.solved, true, `L${level.id} session must be solved`);
    assert.equal(session.toolsUsedThisLevel, 0, `L${level.id} tools used must be 0`);
    assert.equal(session.earned, 3, `L${level.id} must achieve 3 stars with 0 tools (moves=${session.moves}, par=${session.threeStarTarget})`);
  }
});

test('假解度与 gap 门禁: 随手转不可通关、初始不预解、分支代价差 (gap >= 2)、存在诱导性假解', () => {
  assert.equal(LEVELS.length, 80);
  let falseSolutionCount = 0;

  for (const level of LEVELS) {
    // 1. Initial board must NOT be pre-solved
    const initRots = level.tiles.map((t) => t.initial);
    const initEval = evaluate(level, initRots);
    assert.equal(initEval.solved, false, `L${level.id} must not be already solved at initial state`);

    // 2. Par & Move Gap: Tutorial L1-3 teaches rotation; L4-80 must enforce par >= 2
    if (level.id >= 4) {
      assert(level.par >= 2, `L${level.id} par (${level.par}) must be >= 2`);
    }

    // 3. Single-click brute force failure: 1 click from initial state never solves (L4-80)
    if (level.id >= 4) {
      for (let i = 0; i < level.tiles.length; i++) {
        if (!canRotateTile(level.tiles[i])) continue;
        const probe = [...initRots];
        probe[i] = (probe[i] + 1) % 4;
        assert.equal(evaluate(level, probe).solved, false, `L${level.id} must not be solved in a single click on cell ${i}`);
      }
    }

    // 4. 假解度 (Near-miss trap / Partial-solution presence):
    // Levels beyond pure tutorial (L4-80) must possess near-miss states where the circuit partially lights up
    // or activates a switch/gate, proving the puzzle presents tempting false paths rather than a trivial straight line
    let hasFalseSolution = false;
    const ref = level.tiles.map((t) => t.solution);
    for (let i = 0; i < level.tiles.length; i++) {
      if (!canRotateTile(level.tiles[i])) continue;
      for (let r = 1; r <= 3; r++) {
        const probe = [...ref];
        probe[i] = (probe[i] + r) % 4;
        const ev = evaluate(level, probe);
        if (!ev.solved && (ev.lit.size > 0 || (ev.pitLeaks && ev.pitLeaks.size > 0) || (ev.litSwitches && ev.litSwitches.size > 0))) {
          hasFalseSolution = true;
          break;
        }
      }
      if (hasFalseSolution) break;
    }
    if (hasFalseSolution) falseSolutionCount++;
  }

  // 100% of levels L4-80 (77 levels) contain genuine near-miss false solution states
  assert(falseSolutionCount >= 77, `All non-tutorial levels must feature deceptive near-miss states (${falseSolutionCount}/80)`);
});

test('Phase 2 pacing: L4-10 tight decisions, L11-20 smooth par + dual switches + story names, L26-30 real rock shortcuts, pit leaks & dual-color bridge climax', () => {
  // 1. L4-L10 keep crisp optimal decisions (par <= 8, unique/tight solution count <= 2)
  for (let i = 3; i <= 9; i++) {
    const lv = LEVELS[i];
    const sols = countSolutions(lv, 4, 250);
    assert(sols.count <= 2, `L${lv.id} (${lv.name}) tight solution count (${sols.count} <= 2)`);
    assert(lv.par >= 4 && lv.par <= 8, `L${lv.id} smooth par=${lv.par}`);
  }

  // 2. L11-L20 smooth par (no L12 par=13 spike), dual switches by L16-20, story-driven names
  for (let i = 10; i <= 19; i++) {
    const lv = LEVELS[i];
    assert(!/^街角 \d+$/.test(lv.name), `L${lv.id} uses story name instead of generic Street index: ${lv.name}`);
    assert(lv.par <= 11, `L${lv.id} smooth par (${lv.par} <= 11)`);
    const swCount = lv.tiles.filter((t) => t.switchId !== undefined).length;
    assert.equal(swCount, i >= 15 ? 2 : 1, `L${lv.id} switch count`);
  }

  // 3. L26, L28, L30 rocks form real spatial shortcuts when drilled
  for (const idx of [25, 27, 29]) {
    const lv = LEVELS[idx];
    const rockCell = lv.tiles.findIndex((t) => t.kind === 'rock');
    assert(rockCell >= 0, `L${lv.id} has interactive rock`);
    const drilledLevel = {
      ...lv,
      tiles: lv.tiles.map((t, i) => (i === rockCell ? { kind: 'cross' as const, initial: 0, solution: 0, required: false } : { ...t })),
    };
    const optDrilled = solveOptimal(drilledLevel);
    assert(optDrilled.moves < lv.par, `L${lv.id} drilling rock opens real shortcut (${optDrilled.moves} < ${lv.par})`);
  }

  // 4. L27-L30 pits sit adjacent to active paths and trigger real pitLeaks when mis-rotated
  for (const idx of [26, 27, 28, 29]) {
    const lv = LEVELS[idx];
    const ref = referenceRotations(lv);
    let leakCount = 0;
    for (let c = 0; c < lv.tiles.length; c++) {
      if (!canRotateTile(lv.tiles[c])) continue;
      for (let r = 1; r <= 3; r++) {
        const probe = [...ref];
        probe[c] = (probe[c] + r) % 4;
        if ((evaluate(lv, probe).pitLeaks?.size ?? 0) > 0) leakCount++;
      }
    }
    assert(leakCount >= 1, `L${lv.id} pit triggers real leakage on mis-rotation (leakCount=${leakCount})`);
  }

  // 5. L29-30 deliver early dual-color + true insulated bridge climax cleanly
  for (const idx of [28, 29]) {
    const lv = LEVELS[idx];
    assert.equal(lv.sources?.length, 2, `L${lv.id} has red + blue sources`);
    assert(lv.tiles.some((t) => t.kind === 'bridge'), `L${lv.id} features true insulated bridge`);
    const ev = evaluate(lv, referenceRotations(lv));
    assert.equal(ev.solved, true);
    assert.equal(ev.mixed?.size ?? 0, 0);
  }
});


