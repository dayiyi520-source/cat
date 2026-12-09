import { HOUSE_ECONOMY_TABLE } from './economy';
import type { TownOrderLogEntry } from './save';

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
  const furnBonus = HOUSE_ITEMS.reduce((sum, item) => (house.includes(item.id) ? sum + item.power : sum), 0);
  const ruleBonus = CAT_HOUSE_TECH_TREE.reduce(
    (sum, node) => (node.powerBonus && !HOUSE_ITEMS.some((h) => h.id === node.id) && house.includes(node.id) ? sum + node.powerBonus : sum),
    0,
  );
  return furnBonus + ruleBonus;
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

export type TechTreeBuffStat =
  | 'extraSteps'
  | 'extraTools'
  | 'weatherShieldPct'
  | 'shardOn3Star'
  | 'obstacleReduction'
  | 'powerPct'
  | 'firstRotateFree'
  | 'dailyThirdOrderShard';

export interface TechTreeNode {
  readonly id: string;
  readonly tier: number;
  readonly prereqId: string | null;
  readonly stat: TechTreeBuffStat;
  readonly value: number;
  readonly buffKey:
    | 'buffFeeder'
    | 'buffPost'
    | 'buffLamp'
    | 'buffPinwheel'
    | 'buffCushion'
    | 'buffShelf'
    | 'buffFlywheel'
    | 'buffCollector';
  readonly branch: 'core' | 'grid';
  readonly cost?: number;
  readonly powerBonus?: number;
  readonly ruleChanging?: boolean;
}

export const CAT_HOUSE_TECH_TREE: readonly TechTreeNode[] = [
  { id: 'feeder', tier: 1, prereqId: null, stat: 'extraSteps', value: 1, buffKey: 'buffFeeder', branch: 'core' },
  { id: 'post', tier: 2, prereqId: 'feeder', stat: 'extraTools', value: 1, buffKey: 'buffPost', branch: 'core' },
  { id: 'lamp', tier: 3, prereqId: 'post', stat: 'weatherShieldPct', value: 10, buffKey: 'buffLamp', branch: 'core' },
  { id: 'pinwheel', tier: 4, prereqId: 'lamp', stat: 'shardOn3Star', value: 1, buffKey: 'buffPinwheel', branch: 'core' },
  { id: 'flywheel', tier: 5, prereqId: null, stat: 'firstRotateFree', value: 1, buffKey: 'buffFlywheel', branch: 'grid', cost: 150, powerBonus: 4, ruleChanging: true },
  { id: 'collector', tier: 6, prereqId: null, stat: 'dailyThirdOrderShard', value: 1, buffKey: 'buffCollector', branch: 'grid', cost: 240, powerBonus: 5, ruleChanging: true },
  { id: 'cushion', tier: 7, prereqId: null, stat: 'obstacleReduction', value: 1, buffKey: 'buffCushion', branch: 'grid' },
  { id: 'shelf', tier: 8, prereqId: null, stat: 'powerPct', value: 15, buffKey: 'buffShelf', branch: 'grid' },
] as const;

export const TECH_NODE_IDS = CAT_HOUSE_TECH_TREE.map((node) => node.id);

export function findTechNodeUnlockItem(id: string): HouseItem | null {
  const furn = HOUSE_ITEMS.find((entry) => entry.id === id);
  if (furn) return furn;
  const node = CAT_HOUSE_TECH_TREE.find((entry) => entry.id === id);
  if (!node || node.cost === undefined) return null;
  return {
    id: node.id,
    cost: node.cost,
    power: node.powerBonus ?? 0,
    coinsPerHour: 0,
    shardsPerHour: 0,
    dailyCoinsCap: 0,
    dailyShardsCap: 0,
    actionPose: 'celebrate',
  };
}

export interface TechTreeNodeState {
  readonly node: TechTreeNode;
  readonly item: HouseItem;
  readonly unlocked: boolean;
  readonly prereqMet: boolean;
  readonly available: boolean;
}

