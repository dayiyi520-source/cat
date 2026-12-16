import type { Progress, WeeklyLoopStats } from './save';
import type { TextKey } from './i18n';
import type { ToolKind } from './rules';

export type GoalMetric =
  | 'levelsCleared'
  | 'starsEarned'
  | 'threeStarLevels'
  | 'dailyStages'
  | 'bestEndless'
  | 'houseItems'
  | 'toolsUsed'
  | 'collectionCount';

export type WeeklyLoopMetric =
  | 'weeklyDailyStages'
  | 'weeklyEndlessStages'
  | 'weeklyArenaRuns'
  | 'weeklyTotalClears';

export interface GoalReward {
  power: number;
  shards?: number;
  tool?: ToolKind;
}

export interface GoalDef {
  readonly id: string;
  readonly titleKey: TextKey;
  readonly descKey: TextKey;
  readonly metric: GoalMetric;
  readonly target: number;
  readonly unlockDay?: number;
  readonly reward: GoalReward;
}

export interface WeeklyGoalDef {
  readonly id: string;
  readonly titleKey: TextKey;
  readonly descKey: TextKey;
  readonly metric: WeeklyLoopMetric;
  readonly target: number;
  readonly reward: GoalReward;
}

export const FIRST_WEEK_QUESTS: readonly GoalDef[] = [
  {
    id: 'q_first', titleKey: 'goalFirstTitle', descKey: 'goalFirstDesc',
    metric: 'levelsCleared', target: 3, unlockDay: 1, reward: { power: 30 },
  },
  {
    id: 'q_stars', titleKey: 'goalStarsTitle', descKey: 'goalStarsDesc',
    metric: 'starsEarned', target: 6, unlockDay: 2, reward: { power: 40, shards: 1 },
  },
  {
    id: 'q_three', titleKey: 'goalThreeTitle', descKey: 'goalThreeDesc',
    metric: 'threeStarLevels', target: 1, unlockDay: 3, reward: { power: 50, shards: 1 },
  },
  {
    id: 'q_daily', titleKey: 'goalDailyTitle', descKey: 'goalDailyDesc',
    metric: 'dailyStages', target: 3, unlockDay: 4, reward: { power: 40, shards: 1 },
  },
  {
    id: 'q_endless', titleKey: 'goalEndlessTitle', descKey: 'goalEndlessDesc',
    metric: 'bestEndless', target: 3, unlockDay: 5, reward: { power: 60, tool: 'drill' },
  },
  {
    id: 'q_attic', titleKey: 'goalAtticTitle', descKey: 'goalAtticDesc',
    metric: 'houseItems', target: 1, unlockDay: 6, reward: { power: 50, shards: 2 },
  },
  {
    id: 'q_tools', titleKey: 'goalToolsTitle', descKey: 'goalToolsDesc',
    metric: 'toolsUsed', target: 3, unlockDay: 7, reward: { power: 30, tool: 'wrench' },
  },
] as const;

export const WEEKLY_LOOP_GOALS: readonly WeeklyGoalDef[] = [
  {
    id: 'wl_daily', titleKey: 'wlDailyTitle', descKey: 'wlDailyDesc',
    metric: 'weeklyDailyStages', target: 6, reward: { power: 60, shards: 1 },
  },
  {
    id: 'wl_endless', titleKey: 'wlEndlessTitle', descKey: 'wlEndlessDesc',
    metric: 'weeklyEndlessStages', target: 5, reward: { power: 70, tool: 'wrench' },
  },
  {
    id: 'wl_arena', titleKey: 'wlArenaTitle', descKey: 'wlArenaDesc',
    metric: 'weeklyArenaRuns', target: 3, reward: { power: 80, shards: 2 },
  },
  {
    id: 'wl_total', titleKey: 'wlTotalTitle', descKey: 'wlTotalDesc',
    metric: 'weeklyTotalClears', target: 12, reward: { power: 100, shards: 2 },
  },
] as const;

