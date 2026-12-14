import Logic from 'logic-solver';
import {
  BASE_MASK, canRotateTile, DIRECTIONS, evaluate, neighbor, rotateMask, tilePorts, turnsToMask, turnsToTileRotation,
} from './rules';
import type { Level } from './rules';
import type { Hint } from './hint';

export type { Hint } from './hint';

export interface OptimalSolution {
  rotations: number[];
  moves: number;
}

export interface OptimalSolveOptions {
  timeoutMs?: number;
}

interface TileChoice {
  mask: number;
  inMask: number;
  outMask: number;
  turns: number;
  symbol: string;
}

export interface SolutionCountResult {
  count: number;
  exact: boolean;
}

interface CircuitSatModel {
  solver: InstanceType<typeof Logic.Solver>;
  groupSymbols: Map<number, string[]>;
  options: TileChoice[][];
}

function buildCircuitModel(level: Level, current: readonly number[]): CircuitSatModel {
  const solver = new Logic.Solver();
  const groupSymbols = new Map<number, string[]>();
  for (const tile of level.tiles) {
    if (tile.linkGroup && canRotateTile(tile) && !groupSymbols.has(tile.linkGroup)) {
      const syms = [0, 1, 2, 3].map((turns) => `group_${tile.linkGroup}_${turns}`);
      solver.require(Logic.exactlyOne(syms));
      groupSymbols.set(tile.linkGroup, syms);
    }
  }

  const options: TileChoice[][] = level.tiles.map((tile, index) => {
    if (!canRotateTile(tile)) {
      const p = tilePorts(tile, tile.initial);
      return [{ mask: p.inMask | p.outMask, inMask: p.inMask, outMask: p.outMask, turns: 0, symbol: Logic.TRUE }];
    }
    const baseRot = ((current[index] ?? tile.initial) % 4 + 4) % 4;
    if (tile.linkGroup) {
      const syms = groupSymbols.get(tile.linkGroup)!;
      const dir = tile.linkDir === -1 ? 3 : 1;
      return [0, 1, 2, 3].map((turns) => {
        const p = tilePorts(tile, baseRot + turns * dir);
        return {
          mask: p.inMask | p.outMask,
          inMask: p.inMask,
          outMask: p.outMask,
          turns,
          symbol: syms[turns],
        };
      });
    }
    if (tile.kind === 'oneWay') {
      const choices = [0, 1, 2, 3].map((turns) => {
        const p = tilePorts(tile, baseRot + turns);
        return {
          mask: p.inMask | p.outMask,
          inMask: p.inMask,
          outMask: p.outMask,
          turns,
          symbol: `tile_${index}_${turns}`,
        };
      });
      solver.require(Logic.exactlyOne(choices.map((choice) => choice.symbol)));
      return choices;
    }
    const masks = [...new Set([0, 1, 2, 3].map((rotation) => rotateMask(BASE_MASK[tile.kind], rotation)))];
    const choices = masks.map((mask, choice) => ({
      mask,
      inMask: mask,
      outMask: mask,
      turns: turnsToMask(tile.kind, baseRot, mask),
      symbol: `tile_${index}_${choice}`,
    }));
    solver.require(Logic.exactlyOne(choices.map((choice) => choice.symbol)));
    return choices;
  });

  const supportsOut = (index: number, bit: number) =>
    Logic.or(options[index].filter((choice) => choice.outMask & bit).map((choice) => choice.symbol));
  const supportsIn = (index: number, bit: number) =>
    Logic.or(options[index].filter((choice) => choice.inMask & bit).map((choice) => choice.symbol));

  const nodeIds: string[] = [];
  const nodeCell: number[] = [];
  const nodeIndex = new Map<string, number>();
  const addNode = (key: string, cell: number) => {
    if (nodeIndex.has(key)) return nodeIndex.get(key)!;
    const id = nodeIds.length;
    nodeIds.push(key);
    nodeCell.push(cell);
    nodeIndex.set(key, id);
    return id;
  };

  level.tiles.forEach((tile, index) => {
    if (!options[index].some((choice) => choice.mask !== 0)) return;
    if (tile.kind === 'bridge') {
      addNode(`${index}:h`, index);
      addNode(`${index}:v`, index);
    } else {
      addNode(`${index}:all`, index);
    }
  });

  const triggerNodeForGate = new Map<number, number>();
  level.tiles.forEach((tile, index) => {
    if (tile.switchId !== undefined) {
      const trigNode = nodeIndex.get(`${index}:all`);
      if (trigNode !== undefined) triggerNodeForGate.set(tile.switchId, trigNode);
    }
  });
  // null = regular node; -1 = gate with missing trigger (permanently blocked); >= 0 = trigger node id
  const nodeGateTrigger: (number | null)[] = nodeCell.map((cell) => {
    const gateId = level.tiles[cell]?.gateId;
    if (gateId === undefined) return null;
    return triggerNodeForGate.get(gateId) ?? -1;
  });
  const switchCount = triggerNodeForGate.size;

  // Directed incoming adjacency: incoming[v] holds { prev: u, edge: u->v }
  const incoming: { prev: number; edge: string }[][] = nodeIds.map(() => []);
  level.tiles.forEach((tile, index) => {
    for (let direction = 0; direction < 4; direction++) {
      const next = neighbor(index, direction, level.size);
      if (next === null) continue;
      const d = DIRECTIONS[direction];
      if (!options[index].some((choice) => choice.outMask & d.bit) || !options[next].some((choice) => choice.inMask & d.opposite)) continue;
      const isHoriz = direction === 1 || direction === 3;
      const uKey = tile.kind === 'bridge' ? `${index}:${isHoriz ? 'h' : 'v'}` : `${index}:all`;
      const vKey = level.tiles[next].kind === 'bridge' ? `${next}:${isHoriz ? 'h' : 'v'}` : `${next}:all`;
      const u = nodeIndex.get(uKey);
      const v = nodeIndex.get(vKey);
      if (u === undefined || v === undefined) continue;
      const edge = `edge_${index}_to_${next}`;
      solver.require(Logic.equiv(edge, Logic.and(supportsOut(index, d.bit), supportsIn(next, d.opposite))));
      incoming[v].push({ prev: u, edge });
    }
  });

  const computeMinDist = (starts: Iterable<number>): number[] => {
    const dist = new Array<number>(nodeIds.length).fill(Infinity);
    const outgoing: number[][] = nodeIds.map(() => []);
    for (let v = 0; v < incoming.length; v++) {
      for (const e of incoming[v]) outgoing[e.prev].push(v);
    }
    const queue: number[] = [];
    for (const s of starts) {
      dist[s] = 0;
      queue.push(s);
    }
    for (let head = 0; head < queue.length; head++) {
      const u = queue[head];
      const nextDist = dist[u] + 1;
      for (const v of outgoing[u]) {
        if (nextDist < dist[v]) {
          dist[v] = nextDist;
          queue.push(v);
        }
      }
    }
    return dist;
  };

  if (!level.sources || level.sources.length === 0) {
    const sourceNode = nodeIndex.get(`${level.source}:all`);
    if (sourceNode === undefined) throw new Error(`Invalid source in level ${level.id}`);
    const minDist = computeMinDist([sourceNode]);
    const activeNodes = minDist.reduce((n, d) => n + (Number.isFinite(d) ? 1 : 0), 0);
    const maxDepth = switchCount > 0
      ? Math.min(activeNodes * (switchCount + 1), activeNodes + switchCount * 10)
      : activeNodes;

    let previous: string[] = nodeIds.map((_key, id) => (id === sourceNode && nodeGateTrigger[id] === null ? Logic.TRUE : Logic.FALSE));
    for (let depth = 1; depth < maxDepth; depth++) {
      const nextLayer = [...previous];
      for (let id = 0; id < nodeIds.length; id++) {
        if (id === sourceNode || incoming[id].length === 0 || depth < minDist[id]) continue;
        const trigNode = nodeGateTrigger[id];
        if (trigNode === -1 || (trigNode !== null && depth <= minDist[trigNode])) {
          nextLayer[id] = trigNode === -1 ? Logic.FALSE : previous[id];
          continue;
        }
        const reached = `reach_${depth}_${id}`;
        const terms = incoming[id].map(({ prev, edge }) =>
          trigNode !== null ? Logic.and(edge, previous[prev], previous[trigNode]) : Logic.and(edge, previous[prev]));
        solver.require(Logic.equiv(reached, Logic.or(previous[id], terms)));
        nextLayer[id] = reached;
      }
      previous = nextLayer;
    }

    for (const goal of level.goals) {
      const goalNode = nodeIndex.get(`${goal}:all`);
      if (goalNode === undefined) throw new Error(`Invalid goal in level ${level.id}`);
      solver.require(previous[goalNode]);
    }

    // Forbid powered wires from pointing an open output port into an adjacent pit
    for (let id = 0; id < nodeIds.length; id++) {
      if (previous[id] === Logic.FALSE) continue;
      const cell = nodeCell[id];
      const isBridge = level.tiles[cell].kind === 'bridge';
      const isBridgeH = isBridge && nodeIds[id].endsWith(':h');
      const isBridgeV = isBridge && nodeIds[id].endsWith(':v');
      for (let direction = 0; direction < 4; direction++) {
        if (isBridgeH && (direction === 0 || direction === 2)) continue;
        if (isBridgeV && (direction === 1 || direction === 3)) continue;
        const next = neighbor(cell, direction, level.size);
        if (next === null || level.tiles[next].kind !== 'pit') continue;
        const d = DIRECTIONS[direction];
        if (!options[cell].some((choice) => choice.outMask & d.bit)) continue;
        solver.require(Logic.not(Logic.and(previous[id], supportsOut(cell, d.bit))));
      }
    }

    return { solver, groupSymbols, options };
  }

  const redSourceNodes = new Set(
    level.sources.filter((s) => s.color === 'red').map((s) => nodeIndex.get(`${s.cell}:all`)).filter((id): id is number => id !== undefined),
  );
  const blueSourceNodes = new Set(
    level.sources.filter((s) => s.color === 'blue').map((s) => nodeIndex.get(`${s.cell}:all`)).filter((id): id is number => id !== undefined),
  );
  if (redSourceNodes.size === 0 || blueSourceNodes.size === 0) {
    throw new Error(`Colored circuit requires both red and blue sources in level ${level.id}`);
  }

  const redMinDist = computeMinDist(redSourceNodes);
  const blueMinDist = computeMinDist(blueSourceNodes);
  const activeColorNodes = nodeIds.reduce((n, _k, id) =>
    n + (Number.isFinite(redMinDist[id]) || Number.isFinite(blueMinDist[id]) ? 1 : 0), 0);
  const maxDepth = switchCount > 0
    ? Math.min(activeColorNodes * (switchCount + 1), activeColorNodes + switchCount * 10)
    : activeColorNodes;

  let redPrev: string[] = nodeIds.map((_key, id) => (redSourceNodes.has(id) && nodeGateTrigger[id] === null ? Logic.TRUE : Logic.FALSE));
  let bluePrev: string[] = nodeIds.map((_key, id) => (blueSourceNodes.has(id) && nodeGateTrigger[id] === null ? Logic.TRUE : Logic.FALSE));
  for (let depth = 1; depth < maxDepth; depth++) {
    const nextRed = [...redPrev];
    const nextBlue = [...bluePrev];
    for (let id = 0; id < nodeIds.length; id++) {
      if (incoming[id].length === 0) continue;
      const trigNode = nodeGateTrigger[id];
      const trigMinDist = trigNode !== null && trigNode >= 0
        ? Math.min(redMinDist[trigNode], blueMinDist[trigNode])
        : 0;
      if (trigNode !== null && depth <= trigMinDist) continue;
      const trigLit = trigNode !== null && trigNode >= 0 ? Logic.or(redPrev[trigNode], bluePrev[trigNode]) : null;
      if (!redSourceNodes.has(id) && depth >= redMinDist[id]) {
        if (trigNode === -1) {
          nextRed[id] = Logic.FALSE;
        } else {
          const r = `red_${depth}_${id}`;
          const terms = incoming[id].map(({ prev, edge }) =>
            trigLit ? Logic.and(edge, redPrev[prev], trigLit) : Logic.and(edge, redPrev[prev]));
          solver.require(Logic.equiv(r, Logic.or(redPrev[id], terms)));
          nextRed[id] = r;
        }
      }
      if (!blueSourceNodes.has(id) && depth >= blueMinDist[id]) {
        if (trigNode === -1) {
          nextBlue[id] = Logic.FALSE;
        } else {
          const b = `blue_${depth}_${id}`;
          const terms = incoming[id].map(({ prev, edge }) =>
            trigLit ? Logic.and(edge, bluePrev[prev], trigLit) : Logic.and(edge, bluePrev[prev]));
          solver.require(Logic.equiv(b, Logic.or(bluePrev[id], terms)));
          nextBlue[id] = b;
        }
      }
    }
    redPrev = nextRed;
    bluePrev = nextBlue;
  }

  // Strictly forbid red & blue sharing any conductor node (bridges keep :h and :v nodes isolated)
  for (let id = 0; id < nodeIds.length; id++) {
    if (redPrev[id] !== Logic.FALSE && bluePrev[id] !== Logic.FALSE) {
      solver.require(Logic.not(Logic.and(redPrev[id], bluePrev[id])));
    }
  }

  level.goals.forEach((goal, idx) => {
    const goalNode = nodeIndex.get(`${goal}:all`);
    if (goalNode === undefined) throw new Error(`Invalid goal in level ${level.id}`);
    const want = level.goalColors?.[idx] ?? 'red';
    solver.require(want === 'red' ? redPrev[goalNode] : bluePrev[goalNode]);
  });

  // Forbid powered red or blue wires from pointing an open output port into an adjacent pit
  for (let id = 0; id < nodeIds.length; id++) {
    if (redPrev[id] === Logic.FALSE && bluePrev[id] === Logic.FALSE) continue;
    const cell = nodeCell[id];
    const isBridge = level.tiles[cell].kind === 'bridge';
    const isBridgeH = isBridge && nodeIds[id].endsWith(':h');
    const isBridgeV = isBridge && nodeIds[id].endsWith(':v');
    for (let direction = 0; direction < 4; direction++) {
      if (isBridgeH && (direction === 0 || direction === 2)) continue;
      if (isBridgeV && (direction === 1 || direction === 3)) continue;
      const next = neighbor(cell, direction, level.size);
      if (next === null || level.tiles[next].kind !== 'pit') continue;
      const d = DIRECTIONS[direction];
      if (!options[cell].some((choice) => choice.outMask & d.bit)) continue;
      const outSym = supportsOut(cell, d.bit);
      if (redPrev[id] !== Logic.FALSE) solver.require(Logic.not(Logic.and(redPrev[id], outSym)));
      if (bluePrev[id] !== Logic.FALSE) solver.require(Logic.not(Logic.and(bluePrev[id], outSym)));
    }
  }

  return { solver, groupSymbols, options };
}

