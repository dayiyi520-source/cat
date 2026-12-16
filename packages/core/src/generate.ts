import { buildLevel } from './levels';
import { resolveOptimalPar } from './par-utils';
import { canRotateTile, evaluate, isRotatable, neighbor, referenceRotations, DIRECTIONS } from './rules';
import { countSolutions, solveOptimal } from './solver';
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
  reverseLinks?: boolean;
  oneWay?: number;
  switches?: number;
  color?: boolean;
  id?: number;
  name?: string;
  region?: number;
  skipPar?: boolean;
  qualityGate?: boolean;
  maxReference?: number;
  minReference?: number;
  maxPathLength?: number;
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
  switches: number;
  color: boolean;
  modifier: string;
  seed: number;
}

/** Progressive Endless stage plan: switches at stage 5+ (idx>=4), oneWay at stage 6+ (idx>=5), color at stage 12+ (idx>=11), combined at stage 18+ (idx>=17). */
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
  const switches = index >= 16 ? 2 : index >= 3 && size >= 5 ? 1 : 0;
  const seed = runSeed + index * 7919;
  const pool = ['none', 'tight', 'timed', 'crowded'];
  const modifier = isTactical ? 'tactical' : (pool[seed % pool.length] ?? 'none');
  return { size, bulbs, obstacles, locked, bridges, links, rocks, pits, oneWay, switches, color, modifier, seed };
}

const generatedParCache = new Map<string, number>();
const generatedLevelCache = new Map<string, Level>();

function parCacheKey(seed: number, options: GenerateOptions): string {
  return `${seed}:${options.id ?? ''}:${options.size}:${options.bulbs}:${options.obstacles}:${options.rocks ?? 0}:${options.pits ?? 0}:${options.bridges ?? 0}:${options.locked ?? 0}:${options.links ?? 0}:${options.reverseLinks ? 1 : 0}:${options.oneWay ?? 0}:${options.switches ?? 0}:${options.color ? 1 : 0}:${options.maxReference ?? 0}:${options.maxPathLength ?? 0}`;
}

