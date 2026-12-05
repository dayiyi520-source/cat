import { buildLevel } from './levels';
import { resolveOptimalPar } from './par-utils';
import { canRotateTile, evaluate, isRotatable, referenceRotations } from './rules';
import type { CircuitColor, Coordinate, Level } from './rules';

export interface GenerateOptions {
  size: number;
  bulbs: number;
  obstacles: number;
  rocks?: number;
  pits?: number;
  bridges?: number;
  locked?: number;
  links?: number;
  oneWay?: number;
  color?: boolean;
  id?: number;
  name?: string;
  region?: number;
  skipPar?: boolean;
}

export interface EndlessStageProfile {
  size: number;
  bulbs: number;
  obstacles: number;
  locked: number;
  bridges: number;
  links: number;
  rocks: number;
  pits: number;
  oneWay: number;
  color: boolean;
  modifier: string;
  seed: number;
}

/** Progressive Endless stage plan: oneWay at stage 6+ (idx>=5), color at stage 12+ (idx>=11), combined at stage 18+ (idx>=17). */
export function endlessStageProfile(index: number, runSeed: number): EndlessStageProfile {
  const isTactical = index > 0 && index % 4 === 3;
  const size = 4 + Math.min(3, Math.floor(index / 4));
  const bulbs = 1 + Math.min(3, Math.floor(index / 3));
  const obstacles = Math.min(2, Math.floor(index / 3));
  const locked = isTactical ? Math.max(2, Math.min(4, Math.floor(index / 2) + 1)) : (index >= 1 ? Math.min(3, Math.floor(index / 2)) : 0);
  const bridges = (index >= 3 || isTactical) && size >= 5 ? 1 : 0;
  const links = index >= 4 && size >= 5 ? Math.min(2, Math.floor((index - 2) / 3)) : 0;
  const rocks = isTactical ? Math.max(1, Math.min(3, Math.floor(index / 3) + 1)) : (index >= 1 ? Math.min(2, Math.floor(index / 3)) : 0);
  const pits = isTactical ? Math.max(1, Math.min(2, Math.floor(index / 4) + 1)) : (index >= 2 ? Math.min(2, Math.floor(index / 4)) : 0);
  const color = index >= 11;
  const rawOneWay = index >= 17
    ? Math.min(3, 1 + Math.floor((index - 17) / 3))
    : index >= 5
      ? (color ? 1 : Math.min(2, 1 + Math.floor((index - 5) / 4)))
      : 0;
  const oneWay = size <= 6 ? Math.min(2, rawOneWay) : rawOneWay;
  const seed = runSeed + index * 7919;
  const pool = ['none', 'tight', 'timed', 'crowded'];
  const modifier = isTactical ? 'tactical' : (pool[seed % pool.length] ?? 'none');
  return { size, bulbs, obstacles, locked, bridges, links, rocks, pits, oneWay, color, modifier, seed };
}

const generatedParCache = new Map<string, number>();

function parCacheKey(seed: number, options: GenerateOptions): string {
  return `${seed}:${options.id ?? ''}:${options.size}:${options.bulbs}:${options.obstacles}:${options.rocks ?? 0}:${options.pits ?? 0}:${options.bridges ?? 0}:${options.locked ?? 0}:${options.links ?? 0}:${options.oneWay ?? 0}:${options.color ? 1 : 0}`;
}

export function clearGeneratedParCache(): void {
  generatedParCache.clear();
}

export function getGeneratedParCacheSize(): number {
  return generatedParCache.size;
}

function rngFrom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const shuffle = <T>(items: T[], next: () => number): T[] => {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
};

const STEPS: Coordinate[] = [[1, 0], [0, -1], [0, 1], [-1, 0]];

function computeRouteMasks(size: number, routes: Coordinate[][]): number[] {
  const masks = new Array<number>(size * size).fill(0);
  const dirs = [
    { bit: 1, opp: 4, dx: 0, dy: -1 },
    { bit: 2, opp: 8, dx: 1, dy: 0 },
    { bit: 4, opp: 1, dx: 0, dy: 1 },
    { bit: 8, opp: 2, dx: -1, dy: 0 },
  ];
  for (const route of routes) {
    for (let i = 1; i < route.length; i++) {
      let [x, y] = route[i - 1];
      const [ex, ey] = route[i];
      const dx = Math.sign(ex - x);
      const dy = Math.sign(ey - y);
      const d = dirs.find((item) => item.dx === dx && item.dy === dy);
      if (!d) continue;
      while (x !== ex || y !== ey) {
        const cur = y * size + x;
        x += dx;
        y += dy;
        const nxt = y * size + x;
        masks[cur] |= d.bit;
        masks[nxt] |= d.opp;
      }
    }
  }
  return masks;
}

