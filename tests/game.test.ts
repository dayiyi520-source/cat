import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS } from '../packages/core/src/campaign';
import { BASE_MASK, canRotateTile, evaluate, isRotatable, referenceRotations, rotateMask, score, threeStarPar, turnsToMask, turnsToTileRotation } from '../packages/core/src/rules';
import { GameSession } from '../packages/core/src/session';
import { ECONOMY_COSTS } from '../packages/core/src/economy';
import { CAT_ACCESSORIES, CAT_POSES, defaultProgress, parseProgress, loadProgress, saveProgress, SKINS } from '../packages/core/src/save';
import type { ProgressStore } from '../packages/core/src/save';
import { findHint, solveCircuit, solveOptimal } from '../packages/core/src/solver';

function unlocked() {
  const progress = defaultProgress();
  progress.unlocked = LEVELS.length;
  return progress;
}

function finish(session: GameSession, rotations = referenceRotations(session.level)) {
  for (let cell = 0; cell < session.level.tiles.length && session.phase !== 'won'; cell++) {
    const tile = session.level.tiles[cell];
    if (!canRotateTile(tile)) continue;
    const count = turnsToTileRotation(tile, session.rotations[cell], rotations[cell]);
    for (let step = 0; step < count && !session.circuit.solved; step++) session.rotate(cell);
  }
}

test('all 80 campaign boards start unsolved, have a validated solution and correct reference moves', () => {
  assert.equal(LEVELS.length, 80);
  for (const level of LEVELS) {
    assert(level.size >= 4 && level.size <= 7, `Level ${level.id} size`);
    assert(Math.abs(level.size - (4 + level.region)) <= 1, `Level ${level.id} grows gradually`);
    const expectedSources = level.sources?.length ?? 1;
    assert.equal(level.tiles.filter((tile) => tile.kind === 'power').length, expectedSources, `Level ${level.id} power count`);
    assert(level.goals.length > 0);
    if (level.sources) {
      for (const s of level.sources) assert.equal(level.tiles[s.cell].initial, 0, `Power upright in level ${level.id}`);
    } else {
      assert.equal(level.tiles[level.source].initial, 0, `Power upright in level ${level.id}`);
    }
    for (const goal of level.goals) assert.equal(level.tiles[goal].initial, 0, `Bulb upright in level ${level.id}`);
    assert.equal(evaluate(level, level.tiles.map((tile) => tile.initial)).solved, false, `Initial level ${level.id}`);
    assert.equal(evaluate(level, referenceRotations(level)).solved, true, `Solution level ${level.id}`);
    const seenGroups = new Set<number>();
    const reference = level.tiles.reduce((sum, tile) => {
      if (!tile.required || !canRotateTile(tile)) return sum;
      if (tile.linkGroup) {
        if (seenGroups.has(tile.linkGroup)) return sum;
        seenGroups.add(tile.linkGroup);
        return sum + turnsToTileRotation(tile, tile.initial, tile.solution);
      }
      return sum + turnsToTileRotation(tile, tile.initial, tile.solution);
    }, 0);
    assert.equal(level.reference, reference);
    assert(level.reference > 0);
    assert(level.par > 0 && level.par <= level.reference, `Level ${level.id} par=${level.par} <= reference=${level.reference}`);
    const session = new GameSession(unlocked());
    session.load(level.id - 1);
    let wins = 0;
    session.subscribe((change) => { if (change.type === 'win') wins++; });
    finish(session);
    assert.equal(session.phase, 'won', `Playable solution ${level.id}`);
    assert.equal(session.earned, score(session.moves, session.threeStarTarget, false));
    assert.equal(wins, 1, `One completion event ${level.id}`);
    assert.equal(session.rotate(level.source), false);
    if (level.par < level.reference) {
      const optSession = new GameSession(unlocked());
      optSession.load(level.id - 1);
      finish(optSession, solveOptimal(level).rotations);
      assert.equal(optSession.phase, 'won');
      assert.equal(optSession.moves, level.par);
      assert.equal(optSession.earned, 3);
    }
  }
});