export const ACHIEVEMENTS: readonly GoalDef[] = [
  {
    id: 'a_clear10', titleKey: 'achClear10Title', descKey: 'achClear10Desc',
    metric: 'levelsCleared', target: 10, reward: { power: 80 },
  },
  {
    id: 'a_clear30', titleKey: 'achClear30Title', descKey: 'achClear30Desc',
    metric: 'levelsCleared', target: 30, reward: { power: 150 },
  },
  {
    id: 'a_stars30', titleKey: 'achStars30Title', descKey: 'achStars30Desc',
    metric: 'starsEarned', target: 30, reward: { power: 120 },
  },
  {
    id: 'a_three10', titleKey: 'achThree10Title', descKey: 'achThree10Desc',
    metric: 'threeStarLevels', target: 10, reward: { power: 150 },
  },
  {
    id: 'a_daily10', titleKey: 'achDaily10Title', descKey: 'achDaily10Desc',
    metric: 'dailyStages', target: 10, reward: { power: 100, shards: 2 },
  },
  {
    id: 'a_endless10', titleKey: 'achEndless10Title', descKey: 'achEndless10Desc',
    metric: 'bestEndless', target: 10, reward: { power: 180 },
  },
  {
    id: 'a_attic3', titleKey: 'achAttic3Title', descKey: 'achAttic3Desc',
    metric: 'houseItems', target: 3, reward: { power: 120 },
  },
  {
    id: 'a_collect8', titleKey: 'achCollect8Title', descKey: 'achCollect8Desc',
    metric: 'collectionCount', target: 8, reward: { power: 200, shards: 2 },
  },
] as const;

export function metricValue(progress: Pick<Progress, 'stars' | 'totalDailyStages' | 'bestEndless' | 'house' | 'totalToolsUsed' | 'unlockedItems'>, metric: GoalMetric): number {
  switch (metric) {
    case 'levelsCleared': return progress.stars.filter((stars) => stars > 0).length;
    case 'starsEarned': return progress.stars.reduce((sum, stars) => sum + stars, 0);
    case 'threeStarLevels': return progress.stars.filter((stars) => stars === 3).length;
    case 'dailyStages': return progress.totalDailyStages;
    case 'bestEndless': return progress.bestEndless;
    case 'houseItems': return progress.house.length;
    case 'toolsUsed': return progress.totalToolsUsed;
    case 'collectionCount': return progress.unlockedItems.length;
    default: return 0;
  }
}

export function weeklyMetricValue(stats: WeeklyLoopStats, metric: WeeklyLoopMetric): number {
  switch (metric) {
    case 'weeklyDailyStages': return stats.dailyStages;
    case 'weeklyEndlessStages': return stats.endlessStages;
    case 'weeklyArenaRuns': return stats.arenaRuns;
    case 'weeklyTotalClears': return stats.totalClears;
    default: return 0;
  }
}

export interface GoalState {
  def: GoalDef;
  value: number;
  complete: boolean;
  claimed: boolean;
}

export interface WeeklyGoalState {
  def: WeeklyGoalDef;
  value: number;
  complete: boolean;
  claimed: boolean;
}

export function goalState(progress: Progress, def: GoalDef, claimedIds: readonly string[]): GoalState {
  const value = Math.min(def.target, Math.max(0, metricValue(progress, def.metric)));
  return {
    def,
    value,
    complete: value >= def.target,
    claimed: claimedIds.includes(def.id),
  };
}

export function weeklyGoalState(progress: Pick<Progress, 'weeklyLoopStats' | 'weeklyLoopClaimed'>, def: WeeklyGoalDef): WeeklyGoalState {
  const value = Math.min(def.target, Math.max(0, weeklyMetricValue(progress.weeklyLoopStats, def.metric)));
  return {
    def,
    value,
    complete: value >= def.target,
    claimed: progress.weeklyLoopClaimed.includes(def.id),
  };
}