function extractRotationsFromModel(
  level: Level,
  baseCurrent: readonly number[],
  solution: any,
  groupSymbols: Map<number, string[]>,
  options: TileChoice[][],
): number[] {
  return level.tiles.map((tile, index) => {
    if (!canRotateTile(tile)) return tile.initial;
    if (tile.linkGroup) {
      const syms = groupSymbols.get(tile.linkGroup)!;
      const turns = syms.findIndex((sym) => solution.evaluate(sym));
      const dir = tile.linkDir === -1 ? 3 : 1;
      return (baseCurrent[index] + Math.max(0, turns) * dir) % 4;
    }
    const chosen = options[index].find((choice) => solution.evaluate(choice.symbol))!;
    return (baseCurrent[index] + chosen.turns) % 4;
  });
}

export function solveCircuit(level: Level, current: number[], preserve = true): number[] {
  const circuit = evaluate(level, current);
  if (circuit.solved) return [...current];

  const baseCurrent = level.tiles.map((tile, index) => (((current[index] ?? tile.initial) % 4) + 4) % 4);
  const { solver, groupSymbols, options } = buildCircuitModel(level, baseCurrent);

  let solution = solver.solve();
  if (!solution) throw new Error(`No feasible solution for level ${level.id}`);

  if (preserve) {
    const seenGroups = new Set<number>();
    const candidates = level.tiles
      .map((_tile, index) => index)
      .filter((index) => canRotateTile(level.tiles[index]))
      .sort((a, b) => Number(circuit.powered.has(b)) - Number(circuit.powered.has(a)) || a - b);

    for (const index of candidates) {
      const tile = level.tiles[index];
      let preferred: string;
      if (tile.linkGroup) {
        if (seenGroups.has(tile.linkGroup)) continue;
        seenGroups.add(tile.linkGroup);
        preferred = groupSymbols.get(tile.linkGroup)![0];
      } else {
        const curPorts = tilePorts(tile, baseCurrent[index]);
        preferred = options[index].find((choice) => choice.inMask === curPorts.inMask && choice.outMask === curPorts.outMask)!.symbol;
      }
      if (solution.evaluate(preferred)) {
        solver.require(preferred);
      } else {
        const candidate = solver.solveAssuming(preferred);
        if (candidate) {
          solver.require(preferred);
          solution = candidate;
        }
      }
    }
  }

  const rotations = extractRotationsFromModel(level, baseCurrent, solution, groupSymbols, options);
  if (!evaluate(level, rotations).solved) throw new Error('Solver returned a disconnected answer');
  return rotations;
}

