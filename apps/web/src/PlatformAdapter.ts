import {
  extractCustomLevelCode,
  isStrictCustomShareCode,
  normalizeCustomShareQueryParam,
  sanitizeCustomShareText,
} from '@circuit/core';

export type SoundName =
  | 'rotate'
  | 'connect'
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
  round?: number;
  friendSeconds?: number | null;
  friendMoves?: number | null;
  deltaSeconds?: number | null;
}

export interface LaunchChallengeQuery {
  seed: number;
  seconds: number | null;
  moves: number | null;
  round?: number;
  prevSeconds?: number | null;
  prevMoves?: number | null;
}

export interface CustomLevelSharePayload {
  code: string;
  size: number;
  par: number;
  moves: number | null;
  friendMoves?: number | null;
  rivalMoves?: number | null;
  round?: number;
}

export interface LaunchCustomQuery {
  code: string;
  friendMoves: number | null;
  round: number;
}

export interface UgcSecurityCheckPayload {
  code: string;
  customText?: string;
  authorName?: string;
  scene?: 'custom-share' | 'custom-copy' | 'custom-card';
}

export type UgcSecurityRejectReason =
  | 'invalid-format'
  | 'offline'
  | 'service-unavailable'
  | 'rejected';

export interface UgcSecurityCheckResult {
  ok: boolean;
  mode: 'whitelist-structural' | 'cloud' | 'blocked';
  reason?: UgcSecurityRejectReason;
}

export interface FeedbackRequest {
  source: 'editor-rules' | 'settings' | 'custom-play';
  code?: string | null;
}

function makeQueryGetter(
  raw: Record<string, unknown> | URLSearchParams | string | null | undefined,
): ((key: string) => unknown) | null {
  if (!raw) return null;
  if (typeof raw === 'string') {
    const clean = raw.startsWith('?') ? raw.slice(1) : raw;
    if (!clean) return null;
    const params = new URLSearchParams(clean);
    return (k) => params.get(k);
  }
  if (typeof URLSearchParams !== 'undefined' && raw instanceof URLSearchParams) {
    return (k) => raw.get(k);
  }
  if (typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    return (k) => obj[k];
  }
  return null;
}

export function parseChallengeQuery(
  raw: Record<string, unknown> | URLSearchParams | string | null | undefined,
): LaunchChallengeQuery | null {
  const getParam = makeQueryGetter(raw);
  if (!getParam) return null;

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

  const result: LaunchChallengeQuery = { seed, seconds, moves };
  const rawRound = getParam('round');
  if (rawRound !== null && rawRound !== undefined && rawRound !== '') {
    const parsed = Number(rawRound);
    if (Number.isFinite(parsed) && parsed >= 2 && parsed <= 99) {
      result.round = Math.round(parsed);
    }
  }
  const rawPrevSec = getParam('prevSeconds');
  if (rawPrevSec !== null && rawPrevSec !== undefined && rawPrevSec !== '') {
    const parsed = Number(rawPrevSec);
    if (Number.isFinite(parsed) && parsed >= 0.1 && parsed <= 60) {
      result.prevSeconds = Math.round(parsed * 10) / 10;
    }
  }
  const rawPrevMoves = getParam('prevMoves');
  if (rawPrevMoves !== null && rawPrevMoves !== undefined && rawPrevMoves !== '') {
    const parsed = Number(rawPrevMoves);
    if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1_000_000) {
      result.prevMoves = Math.round(parsed);
    }
  }

  return result;
}