export function clearGeneratedParCache(): void {
  generatedParCache.clear();
  generatedLevelCache.clear();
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

function bfsOnMasks(
  size: number,
  masks: readonly number[],
  bridgeSet: ReadonlySet<number>,
  startCells: readonly number[],
  blockedCells: ReadonlySet<number>,
): Map<number, number> {
  const dist = new Map<number, number>();
  const visited = new Set<string>();
  const queue: { cell: number; channel: 'all' | 'h' | 'v'; d: number }[] = [];
  for (const s of startCells) {
    if (blockedCells.has(s)) continue;
    dist.set(s, 0);
    visited.add(`${s}:all`);
    queue.push({ cell: s, channel: 'all', d: 0 });
  }
  for (let head = 0; head < queue.length; head++) {
    const { cell, channel, d } = queue[head];
    DIRECTIONS.forEach((dir, dirIdx) => {
      if (channel === 'v' && (dirIdx === 1 || dirIdx === 3)) return;
      if (channel === 'h' && (dirIdx === 0 || dirIdx === 2)) return;
      if (!(masks[cell] & dir.bit)) return;
      const nxt = neighbor(cell, dirIdx, size);
      if (nxt === null || blockedCells.has(nxt) || !(masks[nxt] & dir.opposite)) return;
      const nxtChan: 'all' | 'h' | 'v' = bridgeSet.has(nxt)
        ? (dirIdx === 0 || dirIdx === 2 ? 'v' : 'h')
        : 'all';
      const key = `${nxt}:${nxtChan}`;
      if (visited.has(key)) return;
      visited.add(key);
      if (!dist.has(nxt)) dist.set(nxt, d + 1);
      queue.push({ cell: nxt, channel: nxtChan, d: d + 1 });
    });
  }
  return dist;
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
  maxSteps?: number,
): { path: Coordinate[]; crossed: number[] } | null {
  const visited = new Set<number>(initialVisited);
  const path: Coordinate[] = [...startPath];
  const crossed: number[] = [];
  const depth = maxSteps ?? (size * size + 4);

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
  let sourceKeys: number[];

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
    sourceKeys = [redPowerKey, bluePowerKey];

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
    sourceKeys = [powerKey];
    const minMainSteps = options.maxPathLength ? 2 : Math.max(2, size - 1);
    const mainWalk = walkToNorthBulb(
      next,
      size,
      [powerKey, firstKey],
      [[0, startRow], [1, startRow]],
      minMainSteps,
      (bx, by) => options.maxPathLength
        ? (by === 0 || bx >= 2 || next() < 0.6)
        : (bx >= Math.max(2, Math.floor(size / 2)) && (by === 0 || bx === size - 1 || next() < 0.35)),
      blocked,
      undefined,
      options.maxPathLength,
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

  // Place causal switch/gate pairs: trigger must be reachable from source without passing through closed gates,
  // and blocking the paired gate must disconnect at least one bulb.
  const wantSwitches = Math.max(0, options.switches ?? 0);
  const switches: { trigger: Coordinate; gate: Coordinate }[] = [];
  const switchUsedCells = new Set<number>();
  if (wantSwitches > 0) {
    const switchPool = rotatableRouteCoords.filter(([x, y]) => {
      const idx = y * size + x;
      return !oneWaySet.has(idx);
    });
    const baseDist = bfsOnMasks(size, finalMasks, bridgeSet, sourceKeys, new Set());
    const shuffledGates = shuffle(switchPool, next).sort((a, b) => {
      const da = baseDist.get(a[1] * size + a[0]) ?? 0;
      const db = baseDist.get(b[1] * size + b[0]) ?? 0;
      return db - da;
    });
    for (let s = 0; s < wantSwitches; s++) {
      let pickedPair: { trigger: Coordinate; gate: Coordinate } | null = null;
      const existingGateCells = switches.map((p) => p.gate[1] * size + p.gate[0]);
      for (const gateCoord of shuffledGates) {
        const gIdx = gateCoord[1] * size + gateCoord[0];
        if (switchUsedCells.has(gIdx)) continue;
        // Essentiality: blocking gIdx alone must leave at least one bulb unreached
        const withoutGate = bfsOnMasks(size, finalMasks, bridgeSet, sourceKeys, new Set([gIdx]));
        let blocksAnyBulb = false;
        for (const b of bulbSet) {
          if (!withoutGate.has(b)) {
            blocksAnyBulb = true;
            break;
          }
        }
        if (!blocksAnyBulb) continue;

        // Causality: trigger must be reachable while this gate (and any later gates) stay closed
        const closedSet = new Set<number>([gIdx]);
        const reachWhileGateClosed = bfsOnMasks(size, finalMasks, bridgeSet, sourceKeys, closedSet);
        // Trigger should also be reachable even when all already-selected gates aren't needed OR only existing gates open
        const trigCandidates = shuffle(switchPool, next).filter(([tx, ty]) => {
          const tIdx = ty * size + tx;
          if (tIdx === gIdx || switchUsedCells.has(tIdx) || existingGateCells.includes(tIdx)) return false;
          const d = reachWhileGateClosed.get(tIdx);
          return d !== undefined && d >= 2;
        });
        if (trigCandidates.length === 0) continue;
        // Prefer trigger on a branch distinct from gate neighbor or after an earlier branch point
        const trigCoord = trigCandidates[0];
        pickedPair = { trigger: trigCoord, gate: gateCoord };
        switchUsedCells.add(gIdx);
        switchUsedCells.add(trigCoord[1] * size + trigCoord[0]);
        break;
      }
      if (pickedPair) switches.push(pickedPair);
    }
  }

  const nonGateRotatable = rotatableRouteCoords.filter(([x, y]) => {
    const idx = y * size + x;
    return !oneWaySet.has(idx) && !switchUsedCells.has(idx);
  });
  const shuffledRoute = shuffle(nonGateRotatable, next);
  const lockedCount = Math.min(options.locked ?? 0, Math.max(0, Math.floor(shuffledRoute.length * 0.35)));
  const lockedCoords = shuffledRoute.slice(0, lockedCount);

  const remainingForLinks = [...shuffledRoute.slice(lockedCount)];
  const linksWanted = Math.min(options.links ?? 0, Math.floor(remainingForLinks.length / 2));
  const linkGroups: Coordinate[][] = [];
  const reverseLinks: Coordinate[] = [];
  const isNonStraight = ([cx, cy]: Coordinate) => {
    const m = finalMasks[cy * size + cx];
    return m !== 5 && m !== 10;
  };
  for (let g = 0; g < linksWanted && remainingForLinks.length >= 2; g++) {
    const anchorIdx = remainingForLinks.findIndex(isNonStraight);
    const firstIdx = anchorIdx >= 0 ? anchorIdx : 0;
    const first = remainingForLinks.splice(firstIdx, 1)[0];
    const partnerIdx = remainingForLinks.findIndex((c) => !isNonStraight(c));
    const second = remainingForLinks.splice(partnerIdx >= 0 ? partnerIdx : 0, 1)[0];
    linkGroups.push([first, second]);
    if (options.reverseLinks) {
      reverseLinks.push(isNonStraight(first) || !isNonStraight(second) ? first : second);
    }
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
  const safeForPit = ([cx, cy]: Coordinate) =>
    !DIRECTIONS.some((d) => {
      const nx = cx - d.dx;
      const ny = cy - d.dy;
      if (nx < 0 || ny < 0 || nx >= size || ny >= size) return false;
      return (finalMasks[ny * size + nx] & d.bit) !== 0;
    });
  const freeSorted = shuffle(free, next).sort((a, b) => routeAdj(b) - routeAdj(a));
  const rockCap = freeSorted.length >= 2 && (options.rocks ?? 0) > 0
    ? Math.max(1, Math.floor(freeSorted.length * 0.25))
    : Math.floor(freeSorted.length * 0.25);
  const rockCount = Math.min(options.rocks ?? 0, rockCap);
  const rocks = freeSorted.slice(0, rockCount);
  const rockSet = new Set(rocks.map(([x, y]) => y * size + x));
  const pitPool = freeSorted.filter(([x, y]) => !rockSet.has(y * size + x) && safeForPit([x, y]));
  const pitCount = Math.min(options.pits ?? 0, Math.max(0, Math.floor(freeSorted.length * 0.25)), pitPool.length);
  const pits = pitPool.slice(0, pitCount);
  const pitSet = new Set(pits.map(([x, y]) => y * size + x));
  const remainingFree = freeSorted.filter(([x, y]) => !rockSet.has(y * size + x) && !pitSet.has(y * size + x));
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
    ...(reverseLinks.length ? { reverseLinks } : {}),
    oneWay: oneWayCoords,
    switches,
  }, { skipPar: true });
}

export interface LevelQualityOptions {
  expectedMechanics?: {
    oneWay?: number;
    switches?: number;
    color?: boolean;
    bridges?: number;
    links?: number;
  };
  maxSolutionsCap?: number;
  timeoutMs?: number;
}

export interface LevelQualityReport {
  solvable: boolean;
  solutionCount: number;
  solutionCountExact: boolean;
  uniquenessRatio: number;
  optimalMoves: number;
  rotatableRequired: number;
  optimalMovesReasonable: boolean;
  trivialBruteForceRisk: boolean;
  essentialMechanicsOk: boolean;
  expectedMechanicsOk: boolean;
  issues: string[];
  score: number;
  accepted: boolean;
}

export function checkEssentialMechanics(level: Level): { ok: boolean; issues: string[] } {
  const issues: string[] = [];
  const ref = referenceRotations(level);
  const refEval = evaluate(level, ref);
  if (!refEval.solved || (refEval.mixed?.size ?? 0) > 0) {
    issues.push('unsolvable_reference');
    return { ok: false, issues };
  }

  // Every oneWay gate must lie on an active route (reversing it breaks the reference solution)
  const oneWayIndices = level.tiles
    .map((t, idx) => (t.kind === 'oneWay' ? idx : -1))
    .filter((idx) => idx >= 0);
  for (const gateIdx of oneWayIndices) {
    const flipped = [...ref];
    flipped[gateIdx] = (flipped[gateIdx] + 2) % 4;
    if (evaluate(level, flipped).solved) {
      issues.push(`nonessential_oneway_${gateIdx}`);
    }
  }

  // Every switch trigger must ignite during reference solve and every relay gate must be essential
  const switchTiles = level.tiles
    .map((t, idx) => (t.switchId !== undefined ? { idx, id: t.switchId } : null))
    .filter((entry): entry is { idx: number; id: number } => entry !== null);
  for (const sw of switchTiles) {
    if (!refEval.litSwitches?.has(sw.id)) {
      issues.push(`unlit_switch_${sw.id}`);
    }
    const withoutSwitch: Level = {
      ...level,
      tiles: level.tiles.map((t) => (t.switchId === sw.id ? { ...t, switchId: undefined } : t)),
    };
    if (evaluate(withoutSwitch, ref).solved) {
      issues.push(`nonessential_switch_${sw.id}`);
    }
  }

  return { ok: issues.length === 0, issues };
}

export function evaluateLevelQuality(level: Level, opts: LevelQualityOptions = {}): LevelQualityReport {
  const issues: string[] = [];
  const ref = referenceRotations(level);
  const refEval = evaluate(level, ref);
  const initEval = evaluate(level, level.tiles.map((t) => t.initial));
  const solvable = refEval.solved && (refEval.mixed?.size ?? 0) === 0;
  if (!solvable) issues.push('not_solvable');
  if (initEval.solved) issues.push('already_solved');

  const rotatableRequired = level.tiles.filter((t) => t.required && canRotateTile(t)).length;
  const essential = checkEssentialMechanics(level);
  if (!essential.ok) issues.push(...essential.issues);

  let expectedMechanicsOk = true;
  if (opts.expectedMechanics) {
    const exp = opts.expectedMechanics;
    const oneWays = level.tiles.filter((t) => t.kind === 'oneWay').length;
    const switches = level.tiles.filter((t) => t.switchId !== undefined).length;
    const bridges = level.tiles.filter((t) => t.kind === 'bridge').length;
    const links = new Set(level.tiles.map((t) => t.linkGroup).filter((g): g is number => (g ?? 0) > 0)).size;
    const hasColor = (level.sources?.length ?? 0) >= 2 && (level.goalColors?.includes('red') ?? false) && (level.goalColors?.includes('blue') ?? false);
    if (exp.oneWay && oneWays < Math.min(exp.oneWay, 2)) {
      expectedMechanicsOk = false;
      issues.push('missing_expected_oneWay');
    }
    if (exp.switches && switches < Math.min(exp.switches, 2)) {
      expectedMechanicsOk = false;
      issues.push('missing_expected_switch');
    }
    if (exp.bridges && bridges < 1) {
      expectedMechanicsOk = false;
      issues.push('missing_expected_bridge');
    }
    if (exp.links && links < 1) {
      expectedMechanicsOk = false;
      issues.push('missing_expected_link');
    }
    if (exp.color && !hasColor) {
      expectedMechanicsOk = false;
      issues.push('missing_expected_color');
    }
  }

  let solutionCount = 0;
  let solutionCountExact = false;
  let optimalMoves = level.par > 0 ? level.par : level.reference;

  if (solvable) {
    const maxCap = opts.maxSolutionsCap ?? 6;
    const solCount = countSolutions(level, maxCap, opts.timeoutMs ?? 350);
    solutionCount = solCount.count;
    solutionCountExact = solCount.exact;
    try {
      const opt = solveOptimal(level, undefined, { timeoutMs: opts.timeoutMs ?? 800 });
      optimalMoves = opt.moves;
    } catch {
      issues.push('optimal_solve_timeout');
    }
  }

  const uniquenessRatio = solutionCount > 0 ? Math.round((1 / solutionCount) * 1000) / 1000 : 0;
  const minMovesForSize = level.id <= 3
    ? 1
    : level.size >= 5
      ? Math.min(rotatableRequired, Math.max(4, level.size - 1))
      : Math.min(rotatableRequired, 3);
  const optimalMovesReasonable = optimalMoves >= minMovesForSize && optimalMoves <= Math.max(minMovesForSize, rotatableRequired * 2 + 2);
  if (!optimalMovesReasonable) issues.push(`unreasonable_optimal_moves_${optimalMoves}_min_${minMovesForSize}`);

  // Single-click brute-force check on any board beyond tutorial L1-3
  let solvedInOneClick = false;
  if (level.id > 3 && solvable) {
    const baseInit = level.tiles.map((t) => t.initial);
    for (let i = 0; i < level.tiles.length; i++) {
      if (!canRotateTile(level.tiles[i])) continue;
      const probe = [...baseInit];
      probe[i] = (probe[i] + 1) % 4;
      if (evaluate(level, probe).solved) {
        solvedInOneClick = true;
        break;
      }
    }
  }

  const underConstrained = level.size >= 4 && rotatableRequired >= 6 && solutionCount >= 6;
  if (underConstrained) issues.push('too_many_solutions');
  if (solvedInOneClick) issues.push('single_click_win');

  const trivialBruteForceRisk =
    (level.id > 3 && rotatableRequired <= 2)
    || (level.id > 3 && optimalMoves <= (level.size >= 5 ? 3 : 2))
    || solvedInOneClick
    || underConstrained;
  if (trivialBruteForceRisk && !issues.includes('too_many_solutions') && !issues.includes('single_click_win')) {
    issues.push('trivial_brute_force_risk');
  }

  // Quality score out of 100
  let qualityScore = 0;
  if (solvable && !initEval.solved) qualityScore += 25;
  qualityScore += solutionCount === 1 ? 30 : solutionCount === 2 ? 22 : solutionCount <= 4 ? 14 : 4;
  qualityScore += optimalMovesReasonable ? 20 : 0;
  qualityScore += !trivialBruteForceRisk ? 15 : 0;
  qualityScore += essential.ok && expectedMechanicsOk ? 10 : 0;

  const accepted =
    solvable
    && !initEval.solved
    && essential.ok
    && expectedMechanicsOk
    && optimalMovesReasonable
    && !trivialBruteForceRisk;

  return {
    solvable,
    solutionCount,
    solutionCountExact,
    uniquenessRatio,
    optimalMoves,
    rotatableRequired,
    optimalMovesReasonable,
    trivialBruteForceRisk,
    essentialMechanicsOk: essential.ok,
    expectedMechanicsOk,
    issues,
    score: qualityScore,
    accepted,
  };
}

export function generateLevel(seed: number, options: GenerateOptions): Level {
  const cacheKey = parCacheKey(seed, options);
  const cachedLevel = generatedLevelCache.get(cacheKey);
  if (cachedLevel) {
    return cloneLevel(cachedLevel, options.name);
  }

  const candidates: { level: Level; fit: number }[] = [];
  for (let i = 0; i < 64; i++) {
    const level = attemptSeed(seed + i * 7919, options);
    if (!level) continue;
    const hasWantedBridge = !options.bridges || level.tiles.some((t) => t.kind === 'bridge');
    const hasWantedLinks = !options.links || level.tiles.some((t) => (t.linkGroup ?? 0) > 0);
    const hasWantedLocked = !options.locked || level.tiles.some((t) => t.locked === true);
    const hasWantedRocks = !options.rocks || level.tiles.some((t) => t.kind === 'rock');
    const oneWayCount = level.tiles.filter((t) => t.kind === 'oneWay').length;
    const hasWantedOneWay = !options.oneWay || oneWayCount >= Math.min(options.oneWay, 2);
    const switchCount = level.tiles.filter((t) => t.switchId !== undefined).length;
    const hasWantedSwitch = !options.switches || switchCount >= Math.min(options.switches, 2);
    const hasWantedColor = !options.color || ((level.sources?.length ?? 0) >= 2 && (level.goalColors?.includes('red') ?? false) && (level.goalColors?.includes('blue') ?? false));
    let refScore = Math.min(8, Math.floor(level.reference / 2));
    if (options.maxReference !== undefined) {
      if (level.reference > options.maxReference) {
        refScore = -(level.reference - options.maxReference) * 12;
      } else if (level.reference < (options.minReference ?? 3)) {
        refScore = -((options.minReference ?? 3) - level.reference) * 6;
      } else {
        refScore = 15 - Math.abs(level.reference - (options.minReference ?? 4));
      }
    }

    const scoreFit =
      (level.goals.length >= options.bulbs ? 12 : level.goals.length * 2)
      + (hasWantedBridge ? 4 : 0)
      + (hasWantedLinks ? 4 : 0)
      + (hasWantedLocked ? 2 : 0)
      + (hasWantedRocks ? 3 : 0)
      + (options.oneWay ? Math.min(options.oneWay, oneWayCount) * 5 : 0)
      + (options.switches ? Math.min(options.switches, switchCount) * 6 : 0)
      + (hasWantedColor ? 8 : 0)
      + refScore;

    const minRefOk = options.minReference === undefined || level.reference >= options.minReference;
    const maxRefOk = options.maxReference === undefined || level.reference <= options.maxReference;
    candidates.push({ level, fit: scoreFit });
    if (options.skipPar && !options.qualityGate && candidates.length >= 1
      && level.goals.length >= options.bulbs && hasWantedBridge && hasWantedLinks
      && hasWantedLocked && hasWantedRocks && hasWantedOneWay && hasWantedSwitch && hasWantedColor
      && minRefOk && maxRefOk) {
      const built = attachGeneratedPar(level, seed, options);
      generatedLevelCache.set(cacheKey, cloneLevel(built));
      return built;
    }
  }

  candidates.sort((a, b) => b.fit - a.fit);
  if (candidates.length === 0) {
    throw new Error(`Cannot generate level for seed ${seed}`);
  }

  if (options.qualityGate || !options.skipPar) {
    const expectedMechanics = {
      oneWay: options.oneWay,
      switches: options.switches,
      color: options.color,
      bridges: options.bridges,
      links: options.links,
    };
    let bestPick: { level: Level; quality: LevelQualityReport; fit: number } | null = null;
    for (const candidate of candidates.slice(0, 4)) {
      const quality = evaluateLevelQuality(candidate.level, {
        expectedMechanics,
        maxSolutionsCap: 6,
        timeoutMs: 600,
      });
      const maxRef = options.maxReference;
      const refViolated = maxRef !== undefined && (quality.optimalMoves > maxRef || candidate.level.reference > maxRef);
      const effScore = refViolated ? quality.score - 50 : quality.score;
      const bestEffScore = bestPick && maxRef !== undefined && (bestPick.quality.optimalMoves > maxRef || bestPick.level.reference > maxRef)
        ? bestPick.quality.score - 50
        : bestPick?.quality.score ?? -999;

      if (!bestPick
        || (quality.accepted && !bestPick.quality.accepted)
        || (quality.accepted === bestPick.quality.accepted && (effScore > bestEffScore || (effScore === bestEffScore && candidate.fit > bestPick.fit)))) {
        bestPick = { level: candidate.level, quality, fit: candidate.fit };
      }
      if (quality.accepted && quality.solutionCount <= 2 && candidate.fit >= candidates[0].fit - 2 && !refViolated) {
        break;
      }
    }
    if (bestPick) {
      if (!options.skipPar && bestPick.quality.optimalMoves > 0) {
        bestPick.level.par = bestPick.quality.optimalMoves;
        generatedParCache.set(cacheKey, bestPick.quality.optimalMoves);
        generatedLevelCache.set(cacheKey, cloneLevel(bestPick.level));
        return bestPick.level;
      }
      const built = attachGeneratedPar(bestPick.level, seed, options);
      generatedLevelCache.set(cacheKey, cloneLevel(built));
      return built;
    }
  }

  const built = attachGeneratedPar(candidates[0].level, seed, options);
  generatedLevelCache.set(cacheKey, cloneLevel(built));
  return built;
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
    const rotatableCount = level.tiles.filter((t) => t.required && canRotateTile(t) && isRotatable(t.kind)).length;
    if (rotatableCount < (options.size >= 5 ? 4 : 3)) return null;
    if (level.reference < (options.size >= 5 ? 4 : 3)) return null;
    // Reject obvious 1-click initial solves
    const init = level.tiles.map((t) => t.initial);
    for (let i = 0; i < level.tiles.length; i++) {
      if (!canRotateTile(level.tiles[i])) continue;
      const probe = [...init];
      probe[i] = (probe[i] + 1) % 4;
      if (evaluate(level, probe).solved) return null;
    }
    if (options.color) {
      if ((level.sources?.length ?? 0) < 2) return null;
      if (!level.goalColors?.includes('red') || !level.goalColors?.includes('blue')) return null;
    }
    if (!checkEssentialMechanics(level).ok) return null;
    if ((options.oneWay ?? 0) > 0 && !level.tiles.some((t) => t.kind === 'oneWay')) return null;
    if ((options.switches ?? 0) > 0 && !level.tiles.some((t) => t.switchId !== undefined)) return null;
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
  switches: 1,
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

