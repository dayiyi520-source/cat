import { BASE_MASK, canRotateTile, DIRECTIONS, evaluate, isRotatable, referenceRotations, rotationForMask, rotateMask, turnsToMask } from './rules';
import type { Coordinate, Level, Tile, TileKind } from './rules';

export const REGIONS = [
  { name: '街角', subtitle: '灯火归来', key: 'street', size: 4, accent: '#efbd43' },
  { name: '校园', subtitle: '锁定线路', key: 'campus', size: 5, accent: '#78afe3' },
  { name: '车站', subtitle: '立体立交', key: 'station', size: 6, accent: '#75b5cf' },
  { name: '广场', subtitle: '联动挑战', key: 'square', size: 7, accent: '#e69285' },
] as const;

type Layout = {
  name: string;
  routes: Coordinate[][];
  obstacles?: Coordinate[];
  rocks?: Coordinate[];
  pits?: Coordinate[];
  bridges?: Coordinate[];
  locked?: Coordinate[];
  linkGroups?: Coordinate[][];
};

export interface LevelSpec {
  id: number;
  name: string;
  region: number;
  size: number;
  routes: Coordinate[][];
  obstacles: Coordinate[];
  rocks?: Coordinate[];
  pits?: Coordinate[];
  bridges?: Coordinate[];
  locked?: Coordinate[];
  linkGroups?: Coordinate[][];
}

