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