test('rotations are clockwise and straight-wire symmetry costs only one click', () => {
  assert.equal(rotateMask(1, 1), 2);
  assert.equal(rotateMask(2, 1), 4);
  assert.equal(rotateMask(4, 1), 8);
  assert.equal(rotateMask(8, 1), 1);
  assert.equal(turnsToMask('straight', 1, 10), 1);
});

test('rotate updates connectivity and moves; restart clears attempt state', () => {
  const session = new GameSession(defaultProgress());
  const initial = [...session.rotations];
  const cell = session.level.tiles.findIndex((tile) => isRotatable(tile.kind));
  assert(session.rotate(cell));
  assert.equal(session.moves, 1);
  assert.notDeepEqual(session.rotations, initial);
  session.restart();
  assert.deepEqual(session.rotations, initial);
  assert.equal(session.moves, 0);
  assert.equal(session.usedHint, false);
  assert.equal(session.phase, 'playing');
  assert.deepEqual([...session.circuit.powered], [...evaluate(session.level, initial).powered]);
});

test('fixed objects cannot rotate; overlays and level selection block the board', () => {
  const session = new GameSession(defaultProgress());
  const cell = session.level.tiles.findIndex((tile) => isRotatable(tile.kind));
  assert.equal(session.rotate(session.level.source), false);
  assert.equal(session.rotate(session.level.goals[0]), false);
  assert.equal(session.moves, 0);
  session.setOverlay('settings');
  assert.equal(session.rotate(cell), false);
  session.setOverlay(null);
  session.openLevels();
  assert.equal(session.rotate(cell), false);
  session.returnToGame();
  assert.equal(session.rotate(cell), true);
  assert.equal(session.load(39), false);
});

test('star boundaries, hint cap, retained best result and unlocking', () => {
  assert.equal(score(10, 10, false), 3);
  assert.equal(score(15, 10, false), 2);
  assert.equal(score(16, 10, false), 1);
  assert.equal(score(2, 2, true), 2);
  const session = new GameSession(defaultProgress());
  session.usedHint = true;
  finish(session);
  assert.equal(session.progress.stars[0], 2);
  assert.equal(session.progress.unlocked, 2);
  session.restart();
  finish(session);
  assert.equal(session.progress.stars[0], 3);
  session.restart();
  session.usedHint = true;
  finish(session);
  assert.equal(session.progress.stars[0], 3);

  // First 3 campaign levels relax 3-star threshold to par + 2; level 4+ uses exact par
  assert.equal(threeStarPar(LEVELS[0].par, 1, true), LEVELS[0].par + 2);
  assert.equal(threeStarPar(LEVELS[2].par, 3, true), LEVELS[2].par + 2);
  assert.equal(threeStarPar(LEVELS[3].par, 4, true), LEVELS[3].par);
  assert.equal(threeStarPar(LEVELS[9].par, 10, true), LEVELS[9].par);
  assert.equal(threeStarPar(LEVELS[10].par, 11, true), LEVELS[10].par);
  assert.equal(threeStarPar(LEVELS[0].par, 1, false), LEVELS[0].par);
  const relaxed = new GameSession(unlocked());
  relaxed.load(0);
  assert.equal(relaxed.threeStarTarget, relaxed.level.par + 2);
  assert.equal(score(relaxed.level.par + 2, relaxed.threeStarTarget, false), 3);
  assert.equal(score(relaxed.level.par + 3, relaxed.threeStarTarget, false), 2);
  relaxed.load(3);
  assert.equal(relaxed.threeStarTarget, relaxed.level.par);
  assert.equal(score(relaxed.level.par + 1, relaxed.threeStarTarget, false), 2);
  relaxed.load(10);
  assert.equal(relaxed.threeStarTarget, relaxed.level.par);
  assert.equal(score(relaxed.level.par + 1, relaxed.threeStarTarget, false), 2);
});

