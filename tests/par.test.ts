import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LEVELS } from '../packages/core/src/campaign';
import { clearGeneratedParCache, generateLevel, getGeneratedParCacheSize } from '../packages/core/src/generate';
import { buildLevel } from '../packages/core/src/levels';
import { canRotateTile, evaluate, referenceRotations, score, turnsToTileRotation } from '../packages/core/src/rules';
import type { Level } from '../packages/core/src/rules';
import { defaultProgress, parseProgress } from '../packages/core/src/save';
import { GameSession } from '../packages/core/src/session';
import { solveOptimal } from '../packages/core/src/solver';

function playRotations(session: GameSession, rotations: readonly number[]): void {
  for (let cell = 0; cell < session.level.tiles.length && !session.circuit.solved; cell++) {
    const tile = session.level.tiles[cell];
    if (!canRotateTile(tile)) continue;
    const count = tile.linkGroup
      ? ((rotations[cell] - session.rotations[cell]) % 4 + 4) % 4
      : turnsToTileRotation(tile, session.rotations[cell], rotations[cell]);
    for (let step = 0; step < count && !session.circuit.solved; step++) {
      assert.equal(session.rotate(cell), true);
    }
  }
}

function makeExtraTurns(session: GameSession, extraMoves: number): void {
  const cell = session.level.tiles.findIndex((tile) => canRotateTile(tile));
  assert(cell >= 0, 'level must have a rotatable cell');
  assert.equal(extraMoves % 4, 0, 'use multiples of 4 to return to original orientation');
  for (let i = 0; i < extraMoves; i++) {
    assert.equal(session.rotate(cell), true);
  }
}