export function parseCustomLaunchQuery(
  raw: Record<string, unknown> | URLSearchParams | string | null | undefined,
): string | null {
  const getParam = makeQueryGetter(raw);
  if (!getParam) return null;
  const rawCode = getParam('custom') ?? getParam('customCode');
  if (typeof rawCode !== 'string' || !rawCode.trim()) return null;
  if (/[<>'"`\\]|javascript:/i.test(rawCode)) return null;
  const extracted = extractCustomLevelCode(rawCode);
  return extracted ? normalizeCustomShareQueryParam(extracted) : null;
}

export function parseCustomLaunchPayload(
  raw: Record<string, unknown> | URLSearchParams | string | null | undefined,
): LaunchCustomQuery | null {
  const code = parseCustomLaunchQuery(raw);
  if (!code) return null;
  const getParam = makeQueryGetter(raw);
  let friendMoves: number | null = null;
  let round = 1;
  if (getParam) {
    const rawFm = getParam('friendMoves') ?? getParam('moves');
    if (rawFm !== null && rawFm !== undefined && rawFm !== '') {
      const parsed = Number(rawFm);
      if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 1_000_000) {
        friendMoves = Math.round(parsed);
      }
    }
    const rawRound = getParam('round');
    if (rawRound !== null && rawRound !== undefined && rawRound !== '') {
      const parsed = Number(rawRound);
      if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 99) {
        round = Math.round(parsed);
      }
    }
  }
  return { code, friendMoves, round };
}

export function buildArenaChallengeTitle(payload: ChallengeSharePayload): string {
  const secText = (Math.round(payload.seconds * 10) / 10).toFixed(1);
  if (payload.friendSeconds != null && Number.isFinite(payload.friendSeconds)) {
    const delta = payload.deltaSeconds ?? Math.round((payload.seconds - payload.friendSeconds) * 10) / 10;
    if (Math.abs(delta) < 0.05) {
      return `我和你同样 ${secText} 秒点亮全城，平局加赛决胜负！`;
    }
    if (delta < 0) {
      return `我 ${secText} 秒反超你的 ${payload.friendSeconds.toFixed(1)} 秒（快 ${Math.abs(delta).toFixed(1)} 秒）！敢不敢再战？`;
    }
    return `我 ${secText} 秒完赛同图电路，差 ${delta.toFixed(1)} 秒追上你，再来一局！`;
  }
  return `我在 ${secText} 秒点亮了全城，来挑战同一条电路！`;
}

export function buildArenaChallengeQueryString(payload: ChallengeSharePayload): string {
  const secText = (Math.round(payload.seconds * 10) / 10).toFixed(1);
  const moves = Math.max(0, Math.round(payload.moves));
  const parts = [
    `seed=${Math.trunc(payload.seed)}`,
    `score=${secText}`,
    `moves=${moves}`,
  ];
  if (payload.round && payload.round > 1) {
    parts.push(`round=${Math.min(99, Math.round(payload.round))}`);
  }
  if (payload.friendSeconds != null && Number.isFinite(payload.friendSeconds) && payload.friendSeconds >= 0.1 && payload.friendSeconds <= 60) {
    parts.push(`prevSeconds=${(Math.round(payload.friendSeconds * 10) / 10).toFixed(1)}`);
  }
  if (payload.friendMoves != null && Number.isFinite(payload.friendMoves) && payload.friendMoves >= 0) {
    parts.push(`prevMoves=${Math.min(1_000_000, Math.round(payload.friendMoves))}`);
  }
  return parts.join('&');
}

export function buildCustomChallengeTitle(payload: CustomLevelSharePayload, safeCode: string): string {
  if (payload.rivalMoves != null && payload.moves != null) {
    const diff = payload.moves - payload.rivalMoves;
    if (diff < 0) {
      return sanitizeCustomShareText(
        `我 ${payload.moves} 步破解了你的 ${payload.size}×${payload.size} 电路（少 ${Math.abs(diff)} 步）！敢不敢反超？`,
        120,
      );
    }
    if (diff === 0) {
      return sanitizeCustomShareText(
        `我 ${payload.moves} 步与你打成平手！再来一轮 ${payload.size}×${payload.size} 电路对决？`,
        120,
      );
    }
    return sanitizeCustomShareText(
      `我 ${payload.moves} 步通关了你的 ${payload.size}×${payload.size} 电路，再来比一比！`,
      120,
    );
  }
  const scoreText = payload.moves !== null
    ? `我的成绩 ${payload.moves} 步（最优 ${payload.par} 步）`
    : `参考步数 ${payload.par} 步`;
  return sanitizeCustomShareText(
    `我在【猫咪小电工】设计了一关 ${payload.size}×${payload.size} 电路谜题，${scoreText}，挑战码：${safeCode}`,
    120,
  );
}

