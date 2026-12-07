export type SoundName =
  | 'rotate'
  | 'light'
  | 'select'
  | 'complete'
  | 'hint'
  | 'locked'
  | 'drill'
  | 'patch'
  | 'wrench'
  | 'revive'
  | 'meow'
  | 'spark'
  | 'tick'
  | 'celebrate';

export interface TouchPoint {
  x: number;
  y: number;
}

export interface CanvasMetrics {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  dpr: number;
  safeTop: number;
}

export interface OffscreenSurface {
  canvas: CanvasImageSource;
  ctx: CanvasRenderingContext2D;
}

export interface ChallengeSharePayload {
  seed: number;
  seconds: number;
  moves: number;
}

export interface LaunchChallengeQuery {
  seed: number;
  seconds: number | null;
  moves: number | null;
}

export function parseChallengeQuery(
  raw: Record<string, unknown> | URLSearchParams | string | null | undefined,
): LaunchChallengeQuery | null {
  if (!raw) return null;
  let getParam: (key: string) => unknown;
  if (typeof raw === 'string') {
    const clean = raw.startsWith('?') ? raw.slice(1) : raw;
    if (!clean) return null;
    const params = new URLSearchParams(clean);
    getParam = (k) => params.get(k);
  } else if (typeof URLSearchParams !== 'undefined' && raw instanceof URLSearchParams) {
    getParam = (k) => raw.get(k);
  } else if (typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    getParam = (k) => obj[k];
  } else {
    return null;
  }

  const rawSeed = getParam('seed');
  if (rawSeed === null || rawSeed === undefined || rawSeed === '') return null;
  const seedNum = Number(rawSeed);
  if (!Number.isFinite(seedNum) || seedNum <= 0 || seedNum > 2_147_483_647) return null;
  const seed = Math.trunc(seedNum);

  const rawTime = getParam('seconds') ?? getParam('score');
  let seconds: number | null = null;
  if (rawTime !== null && rawTime !== undefined && rawTime !== '') {
    const parsed = Number(rawTime);
    if (Number.isFinite(parsed) && parsed >= 0.1 && parsed <= 60) {
      seconds = Math.round(parsed * 10) / 10;
    }
  }

  const rawMoves = getParam('moves');
  let moves: number | null = null;
  if (rawMoves !== null && rawMoves !== undefined && rawMoves !== '') {
    const parsed = Number(rawMoves);
    if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1_000_000) {
      moves = Math.round(parsed);
    }
  }

  return { seed, seconds, moves };
}

export interface PlatformAdapter {
  getCanvas(): CanvasMetrics;
  onTouchStart(handler: (pt: TouchPoint) => void): () => void;
  onTouchMove(handler: (pt: TouchPoint) => void): () => void;
  onTouchEnd(handler: (pt: TouchPoint) => void): () => void;
  onScroll(handler: (deltaY: number, pt: TouchPoint) => void): () => void;
  onKeyDown(handler: (key: string) => void): () => void;
  saveData(key: string, value: string): boolean;
  loadData(key: string): string | null;
  playSound(name: SoundName): void;
  vibrateLight?(): void;
  setMuted(muted: boolean): void;
  requestFrame(callback: (timeMs: number) => void): number;
  loadImage(url: string): Promise<CanvasImageSource>;
  createOffscreenCanvas(width: number, height: number): OffscreenSurface | null;
  now(): number;
  getDayKey(): string;
  setTitle(title: string): void;
  setCursor(cursor: 'default' | 'pointer'): void;
  /** Platform-neutral analytics sink (wx.reportEvent / console / test memory). */
  track(event: string, data?: Record<string, string | number | boolean>): void;
  /** Whether a rewarded video can be requested at all on this platform. */
  rewardedAvailable(): boolean;
  /** Resolves true only when the rewarded video was watched to the end. */
  showRewardedAd(): Promise<boolean>;
  /** Fire-and-forget interstitial; platforms without ads simply do nothing. */
  showInterstitial(): void;
  /** Notify when the app returns to the foreground (WeChat onShow / tab focus). */
  onShow(handler: () => void): () => void;
  /**
   * Render a score card into an offscreen canvas and hand it to the platform
   * share sheet. Resolves false when the platform cannot share.
   */
  shareScoreCard(title: string, draw: (ctx: CanvasRenderingContext2D, width: number, height: number) => void): Promise<boolean>;
  /** Share a same-seed challenge link/message; resolves false quietly if unavailable or cancelled. */
  shareChallenge?(payload: ChallengeSharePayload): Promise<boolean>;
  /** Optional launch/resume query containing a friend's shared seed/score. */
  getLaunchChallenge?(): LaunchChallengeQuery | null;
}

