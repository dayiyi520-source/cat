import { LEVELS, LEVELS_PER_REGION } from '@circuit/core/campaign';
import { generateLevel } from '@circuit/core/generate';
import {
  ACCESSORY_NAMES, CAT_SCENE_LINES, levelName, POSE_NAMES, REGION_NAMES, SKIN_NAMES, text,
} from '@circuit/core/i18n';
import type { TextKey } from '@circuit/core/i18n';
import { REGIONS } from '@circuit/core/levels';
import { canRotateTile, evaluate, score } from '@circuit/core/rules';
import type { Level, ToolKind } from '@circuit/core/rules';
import {
  CAT_ACCESSORIES, CAT_POSES, isItemUnlocked, loadProgress, SAVE_KEY, saveProgress, SKINS, TOOLS, totalStars,
} from '@circuit/core/save';
import type { CatPoseId, Progress, ProgressStore } from '@circuit/core/save';
import { GameSession } from '@circuit/core/session';
import { HOUSE_ITEMS } from '@circuit/core/house';
import type { Change, RunKind } from '@circuit/core/session';
import { findHint } from '@circuit/core/solver';
import type { PlatformAdapter, SoundName, TouchPoint } from './PlatformAdapter';

export interface HitRegion {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  clipY?: number;
  clipH?: number;
  onTap: () => void;
}

export interface FlashEffect {
  cell: number;
  color: string;
  ttl: number;
  maxTtl: number;
}

const CAT_POSE_ORDER: CatPoseId[] = ['idle', 'wave', 'salute', 'celebrate'];

