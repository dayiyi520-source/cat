import type { ToolKind } from './rules';

export const MAX_TOOLS_PER_LEVEL = 2;
export const WEEKLY_ATTENDANCE_TARGET = 5;
export const WEEKLY_MID_MILESTONE_DAY = 3;

export interface ExponentialCurveSpec {
  readonly base: number;
  readonly growthRate: number;
  readonly step: number;
}

export function exponentialCost(
  base: number,
  growthRate: number,
  tier: number,
  step = 5,
): number {
  if (tier <= 0) return 0;
  const raw = base * Math.pow(growthRate, tier - 1);
  return Math.max(step, Math.round(raw / step) * step);
}

export function buildExponentialCurve(spec: ExponentialCurveSpec, maxTier: number): number[] {
  return Array.from({ length: maxTier }, (_, idx) =>
    exponentialCost(spec.base, spec.growthRate, idx + 1, spec.step),
  );
}

export const ECONOMY_CURVES = {
  house: { base: 60, growthRate: 1.8, step: 5 },
  accessories: { base: 55, growthRate: 1.80, step: 5 },
  outfits: { base: 45, growthRate: 1.85, step: 5 },
  poses: { base: 70, growthRate: 1.90, step: 5 },
  bulbs: { base: 85, growthRate: 1.90, step: 5 },
} as const satisfies Record<string, ExponentialCurveSpec>;

export const ECONOMY_WEIGHTS = {
  /**
   * 局内解谜电量获取权重（主动游玩主渠道）
   */
  power: {
    campaignFirstClearWeight: 1.0,
    campaignFirstBase: 4,
    campaignStarWeight: 2,
    campaignReplayWeight: 0.25,
    campaignReplayFlat: 2,
    endlessStageWeight: 1.25,
    endlessBase: 6,
    endlessStageStep: 1.5,
    endlessStageBonusCap: 14,
    endlessHardModifierBonus: 3,
    dailyStageWeight: 1.4,
    dailyStageBase: 6,
    dailyStageStep: 2,
    arenaFirstWinBase: 18,
    arenaRecordBreakBase: 10,
    arenaRecordDailyCap: 3,
    weatherBonusMaxWeight: 0.25,
    doubleClaimMultiplier: 2,
  },
  /**
   * 阁楼 / 补给箱 / 工单 / 熔炼 / 全勤补给等金币与津贴获取权重（防膨胀限幅）
   */
  coins: {
    atticIdleWeight: 0.65,
    atticMaxOfflineHours: 8,
    dailyOrderBonusWeight: 1.5,
    dailyCompletionBase: 24,
    dailyCompletionGearShards: 1,
    dailyBoxWeight: 1.2,
    dailyBoxMinPower: 20,
    dailyBoxMaxPower: 35,
    dailyBoxGearShards: 2,
    weeklyMidMilestonePower: 15,
    weeklyMidMilestoneShards: 2,
    weeklyGrandPower: 40,
    weeklyGrandShards: 4,
    weeklyRepeatBonusPower: 60,
    weeklyRepeatBonusShards: 6,
    smelterSupplyWeight: 0.8,
    smelterFallbackCoins: 20,
    smelterFallbackShardCost: 3,
    revivePowerCost: 25,
  },
} as const;

export interface HouseEconomyEntry {
  readonly id: string;
  readonly tier: number;
  readonly cost: number;
  readonly powerBonus: number;
  readonly coinsPerHour: number;
  readonly shardsPerHour: number;
  readonly dailyCoinsCap: number;
  readonly dailyShardsCap: number;
}

