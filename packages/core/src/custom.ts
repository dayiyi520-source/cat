import { generateLevel } from './generate';
import {
  BASE_MASK, canRotateTile, evaluate, isRotatable, rotateMask, turnsToTileRotation,
} from './rules';
import type { Circuit, Level, Tile, TileKind } from './rules';
import { solveCircuit, solveOptimal } from './solver';

export type CustomGridSize = 4 | 5 | 6;
export type CustomPaletteKind =
  | 'power'
  | 'bulb'
  | 'straight'
  | 'elbow'
  | 'tee'
  | 'cross'
  | 'bridge'
  | 'oneWay'
  | 'rock'
  | 'empty'
  | 'pit';

export const CUSTOM_GRID_SIZES: readonly CustomGridSize[] = [4, 5, 6];

export const CUSTOM_TILE_ORDER: readonly CustomPaletteKind[] = [
  'empty',
  'power',
  'bulb',
  'straight',
  'elbow',
  'tee',
  'cross',
  'bridge',
  'oneWay',
  'rock',
  'pit',
];

const BASE32_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SHARE_PREFIX_V1 = 'CC1';
const SHARE_PREFIX_V2 = 'CC2';
const MAX_SHARE_CODE_LEN = 160;

export interface CustomCellDraft {
  kind: TileKind;
  rotation: number;
  locked?: boolean;
  linkGroup?: number;
  linkDir?: 1 | -1;
  switchId?: number;
  gateId?: number;
}

export interface CustomLevelDraft {
  size: CustomGridSize;
  cells: CustomCellDraft[];
  creatorBestMoves?: number | null;
}

export interface CustomDraftPreview {
  level: Level;
  circuit: Circuit;
  powerCount: number;
  bulbCount: number;
  rotatableCount: number;
  allLit: boolean;
  validStructure: boolean;
}

export interface CompileCustomSuccess {
  ok: true;
  level: Level;
  code: string;
  par: number;
  creatorBestMoves: number | null;
}

export interface CompileCustomFailure {
  ok: false;
  reason: 'needPower' | 'needBulb' | 'needWire' | 'unsolvable';
}

export type CompileCustomResult = CompileCustomSuccess | CompileCustomFailure;

export interface DecodeCustomSuccess {
  ok: true;
  level: Level;
  code: string;
  par: number;
  creatorBestMoves: number | null;
}

export interface DecodeCustomFailure {
  ok: false;
  reason: 'empty' | 'format' | 'checksum' | 'invalidBoard';
}

export type DecodeCustomResult = DecodeCustomSuccess | DecodeCustomFailure;

export const CUSTOM_DRAFT_SLOT_COUNT = 4;

export interface CustomDraftSlot {
  id: number;
  draft: CustomLevelDraft;
  updatedAt: number;
  code: string | null;
  par: number | null;
}

export interface CustomDraftVault {
  activeSlot: number;
  slots: CustomDraftSlot[];
}

export interface CustomDraftSummary {
  size: CustomGridSize;
  bulbCount: number;
  wireCount: number;
  advCount: number;
  compiles: boolean;
  code: string | null;
  par: number | null;
  creatorBestMoves: number | null;
  isBlank: boolean;
}

function normalizeKind(kind: TileKind): CustomPaletteKind {
  if ((CUSTOM_TILE_ORDER as readonly string[]).includes(kind)) {
    return kind as CustomPaletteKind;
  }
  if (kind === 'obstacle') return 'rock';
  return 'empty';
}

function normRot(rot: number): number {
  return ((Math.trunc(rot) % 4) + 4) % 4;
}

export function canCarryRelayMechanic(kind: TileKind): boolean {
  return kind === 'straight'
    || kind === 'elbow'
    || kind === 'tee'
    || kind === 'cross'
    || kind === 'oneWay'
    || kind === 'bulb';
}

export function sanitizeCustomCellDraft(cell: CustomCellDraft): CustomCellDraft {
  const kind = normalizeKind(cell.kind);
  const rotation = kind === 'power' || kind === 'bulb' ? 0 : normRot(cell.rotation);
  const rotatable = isRotatable(kind);
  const locked = rotatable && cell.locked === true;
  const linkGroup = rotatable && !locked && (cell.linkGroup === 1 || cell.linkGroup === 2)
    ? cell.linkGroup
    : undefined;
  const linkDir = linkGroup !== undefined && cell.linkDir === -1 ? -1 : undefined;
  const relayAllowed = canCarryRelayMechanic(kind);
  const switchId = relayAllowed && (cell.switchId === 1 || cell.switchId === 2)
    ? cell.switchId
    : undefined;
  const gateId = relayAllowed && switchId === undefined && (cell.gateId === 1 || cell.gateId === 2)
    ? cell.gateId
    : undefined;

  const out: CustomCellDraft = { kind, rotation };
  if (locked) out.locked = true;
  if (linkGroup !== undefined) out.linkGroup = linkGroup;
  if (linkDir === -1) out.linkDir = -1;
  if (switchId !== undefined) out.switchId = switchId;
  if (gateId !== undefined) out.gateId = gateId;
  return out;
}