// Fixed authored layouts (10 per region = 40 authored levels):
// Every route starts [0, y] -> [1, y] (power faces East, upright)
// and every branch ends [x, y+1] -> [x, y] (bulb faces South, upright).
const layouts: Layout[] = [
  // Region 1: 街角 (4x4, 基础旋转与单/双灯引导)
  { name: '第一束光', routes: [[[0, 2], [2, 2], [2, 1]]] },
  { name: '转角灯火', routes: [[[0, 2], [3, 2], [3, 0]]] },
  { name: '小巷回声', routes: [[[0, 3], [2, 3], [2, 1], [1, 1], [1, 0]]] },
  { name: '绕个弯吧', routes: [[[0, 1], [1, 1], [1, 3], [3, 3], [3, 0]]] },
  { name: '街尾的灯', routes: [[[0, 3], [3, 3], [3, 1], [1, 1], [1, 0]]] },
  { name: '曲折小路', routes: [[[0, 2], [1, 2], [1, 3], [3, 3], [3, 1], [2, 1], [2, 0]]] },
  { name: '远处微光', routes: [[[0, 1], [2, 1], [2, 3], [3, 3], [3, 0]], [[1, 1], [1, 0]]] },
  { name: '穿过后街', routes: [[[0, 2], [1, 2], [1, 3], [2, 3], [2, 1], [3, 1], [3, 0]], [[1, 2], [1, 0]]], obstacles: [[0, 0]] },
  { name: '灯下归人', routes: [[[0, 3], [3, 3], [3, 2], [1, 2], [1, 1], [2, 1], [2, 0]], [[3, 2], [3, 0]]] },
  { name: '街角焕新', routes: [[[0, 1], [1, 1], [1, 2], [2, 2], [2, 3], [3, 3], [3, 0]], [[1, 2], [1, 0]], [[2, 2], [2, 1]]] },

  // Region 2: 校园 (5x5, 引入「锁定导线」+「坚固岩石」)
  { name: '教室两端', routes: [[[0, 2], [4, 2], [4, 0]], [[2, 2], [2, 0]]], locked: [[2, 2]], rocks: [[3, 1]] },
  { name: '走廊分岔', routes: [[[0, 3], [3, 3], [3, 0]], [[1, 3], [1, 1]]], locked: [[3, 3], [1, 2]], rocks: [[2, 2]] },
  { name: '操场灯光', routes: [[[0, 4], [4, 4], [4, 1]], [[2, 4], [2, 1]]], locked: [[2, 4], [4, 3]], rocks: [[3, 2]] },
  { name: '窗边书声', routes: [[[0, 2], [1, 2], [1, 4], [4, 4], [4, 0]], [[3, 4], [3, 2]]], locked: [[1, 3], [3, 4]], obstacles: [[2, 1]], rocks: [[2, 3]] },
  { name: '拐角课堂', routes: [[[0, 3], [2, 3], [2, 1], [4, 1], [4, 0]], [[2, 3], [3, 3], [3, 2]]], locked: [[2, 2], [4, 1]], pits: [[1, 2]] },
  { name: '放学以后', routes: [[[0, 4], [1, 4], [1, 1], [3, 1], [3, 0]], [[1, 3], [4, 3], [4, 2]]], locked: [[1, 2], [3, 3]], obstacles: [[0, 1], [2, 4]], rocks: [[2, 2]] },
  { name: '三盏小灯', routes: [[[0, 2], [4, 2], [4, 0]], [[1, 2], [1, 0]], [[3, 2], [3, 1]]], locked: [[1, 2], [3, 2]], obstacles: [[2, 4]], pits: [[2, 1]] },
  { name: '校园夜读', routes: [[[0, 4], [4, 4], [4, 0]], [[1, 4], [1, 1]], [[3, 4], [3, 2]]], locked: [[2, 4], [4, 2]], obstacles: [[0, 1], [2, 2]], rocks: [[2, 3]] },
  { name: '交汇时刻', routes: [[[0, 3], [2, 3], [2, 0]], [[2, 2], [4, 2], [4, 1]], [[2, 3], [3, 3], [3, 1]]], locked: [[2, 3], [4, 2]], obstacles: [[0, 1]], pits: [[1, 2]] },
  { name: '校园焕新', routes: [[[0, 2], [4, 2], [4, 0]], [[2, 2], [2, 0]], [[2, 2], [2, 4], [3, 4], [3, 3]]], locked: [[1, 2], [2, 4], [4, 1]], obstacles: [[0, 4], [4, 4]], rocks: [[3, 1]], pits: [[1, 3]] },

  // Region 3: 车站 (6x6, 引入「立体立交桥」+「锁定导线」+「岩石/坑洼」)
  { name: '下一站光', routes: [[[0, 3], [5, 3], [5, 0]], [[1, 3], [1, 5], [3, 5], [3, 1]]], bridges: [[3, 3]], locked: [[1, 4]], obstacles: [[4, 1]], pits: [[2, 4]] },
  { name: '月台绕行', routes: [[[0, 4], [1, 4], [1, 2], [4, 2], [4, 0]], [[1, 4], [5, 4], [5, 1]], [[3, 4], [3, 1]]], bridges: [[3, 2]], locked: [[4, 2]], obstacles: [[2, 0], [0, 2]], rocks: [[2, 3]] },
  { name: '信号归位', routes: [[[0, 2], [2, 2], [2, 5], [5, 5], [5, 1]], [[1, 2], [1, 4], [4, 4], [4, 2]]], bridges: [[2, 4]], locked: [[4, 4], [5, 3]], obstacles: [[3, 1], [0, 5]], pits: [[3, 3]] },
  { name: '候车灯火', routes: [[[0, 5], [5, 5], [5, 0]], [[1, 5], [1, 3], [4, 3], [4, 1]], [[2, 5], [2, 1]]], bridges: [[2, 3]], locked: [[1, 3], [5, 3]], obstacles: [[3, 1], [4, 4]], rocks: [[3, 4]] },
  { name: '检修通道', routes: [[[0, 3], [5, 3], [5, 0]], [[1, 3], [1, 5], [3, 5], [3, 1]], [[4, 3], [4, 1]]], bridges: [[3, 3]], locked: [[2, 5], [4, 2]], obstacles: [[0, 1], [2, 1]], rocks: [[2, 4]], pits: [[4, 4]] },
  { name: '列车将至', routes: [[[0, 4], [3, 4], [3, 1], [5, 1], [5, 0]], [[1, 4], [1, 2], [4, 2], [4, 5], [2, 5], [2, 1]]], bridges: [[3, 2], [2, 4]], locked: [[4, 2], [1, 3]], obstacles: [[0, 1], [5, 4]], rocks: [[2, 3]] },
  { name: '环线相遇', routes: [[[0, 2], [5, 2], [5, 0]], [[2, 2], [2, 5], [4, 5], [4, 1]], [[1, 2], [1, 4], [3, 4], [3, 1]]], bridges: [[2, 4], [3, 2]], locked: [[4, 3], [1, 4]], obstacles: [[0, 0], [5, 4]], pits: [[3, 3]] },
  { name: '归途支线', routes: [[[0, 5], [2, 5], [2, 1], [4, 1], [4, 0]], [[1, 5], [1, 3], [5, 3], [5, 1]], [[3, 3], [3, 1]]], bridges: [[2, 3]], locked: [[4, 3], [2, 2]], obstacles: [[0, 2], [4, 5]], rocks: [[3, 4]] },
  { name: '四向交汇', routes: [[[0, 3], [5, 3], [5, 0]], [[1, 3], [1, 1]], [[2, 3], [2, 5], [4, 5], [4, 1]], [[3, 3], [3, 1]]], bridges: [[3, 5]], locked: [[2, 4], [5, 2]], obstacles: [[0, 5], [4, 0]], pits: [[2, 2]] },
  { name: '车站焕新', routes: [[[0, 4], [5, 4], [5, 0]], [[1, 4], [1, 2], [3, 2], [3, 0]], [[2, 4], [2, 1]], [[4, 4], [4, 1]]], bridges: [[2, 2]], locked: [[3, 2], [4, 3], [1, 3]], obstacles: [[0, 1], [5, 5]], rocks: [[3, 3]], pits: [[1, 5]] },

  // Region 4: 广场 (7x7, 引入「联动方块」+「立体立交桥」+「锁定导线」+「岩石/坑洼」)
  { name: '广场晨光', routes: [[[0, 4], [6, 4], [6, 0]], [[2, 4], [2, 1]], [[4, 4], [4, 2]]], linkGroups: [[[1, 4], [3, 4]]], locked: [[5, 4]], obstacles: [[1, 1], [5, 6]], rocks: [[3, 3]] },
  { name: '喷泉两侧', routes: [[[0, 5], [1, 5], [1, 2], [5, 2], [5, 0]], [[1, 4], [6, 4], [6, 1]], [[3, 4], [3, 1]]], bridges: [[3, 2]], linkGroups: [[[2, 4], [4, 4]]], locked: [[5, 2]], obstacles: [[0, 1], [4, 6]], pits: [[2, 3]] },
  { name: '花园深处', routes: [[[0, 3], [2, 3], [2, 6], [6, 6], [6, 0]], [[1, 3], [1, 5], [4, 5], [4, 1]], [[5, 6], [5, 2]]], bridges: [[2, 5]], linkGroups: [[[3, 5], [5, 4]], [[3, 6], [6, 3]]], locked: [[4, 3]], obstacles: [[0, 1], [3, 1]], rocks: [[3, 4]], pits: [[5, 5]] },
  { name: '四盏路灯', routes: [[[0, 6], [6, 6], [6, 0]], [[1, 6], [1, 1]], [[3, 6], [3, 2]], [[5, 6], [5, 4]]], linkGroups: [[[2, 6], [4, 6]], [[1, 4], [3, 4]]], locked: [[6, 3]], obstacles: [[2, 2], [4, 1]], rocks: [[2, 5]], pits: [[4, 5]] },
  { name: '花灯长街', routes: [[[0, 4], [1, 4], [1, 6], [5, 6], [5, 1], [6, 1], [6, 0]], [[2, 6], [2, 2]], [[3, 6], [3, 4], [6, 4], [6, 3]]], bridges: [[5, 4]], linkGroups: [[[1, 5], [4, 6]], [[2, 4], [5, 3]]], locked: [[3, 6]], obstacles: [[0, 2], [4, 1]], rocks: [[4, 5]], pits: [[3, 3]] },
  { name: '一城星光', routes: [[[0, 5], [3, 5], [3, 1], [6, 1], [6, 0]], [[1, 5], [1, 1]], [[2, 5], [2, 3], [5, 3], [5, 2]], [[3, 5], [4, 5], [4, 2]]], bridges: [[3, 3]], linkGroups: [[[1, 3], [4, 4]], [[2, 4], [5, 1]]], locked: [[3, 2], [6, 1]], obstacles: [[0, 2], [5, 6]], rocks: [[4, 4]], pits: [[5, 4]] },
  { name: '光的回路', routes: [[[0, 2], [1, 2], [1, 6], [6, 6], [6, 0]], [[3, 6], [3, 1]], [[2, 6], [2, 4], [5, 4], [5, 2]], [[4, 6], [4, 3]]], bridges: [[3, 4]], linkGroups: [[[1, 4], [4, 5]], [[2, 5], [6, 3]]], locked: [[5, 4], [1, 2]], obstacles: [[0, 0], [5, 0]], rocks: [[2, 3]], pits: [[4, 4]] },
  { name: '纵横灯海', routes: [[[0, 6], [2, 6], [2, 1], [5, 1], [5, 0]], [[1, 6], [1, 3], [6, 3], [6, 1]], [[2, 6], [3, 6], [3, 4], [4, 4], [4, 2]]], bridges: [[2, 3]], linkGroups: [[[1, 4], [4, 3]], [[2, 5], [5, 1]]], locked: [[3, 5], [6, 2]], obstacles: [[0, 2], [5, 5]], rocks: [[4, 5]], pits: [[5, 4]] },
  { name: '最后的暗角', routes: [[[0, 4], [6, 4], [6, 0]], [[1, 4], [1, 1]], [[3, 4], [3, 6], [5, 6], [5, 2]], [[2, 4], [2, 1]], [[4, 4], [4, 2]]], bridges: [[4, 6]], linkGroups: [[[1, 3], [3, 5]], [[2, 3], [5, 4]], [[4, 3], [6, 2]]], locked: [[3, 4], [5, 5]], obstacles: [[0, 1], [6, 6]], rocks: [[2, 5]], pits: [[3, 3]] },
  { name: '万家灯火', routes: [[[0, 5], [6, 5], [6, 0]], [[1, 5], [1, 2], [4, 2], [4, 0]], [[2, 5], [2, 1]], [[3, 5], [3, 3]], [[5, 5], [5, 1]]], bridges: [[2, 2], [3, 2]], linkGroups: [[[1, 4], [4, 1]], [[2, 4], [5, 3]], [[4, 5], [6, 2]]], locked: [[1, 2], [5, 4], [6, 4]], obstacles: [[0, 1], [3, 0]], rocks: [[3, 4]], pits: [[4, 4]] },
];