export const LOGICAL_WIDTH = 375;
export const LOGICAL_HEIGHT = 667;
export const SAFE_TOP = 34;

export class WebPlatformAdapter implements PlatformAdapter {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private dpr = 1;
  private audioCtx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private bgmGain: GainNode | null = null;
  private muted = false;
  private nextBgmLoopTime = 0;
  private bgmActive = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('2D canvas context unavailable');
    this.ctx = context;
    this.syncSize();
    window.addEventListener('resize', () => this.syncSize());
    const onUserInteract = () => { this.unlockAudio(); };
    window.addEventListener('pointerdown', onUserInteract, { passive: true });
    window.addEventListener('keydown', onUserInteract, { passive: true });
  }

  private syncSize(): void {
    const vw = Math.max(240, window.innerWidth);
    const vh = Math.max(320, window.innerHeight);
    const scale = Math.min(vw / LOGICAL_WIDTH, vh / LOGICAL_HEIGHT);
    const cssW = Math.floor(LOGICAL_WIDTH * scale);
    const cssH = Math.floor(LOGICAL_HEIGHT * scale);
    this.dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1));

    this.canvas.style.width = `${cssW}px`;
    this.canvas.style.height = `${cssH}px`;
    this.canvas.width = Math.round(LOGICAL_WIDTH * this.dpr);
    this.canvas.height = Math.round(LOGICAL_HEIGHT * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  getCanvas(): CanvasMetrics {
    return {
      canvas: this.canvas,
      ctx: this.ctx,
      width: LOGICAL_WIDTH,
      height: LOGICAL_HEIGHT,
      dpr: this.dpr,
      safeTop: SAFE_TOP,
    };
  }

  private toLogical(clientX: number, clientY: number): TouchPoint {
    const rect = this.canvas.getBoundingClientRect();
    const x = ((clientX - rect.left) / Math.max(1, rect.width)) * LOGICAL_WIDTH;
    const y = ((clientY - rect.top) / Math.max(1, rect.height)) * LOGICAL_HEIGHT;
    return { x, y };
  }

  onTouchStart(handler: (pt: TouchPoint) => void): () => void {
    const onPointerDown = (e: PointerEvent) => {
      this.unlockAudio();
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      try { this.canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      handler(this.toLogical(e.clientX, e.clientY));
    };
    this.canvas.addEventListener('pointerdown', onPointerDown);
    return () => this.canvas.removeEventListener('pointerdown', onPointerDown);
  }

  onTouchMove(handler: (pt: TouchPoint) => void): () => void {
    const onPointerMove = (e: PointerEvent) => {
      handler(this.toLogical(e.clientX, e.clientY));
    };
    this.canvas.addEventListener('pointermove', onPointerMove);
    return () => this.canvas.removeEventListener('pointermove', onPointerMove);
  }

  onTouchEnd(handler: (pt: TouchPoint) => void): () => void {
    const onPointerUp = (e: PointerEvent) => {
      try { this.canvas.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
      handler(this.toLogical(e.clientX, e.clientY));
    };
    const onPointerCancel = (e: PointerEvent) => {
      handler(this.toLogical(e.clientX, e.clientY));
    };
    this.canvas.addEventListener('pointerup', onPointerUp);
    this.canvas.addEventListener('pointercancel', onPointerCancel);
    return () => {
      this.canvas.removeEventListener('pointerup', onPointerUp);
      this.canvas.removeEventListener('pointercancel', onPointerCancel);
    };
  }

  onScroll(handler: (deltaY: number, pt: TouchPoint) => void): () => void {
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      handler(e.deltaY, this.toLogical(e.clientX, e.clientY));
    };
    this.canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => this.canvas.removeEventListener('wheel', onWheel);
  }

  onKeyDown(handler: (key: string) => void): () => void {
    const listener = (e: KeyboardEvent) => handler(e.key);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }

  saveData(key: string, value: string): boolean {
    try {
      localStorage.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  }

  loadData(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  private unlockAudio(): void {
    try {
      if (!this.audioCtx) {
        this.audioCtx = new AudioContext();
        this.masterGain = this.audioCtx.createGain();
        this.masterGain.gain.value = this.muted ? 0 : 0.52;
        this.masterGain.connect(this.audioCtx.destination);
        this.bgmGain = this.audioCtx.createGain();
        this.bgmGain.gain.value = 0.45;
        this.bgmGain.connect(this.masterGain);
      }
      if (this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume().catch(() => {});
      }
      if (!this.muted && !this.bgmActive) {
        this.startBgm();
      }
    } catch { /* audio optional */ }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.audioCtx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.52, this.audioCtx.currentTime, 0.015);
    }
    if (!muted) {
      this.unlockAudio();
      this.startBgm();
    } else {
      this.bgmActive = false;
    }
  }

  private startBgm(): void {
    try {
      if (!this.audioCtx || this.muted) return;
      if (this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume().catch(() => {});
      }
      this.bgmActive = true;
      const now = this.audioCtx.currentTime;
      if (this.nextBgmLoopTime <= now) {
        this.nextBgmLoopTime = now + 0.06;
      }
      this.scheduleBgm();
    } catch { /* bgm optional */ }
  }

  private scheduleBgm(): void {
    if (!this.audioCtx || this.muted || this.audioCtx.state !== 'running' || !this.bgmActive) return;
    const now = this.audioCtx.currentTime;
    if (this.nextBgmLoopTime < now) {
      this.nextBgmLoopTime = now + 0.05;
    }
    while (this.nextBgmLoopTime < now + 0.6) {
      this.renderBgmLoop(this.nextBgmLoopTime);
      this.nextBgmLoopTime += 16 * (60 / 118); // 16 beats loop: ~8.1356 seconds
    }
  }

  private renderBgmLoop(startTime: number): void {
    if (!this.audioCtx || !this.bgmGain || this.muted) return;
    const beat = 60 / 118;

    const playLead = (f: number, b: number, d = 0.22, v = 0.22) => {
      if (!this.audioCtx || !this.bgmGain) return;
      const t = startTime + b * beat;
      const osc = this.audioCtx.createOscillator();
      const osc2 = this.audioCtx.createOscillator();
      const env = this.audioCtx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(f * 2, t);
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(v, t + 0.008);
      env.gain.exponentialRampToValueAtTime(0.001, t + d * beat * 1.5);
      osc.connect(env);
      osc2.connect(env);
      env.connect(this.bgmGain);
      osc.start(t);
      osc2.start(t);
      osc.stop(t + d * beat * 1.6);
      osc2.stop(t + d * beat * 1.6);
      osc.onended = () => { osc.disconnect(); osc2.disconnect(); env.disconnect(); };
    };

    const playBass = (f: number, b: number, d = 0.45, v = 0.26) => {
      if (!this.audioCtx || !this.bgmGain) return;
      const t = startTime + b * beat;
      const osc = this.audioCtx.createOscillator();
      const env = this.audioCtx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(v, t + 0.012);
      env.gain.exponentialRampToValueAtTime(0.001, t + d * beat);
      osc.connect(env);
      env.connect(this.bgmGain);
      osc.start(t);
      osc.stop(t + d * beat + 0.02);
      osc.onended = () => { osc.disconnect(); env.disconnect(); };
    };

    const playChime = (f1: number, f2: number, b: number, v = 0.12) => {
      if (!this.audioCtx || !this.bgmGain) return;
      const t = startTime + b * beat;
      for (const freq of [f1, f2]) {
        const osc = this.audioCtx.createOscillator();
        const env = this.audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t);
        env.gain.setValueAtTime(0, t);
        env.gain.linearRampToValueAtTime(v, t + 0.006);
        env.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
        osc.connect(env);
        env.connect(this.bgmGain);
        osc.start(t);
        osc.stop(t + 0.3);
        osc.onended = () => { osc.disconnect(); env.disconnect(); };
      }
    };

    const G2 = 98.00, A2 = 110.00, B2 = 123.47;
    const C3 = 130.81, D3 = 146.83, E3 = 164.81, F3 = 174.61, G3 = 196.00, A3 = 220.00, B3 = 246.94;
    const C4 = 261.63, D4 = 293.66, E4 = 329.63, F4 = 349.23, G4 = 392.00, A4 = 440.00, B4 = 493.88;
    const C5 = 523.25, D5 = 587.33, E5 = 659.25, F5 = 698.46, G5 = 783.99, A5 = 880.00, B5 = 987.77;
    const C6 = 1046.50, D6 = 1174.66, E6 = 1318.51;

    // Bar 1: C Major sunny spark
    playBass(C3, 0.0);
    playLead(E5, 0.0);
    playChime(E4, G4, 0.5);
    playLead(G5, 0.5);
    playBass(G3, 1.0);
    playLead(C6, 1.0, 0.35, 0.26);
    playChime(E4, G4, 1.5);
    playLead(G5, 1.5);

    // Bar 2: F Major bouncy paws
    playBass(F3, 2.0);
    playLead(A5, 2.0);
    playChime(F4, A4, 2.5);
    playLead(F5, 2.5);
    playBass(C3, 3.0);
    playLead(G5, 3.0);
    playChime(F4, A4, 3.5);
    playLead(E5, 3.5);

    // Bar 3: Am -> G electric curiosity
    playBass(A2, 4.0);
    playLead(E5, 4.0);
    playChime(C4, E4, 4.5);
    playLead(A5, 4.5);
    playBass(E3, 5.0);
    playLead(B5, 5.0);
    playChime(D4, G4, 5.5);
    playLead(C6, 5.5, 0.32, 0.25);

    // Bar 4: G7 -> C resolve & chime
    playBass(G2, 6.0);
    playLead(D6, 6.0);
    playChime(B3, F4, 6.5);
    playLead(B5, 6.5);
    playBass(D3, 7.0);
    playLead(C6, 7.0);
    playChime(C4, E4, 7.5);
    playLead(E6, 7.5, 0.4, 0.26);

    // Bar 5: C Major higher octave joy
    playBass(C3, 8.0);
    playLead(G5, 8.0);
    playChime(E4, C5, 8.5);
    playLead(C6, 8.5);
    playBass(E3, 9.0);
    playLead(E6, 9.0, 0.35, 0.26);
    playChime(E4, C5, 9.5);
    playLead(D6, 9.5);

    // Bar 6: F Major melodic walk
    playBass(F3, 10.0);
    playLead(C6, 10.0);
    playChime(F4, C5, 10.5);
    playLead(A5, 10.5);
    playBass(C3, 11.0);
    playLead(F5, 11.0);
    playChime(F4, C5, 11.5);
    playLead(G5, 11.5);

    // Bar 7: Dm -> G rhythmic steps
    playBass(D3, 12.0);
    playLead(A5, 12.0);
    playChime(F4, A4, 12.5);
    playLead(G5, 12.5);
    playBass(G2, 13.0);
    playLead(F5, 13.0);
    playChime(D4, G4, 13.5);
    playLead(D5, 13.5);

    // Bar 8: C Major warm cadence
    playBass(C3, 14.0);
    playLead(E5, 14.0);
    playChime(E4, G4, 14.5);
    playLead(D5, 14.5);
    playBass(G3, 15.0);
    playLead(C5, 15.0, 0.55, 0.28);
    playChime(C4, E4, 15.5);
  }

  private tone(freq: number, duration: number, delay = 0, type: OscillatorType = 'sine', volume = 0.5): void {
    if (!this.audioCtx || !this.masterGain || this.muted || this.audioCtx.state !== 'running') return;
    const now = this.audioCtx.currentTime + delay;
    const osc = this.audioCtx.createOscillator();
    const env = this.audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    env.gain.setValueAtTime(0, now);
    env.gain.linearRampToValueAtTime(volume, now + 0.006);
    env.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(env);
    env.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + duration + 0.01);
    osc.onended = () => { osc.disconnect(); env.disconnect(); };
  }

  playSound(name: SoundName): void {
    this.unlockAudio();
    switch (name) {
      case 'rotate':
        this.tone(330, 0.045, 0, 'triangle', 0.22);
        this.tone(185, 0.055, 0.018, 'triangle', 0.1);
        break;
      case 'light':
        this.tone(783.99, 0.18);
        this.tone(1046.5, 0.23, 0.08, 'sine', 0.32);
        break;
      case 'select':
        this.tone(523.25, 0.08, 0, 'sine', 0.2);
        break;
      case 'complete':
        [523.25, 659.25, 783.99, 1046.5].forEach((n, i) => this.tone(n, 0.4, i * 0.11, 'triangle', 0.4));
        break;
      case 'hint':
        this.tone(659.25, 0.18);
        this.tone(880, 0.25, 0.1, 'sine', 0.3);
        break;
      case 'locked':
        this.tone(150, 0.07, 0, 'square', 0.18);
        this.tone(110, 0.09, 0.05, 'square', 0.15);
        break;
      case 'drill':
        this.tone(190, 0.07, 0, 'sawtooth', 0.24);
        this.tone(140, 0.07, 0.05, 'sawtooth', 0.22);
        this.tone(260, 0.11, 0.11, 'triangle', 0.28);
        break;
      case 'patch':
        this.tone(220, 0.08, 0, 'triangle', 0.28);
        this.tone(392, 0.14, 0.06, 'sine', 0.26);
        break;
      case 'wrench':
        this.tone(580, 0.05, 0, 'square', 0.16);
        this.tone(740, 0.09, 0.045, 'triangle', 0.24);
        break;
      case 'revive':
        this.tone(440, 0.12, 0, 'sine', 0.25);
        this.tone(554.37, 0.14, 0.07, 'sine', 0.28);
        this.tone(659.25, 0.22, 0.14, 'triangle', 0.34);
        break;
      case 'meow': {
        if (!this.audioCtx || !this.masterGain || this.muted || this.audioCtx.state !== 'running') return;
        const now = this.audioCtx.currentTime;
        const osc = this.audioCtx.createOscillator();
        const env = this.audioCtx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(520, now);
        osc.frequency.exponentialRampToValueAtTime(840, now + 0.09);
        osc.frequency.exponentialRampToValueAtTime(480, now + 0.24);
        env.gain.setValueAtTime(0, now);
        env.gain.linearRampToValueAtTime(0.32, now + 0.025);
        env.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
        osc.connect(env);
        env.connect(this.masterGain);
        osc.start(now);
        osc.stop(now + 0.28);
        osc.onended = () => { osc.disconnect(); env.disconnect(); };
        break;
      }
      case 'spark':
        this.tone(660, 0.06, 0, 'sine', 0.22);
        this.tone(990, 0.09, 0.03, 'triangle', 0.18);
        break;
      case 'tick':
        this.tone(880, 0.04, 0, 'triangle', 0.14);
        break;
      case 'celebrate':
        // Bright festive fanfare chord + rising chimes + sparkle shimmer
        this.tone(261.63, 0.55, 0, 'triangle', 0.24);
        this.tone(392.0, 0.55, 0.06, 'triangle', 0.22);
        [523.25, 659.25, 783.99, 1046.5, 1318.51].forEach((n, i) => {
          this.tone(n, i === 4 ? 0.52 : 0.24, i * 0.085, i >= 3 ? 'sine' : 'triangle', 0.34);
        });
        this.tone(1567.98, 0.36, 0.42, 'sine', 0.24);
        break;
    }
  }

  vibrateLight(): void {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(18);
      }
    } catch { /* haptic optional */ }
  }

  requestFrame(callback: (timeMs: number) => void): number {
    this.scheduleBgm();
    return window.requestAnimationFrame(callback);
  }

  loadImage(url: string): Promise<CanvasImageSource> {
    return new Promise((resolve, reject) => {
      const img = new window.Image();
      img.decoding = 'async';
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`Failed to load texture: ${url}`));
      img.src = url;
    });
  }

  createOffscreenCanvas(width: number, height: number): OffscreenSurface | null {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    const ctx = c.getContext('2d');
    return ctx ? { canvas: c, ctx } : null;
  }

  now(): number {
    return Date.now();
  }

  getDayKey(): string {
    const d = new Date();
    const pad = (v: number) => String(v).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  setTitle(title: string): void {
    document.title = title;
    document.documentElement.lang = 'zh-CN';
  }

  setCursor(cursor: 'default' | 'pointer'): void {
    this.canvas.style.cursor = cursor;
  }

  track(event: string, data: Record<string, string | number | boolean> = {}): void {
    if (import.meta.env.DEV) {
      console.debug('[analytics]', event, data);
    }
  }

  rewardedAvailable(): boolean {
    return false;
  }

  async showRewardedAd(): Promise<boolean> {
    return false;
  }

  showInterstitial(): void {
    // The web build has no ad inventory.
  }

  onShow(handler: () => void): () => void {
    const onVisible = () => {
      if (document.visibilityState === 'visible') handler();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }

  async shareScoreCard(
    title: string,
    draw: (ctx: CanvasRenderingContext2D, width: number, height: number) => void,
  ): Promise<boolean> {
    const width = 640;
    const height = 512;
    const surface = this.createOffscreenCanvas(width, height);
    if (!surface) return false;
    draw(surface.ctx, width, height);
    const canvas = surface.canvas as HTMLCanvasElement;
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) return false;
    const file = new File([blob], 'cat-circuit-score.png', { type: 'image/png' });
    const nav = navigator as Navigator & {
      canShare?: (data: { files?: File[] }) => boolean;
      share?: (data: { title?: string; files?: File[] }) => Promise<void>;
    };
    if (!nav.share || !nav.canShare?.({ files: [file] })) return false;
    try {
      await nav.share({ title, files: [file] });
      return true;
    } catch {
      return false;
    }
  }

  getLaunchChallenge(): LaunchChallengeQuery | null {
    try {
      return parseChallengeQuery(window.location.search);
    } catch {
      return null;
    }
  }

  async shareChallenge(payload: ChallengeSharePayload): Promise<boolean> {
    try {
      const secText = (Math.round(payload.seconds * 10) / 10).toFixed(1);
      const urlObj = new URL(window.location.href);
      urlObj.searchParams.set('seed', String(Math.trunc(payload.seed)));
      urlObj.searchParams.set('seconds', secText);
      urlObj.searchParams.set('moves', String(Math.max(0, Math.round(payload.moves))));
      const shareUrl = urlObj.toString();
      const title = `我在 ${secText} 秒点亮了全城，来挑战同一条电路！`;
      const nav = navigator as Navigator & {
        share?: (data: { title?: string; text?: string; url?: string }) => Promise<void>;
        clipboard?: { writeText?: (text: string) => Promise<void> };
      };
      if (typeof nav.share === 'function') {
        await nav.share({ title, text: title, url: shareUrl });
        return true;
      }
      if (nav.clipboard && typeof nav.clipboard.writeText === 'function') {
        await nav.clipboard.writeText(shareUrl);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }
}