export interface HouseBuffs {
  /** Extra moves added to every daily/endless stage. */
  extraSteps: number;
  /** Extra tactical tool uses per level. */
  extraTools: number;
  /** Percentage bonus applied to stage Power rewards. */
  powerPct: number;
  /** Extra shard on a first 3-star campaign clear. */
  shardOn3Star: boolean;
  /** Obstacles removed from generated run stages. */
  obstacleReduction: number;
  /** First tile rotation in every level costs 0 moves. */
  firstRotateFree: boolean;
  /** Extra gear shards awarded on completing Daily Stage 3. */
  dailyThirdOrderShard: number;
}

export interface CatHouseTechTreeBuffs extends HouseBuffs {
  /** Percentage weather resilience granted by Warm Floor Lamp. */
  weatherShieldPct: number;
}

export function computeTechTreeBuffs(house: readonly string[]): CatHouseTechTreeBuffs {
  const owned = new Set(house);
  let extraSteps = 0;
  let extraTools = 0;
  let powerPct = 0;
  let shardOn3Star = false;
  let obstacleReduction = 0;
  let weatherShieldPct = 0;
  let firstRotateFree = false;
  let dailyThirdOrderShard = 0;

  for (const node of CAT_HOUSE_TECH_TREE) {
    if (!owned.has(node.id)) continue;
    switch (node.stat) {
      case 'extraSteps': extraSteps += node.value; break;
      case 'extraTools': extraTools += node.value; break;
      case 'powerPct': powerPct += node.value; break;
      case 'shardOn3Star': shardOn3Star = shardOn3Star || node.value > 0; break;
      case 'obstacleReduction': obstacleReduction += node.value; break;
      case 'weatherShieldPct': weatherShieldPct += node.value; break;
      case 'firstRotateFree': firstRotateFree = firstRotateFree || node.value > 0; break;
      case 'dailyThirdOrderShard': dailyThirdOrderShard += node.value; break;
    }
  }

  return {
    extraSteps,
    extraTools,
    powerPct,
    shardOn3Star,
    obstacleReduction,
    weatherShieldPct,
    firstRotateFree,
    dailyThirdOrderShard,
  };
}

export function getCatHouseTechTree(house: readonly string[]): TechTreeNodeState[] {
  const owned = new Set(house);
  return CAT_HOUSE_TECH_TREE.map((node) => {
    const item = findTechNodeUnlockItem(node.id)!;
    const unlocked = owned.has(node.id);
    const prereqMet = node.prereqId === null || owned.has(node.prereqId);
    return {
      node,
      item,
      unlocked,
      prereqMet,
      available: !unlocked && prereqMet,
    };
  });
}

export interface TechTreeProgress {
  readonly unlockedIds: readonly string[];
  readonly unlockedCount: number;
  readonly totalCount: number;
  readonly completionRatio: number;
  readonly nextCoreNode: TechTreeNodeState | null;
  readonly buffs: CatHouseTechTreeBuffs;
  readonly nodes: TechTreeNodeState[];
}

export interface StageAttributeModifiers {
  readonly steps: number | null;
  readonly obstacles: number;
  readonly powerReward: number;
  readonly bonusShards: number;
  readonly extraTools: number;
  readonly weatherShieldPct: number;
}

export function getTechTreeProgress(house: readonly string[]): TechTreeProgress {
  const nodes = getCatHouseTechTree(house);
  const unlockedIds = nodes.filter((n) => n.unlocked).map((n) => n.node.id);
  const totalCount = nodes.length;
  const unlockedCount = unlockedIds.length;
  const nextCoreNode = nodes.find((n) => n.node.branch === 'core' && !n.unlocked) ?? null;
  return {
    unlockedIds,
    unlockedCount,
    totalCount,
    completionRatio: totalCount > 0 ? unlockedCount / totalCount : 0,
    nextCoreNode,
    buffs: computeTechTreeBuffs(house),
    nodes,
  };
}

export function canUnlockTechNode(house: readonly string[], id: string): boolean {
  const state = getCatHouseTechTree(house).find((n) => n.node.id === id);
  return Boolean(state && state.available);
}

/**
 * Attic furniture must change how the next level plays, not only how many
 * coins the idle vault produces. Keep the buffs small and readable.
 */
export function houseBuffs(house: readonly string[]): HouseBuffs {
  const buffs = computeTechTreeBuffs(house);
  return {
    extraSteps: buffs.extraSteps,
    extraTools: buffs.extraTools,
    powerPct: buffs.powerPct,
    shardOn3Star: buffs.shardOn3Star,
    obstacleReduction: buffs.obstacleReduction,
    firstRotateFree: buffs.firstRotateFree,
    dailyThirdOrderShard: buffs.dailyThirdOrderShard,
  };
}