test('SAT hints find feasible solutions without auto-rotating, and stale hints are discarded', () => {
  for (const id of [1, 21, 41, 61, 80]) {
    const level = LEVELS[id - 1];
    const current = level.tiles.map((tile) => tile.initial);
    const started = Date.now();
    const hint = findHint(level, current)!;
    assert(hint, `Hint ${id}`);
    assert(isRotatable(level.tiles[hint.cell].kind));
    assert(!evaluate(level, current).lit.has(hint.bulb));
    assert(evaluate(level, hint.solution).solved);
    assert(hint.turns > 0);
    console.log(`Hint for level ${id}: ${Date.now() - started}ms`);
  }
  const session = new GameSession(defaultProgress());
  const initial = [...session.rotations];
  const hint = findHint(session.level, session.rotations)!;
  assert(Array.isArray(hint.path) && hint.path.length >= 2);
  assert.equal(hint.path![0], session.level.source);
  assert.equal(hint.path![hint.path!.length - 1], hint.bulb);
  assert(hint.path!.includes(hint.cell));
  const revision = session.revision;
  assert(session.applyHint(hint, revision));
  assert.deepEqual(session.rotations, initial);
  assert.equal(session.moves, 0);
  assert.equal(session.usedHint, true);
  session.rotate(hint.cell);
  assert.equal(session.applyHint(hint, revision), false);
});

test('victory accepts actual connectivity rather than matching the reference artwork orientations', () => {
  const level = LEVELS[26];
  const solution = solveCircuit(level, level.tiles.map((tile) => tile.initial), false);
  assert(evaluate(level, solution).solved);
  const session = new GameSession(unlocked());
  session.load(26);
  finish(session, solution);
  assert.equal(session.phase, 'won');
});

test('corrupt or unavailable save fields recover safely and locked cosmetics stay locked', () => {
  assert.deepEqual(parseProgress('{broken'), defaultProgress());
  assert.deepEqual(parseProgress('null'), defaultProgress());
  const saved = parseProgress(JSON.stringify({ version: 1, unlocked: 999, stars: [-2,5], skin: 'rose', resume: { level: 0, rotations: [90] } }));
  assert.equal(saved.unlocked, 1);
  assert.equal(saved.skin, 'sunlight');
  assert.equal(saved.resume, null);
  assert(saved.stars.every((stars) => stars === 0));
  const legacy120 = parseProgress(JSON.stringify({ version: 1, unlocked: 110, stars: Array.from({ length: 120 }, () => 3) }));
  assert.equal(legacy120.unlocked, LEVELS.length);
  assert.equal(legacy120.stars.length, LEVELS.length);
  const session = new GameSession(defaultProgress());
  const cell = session.level.tiles.findIndex((tile) => isRotatable(tile.kind));
  session.rotate(cell);
  let raw = '';
  const persisted = new GameSession(defaultProgress(), (progress) => { raw = JSON.stringify(progress); });
  persisted.rotate(cell);
  const restored = new GameSession(parseProgress(raw));
  assert.deepEqual(restored.rotations, persisted.rotations);
  assert.equal(restored.moves, persisted.moves);
  assert.equal(restored.setSkin('rose'), false);
});

test('each authored board also produces a hint from a different current orientation', () => {
  for (const level of LEVELS) {
    const groupDeltas = new Map<number, number>();
    const current = level.tiles.map((tile, index) => {
      if (!canRotateTile(tile)) return tile.initial;
      if (tile.linkGroup) {
        if (!groupDeltas.has(tile.linkGroup)) groupDeltas.set(tile.linkGroup, (tile.linkGroup * 3 + level.id) % 4);
        return (tile.initial + groupDeltas.get(tile.linkGroup)!) % 4;
      }
      return (tile.initial + index * 7 + level.id * 11) % 4;
    });
    if (evaluate(level, current).solved) continue;
    const hint = findHint(level, current);
    assert(hint, `Current-state hint ${level.id}`);
    assert(evaluate(level, hint.solution).solved);
    assert(canRotateTile(level.tiles[hint.cell]));
    assert(!evaluate(level, current).lit.has(hint.bulb));
  }
});

