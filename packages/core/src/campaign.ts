import { AUTHORED_LAYOUTS, REGIONS, buildLevel } from './levels';
import { generateLevel } from './generate';
import { isDevOrTestEnv } from './par-utils';
import { canRotateTile } from './rules';
import type { Level } from './rules';
import parData from './par.json';

export const LEVELS_PER_REGION = 20;
export const AUTHORED_PER_REGION = 10;

const PAR_MAP: Record<string, number> = parData;

const VETTED_CAMPAIGN_SEEDS: Readonly<Record<number, number>> = {
  10: 30000, 11: 30504, 12: 31000, 13: 31500, 14: 32000, 15: 32501, 16: 33000, 17: 33500, 18: 34000, 19: 34500,
  30: 31000, 31: 31501, 32: 32000, 33: 32500, 34: 33000, 35: 33500, 36: 34000, 37: 34500, 38: 35000, 39: 35500,
  50: 32004, 51: 32504, 52: 33000, 53: 33500, 54: 34000, 55: 34500, 56: 35000, 57: 35502, 58: 36003, 59: 36507,
  70: 33003, 71: 33502, 72: 34001, 73: 34501, 74: 35003, 75: 35517, 76: 36020, 77: 36500, 78: 37002, 79: 37507,
};

const GENERATED_LEVEL_NAMES: Readonly<Record<number, string>> = {
  10: '旧闸初试',
  11: '巷口拉闸',
  12: '路灯信号',
  13: '转角回电',
  14: '晚风接线',
  15: '双闸并起',
  16: '先开后通',
  17: '两段接力',
  18: '错位联锁',
  19: '街区总闸',
};

export function difficultyScore(level: Level): number {
  const rotatable = level.tiles.filter((t) => t.required && canRotateTile(t)).length;
  const rocks = level.tiles.filter((t) => t.kind === 'rock').length;
  const pits = level.tiles.filter((t) => t.kind === 'pit').length;
  const obstacles = level.tiles.filter((t) => t.kind === 'obstacle').length;
  const locked = level.tiles.filter((t) => t.locked).length;
  const bridges = level.tiles.filter((t) => t.kind === 'bridge').length;
  const links = new Set(level.tiles.map((t) => t.linkGroup).filter((g): g is number => (g ?? 0) > 0)).size;
  const oneWays = level.tiles.filter((t) => t.kind === 'oneWay').length;
  const switches = level.tiles.filter((t) => t.switchId !== undefined).length;
  const hasColor = (level.sources?.length ?? 0) > 1 ? 1 : 0;
  return (
    (level.size - 3) * 14
    + level.goals.length * 8
    + Math.min(18, Math.round(rotatable * 0.6))
    + obstacles * 2
    + rocks * 4
    + pits * 4
    + locked * 4
    + bridges * 7
    + links * 9
    + oneWays * 9
    + switches * 10
    + hasColor * 14
  );
}

function authored(region: number, slot: number): Level {
  const layout = AUTHORED_LAYOUTS[region * AUTHORED_PER_REGION + slot];
  return buildLevel({
    id: region * LEVELS_PER_REGION + slot,
    name: layout.name,
    region,
    size: REGIONS[region].size,
    routes: layout.routes,
    routeColors: layout.routeColors,
    obstacles: layout.obstacles ?? [],
    rocks: layout.rocks ?? [],
    pits: layout.pits ?? [],
    bridges: layout.bridges ?? [],
    locked: layout.locked ?? [],
    linkGroups: layout.linkGroups ?? [],
    reverseLinks: layout.reverseLinks ?? [],
    oneWay: layout.oneWay ?? [],
    switches: layout.switches ?? [],
    decoys: layout.decoys,
  }, { skipPar: true });
}

