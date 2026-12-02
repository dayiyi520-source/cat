// WeChat Mini Game adapter for the zero-DOM canvas client.
// Mirrors WebPlatformAdapter without touching document/window.
import type { CanvasMetrics, PlatformAdapter, SoundName, TouchPoint } from '../PlatformAdapter';
import { LOGICAL_HEIGHT, LOGICAL_WIDTH } from '../PlatformAdapter';

declare const wx: any;

type Osc = { frequency: { setValueAtTime(v: number, t: number): void }; type: string; connect(n: any): void; start(t: number): void; stop(t: number): void; onended: (() => void) | null };
type Gain = { gain: { value: number; setValueAtTime(v: number, t: number): void; linearRampToValueAtTime(v: number, t: number): void; exponentialRampToValueAtTime(v: number, t: number): void; setTargetAtTime(v: number, t: number, c: number): void }; connect(n: any): void; disconnect(): void };
type WxAudio = { currentTime: number; destination: any; state?: string; createOscillator(): Osc; createGain(): Gain; resume?(): Promise<void> };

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
};

export class WeChatAdapter implements PlatformAdapter {
  private canvas: any;
  private ctx: CanvasRenderingContext2D;
  private dpr = 2;
  private width = LOGICAL_WIDTH;
  private height = LOGICAL_HEIGHT;
  private safeTop = 34;
  private muted = false;
  private audio: WxAudio | null = null;
  private master: Gain | null = null;

  constructor() {
    const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
    this.dpr = Math.min(3, Math.max(1, info.pixelRatio || 2));
    const screenW = info.windowWidth || LOGICAL_WIDTH;
    const screenH = info.windowHeight || LOGICAL_HEIGHT;
    // Design width stays 375; the logical height grows with the device so the
    // canvas always fills the screen (no letterboxing, no black band).
    const scale = screenW / LOGICAL_WIDTH;
    this.width = LOGICAL_WIDTH;
    this.height = screenH / scale;
    this.safeTop = 34;
    try {
      const capsule = wx.getMenuButtonBoundingClientRect?.();
      if (capsule?.bottom) this.safeTop = capsule.bottom / scale;
    } catch { /* capsule is optional */ }

    this.ensureAudio();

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
    return { x, y };
  }

  onTouchStart(handler: (pt: TouchPoint) => void): () => void {
    const cb = (e: any) => handler(this.toLogical(e.touches[0].clientX, e.touches[0].clientY));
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
  }

  private ensureAudio(): void {
    if (this.audio || !wx.createWebAudioContext) return;
    try {
      this.audio = wx.createWebAudioContext();
      this.master = this.audio!.createGain();
      this.master.gain.value = this.muted ? 0 : 0.18;
      this.master.connect(this.audio!.destination);
    } catch { this.audio = null; }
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

  setTitle(_title: string, _lang: 'zh' | 'en'): void { /* no DOM title in wx */ }
  setCursor(_cursor: 'default' | 'pointer'): void { /* no cursor */ }
}