test('bulb skin level unlock thresholds survive serialization and enforce campaign progress', () => {
  for (const skin of SKINS) {
    for (const levels of skin.unlockLevel === 0 ? [0] : [skin.unlockLevel - 1, skin.unlockLevel]) {
      const progress = unlocked();
      progress.unlocked = levels + 1;
      const session = new GameSession(progress);
      assert.equal(session.setSkin(skin.id), levels >= skin.unlockLevel);
      const restored = parseProgress(JSON.stringify(session.progress));
      assert.equal(restored.skin, levels >= skin.unlockLevel ? skin.id : 'sunlight');
    }
  }
});

test('storage adapter round-trips attempts and preferences, and quota or access failures stay recoverable', () => {
  let stored: string | null = null;
  let broken = false;
  const store: ProgressStore = {
    read: () => {
      if (broken) throw new Error('Access denied');
      return stored;
    },
    write: (value) => {
      if (broken) throw new Error('Quota exceeded');
      stored = value;
      return true;
    },
  };
  const session = new GameSession(defaultProgress(), (progress) => saveProgress(progress, store));
  const cell = session.level.tiles.findIndex((tile) => isRotatable(tile.kind));
  session.rotate(cell);
  session.setMuted(true);
  session.setReducedMotion(true);
  const restored = new GameSession(loadProgress(store));
  assert.deepEqual(restored.rotations, session.rotations);
  assert.equal(restored.moves, 1);
  assert.equal(restored.progress.muted, true);
  assert.equal(restored.progress.reducedMotion, true);
  broken = true;
  assert.equal(saveProgress(session.progress, store), false);
  assert.deepEqual(loadProgress(store), defaultProgress());
});

test('generated campaign levels follow each region profile', () => {
  const generated = LEVELS.filter((level) => (level.id - 1) % 20 >= 10);
  assert.equal(generated.length, 40);
  for (const level of generated) {
    if (level.region === 1) {
      assert(level.goals.length >= 2, `campus ${level.id} branches`);
      assert(level.tiles.some((tile) => tile.switchId !== undefined), `campus ${level.id} introduces switch`);
    }
    if (level.region === 2) {
      assert(level.tiles.some((tile) => tile.kind === 'obstacle'), `station ${level.id} detours`);
      assert(level.tiles.some((tile) => tile.kind === 'oneWay'), `station ${level.id} uses oneWay`);
    }
    if (level.region === 3) {
      assert(level.goals.length >= 2, `square ${level.id} multi-bulb`);
      assert.equal(level.sources?.length, 2, `square ${level.id} uses dual-color`);
    }
    if (level.region === 0) assert(level.goals.length <= 2, `street ${level.id} stays simple`);
  }
});