export function tileHasAdvancedMechanic(tile: Pick<Tile, 'locked' | 'linkGroup' | 'switchId' | 'gateId'>): boolean {
  return Boolean(
    tile.locked
    || (tile.linkGroup ?? 0) > 0
    || tile.switchId !== undefined
    || tile.gateId !== undefined,
  );
}

export function levelUsesAdvancedMechanics(level: Pick<Level, 'tiles'>): boolean {
  return level.tiles.some((tile) => tileHasAdvancedMechanic(tile));
}

export function createEmptyCustomDraft(size: CustomGridSize = 4): CustomLevelDraft {
  const safeSize: CustomGridSize = size === 5 || size === 6 ? size : 4;
  const cells: CustomCellDraft[] = Array.from({ length: safeSize * safeSize }, () => ({
    kind: 'empty',
    rotation: 0,
  }));
  const midRow = Math.floor(safeSize / 2);
  cells[midRow * safeSize] = { kind: 'power', rotation: 0 };
  cells[safeSize - 1] = { kind: 'bulb', rotation: 0 };
  return { size: safeSize, cells, creatorBestMoves: null };
}

export function createRandomCustomDraft(
  size: CustomGridSize,
  seed: number,
  options: { advanced?: boolean } = {},
): CustomLevelDraft {
  const safeSize: CustomGridSize = size === 5 || size === 6 ? size : 4;
  const bulbs = safeSize === 4 ? 2 : safeSize === 5 ? 3 : 4;
  const rocks = safeSize === 4 ? 1 : 2;
  const adv = Boolean(options.advanced);
  const generated = generateLevel(Math.max(1, Math.trunc(seed)), {
    size: safeSize,
    bulbs,
    obstacles: 0,
    rocks,
    pits: adv && safeSize >= 5 ? 1 : 0,
    bridges: safeSize >= 4 ? 1 : 0,
    oneWay: safeSize >= 4 ? 1 : 0,
    locked: adv ? 1 : 0,
    links: adv ? 1 : 0,
    reverseLinks: adv,
    switches: adv && safeSize >= 5 ? 1 : 0,
    skipPar: true,
    qualityGate: false,
  });
  return {
    size: safeSize,
    cells: generated.tiles.map((tile) => sanitizeCustomCellDraft({
      kind: tile.kind,
      rotation: tile.solution,
      locked: adv ? tile.locked : undefined,
      linkGroup: adv ? tile.linkGroup : undefined,
      linkDir: adv ? tile.linkDir : undefined,
      switchId: adv ? tile.switchId : undefined,
      gateId: adv ? tile.gateId : undefined,
    })),
    creatorBestMoves: null,
  };
}

export function resizeCustomDraft(draft: CustomLevelDraft, nextSize: CustomGridSize): CustomLevelDraft {
  if (draft.size === nextSize) {
    return {
      size: draft.size,
      cells: draft.cells.map((c) => sanitizeCustomCellDraft(c)),
      creatorBestMoves: null,
    };
  }
  const fresh: CustomCellDraft[] = Array.from({ length: nextSize * nextSize }, () => ({
    kind: 'empty',
    rotation: 0,
  }));
  const copyLim = Math.min(draft.size, nextSize);
  let hasPower = false;
  let hasBulb = false;
  for (let y = 0; y < copyLim; y++) {
    for (let x = 0; x < copyLim; x++) {
      const src = draft.cells[y * draft.size + x];
      if (!src) continue;
      const clean = sanitizeCustomCellDraft(src);
      fresh[y * nextSize + x] = clean;
      if (clean.kind === 'power') hasPower = true;
      if (clean.kind === 'bulb') hasBulb = true;
    }
  }
  if (!hasPower) {
    const row = Math.floor(nextSize / 2);
    fresh[row * nextSize] = { kind: 'power', rotation: 0 };
  }
  if (!hasBulb) {
    const idx = nextSize - 1;
    if (fresh[idx].kind !== 'power') {
      fresh[idx] = { kind: 'bulb', rotation: 0 };
    } else {
      fresh[0] = { kind: 'bulb', rotation: 0 };
    }
  }
  return { size: nextSize, cells: fresh, creatorBestMoves: null };
}

