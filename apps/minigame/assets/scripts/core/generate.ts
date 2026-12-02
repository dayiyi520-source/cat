import { buildLevel } from './levels';
import { canRotateTile, evaluate, isRotatable, referenceRotations } from './rules';
import type { Coordinate, Level } from './rules';

export interface GenerateOptions {
  size: number;
  bulbs: number;
  obstacles: number;
  rocks?: number;
  pits?: number;
  bridges?: number;
  locked?: number;
  links?: number;
  id?: number;
  name?: string;
  region?: number;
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

  // Power always sits at [0, startRow] and exits East to [1, startRow] (rot=0, upright).
  const startRow = 1 + Math.floor(next() * Math.max(1, size - 2));
  const powerKey = startRow * size;
  const firstKey = startRow * size + 1;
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

  const routes: Coordinate[][] = [main];
  const bulbsWanted = Math.max(1, options.bulbs);
  const wantBridges = options.bridges ?? 0;

  for (let branch = 1; branch < bulbsWanted; branch++) {
    const masks = computeRouteMasks(size, routes);
    // Candidates are interior route cells (excluding power, bulbs, bridges)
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
      // Prefer routes that actually create a bridge if bridges are still wanted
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
      // Retry candidate without bridge preference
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

  const finalMasks = computeRouteMasks(size, routes);
  const bulbSet = new Set(routes.map((r) => {
    const last = r[r.length - 1];
    return last[1] * size + last[0];
  }));

  // Collect rotatable route coordinates (excluding power, bulbs, bridges, and source-adjacent cell [1, startRow])
  const rotatableRouteCoords: Coordinate[] = [];
  for (let i = 0; i < finalMasks.length; i++) {
    const m = finalMasks[i];
    if (!m || i === powerKey || i === firstKey || bulbSet.has(i) || bridgeSet.has(i)) continue;
    const deg = [1, 2, 4, 8].filter((b) => m & b).length;
    if (deg === 2 || deg === 3) {
      rotatableRouteCoords.push([i % size, Math.floor(i / size)]);
    }
  }

  const shuffledRoute = shuffle(rotatableRouteCoords, next);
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
    obstacles,
    rocks,
    pits,
    bridges: bridgeCells,
    locked: lockedCoords,
    linkGroups,
  });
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
    const scoreFit =
      (level.goals.length >= options.bulbs ? 10 : level.goals.length)
      + (hasWantedBridge ? 4 : 0)
      + (hasWantedLinks ? 4 : 0)
      + (hasWantedLocked ? 2 : 0);
    const bestFit =
      (best.goals.length >= options.bulbs ? 10 : best.goals.length)
      + (!options.bridges || best.tiles.some((t) => t.kind === 'bridge') ? 4 : 0)
      + (!options.links || best.tiles.some((t) => (t.linkGroup ?? 0) > 0) ? 4 : 0)
      + (!options.locked || best.tiles.some((t) => t.locked === true) ? 2 : 0);

    if (scoreFit > bestFit) best = level;
    if (level.goals.length >= options.bulbs && hasWantedBridge && hasWantedLinks && hasWantedLocked) return level;
  }
  if (best) return best;
  throw new Error(`Cannot generate level for seed ${seed}`);
}

function attemptSeed(seed: number, options: GenerateOptions): Level | null {
  try {
    const level = attempt(seed, options);
    if (!level) return null;
    if (!evaluate(level, referenceRotations(level)).solved) return null;
    if (evaluate(level, level.tiles.map((t) => t.initial)).solved) return null;
    if (level.reference < 1) return null;
    // Ensure at least one rotatable unlocked tile exists
    if (!level.tiles.some((t) => t.required && canRotateTile(t) && isRotatable(t.kind))) return null;
    return level;
  } catch {
    return null;
  }
}
