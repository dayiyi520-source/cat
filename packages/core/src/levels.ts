import { resolveOptimalPar } from './par-utils';
import {
  BASE_MASK, canRotateTile, DIRECTIONS, evaluate, isRotatable, referenceRotations,
  rotationForMask, rotationForOneWay, rotateMask, turnsToTileRotation,
} from './rules';
import type { CircuitColor, ColoredSource, Coordinate, Level, Tile, TileKind } from './rules';

export const REGIONS = [
  { name: '街角', subtitle: '灯火初明', key: 'street', size: 4, accent: '#efbd43' },
  { name: '校园', subtitle: '巧破障碍', key: 'campus', size: 5, accent: '#78afe3' },
  { name: '车站', subtitle: '单向立交', key: 'station', size: 6, accent: '#75b5cf' },
  { name: '广场', subtitle: '彩色汇流', key: 'square', size: 7, accent: '#e69285' },
] as const;

type Layout = {
  name: string;
  routes: Coordinate[][];
  routeColors?: CircuitColor[];
  obstacles?: Coordinate[];
  rocks?: Coordinate[];
  pits?: Coordinate[];
  bridges?: Coordinate[];
  locked?: Coordinate[];
  linkGroups?: Coordinate[][];
  reverseLinks?: Coordinate[];
  oneWay?: Coordinate[];
  switches?: { trigger: Coordinate; gate: Coordinate }[];
  decoys?: boolean;
};

export interface LevelSpec {
  id: number;
  name: string;
  region: number;
  size: number;
  routes: Coordinate[][];
  routeColors?: CircuitColor[];
  obstacles: Coordinate[];
  rocks?: Coordinate[];
  pits?: Coordinate[];
  bridges?: Coordinate[];
  locked?: Coordinate[];
  linkGroups?: Coordinate[][];
  reverseLinks?: Coordinate[];
  oneWay?: Coordinate[];
  switches?: { trigger: Coordinate; gate: Coordinate }[];
  decoys?: boolean;
}

