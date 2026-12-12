// WeChat Mini Game adapter for the zero-DOM canvas client.
// Mirrors WebPlatformAdapter without touching document/window.
import type {
  CanvasMetrics, ChallengeSharePayload, CustomLevelSharePayload, LaunchChallengeQuery, PlatformAdapter, SoundName, TouchPoint,
} from '../PlatformAdapter';
import { LOGICAL_HEIGHT, LOGICAL_WIDTH, parseChallengeQuery, parseCustomLaunchQuery } from '../PlatformAdapter';

declare const wx: any;

type Osc = {
  frequency: {
    setValueAtTime(v: number, t: number): void;
    exponentialRampToValueAtTime?(v: number, t: number): void;
  };
  type: string;
  connect(n: any): void;
  start(t: number): void;
  stop(t: number): void;
  onended: (() => void) | null;
};
type Gain = {
  gain: {
    value: number;
    setValueAtTime(v: number, t: number): void;
    linearRampToValueAtTime(v: number, t: number): void;
    exponentialRampToValueAtTime(v: number, t: number): void;
    setTargetAtTime(v: number, t: number, c: number): void;
  };
  connect(n: any): void;
  disconnect(): void;
};
type WxAudio = {
  currentTime: number;
  destination: any;
  state?: string;
  createOscillator(): Osc;
  createGain(): Gain;
  createBiquadFilter?(): { type: string; frequency: { value: number }; Q: { value: number }; connect(n: any): void };
  resume?(): Promise<void>;
};

// Fill this after the mini-game opens 流量主 (WeChat ad console).
// Leaving it empty hides ad-only bonus buttons instead of showing a broken ad request.
export const REWARDED_AD_UNIT_ID = '';

type ToneSpec = { f: number; fEnd?: number; d: number; delay?: number; type?: string; v?: number };

