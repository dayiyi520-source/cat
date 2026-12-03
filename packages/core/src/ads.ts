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
  /** Fallback prices when an ad is unavailable / capped. */
  hintCoinCost: 50,
  hintAdReward: 2,
  doubleCoinCost: 25,
  reviveCoinCost: 25,
} as const;

export interface AdProgress {
  adDay: string;
  adRewarded: number;
  adRewardedAt: number;
  adInterstitialAt: number;
}

export function refreshAdDay(progress: AdProgress, day: string): boolean {
  if (progress.adDay === day) return false;
  progress.adDay = day;
  progress.adRewarded = 0;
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