export function applyHousePowerBonus(base: number, house: readonly string[]): number {
  const pct = computeTechTreeBuffs(house).powerPct;
  return Math.max(1, Math.round(base * (1 + pct / 100)));
}

export function computeStageModifiers(
  base: {
    steps: number | null;
    obstacles: number;
    powerReward: number;
    firstClear3Star?: boolean;
  },
  house: readonly string[],
): StageAttributeModifiers {
  const buffs = computeTechTreeBuffs(house);
  return {
    steps: base.steps === null ? null : Math.max(1, base.steps + buffs.extraSteps),
    obstacles: Math.max(0, base.obstacles - buffs.obstacleReduction),
    powerReward: base.powerReward > 0 ? applyHousePowerBonus(base.powerReward, house) : 0,
    bonusShards: base.firstClear3Star && buffs.shardOn3Star ? 1 : 0,
    extraTools: buffs.extraTools,
    weatherShieldPct: buffs.weatherShieldPct,
  };
}

export function nextCoreAtticItem(house: readonly string[]): HouseItem | null {
  for (const id of CORE_ATTIC_IDS) {
    if (!house.includes(id)) return HOUSE_ITEMS.find((item) => item.id === id) ?? null;
  }
  return null;
}

export function calculateCityElectrificationPct(
  clearedLevelsCount: number,
  house: readonly string[],
  dailyOrdersCount = 0,
): number {
  const effectiveCleared = Math.min(
    80,
    Math.max(0, clearedLevelsCount) + Math.min(16, Math.max(0, dailyOrdersCount) * 2),
  );
  const levelProgress = Math.min(70, (effectiveCleared / 80) * 70);
  const houseProgress = Math.min(30, (house.length / Math.max(1, CAT_HOUSE_TECH_TREE.length)) * 30);
  return Math.min(100, Math.round(levelProgress + houseProgress));
}

export type TownDistrictId = 'street' | 'campus' | 'station' | 'square';
export const TOWN_DISTRICTS: readonly TownDistrictId[] = ['street', 'campus', 'station', 'square'];

export interface TownRequest {
  readonly id: string;
  readonly district: TownDistrictId;
  readonly catEmoji: string;
  readonly resident: string;
  readonly title: string;
  readonly telegram: string;
  readonly thankYou: string;
}

export const TOWN_REQUEST_POOL: readonly TownRequest[] = [
  {
    id: 'cafe-neon',
    district: 'street',
    catEmoji: 'bowl',
    resident: '咖啡厅波斯猫',
    title: '修复招牌霓虹灯',
    telegram: '“咖啡刚烘好，招牌熄灯客人找不到门喵！”',
    thankYou: '“霓虹招牌重新亮起来了！留了一杯热拿铁给橘师傅～”',
  },
  {
    id: 'alley-lamp',
    district: 'street',
    catEmoji: 'lantern',
    resident: '街角小橘子',
    title: '点亮深夜小巷路灯',
    telegram: '“夜归的小猫怕黑，麻烦把拐角路灯接亮～”',
    thankYou: '“拐角路灯暖洋洋的，晚上巡逻再也不用眯眼找路啦！”',
  },
  {
    id: 'bakery-oven',
    district: 'street',
    catEmoji: 'bowl',
    resident: '面包坊三花猫',
    title: '抢修烤箱温控电路',
    telegram: '“黄油可颂快烤焦啦，急需稳定供电！”',
    thankYou: '“叮！刚出炉的酥脆可颂完美金黄，分你一半喵～”',
  },
  {
    id: 'bookshop-desk',
    district: 'campus',
    catEmoji: 'book',
    resident: '旧书店暹罗猫',
    title: '接通阅览室台灯',
    telegram: '“雨夜看画册太暗了，请帮我送一束暖光！”',
    thankYou: '“书桌台灯好柔和，今晚又能安静读完一整本电路图鉴了。”',
  },
  {
    id: 'station-signal',
    district: 'station',
    catEmoji: 'bridge',
    resident: '车站布偶猫',
    title: '修复月台到站信号灯',
    telegram: '“末班猫猫列车快进站了，信号灯闪烁不停！”',
    thankYou: '“绿灯准时亮起，末班列车平安进站！全车乘客向你敬礼～”',
  },
  {
    id: 'rooftop-stars',
    district: 'campus',
    catEmoji: 'sparkle',
    resident: '天台奶牛猫',
    title: '点亮天台星光灯串',
    telegram: '“今晚大家要在天台聚会，灯串就差这一条线！”',
    thankYou: '“整片天台像落满了星星！风一吹一闪一闪超梦幻～”',
  },
  {
    id: 'florist-warm',
    district: 'square',
    catEmoji: 'pinwheel',
    resident: '花房虎斑猫',
    title: '恢复温室补光电路',
    telegram: '“寒潮要来了，小花苗需要暖灯过夜喵～”',
    thankYou: '“温室温度回升啦，铃兰花苞舒展开来，送你一朵小花！”',
  },
  {
    id: 'oden-stall',
    district: 'station',
    catEmoji: 'bowl',
    resident: '夜宵摊狸花猫',
    title: '接通关东煮暖锅灯',
    telegram: '“汤底咕嘟响着呢，摊位灯泡突然罢工啦！”',
    thankYou: '“暖灯一开热气腾腾的，萝卜和鱼豆腐都替橘师傅留着呢！”',
  },
  {
    id: 'clock-tower',
    district: 'square',
    catEmoji: 'clock',
    resident: '钟楼长毛白猫',
    title: '校准街区报时钟楼',
    telegram: '“钟楼指针停在了八点半，全镇都在等报时！”',
    thankYou: '“当——清脆的报时钟声重新响彻小镇，太靠谱啦！”',
  },
] as const;