export function countSolutions(
  level: Level,
  maxSolutions = 6,
  timeoutMs = 200,
): SolutionCountResult {
  const startedAt = Date.now();
  const baseCurrent = level.tiles.map((tile) => ((tile.initial % 4) + 4) % 4);
  const { solver, groupSymbols, options } = buildCircuitModel(level, baseCurrent);
  let count = 0;

  while (count < maxSolutions) {
    if (Date.now() - startedAt > timeoutMs) {
      return { count, exact: false };
    }
    const solution = solver.solve();
    if (!solution) {
      return { count, exact: true };
    }
    const rotations = extractRotationsFromModel(level, baseCurrent, solution, groupSymbols, options);
    const evaluated = evaluate(level, rotations);
    if (!evaluated.solved) {
      // Defensive guard: exclude anomalous state and keep searching
      count++;
      break;
    }
    count++;

    const activeChosenSymbols: string[] = [];
    const seenGroups = new Set<number>();
    level.tiles.forEach((tile, index) => {
      if (!canRotateTile(tile)) return;
      if (tile.linkGroup) {
        if (seenGroups.has(tile.linkGroup)) return;
        const groupActive = level.tiles.some((other, idx) => other.linkGroup === tile.linkGroup && evaluated.powered.has(idx));
        if (!groupActive) return;
        seenGroups.add(tile.linkGroup);
        const syms = groupSymbols.get(tile.linkGroup)!;
        const chosen = syms.find((sym) => solution.evaluate(sym));
        if (chosen) activeChosenSymbols.push(chosen);
        return;
      }
      if (!evaluated.powered.has(index)) return;
      const chosen = options[index].find((choice) => solution.evaluate(choice.symbol));
      if (chosen) activeChosenSymbols.push(chosen.symbol);
    });

    if (activeChosenSymbols.length === 0) {
      return { count: 1, exact: true };
    }
    solver.require(Logic.or(activeChosenSymbols.map((sym) => Logic.not(sym))));
  }

  if (Date.now() - startedAt > timeoutMs) {
    return { count, exact: false };
  }
  const hasMore = Boolean(solver.solve());
  return { count, exact: !hasMore };
}