function hashStr(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export class GameCore {
  readonly session: GameSession;
  ready = false;
  loadError = false;
  armedTool: ToolKind | null = null;
  workshopTab: 'bulbs' | 'gear' | 'poses' | 'tools' = 'bulbs';
  selectedCell = 0;
  hoveredRegionId: string | null = null;

  // Animations & timers
  visualAngles: number[] = [];
  flashes: FlashEffect[] = [];
  toastText = '';
  toastTtl = 0;

  homePoseIndex = 0;
  catPose: CatPoseId = 'idle';
  catPoseTtl = 0;
  clockMs = 0;
  litAt: Record<number, number> = {};
  flowStartedAt = -10000;
  comboCount = 0;
  comboTtl = 0;
  shakeTtl = 0;
  boxFlashTtl = 0;
  catBubbleText = '';
  catBubbleTtl = 0;
  private lastRegionSeen = -1;

  // Scroll state
  levelScrollY = 0;
  levelMaxScrollY = 0;
  workshopScrollY = 0;
  workshopMaxScrollY = 0;

  // Run state
  private runSeed = 0;
  runModifier = '';
  runFreeReviveUsed = false;
  runCoinsEarned = 0;
  doubleClaimed = false;
  private firstClearBeforeWin = true;
  private pendingOverlay: 'result' | 'fail' | null = null;
  private pendingOverlayTtl = 0;

  // Touch & hit regions
  private regions: HitRegion[] = [];
  private touchDownPt: TouchPoint | null = null;
  private touchLastPt: TouchPoint | null = null;
  private draggingScroll = false;

  constructor(private adapter: PlatformAdapter) {
    const store: ProgressStore = {
      read: () => this.adapter.loadData(SAVE_KEY),
      write: (v) => this.adapter.saveData(SAVE_KEY, v),
    };
    const progress: Progress = loadProgress(store);
    const zhMigrated = this.adapter.loadData('circuit-zh-v2');
    if (!zhMigrated) {
      progress.language = 'zh';
      this.adapter.saveData('circuit-zh-v2', '1');
    }

    this.session = new GameSession(progress, (p) => {
      if (!saveProgress(p, store)) {
        this.showToast(this.t('storageError'));
      }
    });

    const today = this.adapter.getDayKey();
    this.session.refreshDailyHints(today);
    this.session.refreshDailyChallenge(today);
    this.session.refreshDailyBox(today);
    this.session.openHome();
    this.adapter.setMuted(this.session.progress.muted);
    this.syncTitle();
    this.syncAnglesFromSession(true);

    this.session.subscribe((change) => this.onSessionChange(change));
  }

  t(key: TextKey, values?: Record<string, string | number>): string {
    return text(this.session.progress.language, key, values);
  }

  localizedLevel(): string {
    return this.session.running
      ? this.session.level.name
      : levelName(this.session.progress.language, this.session.level);
  }

  regionName(index: number): string {
    return REGION_NAMES[this.session.progress.language][index] ?? '';
  }

  skinName(id: string): string {
    return SKIN_NAMES[this.session.progress.language][id] ?? id;
  }

  accessoryName(id: string): string {
    return ACCESSORY_NAMES[this.session.progress.language][id] ?? id;
  }

  poseName(id: string): string {
    return POSE_NAMES[this.session.progress.language][id] ?? id;
  }

  private syncTitle(): void {
    this.adapter.setTitle(this.t('gameTitle'), this.session.progress.language);
  }

  private syncAnglesFromSession(snap = false): void {
    const tiles = this.session.level.tiles;
    if (snap || this.visualAngles.length !== tiles.length) {
      this.visualAngles = tiles.map((tile, i) => (canRotateTile(tile) ? this.session.rotations[i] : tile.initial) * 90);
    }
  }

  private onSessionChange(change: Change): void {
    this.adapter.setMuted(this.session.progress.muted);
    this.syncTitle();

    if (change.type === 'load' || change.type === 'restart' || change.type === 'shuffle') {
      this.armedTool = null;
      this.pendingOverlay = null;
      this.pendingOverlayTtl = 0;
      this.firstClearBeforeWin = !this.session.running && this.session.progress.stars[this.session.levelIndex] === 0;
      this.doubleClaimed = false;
      this.runCoinsEarned = 0;
      this.syncAnglesFromSession(true);
      this.selectedCell = Math.max(0, this.session.level.tiles.findIndex((t) => canRotateTile(t)));
      if (this.session.screen === 'game' && this.session.level.region !== this.lastRegionSeen) {
        this.lastRegionSeen = this.session.level.region;
        this.showCatSpeech(this.pickSceneLine(this.session.level.region), 'salute', 4.2);
      }
    }

    if (change.type === 'rotate' || change.type === 'undo') {
      this.play('rotate');
      const cells = change.cells ?? (change.cell !== undefined ? [change.cell] : []);
      for (const c of cells) {
        this.flashes.push({ cell: c, color: '#7dd3fc', ttl: 0.28, maxTtl: 0.28 });
      }
    }

    if (change.type === 'tool' && change.cell !== undefined) {
      this.flashes.push({ cell: change.cell, color: '#fbbf24', ttl: 0.42, maxTtl: 0.42 });
    }

    if (change.newlyLit?.length) {
      this.play('light');
      for (const c of change.newlyLit) {
        this.flashes.push({ cell: c, color: '#fde047', ttl: 0.45, maxTtl: 0.45 });
        this.litAt[c] = this.clockMs;
      }
      this.flowStartedAt = this.clockMs;
      if (change.newlyLit.length >= 2) {
        this.comboCount = change.newlyLit.length;
        this.comboTtl = 1.3;
        this.shakeTtl = this.session.progress.reducedMotion ? 0 : 0.18;
        this.catPose = 'celebrate';
        this.catPoseTtl = 1.4;
      }
      if (this.session.screen === 'game' && change.type !== 'win') {
        this.showCatSpeech(this.pickSceneLine(this.session.level.region), 'wave', 2.4);
      }
    }

    if (change.type === 'win') {
      if (this.session.level.goals.length >= 2) {
        this.comboCount = this.session.level.goals.length;
        this.comboTtl = 1.35;
        this.shakeTtl = this.session.progress.reducedMotion ? 0 : 0.18;
        this.catPose = 'celebrate';
        this.catPoseTtl = 1.6;
      }
      this.play('complete');
      this.armedTool = null;
      this.catPose = this.session.progress.catVictoryPose;
      if (this.session.running && this.session.run) {
        this.runCoinsEarned = 12 + this.session.run.stage * 3;
        if (this.session.run.kind === 'endless') this.session.recordEndless(this.session.run.streak);
        if (this.session.run.kind === 'daily') this.runCoinsEarned += this.session.markDailyClear(this.session.run.stage);
        this.session.addCoins(this.runCoinsEarned);
      } else {
        this.runCoinsEarned = this.firstClearBeforeWin ? 10 + this.session.earned * 3 : 4;
        this.session.addCoins(this.runCoinsEarned);
      }
      this.pendingOverlay = 'result';
      this.pendingOverlayTtl = this.session.progress.reducedMotion ? 0.08 : 0.55;
    }

    if (change.type === 'lose') {
      this.play('locked');
      this.armedTool = null;
      this.catPose = this.session.progress.catFailPose;
      if (this.session.run?.kind === 'endless') {
        this.session.recordEndless(this.session.run.streak);
      }
      this.pendingOverlay = 'fail';
      this.pendingOverlayTtl = this.session.progress.reducedMotion ? 0.05 : 0.3;
    }
  }

  openDailyBox(): void {
    const reward = this.session.openDailyBox();
    if (!reward) {
      this.showToast(this.t('boxClaimed'));
      return;
    }
    this.play('complete');
    this.boxFlashTtl = 1.1;
    this.showToast(this.t('boxReward', { power: reward.power, frag: reward.fragments }));
    this.catPose = 'celebrate';
    this.catPoseTtl = 2.2;
  }

  currentTheme(): string {
    if (this.session.running && this.session.run?.kind === 'endless') {
      // Endless changes scenery every 10 stages so a long run keeps evolving.
      const cycle = ['station', 'square', 'street', 'campus', 'storm', 'dawn'];
      return cycle[Math.floor(this.session.run.stage / 10) % cycle.length];
    }
    const keys = ['street', 'campus', 'station', 'square'] as const;
    return keys[this.session.level.region] ?? 'street';
  }

  openHouse(): void {
    this.play('select');
    this.session.setOverlay('house');
  }

  buyHouseItem(id: string): void {
    const item = HOUSE_ITEMS.find((entry) => entry.id === id);
    if (!item) return;
    if (this.session.progress.house.includes(id)) { this.showToast(this.t('houseOwned')); return; }
    if (this.session.buyHouseItem(id)) {
      this.play('complete');
      this.showToast(this.t('houseOwned'));
      return;
    }
    this.showToast(this.t('houseNeed', { count: Math.max(0, item.cost - this.session.progress.coins) }));
  }

  play(sound: SoundName): void {
    this.adapter.playSound(sound);
  }

  showToast(message: string): void {
    this.toastText = message;
    this.toastTtl = 2.5;
  }

  pickSceneLine(region: number): string {
    const lines = CAT_SCENE_LINES[this.session.progress.language][region] ?? CAT_SCENE_LINES[this.session.progress.language][0];
    return lines[Math.floor(Math.random() * lines.length)];
  }

  showCatSpeech(line: string, pose: CatPoseId = 'wave', durationSec = 3.8): void {
    this.catBubbleText = line;
    this.catBubbleTtl = durationSec;
    this.catPose = pose;
    this.catPoseTtl = Math.min(2.2, durationSec);
  }

  petHomeCat(): void {
    this.play('meow');
    this.homePoseIndex = (this.homePoseIndex + 1) % CAT_POSE_ORDER.length;
    this.catBubbleText = this.pickSceneLine(Math.floor(Math.random() * 4));
    this.catBubbleTtl = 4.5;
  }

  petGameCat(): void {
    this.play('meow');
    const pose = CAT_POSE_ORDER[1 + Math.floor(Math.random() * 3)];
    this.showCatSpeech(this.pickSceneLine(this.session.level.region), pose, 3.8);
  }

  currentHomePose(): CatPoseId {
    return CAT_POSE_ORDER[this.homePoseIndex % CAT_POSE_ORDER.length];
  }

  currentHeroLine(): string {
    if (this.catBubbleText && this.catBubbleTtl > 0) return this.catBubbleText;
    const currentLvl = Math.min(LEVELS.length, this.session.progress.lastLevel + 1);
    return this.pickSceneLine(Math.min(3, Math.floor((currentLvl - 1) / 30)));
  }

  update(dt: number): void {
    if (!this.ready) return;
    this.clockMs += dt * 1000;
    if (this.comboTtl > 0) this.comboTtl = Math.max(0, this.comboTtl - dt);
    if (this.shakeTtl > 0) this.shakeTtl = Math.max(0, this.shakeTtl - dt);
    if (this.boxFlashTtl > 0) this.boxFlashTtl = Math.max(0, this.boxFlashTtl - dt);

    // Smooth tile angles
    const reduced = this.session.progress.reducedMotion;
    const tiles = this.session.level.tiles;
    for (let i = 0; i < tiles.length; i++) {
      const target = (canRotateTile(tiles[i]) ? this.session.rotations[i] : tiles[i].initial) * 90;
      const cur = this.visualAngles[i] ?? target;
      if (reduced) {
        this.visualAngles[i] = target;
      } else {
        let diff = ((target - cur) % 360 + 540) % 360 - 180;
        if (Math.abs(diff) < 0.8) {
          this.visualAngles[i] = target;
        } else {
          // Prefer clockwise spin visual
          if (diff < -10) diff += 360;
          this.visualAngles[i] = cur + diff * Math.min(1, dt * 16);
        }
      }
    }

    // Flash decay
    if (this.flashes.length) {
      this.flashes = this.flashes
        .map((f) => ({ ...f, ttl: f.ttl - dt }))
        .filter((f) => f.ttl > 0);
    }

    // Toast / Speech / Pose decay
    if (this.toastTtl > 0) {
      this.toastTtl = Math.max(0, this.toastTtl - dt);
      if (this.toastTtl === 0) this.toastText = '';
    }
    if (this.catBubbleTtl > 0) {
      this.catBubbleTtl = Math.max(0, this.catBubbleTtl - dt);
      if (this.catBubbleTtl === 0) this.catBubbleText = '';
    }
    if (this.catPoseTtl > 0) {
      this.catPoseTtl = Math.max(0, this.catPoseTtl - dt);
      if (this.catPoseTtl === 0 && this.session.phase === 'playing') {
        this.catPose = this.session.hint ? 'salute' : 'idle';
      }
    }

    // Delayed result/fail modal reveal
    if (this.pendingOverlay && this.session.screen === 'game') {
      this.pendingOverlayTtl -= dt;
      if (this.pendingOverlayTtl <= 0) {
        const ov = this.pendingOverlay;
        this.pendingOverlay = null;
        if ((ov === 'result' && this.session.phase === 'won') || (ov === 'fail' && this.session.phase === 'lost')) {
          this.session.setOverlay(ov);
        }
      }
    }

    // Run countdown clock
    if (this.session.running && this.session.phase === 'playing' && this.session.timeLeft !== null) {
      this.session.tick(dt);
    }
  }

  // Hit-region registration
  clearRegions(): void {
    this.regions = [];
  }

  addRegion(region: HitRegion): void {
    this.regions.push(region);
  }

  private hitTest(pt: TouchPoint): HitRegion | null {
    for (let i = this.regions.length - 1; i >= 0; i--) {
      const r = this.regions[i];
      if (r.clipY !== undefined && r.clipH !== undefined) {
        if (pt.y < r.clipY || pt.y > r.clipY + r.clipH) continue;
      }
      if (pt.x >= r.x && pt.x <= r.x + r.w && pt.y >= r.y && pt.y <= r.y + r.h) {
        return r;
      }
    }
    return null;
  }

  handleTouchStart(pt: TouchPoint): void {
    this.touchDownPt = pt;
    this.touchLastPt = pt;
    this.draggingScroll = false;
  }

  handleTouchMove(pt: TouchPoint): void {
    const hit = this.hitTest(pt);
    this.hoveredRegionId = hit?.id ?? null;
    this.adapter.setCursor(hit ? 'pointer' : 'default');

    if (!this.touchDownPt || !this.touchLastPt) return;
    const totalDy = Math.abs(pt.y - this.touchDownPt.y);
    const stepDy = pt.y - this.touchLastPt.y;
    if (totalDy > 8 && (this.session.screen === 'levels' || this.session.overlay === 'skins')) {
      this.draggingScroll = true;
      this.applyScroll(-stepDy);
    }
    this.touchLastPt = pt;
  }

  handleTouchEnd(pt: TouchPoint): void {
    const wasDragging = this.draggingScroll;
    this.touchDownPt = null;
    this.touchLastPt = null;
    this.draggingScroll = false;
    if (wasDragging || !this.ready) return;

    const hit = this.hitTest(pt);
    if (hit) {
      hit.onTap();
    }
  }

  handleScroll(deltaY: number): void {
    if (!this.ready) return;
    if (this.session.screen === 'levels' || this.session.overlay === 'skins') {
      this.applyScroll(deltaY * 0.45);
    }
  }

  private applyScroll(delta: number): void {
    if (this.session.overlay === 'skins') {
      this.workshopScrollY = Math.max(0, Math.min(this.workshopMaxScrollY, this.workshopScrollY + delta));
    } else if (this.session.screen === 'levels') {
      this.levelScrollY = Math.max(0, Math.min(this.levelMaxScrollY, this.levelScrollY + delta));
    }
  }

  handleKeyDown(key: string): void {
    if (!this.ready) return;
    if (key === 'Escape') {
      if (this.armedTool) {
        this.armedTool = null;
        return;
      }
      if (this.session.overlay === 'result' || this.session.overlay === 'fail') {
        if (this.session.running) this.session.endRun(true);
        else this.session.openLevels();
      } else if (this.session.overlay) {
        this.session.setOverlay(null);
      } else if (this.session.screen === 'levels') {
        this.session.goBack();
      } else if (this.session.screen === 'game') {
        if (this.session.running) this.session.endRun(true);
        else this.session.openHome();
      }
    }
  }

  // User Actions
  openHome(): void {
    this.play('select');
    this.armedTool = null;
    if (this.session.running) this.session.endRun(true);
    else this.session.openHome();
  }

  openLevels(): void {
    this.play('select');
    this.armedTool = null;
    this.levelScrollY = Math.max(0, this.session.level.region * 195);
    this.session.openLevels();
  }

  goBackFromLevels(): void {
    this.play('select');
    this.session.goBack();
  }

  openWorkshop(tab?: 'bulbs' | 'gear' | 'poses' | 'tools'): void {
    this.play('select');
    if (tab) this.workshopTab = tab;
    this.workshopScrollY = 0;
    this.session.setOverlay('skins');
  }

  openSettings(): void {
    this.play('select');
    this.session.setOverlay('settings');
  }

  openHelp(): void {
    this.play('select');
    this.session.setOverlay('help');
  }

  closeOverlay(): void {
    this.play('select');
    this.session.setOverlay(null);
  }

  playCampaign(): void {
    this.play('select');
    this.armedTool = null;
    this.session.load(this.session.progress.lastLevel);
  }

  loadLevel(index: number): void {
    this.play('select');
    this.armedTool = null;
    this.session.load(index);
  }

  startRun(kind: RunKind): void {
    this.play('select');
    this.armedTool = null;
    this.runFreeReviveUsed = false;
    const today = this.adapter.getDayKey();
    if (kind === 'daily') {
      this.session.refreshDailyChallenge(today);
      this.runSeed = hashStr(today);
      const plan = this.stagePlan('daily', 0);
      this.runModifier = plan.modifier;
      this.session.startRun('daily', plan.level, { steps: plan.steps, time: plan.time }, 3);
    } else {
      this.runSeed = hashStr(`${today}-${this.adapter.now()}`);
      const plan = this.stagePlan('endless', 0);
      this.runModifier = plan.modifier;
      this.session.startRun('endless', plan.level, { steps: plan.steps, time: plan.time }, 0);
    }
  }

  openLeaderboard(): void {
    this.play('select');
    this.session.setOverlay('leaderboard' as any);
  }

  advanceRunStage(): void {
    if (!this.session.run) return;
    this.play('select');
    if (this.session.run.kind === 'daily' && this.session.run.stage + 1 >= this.session.run.total) {
      this.session.endRun(true);
      return;
    }
    const earnedStars = this.getAttemptStars();
    const bonusTime = this.session.run.kind === 'endless' ? (earnedStars >= 3 ? 15 : 8) : 0;
    const plan = this.stagePlan(this.session.run.kind, this.session.run.stage + 1);
    this.runModifier = plan.modifier;
    const nextTime = plan.time !== null ? Math.min(99, plan.time + bonusTime) : null;
    this.session.nextRunStage(plan.level, { steps: plan.steps, time: nextTime });
  }

  private stagePlan(kind: RunKind, index: number): { level: Level; steps: number; time: number | null; modifier: string } {
    let size: number;
    let bulbs: number;
    let obstacles: number;
    let locked = 0;
    let bridges = 0;
    let links = 0;
    let rocks = 0;
    let pits = 0;
    let seed: number;

    if (kind === 'daily') {
      const stage = Math.min(index, 2);
      size = [5, 6, 7][stage];
      bulbs = [2, 3, 4][stage];
      obstacles = [1, 1, 2][stage];
      locked = stage >= 1 ? 1 : 0;
      bridges = stage >= 2 ? 1 : 0;
      links = stage >= 2 ? 1 : 0;
      rocks = stage >= 1 ? 1 : 0;
      pits = stage >= 2 ? 1 : 0;
      seed = this.runSeed + index * 1013;
    } else {
      size = 4 + Math.min(3, Math.floor(index / 4));
      bulbs = 1 + Math.min(3, Math.floor(index / 3));
      obstacles = Math.min(2, Math.floor(index / 3));
      locked = index >= 1 ? Math.min(3, Math.floor(index / 2)) : 0;
      bridges = index >= 3 && size >= 5 ? 1 : 0;
      links = index >= 4 && size >= 5 ? Math.min(2, Math.floor((index - 2) / 3)) : 0;
      rocks = index >= 1 ? Math.min(2, Math.floor(index / 3)) : 0;
      pits = index >= 2 ? Math.min(2, Math.floor(index / 4)) : 0;
      seed = this.runSeed + index * 7919;
    }

    const pool = kind === 'daily' ? ['none', 'tight', 'crowded'] : ['none', 'tight', 'timed', 'crowded'];
    const modifier = pool[seed % pool.length] ?? 'none';
    if (modifier === 'crowded') obstacles += 1;
    const name = kind === 'daily' ? `${this.t('daily')} ${index + 1}` : `${this.t('endless')} ${index + 1}`;
    const region = Math.min(3, Math.max(0, size - 4));
    const level = generateLevel(seed, { size, bulbs, obstacles, rocks, pits, bridges, locked, links, name, region });
    const steps = modifier === 'tight'
      ? Math.max(level.reference + 3, Math.ceil(level.reference * 1.45))
      : Math.max(level.reference + 8, Math.ceil(level.reference * 1.9));
    const time = kind === 'endless'
      ? Math.max(20, 50 - index * 2)
      : modifier === 'timed' ? Math.max(35, level.reference * 4 + 18) : null;
    return { level, steps, time, modifier };
  }

  tapTile(index: number): void {
    if (!this.session.active) return;
    this.selectedCell = index;
    const tile = this.session.level.tiles[index];
    if (!tile) return;

    if (this.armedTool) {
      if (this.session.useTool(this.armedTool, index)) {
        this.play(this.armedTool);
        this.armedTool = null;
      } else {
        this.play('locked');
        this.showToast(this.t('selectToolTarget'));
      }
      return;
    }

    if (!this.session.rotate(index) && tile.kind !== 'empty') {
      this.play('locked');
      if (tile.locked) {
        this.showCatSpeech(this.t('ruleCampus'), 'salute', 2.8);
      } else if (tile.kind === 'rock') {
        this.showCatSpeech(this.t('toolDrillTip'), 'salute', 2.8);
      } else if (tile.kind === 'pit') {
        this.showCatSpeech(this.t('toolPatchTip'), 'salute', 2.8);
      }
    }
  }

  toggleTool(tool: ToolKind): void {
    this.play('select');
    if (!this.session.running) {
      this.armedTool = null;
      this.showToast(this.t('toolOnlyEndless'));
      return;
    }
    if (this.session.progress.tools[tool] <= 0) {
      this.armedTool = null;
      const label = this.t(tool === 'drill' ? 'toolDrill' : tool === 'patch' ? 'toolPatch' : 'toolWrench');
      this.showToast(this.t('noToolLeft', { tool: label }));
      this.openWorkshop('tools');
      return;
    }
    if (this.armedTool === tool) {
      this.armedTool = null;
    } else {
      this.armedTool = tool;
      const tipKey: TextKey = tool === 'drill' ? 'toolDrillTip' : tool === 'patch' ? 'toolPatchTip' : 'toolWrenchTip';
      this.showCatSpeech(this.t(tipKey), 'salute', 3.0);
    }
  }

  requestHint(): void {
    if (!this.session.active || this.session.hintBusy) return;
    this.armedTool = null;
    this.session.hintBusy = true;
    const rev = this.session.revision;
    try {
      const hint = findHint(this.session.level, this.session.rotations);
      this.session.hintBusy = false;
      if (this.session.applyHint(hint, rev)) {
        this.play('hint');
        this.catPose = 'salute';
      } else {
        this.showToast(this.t('hintError'));
      }
    } catch {
      this.session.hintBusy = false;
      this.showToast(this.t('hintError'));
    }
  }

  reviveRun(): void {
    const cost = this.runFreeReviveUsed ? 15 : 0;
    if (cost > 0 && this.session.progress.coins < cost) return;
    if (cost > 0) this.session.addCoins(-cost);
    this.runFreeReviveUsed = true;
    this.play('revive');
    this.session.extendRun({ steps: 8, time: this.session.run?.time ? 25 : undefined });
  }

  claimDoubleCoins(): void {
    if (this.doubleClaimed || this.runCoinsEarned <= 0) return;
    this.play('select');
    this.doubleClaimed = true;
    this.session.addCoins(this.runCoinsEarned);
    this.runCoinsEarned *= 2;
  }

  getAttemptStars(): number {
    return score(this.session.moves, this.session.level.reference, this.session.usedHint);
  }

  getLevelSubtitle(): string {
    const level = this.session.level;
    if (this.session.running && this.session.run) {
      const modTag = this.runModifier && this.runModifier !== 'none'
        ? ` · ${this.t(this.runModifier === 'tight' ? 'modTight' : this.runModifier === 'timed' ? 'modTimed' : 'modCrowded')}`
        : '';
      return `${this.t(this.session.run.kind)} · ${this.t('streak')} ${this.session.run.streak}${modTag}`;
    }
    const slot = level.id - level.region * LEVELS_PER_REGION;
    return `${this.regionName(level.region)} / ${String(slot).padStart(2, '0')}`;
  }

  getBoardHintGuideCell(): number | null {
    if (this.session.phase === 'won') return null;
    if (this.session.hint) return this.session.hint.cell;
    return null;
  }

  getDailyClearedCount(): number {
    return this.session.progress.dailyDay === this.adapter.getDayKey()
      ? this.session.progress.dailyCleared
      : 0;
  }

  getMetaSummary(): { stars: number; maxStars: number; cleared: number; total: number; coins: number; tools: Progress['tools']; regions: typeof REGIONS; skins: typeof SKINS; accessories: typeof CAT_ACCESSORIES; poses: typeof CAT_POSES; toolsCatalog: typeof TOOLS } {
    return {
      stars: totalStars(this.session.progress),
      maxStars: LEVELS.length * 3,
      cleared: this.session.progress.stars.filter((s) => s > 0).length,
      total: LEVELS.length,
      coins: this.session.progress.coins,
      tools: this.session.progress.tools,
      regions: REGIONS,
      skins: SKINS,
      accessories: CAT_ACCESSORIES,
      poses: CAT_POSES,
      toolsCatalog: TOOLS,
    };
  }

  evaluateSolvedSnapshot(): boolean {
    return evaluate(this.session.level, this.session.rotations).solved;
  }

  hasUnlockedAccessory(id: string, cost: number): boolean {
    return isItemUnlocked(this.session.progress, `acc:${id}`, cost);
  }

  hasUnlockedPose(id: string, cost: number): boolean {
    return isItemUnlocked(this.session.progress, `pose:${id}`, cost);
  }
}