function hash(value: number): number {
  let h = Math.imul(value ^ 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 16), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

export function buildLevel(spec: LevelSpec): Level {
  const { id: ordinal, region, size, routes, obstacles, rocks = [], pits = [], bridges = [], locked = [], linkGroups = [] } = spec;
  const interfaces = new Array<number>(size * size).fill(0);
  const indexOf = ([x, y]: Coordinate) => {
    if (x < 0 || y < 0 || x >= size || y >= size) throw new Error(`Out-of-bounds level ${ordinal + 1}`);
    return y * size + x;
  };

  for (const route of routes) {
    for (let step = 1; step < route.length; step++) {
      let [x, y] = route[step - 1];
      const [endX, endY] = route[step];
      if (x !== endX && y !== endY) throw new Error('Diagonal authored route');
      const dx = Math.sign(endX - x);
      const dy = Math.sign(endY - y);
      const direction = DIRECTIONS.find((d) => d.dx === dx && d.dy === dy)!;
      while (x !== endX || y !== endY) {
        const current = indexOf([x, y]);
        x += dx;
        y += dy;
        const next = indexOf([x, y]);
        interfaces[current] |= direction.bit;
        interfaces[next] |= direction.opposite;
      }
    }
  }

  const source = indexOf(routes[0][0]);
  const obstacleSet = new Set(obstacles.map(indexOf));
  const rockSet = new Set(rocks.map(indexOf));
  const pitSet = new Set(pits.map(indexOf));
  const bridgeSet = new Set(bridges.map(indexOf));
  const lockedSet = new Set(locked.map(indexOf));
  const linkGroupMap = new Map<number, number>();
  linkGroups.forEach((group, groupIdx) => {
    for (const coord of group) {
      linkGroupMap.set(indexOf(coord), groupIdx + 1);
    }
  });

  for (const index of obstacleSet) {
    if (interfaces[index]) throw new Error(`Obstacle overlaps a route in level ${ordinal + 1}: ${index}`);
  }

  // Mark cells adjacent to source/bulb non-port sides so we avoid confusing dead-end decoy pipes next to ports
  const nearFixedTerminal = new Set<number>();
  const goals: number[] = [];

  const kinds: TileKind[] = interfaces.map((mask, index) => {
    const degree = [1, 2, 4, 8].filter((bit) => mask & bit).length;
    if (index === source) {
      if (degree !== 1) throw new Error(`Source has multiple ports in level ${ordinal + 1}`);
      return 'power';
    }
    if (degree === 1) {
      goals.push(index);
      return 'bulb';
    }
    if (degree === 4 && bridgeSet.has(index)) return 'bridge';
    if (degree === 2) return mask === 5 || mask === 10 ? 'straight' : 'elbow';
    if (degree === 3) return 'tee';
    if (degree === 4) return 'cross';
    if (rockSet.has(index)) return 'rock';
    if (pitSet.has(index)) return 'pit';
    if (obstacleSet.has(index)) return 'obstacle';
    return 'empty';
  });

  // Protect cells around source & bulbs from decoy pipes
  for (const fixedIdx of [source, ...goals]) {
    const fx = fixedIdx % size;
    const fy = Math.floor(fixedIdx / size);
    for (const d of DIRECTIONS) {
      const nx = fx + d.dx;
      const ny = fy + d.dy;
      if (nx >= 0 && ny >= 0 && nx < size && ny < size) {
        nearFixedTerminal.add(ny * size + nx);
      }
    }
  }

  const tiles: Tile[] = interfaces.map((mask, index) => {
    let kind = kinds[index];
    const required = mask !== 0;
    if (!required && kind === 'empty' && !nearFixedTerminal.has(index) && ordinal >= 3) {
      const choice = hash((ordinal + 1) * 73 + index) % 10;
      // Modest decoy ratio so boards feel authentic without cluttering terminals
      kind = choice < 6 ? 'empty' : choice < 8 ? 'straight' : 'elbow';
    }

    const isLocked = required && isRotatable(kind) && lockedSet.has(index) && !linkGroupMap.has(index);
    const linkGroup = required && isRotatable(kind) && !isLocked ? linkGroupMap.get(index) : undefined;
    const solution = required ? rotationForMask(kind, mask) : hash(index * 47 + ordinal) % 4;
    let initial = solution;

    const tileObj: Tile = {
      kind,
      required,
      initial,
      solution,
      ...(isLocked ? { locked: true } : {}),
      ...(linkGroup ? { linkGroup } : {}),
    };

    if (canRotateTile(tileObj)) {
      if (required && !linkGroup) {
        if (ordinal < 3) {
          tileObj.initial = (solution - 1 + 4) % 4;
        } else if (kind === 'straight') {
          // Straight pipes have 2-fold symmetry: offset 1 or 3 changes mask, 0 or 2 is already solved.
          // Scramble ~80% of straight pipes so levels stay engaging.
          const flip = hash(ordinal * 83 + index * 41) % 5 !== 0;
          tileObj.initial = flip ? (solution + 1) % 4 : solution;
        } else {
          // Elbow / Tee: force non-zero offset (~85% scrambled)
          const h = hash(ordinal * 83 + index * 41) % 7;
          const offset = h === 0 ? 0 : 1 + (h % 3);
          tileObj.initial = (solution - offset + 4) % 4;
        }
      } else if (!required) {
        tileObj.initial = hash(index * 31 + ordinal * 11) % 4;
      }
    }

    return tileObj;
  });

  // Scramble each linkGroup together by a uniform non-zero group offset (1, 2, or 3)
  const groupOffsets = new Map<number, number>();
  tiles.forEach((tile, index) => {
    if (!tile.linkGroup) return;
    if (!groupOffsets.has(tile.linkGroup)) {
      const groupTiles = tiles.filter((t) => t.linkGroup === tile.linkGroup);
      const allStraight = groupTiles.every((t) => t.kind === 'straight');
      const offset = allStraight ? 1 : 1 + (hash(ordinal * 97 + tile.linkGroup * 53) % 3);
      groupOffsets.set(tile.linkGroup, offset);
    }
    const offset = groupOffsets.get(tile.linkGroup)!;
    tile.initial = (tile.solution - offset + 4) % 4;
    void index;
  });

  const level: Level = { id: ordinal + 1, name: spec.name, region, size, tiles, source, goals, reference: 0 };
  if (!evaluate(level, referenceRotations(level)).solved) throw new Error(`Invalid solution in level ${level.id}`);

  // Ensure initial board is unsolved and meets minimum effective moves
  const minTurns = ordinal < 3 ? 1 : region === 0 ? 4 : region === 1 ? 6 : region === 2 ? 8 : 10;
  const countRef = () => {
    const seenGroups = new Set<number>();
    return tiles.reduce((sum, tile) => {
      if (!tile.required || !canRotateTile(tile)) return sum;
      if (tile.linkGroup) {
        if (seenGroups.has(tile.linkGroup)) return sum;
        seenGroups.add(tile.linkGroup);
        return sum + ((tile.solution - tile.initial + 4) % 4);
      }
      return sum + turnsToMask(tile.kind, tile.initial, rotateMask(BASE_MASK[tile.kind], tile.solution));
    }, 0);
  };

  let curRef = countRef();
  if (evaluate(level, tiles.map((t) => t.initial)).solved || curRef < minTurns) {
    for (let i = 0; i < tiles.length && (evaluate(level, tiles.map((t) => t.initial)).solved || curRef < minTurns); i++) {
      const tile = tiles[i];
      if (!tile.required || !canRotateTile(tile) || tile.linkGroup) continue;
      const turns = turnsToMask(tile.kind, tile.initial, rotateMask(BASE_MASK[tile.kind], tile.solution));
      if (turns === 0) {
        tile.initial = (tile.solution + 1) % 4;
        curRef = countRef();
      }
    }
  }

  if (evaluate(level, tiles.map((tile) => tile.initial)).solved) {
    const direction = DIRECTIONS.findIndex((d) => interfaces[source] & d.bit);
    const first = source + DIRECTIONS[direction].dy * size + DIRECTIONS[direction].dx;
    const tile = tiles[first];
    if (!canRotateTile(tile)) throw new Error('Cannot scramble source neighbor');
    tile.initial = [0, 1, 2, 3].find((rotation) => !(rotateMask(BASE_MASK[tile.kind], rotation) & DIRECTIONS[direction].opposite))!;
  }

  level.reference = countRef();
  return level;
}

export const AUTHORED_LAYOUTS = layouts;
