import { LEVELS } from './campaign';
import { ECONOMY_COSTS, ECONOMY_WEIGHTS, PRESTIGE } from './economy';
import { TECH_NODE_IDS } from './house';
import { ACHIEVEMENTS, FIRST_WEEK_QUESTS, WEEKLY_LOOP_GOALS } from './goals';
import type { ToolKind } from './rules';
import { isWeatherPreset } from './weather';
import type { WeatherPreset } from './weather';

export const SAVE_KEY = 'circuit-craftsman-save-v1';
export const SKINS = [
  { id: 'sunlight', name: '暖阳', unlockLevel: ECONOMY_COSTS.bulbs.sunlight.unlockLevel, costCoins: ECONOMY_COSTS.bulbs.sunlight.costCoins, color: '#ffd968', hue: 0 },
  { id: 'mint', name: '薄荷', unlockLevel: ECONOMY_COSTS.bulbs.mint.unlockLevel, costCoins: ECONOMY_COSTS.bulbs.mint.costCoins, color: '#8be3b7', hue: 110 },
  { id: 'ocean', name: '海蓝', unlockLevel: ECONOMY_COSTS.bulbs.ocean.unlockLevel, costCoins: ECONOMY_COSTS.bulbs.ocean.costCoins, color: '#7ddcf4', hue: 160 },
  { id: 'rose', name: '玫瑰', unlockLevel: ECONOMY_COSTS.bulbs.rose.unlockLevel, costCoins: ECONOMY_COSTS.bulbs.rose.costCoins, color: '#f5a3be', hue: 300 },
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

export interface Resume {
  level: number;
  rotations: number[];
  moves: number;
  usedHint: boolean;
  toolsUsed?: number;
  firstRotateFreeUsed?: boolean;
}

export interface TownOrderLogEntry {
  day: string;
  stage: number;
  requestId: string;
  power: number;
  shards: number;
  weather: string;
}

export interface ArenaRecordEntry {
  day: string;
  seconds: number;
  moves: number;
  par: number;
  official: boolean;
}

export interface FriendChallengeRecord {
  id: string;
  mode: 'arena' | 'custom';
  seed?: number;
  code?: string;
  size?: number;
  par: number;
  round: number;
  mySeconds: number | null;
  myMoves: number | null;
  friendSeconds: number | null;
  friendMoves: number | null;
  outcome: 'win' | 'tie' | 'loss' | 'pending';
  replied: boolean;
  updatedAt: number;
}

export interface WeeklyLoopStats {
  dailyStages: number;
  endlessStages: number;
  arenaRuns: number;
  totalClears: number;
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
  resume: Resume | null;
  coins: number;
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
  weeklyWeekKey: string;
  weeklyStampDay: string;
  weeklyMakeupUsed: boolean;
  house: string[];
  houseExpansionLevel: number;
  prestigeLevel: number;
  houseLastCollectAt: number;
  houseVaultCoins: number;
  houseVaultShards: number;
  houseCapDay: string;
  houseDailyCoins: number;
  houseDailyShards: number;
  gearShards: number;
  weatherPreset: WeatherPreset;
  adDay: string;
  adRewarded: number;
  adRewardedAt: number;
  adDailyRevive: number;
  adDailySteps: number;
  adToolRefill: number;
  adAtticDouble: number;
  adDailyDouble: number;
  tutorialFlags: number;
  installDay: string;
  onboarded: boolean;
  totalDailyStages: number;
  totalToolsUsed: number;
  questClaimed: string[];
  achievementClaimed: string[];
  statOpens: number;
  statLevelStarts: number;
  statLevelWins: number;
  statLevelLoses: number;
  statLevelQuits: number;
  statAdRequests: number;
  statAdResults: number;
  statAdSuccess: number;
  statHintUses: number;
  statUpgradePicks: number;
  activeDays: string[];
  townOrderLog: TownOrderLogEntry[];
  starterPowerGranted: boolean;
  arenaDay: string;
  arenaBestSeconds: number | null;
  arenaBestMoves: number | null;
  arenaBestPar: number | null;
  arenaTopRecords: ArenaRecordEntry[];
  arenaRecordRewardCount: number;
  weeklyLoopWeekKey: string;
  weeklyLoopStats: WeeklyLoopStats;
  weeklyLoopClaimed: string[];
  seenDisclosures: string[];
  friendChallenges: FriendChallengeRecord[];
}

export const DISCLOSURE_KEYS = ['daily', 'workshop', 'endless', 'editor', 'editorGuide'] as const;
export type DisclosureKey = (typeof DISCLOSURE_KEYS)[number];

export const DAILY_HINTS = 1;

/** Bitset of one-time tutorials the player has already seen. */
export const TUTORIAL_FLAGS = {
  rotate: 1,
  rock: 2,
  pit: 4,
  lock: 8,
  link: 16,
  oneWay: 32,
  color: 64,
  switch: 128,
} as const;
export type TutorialFlag = (typeof TUTORIAL_FLAGS)[keyof typeof TUTORIAL_FLAGS];

export function isItemUnlocked(progress: Progress, key: string, costCoins: number, exclusive?: string): boolean {
  if (exclusive) return progress.unlockedItems.includes(key);
  return costCoins === 0 || progress.unlockedItems.includes(key);
}

export function isSkinUnlocked(progress: Progress, skin: (typeof SKINS)[number]): boolean {
  return skin.unlockLevel === 0
    || progress.unlockedItems.includes(`skin:${skin.id}`)
    || progress.unlocked > skin.unlockLevel
    || progress.stars.filter((stars) => stars > 0).length >= skin.unlockLevel;
}

export function calendarDayDiff(fromDay: string, toDay: string): number {
  const m1 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fromDay);
  const m2 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(toDay);
  if (!m1 || !m2) return 0;
  const t1 = Date.UTC(Number(m1[1]), Number(m1[2]) - 1, Number(m1[3]));
  const t2 = Date.UTC(Number(m2[1]), Number(m2[2]) - 1, Number(m2[3]));
  return Math.round((t2 - t1) / 86_400_000);
}

