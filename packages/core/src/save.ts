import { isLanguage } from './i18n';
import { LEVELS } from './campaign';
import { ECONOMY_COSTS, ECONOMY_WEIGHTS } from './economy';
import { HOUSE_IDS } from './house';
import type { Language } from './i18n';
import type { ToolKind } from './rules';
import { isWeatherPreset } from './weather';
import type { WeatherPreset } from './weather';

export const SAVE_KEY = 'circuit-craftsman-save-v1';
export const SKINS = [
  { id: 'sunlight', name: '暖阳', cost: ECONOMY_COSTS.bulbs.sunlight.starThreshold, costCoins: ECONOMY_COSTS.bulbs.sunlight.costCoins, color: '#ffd968', hue: 0 },
  { id: 'mint', name: '薄荷', cost: ECONOMY_COSTS.bulbs.mint.starThreshold, costCoins: ECONOMY_COSTS.bulbs.mint.costCoins, color: '#8be3b7', hue: 110 },
  { id: 'ocean', name: '海蓝', cost: ECONOMY_COSTS.bulbs.ocean.starThreshold, costCoins: ECONOMY_COSTS.bulbs.ocean.costCoins, color: '#7ddcf4', hue: 160 },
  { id: 'rose', name: '玫瑰', cost: ECONOMY_COSTS.bulbs.rose.starThreshold, costCoins: ECONOMY_COSTS.bulbs.rose.costCoins, color: '#f5a3be', hue: 300 },
] as const;

export const TOOLS: readonly { id: ToolKind; costCoins: number }[] = [
  { id: 'drill', costCoins: ECONOMY_COSTS.tools.drill },
  { id: 'patch', costCoins: ECONOMY_COSTS.tools.patch },
  { id: 'wrench', costCoins: ECONOMY_COSTS.tools.wrench },
] as const;

export const CAT_ACCESSORIES = [
  { id: 'none', costCoins: ECONOMY_COSTS.accessories.none, color: '#f3a3a8' },
  { id: 'goggles', costCoins: ECONOMY_COSTS.accessories.goggles, color: '#d89b38' },
  { id: 'scarf', costCoins: ECONOMY_COSTS.accessories.scarf, color: '#3b8bd0' },
  { id: 'cape', costCoins: ECONOMY_COSTS.accessories.cape, color: '#e16354' },
  { id: 'crown', costCoins: ECONOMY_COSTS.accessories.crown, color: '#f2bd33' },
] as const;

export interface CatOutfitEntry {
  readonly id: string;
  readonly costCoins: number;
  readonly color: string;
  readonly exclusive?: 'weekly';
}

export const CAT_OUTFITS: readonly CatOutfitEntry[] = [
  { id: 'default', costCoins: ECONOMY_COSTS.outfits.default, color: '#4b79a1' },
  { id: 'overalls', costCoins: ECONOMY_COSTS.outfits.overalls, color: '#f59e0b' },
  { id: 'hoodie', costCoins: ECONOMY_COSTS.outfits.hoodie, color: '#fb7185' },
  { id: 'tuxedo', costCoins: ECONOMY_COSTS.outfits.tuxedo, color: '#1e293b' },
  { id: 'astronaut', costCoins: ECONOMY_COSTS.outfits.astronaut, color: '#38bdf8' },
  { id: 'engineer', costCoins: 0, exclusive: 'weekly', color: '#0284c7' },
] as const;

export type CatPoseId = 'idle' | 'wave' | 'salute' | 'celebrate';

export const CAT_POSES: readonly { id: CatPoseId; costCoins: number }[] = [
  { id: 'celebrate', costCoins: ECONOMY_COSTS.poses.celebrate },
  { id: 'idle', costCoins: ECONOMY_COSTS.poses.idle },
  { id: 'salute', costCoins: ECONOMY_COSTS.poses.salute },
  { id: 'wave', costCoins: ECONOMY_COSTS.poses.wave },
] as const;

export interface SmelterRecipe {
  id: string;
  key: string;
  kind: 'accessory' | 'outfit';
  itemId: string;
  shardCost: number;
}

