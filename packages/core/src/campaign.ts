import { AUTHORED_LAYOUTS, REGIONS, buildLevel } from './levels';
import { generateLevel } from './generate';
import { isDevOrTestEnv } from './par-utils';
import { canRotateTile } from './rules';
import type { Level } from './rules';
import parData from './par.json';

export const LEVELS_PER_REGION = 30;
export const AUTHORED_PER_REGION = 10;

const PAR_MAP: Record<string, number> = parData;

export function difficultyScore(level: Level): number {
  const rotatable = level.tiles.filter((t) => t.required && canRotateTile(t)).length;
  const rocks = level.tiles.filter((t) => t.kind === 'rock').length;
  const pits = level.tiles.filter((t) => t.kind === 'pit').length;
  const obstacles = level.tiles.filter((t) => t.kind === 'obstacle').length;
  const locked = level.tiles.filter((t) => t.locked).length;
  const bridges = level.tiles.filter((t) => t.kind === 'bridge').length;
  const links = new Set(level.tiles.map((t) => t.linkGroup).filter((g): g is number => (g ?? 0) > 0)).size;
  const oneWays = level.tiles.filter((t) => t.kind === 'oneWay').length;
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
    oneWay: layout.oneWay ?? [],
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
  oneWay: number;
  color: boolean;
} {
  if (levelNum <= 20) {
    // 11-20: 4x4, introduce rocks
    return {
      size: 4,
      bulbs: 2,
      obstacles: levelNum >= 15 ? 2 : 1,
      rocks: levelNum >= 16 ? 2 : 1,
      pits: 0,
      bridges: 0,
      locked: 0,
      links: 0,
      oneWay: 0,
      color: false,
    };
  }
  if (levelNum <= 30) {
    // 21-30: 4x4, introduce locked wires + rocks
    return {
      size: 4,
      bulbs: 2,
      obstacles: 2,
      rocks: levelNum >= 26 ? 2 : 1,
      pits: 0,
      bridges: 0,
      locked: levelNum >= 26 ? 2 : 1,
      links: 0,
      oneWay: 0,
      color: false,
    };
  }
  if (levelNum <= 50) {
    // 41-50: 5x5, introduce bridges on top of pits/rocks/locked
    return {
      size: 5,
      bulbs: 3,
      obstacles: levelNum >= 46 ? 2 : 1,
      rocks: 1,
      pits: 1,
      bridges: 1,
      locked: levelNum >= 46 ? 2 : 1,
      links: 0,
      oneWay: 0,
      color: false,
    };
  }
  if (levelNum <= 60) {
    // 51-60: 5x5, introduce linkGroups
    return {
      size: 5,
      bulbs: 3,
      obstacles: 2,
      rocks: 1,
      pits: 1,
      bridges: 1,
      locked: 2,
      links: levelNum >= 56 ? 2 : 1,
      oneWay: 0,
      color: false,
    };
  }
  if (levelNum <= 75) {
    // 71-75: 6x6, oneWay (1/level), no color yet
    return {
      size: 6,
      bulbs: 3,
      obstacles: 2,
      rocks: 1,
      pits: 1,
      bridges: 1,
      locked: 2,
      links: 1,
      oneWay: 1,
      color: false,
    };
  }
  if (levelNum <= 80) {
    // 76-80: 6x6, introduce red/blue dual-color circuits
    return {
      size: 6,
      bulbs: 4,
      obstacles: 2,
      rocks: 1,
      pits: 1,
      bridges: 1,
      locked: 2,
      links: 1,
      oneWay: 0,
      color: true,
    };
  }
  if (levelNum <= 90) {
    // 81-90: 7x7 smooth step-up with dual-color circuits (no boundary reset at L81)
    return {
      size: 7,
      bulbs: levelNum >= 86 ? 4 : 3,
      obstacles: levelNum >= 86 ? 3 : 2,
      rocks: levelNum >= 86 ? 2 : 1,
      pits: 1,
      bridges: 1,
      locked: 2,
      links: levelNum >= 86 ? 2 : 1,
      oneWay: 0,
      color: true,
    };
  }
  // 101-120: 7x7 endgame escalation combining oneWay + dual-color circuits + all mechanics
  return {
    size: 7,
    bulbs: levelNum >= 106 ? 5 : 4,
    obstacles: 3,
    rocks: 2,
    pits: 2,
    bridges: 2,
    locked: levelNum >= 111 ? 3 : 2,
    links: levelNum >= 111 ? 3 : 2,
    oneWay: levelNum >= 111 ? 3 : 2,
    color: true,
  };
}

function generated(region: number, slot: number): Level {
  const id0 = region * LEVELS_PER_REGION + slot;
  const levelNum = id0 + 1;
  const tuned = globalProfile(levelNum);
  return generateLevel(0x51ed + region * 1000 + slot, {
    id: id0,
    name: `${REGIONS[region].name} ${slot + 1}`,
    region,
    size: tuned.size,
    bulbs: tuned.bulbs,
    obstacles: tuned.obstacles,
    rocks: tuned.rocks,
    pits: tuned.pits,
    bridges: tuned.bridges,
    locked: tuned.locked,
    links: tuned.links,
    oneWay: tuned.oneWay,
    color: tuned.color,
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