export const HOUSE_ECONOMY_TABLE: readonly HouseEconomyEntry[] = [
  { id: 'feeder', tier: 1, cost: exponentialCost(ECONOMY_CURVES.house.base, ECONOMY_CURVES.house.growthRate, 1, ECONOMY_CURVES.house.step), powerBonus: 3, coinsPerHour: 8, shardsPerHour: 0, dailyCoinsCap: 20, dailyShardsCap: 1 },
  { id: 'post', tier: 2, cost: exponentialCost(ECONOMY_CURVES.house.base, ECONOMY_CURVES.house.growthRate, 2, ECONOMY_CURVES.house.step), powerBonus: 2, coinsPerHour: 12, shardsPerHour: 0.35, dailyCoinsCap: 30, dailyShardsCap: 1 },
  { id: 'lamp', tier: 3, cost: exponentialCost(ECONOMY_CURVES.house.base, ECONOMY_CURVES.house.growthRate, 3, ECONOMY_CURVES.house.step), powerBonus: 4, coinsPerHour: 18, shardsPerHour: 0, dailyCoinsCap: 45, dailyShardsCap: 1 },
  { id: 'pinwheel', tier: 4, cost: exponentialCost(ECONOMY_CURVES.house.base, ECONOMY_CURVES.house.growthRate, 4, ECONOMY_CURVES.house.step), powerBonus: 8, coinsPerHour: 26, shardsPerHour: 0.3, dailyCoinsCap: 65, dailyShardsCap: 1 },
  { id: 'cushion', tier: 5, cost: exponentialCost(ECONOMY_CURVES.house.base, ECONOMY_CURVES.house.growthRate, 5, ECONOMY_CURVES.house.step), powerBonus: 6, coinsPerHour: 34, shardsPerHour: 0, dailyCoinsCap: 90, dailyShardsCap: 1 },
  { id: 'shelf', tier: 6, cost: exponentialCost(ECONOMY_CURVES.house.base, ECONOMY_CURVES.house.growthRate, 6, ECONOMY_CURVES.house.step), powerBonus: 10, coinsPerHour: 42, shardsPerHour: 0.35, dailyCoinsCap: 120, dailyShardsCap: 1 },
] as const;

export const PRESTIGE = {
  baseCost: 400,
  growth: 1.15,
  maxLevel: 8,
  powerPctPerLevel: 3,
  housePctPerLevel: 3,
} as const;

export function prestigeCost(level: number): number | null {
  if (!Number.isInteger(level) || level < 0 || level >= PRESTIGE.maxLevel) return null;
  return Math.max(10, Math.round((PRESTIGE.baseCost * Math.pow(PRESTIGE.growth, level)) / 10) * 10);
}

export const HOUSE_EXPANSION = {
  costs: [300, 600, 1000, 1500, 2500, 4000] as const,
  maxLevel: 6,
  bonusPerLevel: 0.1,
} as const;

export const ECONOMY_COSTS = {
  house: {
    feeder: HOUSE_ECONOMY_TABLE[0].cost,
    post: HOUSE_ECONOMY_TABLE[1].cost,
    lamp: HOUSE_ECONOMY_TABLE[2].cost,
    pinwheel: HOUSE_ECONOMY_TABLE[3].cost,
    cushion: HOUSE_ECONOMY_TABLE[4].cost,
    shelf: HOUSE_ECONOMY_TABLE[5].cost,
  },
  accessories: {
    none: 0,
    goggles: exponentialCost(ECONOMY_CURVES.accessories.base, ECONOMY_CURVES.accessories.growthRate, 1, ECONOMY_CURVES.accessories.step),
    scarf: exponentialCost(ECONOMY_CURVES.accessories.base, ECONOMY_CURVES.accessories.growthRate, 2, ECONOMY_CURVES.accessories.step),
    cape: exponentialCost(ECONOMY_CURVES.accessories.base, ECONOMY_CURVES.accessories.growthRate, 3, ECONOMY_CURVES.accessories.step),
    crown: exponentialCost(ECONOMY_CURVES.accessories.base, ECONOMY_CURVES.accessories.growthRate, 4, ECONOMY_CURVES.accessories.step),
  },
  outfits: {
    default: 0,
    overalls: exponentialCost(ECONOMY_CURVES.outfits.base, ECONOMY_CURVES.outfits.growthRate, 1, ECONOMY_CURVES.outfits.step),
    hoodie: exponentialCost(ECONOMY_CURVES.outfits.base, ECONOMY_CURVES.outfits.growthRate, 2, ECONOMY_CURVES.outfits.step),
    tuxedo: exponentialCost(ECONOMY_CURVES.outfits.base, ECONOMY_CURVES.outfits.growthRate, 3, ECONOMY_CURVES.outfits.step),
    astronaut: exponentialCost(ECONOMY_CURVES.outfits.base, ECONOMY_CURVES.outfits.growthRate, 4, ECONOMY_CURVES.outfits.step),
  },
  poses: {
    celebrate: 0,
    idle: 0,
    salute: exponentialCost(ECONOMY_CURVES.poses.base, ECONOMY_CURVES.poses.growthRate, 1, ECONOMY_CURVES.poses.step),
    wave: exponentialCost(ECONOMY_CURVES.poses.base, ECONOMY_CURVES.poses.growthRate, 2, ECONOMY_CURVES.poses.step),
  },
  bulbs: {
    sunlight: { costCoins: 0, starThreshold: 0 },
    mint: { costCoins: exponentialCost(ECONOMY_CURVES.bulbs.base, ECONOMY_CURVES.bulbs.growthRate, 1, ECONOMY_CURVES.bulbs.step), starThreshold: 12 },
    ocean: { costCoins: exponentialCost(ECONOMY_CURVES.bulbs.base, ECONOMY_CURVES.bulbs.growthRate, 2, ECONOMY_CURVES.bulbs.step), starThreshold: 36 },
    rose: { costCoins: exponentialCost(ECONOMY_CURVES.bulbs.base, ECONOMY_CURVES.bulbs.growthRate, 3, ECONOMY_CURVES.bulbs.step), starThreshold: 72 },
  },
  tools: {
    drill: 80,
    patch: 80,
    wrench: 100,
  } satisfies Record<ToolKind, number>,
} as const;