export function claimableGoals(progress: Progress, weekDay = 7): boolean {
  return WEEKLY_LOOP_GOALS.some((def) => {
    const state = weeklyGoalState(progress, def);
    return state.complete && !state.claimed;
  }) || FIRST_WEEK_QUESTS.some((def) => {
    if ((def.unlockDay ?? 1) > weekDay) return false;
    const state = goalState(progress, def, progress.questClaimed);
    return state.complete && !state.claimed;
  }) || ACHIEVEMENTS.some((def) => {
    const state = goalState(progress, def, progress.achievementClaimed);
    return state.complete && !state.claimed;
  });
}

export interface CampaignMilestoneDef {
  readonly id: string;
  readonly targetLevels: number;
  readonly title: string;
  readonly cardTitle: string;
  readonly district: 'street' | 'campus' | 'station' | 'square';
  readonly residentId: string;
  readonly residentName: string;
  readonly quote: string;
  readonly unlockLabel: string;
}

export const CAMPAIGN_MILESTONES: readonly CampaignMilestoneDef[] = [
  {
    id: 'ms_05',
    targetLevels: 5,
    title: '巷口来电 · 工坊启封',
    cardTitle: '小巷第一束暖光',
    district: 'street',
    residentId: 'alley-lamp',
    residentName: '街角小橘子',
    quote: '“整条小巷终于亮起来啦！猫窝阁楼和小镇来电订单簿已经为你敞开大门喵～”',
    unlockLabel: '解锁：猫窝科技树 & 小镇来电',
  },
  {
    id: 'ms_10',
    targetLevels: 10,
    title: '街角咖啡香 · 开关初阶',
    cardTitle: '街角霓虹点亮明信片',
    district: 'street',
    residentId: 'cafe-neon',
    residentName: '咖啡厅波斯猫',
    quote: '“街角前十站全线通电！留好热拿铁啦，前面巷尾的拉闸开关也难不倒你～”',
    unlockLabel: '街角手绘阶段达成 · 开关谜题开启',
  },
  {
    id: 'ms_15',
    targetLevels: 15,
    title: '单向通行 · 巷尾巡检',
    cardTitle: '可颂出炉纪念明信片',
    district: 'street',
    residentId: 'bakery-oven',
    residentName: '面包坊三花猫',
    quote: '“叮！顺着流向稳定供电，黄油可颂香飘满街，街区总闸就在眼前啦！”',
    unlockLabel: '解锁「翡翠棱镜泡」灯效 · 冲刺总闸 L20',
  },
  {
    id: 'ms_20',
    targetLevels: 20,
    title: '街区总闸全亮',
    cardTitle: '小巷街区竣工纪念邮票',
    district: 'street',
    residentId: 'alley-lamp',
    residentName: '街角小橘子',
    quote: '“小巷街区 20 站全亮灯！自定义工坊已经开启，猫爪校园正等你大显身手！”',
    unlockLabel: '小巷全亮 · 解锁自定义工坊',
  },
  {
    id: 'ms_25',
    targetLevels: 25,
    title: '校园夜读护航',
    cardTitle: '阅览室台灯明信片',
    district: 'campus',
    residentId: 'bookshop-desk',
    residentName: '旧书店暹罗猫',
    quote: '“翻开电工道具箱真是太爽快啦！岩层、水坑和锁块都成了最趁手的解题机关～”',
    unlockLabel: '解锁「深海星灯泡」灯效 · 前方双色合流',
  },
  {
    id: 'ms_30',
    targetLevels: 30,
    title: '双色立交 · 校园焕新',
    cardTitle: '天台星光双色明信片',
    district: 'campus',
    residentId: 'rooftop-stars',
    residentName: '天台奶牛猫',
    quote: '“红蓝双色借着立交桥立体分层互不混接，今晚校园天台满眼都是闪烁的星星！”',
    unlockLabel: '校园手绘完结 · 双色电路精通',
  },
  {
    id: 'ms_40',
    targetLevels: 40,
    title: '猫爪校园全通',
    cardTitle: '猫爪校园毕业纪念卡',
    district: 'campus',
    residentId: 'rooftop-stars',
    residentName: '天台奶牛猫',
    quote: '“校园 40 站全部完工！海风车站的末班猫猫列车已经在鸣笛招手啦～”',
    unlockLabel: '解锁「樱落心霓虹」灯效 · 奔赴海风车站',
  },
  {
    id: 'ms_50',
    targetLevels: 50,
    title: '海风夜宵摊开张',
    cardTitle: '关东煮暖灯明信片',
    district: 'station',
    residentId: 'oden-stall',
    residentName: '夜宵摊狸花猫',
    quote: '“海风吹得暖融融的，海风车站的灯牌一盏盏亮起来，热汤留了一碗给橘师傅！”',
    unlockLabel: '海风车站半程竣工',
  },
  {
    id: 'ms_60',
    targetLevels: 60,
    title: '海风车站信号全绿',
    cardTitle: '猫猫列车准点纪念卡',
    district: 'station',
    residentId: 'station-signal',
    residentName: '车站布偶猫',
    quote: '“月台信号灯全绿放行！整座港湾车站灯火通明，最后一站就是钟楼广场！”',
    unlockLabel: '车站全亮 · 进军钟楼广场',
  },
  {
    id: 'ms_70',
    targetLevels: 70,
    title: '温室花房冬夜守望',
    cardTitle: '铃兰温室明信片',
    district: 'square',
    residentId: 'florist-warm',
    residentName: '花房虎斑猫',
    quote: '“花房暖灯亮得正好，铃兰全开！还差最后十站就能敲响钟楼广场的报时大钟啦！”',
    unlockLabel: '广场冲刺 · 距终章还差 10 关',
  },
  {
    id: 'ms_80',
    targetLevels: 80,
    title: '钟楼广场万家灯火',
    cardTitle: '猫咪镇全城亮灯金邮票',
    district: 'square',
    residentId: 'clock-tower',
    residentName: '钟楼长毛白猫',
    quote: '“当——八十站全城点亮！整座猫咪镇的霓虹、车站和钟楼都在为你闪烁欢呼！”',
    unlockLabel: '80 关全城光辉达成！',
  },
] as const;

