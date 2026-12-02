// Cross-platform WeChat Mini Game adapter implementing the shared PlatformAdapter contract.
// Allows running GameCore + CanvasRenderer + ResourceManager directly in WeChat Mini Game (`wx`).

declare const wx: any;

export const LOGICAL_WIDTH = 375;
export const LOGICAL_HEIGHT = 667;

export interface WxTouchPoint {
  x: number;
  y: number;
}

export interface WxCanvasMetrics {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  dpr: number;
  safeTop: number;
}

export class WeChatCanvasAdapter {
  private canvas: any;
  private ctx: CanvasRenderingContext2D;
  private dpr = 2;
  private screenW = LOGICAL_WIDTH;
  private screenH = LOGICAL_HEIGHT;
  private safeTop = 34;
  private muted = false;

  constructor() {
    const info = typeof wx !== 'undefined' && wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
    this.dpr = Math.min(3, Math.max(1, info.pixelRatio || 2));
    this.screenW = info.windowWidth || LOGICAL_WIDTH;
    this.screenH = info.windowHeight || LOGICAL_HEIGHT;

    if (typeof wx !== 'undefined' && wx.getMenuButtonBoundingClientRect) {
      const capsule = wx.getMenuButtonBoundingClientRect();
      if (capsule && capsule.bottom) {
        const scaleY = this.screenH / LOGICAL_HEIGHT;
        this.safeTop = Math.max(30, Math.ceil((capsule.bottom + 6) / Math.max(0.5, scaleY)));
      }
    }

    this.canvas = wx.createCanvas();
    this.canvas.width = Math.round(this.screenW * this.dpr);
    this.canvas.height = Math.round(this.screenH * this.dpr);
    this.ctx = this.canvas.getContext('2d');
    const sx = (this.screenW / LOGICAL_WIDTH) * this.dpr;
    const sy = (this.screenH / LOGICAL_HEIGHT) * this.dpr;
    this.ctx.setTransform(sx, 0, 0, sy, 0, 0);
  }

  getCanvas(): WxCanvasMetrics {
    return {
      ctx: this.ctx,
      width: LOGICAL_WIDTH,
      height: LOGICAL_HEIGHT,
      dpr: this.dpr,
      safeTop: this.safeTop,
    };
  }

  private toLogical(touch: { clientX: number; clientY: number }): WxTouchPoint {
    return {
      x: (touch.clientX / Math.max(1, this.screenW)) * LOGICAL_WIDTH,
      y: (touch.clientY / Math.max(1, this.screenH)) * LOGICAL_HEIGHT,
    };
  }

  onTouchStart(handler: (pt: WxTouchPoint) => void): () => void {
    const fn = (res: any) => {
      const t = res.touches?.[0];
      if (t) handler(this.toLogical(t));
    };
    wx.onTouchStart(fn);
    return () => wx.offTouchStart?.(fn);
  }

  onTouchMove(handler: (pt: WxTouchPoint) => void): () => void {
    const fn = (res: any) => {
      const t = res.touches?.[0];
      if (t) handler(this.toLogical(t));
    };
    wx.onTouchMove(fn);
    return () => wx.offTouchMove?.(fn);
  }

  onTouchEnd(handler: (pt: WxTouchPoint) => void): () => void {
    const fn = (res: any) => {
      const t = res.changedTouches?.[0];
      if (t) handler(this.toLogical(t));
    };
    wx.onTouchEnd(fn);
    return () => wx.offTouchEnd?.(fn);
  }

  onScroll(_handler: (deltaY: number, pt: WxTouchPoint) => void): () => void {
    return () => {};
  }

  onKeyDown(_handler: (key: string) => void): () => void {
    return () => {};
  }

  saveData(key: string, value: string): boolean {
    try {
      wx.setStorageSync(key, value);
      return true;
    } catch {
      return false;
    }
  }

  loadData(key: string): string | null {
    try {
      const val = wx.getStorageSync(key);
      return typeof val === 'string' && val.length > 0 ? val : null;
    } catch {
      return null;
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  playSound(name: string): void {
    if (this.muted || typeof wx === 'undefined') return;
    if (name === 'locked' && wx.vibrateShort) {
      try { wx.vibrateShort({ type: 'light' }); } catch { /* ignore */ }
    }
  }

  requestFrame(callback: (timeMs: number) => void): number {
    return requestAnimationFrame(callback);
  }

  loadImage(url: string): Promise<CanvasImageSource> {
    return new Promise((resolve, reject) => {
      const img = this.canvas.createImage ? this.canvas.createImage() : wx.createImage();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`Failed to load wx image: ${url}`));
      img.src = url;
    });
  }

  createOffscreenCanvas(width: number, height: number): { canvas: CanvasImageSource; ctx: CanvasRenderingContext2D } | null {
    if (typeof wx !== 'undefined' && wx.createOffscreenCanvas) {
      const c = wx.createOffscreenCanvas({ type: '2d', width, height });
      const ctx = c.getContext('2d');
      return ctx ? { canvas: c, ctx } : null;
    }
    return null;
  }

  now(): number {
    return Date.now();
  }

  getDayKey(): string {
    const d = new Date();
    const pad = (v: number) => String(v).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  setTitle(_title: string, _lang: 'zh' | 'en'): void {}

  setCursor(_cursor: 'default' | 'pointer'): void {}
}