const TONES: Record<SoundName, ToneSpec[]> = {
  rotate: [
    { f: 1600, d: 0.015, type: 'sine', v: 0.12 },
    { f: 320, fEnd: 130, d: 0.048, delay: 0.002, type: 'triangle', v: 0.24 },
    { f: 175, d: 0.04, delay: 0.014, type: 'sine', v: 0.12 },
  ],
  connect: [
    { f: 540, d: 0.032, type: 'triangle', v: 0.18 },
    { f: 145, fEnd: 290, d: 0.135, delay: 0.01, type: 'triangle', v: 0.2 },
    { f: 1320, fEnd: 1980, d: 0.095, delay: 0.016, type: 'sine', v: 0.15 },
    { f: 2637, d: 0.075, delay: 0.036, type: 'sine', v: 0.09 },
  ],
  light: [
    { f: 220, fEnd: 440, d: 0.11, type: 'triangle', v: 0.16 },
    { f: 783.99, d: 0.24, delay: 0.02, type: 'sine', v: 0.27 },
    { f: 1174.66, d: 0.28, delay: 0.06, type: 'sine', v: 0.22 },
    { f: 1567.98, d: 0.34, delay: 0.1, type: 'sine', v: 0.18 },
  ],
  select: [
    { f: 587.33, d: 0.065, v: 0.18 },
    { f: 880, d: 0.05, delay: 0.018, v: 0.09 },
  ],
  complete: [
    { f: 130.81, fEnd: 261.63, d: 0.18, type: 'triangle', v: 0.22 },
    { f: 523.25, d: 0.32, delay: 0, type: 'triangle', v: 0.32 },
    { f: 659.25, d: 0.32, delay: 0.095, type: 'triangle', v: 0.32 },
    { f: 783.99, d: 0.32, delay: 0.19, type: 'triangle', v: 0.32 },
    { f: 987.77, d: 0.34, delay: 0.285, type: 'sine', v: 0.3 },
    { f: 1046.5, d: 0.5, delay: 0.38, type: 'sine', v: 0.32 },
  ],
  hint: [{ f: 659.25, d: 0.18, v: 0.3 }, { f: 880, d: 0.25, delay: 0.1, v: 0.28 }],
  locked: [{ f: 165, d: 0.07, type: 'square', v: 0.15 }, { f: 115, d: 0.09, delay: 0.05, type: 'square', v: 0.13 }],
  drill: [{ f: 220, d: 0.09, type: 'sawtooth', v: 0.2 }, { f: 150, d: 0.08, delay: 0.05, type: 'triangle', v: 0.18 }],
  patch: [{ f: 260, d: 0.08, type: 'triangle', v: 0.22 }, { f: 392, d: 0.12, delay: 0.06, type: 'sine', v: 0.22 }],
  wrench: [{ f: 560, d: 0.05, type: 'triangle', v: 0.18 }, { f: 780, d: 0.08, delay: 0.045, type: 'triangle', v: 0.22 }],
  revive: [{ f: 440, d: 0.2, v: 0.28 }, { f: 880, d: 0.3, delay: 0.12, v: 0.28 }],
  meow: [{ f: 540, fEnd: 820, d: 0.12, type: 'triangle', v: 0.22 }, { f: 520, d: 0.18, delay: 0.1, v: 0.2 }],
  spark: [
    { f: 780, fEnd: 1480, d: 0.075, type: 'sine', v: 0.2 },
    { f: 1975.53, d: 0.085, delay: 0.025, type: 'sine', v: 0.14 },
  ],
  tick: [{ f: 880, d: 0.04, type: 'triangle', v: 0.14 }],
  celebrate: [
    { f: 261.63, d: 0.45, type: 'triangle', v: 0.22 },
    { f: 523.25, d: 0.24, delay: 0, type: 'triangle', v: 0.32 },
    { f: 659.25, d: 0.24, delay: 0.085, type: 'triangle', v: 0.32 },
    { f: 783.99, d: 0.24, delay: 0.17, type: 'triangle', v: 0.32 },
    { f: 1046.5, d: 0.32, delay: 0.255, type: 'sine', v: 0.34 },
    { f: 1318.51, d: 0.48, delay: 0.34, type: 'sine', v: 0.32 },
    { f: 1567.98, d: 0.34, delay: 0.42, type: 'sine', v: 0.22 },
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
  private rewardedBusy = false;
  private rewardedResolve: ((ok: boolean) => void) | null = null;
  private launchChallenge: LaunchChallengeQuery | null = null;
  private launchCustomCode: string | null = null;

  constructor() {
    try {
      const launch = wx.getLaunchOptionsSync?.();
      this.launchChallenge = parseChallengeQuery(launch?.query);
      this.launchCustomCode = parseCustomLaunchQuery(launch?.query);
    } catch {
      this.launchChallenge = null;
      this.launchCustomCode = null;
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
    if (this.master) {
      if (this.audio && typeof this.master.gain.setTargetAtTime === 'function') {
        this.master.gain.setTargetAtTime(muted ? 0 : 0.22, this.audio.currentTime, 0.015);
      } else {
        this.master.gain.value = muted ? 0 : 0.22;
      }
    }
    if (muted) {
      this.stopBgm();
    } else {
      this.startBgm();
    }
  }

  private ensureAudio(): void {
    if (this.audio || !wx.createWebAudioContext) return;
    try {
      this.audio = wx.createWebAudioContext();
      this.master = this.audio!.createGain();
      this.master.gain.value = this.muted ? 0 : 0.22;
      this.master.connect(this.audio!.destination);
      this.bgmGain = this.audio!.createGain();
      this.bgmGain.gain.value = 0.4;
      if (typeof this.audio!.createBiquadFilter === 'function') {
        const filter = this.audio!.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 1900;
        filter.Q.value = 0.65;
        this.bgmGain.connect(filter);
        filter.connect(this.master);
      } else {
        this.bgmGain.connect(this.master);
      }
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
    this.bgmNextAt = 0;
  }

  private pumpBgm(): void {
    const audio = this.audio;
    if (!audio || !this.bgmGain || this.muted) return;
    const now = audio.currentTime;
    if (this.bgmNextAt < now) this.bgmNextAt = now + 0.06;
    const loopDuration = 16 * (60 / 72);
    while (this.bgmNextAt < now + 1.2) {
      this.scheduleBgmLoop(this.bgmNextAt);
      this.bgmNextAt += loopDuration;
    }
  }

  private scheduleBgmLoop(startTime: number): void {
    const beat = 60 / 72;
    const G2 = 98.00, A2 = 110.00;
    const C3 = 130.81, D3 = 146.83, E3 = 164.81, F3 = 174.61, G3 = 196.00, A3 = 220.00, B3 = 246.94;
    const C4 = 261.63, D4 = 293.66, E4 = 329.63, F4 = 349.23, G4 = 392.00, A4 = 440.00, B4 = 493.88;
    const C5 = 523.25, D5 = 587.33, E5 = 659.25, G5 = 783.99, A5 = 880.00, B5 = 987.77;
    const C6 = 1046.50, D6 = 1174.66;

    const pads: [number, number, number, number, number][] = [
      [F3, C4, 0.0, 2.1, 0.085],
      [F3, C4, 2.0, 2.1, 0.072],
      [G3, D4, 4.0, 2.1, 0.082],
      [G3, D4, 6.0, 2.1, 0.072],
      [E3, B3, 8.0, 2.1, 0.08],
      [A2, E3, 10.0, 2.1, 0.082],
      [D3, A3, 12.0, 2.0, 0.078],
      [G2, D3, 14.0, 1.05, 0.072],
      [C3, G3, 15.0, 1.45, 0.082],
    ];
    for (const [root, fifth, offset, beats, vol] of pads) {
      const dur = beats * beat;
      const at = startTime + offset * beat;
      this.scheduleBgmTone(root, at, dur, 'sine', vol, Math.min(0.32, dur * 0.28));
      this.scheduleBgmTone(fifth, at, dur, 'sine', vol * 0.52, Math.min(0.32, dur * 0.28));
    }

    const felt: [number, number, number, number][] = [
      [A4, 0.0, 1.8, 0.11], [C5, 0.5, 1.5, 0.10], [E5, 1.0, 1.7, 0.115], [G5, 1.5, 1.3, 0.095],
      [E5, 2.0, 1.8, 0.11], [C5, 2.75, 1.3, 0.095], [A4, 3.5, 1.2, 0.085],
      [B4, 4.0, 1.8, 0.11], [D5, 4.5, 1.5, 0.10], [E5, 5.0, 1.7, 0.115], [A5, 5.5, 1.4, 0.10],
      [G5, 6.0, 2.0, 0.115], [D5, 7.0, 1.3, 0.095], [E5, 7.5, 1.1, 0.085],
      [G4, 8.0, 1.7, 0.105], [B4, 8.5, 1.5, 0.10], [D5, 9.0, 1.7, 0.115], [G5, 9.5, 1.3, 0.095],
      [C5, 10.0, 1.8, 0.115], [E5, 10.5, 1.4, 0.10], [B4, 11.25, 1.2, 0.09],
      [F4, 12.0, 1.6, 0.105], [A4, 12.5, 1.4, 0.10], [C5, 13.0, 1.5, 0.11], [E5, 13.5, 1.2, 0.095],
      [D5, 14.0, 1.2, 0.10], [C5, 14.75, 1.7, 0.12],
    ];
    for (const [freq, offset, durBeats, vol] of felt) {
      this.scheduleBgmTone(freq, startTime + offset * beat, durBeats * beat, 'sine', vol, 0.024);
    }

    const sparkles: [number, number, number][] = [
      [A5, 3.25, 0.045], [D6, 6.75, 0.04], [B5, 11.0, 0.045], [C6, 15.5, 0.048],
    ];
    for (const [freq, offset, vol] of sparkles) {
      this.scheduleBgmTone(freq, startTime + offset * beat, 0.72, 'sine', vol, 0.012);
    }
  }

  private scheduleBgmTone(freq: number, at: number, duration: number, type: string, volume: number, attack = 0.03): void {
    const audio = this.audio;
    const bus = this.bgmGain;
    if (!audio || !bus) return;
    try {
      const osc = audio.createOscillator();
      const env = audio.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, at);
      env.gain.setValueAtTime(0, at);
      env.gain.linearRampToValueAtTime(volume, at + attack);
      env.gain.exponentialRampToValueAtTime(0.001, at + duration);
      osc.connect(env);
      env.connect(bus);
      osc.start(at);
      osc.stop(at + duration + 0.02);
      osc.onended = () => env.disconnect();
    } catch { /* optional */ }
  }

  playSound(name: SoundName, pitchScale = 1): void {
    if (this.muted) return;
    if (name === 'locked' && wx.vibrateShort) {
      try { wx.vibrateShort({ type: 'light' }); } catch { /* optional */ }
    }
    this.ensureAudio();
    const audio = this.audio;
    if (!audio || !this.master) return;
    if (audio.state === 'suspended') void audio.resume?.().catch(() => undefined);
    const scale = name === 'light'
      ? Math.max(0.5, Math.min(2.2, Number.isFinite(pitchScale) ? pitchScale : 1))
      : 1;
    for (const tone of TONES[name] ?? []) {
      const now = audio.currentTime + (tone.delay ?? 0);
      const osc = audio.createOscillator();
      const env = audio.createGain();
      osc.type = tone.type ?? 'sine';
      osc.frequency.setValueAtTime(tone.f * scale, now);
      if (tone.fEnd && typeof osc.frequency.exponentialRampToValueAtTime === 'function') {
        try { osc.frequency.exponentialRampToValueAtTime(Math.max(20, tone.fEnd * scale), now + tone.d); } catch { /* optional */ }
      }
      env.gain.setValueAtTime(0, now);
      env.gain.linearRampToValueAtTime(tone.v ?? 0.3, now + 0.005);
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

  onShow(handler: () => void): () => void {
    const cb = (res?: { query?: Record<string, unknown> }) => {
      const parsed = parseChallengeQuery(res?.query);
      if (parsed) {
        this.launchChallenge = parsed;
      }
      const parsedCustom = parseCustomLaunchQuery(res?.query);
      if (parsedCustom) {
        this.launchCustomCode = parsedCustom;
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

  getLaunchCustomCode(): string | null {
    if (this.launchCustomCode) return this.launchCustomCode;
    try {
      const enter = wx.getEnterOptionsSync?.();
      const parsedEnter = parseCustomLaunchQuery(enter?.query);
      if (parsedEnter) {
        this.launchCustomCode = parsedEnter;
        return parsedEnter;
      }
      const launch = wx.getLaunchOptionsSync?.();
      const parsedLaunch = parseCustomLaunchQuery(launch?.query);
      if (parsedLaunch) {
        this.launchCustomCode = parsedLaunch;
        return parsedLaunch;
      }
    } catch { /* optional */ }
    return null;
  }

  async copyText(text: string): Promise<boolean> {
    if (typeof wx.setClipboardData !== 'function') return false;
    return new Promise<boolean>((resolve) => {
      try {
        wx.setClipboardData({
          data: text,
          success: () => resolve(true),
          fail: () => resolve(false),
        });
      } catch {
        resolve(false);
      }
    });
  }

  async readText(): Promise<string | null> {
    if (typeof wx.getClipboardData !== 'function') return null;
    return new Promise<string | null>((resolve) => {
      try {
        wx.getClipboardData({
          success: (res?: { data?: string }) => {
            const val = res?.data;
            resolve(typeof val === 'string' && val.length > 0 ? val : null);
          },
          fail: () => resolve(null),
        });
      } catch {
        resolve(null);
      }
    });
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

  async shareCustomLevel(payload: CustomLevelSharePayload): Promise<boolean> {
    const scoreText = payload.moves !== null
      ? `我的成绩 ${payload.moves} 步（最优 ${payload.par} 步）`
      : `参考步数 ${payload.par} 步`;
    const title = `我设计了一关 ${payload.size}×${payload.size} 电路谜题（${scoreText}），快来破解！`;
    if (typeof wx.shareAppMessage === 'function') {
      try {
        wx.shareAppMessage({
          title,
          query: `custom=${encodeURIComponent(payload.code)}`,
        });
        return true;
      } catch { /* fall back to clipboard */ }
    }
    return this.copyText(`${title} 分享码：${payload.code}`);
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
