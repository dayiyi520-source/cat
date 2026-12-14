export type TileKind = 'power' | 'straight' | 'elbow' | 'tee' | 'cross' | 'bridge' | 'bulb' | 'obstacle' | 'rock' | 'pit' | 'empty' | 'oneWay';
export type ToolKind = 'drill' | 'patch' | 'wrench';
export type Coordinate = readonly [number, number];
export type CircuitColor = 'red' | 'blue';
export type BulbColorState = 'off' | CircuitColor | 'mixed';

export interface ColoredSource {
  cell: number;
  color: CircuitColor;
}

export interface Tile {
  kind: TileKind;
  initial: number;
  solution: number;
  required: boolean;
  locked?: boolean;
  linkGroup?: number;
  linkDir?: 1 | -1;
  switchId?: number;
  gateId?: number;
}

export interface Level {
  id: number;
  name: string;
  region: number;
  size: number;
  tiles: Tile[];
  source: number;
  sources?: ColoredSource[];
  goals: number[];
  goalColors?: CircuitColor[];
  reference: number;
  par: number;
}

export const DIRECTIONS = [
  { bit: 1, opposite: 4, dx: 0, dy: -1 },
  { bit: 2, opposite: 8, dx: 1, dy: 0 },
  { bit: 4, opposite: 1, dx: 0, dy: 1 },
  { bit: 8, opposite: 2, dx: -1, dy: 0 },
] as const;

export const BASE_MASK: Record<TileKind, number> = {
  power: 2, straight: 10, elbow: 6, tee: 14, cross: 15, bridge: 15, bulb: 4, obstacle: 0, rock: 0, pit: 0, empty: 0, oneWay: 10,
};

export function isRotatable(kind: TileKind): boolean {
  return kind === 'straight' || kind === 'elbow' || kind === 'tee' || kind === 'oneWay';
}

export function canRotateTile(tile: Pick<Tile, 'kind' | 'locked'>): boolean {
  return isRotatable(tile.kind) && !tile.locked;
}

export function linkedCells(level: Level, cell: number): number[] {
  const group = level.tiles[cell]?.linkGroup;
  if (!group) return [cell];
  const cells: number[] = [];
  level.tiles.forEach((tile, index) => {
    if (tile.linkGroup === group && canRotateTile(tile)) cells.push(index);
  });
  return cells.length ? cells : [cell];
}

export function rotateMask(mask: number, turns: number): number {
  for (let i = 0; i < ((turns % 4 + 4) % 4); i++) mask = ((mask << 1) & 15) | (mask >> 3);
  return mask;
}

export function tileMask(tile: Tile, rotation: number): number {
  return rotateMask(BASE_MASK[tile.kind], canRotateTile(tile) ? rotation : tile.initial);
}

export interface TilePorts {
  inMask: number;
  outMask: number;
}

export function tilePorts(tile: Pick<Tile, 'kind' | 'initial' | 'locked'>, rotation: number): TilePorts {
  const rot = ((canRotateTile(tile) ? rotation : tile.initial) % 4 + 4) % 4;
  if (tile.kind === 'oneWay') {
    // rot 0: West(8) -> East(2), rot 1: North(1) -> South(4), rot 2: East(2) -> West(8), rot 3: South(4) -> North(1)
    return {
      inMask: rotateMask(8, rot),
      outMask: rotateMask(2, rot),
    };
  }
  const mask = rotateMask(BASE_MASK[tile.kind], rot);
  return { inMask: mask, outMask: mask };
}

export function rotationForOneWay(inBit: number, outBit: number): number {
  for (let rot = 0; rot < 4; rot++) {
    if (rotateMask(8, rot) === inBit && rotateMask(2, rot) === outBit) return rot;
  }
  throw new Error(`Unsupported oneWay flow in=${inBit} out=${outBit}`);
}

export function rotationForMask(kind: TileKind, mask: number): number {
  for (let rotation = 0; rotation < 4; rotation++) {
    if (rotateMask(BASE_MASK[kind], rotation) === mask) return rotation;
  }
  throw new Error(`Unsupported ${kind} interface mask ${mask}`);
}

export function turnsToMask(kind: TileKind, current: number, mask: number): number {
  for (let steps = 0; steps < 4; steps++) {
    if (rotateMask(BASE_MASK[kind], current + steps) === mask) return steps;
  }
  return 0;
}

export function turnsToTileRotation(tile: Pick<Tile, 'kind' | 'linkGroup' | 'linkDir'>, current: number, targetRot: number): number {
  const cur = ((current % 4) + 4) % 4;
  const tgt = ((targetRot % 4) + 4) % 4;
  if (tile.linkGroup) return tile.linkDir === -1 ? (cur - tgt + 4) % 4 : (tgt - cur + 4) % 4;
  if (tile.kind === 'oneWay') return (tgt - cur + 4) % 4;
  return turnsToMask(tile.kind, cur, rotateMask(BASE_MASK[tile.kind], tgt));
}