// Walk from `start` until reaching a cell (x, y) whose north neighbor (x, y - 1)
// is free and valid as an upright bulb terminal (South entry port, rot = 0).
function walkToNorthBulb(
  next: () => number,
  size: number,
  initialVisited: number[],
  startPath: Coordinate[],
  minSteps: number,
  canEndAtBulb: (bx: number, by: number) => boolean,
  blocked: Set<number>,
  crossable?: Map<number, 'h' | 'v'>,
): { path: Coordinate[]; crossed: number[] } | null {
  const visited = new Set<number>(initialVisited);
  const path: Coordinate[] = [...startPath];
  const crossed: number[] = [];
  const depth = size * size + 4;

  const visit = (x: number, y: number, step: number): boolean => {
    if (step >= minSteps && y > 0) {
      const bx = x;
      const by = y - 1;
      const bKey = by * size + bx;
      if (!visited.has(bKey) && !blocked.has(bKey) && (!crossable || !crossable.has(bKey)) && canEndAtBulb(bx, by)) {
        path.push([bx, by]);
        return true;
      }
    }
    if (step > depth) return false;

    for (const [dx, dy] of shuffle(STEPS, next)) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
      const key = ny * size + nx;
      if (visited.has(key)) continue;

      const crossDir = crossable?.get(key);
      if (crossDir) {
        // Must cross perpendicularly and continue straight out to a free cell
        const perpendicular = (crossDir === 'h' && dx === 0 && dy !== 0) || (crossDir === 'v' && dy === 0 && dx !== 0);
        if (!perpendicular) continue;
        const ax = nx + dx;
        const ay = ny + dy;
        if (ax < 0 || ay < 0 || ax >= size || ay >= size) continue;
        const afterKey = ay * size + ax;
        if (visited.has(afterKey) || blocked.has(afterKey) || crossable?.has(afterKey)) continue;

        visited.add(key);
        visited.add(afterKey);
        path.push([nx, ny], [ax, ay]);
        crossed.push(key);
        if (visit(ax, ay, step + 2)) return true;
        crossed.pop();
        path.pop();
        path.pop();
        visited.delete(afterKey);
        visited.delete(key);
        continue;
      }

      if (blocked.has(key)) continue;
      visited.add(key);
      path.push([nx, ny]);
      if (visit(nx, ny, step + 1)) return true;
      visited.delete(key);
      path.pop();
    }
    return false;
  };

  const [sx, sy] = startPath[startPath.length - 1];
  return visit(sx, sy, 0) ? { path, crossed } : null;
}

