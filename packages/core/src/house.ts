// Cat-house meta loop ("橘师傅的猫窝 / 喵喵发电站"):
// Light up attic furniture sequentially with power; each item grants 橘师傅
// a new interactive action and generates continuous power (coins) or tool shards.
export interface HouseItem {
  id: string;
  cost: number;
  power: number;
  coinsPerMin: number;
  shardsPerMin: number;
  actionPose: 'idle' | 'wave' | 'salute' | 'celebrate';
  coreOrder?: number;
}

export const HOUSE_ITEMS: HouseItem[] = [
  { id: 'feeder', cost: 40, power: 3, coinsPerMin: 6, shardsPerMin: 0, actionPose: 'wave', coreOrder: 1 },
  { id: 'post', cost: 60, power: 2, coinsPerMin: 2, shardsPerMin: 1, actionPose: 'salute', coreOrder: 2 },
  { id: 'lamp', cost: 140, power: 4, coinsPerMin: 12, shardsPerMin: 0, actionPose: 'celebrate', coreOrder: 3 },
  { id: 'pinwheel', cost: 260, power: 8, coinsPerMin: 15, shardsPerMin: 1.5, actionPose: 'celebrate', coreOrder: 4 },
  { id: 'cushion', cost: 360, power: 6, coinsPerMin: 18, shardsPerMin: 0, actionPose: 'idle' },
  { id: 'shelf', cost: 640, power: 10, coinsPerMin: 24, shardsPerMin: 2, actionPose: 'celebrate' },
];

export const CORE_ATTIC_IDS = ['feeder', 'post', 'lamp', 'pinwheel'] as const;
export const HOUSE_IDS = HOUSE_ITEMS.map((item) => item.id);

export function housePowerBonus(house: readonly string[]): number {
  return HOUSE_ITEMS.reduce((sum, item) => (house.includes(item.id) ? sum + item.power : sum), 0);
}

export function houseProductionRates(house: readonly string[]): { coinsPerMin: number; shardsPerMin: number } {
  return HOUSE_ITEMS.reduce(
    (acc, item) => {
      if (!house.includes(item.id)) return acc;
      acc.coinsPerMin += item.coinsPerMin;
      acc.shardsPerMin += item.shardsPerMin;
      return acc;
    },
    { coinsPerMin: 0, shardsPerMin: 0 },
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