/** ISO Monday key (`YYYY-MM-DD`) for a local calendar day. */
export function weekStartKey(day: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) return '';
  const utc = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const weekday = new Date(utc).getUTCDay(); // 0 = Sunday
  const mondayOffset = (weekday + 6) % 7;
  const monday = new Date(utc - mondayOffset * 86_400_000);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${monday.getUTCFullYear()}-${pad(monday.getUTCMonth() + 1)}-${pad(monday.getUTCDate())}`;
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
  // Weekly attendance is cumulative inside a Monday-Sunday week. A missed day
  // no longer wipes the whole bar; only the week boundary resets it.
  const week = weekStartKey(day);
  if (week && !progress.weeklyWeekKey) {
    // Migration from the old consecutive-streak save: attach the current week
    // without wiping an in-progress bar.
    progress.weeklyWeekKey = week;
    changed = true;
  } else if (week && progress.weeklyWeekKey !== week) {
    progress.weeklyWeekKey = week;
    progress.weeklyStreak = 0;
    progress.weeklyMidClaimed = false;
    progress.weeklyRewardClaimed = false;
    progress.weeklyMakeupUsed = false;
    progress.weeklyStampDay = '';
    changed = true;
  }
  if (week && progress.weeklyLoopWeekKey !== week) {
    progress.weeklyLoopWeekKey = week;
    progress.weeklyLoopStats = { dailyStages: 0, endlessStages: 0, arenaRuns: 0, totalClears: 0 };
    progress.weeklyLoopClaimed = [];
    changed = true;
  }
  if (progress.dailyLastCompletedDay) {
    const gap = calendarDayDiff(progress.dailyLastCompletedDay, day);
    if (gap > 1 && progress.dailyStreak > 0) {
      progress.dailyStreak = 0;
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
    muted: false, reducedMotion: false, resume: null,
    coins: 0, dailyHints: DAILY_HINTS, hintDay: '',
    dailyDay: '', dailyCleared: 0, dailyRewarded: false, bestEndless: 0,
    dailyBoxDay: '', dailyBoxOpened: 0,
    dailyStreak: 0, dailyLastCompletedDay: '', weeklyStreak: 0, weeklyMidClaimed: false, weeklyRewardClaimed: false,
    weeklyWeekKey: '', weeklyStampDay: '', weeklyMakeupUsed: false,
    house: [],
    houseExpansionLevel: 0,
    prestigeLevel: 0,
    houseLastCollectAt: 0, houseVaultCoins: 0, houseVaultShards: 0,
    houseCapDay: '', houseDailyCoins: 0, houseDailyShards: 0,
    gearShards: 0,
    weatherPreset: 'auto',
    adDay: '', adRewarded: 0, adRewardedAt: 0, adDailyRevive: 0, adDailySteps: 0, adToolRefill: 0, adAtticDouble: 0, adDailyDouble: 0,
    tutorialFlags: 0,
    installDay: '',
    onboarded: false,
    totalDailyStages: 0,
    totalToolsUsed: 0,
    questClaimed: [],
    achievementClaimed: [],
    statOpens: 0,
    statLevelStarts: 0,
    statLevelWins: 0,
    statLevelLoses: 0,
    statLevelQuits: 0,
    statAdRequests: 0,
    statAdResults: 0,
    statAdSuccess: 0,
    statHintUses: 0,
    statUpgradePicks: 0,
    activeDays: [],
    townOrderLog: [],
    starterPowerGranted: false,
    arenaDay: '',
    arenaBestSeconds: null,
    arenaBestMoves: null,
    arenaBestPar: null,
    arenaTopRecords: [],
    arenaRecordRewardCount: 0,
    weeklyLoopWeekKey: '',
    weeklyLoopStats: { dailyStages: 0, endlessStages: 0, arenaRuns: 0, totalClears: 0 },
    weeklyLoopClaimed: [],
    seenDisclosures: [],
    friendChallenges: [],
  };
}

const integer = (value: unknown, low: number, high: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= low && value <= high;

const nonNegFloat = (value: unknown, high: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= high;

const MAX_COINS = 10_000_000;

const nonNegIntValue = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;

/**
 * One-time migration for legacy saves:
 * - toolFragments -> 20 coins each
 * - hintFragments -> 10 coins each
 * - hintCredits -> 30 coins each
 * - prestigeLevel > PRESTIGE.maxLevel (8) clamped to 8 without deducting resources
 * Legacy keys are not copied onto Progress so the next write strips them permanently.
 */
function migrateLegacyProgress(data: Record<string, unknown>, base: Progress): void {
  const migratedCoins =
    nonNegIntValue(data.toolFragments) * 20
    + nonNegIntValue(data.hintFragments) * 10
    + nonNegIntValue(data.hintCredits) * 30;
  if (migratedCoins > 0) {
    base.coins = Math.min(MAX_COINS, base.coins + migratedCoins);
  }
  if (typeof data.prestigeLevel === 'number' && Number.isInteger(data.prestigeLevel) && data.prestigeLevel >= 0) {
    base.prestigeLevel = Math.min(PRESTIGE.maxLevel, data.prestigeLevel);
  }
}

export function parseProgress(raw: string | null): Progress {
  const base = defaultProgress();
  if (!raw) return base;
  try {
    const data = JSON.parse(raw);
    if (!data || data.version !== 1 || typeof data !== 'object') return base;
    // Accept legacy 120-level saves and clamp to the current 80-level campaign.
    if (integer(data.unlocked, 1, Math.max(120, LEVELS.length))) base.unlocked = Math.min(LEVELS.length, data.unlocked);
    if (Array.isArray(data.stars)) base.stars = base.stars.map((_star, index) => integer(data.stars[index], 0, 3) ? data.stars[index] : 0);
    if (Array.isArray(data.bestMoves)) base.bestMoves = base.bestMoves.map((_moves, index) => integer(data.bestMoves[index], 0, 1_000_000) ? data.bestMoves[index] : null);
    if (integer(data.lastLevel, 0, base.unlocked - 1)) base.lastLevel = data.lastLevel;
    base.muted = data.muted === true;
    base.reducedMotion = data.reducedMotion === true;
    if (integer(data.coins, 0, MAX_COINS)) base.coins = data.coins;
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
    if (typeof data.weeklyWeekKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.weeklyWeekKey)) base.weeklyWeekKey = data.weeklyWeekKey;
    if (typeof data.weeklyStampDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.weeklyStampDay)) base.weeklyStampDay = data.weeklyStampDay;
    base.weeklyMakeupUsed = data.weeklyMakeupUsed === true;
    if (Array.isArray(data.house)) base.house = Array.from(new Set((data.house as unknown[]).filter((id): id is string => typeof id === 'string' && TECH_NODE_IDS.includes(id))));
    if (integer(data.houseExpansionLevel, 0, 6)) base.houseExpansionLevel = data.houseExpansionLevel;
    if (integer(data.houseLastCollectAt, 0, 10_000_000_000_000)) base.houseLastCollectAt = data.houseLastCollectAt;
    if (nonNegFloat(data.houseVaultCoins, 9999)) base.houseVaultCoins = Math.round(data.houseVaultCoins * 1000) / 1000;
    if (nonNegFloat(data.houseVaultShards, 99)) base.houseVaultShards = Math.round(data.houseVaultShards * 1000) / 1000;
    if (typeof data.houseCapDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.houseCapDay)) base.houseCapDay = data.houseCapDay;
    if (nonNegFloat(data.houseDailyCoins, 9999)) base.houseDailyCoins = Math.round(data.houseDailyCoins * 1000) / 1000;
    if (nonNegFloat(data.houseDailyShards, 99)) base.houseDailyShards = Math.round(data.houseDailyShards * 1000) / 1000;
    if (integer(data.gearShards, 0, 999)) base.gearShards = data.gearShards;
    migrateLegacyProgress(data as Record<string, unknown>, base);
    if (isWeatherPreset(data.weatherPreset)) base.weatherPreset = data.weatherPreset;
    if (typeof data.adDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.adDay)) base.adDay = data.adDay;
    if (integer(data.adRewarded, 0, 999)) base.adRewarded = data.adRewarded;
    if (integer(data.adRewardedAt, 0, 10_000_000_000_000)) base.adRewardedAt = data.adRewardedAt;
    if (integer(data.adDailyRevive, 0, 1)) base.adDailyRevive = data.adDailyRevive;
    if (integer(data.adDailySteps, 0, 1)) base.adDailySteps = data.adDailySteps;
    if (integer(data.adToolRefill, 0, 2)) base.adToolRefill = data.adToolRefill;
    if (integer(data.adAtticDouble, 0, 3)) base.adAtticDouble = data.adAtticDouble;
    if (integer(data.adDailyDouble, 0, 1)) base.adDailyDouble = data.adDailyDouble;
    if (integer(data.tutorialFlags, 0, 1023)) base.tutorialFlags = data.tutorialFlags;
    if (typeof data.installDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.installDay)) base.installDay = data.installDay;
    base.onboarded = data.onboarded === true;
    base.starterPowerGranted = data.starterPowerGranted === true;
    if (typeof data.arenaDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.arenaDay)) base.arenaDay = data.arenaDay;
    if (typeof data.arenaBestSeconds === 'number' && Number.isFinite(data.arenaBestSeconds) && data.arenaBestSeconds >= 0.1 && data.arenaBestSeconds <= 60) {
      base.arenaBestSeconds = Math.round(data.arenaBestSeconds * 10) / 10;
    }
    if (integer(data.arenaBestMoves, 0, 1_000_000)) base.arenaBestMoves = data.arenaBestMoves;
    if (integer(data.arenaBestPar, 1, 9999)) base.arenaBestPar = data.arenaBestPar;
    if (Array.isArray(data.arenaTopRecords)) {
      const validArena: ArenaRecordEntry[] = [];
      for (const item of data.arenaTopRecords as unknown[]) {
        if (!item || typeof item !== 'object') continue;
        const entry = item as Record<string, unknown>;
        if (typeof entry.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(entry.day)) continue;
        if (typeof entry.seconds !== 'number' || !Number.isFinite(entry.seconds) || entry.seconds < 0.1 || entry.seconds > 60) continue;
        if (!integer(entry.moves, 0, 1_000_000) || !integer(entry.par, 1, 9999)) continue;
        validArena.push({
          day: entry.day,
          seconds: Math.round(entry.seconds * 10) / 10,
          moves: entry.moves,
          par: entry.par,
          official: entry.official === true,
        });
      }
      base.arenaTopRecords = validArena
        .sort((a, b) => (a.seconds !== b.seconds ? a.seconds - b.seconds : a.moves - b.moves))
        .slice(0, 3);
    }
    if (integer(data.arenaRecordRewardCount, 0, 99)) base.arenaRecordRewardCount = data.arenaRecordRewardCount;
    if (integer(data.totalDailyStages, 0, 1_000_000)) base.totalDailyStages = data.totalDailyStages;
    if (integer(data.totalToolsUsed, 0, 1_000_000)) base.totalToolsUsed = data.totalToolsUsed;
    if (Array.isArray(data.questClaimed)) {
      const valid = new Set(FIRST_WEEK_QUESTS.map((def) => def.id));
      base.questClaimed = Array.from(new Set((data.questClaimed as unknown[]).filter((id): id is string => typeof id === 'string' && valid.has(id))));
    }
    for (const key of ['statOpens', 'statLevelStarts', 'statLevelWins', 'statLevelLoses', 'statLevelQuits', 'statAdRequests', 'statAdResults', 'statAdSuccess', 'statHintUses', 'statUpgradePicks'] as const) {
      if (integer(data[key], 0, 1_000_000_000)) base[key] = data[key];
    }
    if (Array.isArray(data.activeDays)) {
      base.activeDays = Array.from(new Set((data.activeDays as unknown[]).filter((day): day is string => typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day)))).slice(-90);
    }
    if (Array.isArray(data.townOrderLog)) {
      const seen = new Set<string>();
      const validLog: TownOrderLogEntry[] = [];
      for (const item of data.townOrderLog as unknown[]) {
        if (!item || typeof item !== 'object') continue;
        const entry = item as Record<string, unknown>;
        if (typeof entry.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(entry.day)) continue;
        if (!integer(entry.stage, 0, 2)) continue;
        if (typeof entry.requestId !== 'string' || entry.requestId.length === 0 || entry.requestId.length > 40) continue;
        const key = `${entry.day}:${entry.stage}`;
        if (seen.has(key)) continue;
        seen.add(key);
        validLog.push({
          day: entry.day,
          stage: entry.stage,
          requestId: entry.requestId,
          power: integer(entry.power, 0, MAX_COINS) ? entry.power : 0,
          shards: integer(entry.shards, 0, 99) ? entry.shards : 0,
          weather: typeof entry.weather === 'string' && entry.weather.length <= 16 ? entry.weather : 'clear',
        });
      }
      base.townOrderLog = validLog.slice(-60);
    }
    if (Array.isArray(data.achievementClaimed)) {
      const valid = new Set(ACHIEVEMENTS.map((def) => def.id));
      base.achievementClaimed = Array.from(new Set((data.achievementClaimed as unknown[]).filter((id): id is string => typeof id === 'string' && valid.has(id))));
    }
    if (typeof data.weeklyLoopWeekKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.weeklyLoopWeekKey)) {
      base.weeklyLoopWeekKey = data.weeklyLoopWeekKey;
    }
    if (data.weeklyLoopStats && typeof data.weeklyLoopStats === 'object') {
      const stats = data.weeklyLoopStats as Record<string, unknown>;
      if (integer(stats.dailyStages, 0, 9999)) base.weeklyLoopStats.dailyStages = stats.dailyStages;
      if (integer(stats.endlessStages, 0, 9999)) base.weeklyLoopStats.endlessStages = stats.endlessStages;
      if (integer(stats.arenaRuns, 0, 9999)) base.weeklyLoopStats.arenaRuns = stats.arenaRuns;
      if (integer(stats.totalClears, 0, 9999)) base.weeklyLoopStats.totalClears = stats.totalClears;
    }
    if (Array.isArray(data.weeklyLoopClaimed)) {
      const valid = new Set(WEEKLY_LOOP_GOALS.map((def) => def.id));
      base.weeklyLoopClaimed = Array.from(new Set((data.weeklyLoopClaimed as unknown[]).filter((id): id is string => typeof id === 'string' && valid.has(id))));
    }
    if (Array.isArray(data.seenDisclosures)) {
      const valid = new Set<string>(DISCLOSURE_KEYS);
      base.seenDisclosures = Array.from(new Set((data.seenDisclosures as unknown[]).filter((id): id is string => typeof id === 'string' && valid.has(id))));
    }
    if (Array.isArray(data.friendChallenges)) {
      const seenFc = new Set<string>();
      const validFc: FriendChallengeRecord[] = [];
      for (const item of data.friendChallenges as unknown[]) {
        if (!item || typeof item !== 'object') continue;
        const entry = item as Record<string, unknown>;
        const mode = entry.mode === 'arena' || entry.mode === 'custom' ? entry.mode : null;
        if (!mode) continue;
        const par = integer(entry.par, 1, 9999) ? entry.par : 1;
        const round = integer(entry.round, 1, 99) ? entry.round : 1;
        let id = '';
        let seed: number | undefined;
        let code: string | undefined;
        let size: number | undefined;
        if (mode === 'arena') {
          if (!integer(entry.seed, 1, 2_147_483_647)) continue;
          seed = entry.seed;
          id = `arena:${seed}`;
        } else {
          if (typeof entry.code !== 'string' || !/^CC[12][ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{3,157}$/.test(entry.code)) continue;
          code = entry.code;
          if (entry.size === 4 || entry.size === 5 || entry.size === 6) size = entry.size;
          id = `custom:${code}`;
        }
        if (seenFc.has(id)) continue;
        seenFc.add(id);
        const parseSec = (v: unknown): number | null =>
          typeof v === 'number' && Number.isFinite(v) && v >= 0.1 && v <= 60 ? Math.round(v * 10) / 10 : null;
        const parseMoves = (v: unknown): number | null =>
          integer(v, 0, 1_000_000) ? v : null;
        const outcome = entry.outcome === 'win' || entry.outcome === 'tie' || entry.outcome === 'loss' || entry.outcome === 'pending'
          ? entry.outcome
          : 'pending';
        const updatedAt = typeof entry.updatedAt === 'number' && Number.isFinite(entry.updatedAt) && entry.updatedAt >= 0
          ? Math.trunc(entry.updatedAt)
          : 0;
        validFc.push({
          id,
          mode,
          ...(seed !== undefined ? { seed } : {}),
          ...(code !== undefined ? { code } : {}),
          ...(size !== undefined ? { size } : {}),
          par,
          round,
          mySeconds: parseSec(entry.mySeconds),
          myMoves: parseMoves(entry.myMoves),
          friendSeconds: parseSec(entry.friendSeconds),
          friendMoves: parseMoves(entry.friendMoves),
          outcome,
          replied: entry.replied === true,
          updatedAt,
        });
      }
      base.friendChallenges = validFc.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 12);
    }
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
        ...SKINS.filter((s) => s.unlockLevel > 0).map((s) => `skin:${s.id}`),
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
        ...(resume.firstRotateFreeUsed === true ? { firstRotateFreeUsed: true } : {}),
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
