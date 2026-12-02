// Reward-video-first ad layer. No banner: the board is the whole screen and a
// banner would cover the puzzle.
export type AdReason = 'hint' | 'double-coins' | 'revive' | 'reshuffle';

export interface AdService {
  readonly available: boolean;
  readonly label: string;
  isReady(reason: AdReason): boolean;
  showRewarded(reason: AdReason): Promise<boolean>;
  maybeInterstitial(completedLevels: number): void;
}

type MiniAd = {
  load?(): Promise<void>;
  show(): Promise<void>;
  onClose?(callback: (result?: { isEnded?: boolean }) => void): void;
  onError?(callback: (error: unknown) => void): void;
  destroy?(): void;
};

type MiniApi = {
  createRewardedVideoAd?(options: { adUnitId: string }): MiniAd;
  createInterstitialAd?(options: { adUnitId: string }): MiniAd;
};

// Fill these in after the 流量主 account is approved (微信 → 流量主 → 广告位管理).
export const AD_UNITS = {
  rewarded: '',
  interstitial: '',
};

function mini(): MiniApi | undefined {
  return (globalThis as unknown as { wx?: MiniApi; tt?: MiniApi }).wx;
}

const INTERSTITIAL_EVERY = 3;
const INTERSTITIAL_COOLDOWN_MS = 120_000;
const INTERSTITIAL_MIN_LEVEL = 3;

class WechatAds implements AdService {
  readonly available = true;
  readonly label = 'wechat';
  private rewarded: MiniAd | null = null;
  private ready = false;
  private lastInterstitial = 0;

  constructor(private api: MiniApi) {
    if (!AD_UNITS.rewarded || !api.createRewardedVideoAd) return;
    try {
      this.rewarded = api.createRewardedVideoAd({ adUnitId: AD_UNITS.rewarded });
      this.rewarded.load?.().then(() => { this.ready = true; }).catch(() => { this.ready = false; });
      this.rewarded.onError?.(() => { this.ready = false; });
    } catch { this.rewarded = null; }
  }

  isReady(): boolean {
    return this.ready;
  }

  async showRewarded(): Promise<boolean> {
    if (!this.rewarded) return false;
    try {
      await this.rewarded.load?.();
      return await new Promise<boolean>((resolve) => {
        let settled = false;
        const done = (value: boolean): void => { if (!settled) { settled = true; resolve(value); } };
        this.rewarded!.onClose?.((result) => done(result?.isEnded !== false));
        this.rewarded!.onError?.(() => done(false));
        this.rewarded!.show().catch(() => done(false));
        setTimeout(() => done(false), 90_000);
      });
    } catch {
      return false;
    }
  }

  maybeInterstitial(completedLevels: number): void {
    if (!AD_UNITS.interstitial || !this.api.createInterstitialAd) return;
    if (completedLevels < INTERSTITIAL_MIN_LEVEL || completedLevels % INTERSTITIAL_EVERY !== 0) return;
    const now = Date.now();
    if (now - this.lastInterstitial < INTERSTITIAL_COOLDOWN_MS) return;
    this.lastInterstitial = now;
    try {
      const ad = this.api.createInterstitialAd({ adUnitId: AD_UNITS.interstitial });
      ad.onError?.(() => undefined);
      ad.show().catch(() => undefined);
    } catch { /* ignore */ }
  }
}

// Preview / web fallback: grants rewards instantly so the flow can be tested.
class PreviewAds implements AdService {
  readonly available = true;
  readonly label = 'preview';
  isReady(): boolean { return true; }
  async showRewarded(): Promise<boolean> {
    await new Promise((resolve) => setTimeout(resolve, 250));
    return true;
  }
  maybeInterstitial(completedLevels: number): void {
    console.log(`[ads] interstitial skipped in preview (level ${completedLevels})`);
  }
}

class UnavailableAds implements AdService {
  readonly available = false;
  readonly label = 'unconfigured';
  isReady(): boolean { return false; }
  async showRewarded(): Promise<boolean> { return false; }
  maybeInterstitial(): void { return undefined; }
}

export function createAdService(): AdService {
  const api = mini();
  if (api) return AD_UNITS.rewarded && api.createRewardedVideoAd ? new WechatAds(api) : new UnavailableAds();
  return new PreviewAds();
}