export const SMELTER_RECIPES: readonly SmelterRecipe[] = [
  { id: 'goggles', key: 'acc:goggles', kind: 'accessory', itemId: 'goggles', shardCost: 4 },
  { id: 'overalls', key: 'outfit:overalls', kind: 'outfit', itemId: 'overalls', shardCost: 5 },
  { id: 'scarf', key: 'acc:scarf', kind: 'accessory', itemId: 'scarf', shardCost: 6 },
  { id: 'hoodie', key: 'outfit:hoodie', kind: 'outfit', itemId: 'hoodie', shardCost: 7 },
  { id: 'cape', key: 'acc:cape', kind: 'accessory', itemId: 'cape', shardCost: 8 },
  { id: 'tuxedo', key: 'outfit:tuxedo', kind: 'outfit', itemId: 'tuxedo', shardCost: 10 },
  { id: 'crown', key: 'acc:crown', kind: 'accessory', itemId: 'crown', shardCost: 12 },
  { id: 'astronaut', key: 'outfit:astronaut', kind: 'outfit', itemId: 'astronaut', shardCost: 14 },
] as const;

export const SMELTER_FALLBACK_SHARD_COST = ECONOMY_WEIGHTS.coins.smelterFallbackShardCost;

export interface HistoryEntry {
  cell: number;
  before: number;
  cells?: number[];
  befores?: number[];
}

export interface Resume {
  level: number;
  rotations: number[];
  moves: number;
  usedHint: boolean;
  toolsUsed?: number;
  history: HistoryEntry[];
}

export interface Progress {
  version: 1;
  unlocked: number;
  stars: number[];
  bestMoves: (number | null)[];
  lastLevel: number;
  skin: string;
  catAccessory: string;
  catOutfit: string;
  catVictoryPose: CatPoseId;
  catFailPose: CatPoseId;
  unlockedItems: string[];
  tools: { drill: number; patch: number; wrench: number };
  muted: boolean;
  reducedMotion: boolean;
  language: Language;
  resume: Resume | null;
  coins: number;
  hintCredits: number;
  dailyHints: number;
  hintDay: string;
  dailyDay: string;
  dailyCleared: number;
  dailyRewarded: boolean;
  bestEndless: number;
  dailyBoxDay: string;
  dailyBoxOpened: number;
  dailyStreak: number;
  dailyLastCompletedDay: string;
  weeklyStreak: number;
  weeklyMidClaimed: boolean;
  weeklyRewardClaimed: boolean;
  hintFragments: number;
  house: string[];
  houseLastCollectAt: number;
  houseVaultCoins: number;
  houseVaultShards: number;
  houseCapDay: string;
  houseDailyCoins: number;
  houseDailyShards: number;
  toolFragments: number;
  gearShards: number;
  weatherPreset: WeatherPreset;
}

export const DAILY_HINTS = 3;

export function isItemUnlocked(progress: Progress, key: string, costCoins: number, exclusive?: string): boolean {
  if (exclusive) return progress.unlockedItems.includes(key);
  return costCoins === 0 || progress.unlockedItems.includes(key);
}

export function isSkinUnlocked(progress: Progress, skin: (typeof SKINS)[number]): boolean {
  return skin.cost === 0 || progress.unlockedItems.includes(`skin:${skin.id}`) || totalStars(progress) >= skin.cost;
}

export function calendarDayDiff(fromDay: string, toDay: string): number {
  const m1 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fromDay);
  const m2 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(toDay);
  if (!m1 || !m2) return 0;
  const t1 = Date.UTC(Number(m1[1]), Number(m1[2]) - 1, Number(m1[3]));
  const t2 = Date.UTC(Number(m2[1]), Number(m2[2]) - 1, Number(m2[3]));
  return Math.round((t2 - t1) / 86_400_000);
}

// Daily allowance is stored with the calendar day it belongs to, so the reset
// works without a server and survives timezone changes on the next launch.
export function refreshDaily(progress: Progress, day: string): boolean {
  if (progress.hintDay === day) return false;
  progress.hintDay = day;
  progress.dailyHints = DAILY_HINTS;
  return true;
}

export function refreshDailyChallenge(progress: Progress, day: string): boolean {
  let changed = false;
  if (progress.dailyLastCompletedDay) {
    const gap = calendarDayDiff(progress.dailyLastCompletedDay, day);
    if (gap > 1 && (progress.dailyStreak > 0 || progress.weeklyStreak > 0 || progress.weeklyRewardClaimed)) {
      progress.dailyStreak = 0;
      progress.weeklyStreak = 0;
      progress.weeklyMidClaimed = false;
      progress.weeklyRewardClaimed = false;
      changed = true;
    }
  }
  if (progress.dailyDay === day) return changed;
  progress.dailyDay = day;
  progress.dailyCleared = 0;
  progress.dailyRewarded = false;
  return true;
}

export function totalStars(progress: Progress): number {
  return progress.stars.reduce((sum, stars) => sum + stars, 0);
}