export function buildCustomChallengeQueryString(payload: CustomLevelSharePayload, safeCode: string): string {
  const parts = [`custom=${encodeURIComponent(safeCode)}`];
  if (payload.friendMoves != null && Number.isFinite(payload.friendMoves) && payload.friendMoves > 0) {
    parts.push(`friendMoves=${Math.min(1_000_000, Math.round(payload.friendMoves))}`);
  }
  if (payload.round && payload.round > 1) {
    parts.push(`round=${Math.min(99, Math.round(payload.round))}`);
  }
  return parts.join('&');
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
  playSound(name: SoundName, pitchScale?: number): void;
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
  /** Notify when the app returns to the foreground (WeChat onShow / tab focus). */
  onShow(handler: () => void): () => void;
  /**
   * Render a score card into an offscreen canvas and hand it to the platform
   * share sheet. Resolves false when the platform cannot share.
   */
  shareScoreCard(title: string, draw: (ctx: CanvasRenderingContext2D, width: number, height: number) => void, query?: string): Promise<boolean>;
  /** Share a same-seed challenge link/message; resolves false quietly if unavailable or cancelled. */
  shareChallenge?(payload: ChallengeSharePayload): Promise<boolean>;
  /** Optional launch/resume query containing a friend's shared seed/score. */
  getLaunchChallenge?(): LaunchChallengeQuery | null;
  /** Mark current launch challenge as consumed so background/foreground return does not replay it. */
  consumeLaunchChallenge?(): void;
  /** Optional launch/resume query containing a friend's custom level share code. */
  getLaunchCustomCode?(): string | null;
  /** Optional launch/resume custom payload including friendMoves & round. */
  getLaunchCustomPayload?(): LaunchCustomQuery | null;
  /** Mark current launch custom code as consumed so background/foreground return does not replay it. */
  consumeLaunchCustomCode?(): void;
  /** Register passive share payload for platform menu share (e.g. WeChat capsule share). */
  setPassiveShareProvider?(provider: () => { title: string; query: string } | null): void;
  /** Copy plain text (e.g. custom share code) to the platform clipboard. */
  copyText?(text: string): Promise<boolean>;
  /** Read plain text from the platform clipboard if allowed. */
  readText?(): Promise<string | null>;
  /** Share a custom level share code / challenge link with friends. */
  shareCustomLevel?(payload: CustomLevelSharePayload): Promise<boolean>;
  /** Synchronously/asynchronously verify UGC share payload before exposing a public code or share sheet. */
  checkContentSecurity?(payload: UgcSecurityCheckPayload): Promise<UgcSecurityCheckResult>;
  /** Open customer-service/feedback flow or copy a support report template. */
  openFeedback?(req: FeedbackRequest): Promise<boolean>;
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
  private bgmFilter: BiquadFilterNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private nextBgmLoopTime = 0;
  private bgmActive = false;
  private consumedSearchChallenge: string | null = null;
  private consumedSearchCustom: string | null = null;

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
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.bgmActive = false;
      } else if (!this.muted && this.audioCtx) {
        this.unlockAudio();
        this.startBgm();
      }
    });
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
        this.bgmGain.gain.value = 0.42;
        if (typeof this.audioCtx.createBiquadFilter === 'function') {
          this.bgmFilter = this.audioCtx.createBiquadFilter();
          this.bgmFilter.type = 'lowpass';
          this.bgmFilter.frequency.value = 1900;
          this.bgmFilter.Q.value = 0.65;
          this.bgmGain.connect(this.bgmFilter);
          this.bgmFilter.connect(this.masterGain);
        } else {
          this.bgmGain.connect(this.masterGain);
        }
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
      this.nextBgmLoopTime = 0;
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
        this.nextBgmLoopTime = now + 0.08;
      }
      this.scheduleBgm();
    } catch { /* bgm optional */ }
  }

  private scheduleBgm(): void {
    if (!this.audioCtx || this.muted || this.audioCtx.state !== 'running' || !this.bgmActive) return;
    const now = this.audioCtx.currentTime;
    if (this.nextBgmLoopTime < now) {
      this.nextBgmLoopTime = now + 0.06;
    }
    const loopDuration = 16 * (60 / 72); // 16 beats @ 72 BPM (~13.33s healing loop)
    while (this.nextBgmLoopTime < now + 0.65) {
      this.renderBgmLoop(this.nextBgmLoopTime);
      this.nextBgmLoopTime += loopDuration;
    }
  }

  private renderBgmLoop(startTime: number): void {
    if (!this.audioCtx || !this.bgmGain || this.muted) return;
    const beat = 60 / 72; // Calm 72 BPM tempo (~0.8333s per beat)

    // Warm sustained ambient pad (sine + soft octave overtone, slow breathing envelope)
    const playPad = (fRoot: number, fFifth: number, b: number, beats = 2.0, v = 0.095) => {
      if (!this.audioCtx || !this.bgmGain) return;
      const t = startTime + b * beat;
      const dur = beats * beat;
      for (const [freq, amp] of [[fRoot, v], [fFifth, v * 0.52]] as [number, number][]) {
        const osc = this.audioCtx.createOscillator();
        const env = this.audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t);
        env.gain.setValueAtTime(0, t);
        env.gain.linearRampToValueAtTime(amp, t + Math.min(0.32, dur * 0.28));
        env.gain.exponentialRampToValueAtTime(0.001, t + dur * 1.08);
        osc.connect(env);
        env.connect(this.bgmGain);
        osc.start(t);
        osc.stop(t + dur * 1.12);
        osc.onended = () => { osc.disconnect(); env.disconnect(); };
      }
    };

    // Soft felt-piano / warm harp plucked voice (gentle attack avoids clicking)
    const playFelt = (f: number, b: number, durBeats = 1.4, v = 0.14) => {
      if (!this.audioCtx || !this.bgmGain) return;
      const t = startTime + b * beat;
      const dur = durBeats * beat;
      const osc = this.audioCtx.createOscillator();
      const body = this.audioCtx.createOscillator();
      const env = this.audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      body.type = 'triangle';
      body.frequency.setValueAtTime(f * 0.5, t);
      const bodyGain = this.audioCtx.createGain();
      bodyGain.gain.value = 0.22;
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(v, t + 0.024);
      env.gain.exponentialRampToValueAtTime(0.001, t + dur);
      osc.connect(env);
      body.connect(bodyGain);
      bodyGain.connect(env);
      env.connect(this.bgmGain);
      osc.start(t);
      body.start(t);
      osc.stop(t + dur + 0.04);
      body.stop(t + dur + 0.04);
      osc.onended = () => { osc.disconnect(); body.disconnect(); bodyGain.disconnect(); env.disconnect(); };
    };

    // Delicate music-box twinkle accent
    const playSparkle = (f: number, b: number, v = 0.055) => {
      if (!this.audioCtx || !this.bgmGain) return;
      const t = startTime + b * beat;
      const osc = this.audioCtx.createOscillator();
      const env = this.audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(v, t + 0.012);
      env.gain.exponentialRampToValueAtTime(0.001, t + 0.72);
      osc.connect(env);
      env.connect(this.bgmGain);
      osc.start(t);
      osc.stop(t + 0.75);
      osc.onended = () => { osc.disconnect(); env.disconnect(); };
    };

    const G2 = 98.00, A2 = 110.00;
    const C3 = 130.81, D3 = 146.83, E3 = 164.81, F3 = 174.61, G3 = 196.00, A3 = 220.00, B3 = 246.94;
    const C4 = 261.63, D4 = 293.66, E4 = 329.63, F4 = 349.23, G4 = 392.00, A4 = 440.00, B4 = 493.88;
    const C5 = 523.25, D5 = 587.33, E5 = 659.25, G5 = 783.99, A5 = 880.00, B5 = 987.77;
    const C6 = 1046.50, D6 = 1174.66;

    // Bar 1-2: Fmaj7 — Warm sunlit porch
    playPad(F3, C4, 0.0, 2.1, 0.11);
    playFelt(A4, 0.0, 1.8, 0.13);
    playFelt(C5, 0.5, 1.5, 0.12);
    playFelt(E5, 1.0, 1.7, 0.14);
    playFelt(G5, 1.5, 1.3, 0.11);
    playPad(F3, C4, 2.0, 2.1, 0.09);
    playFelt(E5, 2.0, 1.8, 0.13);
    playFelt(C5, 2.75, 1.3, 0.11);
    playSparkle(A5, 3.25, 0.052);
    playFelt(A4, 3.5, 1.2, 0.10);

    // Bar 3-4: G6 — Gentle attic breeze
    playPad(G3, D4, 4.0, 2.1, 0.105);
    playFelt(B4, 4.0, 1.8, 0.13);
    playFelt(D5, 4.5, 1.5, 0.12);
    playFelt(E5, 5.0, 1.7, 0.135);
    playFelt(A5, 5.5, 1.4, 0.115);
    playPad(G3, D4, 6.0, 2.1, 0.09);
    playFelt(G5, 6.0, 2.0, 0.14);
    playSparkle(D6, 6.75, 0.045);
    playFelt(D5, 7.0, 1.3, 0.11);
    playFelt(E5, 7.5, 1.1, 0.10);

    // Bar 5-6: Em7 -> Am9 — Cozy golden lamp glow
    playPad(E3, B3, 8.0, 2.1, 0.10);
    playFelt(G4, 8.0, 1.7, 0.125);
    playFelt(B4, 8.5, 1.5, 0.12);
    playFelt(D5, 9.0, 1.7, 0.135);
    playFelt(G5, 9.5, 1.3, 0.11);
    playPad(A2, E3, 10.0, 2.1, 0.105);
    playFelt(C5, 10.0, 1.8, 0.135);
    playFelt(E5, 10.5, 1.4, 0.12);
    playSparkle(B5, 11.0, 0.052);
    playFelt(B4, 11.25, 1.2, 0.105);

    // Bar 7-8: Dm9 -> G13 -> Cmaj9 — Home resolve
    playPad(D3, A3, 12.0, 2.0, 0.10);
    playFelt(F4, 12.0, 1.6, 0.125);
    playFelt(A4, 12.5, 1.4, 0.12);
    playFelt(C5, 13.0, 1.5, 0.13);
    playFelt(E5, 13.5, 1.2, 0.115);
    playPad(G2, D3, 14.0, 1.05, 0.095);
    playFelt(D5, 14.0, 1.2, 0.12);
    playPad(C3, G3, 15.0, 1.45, 0.105);
    playFelt(C5, 14.75, 1.7, 0.145);
    playSparkle(C6, 15.5, 0.055);
  }

  private ensureNoiseBuffer(): AudioBuffer | null {
    if (!this.audioCtx || typeof this.audioCtx.createBuffer !== 'function') return null;
    if (this.noiseBuffer) return this.noiseBuffer;
    const length = Math.floor(this.audioCtx.sampleRate * 0.18);
    const buffer = this.audioCtx.createBuffer(1, length, this.audioCtx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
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

  private pitchTone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    delay = 0,
    type: OscillatorType = 'triangle',
    volume = 0.25,
    lowpassHz?: number,
  ): void {
    if (!this.audioCtx || !this.masterGain || this.muted || this.audioCtx.state !== 'running') return;
    const now = this.audioCtx.currentTime + delay;
    const osc = this.audioCtx.createOscillator();
    const env = this.audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freqStart), now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
    env.gain.setValueAtTime(0, now);
    env.gain.linearRampToValueAtTime(volume, now + 0.005);
    env.gain.exponentialRampToValueAtTime(0.001, now + duration);
    if (lowpassHz && typeof this.audioCtx.createBiquadFilter === 'function') {
      const filter = this.audioCtx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(lowpassHz, now);
      osc.connect(filter);
      filter.connect(env);
      env.connect(this.masterGain);
      osc.onended = () => { osc.disconnect(); filter.disconnect(); env.disconnect(); };
    } else {
      osc.connect(env);
      env.connect(this.masterGain);
      osc.onended = () => { osc.disconnect(); env.disconnect(); };
    }
    osc.start(now);
    osc.stop(now + duration + 0.015);
  }

  private noiseBurst(
    duration: number,
    filterHz: number,
    filterType: BiquadFilterType = 'bandpass',
    volume = 0.12,
    delay = 0,
  ): void {
    if (!this.audioCtx || !this.masterGain || this.muted || this.audioCtx.state !== 'running') return;
    if (typeof this.audioCtx.createBufferSource !== 'function' || typeof this.audioCtx.createBiquadFilter !== 'function') return;
    const buffer = this.ensureNoiseBuffer();
    if (!buffer) return;
    const now = this.audioCtx.currentTime + delay;
    const src = this.audioCtx.createBufferSource();
    src.buffer = buffer;
    const filter = this.audioCtx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(filterHz, now);
    filter.Q.value = filterType === 'bandpass' ? 2.2 : 0.8;
    const env = this.audioCtx.createGain();
    env.gain.setValueAtTime(0, now);
    env.gain.linearRampToValueAtTime(volume, now + 0.003);
    env.gain.exponentialRampToValueAtTime(0.001, now + duration);
    src.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain);
    src.start(now);
    src.stop(now + duration + 0.01);
    src.onended = () => { src.disconnect(); filter.disconnect(); env.disconnect(); };
  }

  playSound(name: SoundName, pitchScale = 1): void {
    this.unlockAudio();
    const scale = Math.max(0.5, Math.min(2.2, Number.isFinite(pitchScale) ? pitchScale : 1));
    switch (name) {
      case 'rotate':
        // Tactile mechanical gear detent + crisp micro-switch click
        this.noiseBurst(0.02, 2300, 'bandpass', 0.14, 0);
        this.tone(1640, 0.014, 0, 'sine', 0.11);
        this.pitchTone(320, 128, 0.048, 0.002, 'triangle', 0.24);
        this.tone(175, 0.04, 0.014, 'sine', 0.12);
        break;
      case 'connect':
        // Relay copper terminal lock + warm electric current surge + micro-arc zing
        this.tone(540, 0.03, 0, 'triangle', 0.17);
        this.pitchTone(145, 290, 0.135, 0.01, 'sawtooth', 0.12, 960);
        this.pitchTone(1320, 1980, 0.095, 0.016, 'sine', 0.14);
        this.noiseBurst(0.055, 3400, 'highpass', 0.085, 0.014);
        this.tone(2637, 0.075, 0.036, 'sine', 0.08);
        break;
      case 'light':
        // Warm filament current hum + healing pentatonic glass chime fifth
        this.pitchTone(220 * scale, 440 * scale, 0.11, 0, 'triangle', 0.14);
        this.tone(783.99 * scale, 0.24, 0.02, 'sine', 0.25);
        this.tone(1174.66 * scale, 0.28, 0.06, 'sine', 0.21);
        this.tone(1567.98 * scale, 0.34, 0.1, 'sine', 0.17);
        break;
      case 'select':
        this.tone(587.33, 0.065, 0, 'sine', 0.17);
        this.tone(880, 0.05, 0.018, 'sine', 0.08);
        break;
      case 'complete':
        // Full circuit conduction bass + healing ascending chimes
        this.pitchTone(130.81, 261.63, 0.18, 0, 'triangle', 0.2, 900);
        [523.25, 659.25, 783.99, 987.77, 1046.5].forEach((n, i) => {
          this.tone(n, i === 4 ? 0.52 : 0.32, i * 0.095, i >= 3 ? 'sine' : 'triangle', 0.3);
        });
        break;
      case 'hint':
        this.tone(659.25, 0.18);
        this.tone(880, 0.25, 0.1, 'sine', 0.28);
        break;
      case 'locked':
        this.tone(150, 0.07, 0, 'square', 0.15);
        this.tone(110, 0.09, 0.05, 'square', 0.12);
        break;
      case 'drill':
        this.noiseBurst(0.08, 1100, 'bandpass', 0.15, 0);
        this.tone(190, 0.07, 0, 'sawtooth', 0.2);
        this.tone(140, 0.07, 0.05, 'sawtooth', 0.18);
        this.tone(260, 0.11, 0.11, 'triangle', 0.24);
        break;
      case 'patch':
        this.tone(220, 0.08, 0, 'triangle', 0.24);
        this.tone(392, 0.14, 0.06, 'sine', 0.22);
        break;
      case 'wrench':
        this.noiseBurst(0.025, 2800, 'bandpass', 0.14, 0);
        this.tone(580, 0.05, 0, 'triangle', 0.18);
        this.tone(780, 0.09, 0.045, 'triangle', 0.22);
        break;
      case 'revive':
        this.tone(440, 0.12, 0, 'sine', 0.24);
        this.tone(554.37, 0.14, 0.07, 'sine', 0.26);
        this.tone(659.25, 0.22, 0.14, 'triangle', 0.32);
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
        env.gain.linearRampToValueAtTime(0.3, now + 0.025);
        env.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
        osc.connect(env);
        env.connect(this.masterGain);
        osc.start(now);
        osc.stop(now + 0.28);
        osc.onended = () => { osc.disconnect(); env.disconnect(); };
        break;
      }
      case 'spark':
        this.noiseBurst(0.036, 3600, 'highpass', 0.09, 0);
        this.pitchTone(780, 1480, 0.075, 0, 'sine', 0.19);
        this.tone(1975.53, 0.085, 0.025, 'sine', 0.13);
        break;
      case 'tick':
        this.tone(880, 0.04, 0, 'triangle', 0.14);
        break;
      case 'celebrate':
        this.tone(261.63, 0.55, 0, 'triangle', 0.22);
        this.tone(392.0, 0.55, 0.06, 'triangle', 0.2);
        [523.25, 659.25, 783.99, 1046.5, 1318.51].forEach((n, i) => {
          this.tone(n, i === 4 ? 0.52 : 0.24, i * 0.085, i >= 3 ? 'sine' : 'triangle', 0.3);
        });
        this.tone(1567.98, 0.36, 0.42, 'sine', 0.22);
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
      const search = window.location.search;
      if (this.consumedSearchChallenge === search) return null;
      return parseChallengeQuery(search);
    } catch {
      return null;
    }
  }

  consumeLaunchChallenge(): void {
    try {
      this.consumedSearchChallenge = window.location.search;
    } catch {
      this.consumedSearchChallenge = '';
    }
  }

  async shareChallenge(payload: ChallengeSharePayload): Promise<boolean> {
    try {
      const urlObj = new URL(window.location.href);
      for (const stale of ['seed', 'seconds', 'score', 'moves', 'round', 'prevSeconds', 'prevMoves', 'custom', 'customCode', 'friendMoves']) {
        urlObj.searchParams.delete(stale);
      }
      const queryStr = buildArenaChallengeQueryString(payload);
      const queryParams = new URLSearchParams(queryStr);
      queryParams.forEach((v, k) => urlObj.searchParams.set(k, v));
      const shareUrl = urlObj.toString();
      const title = buildArenaChallengeTitle(payload);
      const nav = navigator as Navigator & {
        share?: (data: { title?: string; text?: string; url?: string }) => Promise<void>;
        clipboard?: { writeText?: (text: string) => Promise<void> };
      };
      if (typeof nav.share === 'function') {
        try {
          await nav.share({ title, text: title, url: shareUrl });
          return true;
        } catch {
          // Fall through to clipboard copy when Web Share is dismissed/unsupported
        }
      }
      if (nav.clipboard && typeof nav.clipboard.writeText === 'function') {
        await nav.clipboard.writeText(`${title}\n${shareUrl}`);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  getLaunchCustomCode(): string | null {
    return this.getLaunchCustomPayload()?.code ?? null;
  }

  getLaunchCustomPayload(): LaunchCustomQuery | null {
    try {
      const search = window.location.search;
      if (this.consumedSearchCustom === search) return null;
      return parseCustomLaunchPayload(search);
    } catch {
      return null;
    }
  }

  consumeLaunchCustomCode(): void {
    try {
      this.consumedSearchCustom = window.location.search;
    } catch {
      this.consumedSearchCustom = '';
    }
  }

  async copyText(text: string): Promise<boolean> {
    try {
      const nav = navigator as Navigator & {
        clipboard?: { writeText?: (value: string) => Promise<void> };
      };
      if (nav.clipboard && typeof nav.clipboard.writeText === 'function') {
        await nav.clipboard.writeText(text);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  async readText(): Promise<string | null> {
    try {
      const nav = navigator as Navigator & {
        clipboard?: { readText?: () => Promise<string> };
      };
      if (nav.clipboard && typeof nav.clipboard.readText === 'function') {
        const value = await nav.clipboard.readText();
        return typeof value === 'string' && value.length > 0 ? value : null;
      }
      return null;
    } catch {
      return null;
    }
  }

  async checkContentSecurity(payload: UgcSecurityCheckPayload): Promise<UgcSecurityCheckResult> {
    if (!isStrictCustomShareCode(payload.code)) {
      return { ok: false, mode: 'blocked', reason: 'invalid-format' };
    }
    const hasFreeText = Boolean(payload.customText?.trim() || payload.authorName?.trim());
    if (!hasFreeText) {
      return { ok: true, mode: 'whitelist-structural' };
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return { ok: false, mode: 'blocked', reason: 'offline' };
    }
    // Fail closed if free-text fields are introduced without an online moderation endpoint.
    return { ok: false, mode: 'blocked', reason: 'service-unavailable' };
  }

  async openFeedback(req: FeedbackRequest): Promise<boolean> {
    const safeCode = normalizeCustomShareQueryParam(req.code);
    const reportText = sanitizeCustomShareText(
      `游戏：猫咪小电工 | 反馈来源：${req.source}${safeCode ? ` | 关卡码：${safeCode}` : ''}`,
      120,
    );
    return this.copyText(reportText);
  }

  async shareCustomLevel(payload: CustomLevelSharePayload): Promise<boolean> {
    try {
      const safeCode = normalizeCustomShareQueryParam(payload.code);
      if (!safeCode) return false;
      const urlObj = new URL(window.location.href);
      for (const stale of ['seed', 'seconds', 'score', 'moves', 'round', 'prevSeconds', 'prevMoves', 'custom', 'customCode', 'friendMoves']) {
        urlObj.searchParams.delete(stale);
      }
      const queryParams = new URLSearchParams(buildCustomChallengeQueryString(payload, safeCode));
      queryParams.forEach((v, k) => urlObj.searchParams.set(k, v));
      const shareUrl = urlObj.toString();
      const title = buildCustomChallengeTitle(payload, safeCode);
      const nav = navigator as Navigator & {
        share?: (data: { title?: string; text?: string; url?: string }) => Promise<void>;
        clipboard?: { writeText?: (value: string) => Promise<void> };
      };
      if (typeof nav.share === 'function') {
        try {
          await nav.share({ title, text: title, url: shareUrl });
          return true;
        } catch {
          // Fall through to clipboard copy
        }
      }
      if (nav.clipboard && typeof nav.clipboard.writeText === 'function') {
        await nav.clipboard.writeText(`${title}\n${shareUrl}`);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }
}