export function solveOptimal(
  level: Level,
  current: readonly number[] = level.tiles.map((tile) => tile.initial),
  solveOptions: OptimalSolveOptions = {},
): OptimalSolution {
  const baseCurrent = level.tiles.map((tile, index) => (((current[index] ?? tile.initial) % 4) + 4) % 4);
  if (evaluate(level, baseCurrent).solved) {
    return {
      rotations: level.tiles.map((tile, index) => (canRotateTile(tile) ? baseCurrent[index] : tile.initial)),
      moves: 0,
    };
  }

  const startedAt = Date.now();
  const { timeoutMs } = solveOptions;
  const checkTimeout = () => {
    if (timeoutMs !== undefined && Date.now() - startedAt > timeoutMs) {
      throw new Error(`Optimal solver timed out after ${timeoutMs}ms for level ${level.id}`);
    }
  };

  const { solver, groupSymbols, options } = buildCircuitModel(level, baseCurrent);
  const costTerms: string[] = [];
  const costWeights: number[] = [];
  const seenGroups = new Set<number>();

  level.tiles.forEach((tile, index) => {
    if (!canRotateTile(tile)) return;
    if (tile.linkGroup) {
      if (seenGroups.has(tile.linkGroup)) return;
      seenGroups.add(tile.linkGroup);
      const syms = groupSymbols.get(tile.linkGroup)!;
      for (let turns = 1; turns <= 3; turns++) {
        costTerms.push(syms[turns]);
        costWeights.push(turns);
      }
      return;
    }
    for (const choice of options[index]) {
      if (choice.turns > 0) {
        costTerms.push(choice.symbol);
        costWeights.push(choice.turns);
      }
    }
  });

  const feasible = solver.solve();
  if (!feasible) throw new Error(`No feasible solution for level ${level.id}`);
  checkTimeout();

  const optimal = costTerms.length > 0
    ? solver.minimizeWeightedSum(feasible, costTerms, costWeights, { progress: checkTimeout })
    : feasible;
  if (!optimal) throw new Error(`Optimal solver failed for level ${level.id}`);
  checkTimeout();

  const rotations = level.tiles.map((tile, index) => {
    if (!canRotateTile(tile)) return tile.initial;
    if (tile.linkGroup) {
      const syms = groupSymbols.get(tile.linkGroup)!;
      const turns = syms.findIndex((sym) => optimal.evaluate(sym));
      if (turns < 0) throw new Error(`Missing linkGroup assignment for level ${level.id}`);
      const dir = tile.linkDir === -1 ? 3 : 1;
      return (baseCurrent[index] + turns * dir) % 4;
    }
    const chosen = options[index].find((choice) => optimal.evaluate(choice.symbol));
    if (!chosen) throw new Error(`Missing tile assignment for level ${level.id}`);
    return (baseCurrent[index] + chosen.turns) % 4;
  });

  if (!evaluate(level, rotations).solved) {
    throw new Error(`Optimal solver returned a disconnected answer for level ${level.id}`);
  }

  const moves = costTerms.length > 0 ? Number(optimal.getWeightedSum(costTerms, costWeights)) : 0;
  return { rotations, moves };
}