export function buildDraftPreviewLevel(draft: CustomLevelDraft): {
  level: Level;
  powerCount: number;
  bulbCount: number;
  rotatableCount: number;
} {
  let source = -1;
  let powerCount = 0;
  const goals: number[] = [];
  let rotatableCount = 0;

  const tiles: Tile[] = draft.cells.map((rawCell, index) => {
    const clean = sanitizeCustomCellDraft(rawCell);
    const kind = normalizeKind(clean.kind);
    const rot = kind === 'power' || kind === 'bulb' ? 0 : normRot(clean.rotation);
    if (kind === 'power') {
      powerCount += 1;
      if (source < 0) source = index;
    } else if (kind === 'bulb') {
      goals.push(index);
    }
    const tile: Tile = {
      kind,
      initial: rot,
      solution: rot,
      required: kind !== 'empty' && kind !== 'rock' && kind !== 'pit',
      ...(clean.locked ? { locked: true } : {}),
      ...(clean.linkGroup ? { linkGroup: clean.linkGroup, ...(clean.linkDir === -1 ? { linkDir: -1 as const } : {}) } : {}),
      ...(clean.switchId !== undefined ? { switchId: clean.switchId } : {}),
      ...(clean.gateId !== undefined ? { gateId: clean.gateId } : {}),
    };
    if (canRotateTile(tile)) rotatableCount += 1;
    return tile;
  });

  const level: Level = {
    id: 9001,
    name: '自制电路谜题',
    region: 0,
    size: draft.size,
    tiles,
    source: source >= 0 ? source : 0,
    goals,
    reference: Math.max(1, rotatableCount),
    par: Math.max(1, rotatableCount),
  };

  return { level, powerCount, bulbCount: goals.length, rotatableCount };
}

export function evaluateCustomDraftPreview(draft: CustomLevelDraft): CustomDraftPreview {
  const { level, powerCount, bulbCount, rotatableCount } = buildDraftPreviewLevel(draft);
  const rots = level.tiles.map((t) => t.solution);
  const validStructure = powerCount === 1 && bulbCount >= 1;
  const circuit = validStructure
    ? evaluate(level, rots)
    : {
        powered: new Set<number>(),
        poweredChannels: new Map(),
        lit: new Set<number>(),
        solved: false,
        masks: level.tiles.map((t) => BASE_MASK[t.kind]),
        edges: [] as [number, number][],
        pitLeaks: new Set<number>(),
        leakEdges: [] as [number, number][],
      };

  return {
    level,
    circuit,
    powerCount,
    bulbCount,
    rotatableCount,
    allLit: validStructure && circuit.solved,
    validStructure,
  };
}

function deterministicScramble(level: Level, solutionRots: readonly number[], seed: number): number[] {
  let s = (Math.abs(Math.trunc(seed)) || 1337) >>> 0;
  const nextRand = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };

  const scrambled = [...solutionRots];
  const ungroupedRotatable: number[] = [];
  const groupedRotatable = new Map<number, number[]>();

  level.tiles.forEach((tile, index) => {
    if (!canRotateTile(tile)) return;
    if (tile.linkGroup) {
      const list = groupedRotatable.get(tile.linkGroup) ?? [];
      list.push(index);
      groupedRotatable.set(tile.linkGroup, list);
    } else {
      ungroupedRotatable.push(index);
    }
  });

  const tileChangesMask = (idx: number, delta: number): boolean => {
    const tile = level.tiles[idx];
    const dir = tile.linkGroup && tile.linkDir === -1 ? 3 : 1;
    if (tile.kind === 'oneWay') return true;
    const sol = normRot(solutionRots[idx]);
    const solMask = rotateMask(BASE_MASK[tile.kind], sol);
    return rotateMask(BASE_MASK[tile.kind], (sol + delta * dir) % 4) !== solMask;
  };

  for (let attempt = 0; attempt < 8; attempt++) {
    // Link groups MUST rotate by a uniform player-tap delta (respecting linkDir) so members stay synchronously solvable
    for (const [, indices] of groupedRotatable) {
      const diffs = [1, 2, 3].filter((delta) => indices.some((idx) => tileChangesMask(idx, delta)));
      const pool = diffs.length > 0 ? diffs : [1, 2, 3];
      const delta = pool[Math.floor(nextRand() * pool.length)];
      for (const idx of indices) {
        const dir = level.tiles[idx].linkDir === -1 ? 3 : 1;
        scrambled[idx] = (normRot(solutionRots[idx]) + delta * dir) % 4;
      }
    }

    for (const idx of ungroupedRotatable) {
      const sol = normRot(solutionRots[idx]);
      const diffs = [1, 2, 3].filter((delta) => tileChangesMask(idx, delta));
      if (diffs.length > 0) {
        const picked = diffs[Math.floor(nextRand() * diffs.length)];
        scrambled[idx] = (sol + picked) % 4;
      } else {
        scrambled[idx] = (sol + 1 + (idx % 3)) % 4;
      }
    }

    if (!evaluate(level, scrambled).solved) {
      return scrambled;
    }
  }

  // Fallback 1: perturb one ungrouped rotatable tile away from solution
  for (const idx of ungroupedRotatable) {
    const sol = normRot(solutionRots[idx]);
    for (let delta = 1; delta <= 3; delta++) {
      const next = [...scrambled];
      next[idx] = (sol + delta) % 4;
      if (!evaluate(level, next).solved) return next;
    }
  }

  // Fallback 2: perturb one link group together away from solution (respecting linkDir)
  for (const [, indices] of groupedRotatable) {
    for (let delta = 1; delta <= 3; delta++) {
      const next = [...scrambled];
      for (const idx of indices) {
        const dir = level.tiles[idx].linkDir === -1 ? 3 : 1;
        next[idx] = (normRot(solutionRots[idx]) + delta * dir) % 4;
      }
      if (!evaluate(level, next).solved) return next;
    }
  }

  return scrambled;
}