// Fixed authored layouts (10 per region = 40 authored levels):
// Every route starts [0, y] -> [1, y] (power faces East, upright)
// and every branch ends [x, y+1] -> [x, y] (bulb faces South, upright).
const layouts: Layout[] = [
  // L1-10: 街角 (4x4, L1-3 纯教学；L4-10 双路径拓扑分叉/长短环路，建立“选择感”，零伪机制)
  { name: '第一束光', routes: [[[0, 2], [2, 2], [2, 1]]] },
  { name: '转角灯火', routes: [[[0, 2], [3, 2], [3, 0]]] },
  { name: '小巷回声', routes: [[[0, 3], [2, 3], [2, 1], [1, 1], [1, 0]]] },
  { name: '绕个弯吧', routes: [[[0, 2], [3, 2], [3, 0]], [[2, 2], [2, 0]], [[1, 2], [1, 3], [2, 3], [2, 2]]], decoys: false },
  { name: '街尾的灯', routes: [[[0, 1], [3, 1], [3, 0]], [[2, 1], [2, 0]], [[1, 1], [1, 2], [2, 2], [2, 1]]], decoys: false },
  { name: '曲折小路', routes: [[[0, 2], [1, 2], [1, 0]], [[1, 2], [3, 2], [3, 0]], [[1, 2], [1, 3], [2, 3], [2, 2]]], decoys: false },
  { name: '远处微光', routes: [[[0, 2], [3, 2], [3, 0]], [[2, 2], [2, 0]], [[2, 2], [2, 3], [3, 3], [3, 2]]], decoys: false },
  { name: '穿过后街', routes: [[[0, 2], [3, 2], [3, 0]], [[1, 2], [1, 0]], [[1, 2], [1, 3], [2, 3], [2, 2]]], decoys: false },
  { name: '灯下归人', routes: [[[0, 3], [1, 3], [1, 2], [3, 2], [3, 0]], [[2, 2], [2, 0]], [[2, 2], [2, 3], [3, 3], [3, 2]]], decoys: false },
  { name: '街角焕新', routes: [[[0, 1], [1, 1], [1, 2], [3, 2], [3, 0]], [[2, 2], [2, 0]], [[2, 2], [2, 3], [3, 3], [3, 2]]], decoys: false },

  // L21-30: 校园 (5x5, L21-25 零岩石/坑洼/锁定，展开「单向门 + 开关 + 联动」；L26-30 附带可选捷径障碍)
  { name: '单向初探', routes: [[[0, 2], [4, 2], [4, 0]], [[2, 2], [2, 0]]], oneWay: [[3, 2]] },
  { name: '定向分流', routes: [[[0, 3], [3, 3], [3, 0]], [[1, 3], [1, 1]]], oneWay: [[2, 3], [1, 2]] },
  { name: '操场信号', routes: [[[0, 4], [4, 4], [4, 1]], [[2, 4], [2, 1]]], oneWay: [[3, 4]], switches: [{ trigger: [2, 2], gate: [4, 2] }] },
  { name: '联动初试', routes: [[[0, 2], [1, 2], [1, 4], [4, 4], [4, 0]], [[3, 4], [3, 2]]], oneWay: [[2, 4]], linkGroups: [[[1, 4], [4, 2]]], decoys: false },
  { name: '拐角课堂', routes: [[[0, 3], [2, 3], [2, 1], [4, 1], [4, 0]], [[2, 3], [3, 3], [3, 2]]], oneWay: [[3, 1]], switches: [{ trigger: [3, 3], gate: [4, 1] }], linkGroups: [[[2, 1], [2, 2]]], reverseLinks: [[2, 1]], decoys: false },
  { name: '放学以后', routes: [[[0, 4], [1, 4], [1, 1], [3, 1], [3, 0]], [[1, 3], [4, 3], [4, 2]]], oneWay: [[2, 1]], switches: [{ trigger: [3, 3], gate: [3, 1] }], linkGroups: [[[1, 2], [4, 3]]], rocks: [[2, 2]] },
  { name: '三盏小灯', routes: [[[0, 2], [4, 2], [4, 0]], [[1, 2], [1, 0]], [[3, 2], [3, 1]]], oneWay: [[2, 2]], switches: [{ trigger: [1, 1], gate: [4, 1] }], linkGroups: [[[3, 2], [4, 2]]], pits: [[3, 3]] },
  { name: '校园夜读', routes: [[[0, 4], [4, 4], [4, 0]], [[1, 4], [1, 1]], [[3, 4], [3, 2]]], oneWay: [[2, 4], [1, 2]], switches: [{ trigger: [1, 3], gate: [4, 1] }], linkGroups: [[[3, 4], [4, 3]]], reverseLinks: [[3, 4]], locked: [[4, 2]], rocks: [[2, 3]] },
  { name: '交汇时刻', routes: [[[0, 3], [2, 3], [2, 0]], [[2, 2], [4, 2], [4, 0]], [[2, 3], [3, 3], [3, 4], [4, 4], [4, 3]]], oneWay: [[1, 3], [3, 2]], switches: [{ trigger: [4, 4], gate: [4, 1] }], linkGroups: [[[2, 1], [4, 2]]], locked: [[2, 2]], pits: [[2, 4]] },
  { name: '校园焕新', routes: [[[0, 2], [4, 2], [4, 0]], [[2, 2], [2, 0]], [[2, 2], [2, 4], [3, 4], [3, 3]]], oneWay: [[1, 2], [3, 2]], switches: [{ trigger: [3, 4], gate: [4, 1] }], linkGroups: [[[2, 1], [4, 2]]], reverseLinks: [[4, 2]], rocks: [[3, 1]], pits: [[1, 4]] },

  // L41-50: 车站 (6x6, L41-45 清除单色伪立交桥并强化开关×单向×联动；L46-50 前置「双色电路 + 真立交桥」)
  { name: '下一站光', routes: [[[0, 2], [5, 2], [5, 0]], [[1, 2], [1, 4], [4, 4], [4, 3]], [[3, 2], [3, 0]]], oneWay: [[4, 2], [2, 4]], switches: [{ trigger: [4, 4], gate: [5, 1] }], linkGroups: [[[1, 4], [2, 2]]], locked: [[1, 3]], decoys: false },
  { name: '月台绕行', routes: [[[0, 4], [1, 4], [1, 1], [5, 1], [5, 0]], [[1, 4], [4, 4], [4, 2]], [[3, 4], [3, 2]]], oneWay: [[2, 1], [4, 3]], switches: [{ trigger: [4, 4], gate: [5, 1] }], linkGroups: [[[1, 1], [2, 4]]], reverseLinks: [[1, 1]], rocks: [[2, 3]], decoys: false },
  { name: '信号归位', routes: [[[0, 1], [2, 1], [2, 5], [5, 5], [5, 0]], [[1, 1], [1, 4], [0, 4], [0, 3]], [[4, 5], [4, 2]]], oneWay: [[3, 5], [5, 2]], switches: [{ trigger: [1, 2], gate: [5, 1] }], linkGroups: [[[2, 1], [4, 4]]], pits: [[3, 2]], locked: [[5, 3]], decoys: false },
  { name: '候车灯火', routes: [[[0, 5], [5, 5], [5, 0]], [[1, 5], [1, 2], [4, 2], [4, 0]], [[3, 5], [3, 3]]], oneWay: [[4, 5]], switches: [{ trigger: [3, 4], gate: [4, 1] }], linkGroups: [[[1, 2], [2, 2]], [[5, 5], [5, 3]]], reverseLinks: [[5, 5]], rocks: [[2, 4]], locked: [[5, 2]], decoys: false },
  { name: '检修通道', routes: [[[0, 3], [5, 3], [5, 0]], [[1, 3], [1, 5], [3, 5], [3, 4]], [[2, 3], [2, 0]], [[4, 3], [4, 1]]], oneWay: [[3, 3], [2, 5]], switches: [{ trigger: [2, 1], gate: [5, 1] }], linkGroups: [[[1, 5], [4, 2]]], reverseLinks: [[1, 5]], rocks: [[3, 2]], pits: [[4, 4]], decoys: false },
  { name: '列车将至', routes: [[[0, 3], [5, 3], [5, 0]], [[1, 3], [1, 0]], [[0, 5], [2, 5], [2, 1]], [[2, 5], [4, 5], [4, 4]]], routeColors: ['red', 'red', 'blue', 'blue'], bridges: [[2, 3]], oneWay: [[4, 3]], switches: [{ trigger: [1, 1], gate: [5, 1] }], linkGroups: [[[5, 3], [4, 5]]], reverseLinks: [[4, 5]], decoys: false },
  { name: '环线相遇', routes: [[[0, 2], [5, 2], [5, 0]], [[1, 2], [1, 5], [4, 5], [4, 3]], [[0, 4], [3, 4], [3, 0]]], routeColors: ['red', 'red', 'blue'], bridges: [[3, 2], [1, 4]], oneWay: [[4, 2], [3, 5]], switches: [{ trigger: [4, 5], gate: [5, 1] }], linkGroups: [[[1, 5], [3, 1]]], decoys: false },
  { name: '归途支线', routes: [[[0, 5], [5, 5], [5, 0]], [[2, 5], [2, 1]], [[0, 3], [4, 3], [4, 0]], [[1, 3], [1, 1]]], routeColors: ['red', 'red', 'blue', 'blue'], bridges: [[2, 3]], oneWay: [[4, 5], [3, 3]], switches: [{ trigger: [1, 2], gate: [5, 1] }], linkGroups: [[[5, 5], [4, 2]]], reverseLinks: [[5, 5]], rocks: [[3, 4]], decoys: false },
  { name: '四向交汇', routes: [[[0, 2], [5, 2], [5, 0]], [[2, 2], [2, 5], [4, 5], [4, 4]], [[0, 4], [3, 4], [3, 0]], [[1, 4], [1, 0]]], routeColors: ['red', 'red', 'blue', 'blue'], bridges: [[1, 2], [3, 2], [2, 4]], oneWay: [[4, 2], [1, 1]], switches: [{ trigger: [2, 5], gate: [5, 1] }], linkGroups: [[[5, 2], [3, 1]]], pits: [[4, 3]], decoys: false },
  { name: '车站焕新', routes: [[[0, 4], [5, 4], [5, 0]], [[1, 4], [1, 0]], [[0, 2], [4, 2], [4, 0]], [[3, 2], [3, 5], [2, 5], [2, 3]]], routeColors: ['red', 'red', 'blue', 'blue'], bridges: [[1, 2], [2, 4], [3, 4]], oneWay: [[4, 4], [2, 2]], switches: [{ trigger: [1, 1], gate: [5, 1] }], linkGroups: [[[5, 4], [3, 5]]], reverseLinks: [[3, 5]], rocks: [[4, 3]], pits: [[1, 5]], decoys: false },

  // L61-70: 广场 (7x7, 全机制合流「双色 + 立交桥 + 单向门 + 开关 + 联动」，削减伪装饰并确保 L61-69 唯一解)
  { name: '广场晨光', routes: [[[0, 2], [6, 2], [6, 0]], [[1, 2], [1, 1]], [[0, 5], [4, 5], [4, 0]], [[2, 5], [2, 1]]], routeColors: ['red', 'red', 'blue', 'blue'], bridges: [[2, 2], [4, 2]], linkGroups: [[[6, 2], [2, 5]], [[4, 5], [4, 3]]], reverseLinks: [[2, 5]], locked: [[3, 2]], obstacles: [[0, 0]], rocks: [[0, 3]], oneWay: [[5, 2], [4, 4]], switches: [{ trigger: [2, 4], gate: [6, 1] }], decoys: false },
  { name: '喷泉两侧', routes: [[[0, 4], [5, 4], [5, 0]], [[1, 4], [1, 1]], [[0, 6], [6, 6], [6, 2], [4, 2], [4, 1]], [[3, 6], [3, 1]]], routeColors: ['red', 'red', 'blue', 'blue'], bridges: [[3, 4], [5, 2]], linkGroups: [[[6, 6], [5, 6]], [[2, 6], [4, 2]]], locked: [[2, 4]], obstacles: [[0, 1]], pits: [[2, 5]], oneWay: [[4, 4], [3, 2]], switches: [{ trigger: [1, 2], gate: [5, 1] }], decoys: false },
  { name: '花园深处', routes: [[[0, 2], [6, 2], [6, 0]], [[2, 2], [2, 5], [5, 5], [5, 3]], [[0, 6], [6, 6], [6, 3]], [[3, 6], [3, 1]]], routeColors: ['red', 'red', 'blue', 'blue'], bridges: [[3, 5], [3, 2]], linkGroups: [[[6, 6], [5, 6]], [[6, 2], [5, 5]]], reverseLinks: [[6, 6]], locked: [[4, 5]], obstacles: [[0, 1]], rocks: [[1, 4]], oneWay: [[4, 2], [6, 4]], switches: [{ trigger: [2, 4], gate: [6, 1] }], decoys: false },
  { name: '四盏路灯', routes: [[[0, 3], [6, 3], [6, 0]], [[1, 3], [1, 1]], [[0, 6], [6, 6], [6, 4]], [[4, 6], [4, 1]]], routeColors: ['red', 'red', 'blue', 'blue'], bridges: [[4, 3]], linkGroups: [[[1, 3], [3, 6]], [[3, 3], [6, 6]]], locked: [[2, 3]], obstacles: [[0, 1]], pits: [[5, 5]], oneWay: [[5, 3], [4, 5]], switches: [{ trigger: [1, 2], gate: [6, 1] }], decoys: false },
  { name: '花灯长街', routes: [[[0, 1], [6, 1], [6, 0]], [[2, 1], [2, 4], [5, 4], [5, 2]], [[0, 6], [6, 6], [6, 3]], [[4, 6], [4, 0]]], routeColors: ['red', 'red', 'blue', 'blue'], bridges: [[4, 4], [4, 1]], linkGroups: [[[6, 1], [5, 6]], [[5, 4], [6, 5]]], reverseLinks: [[5, 4]], locked: [[1, 1]], obstacles: [[0, 3]], rocks: [[3, 3]], oneWay: [[3, 1], [4, 5]], switches: [{ trigger: [2, 3], gate: [5, 3] }], decoys: false },
  { name: '一城星光', routes: [[[0, 5], [3, 5], [3, 1], [6, 1], [6, 0]], [[1, 5], [1, 1]], [[0, 3], [5, 3], [5, 0]], [[4, 3], [4, 6], [6, 6], [6, 4]]], routeColors: ['red', 'red', 'blue', 'blue'], bridges: [[1, 3], [3, 3], [5, 1]], linkGroups: [[[3, 5], [4, 3]], [[3, 1], [5, 6]]], locked: [[3, 2]], obstacles: [[0, 0]], pits: [[5, 5]], oneWay: [[2, 5], [6, 5]], switches: [{ trigger: [1, 2], gate: [4, 6] }], decoys: false },
  { name: '光的回路', routes: [[[0, 2], [5, 2], [5, 0]], [[2, 2], [2, 5], [4, 5], [4, 3]], [[0, 6], [6, 6], [6, 1]], [[3, 6], [3, 1]]], routeColors: ['red', 'red', 'blue', 'blue'], bridges: [[3, 5], [3, 2]], linkGroups: [[[2, 3], [6, 6]], [[5, 2], [3, 3]]], reverseLinks: [[5, 2]], locked: [[4, 5]], obstacles: [[0, 0]], rocks: [[1, 4]], oneWay: [[1, 2], [3, 4]], switches: [{ trigger: [4, 4], gate: [6, 2] }], decoys: false },
  { name: '纵横灯海', routes: [[[0, 5], [5, 5], [5, 0]], [[1, 5], [1, 1]], [[3, 5], [3, 2]], [[0, 3], [6, 3], [6, 1]], [[4, 3], [4, 6], [6, 6], [6, 4]]], routeColors: ['red', 'red', 'red', 'blue', 'blue'], bridges: [[1, 3], [3, 3], [5, 3], [4, 5]], linkGroups: [[[1, 2], [6, 3]], [[3, 4], [6, 6]]], locked: [[4, 4]], obstacles: [[0, 1]], pits: [[5, 6]], oneWay: [[2, 5], [2, 3]], switches: [{ trigger: [1, 4], gate: [6, 5] }], decoys: false },
  { name: '最后的暗角', routes: [[[0, 2], [5, 2], [5, 0]], [[2, 2], [2, 5], [4, 5], [4, 3]], [[0, 6], [6, 6], [6, 1]], [[3, 6], [3, 1]]], routeColors: ['red', 'red', 'blue', 'blue'], bridges: [[3, 5], [3, 2]], linkGroups: [[[2, 3], [6, 6]], [[5, 2], [3, 3]]], reverseLinks: [[6, 6]], locked: [[4, 5]], obstacles: [[0, 0]], rocks: [[1, 4]], oneWay: [[1, 2], [3, 4]], switches: [{ trigger: [4, 4], gate: [6, 2] }, { trigger: [5, 1], gate: [2, 3] }], decoys: false },
  { name: '万家灯火', routes: [[[0, 5], [6, 5], [6, 0]], [[1, 5], [1, 1]], [[3, 5], [3, 1]], [[0, 3], [5, 3], [5, 0]], [[2, 3], [2, 6], [4, 6], [4, 2]]], routeColors: ['red', 'red', 'red', 'blue', 'blue'], bridges: [[1, 3], [3, 3], [2, 5], [4, 5]], linkGroups: [[[1, 2], [4, 3]], [[2, 3], [5, 3]]], reverseLinks: [[4, 3]], locked: [[3, 2]], obstacles: [[0, 1]], rocks: [[2, 1]], pits: [[0, 6]], oneWay: [[5, 5], [5, 2]], switches: [{ trigger: [1, 4], gate: [3, 4] }] },
];

