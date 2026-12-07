// WeChat Mini Game adapter for the zero-DOM canvas client.
// Mirrors WebPlatformAdapter without touching document/window.
import type {
  CanvasMetrics, ChallengeSharePayload, LaunchChallengeQuery, PlatformAdapter, SoundName, TouchPoint,
} from '../PlatformAdapter';
import { LOGICAL_HEIGHT, LOGICAL_WIDTH, parseChallengeQuery } from '../PlatformAdapter';

declare const wx: any;

type Osc = { frequency: { setValueAtTime(v: number, t: number): void }; type: string; connect(n: any): void; start(t: number): void; stop(t: number): void; onended: (() => void) | null };
type Gain = { gain: { value: number; setValueAtTime(v: number, t: number): void; linearRampToValueAtTime(v: number, t: number): void; exponentialRampToValueAtTime(v: number, t: number): void; setTargetAtTime(v: number, t: number, c: number): void }; connect(n: any): void; disconnect(): void };
type WxAudio = { currentTime: number; destination: any; state?: string; createOscillator(): Osc; createGain(): Gain; resume?(): Promise<void> };

// Fill these after the mini-game opens 流量主 (WeChat ad console).
// Leaving them empty keeps every ad button on its Power fallback instead of
// showing a broken ad request.
export const REWARDED_AD_UNIT_ID = '';
export const INTERSTITIAL_AD_UNIT_ID = '';

const TONES: Record<SoundName, { f: number; d: number; delay?: number; type?: string; v?: number }[]> = {
  rotate: [{ f: 330, d: 0.045, type: 'triangle', v: 0.22 }, { f: 185, d: 0.055, delay: 0.018, type: 'triangle', v: 0.1 }],
  light: [{ f: 783.99, d: 0.18, v: 0.3 }, { f: 1046.5, d: 0.23, delay: 0.08, v: 0.32 }],
  select: [{ f: 523.25, d: 0.08, v: 0.2 }],
  complete: [{ f: 523.25, d: 0.4, v: 0.4 }, { f: 659.25, d: 0.4, delay: 0.11, v: 0.4 }, { f: 783.99, d: 0.4, delay: 0.22, v: 0.4 }, { f: 1046.5, d: 0.4, delay: 0.33, v: 0.4 }],
  hint: [{ f: 659.25, d: 0.18, v: 0.3 }, { f: 880, d: 0.25, delay: 0.1, v: 0.3 }],
  locked: [{ f: 180, d: 0.12, type: 'square', v: 0.18 }],
  drill: [{ f: 220, d: 0.09, type: 'sawtooth', v: 0.2 }],
  patch: [{ f: 300, d: 0.08, type: 'square', v: 0.18 }],
  wrench: [{ f: 420, d: 0.07, type: 'triangle', v: 0.2 }],
  revive: [{ f: 440, d: 0.2, v: 0.3 }, { f: 880, d: 0.3, delay: 0.12, v: 0.3 }],
  meow: [{ f: 700, d: 0.12, type: 'sine', v: 0.2 }, { f: 520, d: 0.18, delay: 0.1, v: 0.2 }],
  spark: [{ f: 660, d: 0.06, type: 'sine', v: 0.22 }, { f: 990, d: 0.09, delay: 0.03, type: 'triangle', v: 0.18 }],
  tick: [{ f: 880, d: 0.04, type: 'triangle', v: 0.14 }],
  celebrate: [
    { f: 261.63, d: 0.45, type: 'triangle', v: 0.22 },
    { f: 523.25, d: 0.24, delay: 0, type: 'triangle', v: 0.34 },
    { f: 659.25, d: 0.24, delay: 0.085, type: 'triangle', v: 0.34 },
    { f: 783.99, d: 0.24, delay: 0.17, type: 'triangle', v: 0.34 },
    { f: 1046.5, d: 0.32, delay: 0.255, type: 'sine', v: 0.36 },
    { f: 1318.51, d: 0.48, delay: 0.34, type: 'sine', v: 0.34 },
    { f: 1567.98, d: 0.34, delay: 0.42, type: 'sine', v: 0.24 },
  ],
};