export function compileCustomDraft(draft: CustomLevelDraft, scrambleSeed?: number): CompileCustomResult {
  const { level: previewLevel, powerCount, bulbCount, rotatableCount } = buildDraftPreviewLevel(draft);
  if (powerCount !== 1) return { ok: false, reason: 'needPower' };
  if (bulbCount < 1) return { ok: false, reason: 'needBulb' };
  if (rotatableCount < 1) return { ok: false, reason: 'needWire' };

  const curRots = previewLevel.tiles.map((t) => normRot(t.solution));
  let solutionRots: number[];
  if (evaluate(previewLevel, curRots).solved) {
    solutionRots = curRots;
  } else {
    try {
      solutionRots = solveCircuit(previewLevel, curRots, true);
    } catch {
      return { ok: false, reason: 'unsolvable' };
    }
  }

  // Compute deterministic layout hash seed so same solved layout generates stable clean challenge codes
  const layoutSeed = scrambleSeed ?? previewLevel.tiles.reduce(
    (acc, t, idx) => (
      (acc * 33)
      ^ (CUSTOM_TILE_ORDER.indexOf(normalizeKind(t.kind)) + 1)
      ^ ((solutionRots[idx] + 1) << 4)
      ^ (t.locked ? 0x100 : 0)
      ^ ((t.linkGroup ?? 0) << 9)
      ^ (t.linkDir === -1 ? 0x8000 : 0)
      ^ ((t.switchId ?? 0) << 11)
      ^ ((t.gateId ?? 0) << 13)
    ) >>> 0,
    5381,
  );
  const initialRots = deterministicScramble(previewLevel, solutionRots, layoutSeed);

  const compiledTiles: Tile[] = previewLevel.tiles.map((tile, idx) => {
    const sol = normRot(solutionRots[idx]);
    const init = canRotateTile(tile) ? normRot(initialRots[idx]) : sol;
    return {
      kind: tile.kind,
      initial: init,
      solution: sol,
      required: tile.required,
      ...(tile.locked ? { locked: true } : {}),
      ...(tile.linkGroup ? { linkGroup: tile.linkGroup, ...(tile.linkDir === -1 ? { linkDir: -1 as const } : {}) } : {}),
      ...(tile.switchId !== undefined ? { switchId: tile.switchId } : {}),
      ...(tile.gateId !== undefined ? { gateId: tile.gateId } : {}),
    };
  });

  const baseLevel: Level = {
    ...previewLevel,
    tiles: compiledTiles,
  };

  // Reject degenerate puzzles where all rotatable pieces are irrelevant (board already solved at initial state)
  if (evaluate(baseLevel, initialRots).solved) {
    return { ok: false, reason: 'unsolvable' };
  }

  // Verify the scrambled start state remains deterministically solvable under all constraints
  try {
    solveCircuit(baseLevel, [...initialRots], false);
  } catch {
    return { ok: false, reason: 'unsolvable' };
  }

  let optimalPar = Math.max(1, rotatableCount);
  try {
    const solved = solveOptimal(baseLevel, initialRots, { timeoutMs: 1200 });
    optimalPar = Math.max(1, solved.moves);
  } catch {
    const seenGroups = new Set<number>();
    let diffTurns = 0;
    for (let idx = 0; idx < compiledTiles.length; idx++) {
      const tile = compiledTiles[idx];
      if (!canRotateTile(tile)) continue;
      if (tile.linkGroup) {
        if (seenGroups.has(tile.linkGroup)) continue;
        seenGroups.add(tile.linkGroup);
        diffTurns += turnsToTileRotation(tile, tile.initial, solutionRots[idx]);
      } else {
        diffTurns += turnsToTileRotation(tile, tile.initial, solutionRots[idx]);
      }
    }
    optimalPar = Math.max(1, diffTurns);
  }

  const creatorBest = draft.creatorBestMoves != null && draft.creatorBestMoves > 0
    ? Math.min(255, Math.round(draft.creatorBestMoves))
    : null;

  const finalLevel: Level = {
    ...baseLevel,
    reference: optimalPar,
    par: optimalPar,
  };

  const code = encodeCustomLevel(finalLevel, creatorBest);
  return {
    ok: true,
    level: finalLevel,
    code,
    par: optimalPar,
    creatorBestMoves: creatorBest,
  };
}

function fnv1a16(bytes: readonly number[]): number {
  let hash = 0x811c9dc5;
  for (const b of bytes) {
    hash ^= b & 0xff;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return ((hash >>> 16) ^ (hash & 0xffff)) & 0xffff;
}

function encodeBase32(bytes: readonly number[]): string {
  let out = '';
  let buffer = 0;
  let bits = 0;
  for (const byte of bytes) {
    buffer = (buffer << 8) | (byte & 0xff);
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += BASE32_ALPHABET[(buffer >>> bits) & 31];
    }
  }
  if (bits > 0) {
    out += BASE32_ALPHABET[(buffer << (5 - bits)) & 31];
  }
  return out;
}