test('locked wires, insulated bridges, linked groups and cat cosmetics work end-to-end', () => {
  const session = new GameSession(unlocked());
  // Locked level
  const lockedLevelIdx = LEVELS.findIndex((lvl) => lvl.tiles.some((t) => t.locked));
  assert(lockedLevelIdx >= 0, 'Campaign has locked levels');
  session.load(lockedLevelIdx);
  const lockedIdx = session.level.tiles.findIndex((t) => t.locked);
  assert(lockedIdx >= 0);
  assert.equal(session.rotate(lockedIdx), false);

  // Bridge level (Region 3 level 46, dual-color insulated bridge)
  const bridgeLevel = LEVELS[45];
  assert.equal(bridgeLevel.sources?.length ?? 0, 2);
  const bridgeIdx = bridgeLevel.tiles.findIndex((t) => t.kind === 'bridge');
  assert(bridgeIdx >= 0);
  const res = evaluate(bridgeLevel, referenceRotations(bridgeLevel));
  assert(res.solved);
  assert.deepEqual(res.poweredChannels.get(bridgeIdx), { h: true, v: true });

  // Linked group level (Region 4 level 61)
  session.load(60);
  const linkedIdx = session.level.tiles.findIndex((t) => (t.linkGroup ?? 0) > 0);
  assert(linkedIdx >= 0);
  const groupId = session.level.tiles[linkedIdx].linkGroup!;
  const groupIndices = session.level.tiles.map((t, i) => t.linkGroup === groupId ? i : -1).filter((i) => i >= 0);
  const before = groupIndices.map((i) => session.rotations[i]);
  assert.equal(session.rotate(linkedIdx), true);
  assert.deepEqual(
    groupIndices.map((i) => session.rotations[i]),
    before.map((r, pos) => (r + (session.level.tiles[groupIndices[pos]].linkDir === -1 ? 3 : 1)) % 4),
  );

  // Cat accessories and poses purchase & persist
  const acc = CAT_ACCESSORIES.find((a) => a.costCoins > 0)!;
  const pose = CAT_POSES.find((p) => p.costCoins > 0)!;
  assert.equal(session.buyOrEquipAccessory(acc.id), false);
  session.addCoins(acc.costCoins + pose.costCoins);
  assert.equal(session.buyOrEquipAccessory(acc.id), true);
  assert.equal(session.buyOrEquipPose('victory', pose.id), true);
  const restored = parseProgress(JSON.stringify(session.progress));
  assert.equal(restored.catAccessory, acc.id);
  assert.equal(restored.catVictoryPose, pose.id);
});

test('goBack returns to origin screen (home vs game) and tactical tools modify working board safely', () => {
  const session = new GameSession(unlocked());
  // Entered levels from home -> goBack returns home
  session.openHome();
  assert.equal(session.screen, 'home');
  session.openLevels();
  assert.equal(session.screen, 'levels');
  session.goBack();
  assert.equal(session.screen, 'home');

  // Entered levels from game -> goBack returns to game
  session.load(0);
  assert.equal(session.screen, 'game');
  session.openLevels();
  session.goBack();
  assert.equal(session.screen, 'game');

  // Drill rock -> turns into cross without mutating base LEVELS
  const rockLevelIdx = LEVELS.findIndex((lvl) => lvl.tiles.some((t) => t.kind === 'rock'));
  assert(rockLevelIdx >= 0, 'Campaign has rock levels');
  session.load(rockLevelIdx);
  const rockCell = session.level.tiles.findIndex((t) => t.kind === 'rock');
  const drillsBefore = session.progress.tools.drill;
  assert.equal(session.useTool('drill', rockCell), true);
  assert.equal(session.level.tiles[rockCell].kind, 'cross');
  assert.equal(session.progress.tools.drill, drillsBefore - 1);
  assert.equal(LEVELS[rockLevelIdx].tiles[rockCell].kind, 'rock');
  session.restart();
  assert.equal(session.level.tiles[rockCell].kind, 'rock');

  // Patch pit -> turns into cross
  const pitLevelIdx = LEVELS.findIndex((lvl) => lvl.tiles.some((t) => t.kind === 'pit'));
  assert(pitLevelIdx >= 0, 'Campaign has pit levels');
  session.load(pitLevelIdx);
  const pitCell = session.level.tiles.findIndex((t) => t.kind === 'pit');
  assert.equal(session.useTool('patch', pitCell), true);
  assert.equal(session.level.tiles[pitCell].kind, 'cross');
  assert.equal(LEVELS[pitLevelIdx].tiles[pitCell].kind, 'pit');

  // Wrench locked & linkGroup
  const lockedToolLevelIdx = LEVELS.findIndex((lvl) => lvl.tiles.some((t) => t.locked));
  assert(lockedToolLevelIdx >= 0, 'Campaign has locked levels');
  session.load(lockedToolLevelIdx);
  const lockedCell = session.level.tiles.findIndex((t) => t.locked);
  assert.equal(session.useTool('wrench', lockedCell), true);
  assert.equal(session.level.tiles[lockedCell].locked, false);
  assert.equal(LEVELS[lockedToolLevelIdx].tiles[lockedCell].locked, true);

  // Buying tools requires coins
  assert.equal(session.buyTool('drill'), false);
  session.addCoins(ECONOMY_COSTS.tools.drill);
  assert.equal(session.buyTool('drill'), true);
  assert.equal(session.progress.coins, 0);
});