export interface CampaignMilestoneProgress {
  currentCleared: number;
  prevTarget: number;
  nextTarget: number;
  nextMilestone: CampaignMilestoneDef | null;
  remaining: number;
  ratio: number;
  isComplete: boolean;
}

export function campaignClearedCount(stars: readonly number[]): number {
  return stars.filter((s) => s > 0).length;
}

export function unlockedCampaignMilestones(stars: readonly number[]): CampaignMilestoneDef[] {
  const cleared = campaignClearedCount(stars);
  return CAMPAIGN_MILESTONES.filter((m) => cleared >= m.targetLevels);
}

export function crossedCampaignMilestone(prevCleared: number, nextCleared: number): CampaignMilestoneDef | null {
  let crossed: CampaignMilestoneDef | null = null;
  for (const m of CAMPAIGN_MILESTONES) {
    if (prevCleared < m.targetLevels && nextCleared >= m.targetLevels) {
      crossed = m;
    }
  }
  return crossed;
}

export function campaignMilestoneProgress(stars: readonly number[]): CampaignMilestoneProgress {
  const currentCleared = campaignClearedCount(stars);
  let prevTarget = 0;
  for (const m of CAMPAIGN_MILESTONES) {
    if (currentCleared < m.targetLevels) {
      const span = Math.max(1, m.targetLevels - prevTarget);
      return {
        currentCleared,
        prevTarget,
        nextTarget: m.targetLevels,
        nextMilestone: m,
        remaining: m.targetLevels - currentCleared,
        ratio: Math.max(0, Math.min(1, (currentCleared - prevTarget) / span)),
        isComplete: false,
      };
    }
    prevTarget = m.targetLevels;
  }
  const last = CAMPAIGN_MILESTONES[CAMPAIGN_MILESTONES.length - 1];
  return {
    currentCleared,
    prevTarget: last.targetLevels,
    nextTarget: last.targetLevels,
    nextMilestone: null,
    remaining: 0,
    ratio: 1,
    isComplete: true,
  };
}