export class WeChatAdapter implements PlatformAdapter {
  private canvas: any;
  private ctx: CanvasRenderingContext2D;
  private dpr = 2;
  private width = LOGICAL_WIDTH;
  private height = LOGICAL_HEIGHT;
  private safeTop = 34;
  /** CSS px per logical px, used to convert touch coordinates. */
  private scale = 1;
  private platform = '';
  private muted = false;
  private audio: WxAudio | null = null;
  private master: Gain | null = null;
  private bgmGain: Gain | null = null;
  private bgmTimer: ReturnType<typeof setInterval> | null = null;
  private bgmNextAt = 0;
  private rewardedAd: any = null;
  private interstitialAd: any = null;
  private rewardedBusy = false;
  private rewardedResolve: ((ok: boolean) => void) | null = null;
  private launchChallenge: LaunchChallengeQuery | null = null;

  constructor() {
    try {
      const launch = wx.getLaunchOptionsSync?.();
      this.launchChallenge = parseChallengeQuery(launch?.query);
    } catch {
      this.launchChallenge = null;
    }
    const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
    this.dpr = Math.min(3, Math.max(1, info.pixelRatio || 2));
    const screenW = info.windowWidth || LOGICAL_WIDTH;
    const screenH = info.windowHeight || LOGICAL_HEIGHT;
    // Design width stays 375; the logical height grows with the device so the
    // canvas always fills the screen (no letterboxing, no black band).
    const scale = screenW / LOGICAL_WIDTH;
    this.scale = scale;
    this.platform = info.platform || '';
    this.width = LOGICAL_WIDTH;
    this.height = screenH / scale;
    this.safeTop = 34;
    try {
      const capsule = wx.getMenuButtonBoundingClientRect?.();
      if (capsule?.bottom) this.safeTop = capsule.bottom / scale;
    } catch { /* capsule is optional */ }

    this.ensureAudio();
    try { wx.onHide?.(() => this.stopBgm()); } catch { /* optional */ }

    this.canvas = wx.createCanvas();
    this.canvas.width = screenW * this.dpr;
    this.canvas.height = screenH * this.dpr;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('wx canvas 2d context unavailable');
    this.ctx = ctx;
    this.ctx.scale(scale * this.dpr, scale * this.dpr);
  }

  getCanvas(): CanvasMetrics {
    return {
      canvas: this.canvas,
      ctx: this.ctx,
      width: this.width,
      height: this.height,
      dpr: this.dpr,
      safeTop: this.safeTop,
    };
  }

  private toLogical(x: number, y: number): TouchPoint {
    // Touch events are reported in CSS pixels of the full screen, while every
    // drawing call is made in the 375-wide logical space (ctx is scaled by
    // scale * dpr). Dividing by scale keeps hit regions aligned on phones that
    // are not exactly 375pt wide.
    const safeScale = this.scale > 0 ? this.scale : 1;
    return { x: x / safeScale, y: y / safeScale };
  }

  onTouchStart(handler: (pt: TouchPoint) => void): () => void {
    const cb = (e: any) => {
      // First touch is also the WeChat audio-unlock gesture.
      this.ensureAudio();
      this.startBgm();
      handler(this.toLogical(e.touches[0].clientX, e.touches[0].clientY));
    };
    wx.onTouchStart(cb);
    return () => wx.offTouchStart?.(cb);
  }

  onTouchMove(handler: (pt: TouchPoint) => void): () => void {
    const cb = (e: any) => handler(this.toLogical(e.touches[0].clientX, e.touches[0].clientY));
    wx.onTouchMove(cb);
    return () => wx.offTouchMove?.(cb);
  }