function decodeBase32(str: string): number[] | null {
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const ch of str) {
    const val = BASE32_ALPHABET.indexOf(ch);
    if (val < 0) return null;
    buffer = (buffer << 5) | val;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >>> bits) & 0xff);
    }
  }
  return bytes;
}

function encodeRelayRole(tile: Pick<Tile, 'switchId' | 'gateId'>): number {
  if (tile.switchId === 1) return 1;
  if (tile.switchId === 2) return 2;
  if (tile.gateId === 1) return 3;
  if (tile.gateId === 2) return 4;
  return 0;
}

function decodeRelayRole(code: number): { switchId?: number; gateId?: number } | null {
  if (code === 0) return {};
  if (code === 1) return { switchId: 1 };
  if (code === 2) return { switchId: 2 };
  if (code === 3) return { gateId: 1 };
  if (code === 4) return { gateId: 2 };
  return null;
}

export function extractCustomLevelCode(rawText: string): string | null {
  if (!rawText) return null;
  const upper = rawText.toUpperCase();
  const tokenMatch = upper.match(/CC[12][ABCDEFGHJKLMNPQRSTUVWXYZ23456789-]+/);
  if (tokenMatch) {
    const token = tokenMatch[0].replace(/-/g, '');
    if (token.length >= SHARE_PREFIX_V1.length + 18 && token.length <= MAX_SHARE_CODE_LEN) {
      return token;
    }
  }
  const cleaned = upper.replace(/[^A-Z0-9]/g, '');
  const idxV2 = cleaned.indexOf(SHARE_PREFIX_V2);
  const idxV1 = cleaned.indexOf(SHARE_PREFIX_V1);
  const idx = idxV2 >= 0 && (idxV1 < 0 || idxV2 < idxV1) ? idxV2 : idxV1;
  if (idx < 0) return null;
  const prefix = cleaned.startsWith(SHARE_PREFIX_V2, idx) ? SHARE_PREFIX_V2 : SHARE_PREFIX_V1;
  const tail = cleaned.slice(idx);
  const body = tail.slice(prefix.length);

  if (prefix === SHARE_PREFIX_V1 && body.length >= 2) {
    const headBytes = decodeBase32(body.slice(0, 2));
    const version = headBytes ? (headBytes[0] >>> 4) & 0x0f : 0;
    const size = headBytes ? headBytes[0] & 0x0f : 0;
    if (version === 1 && (size === 4 || size === 5 || size === 6)) {
      const expectedBodyLen = Math.ceil(((3 + size * size + 2) * 8) / 5);
      if (body.length >= expectedBodyLen) {
        const sliced = tail.slice(0, SHARE_PREFIX_V1.length + expectedBodyLen);
        if (/^CC1[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]+$/.test(sliced)) {
          return sliced;
        }
      }
    }
  }

  if (prefix === SHARE_PREFIX_V2 && body.length >= 7) {
    const headBytes = decodeBase32(body.slice(0, 7));
    const version = headBytes ? (headBytes[0] >>> 4) & 0x0f : 0;
    const size = headBytes ? headBytes[0] & 0x0f : 0;
    const extCount = headBytes ? headBytes[3] : 255;
    if (version === 2 && (size === 4 || size === 5 || size === 6) && extCount <= size * size) {
      const expectedBodyLen = Math.ceil(((4 + size * size + extCount * 2 + 2) * 8) / 5);
      if (body.length >= expectedBodyLen && SHARE_PREFIX_V2.length + expectedBodyLen <= MAX_SHARE_CODE_LEN) {
        const sliced = tail.slice(0, SHARE_PREFIX_V2.length + expectedBodyLen);
        if (/^CC2[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]+$/.test(sliced)) {
          return sliced;
        }
      }
    }
  }

  const match = tail.match(/^CC[12][ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{18,157}/);
  return match ? match[0] : null;
}

export function formatCustomShareCode(code: string): string {
  const clean = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!clean) return '';
  return clean.replace(/(.{5})(?=.)/g, '$1-');
}