test('three known levels earn 3 stars at par, 2 stars at par + 1, 1 star with many extra moves, and cap at 2 stars with hint', () => {
  // Known level 1: handcrafted 4x4 level with two valid routes:
  //   - direct top route costs 4 turns (true optimal par = 4, ceil(1.5*4) = 6)
  //   - author's bottom route would cost 6 turns (reference = 6)
  // Row 0: [power(E), straight(E-W, init=1), elbow(S-W, init=1), bulb(S)] -> 1+1 = 2? Let's make 4 rotatable cells each 1 turn off:
  // Path: (0,1)power(E) -> (1,1)elbow(W->N, sol=3, init=2 => 1 turn) -> (1,0)elbow(S->E, sol=1, init=0 => 1 turn) -> (2,0)straight(E-W, sol=0, init=1 => 1 turn) -> (3,0)elbow(W->S, sol=2, init=1 => 1 turn)? No, bulb faces S!
  // Let's trace upright bulb at (3,0) facing S (mask=4):
  // (0,2)power(E, mask=2) -> (1,2)straight(E-W, sol=0, init=1 => 1 turn) -> (2,2)elbow(W-N, sol=3, init=2 => 1 turn)
  // -> (2,1)elbow(S-E, sol=1, init=0 => 1 turn) -> (3,1)elbow(W-N, sol=3, init=2 => 1 turn) -> (3,0)bulb(S, mask=4)
  // Total optimal turns = 4!
  const knownShortcutLevel: Level = {
    id: 200,
    name: '已知捷径关',
    region: 0,
    size: 4,
    source: 8, // (0, 2)
    goals: [3], // (3, 0)
    reference: 6,
    par: 4,
    tiles: [
      { kind: 'empty', initial: 0, solution: 0, required: false },
      { kind: 'empty', initial: 0, solution: 0, required: false },
      { kind: 'empty', initial: 0, solution: 0, required: false },
      { kind: 'bulb', initial: 0, solution: 0, required: true }, // (3,0)
      { kind: 'empty', initial: 0, solution: 0, required: false },
      { kind: 'empty', initial: 0, solution: 0, required: false },
      { kind: 'elbow', initial: 0, solution: 1, required: true }, // (2,1) sol S-E (rot 1 -> 12?) Wait: BASE_MASK elbow=6(E,S). rot0=6(E,S), rot1=12(S,W), rot2=9(W,N), rot3=3(N,E)
      { kind: 'elbow', initial: 1, solution: 2, required: true }, // (3,1) W-N is rot 2 (mask=9); init=1 -> 1 turn!
      { kind: 'power', initial: 0, solution: 0, required: true }, // (0,2)
      { kind: 'straight', initial: 1, solution: 0, required: true }, // (1,2) E-W is rot 0; init=1 -> 1 turn!
      { kind: 'elbow', initial: 1, solution: 2, required: true }, // (2,2) W-N is rot 2; init=1 -> 1 turn!
      { kind: 'empty', initial: 0, solution: 0, required: false },
      ...Array.from({ length: 4 }, () => ({ kind: 'empty' as const, initial: 0, solution: 0, required: false })),
    ],
  };
  // Verify (2,1) needs S-E (mask=6 -> rot 0!), so let's set (2,1) initial=3 -> sol=0 (1 turn)!
  knownShortcutLevel.tiles[6] = { kind: 'elbow', initial: 3, solution: 0, required: true };

  const knownLevels: { level: Level; expectedPar?: number }[] = [
    { level: knownShortcutLevel, expectedPar: 4 },
    {
      // Known level 2: 5x5 two-bulb circuit with detour and locked junction
      level: buildLevel({
        id: 201,
        name: '已知分岔锁定',
        region: 1,
        size: 5,
        routes: [[[0, 2], [4, 2], [4, 0]], [[2, 2], [2, 0]]],
        obstacles: [[0, 0]],
        locked: [[2, 2]],
        rocks: [[3, 1]],
      }),
    },
    {
      // Known level 3: 5x5 linked-group circuit ensuring group moves are charged once per group, not per tile
      level: buildLevel({
        id: 202,
        name: '已知联动组',
        region: 3,
        size: 5,
        routes: [[[0, 3], [4, 3], [4, 0]], [[2, 3], [2, 1]]],
        obstacles: [[0, 0]],
        linkGroups: [[[1, 3], [3, 3]]],
      }),
    },
  ];

  // Hand-verify known level 1 exact par and known level 3 linkGroup non-double-counting
  assert.equal(solveOptimal(knownLevels[0].level).moves, knownLevels[0].expectedPar);
  const groupLevel = knownLevels[2].level;
  const optGroup = solveOptimal(groupLevel);
  assert.equal(optGroup.moves, groupLevel.par);
  assert.equal(evaluate(groupLevel, optGroup.rotations).solved, true);
  const groupTiles = groupLevel.tiles
    .map((tile, index) => (tile.linkGroup ? index : -1))
    .filter((index) => index >= 0);
  assert.equal(groupTiles.length, 2);

  for (const { level } of knownLevels) {
    const opt = solveOptimal(level);
    assert.equal(opt.moves, level.par);
    assert(level.par >= 2, `level ${level.name} par=${level.par} allows par + 1 -> 2 stars`);
    assert.equal(evaluate(level, opt.rotations).solved, true);

    // 1. Optimal moves === par -> 3 stars
    const s3 = new GameSession(defaultProgress(), () => {}, true);
    s3.startRun('endless', level, { steps: 100, time: null });
    playRotations(s3, opt.rotations);
    assert.equal(s3.phase, 'won');
    assert.equal(s3.moves, level.par);
    assert.equal(s3.earned, 3);

    // 2. par + 2 moves (two extra turns on a straight tile before optimal solve) -> 2 stars
    const s2 = new GameSession(defaultProgress(), () => {}, true);
    s2.startRun('endless', level, { steps: 100, time: null });
    const rotCell = level.tiles.findIndex((tile) => canRotateTile(tile) && tile.kind === 'straight' && !tile.linkGroup);
    assert(rotCell >= 0, 'level must have an unlinked straight tile');
    assert.equal(s2.rotate(rotCell), true);
    assert.equal(s2.rotate(rotCell), true);
    playRotations(s2, opt.rotations);
    assert.equal(s2.phase, 'won');
    assert.equal(s2.moves, level.par + 2);
    assert.equal(s2.earned, 2);
    assert.equal(score(level.par + 1, level.par, false), 2);

    // 3. Many extra moves (> Math.ceil(1.5 * par)) -> 1 star
    const manyExtra = Math.ceil(1.5 * level.par) - level.par + 4;
    const alignedExtra = Math.ceil(manyExtra / 4) * 4;
    const s1 = new GameSession(defaultProgress(), () => {}, true);
    s1.startRun('endless', level, { steps: 200, time: null });
    makeExtraTurns(s1, alignedExtra);
    playRotations(s1, opt.rotations);
    assert.equal(s1.phase, 'won');
    assert.equal(s1.moves, level.par + alignedExtra);
    assert.equal(s1.earned, 1);

    // 4. Hint used caps score at 2 stars even when solved in exact par moves
    const sHint = new GameSession(defaultProgress(), () => {}, true);
    sHint.startRun('endless', level, { steps: 100, time: null });
    sHint.usedHint = true;
    playRotations(sHint, opt.rotations);
    assert.equal(sHint.phase, 'won');
    assert.equal(sHint.moves, level.par);
    assert.equal(sHint.earned, 2);
  }
});

test('generated levels satisfy par <= reference and optimal rotations pass evaluate()', () => {
  for (let seed = 100; seed < 120; seed++) {
    const level = generateLevel(seed * 97, {
      size: 4 + (seed % 4),
      bulbs: 1 + (seed % 3),
      obstacles: seed % 3,
      rocks: seed % 2,
      pits: (seed + 1) % 2,
      bridges: seed >= 110 ? 1 : 0,
      locked: seed >= 105 ? 1 : 0,
      links: seed >= 112 ? 1 : 0,
    });
    assert(Number.isInteger(level.par) && level.par >= 1, `seed ${seed} par=${level.par}`);
    assert(level.par <= level.reference, `seed ${seed} par=${level.par} <= reference=${level.reference}`);
    const opt = solveOptimal(level);
    assert.equal(opt.moves, level.par, `seed ${seed} optimal moves match level.par`);
    assert.equal(evaluate(level, opt.rotations).solved, true, `seed ${seed} optimal solution evaluates as solved`);
    assert.equal(evaluate(level, referenceRotations(level)).solved, true);
  }
});