function attempt(seed: number, options: GenerateOptions): Level | null {
  const next = rngFrom(seed);
  const size = options.size;
  const blocked = new Set<number>();
  const bridgeCells: Coordinate[] = [];
  const bridgeSet = new Set<number>();

  const isColor = Boolean(options.color);
  const routes: Coordinate[][] = [];
  const routeColors: CircuitColor[] = [];
  const bulbsWanted = Math.max(isColor ? 2 : 1, options.bulbs);
  const wantBridges = options.bridges ?? 0;
  let protectedKeys: Set<number>;

  if (isColor) {
    const candidateRows = Array.from({ length: Math.max(2, size - 1) }, (_, i) => i + 1);
    const shuffledRows = shuffle(candidateRows, next);
    const rowRed = shuffledRows[0];
    const rowBlue = shuffledRows.find((r) => Math.abs(r - rowRed) >= 2) ?? shuffledRows[1];
    const redPowerKey = rowRed * size;
    const redFirstKey = rowRed * size + 1;
    const bluePowerKey = rowBlue * size;
    const blueFirstKey = rowBlue * size + 1;
    protectedKeys = new Set([redPowerKey, redFirstKey, bluePowerKey, blueFirstKey]);

    const redInitialBlocked = new Set([bluePowerKey, blueFirstKey]);
    const redWalk = walkToNorthBulb(
      next,
      size,
      [redPowerKey, redFirstKey],
      [[0, rowRed], [1, rowRed]],
      Math.max(2, size - 2),
      (bx, by) => bx >= 2 && (by === 0 || bx === size - 1 || next() < 0.45),
      redInitialBlocked,
    );
    if (!redWalk || redWalk.path.length < 3) return null;
    routes.push(redWalk.path);
    routeColors.push('red');
    for (const [x, y] of redWalk.path) blocked.add(y * size + x);

    const redMasks = computeRouteMasks(size, [redWalk.path]);
    const redCrossable = new Map<number, 'h' | 'v'>();
    if (wantBridges > 0) {
      for (let i = 0; i < redMasks.length; i++) {
        if (i === redPowerKey || i === redFirstKey) continue;
        if (redMasks[i] === 10) redCrossable.set(i, 'h');
        else if (redMasks[i] === 5) redCrossable.set(i, 'v');
      }
    }

    const blueBlocked = new Set(blocked);
    const blueWalk = walkToNorthBulb(
      next,
      size,
      [bluePowerKey, blueFirstKey],
      [[0, rowBlue], [1, rowBlue]],
      Math.max(2, size - 2),
      (bx, by) => bx >= 2 && (by === 0 || bx === size - 1 || next() < 0.45),
      blueBlocked,
      redCrossable.size > 0 ? redCrossable : undefined,
    );
    if (!blueWalk || blueWalk.path.length < 3) return null;
    routes.push(blueWalk.path);
    routeColors.push('blue');
    for (const [x, y] of blueWalk.path) blocked.add(y * size + x);
    for (const cKey of blueWalk.crossed) {
      if (!bridgeSet.has(cKey)) {
        bridgeSet.add(cKey);
        bridgeCells.push([cKey % size, Math.floor(cKey / size)]);
      }
    }

    for (let branch = 2; branch < bulbsWanted; branch++) {
      const targetColor: CircuitColor = branch % 2 === 0 ? 'red' : 'blue';
      const sameColorRoutes = routes.filter((_r, rIdx) => routeColors[rIdx] === targetColor);
      const allMasks = computeRouteMasks(size, routes);
      const bulbKeys = new Set(routes.map((r) => {
        const last = r[r.length - 1];
        return last[1] * size + last[0];
      }));
      const candidates: Coordinate[] = [];
      for (const r of sameColorRoutes) {
        for (let i = 1; i < r.length - 1; i++) {
          const [cx, cy] = r[i];
          const k = cy * size + cx;
          if (protectedKeys.has(k) || bulbKeys.has(k) || bridgeSet.has(k)) continue;
          candidates.push([cx, cy]);
        }
      }
      if (!candidates.length) break;

      let added = false;
      for (const [bx, by] of shuffle(candidates, next).slice(0, 6)) {
        const crossable = new Map<number, 'h' | 'v'>();
        if (bridgeCells.length < wantBridges) {
          for (let i = 0; i < allMasks.length; i++) {
            if (protectedKeys.has(i) || bridgeSet.has(i)) continue;
            if (allMasks[i] === 10) crossable.set(i, 'h');
            else if (allMasks[i] === 5) crossable.set(i, 'v');
          }
        }
        const branchBlocked = new Set(blocked);
        branchBlocked.delete(by * size + bx);
        const res = walkToNorthBulb(
          next,
          size,
          [by * size + bx],
          [[bx, by]],
          2,
          (gx, gy) => gy === 0 || gx === size - 1 || next() < 0.45,
          branchBlocked,
          crossable.size > 0 ? crossable : undefined,
        );
        if (!res || res.path.length < 3) continue;
        for (const [x, y] of res.path) {
          const k = y * size + x;
          if (k !== by * size + bx) blocked.add(k);
        }
        for (const cKey of res.crossed) {
          if (!bridgeSet.has(cKey)) {
            bridgeSet.add(cKey);
            bridgeCells.push([cKey % size, Math.floor(cKey / size)]);
          }
        }
        routes.push(res.path);
        routeColors.push(targetColor);
        added = true;
        break;
      }
      if (!added) {
        for (const [bx, by] of shuffle(candidates, next).slice(0, 4)) {
          const branchBlocked = new Set(blocked);
          branchBlocked.delete(by * size + bx);
          const res = walkToNorthBulb(next, size, [by * size + bx], [[bx, by]], 2, () => true, branchBlocked);
          if (!res || res.path.length < 3) continue;
          for (const [x, y] of res.path) {
            const k = y * size + x;
            if (k !== by * size + bx) blocked.add(k);
          }
          routes.push(res.path);
          routeColors.push(targetColor);
          break;
        }
      }
    }
  } else {
    // Power always sits at [0, startRow] and exits East to [1, startRow] (rot=0, upright).
    const startRow = 1 + Math.floor(next() * Math.max(1, size - 2));
    const powerKey = startRow * size;
    const firstKey = startRow * size + 1;
    protectedKeys = new Set([powerKey, firstKey]);
    const mainWalk = walkToNorthBulb(
      next,
      size,
      [powerKey, firstKey],
      [[0, startRow], [1, startRow]],
      Math.max(2, size - 1),
      (bx, by) => bx >= Math.max(2, Math.floor(size / 2)) && (by === 0 || bx === size - 1 || next() < 0.35),
      blocked,
    );
    if (!mainWalk || mainWalk.path.length < 4) return null;

    const main = mainWalk.path;
    for (const [x, y] of main) blocked.add(y * size + x);
    routes.push(main);

    for (let branch = 1; branch < bulbsWanted; branch++) {
      const masks = computeRouteMasks(size, routes);
      const bulbKeys = new Set(routes.map((r) => {
        const last = r[r.length - 1];
        return last[1] * size + last[0];
      }));
      const candidates: Coordinate[] = [];
      for (const r of routes) {
        for (let i = 1; i < r.length - 1; i++) {
          const [cx, cy] = r[i];
          const k = cy * size + cx;
          if (k === powerKey || bulbKeys.has(k) || bridgeSet.has(k)) continue;
          candidates.push([cx, cy]);
        }
      }
      if (!candidates.length) break;

      let added = false;
      for (const [bx, by] of shuffle(candidates, next).slice(0, 6)) {
        const crossable = new Map<number, 'h' | 'v'>();
        if (bridgeCells.length < wantBridges) {
          for (let i = 0; i < masks.length; i++) {
            if (i === firstKey || i === powerKey || bridgeSet.has(i)) continue;
            if (masks[i] === 10) crossable.set(i, 'h');
            else if (masks[i] === 5) crossable.set(i, 'v');
          }
        }

        const branchBlocked = new Set(blocked);
        branchBlocked.delete(by * size + bx);
        const res = walkToNorthBulb(
          next,
          size,
          [by * size + bx],
          [[bx, by]],
          2,
          (gx, gy) => gy === 0 || gx === size - 1 || next() < 0.45,
          branchBlocked,
          crossable.size > 0 ? crossable : undefined,
        );
        if (!res || res.path.length < 3) continue;
        if (bridgeCells.length < wantBridges && res.crossed.length === 0 && next() < 0.65) continue;

        for (const [x, y] of res.path) {
          const k = y * size + x;
          if (k !== by * size + bx) blocked.add(k);
        }
        for (const cKey of res.crossed) {
          if (!bridgeSet.has(cKey)) {
            bridgeSet.add(cKey);
            bridgeCells.push([cKey % size, Math.floor(cKey / size)]);
          }
        }
        routes.push(res.path);
        added = true;
        break;
      }
      if (!added) {
        for (const [bx, by] of shuffle(candidates, next).slice(0, 4)) {
          const branchBlocked = new Set(blocked);
          branchBlocked.delete(by * size + bx);
          const res = walkToNorthBulb(
            next,
            size,
            [by * size + bx],
            [[bx, by]],
            2,
            () => true,
            branchBlocked,
          );
          if (!res || res.path.length < 3) continue;
          for (const [x, y] of res.path) {
            const k = y * size + x;
            if (k !== by * size + bx) blocked.add(k);
          }
          routes.push(res.path);
          break;
        }
      }
    }
  }

  const finalMasks = computeRouteMasks(size, routes);
  const bulbSet = new Set(routes.map((r) => {
    const last = r[r.length - 1];
    return last[1] * size + last[0];
  }));

  // Collect rotatable route coordinates (excluding power, bulbs, bridges, and source-adjacent cells)
  const rotatableRouteCoords: Coordinate[] = [];
  for (let i = 0; i < finalMasks.length; i++) {
    const m = finalMasks[i];
    if (!m || protectedKeys.has(i) || bulbSet.has(i) || bridgeSet.has(i)) continue;
    const deg = [1, 2, 4, 8].filter((b) => m & b).length;
    if (deg === 2 || deg === 3) {
      rotatableRouteCoords.push([i % size, Math.floor(i / size)]);
    }
  }

  const wantOneWay = Math.max(0, options.oneWay ?? 0);
  const straightCandidates: Coordinate[] = [];
  for (const coord of rotatableRouteCoords) {
    const idx = coord[1] * size + coord[0];
    const m = finalMasks[idx];
    if (m === 5 || m === 10) straightCandidates.push(coord);
  }
  const oneWayCoords = shuffle(straightCandidates, next).slice(0, wantOneWay);
  const oneWaySet = new Set(oneWayCoords.map(([x, y]) => y * size + x));

  const nonGateRotatable = rotatableRouteCoords.filter(([x, y]) => !oneWaySet.has(y * size + x));
  const shuffledRoute = shuffle(nonGateRotatable, next);
  const lockedCount = Math.min(options.locked ?? 0, Math.max(0, Math.floor(shuffledRoute.length * 0.35)));
  const lockedCoords = shuffledRoute.slice(0, lockedCount);

  const remainingForLinks = shuffledRoute.slice(lockedCount);
  const linksWanted = Math.min(options.links ?? 0, Math.floor(remainingForLinks.length / 2));
  const linkGroups: Coordinate[][] = [];
  for (let g = 0; g < linksWanted; g++) {
    linkGroups.push([remainingForLinks[g * 2], remainingForLinks[g * 2 + 1]]);
  }

  const free: Coordinate[] = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!blocked.has(y * size + x)) free.push([x, y]);
    }
  }
  const routeAdj = ([cx, cy]: Coordinate) =>
    STEPS.filter(([dx, dy]) => {
      const nx = cx + dx;
      const ny = cy + dy;
      return nx >= 0 && ny >= 0 && nx < size && ny < size && finalMasks[ny * size + nx] > 0;
    }).length;
  const freeSorted = shuffle(free, next).sort((a, b) => routeAdj(b) - routeAdj(a));
  const rockCount = Math.min(options.rocks ?? 0, Math.floor(freeSorted.length * 0.25));
  const rocks = freeSorted.slice(0, rockCount);
  const pitCount = Math.min(options.pits ?? 0, Math.max(0, Math.floor(freeSorted.length * 0.25)));
  const pits = freeSorted.slice(rockCount, rockCount + pitCount);
  const remainingFree = freeSorted.slice(rockCount + pitCount);
  const obstacles = shuffle(remainingFree, next).slice(0, Math.min(options.obstacles, Math.floor(free.length * 0.4)));

  return buildLevel({
    id: options.id ?? 1000 + seed,
    name: options.name ?? `随机 ${size}×${size}`,
    region: options.region ?? Math.min(3, Math.max(0, size - 4)),
    size,
    routes,
    ...(isColor ? { routeColors } : {}),
    obstacles,
    rocks,
    pits,
    bridges: bridgeCells,
    locked: lockedCoords,
    linkGroups,
    oneWay: oneWayCoords,
  }, { skipPar: true });
}

