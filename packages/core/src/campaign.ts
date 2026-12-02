import { AUTHORED_LAYOUTS, REGIONS, buildLevel } from './levels';
import { generateLevel } from './generate';
import type { Level } from './rules';

export const LEVELS_PER_REGION = 30;
export const AUTHORED_PER_REGION = 10;

function authored(region: number, slot: number): Level {
  const layout = AUTHORED_LAYOUTS[region * AUTHORED_PER_REGION + slot];
  return buildLevel({
    id: region * LEVELS_PER_REGION + slot,
    name: layout.name,
    region,
    size: REGIONS[region].size,
    routes: layout.routes,
    obstacles: layout.obstacles ?? [],
    rocks: layout.rocks ?? [],
    pits: layout.pits ?? [],
    bridges: layout.bridges ?? [],
    locked: layout.locked ?? [],
    linkGroups: layout.linkGroups ?? [],
  });
}

function profile(region: number, step: number): {
  bulbs: number;
  obstacles: number;
  rocks: number;
  pits: number;
  bridges: number;
  locked: number;
  links: number;
} {
  switch (region) {
    case 1:
      return {
        bulbs: step >= 12 ? 3 : 2,
        obstacles: step >= 10 ? 1 : 0,
        rocks: 1,
        pits: step >= 10 ? 1 : 0,
        bridges: 0,
        locked: 1 + (step >= 10 ? 1 : 0),
        links: 0,
      };
    case 2:
      return {
        bulbs: step >= 10 ? 3 : 2,
        obstacles: 2 + (step >= 12 ? 1 : 0),
        rocks: 1,
        pits: 1,
        bridges: 1 + (step >= 12 ? 1 : 0),
        locked: 1 + (step >= 10 ? 1 : 0),
        links: 0,
      };
    case 3:
      return {
        bulbs: step >= 12 ? 4 : step >= 4 ? 3 : 2,
        obstacles: Math.min(3, 1 + Math.floor(step / 8)),
        rocks: step >= 8 ? 2 : 1,
        pits: step >= 6 ? 2 : 1,
        bridges: step >= 5 ? 1 : 0,
        locked: 1 + (step >= 8 ? 1 : 0),
        links: 1 + Math.floor(step / 9),
      };
    default:
      return {
        bulbs: step >= 10 ? 2 : 1,
        obstacles: step >= 5 ? 1 : 0,
        rocks: step >= 10 ? 1 : 0,
        pits: 0,
        bridges: 0,
        locked: 0,
        links: 0,
      };
  }
}

function generated(region: number, slot: number): Level {
  const step = slot - AUTHORED_PER_REGION;
  const tuned = profile(region, step);
  return generateLevel(0x51ed + region * 1000 + slot, {
    id: region * LEVELS_PER_REGION + slot,
    name: `${REGIONS[region].name} ${slot + 1}`,
    region,
    size: Math.min(7, REGIONS[region].size + (slot >= 20 ? 1 : 0)),
    bulbs: tuned.bulbs,
    obstacles: tuned.obstacles,
    rocks: tuned.rocks,
    pits: tuned.pits,
    bridges: tuned.bridges,
    locked: tuned.locked,
    links: tuned.links,
  });
}

export const LEVELS: Level[] = REGIONS.flatMap((_region, region) =>
  Array.from({ length: LEVELS_PER_REGION }, (_, slot) =>
    slot < AUTHORED_PER_REGION ? authored(region, slot) : generated(region, slot)));
