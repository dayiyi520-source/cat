import { HOUSE_ECONOMY_TABLE } from './economy';

// Cat-house meta loop ("橘师傅的猫窝 / 喵喵发电站"):
// Light up attic furniture with power; each of the 1-6 decorations grants 橘师傅
// an interactive action, adds hourly yield (~1 shard/hour max), and raises daily output caps.
export interface HouseItem {
  id: string;
  cost: number;
  power: number;
  coinsPerHour: number;
  shardsPerHour: number;
  dailyCoinsCap: number;
  dailyShardsCap: number;
  actionPose: 'idle' | 'wave' | 'salute' | 'celebrate';
  coreOrder?: number;
}

const HOUSE_POSE_META: Record<string, { actionPose: HouseItem['actionPose']; coreOrder?: number }> = {
  feeder: { actionPose: 'wave', coreOrder: 1 },
  post: { actionPose: 'salute', coreOrder: 2 },
  lamp: { actionPose: 'celebrate', coreOrder: 3 },
  pinwheel: { actionPose: 'celebrate', coreOrder: 4 },
  cushion: { actionPose: 'idle' },
  shelf: { actionPose: 'celebrate' },
};

export const HOUSE_ITEMS: HouseItem[] = HOUSE_ECONOMY_TABLE.map((entry) => {
  const meta = HOUSE_POSE_META[entry.id] ?? { actionPose: 'idle' as const };
  return {
    id: entry.id,
    cost: entry.cost,
    power: entry.powerBonus,
    coinsPerHour: entry.coinsPerHour,
    shardsPerHour: entry.shardsPerHour,
    dailyCoinsCap: entry.dailyCoinsCap,
    dailyShardsCap: entry.dailyShardsCap,
    actionPose: meta.actionPose,
    ...(meta.coreOrder !== undefined ? { coreOrder: meta.coreOrder } : {}),
  };
});

export const CORE_ATTIC_IDS = ['feeder', 'post', 'lamp', 'pinwheel'] as const;
export const HOUSE_IDS = HOUSE_ITEMS.map((item) => item.id);

export function housePowerBonus(house: readonly string[]): number {
  return HOUSE_ITEMS.reduce((sum, item) => (house.includes(item.id) ? sum + item.power : sum), 0);
}

export function houseProductionRates(house: readonly string[]): {
  coinsPerHour: number;
  shardsPerHour: number;
  coinsPerMin: number;
  shardsPerMin: number;
} {
  const totals = HOUSE_ITEMS.reduce(
    (acc, item) => {
      if (!house.includes(item.id)) return acc;
      acc.coinsPerHour += item.coinsPerHour;
      acc.shardsPerHour += item.shardsPerHour;
      return acc;
    },
    { coinsPerHour: 0, shardsPerHour: 0 },
  );
  const coinsPerHour = Math.round(totals.coinsPerHour * 100) / 100;
  const shardsPerHour = Math.round(totals.shardsPerHour * 100) / 100;
  return {
    coinsPerHour,
    shardsPerHour,
    coinsPerMin: Math.round((coinsPerHour / 60) * 1000) / 1000,
    shardsPerMin: Math.round((shardsPerHour / 60) * 10000) / 10000,
  };
}

export function houseDailyCaps(house: readonly string[]): { coinsCap: number; shardsCap: number } {
  return HOUSE_ITEMS.reduce(
    (acc, item) => {
      if (!house.includes(item.id)) return acc;
      acc.coinsCap += item.dailyCoinsCap;
      acc.shardsCap += item.dailyShardsCap;
      return acc;
    },
    { coinsCap: 0, shardsCap: 0 },
  );
}

export function nextHouseItem(house: readonly string[]): HouseItem | null {
  return HOUSE_ITEMS.find((item) => !house.includes(item.id)) ?? null;
}

export function nextCoreAtticItem(house: readonly string[]): HouseItem | null {
  for (const id of CORE_ATTIC_IDS) {
    if (!house.includes(id)) return HOUSE_ITEMS.find((item) => item.id === id) ?? null;
  }
  return null;
}
