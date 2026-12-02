export type TileKind = 'power' | 'straight' | 'elbow' | 'tee' | 'cross' | 'bridge' | 'bulb' | 'obstacle' | 'rock' | 'pit' | 'empty';
export type ToolKind = 'drill' | 'patch' | 'wrench';
export type Coordinate = readonly [number, number];

export interface Tile {
  kind: TileKind;
  initial: number;
  solution: number;
  required: boolean;
  locked?: boolean;
  linkGroup?: number;
}

export interface Level {
  id: number;
  name: string;
  region: number;
  size: number;
  tiles: Tile[];
  source: number;
  goals: number[];
  reference: number;
}

export const DIRECTIONS = [
  { bit: 1, opposite: 4, dx: 0, dy: -1 },
  { bit: 2, opposite: 8, dx: 1, dy: 0 },
  { bit: 4, opposite: 1, dx: 0, dy: 1 },
  { bit: 8, opposite: 2, dx: -1, dy: 0 },
] as const;

export const BASE_MASK: Record<TileKind, number> = {
  power: 2, straight: 10, elbow: 6, tee: 14, cross: 15, bridge: 15, bulb: 4, obstacle: 0, rock: 0, pit: 0, empty: 0,
};

export function isRotatable(kind: TileKind): boolean {
  return kind === 'straight' || kind === 'elbow' || kind === 'tee';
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
}

type Channel = 'all' | 'h' | 'v';

export function evaluate(level: Level, rotations: readonly number[]): Circuit {
  const masks = level.tiles.map((tile, index) => tileMask(tile, rotations[index] ?? tile.initial));
  const powered = new Set<number>([level.source]);
  const poweredChannels = new Map<number, ChannelPower>();
  const setPower = (index: number, channel: Channel) => {
    powered.add(index);
    const entry = poweredChannels.get(index) ?? { h: false, v: false };
    if (channel === 'all' || channel === 'h') entry.h = true;
    if (channel === 'all' || channel === 'v') entry.v = true;
    poweredChannels.set(index, entry);
  };

  setPower(level.source, 'all');
  const visited = new Set<string>([`${level.source}:all`]);
  const queue: { index: number; channel: Channel }[] = [{ index: level.source, channel: 'all' }];
  const edgeKeys = new Set<string>();
  const edges: [number, number][] = [];

  for (let head = 0; head < queue.length; head++) {
    const { index, channel } = queue[head];
    DIRECTIONS.forEach((d, direction) => {
      if (channel === 'v' && (direction === 1 || direction === 3)) return;
      if (channel === 'h' && (direction === 0 || direction === 2)) return;
      if (!(masks[index] & d.bit)) return;
      const next = neighbor(index, direction, level.size);
      if (next === null || !(masks[next] & d.opposite)) return;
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
        setPower(next, nextChannel);
        queue.push({ index: next, channel: nextChannel });
      }
    });
  }

  const lit = new Set(level.goals.filter((index) => powered.has(index)));
  return { powered, poweredChannels, lit, masks, edges, solved: lit.size === level.goals.length };
}

export function referenceRotations(level: Level): number[] {
  return level.tiles.map((tile) => tile.required ? tile.solution : tile.initial);
}

export function score(moves: number, reference: number, usedHint: boolean): number {
  const earned = moves <= reference ? 3 : moves <= Math.ceil(1.5 * reference) ? 2 : 1;
  return usedHint ? Math.min(2, earned) : earned;
}