export function generateLevel(seed: number, options: GenerateOptions): Level {
  let best: Level | null = null;
  for (let i = 0; i < 64; i++) {
    const level = attemptSeed(seed + i * 7919, options);
    if (!level) continue;
    if (!best) best = level;
    const hasWantedBridge = !options.bridges || level.tiles.some((t) => t.kind === 'bridge');
    const hasWantedLinks = !options.links || level.tiles.some((t) => (t.linkGroup ?? 0) > 0);
    const hasWantedLocked = !options.locked || level.tiles.some((t) => t.locked === true);
    const oneWayCount = level.tiles.filter((t) => t.kind === 'oneWay').length;
    const hasWantedOneWay = !options.oneWay || oneWayCount >= Math.min(options.oneWay, 2);
    const hasWantedColor = !options.color || ((level.sources?.length ?? 0) >= 2 && (level.goalColors?.includes('red') ?? false) && (level.goalColors?.includes('blue') ?? false));
    const scoreFit =
      (level.goals.length >= options.bulbs ? 10 : level.goals.length)
      + (hasWantedBridge ? 4 : 0)
      + (hasWantedLinks ? 4 : 0)
      + (hasWantedLocked ? 2 : 0)
      + (options.oneWay ? Math.min(options.oneWay, oneWayCount) * 4 : 0)
      + (hasWantedColor ? 8 : 0);
    const bestOneWayCount = best.tiles.filter((t) => t.kind === 'oneWay').length;
    const bestColor = !options.color || ((best.sources?.length ?? 0) >= 2 && (best.goalColors?.includes('red') ?? false) && (best.goalColors?.includes('blue') ?? false));
    const bestFit =
      (best.goals.length >= options.bulbs ? 10 : best.goals.length)
      + (!options.bridges || best.tiles.some((t) => t.kind === 'bridge') ? 4 : 0)
      + (!options.links || best.tiles.some((t) => (t.linkGroup ?? 0) > 0) ? 4 : 0)
      + (!options.locked || best.tiles.some((t) => t.locked === true) ? 2 : 0)
      + (options.oneWay ? Math.min(options.oneWay, bestOneWayCount) * 4 : 0)
      + (bestColor ? 8 : 0);

    if (scoreFit > bestFit) best = level;
    if (level.goals.length >= options.bulbs && hasWantedBridge && hasWantedLinks && hasWantedLocked && hasWantedOneWay && hasWantedColor) {
      return attachGeneratedPar(level, seed, options);
    }
  }
  if (best) return attachGeneratedPar(best, seed, options);
  throw new Error(`Cannot generate level for seed ${seed}`);
}