function globalProfile(levelNum: number): {
  size: number;
  bulbs: number;
  obstacles: number;
  rocks: number;
  pits: number;
  bridges: number;
  locked: number;
  links: number;
  reverseLinks?: boolean;
  oneWay: number;
  switches: number;
  color: boolean;
  minReference?: number;
  maxReference?: number;
} {
  if (levelNum <= 15) {
    // 11-15: 4x4, introduce single switch smoothly (par 6..9, no L12 spike)
    const bounds: Readonly<Record<number, [number, number]>> = {
      11: [6, 6],
      12: [7, 7],
      13: [7, 8],
      14: [8, 8],
      15: [9, 9],
    };
    const [minReference, maxReference] = bounds[levelNum] ?? [6, 9];
    return {
      size: 4,
      bulbs: 2,
      obstacles: 0,
      rocks: 0,
      pits: 0,
      bridges: 0,
      locked: 0,
      links: 0,
      oneWay: 0,
      switches: 1,
      color: false,
      minReference,
      maxReference,
    };
  }
  if (levelNum <= 20) {
    // 16-20: 4x4, introduce dual switches cleanly (par 7..10, no rocks/pits/locked)
    const bounds: Readonly<Record<number, [number, number]>> = {
      16: [7, 7],
      17: [8, 8],
      18: [8, 9],
      19: [9, 10],
      20: [10, 11],
    };
    const [minReference, maxReference] = bounds[levelNum] ?? [7, 10];
    return {
      size: 4,
      bulbs: 2,
      obstacles: 0,
      rocks: 0,
      pits: 0,
      bridges: 0,
      locked: 0,
      links: 0,
      oneWay: 0,
      switches: 2,
      color: false,
      minReference,
      maxReference,
    };
  }
    if (levelNum <= 35) {
    // 31-35: 5x5, couple switches + oneWay + linkGroups (including counter-rotation)
    return {
      size: 5,
      bulbs: 3,
      obstacles: 1,
      rocks: 0,
      pits: 0,
      bridges: 0,
      locked: 0,
      links: 1,
      reverseLinks: true,
      oneWay: 1,
      switches: 1,
      color: false,
    };
  }
  if (levelNum <= 40) {
    // 36-40: 5x5, switches + oneWay + reverse linkGroups + optional shortcut rock & 1 locked wire
    return {
      size: 5,
      bulbs: 3,
      obstacles: 1,
      rocks: 1,
      pits: 0,
      bridges: 0,
      locked: 1,
      links: 1,
      reverseLinks: true,
      oneWay: 1,
      switches: 1,
      color: false,
    };
  }
  if (levelNum <= 55) {
    // 51-55: 6x6, dual-color + true insulated bridge + switch + oneWay + reverse linkGroup
    return {
      size: 6,
      bulbs: 3,
      obstacles: 1,
      rocks: 1,
      pits: 1,
      bridges: 1,
      locked: 1,
      links: 1,
      reverseLinks: true,
      oneWay: 1,
      switches: 1,
      color: true,
    };
  }
  if (levelNum <= 60) {
    // 56-60: 6x6, dual-color + true bridge + double oneWay + switch + reverse linkGroup (compact par <= 28)
    return {
      size: 6,
      bulbs: 4,
      obstacles: 2,
      rocks: 1,
      pits: 1,
      bridges: 1,
      locked: 1,
      links: 1,
      reverseLinks: true,
      oneWay: 2,
      switches: 1,
      color: true,
    };
  }
  if (levelNum <= 75) {
    // 71-75: 7x7, dual-color + multi-bridge + double oneWay + dual switch + reverse linkGroup
    return {
      size: 7,
      bulbs: 4,
      obstacles: 1,
      rocks: 1,
      pits: 1,
      bridges: 2,
      locked: 1,
      links: 2,
      reverseLinks: true,
      oneWay: 2,
      switches: 2,
      color: true,
    };
  }
  // 76-80: 7x7 endgame escalation with all real mechanics & bounded blocker clutter
  return {
    size: 7,
    bulbs: 5,
    obstacles: 2,
    rocks: 1,
    pits: 1,
    bridges: 2,
    locked: 2,
    links: 3,
    reverseLinks: true,
    oneWay: 2,
    switches: 2,
    color: true,
  };
}

function generated(region: number, slot: number): Level {
  const id0 = region * LEVELS_PER_REGION + slot;
  const levelNum = id0 + 1;
  const tuned = globalProfile(levelNum);
  const seed = VETTED_CAMPAIGN_SEEDS[id0] ?? (0x51ed + region * 1000 + slot);
  return generateLevel(seed, {
    id: id0,
    name: GENERATED_LEVEL_NAMES[id0] ?? `${REGIONS[region].name} ${slot + 1}`,
    region,
    size: tuned.size,
    bulbs: tuned.bulbs,
    obstacles: tuned.obstacles,
    rocks: tuned.rocks,
    pits: tuned.pits,
    bridges: tuned.bridges,
    locked: tuned.locked,
    links: tuned.links,
    reverseLinks: tuned.reverseLinks,
    oneWay: tuned.oneWay,
    switches: tuned.switches,
    color: tuned.color,
    ...(tuned.minReference !== undefined ? { minReference: tuned.minReference } : {}),
    ...(tuned.maxReference !== undefined ? { maxReference: tuned.maxReference } : {}),
    ...(levelNum <= 20 ? { qualityGate: true } : {}),
    skipPar: true,
  });
}

function attachCampaignPar(level: Level): Level {
  const precomputed = PAR_MAP[String(level.id)];
  if (typeof precomputed === 'number' && Number.isInteger(precomputed) && precomputed > 0) {
    level.par = precomputed;
    return level;
  }
  const allowMissing = typeof process !== 'undefined' && process.env?.CIRCUIT_ALLOW_MISSING_PAR === '1';
  if (allowMissing) {
    level.par = level.reference;
    return level;
  }
  const message = `Missing or invalid precomputed par for campaign level ${level.id}`;
  if (isDevOrTestEnv()) {
    throw new Error(message);
  }
  console.warn(`[Circuit] ${message}; falling back to reference=${level.reference}`);
  level.par = level.reference;
  return level;
}

export const LEVELS: Level[] = REGIONS.flatMap((_region, region) =>
  Array.from({ length: LEVELS_PER_REGION }, (_, slot) =>
    attachCampaignPar(slot < AUTHORED_PER_REGION ? authored(region, slot) : generated(region, slot))));