  onTouchEnd(handler: (pt: TouchPoint) => void): () => void {
    const cb = (e: any) => {
      const t = e.changedTouches?.[0] ?? e.touches?.[0];
      if (t) handler(this.toLogical(t.clientX, t.clientY));
    };
    wx.onTouchEnd(cb);
    return () => wx.offTouchEnd?.(cb);
  }

  onScroll(_handler: (deltaY: number, pt: TouchPoint) => void): () => void {
    return () => undefined;
  }

  onKeyDown(_handler: (key: string) => void): () => void {
    return () => undefined;
  }

  saveData(key: string, value: string): boolean {
    try { wx.setStorageSync(key, value); return true; } catch { return false; }
  }

  loadData(key: string): string | null {
    try {
      const value = wx.getStorageSync(key);
      return typeof value === 'string' && value.length > 0 ? value : null;
    } catch { return null; }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master) this.master.gain.value = muted ? 0 : 0.18;
    if (muted) this.stopBgm();
    else this.startBgm();
  }

  private ensureAudio(): void {
    if (this.audio || !wx.createWebAudioContext) return;
    try {
      this.audio = wx.createWebAudioContext();
      this.master = this.audio!.createGain();
      this.master.gain.value = this.muted ? 0 : 0.18;
      this.master.connect(this.audio!.destination);
      this.bgmGain = this.audio!.createGain();
      this.bgmGain.gain.value = 0.42;
      this.bgmGain.connect(this.master);
    } catch {
      this.audio = null;
      this.master = null;
      this.bgmGain = null;
    }
  }

  private startBgm(): void {
    if (this.muted || this.bgmTimer) return;
    this.ensureAudio();
    const audio = this.audio;
    if (!audio || !this.bgmGain) return;
    if (audio.state === 'suspended') void audio.resume?.().catch(() => undefined);
    this.bgmNextAt = audio.currentTime + 0.08;
    this.bgmTimer = setInterval(() => this.pumpBgm(), 500);
    this.pumpBgm();
  }

  private stopBgm(): void {
    if (this.bgmTimer !== null) {
      clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
  }

  private pumpBgm(): void {
    const audio = this.audio;
    if (!audio || !this.bgmGain || this.muted) return;
    const now = audio.currentTime;
    if (this.bgmNextAt < now) this.bgmNextAt = now + 0.05;
    while (this.bgmNextAt < now + 1.2) {
      this.scheduleBgmLoop(this.bgmNextAt);
      this.bgmNextAt += 8; // 16 half-beats at 120 BPM
    }
  }

  private scheduleBgmLoop(startTime: number): void {
    const beat = 0.5;
    const lead: [number, number][] = [
      [523.25, 0], [659.25, 1], [783.99, 2], [659.25, 3],
      [698.46, 4], [880.00, 5], [1046.50, 6], [880.00, 7],
      [783.99, 8], [987.77, 9], [1174.66, 10], [987.77, 11],
      [659.25, 12], [783.99, 13], [987.77, 14], [1046.50, 15],
    ];
    const bass: [number, number][] = [
      [130.81, 0], [174.61, 4], [110.00, 8], [98.00, 12],
    ];
    for (const [freq, offset] of lead) {
      this.scheduleBgmTone(freq, startTime + offset * beat, 0.32, 'triangle', 0.08);
    }
    for (const [freq, offset] of bass) {
      this.scheduleBgmTone(freq, startTime + offset * beat, 0.85, 'sine', 0.11);
    }
  }

  private scheduleBgmTone(freq: number, at: number, duration: number, type: string, volume: number): void {
    const audio = this.audio;
    const bus = this.bgmGain;
    if (!audio || !bus) return;
    try {
      const osc = audio.createOscillator();
      const env = audio.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, at);
      env.gain.setValueAtTime(0, at);
      env.gain.linearRampToValueAtTime(volume, at + 0.04);
      env.gain.exponentialRampToValueAtTime(0.001, at + duration);
      osc.connect(env);
      env.connect(bus);
      osc.start(at);
      osc.stop(at + duration + 0.02);
      osc.onended = () => env.disconnect();
    } catch { /* optional */ }
  }

  playSound(name: SoundName): void {
    if (this.muted) return;
    if (name === 'locked' && wx.vibrateShort) {
      try { wx.vibrateShort({ type: 'light' }); } catch { /* optional */ }
    }
    this.ensureAudio();
    const audio = this.audio;
    if (!audio || !this.master) return;
    if (audio.state === 'suspended') void audio.resume?.().catch(() => undefined);
    for (const tone of TONES[name] ?? []) {
      const now = audio.currentTime + (tone.delay ?? 0);
      const osc = audio.createOscillator();
      const env = audio.createGain();
      osc.type = tone.type ?? 'sine';
      osc.frequency.setValueAtTime(tone.f, now);
      env.gain.setValueAtTime(0, now);
      env.gain.linearRampToValueAtTime(tone.v ?? 0.3, now + 0.006);
      env.gain.exponentialRampToValueAtTime(0.001, now + tone.d);
      osc.connect(env);
      env.connect(this.master);
      osc.start(now);
      osc.stop(now + tone.d + 0.01);
      osc.onended = () => env.disconnect();
    }
  }

  vibrateLight(): void {
    if (wx.vibrateShort) {
      try { wx.vibrateShort({ type: 'light' }); } catch { /* optional */ }
    }
  }

  requestFrame(callback: (timeMs: number) => void): number {
    return requestAnimationFrame(callback);
  }

  loadImage(url: string): Promise<CanvasImageSource> {
    return new Promise((resolve, reject) => {
      const img = wx.createImage();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`wx image failed: ${url}`));
      img.src = url.replace(/^\.\//, '');
    });
  }

  createOffscreenCanvas(width: number, height: number): { canvas: CanvasImageSource; ctx: CanvasRenderingContext2D } | null {
    try {
      const canvas = wx.createOffscreenCanvas({ type: '2d', width, height });
      const ctx = canvas.getContext('2d');
      return ctx ? { canvas, ctx } : null;
    } catch { return null; }
  }

  now(): number { return Date.now(); }

  getDayKey(): string {
    const d = new Date();
    const pad = (v: number) => String(v).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  setTitle(_title: string): void { /* no DOM title in wx */ }
  setCursor(_cursor: 'default' | 'pointer'): void { /* no cursor */ }

  track(event: string, data: Record<string, string | number | boolean> = {}): void {
    const payload: Record<string, string | number> = {};
    for (const [key, value] of Object.entries(data)) {
      if (typeof value === 'boolean') payload[key] = value ? 1 : 0;
      else if (typeof value === 'string') payload[key] = value.slice(0, 60);
      else if (Number.isFinite(value)) payload[key] = Math.round(value * 100) / 100;
    }
    try {
      wx.reportEvent?.(event, payload);
    } catch { /* custom analysis may not be configured yet */ }
    if (this.platform === 'devtools') {
      console.log('[analytics]', event, payload);
    }
  }

  rewardedAvailable(): boolean {
    return Boolean(REWARDED_AD_UNIT_ID) && typeof wx.createRewardedVideoAd === 'function';
  }

  async showRewardedAd(): Promise<boolean> {
    if (!this.rewardedAvailable() || this.rewardedBusy) return false;
    return new Promise<boolean>((resolve) => {
      this.rewardedBusy = true;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const finish = (ok: boolean) => {
        if (!this.rewardedBusy) return;
        this.rewardedBusy = false;
        this.rewardedResolve = null;
        if (timer !== null) clearTimeout(timer);
        resolve(ok);
      };
      this.rewardedResolve = finish;
      timer = setTimeout(() => finish(false), 90_000);

      if (!this.rewardedAd) {
        try {
          this.rewardedAd = wx.createRewardedVideoAd({ adUnitId: REWARDED_AD_UNIT_ID });
          this.rewardedAd.onClose?.((res: { isEnded?: boolean } | undefined) => {
            finish(res?.isEnded !== false);
          });
          this.rewardedAd.onError?.(() => finish(false));
        } catch {
          finish(false);
          return;
        }
      }

      const show = async () => {
        try {
          await this.rewardedAd.show();
        } catch {
          try {
            await this.rewardedAd.load();
            await this.rewardedAd.show();
          } catch {
            finish(false);
          }
        }
      };
      void show();
    });
  }

  showInterstitial(): void {
    if (!INTERSTITIAL_AD_UNIT_ID || typeof wx.createInterstitialAd !== 'function') return;
    try {
      if (!this.interstitialAd) {
        this.interstitialAd = wx.createInterstitialAd({ adUnitId: INTERSTITIAL_AD_UNIT_ID });
        this.interstitialAd.onError?.(() => undefined);
      }
      const shown = this.interstitialAd.show?.();
      if (shown && typeof shown.catch === 'function') shown.catch(() => undefined);
    } catch { /* no inventory, skip */ }
  }

  onShow(handler: () => void): () => void {
    const cb = (res?: { query?: Record<string, unknown> }) => {
      const parsed = parseChallengeQuery(res?.query);
      if (parsed) {
        this.launchChallenge = parsed;
      }
      handler();
      if (this.audio?.state === 'running') this.startBgm();
    };
    try {
      wx.onShow?.(cb);
    } catch { /* optional */ }
    return () => { try { wx.offShow?.(cb); } catch { /* optional */ } };
  }

  getLaunchChallenge(): LaunchChallengeQuery | null {
    if (this.launchChallenge) return this.launchChallenge;
    try {
      const enter = wx.getEnterOptionsSync?.();
      const parsedEnter = parseChallengeQuery(enter?.query);
      if (parsedEnter) {
        this.launchChallenge = parsedEnter;
        return parsedEnter;
      }
      const launch = wx.getLaunchOptionsSync?.();
      const parsedLaunch = parseChallengeQuery(launch?.query);
      if (parsedLaunch) {
        this.launchChallenge = parsedLaunch;
        return parsedLaunch;
      }
    } catch { /* optional */ }
    return null;
  }

  async shareChallenge(payload: ChallengeSharePayload): Promise<boolean> {
    if (typeof wx.shareAppMessage !== 'function') return false;
    try {
      const secText = (Math.round(payload.seconds * 10) / 10).toFixed(1);
      const query = `seed=${Math.trunc(payload.seed)}&score=${secText}&moves=${Math.max(0, Math.round(payload.moves))}`;
      wx.shareAppMessage({
        title: `我在 ${secText} 秒点亮了全城，来挑战同一条电路！`,
        query,
      });
      return true;
    } catch {
      return false;
    }
  }

  async shareScoreCard(
    title: string,
    draw: (ctx: CanvasRenderingContext2D, width: number, height: number) => void,
  ): Promise<boolean> {
    if (typeof wx.canvasToTempFilePath !== 'function' || typeof wx.shareAppMessage !== 'function') return false;
    const width = 640;
    const height = 512;
    try {
      const canvas = wx.createOffscreenCanvas
        ? wx.createOffscreenCanvas({ type: '2d', width, height })
        : null;
      const ctx = canvas?.getContext?.('2d');
      if (!canvas || !ctx) return false;
      draw(ctx, width, height);
      const temp = await new Promise<{ tempFilePath: string }>((resolve, reject) => {
        wx.canvasToTempFilePath({
          canvas,
          x: 0,
          y: 0,
          width,
          height,
          destWidth: width,
          destHeight: height,
          success: resolve,
          fail: reject,
        });
      });
      wx.shareAppMessage({ title, imageUrl: temp.tempFilePath });
      return true;
    } catch {
      return false;
    }
  }
}