function attachGeneratedPar(level: Level, seed: number, options: GenerateOptions): Level {
  if (options.skipPar) {
    level.par = level.reference;
    return level;
  }
  const key = parCacheKey(seed, options);
  const cached = generatedParCache.get(key);
  if (cached !== undefined) {
    level.par = cached;
    return level;
  }
  const { par, exact } = resolveOptimalPar(level);
  level.par = par;
  if (exact) generatedParCache.set(key, par);
  return level;
}

function attemptSeed(seed: number, options: GenerateOptions): Level | null {
  try {
    const level = attempt(seed, options);
    if (!level) return null;
    const ref = referenceRotations(level);
    const solved = evaluate(level, ref);
    if (!solved.solved || (solved.mixed?.size ?? 0) > 0) return null;
    if (evaluate(level, level.tiles.map((t) => t.initial)).solved) return null;
    if (level.reference < 1) return null;
    // Ensure at least one rotatable unlocked tile exists
    if (!level.tiles.some((t) => t.required && canRotateTile(t) && isRotatable(t.kind))) return null;
    if (options.color) {
      if ((level.sources?.length ?? 0) < 2) return null;
      if (!level.goalColors?.includes('red') || !level.goalColors?.includes('blue')) return null;
    }
    if ((options.oneWay ?? 0) > 0) {
      const gates = level.tiles
        .map((t, idx) => (t.kind === 'oneWay' ? idx : -1))
        .filter((idx) => idx >= 0);
      if (gates.length === 0) return null;
      // Every placed oneWay gate must carry essential current on a source->bulb path
      for (const gateIdx of gates) {
        const flipped = [...ref];
        flipped[gateIdx] = (flipped[gateIdx] + 2) % 4;
        if (evaluate(level, flipped).solved) return null;
      }
    }
    return level;
  } catch {
    return null;
  }
}