export function neighbor(index: number, direction: number, size: number): number | null {
  const d = DIRECTIONS[direction];
  const x = index % size + d.dx;
  const y = Math.floor(index / size) + d.dy;
  return x < 0 || y < 0 || x >= size || y >= size ? null : y * size + x;
}

export interface ChannelPower {
  h: boolean;
  v: boolean;
}

export interface Circuit {
  powered: Set<number>;
  poweredChannels: Map<number, ChannelPower>;
  lit: Set<number>;
  solved: boolean;
  masks: number[];
  edges: [number, number][];
  redReach?: Set<number>;
  blueReach?: Set<number>;
  redChannels?: Map<number, ChannelPower>;
  blueChannels?: Map<number, ChannelPower>;
  mixed?: Set<number>;
  pitLeaks?: Set<number>;
  leakEdges?: [number, number][];
  bulbStates?: Map<number, BulbColorState>;
  litSwitches?: Set<number>;
  openGates?: Set<number>;
}

type Channel = 'all' | 'h' | 'v';

function traverseColorSources(
  level: Level,
  ports: readonly TilePorts[],
  startCells: readonly number[],
  openGates: ReadonlySet<number>,
): {
  cells: Set<number>;
  channels: Map<number, ChannelPower>;
  stateKeys: Set<string>;
  edges: [number, number][];
  pitLeaks: Set<number>;
  leakEdges: [number, number][];
} {
  const cells = new Set<number>();
  const channels = new Map<number, ChannelPower>();
  const visited = new Set<string>();
  const queue: { index: number; channel: Channel }[] = [];
  const edgeKeys = new Set<string>();
  const edges: [number, number][] = [];
  const pitLeaks = new Set<number>();
  const leakEdgeKeys = new Set<string>();
  const leakEdges: [number, number][] = [];

  const mark = (index: number, channel: Channel) => {
    cells.add(index);
    const entry = channels.get(index) ?? { h: false, v: false };
    if (channel === 'all' || channel === 'h') entry.h = true;
    if (channel === 'all' || channel === 'v') entry.v = true;
    channels.set(index, entry);
  };

  for (const start of startCells) {
    const startGate = level.tiles[start]?.gateId;
    if (startGate !== undefined && !openGates.has(startGate)) continue;
    const key = `${start}:all`;
    if (visited.has(key)) continue;
    visited.add(key);
    mark(start, 'all');
    queue.push({ index: start, channel: 'all' });
  }

  for (let head = 0; head < queue.length; head++) {
    const { index, channel } = queue[head];
    DIRECTIONS.forEach((d, direction) => {
      if (channel === 'v' && (direction === 1 || direction === 3)) return;
      if (channel === 'h' && (direction === 0 || direction === 2)) return;
      if (!(ports[index].outMask & d.bit)) return;
      const next = neighbor(index, direction, level.size);
      if (next === null) return;
      if (level.tiles[next].kind === 'pit') {
        pitLeaks.add(next);
        const lk = `${index}->${next}`;
        if (!leakEdgeKeys.has(lk)) {
          leakEdgeKeys.add(lk);
          leakEdges.push([index, next]);
        }
        return;
      }
      if (!(ports[next].inMask & d.opposite)) return;
      const nextGate = level.tiles[next].gateId;
      if (nextGate !== undefined && !openGates.has(nextGate)) return;
      const a = Math.min(index, next);
      const b = Math.max(index, next);
      const edgeKey = `${a}:${b}`;
      if (!edgeKeys.has(edgeKey)) {
        edgeKeys.add(edgeKey);
        edges.push([a, b]);
      }
      const nextChannel: Channel = level.tiles[next].kind === 'bridge'
        ? (direction === 0 || direction === 2 ? 'v' : 'h')
        : 'all';
      const stateKey = `${next}:${nextChannel}`;
      if (!visited.has(stateKey)) {
        visited.add(stateKey);
        mark(next, nextChannel);
        queue.push({ index: next, channel: nextChannel });
      }
    });
  }

  return { cells, channels, stateKeys: visited, edges, pitLeaks, leakEdges };
}