export const ECONOMY_CONFIG = {
  curves: ECONOMY_CURVES,
  weights: ECONOMY_WEIGHTS,
  costs: ECONOMY_COSTS,
  houseTable: HOUSE_ECONOMY_TABLE,
} as const;

export function applyWeatherPowerWeight(baseReward: number, weatherBonusPct = 0): number {
  const cappedWeight = Math.max(0, Math.min(ECONOMY_WEIGHTS.power.weatherBonusMaxWeight, weatherBonusPct / 100));
  return Math.max(1, Math.round(baseReward * (1 + cappedWeight)));
}

export function calculateCampaignStageReward(
  starsEarned: number,
  isFirstClear: boolean,
  weatherBonusPct = 0,
): number {
  const w = ECONOMY_WEIGHTS.power;
  const clampedStars = Math.max(0, Math.min(3, Math.round(starsEarned)));
  const base = isFirstClear
    ? Math.round((w.campaignFirstBase + clampedStars * w.campaignStarWeight) * w.campaignFirstClearWeight)
    : w.campaignReplayFlat;
  return applyWeatherPowerWeight(base, weatherBonusPct);
}

export function calculateEndlessStageReward(
  stageIndex: number,
  hasHardModifier: boolean,
  weatherBonusPct = 0,
): number {
  const w = ECONOMY_WEIGHTS.power;
  const stageBonus = Math.min(w.endlessStageBonusCap, Math.floor(Math.max(0, stageIndex) * w.endlessStageStep));
  const modBonus = hasHardModifier ? w.endlessHardModifierBonus : 0;
  const weighted = Math.round((w.endlessBase + stageBonus + modBonus) * w.endlessStageWeight);
  return applyWeatherPowerWeight(weighted, weatherBonusPct);
}

export function calculateDailyStageReward(stageIndex: number, weatherBonusPct = 0): number {
  const w = ECONOMY_WEIGHTS.power;
  const stage = Math.max(0, Math.min(2, Math.round(stageIndex)));
  const raw = (w.dailyStageBase + stage * w.dailyStageStep) * w.dailyStageWeight;
  return applyWeatherPowerWeight(Math.round(raw), weatherBonusPct);
}

export function calculateArenaStageReward(isFirstWin: boolean, isNewRecord: boolean): number {
  const w = ECONOMY_WEIGHTS.power;
  if (isFirstWin) return w.arenaFirstWinBase;
  if (isNewRecord) return w.arenaRecordBreakBase;
  return 0;
}

export function calculateDailyCompletionBonus(houseBonus: number): number {
  const c = ECONOMY_WEIGHTS.coins;
  return Math.max(0, Math.round(c.dailyCompletionBase + Math.max(0, houseBonus)));
}

export function calculateDailyBoxPower(roll = Math.random()): number {
  const c = ECONOMY_WEIGHTS.coins;
  const span = c.dailyBoxMaxPower - c.dailyBoxMinPower + 1;
  const clampedRoll = Math.max(0, Math.min(0.999999, roll));
  return c.dailyBoxMinPower + Math.floor(clampedRoll * span);
}