export function nextDayKey(dayKey: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayKey);
  if (!m) return '';
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1));
  const y = dt.getUTCFullYear();
  const mon = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${mon}-${d}`;
}

export function getDailyTownRequests(dayKey: string): readonly [TownRequest, TownRequest, TownRequest] {
  let hash = 2166136261;
  for (let i = 0; i < dayKey.length; i++) {
    hash ^= dayKey.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b) >>> 0;
  hash ^= hash >>> 13;

  const districts = [...TOWN_DISTRICTS];
  const d0 = districts.splice(hash % districts.length, 1)[0];
  const d1 = districts.splice(((hash >>> 4) + 1) % districts.length, 1)[0];
  const d2 = districts.splice(((hash >>> 9) + 1) % districts.length, 1)[0];
  const chosenDistricts = [d0, d1, d2] as const;

  const pickFromDistrict = (district: TownDistrictId, salt: number): TownRequest => {
    const bucket = TOWN_REQUEST_POOL.filter((entry) => entry.district === district);
    const mixed = Math.imul(hash ^ (salt * 0x9e3779b1), 0x45d9f3b) >>> 0;
    return bucket[(mixed >>> 3) % bucket.length] ?? TOWN_REQUEST_POOL[0];
  };

  return [
    pickFromDistrict(chosenDistricts[0], 1),
    pickFromDistrict(chosenDistricts[1], 2),
    pickFromDistrict(chosenDistricts[2], 3),
  ];
}

export function getTownRequestById(id: string): TownRequest | null {
  return TOWN_REQUEST_POOL.find((entry) => entry.id === id) ?? null;
}

export interface TownOrderSummary {
  readonly totalOrders: number;
  readonly uniqueResidents: number;
  readonly totalResidents: number;
  readonly countsByRequestId: Readonly<Record<string, number>>;
  readonly recentEntries: readonly TownOrderLogEntry[];
}

export function summarizeTownOrderLog(log: readonly TownOrderLogEntry[]): TownOrderSummary {
  const counts: Record<string, number> = {};
  for (const entry of log) {
    counts[entry.requestId] = (counts[entry.requestId] ?? 0) + 1;
  }
  const recentEntries = [...log].sort((a, b) => {
    if (a.day !== b.day) return a.day < b.day ? 1 : -1;
    return b.stage - a.stage;
  });
  return {
    totalOrders: log.length,
    uniqueResidents: Object.keys(counts).length,
    totalResidents: TOWN_REQUEST_POOL.length,
    countsByRequestId: counts,
    recentEntries,
  };
}