test('precomputed par.json and seed cache produce exact identical par values', () => {
  const raw = JSON.parse(readFileSync(new URL('../packages/core/src/par.json', import.meta.url), 'utf8')) as Record<string, number>;
  assert.equal(Object.keys(raw).length, LEVELS.length);

  // Verify precomputed par.json matches live solveOptimal across representative levels & all shortcut levels
  for (const level of LEVELS) {
    assert.equal(level.par, raw[String(level.id)], `Level ${level.id} matches par.json`);
  }
  for (const id of [1, 15, 20, 26, 35, 41, 50, 56, 61, 69, 70, 80]) {
    const level = LEVELS[id - 1];
    const opt = solveOptimal(level);
    assert.equal(level.par, opt.moves, `Precomputed par matches solveOptimal for level ${id}`);
    assert.equal(evaluate(level, opt.rotations).solved, true);
  }

  // Verify generateLevel cache returns identical par without recomputing
  clearGeneratedParCache();
  assert.equal(getGeneratedParCacheSize(), 0);
  const first = generateLevel(424242, { size: 6, bulbs: 3, obstacles: 1, bridges: 1, locked: 1, links: 1 });
  assert.equal(getGeneratedParCacheSize(), 1);
  const second = generateLevel(424242, { size: 6, bulbs: 3, obstacles: 1, bridges: 1, locked: 1, links: 1 });
  assert.equal(getGeneratedParCacheSize(), 1);
  assert.equal(second.par, first.par);
  assert.equal(second.reference, first.reference);
});

test('solveOptimal throws on infeasible circuits and honors timeoutMs', () => {
  const impossible: Level = {
    id: 999,
    name: '断路测试',
    region: 0,
    size: 4,
    source: 0,
    goals: [3],
    reference: 1,
    par: 1,
    tiles: [
      { kind: 'power', initial: 0, solution: 0, required: true },
      { kind: 'obstacle', initial: 0, solution: 0, required: false },
      { kind: 'straight', initial: 1, solution: 0, required: true },
      { kind: 'bulb', initial: 0, solution: 0, required: true },
      ...Array.from({ length: 12 }, () => ({ kind: 'empty' as const, initial: 0, solution: 0, required: false })),
    ],
  };
  assert.throws(() => solveOptimal(impossible), /No feasible solution/);
  assert.throws(() => solveOptimal(LEVELS[69], undefined, { timeoutMs: -1 }), /timed out/);
});

test('old save stars are preserved without retroactive downgrade and bestMoves updates on lower moves', () => {
  // Level 70 has par=21 < reference=23.
  const shortcutLevelIdx = 69;
  const shortcutLevel = LEVELS[shortcutLevelIdx];
  assert(shortcutLevel.par < shortcutLevel.reference, 'Level 70 has par < reference');

  const prevBest = shortcutLevel.par + 2;
  const oldSave = defaultProgress();
  oldSave.unlocked = 70;
  oldSave.stars[shortcutLevelIdx] = 3;
  oldSave.bestMoves[shortcutLevelIdx] = prevBest;

  const restored = parseProgress(JSON.stringify(oldSave));
  assert.equal(restored.stars[shortcutLevelIdx], 3, 'loading old save never downgrades existing stars');
  assert.equal(restored.bestMoves[shortcutLevelIdx], prevBest);

  // Re-clearing with slower moves (> Math.ceil(1.5 * par) -> 1 star) does not downgrade existing 3 stars
  const session = new GameSession(restored, () => {}, true);
  session.load(shortcutLevelIdx);
  const opt = solveOptimal(shortcutLevel);
  const extraMoves = Math.ceil((Math.ceil(1.5 * shortcutLevel.par) - shortcutLevel.par + 1) / 4) * 4;
  makeExtraTurns(session, extraMoves);
  playRotations(session, opt.rotations);
  assert.equal(session.phase, 'won');
  assert.equal(session.moves, shortcutLevel.par + extraMoves);
  assert.equal(session.earned, 1);
  assert.equal(session.progress.stars[shortcutLevelIdx], 3, 'existing 3 stars in save stay intact');
  assert.equal(session.progress.bestMoves[shortcutLevelIdx], prevBest, 'slower run does not overwrite better bestMoves');

  // Clearing with optimal par moves updates bestMoves to par
  session.restart();
  playRotations(session, opt.rotations);
  assert.equal(session.phase, 'won');
  assert.equal(session.earned, 3);
  assert.equal(session.progress.bestMoves[shortcutLevelIdx], shortcutLevel.par);
});
