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
  10: 20983, 11: 20984, 12: 20985, 13: 20986, 14: 20987, 15: 20988, 16: 20989, 17: 20990, 18: 20991, 19: 20992,
  30: 21983, 31: 21984, 32: 21985, 33: 21986, 34: 21987, 35: 21988, 36: 21989, 37: 21990, 38: 21991, 39: 21992,
  50: 22983, 51: 22984, 52: 22985, 53: 22986, 54: 22987, 55: 22993, 56: 22994, 57: 22990, 58: 22991, 59: 22992,
  70: 23983, 71: 23984, 72: 23985, 73: 23986, 74: 23987, 75: 24119, 76: 23989, 77: 24121, 78: 24122, 79: 23992,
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
    oneWay: layout.oneWay ?? [],
    switches: layout.switches ?? [],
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
  switches: number;
  color: boolean;
} {
  if (levelNum <= 15) {
    // 11-15: 4x4, introduce rocks
    return {
      size: 4,
      bulbs: 2,
      obstacles: 1,
      rocks: 1,
      pits: 0,
      bridges: 0,
      locked: 0,
      links: 0,
      oneWay: 0,
      switches: 0,
      color: false,
    };
  }
  if (levelNum <= 20) {
    // 16-20: 4x4, introduce locked wires + rocks
    return {
      size: 4,
      bulbs: 2,
      obstacles: 2,
      rocks: 2,
      pits: 0,
      bridges: 0,
      locked: 1,
      links: 0,
      oneWay: 0,
      switches: 0,
      color: false,
    };
  }
  if (levelNum <= 33) {
    // 31-33: 5x5, introduce links + switches + bridges cleanly without rocks/pits/locks overload
    return {
      size: 5,
      bulbs: 3,
      obstacles: 1,
      rocks: 0,
      pits: 0,
      bridges: 1,
      locked: 0,
      links: 1,
      oneWay: 0,
      switches: 1,
      color: false,
    };
  }
  if (levelNum <= 35) {
    // 34-35: 5x5, add rocks + locked gates alongside switches + links + bridges
    return {
      size: 5,
      bulbs: 3,
      obstacles: 1,
      rocks: 1,
      pits: 0,
      bridges: 1,
      locked: 1,
      links: 1,
      oneWay: 0,
      switches: 1,
      color: false,
    };
  }
  if (levelNum <= 40) {
    // 36-40: 5x5, add rocks + pits + double locked gates below 6x6 tier
    return {
      size: 5,
      bulbs: 3,
      obstacles: 1,
      rocks: 1,
      pits: 1,
      bridges: 1,
      locked: 2,
      links: 1,
      oneWay: 0,
      switches: 1,
      color: false,
    };
  }
  if (levelNum <= 55) {
    // 51-55: 6x6, oneWay + switch + bridges + links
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
      switches: 1,
      color: false,
    };
  }
  if (levelNum <= 60) {
    // 56-60: 6x6, double oneWay + switch + bridge/link (kept compact below 7x7 tier)
    return {
      size: 6,
      bulbs: 4,
      obstacles: 2,
      rocks: 1,
      pits: 1,
      bridges: 1,
      locked: 2,
      links: 1,
      oneWay: 2,
      switches: 1,
      color: false,
    };
  }
  if (levelNum <= 75) {
    // 71-75: 7x7, dual-color + double oneWay + dual switch synergy
    return {
      size: 7,
      bulbs: 4,
      obstacles: 3,
      rocks: 2,
      pits: 1,
      bridges: 2,
      locked: 2,
      links: 2,
      oneWay: 2,
      switches: 2,
      color: true,
    };
  }
  // 76-80: 7x7 endgame escalation combining dual-color + dual-oneWay + dual-switches + all mechanics
  return {
    size: 7,
    bulbs: 5,
    obstacles: 3,
    rocks: 2,
    pits: 2,
    bridges: 2,
    locked: 2,
    links: 3,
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
    switches: tuned.switches,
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
