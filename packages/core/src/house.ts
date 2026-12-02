// Cat-house meta loop: spend power on furniture, each piece raises the daily
// trickle so long-term players earn faster without touching puzzle difficulty.
export interface HouseItem {
  id: string;
  cost: number;
  power: number;
}

export const HOUSE_ITEMS: HouseItem[] = [
  { id: 'post', cost: 60, power: 2 },
  { id: 'lamp', cost: 140, power: 3 },
  { id: 'feeder', cost: 220, power: 4 },
  { id: 'cushion', cost: 320, power: 6 },
  { id: 'pinwheel', cost: 460, power: 8 },
  { id: 'shelf', cost: 640, power: 10 },
];

export const HOUSE_IDS = HOUSE_ITEMS.map((item) => item.id);

export function housePowerBonus(house: readonly string[]): number {
  return HOUSE_ITEMS.reduce((sum, item) => (house.includes(item.id) ? sum + item.power : sum), 0);
}

export function nextHouseItem(house: readonly string[]): HouseItem | null {
  return HOUSE_ITEMS.find((item) => !house.includes(item.id)) ?? null;
}