export function encodeCustomLevel(level: Level, creatorBestMoves: number | null = null): string {
  if (level.size !== 4 && level.size !== 5 && level.size !== 6) {
    throw new Error(`Unsupported custom level grid size ${level.size}`);
  }
  if (level.tiles.length !== level.size * level.size) {
    throw new Error('Custom level tiles length mismatch');
  }
  const parByte = Math.max(1, Math.min(255, Math.round(level.par || 1)));
  const bestByte = creatorBestMoves !== null && creatorBestMoves > 0
    ? Math.max(1, Math.min(255, Math.round(creatorBestMoves)))
    : 0;

  const tileBytes: number[] = [];
  const extRecords: [number, number][] = [];

  level.tiles.forEach((tile, index) => {
    const kind = normalizeKind(tile.kind);
    const kindIdx = CUSTOM_TILE_ORDER.indexOf(kind);
    const safeKind = kindIdx >= 0 ? kindIdx : 0;
    const sol = normRot(tile.solution);
    const init = normRot(tile.initial);
    tileBytes.push(((safeKind & 0x0f) << 4) | ((sol & 0x03) << 2) | (init & 0x03));

    const clean = sanitizeCustomCellDraft({
      kind,
      rotation: sol,
      locked: tile.locked,
      linkGroup: tile.linkGroup,
      linkDir: tile.linkDir,
      switchId: tile.switchId,
      gateId: tile.gateId,
    });
    const relayCode = encodeRelayRole(clean);
    const linkCode = clean.linkGroup ?? 0;
    if (clean.locked || linkCode > 0 || relayCode > 0) {
      const reverseFlag = linkCode > 0 && clean.linkDir === -1 ? 0x40 : 0;
      const flags = (clean.locked ? 0x80 : 0) | reverseFlag | ((linkCode & 0x03) << 4) | (relayCode & 0x07);
      extRecords.push([index, flags]);
    }
  });

  if (extRecords.length === 0) {
    const versionAndSize = (1 << 4) | (level.size & 0x0f);
    const payload: number[] = [versionAndSize, parByte, bestByte, ...tileBytes];
    const sum = fnv1a16(payload);
    payload.push((sum >>> 8) & 0xff, sum & 0xff);
    return `${SHARE_PREFIX_V1}${encodeBase32(payload)}`;
  }

  const versionAndSize = (2 << 4) | (level.size & 0x0f);
  const payload: number[] = [versionAndSize, parByte, bestByte, extRecords.length & 0xff, ...tileBytes];
  for (const [cellIdx, flags] of extRecords) {
    payload.push(cellIdx & 0xff, flags & 0xff);
  }
  const sum = fnv1a16(payload);
  payload.push((sum >>> 8) & 0xff, sum & 0xff);
  return `${SHARE_PREFIX_V2}${encodeBase32(payload)}`;
}

