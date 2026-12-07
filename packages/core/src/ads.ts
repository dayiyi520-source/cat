// Platform-neutral rewarded/interstitial ad policy.
// The platform adapter only knows *how* to show an ad; all pacing, caps and
// economy fallbacks live here so they can be unit-tested without WeChat.
export const AD_CONFIG = {
  /** Rewarded videos per local calendar day. */
  rewardedDailyCap: 8,
  /** Minimum gap between two rewarded videos. */
  rewardedCooldownMs: 30_000,
  /** Show an interstitial when entering every Nth level. */
  interstitialEveryLevels: 3,
  /** No interstitial during the first few levels. */
  interstitialMinLevel: 6,
  /** Minimum gap between two interstitials. */
  interstitialCooldownMs: 120_000,
  /** Hint reward per video; double/revive fallback costs. */
  hintAdReward: 1,
  doubleCoinCost: 25,
  reviveCoinCost: 25,
} as const;

export type AdPlacement =
  | 'hint'
  | 'daily-revive'
  | 'daily-steps'
  | 'endless-revive'
  | 'endless-reroll'
  | 'double'
  | 'tool-refill'
  | 'attic-double'
  | 'weekly-makeup'
  | 'daily-double';

export const AD_PLACEMENT_CAPS = {
  'daily-revive': 1,
  'daily-steps': 1,
  'tool-refill': 2,
  'attic-double': 3,
  'daily-double': 1,
} as const satisfies Partial<Record<AdPlacement, number>>;

export interface AdProgress {
  adDay: string;
  adRewarded: number;
  adRewardedAt: number;
  adInterstitialAt: number;
  adDailyRevive?: number;
  adDailySteps?: number;
  adToolRefill?: number;
  adAtticDouble?: number;
  adDailyDouble?: number;
}

export function placementUsed(progress: AdProgress, placement: AdPlacement): number {
  if (placement === 'daily-revive') return progress.adDailyRevive ?? 0;
  if (placement === 'daily-steps') return progress.adDailySteps ?? 0;
  if (placement === 'tool-refill') return progress.adToolRefill ?? 0;
  if (placement === 'attic-double') return progress.adAtticDouble ?? 0;
  if (placement === 'daily-double') return progress.adDailyDouble ?? 0;
  return 0;
}

export function placementReady(progress: AdProgress, placement: AdPlacement): boolean {
  const cap = (AD_PLACEMENT_CAPS as Record<string, number>)[placement];
  return cap === undefined || placementUsed(progress, placement) < cap;
}

export function markPlacement(progress: AdProgress, placement: AdPlacement): void {
  if (placement === 'daily-revive') progress.adDailyRevive = Math.min(1, (progress.adDailyRevive ?? 0) + 1);
  else if (placement === 'daily-steps') progress.adDailySteps = Math.min(1, (progress.adDailySteps ?? 0) + 1);
  else if (placement === 'tool-refill') progress.adToolRefill = Math.min(2, (progress.adToolRefill ?? 0) + 1);
  else if (placement === 'attic-double') progress.adAtticDouble = Math.min(3, (progress.adAtticDouble ?? 0) + 1);
  else if (placement === 'daily-double') progress.adDailyDouble = Math.min(1, (progress.adDailyDouble ?? 0) + 1);
}

export function refreshAdDay(progress: AdProgress, day: string): boolean {
  if (progress.adDay === day) return false;
  progress.adDay = day;
  progress.adRewarded = 0;
  progress.adDailyRevive = 0;
  progress.adDailySteps = 0;
  progress.adToolRefill = 0;
  progress.adAtticDouble = 0;
  progress.adDailyDouble = 0;
  return true;
}

export function rewardedReady(
  progress: AdProgress,
  nowMs: number,
  day: string,
  config: typeof AD_CONFIG = AD_CONFIG,
): boolean {
  const count = progress.adDay === day ? progress.adRewarded : 0;
  if (count >= config.rewardedDailyCap) return false;
  if (count > 0 && nowMs - progress.adRewardedAt < config.rewardedCooldownMs) return false;
  return true;
}

export function markRewarded(
  progress: AdProgress,
  nowMs: number,
  day: string,
  config: typeof AD_CONFIG = AD_CONFIG,
): void {
  if (progress.adDay !== day) {
    progress.adDay = day;
    progress.adRewarded = 0;
  }
  progress.adRewarded = Math.min(config.rewardedDailyCap, progress.adRewarded + 1);
  progress.adRewardedAt = Math.max(0, Math.round(nowMs));
}

export function interstitialDue(
  progress: AdProgress,
  nowMs: number,
  levelNumber: number,
  config: typeof AD_CONFIG = AD_CONFIG,
): boolean {
  if (levelNumber < config.interstitialMinLevel) return false;
  if (levelNumber % config.interstitialEveryLevels !== 0) return false;
  return nowMs - progress.adInterstitialAt >= config.interstitialCooldownMs;
}

export function markInterstitial(progress: AdProgress, nowMs: number): void {
  progress.adInterstitialAt = Math.max(0, Math.round(nowMs));
}