export function evaluate(level: Level, rotations: readonly number[]): Circuit {
  const ports = level.tiles.map((tile, index) => tilePorts(tile, rotations[index] ?? tile.initial));
  const masks = ports.map((p) => p.inMask | p.outMask);
  const switchIndices: { index: number; switchId: number }[] = [];
  let hasGate = false;
  level.tiles.forEach((tile, index) => {
    if (tile.switchId !== undefined) switchIndices.push({ index, switchId: tile.switchId });
    if (tile.gateId !== undefined) hasGate = true;
  });
  const hasSwitches = switchIndices.length > 0 || hasGate;
  const openGates = new Set<number>();
  const litSwitches = new Set<number>();

  if (!level.sources || level.sources.length === 0) {
    let mono = traverseColorSources(level, ports, [level.source], openGates);
    if (hasSwitches) {
      for (let round = 0; round <= switchIndices.length; round++) {
        let openedNew = false;
        for (const sw of switchIndices) {
          if (mono.cells.has(sw.index)) {
            litSwitches.add(sw.switchId);
            if (!openGates.has(sw.switchId)) {
              openGates.add(sw.switchId);
              openedNew = true;
            }
          }
        }
        if (!openedNew) break;
        mono = traverseColorSources(level, ports, [level.source], openGates);
      }
    }
    const lit = new Set(level.goals.filter((index) => mono.cells.has(index)));
    return {
      powered: mono.cells,
      poweredChannels: mono.channels,
      lit,
      masks,
      edges: mono.edges,
      solved: lit.size === level.goals.length && mono.pitLeaks.size === 0,
      ...(mono.pitLeaks.size > 0 ? { pitLeaks: mono.pitLeaks, leakEdges: mono.leakEdges } : {}),
      ...(hasSwitches ? { litSwitches, openGates } : {}),
    };
  }

  const redStarts = level.sources.filter((s) => s.color === 'red').map((s) => s.cell);
  const blueStarts = level.sources.filter((s) => s.color === 'blue').map((s) => s.cell);
  let red = traverseColorSources(level, ports, redStarts, openGates);
  let blue = traverseColorSources(level, ports, blueStarts, openGates);
  if (hasSwitches) {
    for (let round = 0; round <= switchIndices.length; round++) {
      let openedNew = false;
      for (const sw of switchIndices) {
        const hasRed = red.cells.has(sw.index);
        const hasBlue = blue.cells.has(sw.index);
        if ((hasRed || hasBlue) && !(hasRed && hasBlue)) {
          litSwitches.add(sw.switchId);
          if (!openGates.has(sw.switchId)) {
            openGates.add(sw.switchId);
            openedNew = true;
          }
        }
      }
      if (!openedNew) break;
      red = traverseColorSources(level, ports, redStarts, openGates);
      blue = traverseColorSources(level, ports, blueStarts, openGates);
    }
  }

  const powered = new Set<number>([...red.cells, ...blue.cells]);
  const poweredChannels = new Map<number, ChannelPower>();
  for (const [cell, ch] of red.channels) {
    poweredChannels.set(cell, { h: ch.h, v: ch.v });
  }
  for (const [cell, ch] of blue.channels) {
    const prev = poweredChannels.get(cell) ?? { h: false, v: false };
    poweredChannels.set(cell, { h: prev.h || ch.h, v: prev.v || ch.v });
  }

  const edgeMap = new Set<string>();
  const edges: [number, number][] = [];
  for (const [a, b] of [...red.edges, ...blue.edges]) {
    const k = `${a}:${b}`;
    if (!edgeMap.has(k)) {
      edgeMap.add(k);
      edges.push([a, b]);
    }
  }

  const mixed = new Set<number>();
  for (const stateKey of red.stateKeys) {
    if (blue.stateKeys.has(stateKey)) {
      const cell = Number(stateKey.slice(0, stateKey.indexOf(':')));
      mixed.add(cell);
    }
  }

  const bulbStates = new Map<number, BulbColorState>();
  const lit = new Set<number>();
  level.goals.forEach((goal, idx) => {
    const want: CircuitColor = level.goalColors?.[idx] ?? 'red';
    const hasRed = red.cells.has(goal);
    const hasBlue = blue.cells.has(goal);
    const state: BulbColorState = hasRed && hasBlue ? 'mixed' : hasRed ? 'red' : hasBlue ? 'blue' : 'off';
    bulbStates.set(goal, state);
    if (state === want && !mixed.has(goal)) {
      lit.add(goal);
    }
  });

  const pitLeaks = new Set<number>([...red.pitLeaks, ...blue.pitLeaks]);
  const leakEdgeMap = new Set<string>();
  const leakEdges: [number, number][] = [];
  for (const [from, pitCell] of [...red.leakEdges, ...blue.leakEdges]) {
    const lk = `${from}->${pitCell}`;
    if (!leakEdgeMap.has(lk)) {
      leakEdgeMap.add(lk);
      leakEdges.push([from, pitCell]);
    }
  }

  return {
    powered,
    poweredChannels,
    lit,
    masks,
    edges,
    solved: lit.size === level.goals.length && mixed.size === 0 && pitLeaks.size === 0,
    redReach: red.cells,
    blueReach: blue.cells,
    redChannels: red.channels,
    blueChannels: blue.channels,
    mixed,
    ...(pitLeaks.size > 0 ? { pitLeaks, leakEdges } : {}),
    bulbStates,
    ...(hasSwitches ? { litSwitches, openGates } : {}),
  };
}

export function referenceRotations(level: Level): number[] {
  return level.tiles.map((tile) => tile.required ? tile.solution : tile.initial);
}

export function threeStarPar(par: number, levelId?: number, isCampaign = true): number {
  return isCampaign && levelId !== undefined && levelId >= 1 && levelId <= 10 ? par + 2 : par;
}

export function score(moves: number, par: number, usedHint: boolean, tutorialSlack = 0): number {
  const starTarget = par + Math.max(0, tutorialSlack);
  const earned = moves <= starTarget ? 3 : moves <= Math.ceil(1.5 * starTarget) ? 2 : 1;
  return usedHint ? Math.min(2, earned) : earned;
}