export function decodeCustomLevel(raw: string): DecodeCustomResult {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, reason: 'empty' };

  const clean = extractCustomLevelCode(trimmed)
    ?? trimmed.toUpperCase().replace(/[\s-]+/g, '');
  const isV1 = clean.startsWith(SHARE_PREFIX_V1);
  const isV2 = clean.startsWith(SHARE_PREFIX_V2);
  if (!isV1 && !isV2) {
    return { ok: false, reason: 'format' };
  }
  const prefix = isV2 ? SHARE_PREFIX_V2 : SHARE_PREFIX_V1;
  const body = clean.slice(prefix.length);
  if (body.length < 18 || clean.length > MAX_SHARE_CODE_LEN) {
    return { ok: false, reason: 'format' };
  }
  const bytes = decodeBase32(body);
  if (!bytes || bytes.length < 14) return { ok: false, reason: 'format' };

  const version = (bytes[0] >>> 4) & 0x0f;
  const size = bytes[0] & 0x0f;
  if ((isV1 && version !== 1) || (isV2 && version !== 2) || (size !== 4 && size !== 5 && size !== 6)) {
    return { ok: false, reason: 'format' };
  }

  const tileCount = size * size;
  const extCount = isV2 ? bytes[3] : 0;
  if (isV2 && extCount > tileCount) {
    return { ok: false, reason: 'format' };
  }
  const headerLen = isV2 ? 4 : 3;
  const expectedLen = headerLen + tileCount + extCount * 2 + 2;
  if (bytes.length !== expectedLen) {
    return { ok: false, reason: 'format' };
  }

  const dataBytes = bytes.slice(0, expectedLen - 2);
  const expectedSum = ((bytes[expectedLen - 2] << 8) | bytes[expectedLen - 1]) & 0xffff;
  if (fnv1a16(dataBytes) !== expectedSum) {
    return { ok: false, reason: 'checksum' };
  }

  const par = Math.max(1, bytes[1]);
  const creatorBestMoves = bytes[2] > 0 ? bytes[2] : null;

  // Parse sparse v2 extension map before building tiles
  const extByCell = new Map<number, { locked: boolean; linkGroup: number; linkDir?: -1; switchId?: number; gateId?: number }>();
  if (isV2) {
    const extOffset = headerLen + tileCount;
    for (let e = 0; e < extCount; e++) {
      const cellIdx = bytes[extOffset + e * 2];
      const flags = bytes[extOffset + e * 2 + 1];
      if (cellIdx >= tileCount || extByCell.has(cellIdx)) {
        return { ok: false, reason: 'invalidBoard' };
      }
      // Reserved bit (bit 3 = 0x08) must be zero; bit 6 (0x40) encodes reverse linkDir=-1
      if ((flags & 0x08) !== 0) {
        return { ok: false, reason: 'invalidBoard' };
      }
      const locked = (flags & 0x80) !== 0;
      const reverseLink = (flags & 0x40) !== 0;
      const linkGroup = (flags >>> 4) & 0x03;
      const relay = decodeRelayRole(flags & 0x07);
      if (!relay || linkGroup > 2 || (locked && linkGroup > 0) || (reverseLink && linkGroup === 0)) {
        return { ok: false, reason: 'invalidBoard' };
      }
      extByCell.set(cellIdx, { locked, linkGroup, ...(reverseLink ? { linkDir: -1 as const } : {}), ...relay });
    }
  }

  let source = -1;
  let powerCount = 0;
  const goals: number[] = [];
  const tiles: Tile[] = [];
  let rotatableCount = 0;

  for (let i = 0; i < tileCount; i++) {
    const packed = bytes[headerLen + i];
    const kindIdx = (packed >>> 4) & 0x0f;
    if (kindIdx >= CUSTOM_TILE_ORDER.length) {
      return { ok: false, reason: 'invalidBoard' };
    }
    const kind = CUSTOM_TILE_ORDER[kindIdx];
    const fixedEndpoint = kind === 'power' || kind === 'bulb';
    const sol = fixedEndpoint ? 0 : (packed >>> 2) & 0x03;
    const init = fixedEndpoint ? 0 : packed & 0x03;

    const ext = extByCell.get(i);
    if (ext) {
      if (ext.locked && !isRotatable(kind)) {
        return { ok: false, reason: 'invalidBoard' };
      }
      if (ext.linkGroup > 0 && (!isRotatable(kind) || ext.locked)) {
        return { ok: false, reason: 'invalidBoard' };
      }
      if ((ext.switchId !== undefined || ext.gateId !== undefined) && !canCarryRelayMechanic(kind)) {
        return { ok: false, reason: 'invalidBoard' };
      }
    }

    if (kind === 'power') {
      powerCount += 1;
      source = i;
    } else if (kind === 'bulb') {
      goals.push(i);
    }

    const tile: Tile = {
      kind,
      initial: canRotateTile({ kind, locked: ext?.locked }) ? init : sol,
      solution: sol,
      required: kind !== 'empty' && kind !== 'rock' && kind !== 'pit',
      ...(ext?.locked ? { locked: true } : {}),
      ...(ext && ext.linkGroup > 0 ? { linkGroup: ext.linkGroup, ...(ext.linkDir === -1 ? { linkDir: -1 as const } : {}) } : {}),
      ...(ext?.switchId !== undefined ? { switchId: ext.switchId } : {}),
      ...(ext?.gateId !== undefined ? { gateId: ext.gateId } : {}),
    };
    if (canRotateTile(tile)) rotatableCount += 1;
    tiles.push(tile);
  }

  if (powerCount !== 1 || goals.length < 1 || source < 0 || rotatableCount < 1) {
    return { ok: false, reason: 'invalidBoard' };
  }

  const level: Level = {
    id: 9001,
    name: '好友自制谜题',
    region: 0,
    size,
    tiles,
    source,
    goals,
    reference: par,
    par,
  };

  if (!evaluate(level, level.tiles.map((t) => t.solution)).solved) {
    return { ok: false, reason: 'invalidBoard' };
  }

  if (isV2) {
    try {
      solveCircuit(level, level.tiles.map((t) => t.initial), false);
    } catch {
      return { ok: false, reason: 'invalidBoard' };
    }
  }

  return {
    ok: true,
    level,
    code: clean,
    par,
    creatorBestMoves,
  };
}

export function sanitizeCustomDraft(raw: unknown): CustomLevelDraft | null {
  if (!raw || typeof raw !== 'object') return null;
  const parsed = raw as Partial<CustomLevelDraft>;
  const size: CustomGridSize = parsed.size === 5 || parsed.size === 6 ? parsed.size : 4;
  if (!Array.isArray(parsed.cells) || parsed.cells.length !== size * size) return null;
  const cells = parsed.cells.map((cell) => {
    const c = (cell && typeof cell === 'object' ? cell : {}) as Record<string, unknown>;
    return sanitizeCustomCellDraft({
      kind: (typeof c.kind === 'string' ? c.kind : 'empty') as TileKind,
      rotation: typeof c.rotation === 'number' && Number.isFinite(c.rotation) ? c.rotation : 0,
      locked: c.locked === true ? true : undefined,
      linkGroup: typeof c.linkGroup === 'number' ? c.linkGroup : undefined,
      linkDir: c.linkDir === -1 ? -1 : c.linkDir === 1 ? 1 : undefined,
      switchId: typeof c.switchId === 'number' ? c.switchId : undefined,
      gateId: typeof c.gateId === 'number' ? c.gateId : undefined,
    });
  });
  const creatorBestMoves = typeof parsed.creatorBestMoves === 'number'
    && Number.isFinite(parsed.creatorBestMoves)
    && parsed.creatorBestMoves > 0
    ? Math.min(255, Math.round(parsed.creatorBestMoves))
    : null;
  return { size, cells, creatorBestMoves };
}