test('tactical tools cap at 2 uses per level attempt, persist across resume, and reset on restart or load', () => {
  const session = new GameSession(unlocked());
  session.addTool('wrench', 5);
  session.addTool('drill', 5);
  session.addTool('patch', 5);

  const findTargets = (lvl: typeof LEVELS[number]) =>
    lvl.tiles
      .map((t, i) => (t.locked || (t.linkGroup ?? 0) > 0 ? { tool: 'wrench' as const, i } : t.kind === 'rock' ? { tool: 'drill' as const, i } : t.kind === 'pit' ? { tool: 'patch' as const, i } : null))
      .filter((x): x is { tool: 'wrench' | 'drill' | 'patch'; i: number } => x !== null);

  const twoTargetIdx = LEVELS.findIndex((lvl) => findTargets(lvl).length >= 2);
  assert(twoTargetIdx >= 0, 'campaign has a level with at least 2 tool targets');
  session.load(twoTargetIdx);
  const targets = findTargets(session.level);
  assert.equal(session.maxToolsPerLevel, 2);
  assert.equal(session.toolsRemainingThisLevel, 2);

  assert.equal(session.useTool(targets[0].tool, targets[0].i), true);
  assert.equal(session.toolsUsedThisLevel, 1);
  assert.equal(session.toolsRemainingThisLevel, 1);

  // Resume serialization preserves toolsUsed
  const saved = parseProgress(JSON.stringify(session.progress));
  assert.equal(saved.resume?.toolsUsed, 1);
  const resumed = new GameSession(saved);
  assert.equal(resumed.toolsUsedThisLevel, 1);
  assert.equal(resumed.toolsRemainingThisLevel, 1);

  assert.equal(session.useTool(targets[1].tool, targets[1].i), true);
  assert.equal(session.toolsUsedThisLevel, 2);
  assert.equal(session.toolsRemainingThisLevel, 0);

  // Restart resets tool counter
  session.restart();
  assert.equal(session.toolsUsedThisLevel, 0);
  assert.equal(session.toolsRemainingThisLevel, 2);

  // 3rd tool usage on a 3-target board is strictly blocked by cap = 2
  session.startRun('endless', {
    id: 999,
    name: 'Cap Check',
    region: 2,
    size: 4,
    source: 0,
    goals: [15],
    reference: 3,
    par: 3,
    tiles: [
      { kind: 'power', initial: 0, solution: 0, required: true },
      { kind: 'rock', initial: 0, solution: 0, required: false },
      { kind: 'pit', initial: 0, solution: 0, required: false },
      { kind: 'rock', initial: 0, solution: 0, required: false },
      ...Array.from({ length: 11 }, () => ({ kind: 'empty' as const, initial: 0, solution: 0, required: false })),
      { kind: 'bulb', initial: 0, solution: 0, required: true },
    ],
  }, { steps: 10, time: 30 }, 0);
  assert.equal(session.useTool('drill', 1), true);
  assert.equal(session.useTool('patch', 2), true);
  assert.equal(session.toolsRemainingThisLevel, 0);
  assert.equal(session.canUseTool('drill', 3), false);
  assert.equal(session.useTool('drill', 3), false);
});
