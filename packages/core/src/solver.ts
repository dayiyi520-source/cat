import Logic from 'logic-solver';
import { BASE_MASK, canRotateTile, DIRECTIONS, evaluate, neighbor, rotateMask, tileMask, turnsToMask } from './rules';
import type { Level } from './rules';
import type { Hint } from './hint';

export type { Hint } from './hint';

export function solveCircuit(level: Level, current: number[], preserve = true): number[] {
  const circuit = evaluate(level, current);
  if (circuit.solved) return [...current];

  const solver = new Logic.Solver();
  const groupSymbols = new Map<number, string[]>();
  for (const tile of level.tiles) {
    if (tile.linkGroup && canRotateTile(tile) && !groupSymbols.has(tile.linkGroup)) {
      const syms = [0, 1, 2, 3].map((turns) => `group_${tile.linkGroup}_${turns}`);
      solver.require(Logic.exactlyOne(syms));
      groupSymbols.set(tile.linkGroup, syms);
    }
  }

  const options = level.tiles.map((tile, index) => {
    if (!canRotateTile(tile)) {
      return [{ mask: tileMask(tile, tile.initial), symbol: Logic.TRUE }];
    }
    if (tile.linkGroup) {
      const syms = groupSymbols.get(tile.linkGroup)!;
      const baseRot = current[index] ?? tile.initial;
      return [0, 1, 2, 3].map((turns) => ({
        mask: rotateMask(BASE_MASK[tile.kind], baseRot + turns),
        symbol: syms[turns],
      }));
    }
    const masks = [...new Set([0, 1, 2, 3].map((rotation) => rotateMask(BASE_MASK[tile.kind], rotation)))];
    const choices = masks.map((mask, choice) => ({ mask, symbol: `tile_${index}_${choice}` }));
    solver.require(Logic.exactlyOne(choices.map((choice) => choice.symbol)));
    return choices;
  });

  const supports = (index: number, bit: number) =>
    Logic.or(options[index].filter((choice) => choice.mask & bit).map((choice) => choice.symbol));

  const nodeIds: string[] = [];
  const nodeIndex = new Map<string, number>();
  const addNode = (key: string) => {
    if (nodeIndex.has(key)) return nodeIndex.get(key)!;
    const id = nodeIds.length;
    nodeIds.push(key);
    nodeIndex.set(key, id);
    return id;
  };

  level.tiles.forEach((tile, index) => {
    if (!options[index].some((choice) => choice.mask !== 0)) return;
    if (tile.kind === 'bridge') {
      addNode(`${index}:h`);
      addNode(`${index}:v`);
    } else {
      addNode(`${index}:all`);
    }
  });

  const adjacency: { next: number; edge: string }[][] = nodeIds.map(() => []);
  level.tiles.forEach((tile, index) => {
    [1, 2].forEach((direction) => {
      const next = neighbor(index, direction, level.size);
      if (next === null) return;
      const d = DIRECTIONS[direction];
      if (!options[index].some((choice) => choice.mask & d.bit) || !options[next].some((choice) => choice.mask & d.opposite)) return;
      const uKey = tile.kind === 'bridge' ? `${index}:${direction === 1 ? 'h' : 'v'}` : `${index}:all`;
      const vKey = level.tiles[next].kind === 'bridge' ? `${next}:${direction === 1 ? 'h' : 'v'}` : `${next}:all`;
      const u = nodeIndex.get(uKey);
      const v = nodeIndex.get(vKey);
      if (u === undefined || v === undefined) return;
      const edge = `edge_${index}_${next}`;
      solver.require(Logic.equiv(edge, Logic.and(supports(index, d.bit), supports(next, d.opposite))));
      adjacency[u].push({ next: v, edge });
      adjacency[v].push({ next: u, edge });
    });
  });

  const sourceNode = nodeIndex.get(`${level.source}:all`);
  if (sourceNode === undefined) throw new Error(`Invalid source in level ${level.id}`);

  let previous: string[] = nodeIds.map((_key, id) => (id === sourceNode ? Logic.TRUE : Logic.FALSE));
  for (let depth = 1; depth < nodeIds.length; depth++) {
    const nextLayer = [...previous];
    for (let id = 0; id < nodeIds.length; id++) {
      if (id === sourceNode) continue;
      const reached = `reach_${depth}_${id}`;
      solver.require(Logic.equiv(
        reached,
        Logic.or(previous[id], adjacency[id].map(({ next, edge }) => Logic.and(edge, previous[next]))),
      ));
      nextLayer[id] = reached;
    }
    previous = nextLayer;
  }

  for (const goal of level.goals) {
    const goalNode = nodeIndex.get(`${goal}:all`);
    if (goalNode === undefined) throw new Error(`Invalid goal in level ${level.id}`);
    solver.require(previous[goalNode]);
  }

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
        preferred = options[index].find((choice) => choice.mask === circuit.masks[index])!.symbol;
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

  const rotations = level.tiles.map((tile, index) => {
    if (!canRotateTile(tile)) return tile.initial;
    if (tile.linkGroup) {
      const syms = groupSymbols.get(tile.linkGroup)!;
      const turns = syms.findIndex((sym) => solution.evaluate(sym));
      return ((current[index] ?? tile.initial) + Math.max(0, turns)) % 4;
    }
    const mask = options[index].find((choice) => solution.evaluate(choice.symbol))!.mask;
    return (current[index] + turnsToMask(tile.kind, current[index], mask)) % 4;
  });

  if (!evaluate(level, rotations).solved) throw new Error('Solver returned a disconnected answer');
  return rotations;
}

export function findHint(level: Level, current: number[]): Hint | null {
  const existing = evaluate(level, current);
  if (existing.solved) return null;
  const solution = solveCircuit(level, current);
  const completed = evaluate(level, solution);

  type State = { index: number; channel: 'all' | 'h' | 'v' };
  const startKey = `${level.source}:all`;
  const parents = new Map<string, string | null>([[startKey, null]]);
  const stateMap = new Map<string, State>([[startKey, { index: level.source, channel: 'all' }]]);
  const queue: string[] = [startKey];

  for (let head = 0; head < queue.length; head++) {
    const key = queue[head];
    const { index, channel } = stateMap.get(key)!;
    DIRECTIONS.forEach((d, direction) => {
      if (channel === 'v' && (direction === 1 || direction === 3)) return;
      if (channel === 'h' && (direction === 0 || direction === 2)) return;
      const next = neighbor(index, direction, level.size);
      if (next === null || !(completed.masks[index] & d.bit) || !(completed.masks[next] & d.opposite)) return;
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

  for (const bulb of level.goals.filter((goal) => !existing.lit.has(goal))) {
    const path: number[] = [];
    let cursor: string | null = `${bulb}:all`;
    while (cursor) {
      const st = stateMap.get(cursor);
      if (!st) break;
      path.unshift(st.index);
      cursor = parents.get(cursor) ?? null;
    }
    const cell = path.find((index) => canRotateTile(level.tiles[index]) && existing.masks[index] !== completed.masks[index]);
    if (cell !== undefined) {
      return {
        cell,
        bulb,
        solution,
        turns: turnsToMask(level.tiles[cell].kind, current[cell], completed.masks[cell]),
        path,
      };
    }
  }
  return null;
}