export function summarizeCustomDraft(draft: CustomLevelDraft): CustomDraftSummary {
  const preview = evaluateCustomDraftPreview(draft);
  const wireCount = draft.cells.filter(
    (c) => c.kind !== 'empty' && c.kind !== 'power' && c.kind !== 'bulb' && c.kind !== 'rock' && c.kind !== 'pit',
  ).length;
  const advCount = draft.cells.filter((c) => tileHasAdvancedMechanic(c)).length;
  const compiled = wireCount > 0 ? compileCustomDraft(draft) : null;
  return {
    size: draft.size,
    bulbCount: preview.bulbCount,
    wireCount,
    advCount,
    compiles: Boolean(compiled && compiled.ok),
    code: compiled && compiled.ok ? compiled.code : null,
    par: compiled && compiled.ok ? compiled.par : null,
    creatorBestMoves: draft.creatorBestMoves ?? null,
    isBlank: wireCount === 0,
  };
}

export function buildCustomDraftSlot(
  id: number,
  draft: CustomLevelDraft,
  updatedAt = 0,
  knownCode?: string | null,
  knownPar?: number | null,
): CustomDraftSlot {
  let code = knownCode ?? null;
  let par = knownPar ?? null;
  if (knownCode === undefined) {
    const summary = summarizeCustomDraft(draft);
    code = summary.code;
    par = summary.par;
  }
  return {
    id,
    draft: {
      size: draft.size,
      cells: draft.cells.map((c) => sanitizeCustomCellDraft(c)),
      creatorBestMoves: draft.creatorBestMoves ?? null,
    },
    updatedAt,
    code,
    par,
  };
}

export function createDefaultCustomVault(initialDraft?: CustomLevelDraft, nowMs = 0): CustomDraftVault {
  const slot0Draft = initialDraft ?? createEmptyCustomDraft(4);
  const slots: CustomDraftSlot[] = Array.from({ length: CUSTOM_DRAFT_SLOT_COUNT }, (_, idx) => {
    const d = idx === 0 ? slot0Draft : createEmptyCustomDraft(idx === 2 ? 5 : idx === 3 ? 6 : 4);
    return buildCustomDraftSlot(idx, d, idx === 0 ? nowMs : 0);
  });
  return { activeSlot: 0, slots };
}

export function sanitizeCustomVault(raw: unknown, fallbackDraft?: CustomLevelDraft): CustomDraftVault {
  const base = createDefaultCustomVault(fallbackDraft);
  if (!raw || typeof raw !== 'object') return base;
  const parsed = raw as Partial<CustomDraftVault>;
  const activeSlot = typeof parsed.activeSlot === 'number'
    && Number.isInteger(parsed.activeSlot)
    && parsed.activeSlot >= 0
    && parsed.activeSlot < CUSTOM_DRAFT_SLOT_COUNT
    ? parsed.activeSlot
    : 0;
  const rawSlots = Array.isArray(parsed.slots) ? parsed.slots : [];
  const slots: CustomDraftSlot[] = base.slots.map((defSlot, idx) => {
    const entry = rawSlots[idx] as Partial<CustomDraftSlot> | undefined;
    const cleanDraft = entry ? sanitizeCustomDraft(entry.draft) : null;
    if (!cleanDraft) return defSlot;
    const updatedAt = typeof entry?.updatedAt === 'number' && Number.isFinite(entry.updatedAt) ? entry.updatedAt : 0;
    const code = typeof entry?.code === 'string' && (entry.code.startsWith('CC1') || entry.code.startsWith('CC2'))
      ? entry.code
      : null;
    const par = typeof entry?.par === 'number' && entry.par > 0 ? Math.round(entry.par) : null;
    return buildCustomDraftSlot(idx, cleanDraft, updatedAt, code, par);
  });
  return { activeSlot, slots };
}

const STRICT_CUSTOM_CODE_RE = /^CC[12][ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{3,}$/;

/**
 * Validates that a share code contains ONLY uppercase CC1/CC2 Base32 characters
 * within the safe length cap and decodes to a valid solvable puzzle board.
 */
export function isStrictCustomShareCode(raw: string | null | undefined): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim().toUpperCase();
  if (trimmed.length === 0 || trimmed.length > MAX_SHARE_CODE_LEN) return false;
  if (!STRICT_CUSTOM_CODE_RE.test(trimmed)) return false;
  return decodeCustomLevel(trimmed).ok;
}

/**
 * Normalizes a custom share query parameter so query links never carry
 * unescaped, injected, or arbitrary player text.
 */
export function normalizeCustomShareQueryParam(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().toUpperCase();
  if (!STRICT_CUSTOM_CODE_RE.test(trimmed)) return null;
  const decoded = decodeCustomLevel(trimmed);
  return decoded.ok ? decoded.code : null;
}

/**
 * Strips HTML tags, control characters, and URL/query delimiters from any
 * optional text metadata before rendering or sharing.
 */
export function sanitizeCustomShareText(raw: string | null | undefined, maxLen = 40): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/<[^>]*>/g, '')
    .replace(/[\r\n\t<>'"\\`&=?#%]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}