function hash(value: number): number {
  let h = Math.imul(value ^ 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 16), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

export interface BuildLevelOptions {
  skipPar?: boolean;
  par?: number;
}

export function buildLevel(spec: LevelSpec, buildOptions: BuildLevelOptions = {}): Level {
  const {
    id: ordinal,
    region,
    size,
    routes,
    routeColors,
    obstacles,
    rocks = [],
    pits = [],
    bridges = [],
    locked = [],
    linkGroups = [],
    reverseLinks = [],
    oneWay = [],
    switches = [],
    decoys = true,
  } = spec;
  const interfaces = new Array<number>(size * size).fill(0);
  const flowIn = new Array<number>(size * size).fill(0);
  const flowOut = new Array<number>(size * size).fill(0);
  const cellRouteColors = Array.from({ length: size * size }, () => new Set<CircuitColor>());
  const routeEndColor = new Map<number, CircuitColor>();
  const indexOf = ([x, y]: Coordinate) => {
    if (x < 0 || y < 0 || x >= size || y >= size) throw new Error(`Out-of-bounds level ${ordinal + 1}`);
    return y * size + x;
  };

  routes.forEach((route, routeIdx) => {
    const color: CircuitColor = routeColors?.[routeIdx] ?? 'red';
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
        flowOut[current] |= direction.bit;
        flowIn[next] |= direction.opposite;
        if (routeColors) {
          cellRouteColors[current].add(color);
          cellRouteColors[next].add(color);
        }
      }
    }
    if (routeColors && route.length > 0) {
      routeEndColor.set(indexOf(route[route.length - 1]), color);
    }
  });

  const isColored = Boolean(routeColors && routeColors.length > 0);
  const obstacleSet = new Set(obstacles.map(indexOf));
  const rockSet = new Set(rocks.map(indexOf));
  const pitSet = new Set(pits.map(indexOf));
  const bridgeSet = new Set(bridges.map(indexOf));
  const lockedSet = new Set(locked.map(indexOf));
  const oneWaySet = new Set(oneWay.map(indexOf));
  const linkGroupMap = new Map<number, number>();
  linkGroups.forEach((group, groupIdx) => {
    for (const coord of group) {
      linkGroupMap.set(indexOf(coord), groupIdx + 1);
    }
  });
  const reverseLinkSet = new Set(reverseLinks.map(indexOf));
  const switchMap = new Map<number, number>();
  const gateMap = new Map<number, number>();
  switches.forEach(({ trigger, gate }, idx) => {
    const trigIdx = indexOf(trigger);
    const gateIdx = indexOf(gate);
    if (trigIdx === gateIdx) throw new Error(`Switch trigger and gate overlap in level ${ordinal + 1}: ${trigIdx}`);
    if (switchMap.has(trigIdx) || gateMap.has(trigIdx) || switchMap.has(gateIdx) || gateMap.has(gateIdx)) {
      throw new Error(`Duplicate switch/gate assignment in level ${ordinal + 1}`);
    }
    const id = idx + 1;
    switchMap.set(trigIdx, id);
    gateMap.set(gateIdx, id);
  });

  for (const index of obstacleSet) {
    if (interfaces[index]) throw new Error(`Obstacle overlaps a route in level ${ordinal + 1}: ${index}`);
  }
  if (isColored) {
    for (let i = 0; i < cellRouteColors.length; i++) {
      if (cellRouteColors[i].size > 1 && !bridgeSet.has(i)) {
        throw new Error(`Colored routes overlap on non-bridge cell in level ${ordinal + 1}: ${i}`);
      }
    }
  }

  // Mark cells adjacent to source/bulb non-port sides so we avoid confusing dead-end decoy pipes next to ports
  const nearFixedTerminal = new Set<number>();
  const goals: number[] = [];
  const goalColors: CircuitColor[] = [];
  const sources: ColoredSource[] = [];
  const defaultSource = indexOf(routes[0][0]);

  const kinds: TileKind[] = interfaces.map((mask, index) => {
    const degree = [1, 2, 4, 8].filter((bit) => mask & bit).length;
    if (degree === 1 && flowIn[index] === 0 && flowOut[index] > 0) {
      if (isColored) {
        const col = [...cellRouteColors[index]][0] ?? 'red';
        sources.push({ cell: index, color: col });
      }
      return 'power';
    }
    if (!isColored && index === defaultSource) {
      if (degree !== 1) throw new Error(`Source has multiple ports in level ${ordinal + 1}`);
      return 'power';
    }
    if (degree === 1) {
      goals.push(index);
      if (isColored) {
        const col = routeEndColor.get(index) ?? [...cellRouteColors[index]][0] ?? 'red';
        goalColors.push(col);
      }
      return 'bulb';
    }
    if (degree === 4 && bridgeSet.has(index)) return 'bridge';
    if (degree === 2) {
      if (oneWaySet.has(index)) {
        if (mask !== 5 && mask !== 10) throw new Error(`One-way gate requires a straight segment in level ${ordinal + 1}: ${index}`);
        return 'oneWay';
      }
      return mask === 5 || mask === 10 ? 'straight' : 'elbow';
    }
    if (oneWaySet.has(index)) throw new Error(`One-way gate placed on non-straight cell in level ${ordinal + 1}: ${index}`);
    if (degree === 3) return 'tee';
    if (degree === 4) return 'cross';
    if (rockSet.has(index)) return 'rock';
    if (pitSet.has(index)) return 'pit';
    if (obstacleSet.has(index)) return 'obstacle';
    return 'empty';
  });

  const source = sources[0]?.cell ?? defaultSource;
  const fixedTerminals = isColored ? [...sources.map((s) => s.cell), ...goals] : [source, ...goals];

  // Protect cells around source & bulbs from decoy pipes
  for (const fixedIdx of fixedTerminals) {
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
    const switchId = switchMap.get(index);
    const gateId = gateMap.get(index);
    if ((switchId !== undefined || gateId !== undefined) && (!required || !isRotatable(kind))) {
      throw new Error(`Switch trigger/gate must sit on a rotatable route conductor in level ${ordinal + 1}: ${index} (${kind})`);
    }
    if (decoys && !required && kind === 'empty' && !nearFixedTerminal.has(index) && ordinal >= 3) {
      const choice = hash((ordinal + 1) * 73 + index) % 10;
      // Modest decoy ratio so boards feel authentic without cluttering terminals
      kind = choice < 6 ? 'empty' : choice < 8 ? 'straight' : 'elbow';
    }

    const isLocked = required && isRotatable(kind) && kind !== 'oneWay' && lockedSet.has(index) && !linkGroupMap.has(index) && switchId === undefined && gateId === undefined;
    const linkGroup = required && isRotatable(kind) && kind !== 'oneWay' && !isLocked && switchId === undefined && gateId === undefined ? linkGroupMap.get(index) : undefined;
    const linkDir: 1 | -1 | undefined = linkGroup && reverseLinkSet.has(index) ? -1 : undefined;
    const solution = !required
      ? hash(index * 47 + ordinal) % 4
      : kind === 'oneWay'
        ? rotationForOneWay(flowIn[index], flowOut[index])
        : rotationForMask(kind, mask);
    const initial = solution;

    const tileObj: Tile = {
      kind,
      required,
      initial,
      solution,
      ...(isLocked ? { locked: true } : {}),
      ...(linkGroup ? { linkGroup, ...(linkDir === -1 ? { linkDir } : {}) } : {}),
      ...(switchId !== undefined ? { switchId } : {}),
      ...(gateId !== undefined ? { gateId } : {}),
    };

    if (canRotateTile(tileObj)) {
      if (required && !linkGroup) {
        if (ordinal < 3) {
          tileObj.initial = (solution - 1 + 4) % 4;
        } else if (kind === 'oneWay') {
          const offsets = [1, 2, 3, 2];
          const offset = offsets[hash(ordinal * 83 + index * 41) % offsets.length];
          tileObj.initial = (solution - offset + 4) % 4;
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
  tiles.forEach((tile) => {
    if (!tile.linkGroup) return;
    if (!groupOffsets.has(tile.linkGroup)) {
      const groupTiles = tiles.filter((t) => t.linkGroup === tile.linkGroup);
      const allStraight = groupTiles.every((t) => t.kind === 'straight');
      const offset = allStraight ? 1 : 1 + (hash(ordinal * 97 + tile.linkGroup * 53) % 3);
      groupOffsets.set(tile.linkGroup, offset);
    }
    const offset = groupOffsets.get(tile.linkGroup)!;
    const dir = tile.linkDir === -1 ? 3 : 1;
    tile.initial = (tile.solution - offset * dir + 12) % 4;
  });

  const level: Level = {
    id: ordinal + 1,
    name: spec.name,
    region,
    size,
    tiles,
    source,
    ...(isColored ? { sources, goalColors } : {}),
    goals,
    reference: 0,
    par: 0,
  };
  if (!evaluate(level, referenceRotations(level)).solved) throw new Error(`Invalid solution in level ${level.id}`);

  // Ensure initial board is unsolved and meets minimum effective moves smoothly without region drops
  const minTurns = ordinal < 3 ? 1 : Math.min(10, 4 + Math.floor(ordinal / 20));
  const countRef = () => {
    const seenGroups = new Set<number>();
    return tiles.reduce((sum, tile) => {
      if (!tile.required || !canRotateTile(tile)) return sum;
      if (tile.linkGroup) {
        if (seenGroups.has(tile.linkGroup)) return sum;
        seenGroups.add(tile.linkGroup);
        return sum + turnsToTileRotation(tile, tile.initial, tile.solution);
      }
      return sum + turnsToTileRotation(tile, tile.initial, tile.solution);
    }, 0);
  };

  let curRef = countRef();
  if (evaluate(level, tiles.map((t) => t.initial)).solved || curRef < minTurns) {
    for (let i = 0; i < tiles.length && (evaluate(level, tiles.map((t) => t.initial)).solved || curRef < minTurns); i++) {
      const tile = tiles[i];
      if (!tile.required || !canRotateTile(tile) || tile.linkGroup) continue;
      const turns = turnsToTileRotation(tile, tile.initial, tile.solution);
      if (turns === 0) {
        tile.initial = (tile.solution + 1) % 4;
        curRef = countRef();
      }
    }
  }

  if (evaluate(level, tiles.map((tile) => tile.initial)).solved) {
    const sourceCells = isColored ? sources.map((s) => s.cell) : [source];
    let scrambled = false;
    for (const sCell of sourceCells) {
      const direction = DIRECTIONS.findIndex((d) => interfaces[sCell] & d.bit);
      if (direction < 0) continue;
      const first = sCell + DIRECTIONS[direction].dy * size + DIRECTIONS[direction].dx;
      const tile = tiles[first];
      if (!canRotateTile(tile)) continue;
      tile.initial = [0, 1, 2, 3].find((rotation) => !(rotateMask(BASE_MASK[tile.kind], rotation) & DIRECTIONS[direction].opposite))!;
      scrambled = true;
      break;
    }
    if (!scrambled) throw new Error('Cannot scramble source neighbor');
  }

  level.reference = countRef();
  if (typeof buildOptions.par === 'number') {
    level.par = buildOptions.par;
  } else if (buildOptions.skipPar) {
    level.par = level.reference;
  } else {
    level.par = resolveOptimalPar(level).par;
  }
  return level;
}

export const AUTHORED_LAYOUTS = layouts;