export const ARENA_MEDIUM_OPTIONS: Readonly<GenerateOptions> = {
  size: 5,
  bulbs: 3,
  obstacles: 1,
  locked: 1,
  bridges: 1,
  links: 0,
  rocks: 1,
  pits: 1,
  oneWay: 0,
  color: false,
  region: 1,
};

const arenaLevelCache = new Map<number, Level>();

function normalizeArenaSeed(seed: number): number {
  if (!Number.isFinite(seed)) return 1;
  const n = Math.abs(Math.trunc(seed)) % 2147483646;
  return n + 1;
}

function cloneLevel(level: Level, nameOverride?: string): Level {
  return {
    ...level,
    name: nameOverride ?? level.name,
    tiles: level.tiles.map((t) => ({ ...t })),
    goals: [...level.goals],
    ...(level.sources ? { sources: level.sources.map((s) => ({ ...s })) } : {}),
    ...(level.goalColors ? { goalColors: [...level.goalColors] } : {}),
  };
}

/** Deterministic daily Arena seed: hash('arena-' + dayKey). Identical on the same day across all clients. */
export function arenaSeedForDay(dayKey: string): number {
  const input = `arena-${dayKey}`;
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 2147483646) + 1;
}

/** Generate once and cache per seed, returning a fresh clone so board mutations cannot poison the cache. */
export function generateArenaLevel(seed: number, name?: string): Level {
  const normalized = normalizeArenaSeed(seed);
  let cached = arenaLevelCache.get(normalized);
  if (!cached) {
    cached = generateLevel(normalized, {
      ...ARENA_MEDIUM_OPTIONS,
      id: 10000 + (normalized % 90000),
      name: name ?? '今日 60 秒擂台',
    });
    arenaLevelCache.set(normalized, cached);
  }
  return cloneLevel(cached, name);
}

export function clearArenaLevelCache(): void {
  arenaLevelCache.clear();
}