export function findHint(level: Level, current: number[]): Hint | null {
  const existing = evaluate(level, current);
  if (existing.solved) return null;

  // Fast path: reuse valid reference solution when it preserves currently powered sub-branches
  // (or when no bulb is lit / lit bulbs already match refSol ports), avoiding MiniSAT freezes on 7x7 boards.
  const refSol = level.tiles.map((tile, index) => (canRotateTile(tile) ? tile.solution : (current[index] ?? tile.initial)));
  let solution: number[] | null = null;
  if (evaluate(level, refSol).solved) {
    if (existing.lit.size === 0) {
      solution = refSol;
    } else {
      const hybrid = level.tiles.map((tile, index) =>
        existing.powered.has(index) && canRotateTile(tile) && !tile.linkGroup ? (current[index] ?? tile.initial) : refSol[index]);
      if (evaluate(level, hybrid).solved) {
        solution = hybrid;
      } else {
        // Check if currently lit bulbs still stay lit when adopting refSol's orientation on any mismatched powered tile
        const litPreserved = [...existing.lit].every((goalIdx) => {
          const pCur = tilePorts(level.tiles[goalIdx], current[goalIdx] ?? level.tiles[goalIdx].initial);
          const pRef = tilePorts(level.tiles[goalIdx], refSol[goalIdx]);
          return pCur.inMask === pRef.inMask;
        });
        if (litPreserved) solution = refSol;
      }
    }
  }
  if (!solution) {
    solution = solveCircuit(level, current);
  }
  const solPorts = level.tiles.map((tile, index) => tilePorts(tile, solution[index]));
  const curPorts = level.tiles.map((tile, index) => tilePorts(tile, current[index] ?? tile.initial));

  type State = { index: number; channel: 'all' | 'h' | 'v' };
  const bfsFrom = (starts: readonly number[]) => {
    const parents = new Map<string, string | null>();
    const stateMap = new Map<string, State>();
    const queue: string[] = [];
    for (const s of starts) {
      const k = `${s}:all`;
      if (parents.has(k)) continue;
      parents.set(k, null);
      stateMap.set(k, { index: s, channel: 'all' });
      queue.push(k);
    }
    for (let head = 0; head < queue.length; head++) {
      const key = queue[head];
      const { index, channel } = stateMap.get(key)!;
      DIRECTIONS.forEach((d, direction) => {
        if (channel === 'v' && (direction === 1 || direction === 3)) return;
        if (channel === 'h' && (direction === 0 || direction === 2)) return;
        if (!(solPorts[index].outMask & d.bit)) return;
        const next = neighbor(index, direction, level.size);
        if (next === null || !(solPorts[next].inMask & d.opposite)) return;
        const nextChannel: 'all' | 'h' | 'v' = level.tiles[next].kind === 'bridge'
          ? (direction === 0 || direction === 2 ? 'v' : 'h')
          : 'all';
        const nextKey = `${next}:${nextChannel}`;
        if (parents.has(nextKey)) return;
        parents.set(nextKey, key);
        stateMap.set(nextKey, { index: next, channel: nextChannel });
        queue.push(nextKey);
      });
    }
    return { parents, stateMap };
  };

  const tracePathTo = (targetCell: number, tree: { parents: Map<string, string | null>; stateMap: Map<string, State> }): number[] => {
    const path: number[] = [];
    let cursor: string | null = `${targetCell}:all`;
    while (cursor) {
      const st = tree.stateMap.get(cursor);
      if (!st) break;
      path.unshift(st.index);
      cursor = tree.parents.get(cursor) ?? null;
    }
    return path;
  };

  const firstMismatchOn = (path: readonly number[]) => path.find((index) =>
    canRotateTile(level.tiles[index])
    && (curPorts[index].inMask !== solPorts[index].inMask || curPorts[index].outMask !== solPorts[index].outMask));

  const traceHintForGoal = (bulb: number, tree: { parents: Map<string, string | null>; stateMap: Map<string, State> }): Hint | null => {
    const path = tracePathTo(bulb, tree);
    // If path to this unlit bulb crosses a closed relay gate whose switch trigger is not yet powered,
    // guide the player to complete the trigger path first!
    for (const stepCell of path) {
      const gateId = level.tiles[stepCell]?.gateId;
      if (gateId !== undefined && !existing.openGates?.has(gateId)) {
        const triggerCell = level.tiles.findIndex((t) => t.switchId === gateId);
        if (triggerCell >= 0) {
          const trigPath = tracePathTo(triggerCell, tree);
          const trigMismatch = firstMismatchOn(trigPath);
          if (trigMismatch !== undefined) {
            return {
              cell: trigMismatch,
              bulb,
              solution,
              turns: turnsToTileRotation(level.tiles[trigMismatch], current[trigMismatch], solution[trigMismatch]),
              path: trigPath,
            };
          }
        }
      }
    }
    const cell = firstMismatchOn(path);
    if (cell === undefined) return null;
    return {
      cell,
      bulb,
      solution,
      turns: turnsToTileRotation(level.tiles[cell], current[cell], solution[cell]),
      path,
    };
  };

  if (!level.sources || level.sources.length === 0) {
    const tree = bfsFrom([level.source]);
    for (const bulb of level.goals.filter((goal) => !existing.lit.has(goal))) {
      const hint = traceHintForGoal(bulb, tree);
      if (hint) return hint;
    }
    const leakWire = existing.leakEdges?.find(([w]) =>
      canRotateTile(level.tiles[w]) && (curPorts[w].inMask !== solPorts[w].inMask || curPorts[w].outMask !== solPorts[w].outMask))?.[0];
    if (leakWire !== undefined) {
      return {
        cell: leakWire,
        bulb: level.goals[0],
        solution,
        turns: turnsToTileRotation(level.tiles[leakWire], current[leakWire], solution[leakWire]),
      };
    }
    const anyChanged = level.tiles.findIndex((tile, index) =>
      canRotateTile(tile) && (curPorts[index].inMask !== solPorts[index].inMask || curPorts[index].outMask !== solPorts[index].outMask));
    if (anyChanged >= 0) {
      return {
        cell: anyChanged,
        bulb: level.goals[0],
        solution,
        turns: turnsToTileRotation(level.tiles[anyChanged], current[anyChanged], solution[anyChanged]),
      };
    }
    return null;
  }

  const redTree = bfsFrom(level.sources.filter((s) => s.color === 'red').map((s) => s.cell));
  const blueTree = bfsFrom(level.sources.filter((s) => s.color === 'blue').map((s) => s.cell));

  // First guide any closed switch trigger needed across red/blue trees before direct bulb paths
  for (let i = 0; i < level.goals.length; i++) {
    const bulb = level.goals[i];
    if (existing.lit.has(bulb)) continue;
    const want = level.goalColors?.[i] ?? 'red';
    const primaryTree = want === 'red' ? redTree : blueTree;
    const path = tracePathTo(bulb, primaryTree);
    for (const stepCell of path) {
      const gateId = level.tiles[stepCell]?.gateId;
      if (gateId !== undefined && !existing.openGates?.has(gateId)) {
        const triggerCell = level.tiles.findIndex((t) => t.switchId === gateId);
        if (triggerCell >= 0) {
          for (const trigTree of [redTree, blueTree]) {
            const trigPath = tracePathTo(triggerCell, trigTree);
            const trigMismatch = firstMismatchOn(trigPath);
            if (trigMismatch !== undefined) {
              return {
                cell: trigMismatch,
                bulb,
                solution,
                turns: turnsToTileRotation(level.tiles[trigMismatch], current[trigMismatch], solution[trigMismatch]),
                path: trigPath,
              };
            }
          }
        }
      }
    }
  }

  // Prioritize unlit goals; if all goals look right-colored yet a side branch mixes, find any rotatable tile differing from solution
  for (let i = 0; i < level.goals.length; i++) {
    const bulb = level.goals[i];
    if (existing.lit.has(bulb)) continue;
    const want = level.goalColors?.[i] ?? 'red';
    const hint = traceHintForGoal(bulb, want === 'red' ? redTree : blueTree);
    if (hint) return hint;
  }

  const leakWire = existing.leakEdges?.find(([w]) =>
    canRotateTile(level.tiles[w]) && (curPorts[w].inMask !== solPorts[w].inMask || curPorts[w].outMask !== solPorts[w].outMask))?.[0];
  if (leakWire !== undefined) {
    return {
      cell: leakWire,
      bulb: level.goals[0],
      solution,
      turns: turnsToTileRotation(level.tiles[leakWire], current[leakWire], solution[leakWire]),
    };
  }
  const anyChanged = level.tiles.findIndex((tile, index) =>
    canRotateTile(tile) && (curPorts[index].inMask !== solPorts[index].inMask || curPorts[index].outMask !== solPorts[index].outMask));
  if (anyChanged >= 0) {
    return {
      cell: anyChanged,
      bulb: level.goals[0],
      solution,
      turns: turnsToTileRotation(level.tiles[anyChanged], current[anyChanged], solution[anyChanged]),
    };
  }
  return null;
}