export function defaultProgress(): Progress {
  return {
    version: 1, unlocked: 1, stars: new Array(LEVELS.length).fill(0), bestMoves: new Array(LEVELS.length).fill(null),
    lastLevel: 0, skin: 'sunlight', catAccessory: 'none', catOutfit: 'default', catVictoryPose: 'celebrate', catFailPose: 'idle', unlockedItems: [],
    tools: { drill: 3, patch: 3, wrench: 3 },
    muted: false, reducedMotion: false, language: 'zh', resume: null,
    coins: 0, hintCredits: 0, dailyHints: 3, hintDay: '',
    dailyDay: '', dailyCleared: 0, dailyRewarded: false, bestEndless: 0,
    dailyBoxDay: '', dailyBoxOpened: 0,
    dailyStreak: 0, dailyLastCompletedDay: '', weeklyStreak: 0, weeklyMidClaimed: false, weeklyRewardClaimed: false,
    hintFragments: 0, house: [],
    houseLastCollectAt: 0, houseVaultCoins: 0, houseVaultShards: 0,
    houseCapDay: '', houseDailyCoins: 0, houseDailyShards: 0,
    toolFragments: 0, gearShards: 0,
    weatherPreset: 'auto',
  };
}

const integer = (value: unknown, low: number, high: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= low && value <= high;

const nonNegFloat = (value: unknown, high: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= high;

export function parseProgress(raw: string | null): Progress {
  const base = defaultProgress();
  if (!raw) return base;
  try {
    const data = JSON.parse(raw);
    if (!data || data.version !== 1 || typeof data !== 'object') return base;
    if (integer(data.unlocked, 1, LEVELS.length)) base.unlocked = data.unlocked;
    if (Array.isArray(data.stars)) base.stars = base.stars.map((_star, index) => integer(data.stars[index], 0, 3) ? data.stars[index] : 0);
    if (Array.isArray(data.bestMoves)) base.bestMoves = base.bestMoves.map((_moves, index) => integer(data.bestMoves[index], 0, 1_000_000) ? data.bestMoves[index] : null);
    if (integer(data.lastLevel, 0, base.unlocked - 1)) base.lastLevel = data.lastLevel;
    base.muted = data.muted === true;
    base.reducedMotion = data.reducedMotion === true;
    if (isLanguage(data.language)) base.language = data.language;
    if (integer(data.coins, 0, 10_000_000)) base.coins = data.coins;
    if (integer(data.hintCredits, 0, 999)) base.hintCredits = data.hintCredits;
    if (integer(data.dailyHints, 0, 99)) base.dailyHints = data.dailyHints;
    if (typeof data.hintDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.hintDay)) base.hintDay = data.hintDay;
    if (typeof data.dailyDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.dailyDay)) base.dailyDay = data.dailyDay;
    if (integer(data.dailyCleared, 0, 3)) base.dailyCleared = data.dailyCleared;
    base.dailyRewarded = data.dailyRewarded === true;
    if (integer(data.bestEndless, 0, 1_000_000)) base.bestEndless = data.bestEndless;
    if (typeof data.dailyBoxDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.dailyBoxDay)) base.dailyBoxDay = data.dailyBoxDay;
    if (integer(data.dailyBoxOpened, 0, 3)) base.dailyBoxOpened = data.dailyBoxOpened;
    if (integer(data.dailyStreak, 0, 3650)) base.dailyStreak = data.dailyStreak;
    if (typeof data.dailyLastCompletedDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.dailyLastCompletedDay)) base.dailyLastCompletedDay = data.dailyLastCompletedDay;
    if (integer(data.weeklyStreak, 0, 7)) base.weeklyStreak = data.weeklyStreak;
    base.weeklyMidClaimed = data.weeklyMidClaimed === true;
    base.weeklyRewardClaimed = data.weeklyRewardClaimed === true;
    if (integer(data.hintFragments, 0, 9)) base.hintFragments = data.hintFragments;
    if (Array.isArray(data.house)) base.house = (data.house as unknown[]).filter((id): id is string => typeof id === 'string' && HOUSE_IDS.includes(id));
    if (integer(data.houseLastCollectAt, 0, 10_000_000_000_000)) base.houseLastCollectAt = data.houseLastCollectAt;
    if (nonNegFloat(data.houseVaultCoins, 9999)) base.houseVaultCoins = Math.round(data.houseVaultCoins * 1000) / 1000;
    if (nonNegFloat(data.houseVaultShards, 99)) base.houseVaultShards = Math.round(data.houseVaultShards * 1000) / 1000;
    if (typeof data.houseCapDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.houseCapDay)) base.houseCapDay = data.houseCapDay;
    if (nonNegFloat(data.houseDailyCoins, 9999)) base.houseDailyCoins = Math.round(data.houseDailyCoins * 1000) / 1000;
    if (nonNegFloat(data.houseDailyShards, 99)) base.houseDailyShards = Math.round(data.houseDailyShards * 1000) / 1000;
    if (integer(data.toolFragments, 0, 99)) base.toolFragments = data.toolFragments;
    if (integer(data.gearShards, 0, 999)) base.gearShards = data.gearShards;
    if (isWeatherPreset(data.weatherPreset)) base.weatherPreset = data.weatherPreset;
    if (data.tools && typeof data.tools === 'object') {
      if (integer(data.tools.drill, 0, 999)) base.tools.drill = data.tools.drill;
      if (integer(data.tools.patch, 0, 999)) base.tools.patch = data.tools.patch;
      if (integer(data.tools.wrench, 0, 999)) base.tools.wrench = data.tools.wrench;
    }

    if (Array.isArray(data.unlockedItems)) {
      const validIds = new Set<string>([
        ...CAT_ACCESSORIES.filter((a) => a.costCoins > 0).map((a) => `acc:${a.id}`),
        ...CAT_OUTFITS.filter((o) => o.costCoins > 0 || Boolean(o.exclusive)).map((o) => `outfit:${o.id}`),
        ...CAT_POSES.filter((p) => p.costCoins > 0).map((p) => `pose:${p.id}`),
        ...SKINS.filter((s) => s.cost > 0).map((s) => `skin:${s.id}`),
      ]);
      const filtered = (data.unlockedItems as unknown[]).filter((item): item is string => typeof item === 'string' && validIds.has(item));
      base.unlockedItems = Array.from(new Set<string>(filtered));
    }
    const accessory = CAT_ACCESSORIES.find((a) => a.id === data.catAccessory && isItemUnlocked(base, `acc:${a.id}`, a.costCoins));
    if (accessory) base.catAccessory = accessory.id;
    const outfit = CAT_OUTFITS.find((o) => o.id === data.catOutfit && isItemUnlocked(base, `outfit:${o.id}`, o.costCoins, o.exclusive));
    if (outfit) base.catOutfit = outfit.id;
    const victoryPose = CAT_POSES.find((p) => p.id === data.catVictoryPose && isItemUnlocked(base, `pose:${p.id}`, p.costCoins));
    if (victoryPose) base.catVictoryPose = victoryPose.id;
    const failPose = CAT_POSES.find((p) => p.id === data.catFailPose && isItemUnlocked(base, `pose:${p.id}`, p.costCoins));
    if (failPose) base.catFailPose = failPose.id;

    const skin = SKINS.find((skin) => skin.id === data.skin && isSkinUnlocked(base, skin));
    if (skin) base.skin = skin.id;
    const resume = data.resume;
    if (resume && integer(resume.level, 0, base.unlocked - 1) && integer(resume.moves, 0, 1_000_000)
      && Array.isArray(resume.rotations) && resume.rotations.length === (LEVELS[resume.level]?.size ?? 0) ** 2
      && resume.rotations.every((rotation: unknown) => integer(rotation, 0, 3))) {
      base.resume = {
        level: resume.level, rotations: resume.rotations, moves: resume.moves, usedHint: resume.usedHint === true,
        ...(integer(resume.toolsUsed, 0, 99) ? { toolsUsed: resume.toolsUsed } : {}),
        history: Array.isArray(resume.history) ? resume.history.slice(-1000).filter((entry: any) =>
          entry && integer(entry.cell, 0, resume.rotations.length - 1) && integer(entry.before, 0, 3)).map((entry: any) => {
          if (Array.isArray(entry.cells) && Array.isArray(entry.befores) && entry.cells.length === entry.befores.length
            && entry.cells.every((c: unknown) => integer(c, 0, resume.rotations.length - 1))
            && entry.befores.every((b: unknown) => integer(b, 0, 3))) {
            return { cell: entry.cell, before: entry.before, cells: entry.cells, befores: entry.befores };
          }
          return { cell: entry.cell, before: entry.before };
        }) : [],
      };
    }
    return base;
  } catch {
    return base;
  }
}

// Storage is injected so the same save logic runs in browsers (localStorage)
// and in WeChat mini-games (wx.getStorageSync / wx.setStorageSync).
export interface ProgressStore {
  read(): string | null;
  write(value: string): boolean;
}

export function loadProgress(store?: ProgressStore): Progress {
  if (!store) return defaultProgress();
  try { return parseProgress(store.read()); }
  catch { return defaultProgress(); }
}

export function saveProgress(progress: Progress, store?: ProgressStore): boolean {
  if (!store) return false;
  try { return store.write(JSON.stringify(progress)); }
  catch { return false; }
}
