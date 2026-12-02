import { LEVELS, LEVELS_PER_REGION } from '@circuit/core/campaign';
import { generateLevel } from '@circuit/core/generate';
import {
  ACCESSORY_NAMES, CAT_SCENE_LINES, levelName, OUTFIT_NAMES, POSE_NAMES, REGION_NAMES, SKIN_NAMES, text,
} from '@circuit/core/i18n';
import type { TextKey } from '@circuit/core/i18n';
import { REGIONS } from '@circuit/core/levels';
import { canRotateTile, evaluate, score } from '@circuit/core/rules';
import type { Level, ToolKind } from '@circuit/core/rules';
import {
  CAT_ACCESSORIES, CAT_OUTFITS, CAT_POSES, isItemUnlocked, loadProgress, SAVE_KEY, saveProgress, SKINS, TOOLS, totalStars,
} from '@circuit/core/save';
import type { CatPoseId, Progress, ProgressStore } from '@circuit/core/save';
import { GameSession } from '@circuit/core/session';
import { CORE_ATTIC_IDS, HOUSE_ITEMS, houseProductionRates, nextCoreAtticItem } from '@circuit/core/house';
import type { Change, RunKind } from '@circuit/core/session';
import { computeWeatherEffects, cycleWeatherPreset, resolveWeather } from '@circuit/core/weather';
import type { WeatherEffects, WeatherState } from '@circuit/core/weather';
import { findHint } from '@circuit/core/solver';
import type { PlatformAdapter, SoundName, TouchPoint } from './PlatformAdapter';
import type { CatToolActionState, CatToolId, CatWeatherMood } from './CatVectorRenderer';

export interface ToolSequenceState {
  tool: ToolKind;
  cell: number;
  elapsed: number;
  duration: number;
  applied: boolean;
}

function mapToolToCatTool(tool: ToolKind): CatToolId {
  if (tool === 'drill') return 'drill';
  if (tool === 'wrench') return 'wrench';
  return 'screwdriver';
}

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

export interface SparkParticle {
  gx: number;
  gy: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  coreColor: string;
  ttl: number;
  maxTtl: number;
  kind: 'spark' | 'ring' | 'shard' | 'star';
  rot?: number;
  vrot?: number;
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
  workshopTab: 'house' | 'gear' | 'poses' | 'bulbs' | 'tools' = 'house';
  selectedCell = 0;
  hoveredRegionId: string | null = null;

  // Animations & timers
  visualAngles: number[] = [];
  flashes: FlashEffect[] = [];
  particles: SparkParticle[] = [];
  tilePopAt: Record<number, number> = {};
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
  houseCollectFlashTtl = 0;
  atticInteractId: string | null = null;
  atticInteractTtl = 0;
  catBubbleText = '';
  catBubbleTtl = 0;
  pulseToolHint: ToolKind | null = null;
  pulseToolHintTtl = 0;
  toolSequence: ToolSequenceState | null = null;
  armedGrabElapsed = 0;
  private houseSyncAccum = 0;
  private lastRegionSeen = -1;
  private lastTickSecond = -1;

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
  runToolEarned: ToolKind | null = null;
  runNewRecord = false;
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
    this.session.syncHouseProduction(this.adapter.now(), this.getWeatherEffects().efficiencyMultiplier);
    this.session.openHome();
    this.adapter.setMuted(this.session.progress.muted);
    this.syncTitle();
    this.syncAnglesFromSession(true);

    this.session.subscribe((change) => this.onSessionChange(change));
  }

  getWeatherState(): WeatherState {
    return resolveWeather(this.session.progress.weatherPreset, this.adapter.now());
  }

  hasWarmLamp(): boolean {
    return this.session.progress.house.includes('lamp');
  }

  getWeatherEffects(): WeatherEffects {
    return computeWeatherEffects(this.getWeatherState(), this.hasWarmLamp());
  }

  isCatWarmingByLamp(): boolean {
    const w = this.getWeatherState();
    return (w.weather === 'rain' || w.weather === 'snow') && this.hasWarmLamp() && this.session.screen === 'home';
  }

  getCatWeatherMood(): CatWeatherMood {
    const w = this.getWeatherState();
    return {
      weather: w.weather,
      timeOfDay: w.timeOfDay,
      warmingByLamp: this.isCatWarmingByLamp() && !this.atticInteractId,
    };
  }

  private weatherSpeechText(w: WeatherState): string {
    const lamp = this.hasWarmLamp();
    if (w.weather === 'rain') return this.t(lamp ? 'catWeatherRainWarm' : 'catWeatherRainCold');
    if (w.weather === 'snow') return this.t(lamp ? 'catWeatherSnowWarm' : 'catWeatherSnowCold');
    return this.t(w.timeOfDay === 'night' ? 'catWeatherNight' : 'catWeatherDay');
  }

  weatherLabel(w: WeatherState = this.getWeatherState()): string {
    if (w.weather === 'rain') return this.t('weatherRain');
    if (w.weather === 'snow') return this.t('weatherSnow');
    return this.t(w.timeOfDay === 'night' ? 'weatherNight' : 'weatherDay');
  }

  weatherIcon(w: WeatherState = this.getWeatherState()): string {
    if (w.weather === 'rain') return '🌧️';
    if (w.weather === 'snow') return '❄️';
    return w.timeOfDay === 'night' ? '🌙' : '☀️';
  }

  weatherTerrainTag(w: WeatherState = this.getWeatherState()): string {
    if (w.weather === 'rain') return this.t('weatherTagRain');
    if (w.weather === 'snow') return this.t('weatherTagSnow');
    return this.t(w.timeOfDay === 'night' ? 'weatherTagNight' : 'weatherTagDay');
  }

  cycleWeather(): void {
    this.play('select');
    const next = cycleWeatherPreset(this.session.progress.weatherPreset);
    this.session.setWeatherPreset(next);
    const resolved = this.getWeatherState();
    const toastKey: TextKey = resolved.weather === 'rain'
      ? 'weatherToastRain'
      : resolved.weather === 'snow'
        ? 'weatherToastSnow'
        : resolved.timeOfDay === 'night'
          ? 'weatherToastNight'
          : 'weatherToastDay';
    this.showToast(this.t(toastKey));
    const pose: CatPoseId = (resolved.weather === 'rain' || resolved.weather === 'snow') && this.hasWarmLamp()
      ? 'idle'
      : resolved.timeOfDay === 'day'
        ? 'wave'
        : 'idle';
    this.showCatSpeech(this.weatherSpeechText(resolved), pose, 4.2);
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

  outfitName(id: string): string {
    return OUTFIT_NAMES[this.session.progress.language][id] ?? id;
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

  private pushParticle(p: SparkParticle): void {
    if (this.session.progress.reducedMotion) return;
    if (this.particles.length >= 120) this.particles.shift();
    this.particles.push(p);
  }

  private cellGridPos(cell: number): { gx: number; gy: number } {
    const size = this.session.level.size || 4;
    return { gx: (cell % size) + 0.5, gy: Math.floor(cell / size) + 0.5 };
  }

  private spawnRotationSparks(cell: number): void {
    if (this.session.progress.reducedMotion) return;
    const { gx, gy } = this.cellGridPos(cell);
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI * 2 * i) / 6 + (Math.random() - 0.5) * 0.35;
      const r = 0.34;
      const tx = -Math.sin(a);
      const ty = Math.cos(a);
      this.pushParticle({
        gx: gx + Math.cos(a) * r,
        gy: gy + Math.sin(a) * r,
        vx: tx * 1.15 + Math.cos(a) * 0.55,
        vy: ty * 1.15 + Math.sin(a) * 0.55,
        size: 2.3 + Math.random() * 1.3,
        color: i % 2 === 0 ? '#38bdf8' : '#fde047',
        coreColor: '#ffffff',
        ttl: 0.28 + Math.random() * 0.1,
        maxTtl: 0.38,
        kind: 'spark',
      });
    }
  }

  private spawnSeamSparks(a: number, b: number, count = 5): void {
    if (this.session.progress.reducedMotion) return;
    const pa = this.cellGridPos(a);
    const pb = this.cellGridPos(b);
    const mx = (pa.gx + pb.gx) / 2;
    const my = (pa.gy + pb.gy) / 2;
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.8 + Math.random() * 1.7;
      this.pushParticle({
        gx: mx,
        gy: my,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        size: 2.6 + Math.random() * 1.6,
        color: i % 2 === 0 ? '#fde047' : '#38e8d8',
        coreColor: '#ffffff',
        ttl: 0.34 + Math.random() * 0.14,
        maxTtl: 0.48,
        kind: 'spark',
      });
    }
  }

  private spawnCellBurst(
    cell: number,
    count: number,
    palette: readonly string[],
    kind: SparkParticle['kind'] = 'spark',
    speed = 1.9,
  ): void {
    if (this.session.progress.reducedMotion) return;
    const { gx, gy } = this.cellGridPos(cell);
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
      const spd = speed * (0.45 + Math.random() * 0.8);
      this.pushParticle({
        gx,
        gy,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        size: kind === 'star' ? 3.8 + Math.random() * 1.8 : 2.8 + Math.random() * 1.7,
        color: palette[i % palette.length],
        coreColor: '#fffbeb',
        ttl: 0.38 + Math.random() * 0.22,
        maxTtl: 0.6,
        kind,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 9,
      });
    }
  }

  private spawnRing(cell: number, color: string, maxTtl = 0.42): void {
    if (this.session.progress.reducedMotion) return;
    const { gx, gy } = this.cellGridPos(cell);
    this.pushParticle({
      gx,
      gy,
      vx: 0,
      vy: 0,
      size: 0.42,
      color,
      coreColor: '#ffffff',
      ttl: maxTtl,
      maxTtl,
      kind: 'ring',
    });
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
      this.runToolEarned = null;
      this.runNewRecord = false;
      this.particles = [];
      this.tilePopAt = {};
      this.litAt = {};
      this.pulseToolHint = null;
      this.pulseToolHintTtl = 0;
      this.toolSequence = null;
      this.armedGrabElapsed = 0;
      this.lastTickSecond = -1;
      this.syncAnglesFromSession(true);
      this.selectedCell = Math.max(0, this.session.level.tiles.findIndex((t) => canRotateTile(t)));
      if (this.session.screen === 'game') {
        if (this.session.running && this.session.run?.kind === 'endless' && this.runModifier === 'tactical') {
          this.showCatSpeech(this.t('helpRule3'), 'salute', 3.4);
        } else if (this.session.level.region !== this.lastRegionSeen) {
          this.lastRegionSeen = this.session.level.region;
          this.showCatSpeech(this.pickSceneLine(this.session.level.region), 'salute', 4.2);
        }
      }
    }

    if (change.type === 'rotate' || change.type === 'undo') {
      this.play('rotate');
      const cells = change.cells ?? (change.cell !== undefined ? [change.cell] : []);
      for (const c of cells) {
        this.tilePopAt[c] = this.clockMs;
        this.flashes.push({ cell: c, color: '#7dd3fc', ttl: 0.28, maxTtl: 0.28 });
        this.spawnRotationSparks(c);
      }
      if (change.newlyPowered?.length) {
        this.flowStartedAt = this.clockMs;
        if (!change.newlyLit?.length) this.play('spark');
        if (change.newlyEdges?.length) {
          const poweredSet = new Set(change.newlyPowered);
          for (const [a, b] of change.newlyEdges) {
            if (poweredSet.has(a) || poweredSet.has(b)) {
              this.spawnSeamSparks(a, b, 5);
            }
          }
        }
        for (const c of change.newlyPowered) {
          this.flashes.push({ cell: c, color: '#fde047', ttl: 0.34, maxTtl: 0.34 });
        }
      }
    }

    if (change.type === 'tool' && change.cell !== undefined) {
      this.tilePopAt[change.cell] = this.clockMs;
      this.flashes.push({ cell: change.cell, color: '#fbbf24', ttl: 0.42, maxTtl: 0.42 });
      const tool = change.toolUsed;
      if (tool === 'drill') {
        this.spawnCellBurst(change.cell, 12, ['#fb923c', '#fde047', '#94a3b8'], 'shard', 2.4);
        this.spawnRing(change.cell, '#fb923c', 0.45);
      } else if (tool === 'patch') {
        this.spawnCellBurst(change.cell, 12, ['#34d399', '#6ee7b7', '#fde047'], 'shard', 2.1);
        this.spawnRing(change.cell, '#34d399', 0.45);
      } else {
        this.spawnCellBurst(change.cell, 10, ['#38bdf8', '#fde047', '#e0f2fe'], 'spark', 2.2);
        this.spawnRing(change.cell, '#38bdf8', 0.42);
      }
      if (change.newlyPowered?.length) {
        this.flowStartedAt = this.clockMs;
        for (const [a, b] of change.newlyEdges ?? []) {
          this.spawnSeamSparks(a, b, 5);
        }
      }
    }

    if (change.newlyLit?.length) {
      this.play('light');
      for (const c of change.newlyLit) {
        this.flashes.push({ cell: c, color: '#fde047', ttl: 0.45, maxTtl: 0.45 });
        this.litAt[c] = this.clockMs;
        this.spawnCellBurst(c, 12, ['#fde047', '#fb923c', '#fffbeb'], 'star', 2.3);
        this.spawnRing(c, '#fde047', 0.5);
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
      const weatherBonusPct = this.getWeatherEffects().powerBonusPct;
      if (this.session.running && this.session.run) {
        const modBonus = this.runModifier === 'tactical' || this.runModifier === 'timed' ? 6 : 0;
        this.runCoinsEarned = 12 + this.session.run.stage * 3 + modBonus;
        if (this.session.run.kind === 'endless') {
          if (this.session.run.streak > this.session.progress.bestEndless) {
            this.runNewRecord = true;
          }
          this.session.recordEndless(this.session.run.streak);
          if (this.session.run.streak % 3 === 0 || this.runModifier === 'tactical') {
            const pool: ToolKind[] = ['drill', 'patch', 'wrench'];
            const drop = pool[this.session.run.stage % pool.length];
            this.session.addTool(drop, 1);
            this.runToolEarned = drop;
          }
        }
        if (this.session.run.kind === 'daily') this.runCoinsEarned += this.session.markDailyClear(this.session.run.stage);
        if (weatherBonusPct > 0) {
          this.runCoinsEarned = Math.round(this.runCoinsEarned * (1 + weatherBonusPct / 100));
        }
        this.session.addCoins(this.runCoinsEarned);
      } else {
        this.runCoinsEarned = this.firstClearBeforeWin ? 10 + this.session.earned * 3 : 4;
        if (weatherBonusPct > 0) {
          this.runCoinsEarned = Math.round(this.runCoinsEarned * (1 + weatherBonusPct / 100));
        }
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
        if (this.session.run.streak > this.session.progress.bestEndless) {
          this.runNewRecord = true;
        }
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

  openDailyFeature(): void {
    const cleared = this.getDailyClearedCount();
    const canOpen = this.session.canOpenDailyBox;
    if (cleared < 3) {
      this.startRun('daily');
    } else if (canOpen) {
      this.openDailyBox();
    } else {
      this.showToast(this.t('boxClaimed'));
    }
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
    this.openWorkshop('house');
  }

  houseItemName(id: string): string {
    const map: Record<string, TextKey> = {
      feeder: 'houseFeeder',
      post: 'housePost',
      lamp: 'houseLamp',
      pinwheel: 'housePinwheel',
      cushion: 'houseCushion',
      shelf: 'houseShelf',
    };
    return this.t(map[id] ?? 'houseFeeder');
  }

  private furnitureSpeechLine(id: string): string {
    if (id === 'feeder') return this.t('atticActFeeder');
    if (id === 'post') return this.t('atticActPost');
    if (id === 'lamp') return this.t('atticActLamp');
    if (id === 'pinwheel') return this.t('atticActPinwheel');
    return this.pickSceneLine(Math.floor(Math.random() * 4));
  }

  getUnlockedHomePoses(): CatPoseId[] {
    const unlocked: CatPoseId[] = ['idle'];
    for (const item of HOUSE_ITEMS) {
      if (this.session.progress.house.includes(item.id) && !unlocked.includes(item.actionPose)) {
        unlocked.push(item.actionPose);
      }
    }
    for (const pose of CAT_POSES) {
      if (isItemUnlocked(this.session.progress, `pose:${pose.id}`, pose.costCoins) && !unlocked.includes(pose.id)) {
        unlocked.push(pose.id);
      }
    }
    return unlocked;
  }

  buyHouseItem(id: string): void {
    const item = HOUSE_ITEMS.find((entry) => entry.id === id);
    if (!item) return;
    if (this.session.progress.house.includes(id)) {
      this.interactFurniture(id);
      return;
    }
    const nextCore = nextCoreAtticItem(this.session.progress.house);
    if ((CORE_ATTIC_IDS as readonly string[]).includes(id) && nextCore && nextCore.id !== id) {
      this.play('locked');
      this.showToast(this.t('atticOrderHint', { item: this.houseItemName(nextCore.id) }));
      return;
    }
    if (this.session.buyHouseItem(id, this.adapter.now())) {
      this.play('complete');
      const poses = this.getUnlockedHomePoses();
      const idx = poses.indexOf(item.actionPose);
      if (idx >= 0) this.homePoseIndex = idx;
      this.catPose = item.actionPose;
      this.catPoseTtl = 3.0;
      this.houseCollectFlashTtl = 1.6;
      this.atticInteractId = id;
      this.atticInteractTtl = 2.4;
      this.catBubbleText = this.furnitureSpeechLine(id);
      this.catBubbleTtl = 4.6;
      this.showToast(`${this.houseItemName(id)} · ${this.t('houseOwned')}`);
      return;
    }
    this.play('locked');
    this.showToast(this.t('houseNeed', { count: Math.max(0, item.cost - this.session.progress.coins) }));
  }

  interactFurniture(id: string): void {
    const item = HOUSE_ITEMS.find((entry) => entry.id === id);
    if (!item) return;
    if (!this.session.progress.house.includes(id)) {
      this.openHouse();
      return;
    }
    this.play('meow');
    const poses = this.getUnlockedHomePoses();
    const idx = poses.indexOf(item.actionPose);
    if (idx >= 0) this.homePoseIndex = idx;
    this.catPose = item.actionPose;
    this.catPoseTtl = 2.6;
    this.atticInteractId = id;
    this.atticInteractTtl = 2.0;
    this.catBubbleText = this.furnitureSpeechLine(id);
    this.catBubbleTtl = 4.4;
  }

  collectHouseOutput(): void {
    const res = this.session.collectHouseOutput(this.adapter.now(), this.getWeatherEffects().efficiencyMultiplier);
    if (!res) {
      const rates = houseProductionRates(this.session.progress.house);
      this.play('select');
      this.showToast(this.t('atticRate', { coins: rates.coinsPerMin, shards: rates.shardsPerMin }));
      return;
    }
    this.play('complete');
    this.houseCollectFlashTtl = 1.4;
    this.catPose = 'celebrate';
    this.catPoseTtl = 2.2;
    if (res.forgedTool) {
      const toolLabel = this.t(res.forgedTool === 'drill' ? 'toolDrill' : res.forgedTool === 'patch' ? 'toolPatch' : 'toolWrench');
      this.showToast(this.t('atticForged', { tool: toolLabel }));
    } else if (res.shards > 0) {
      this.showToast(this.t('atticCollectBoth', { coins: res.coins, shards: res.shards }));
    } else {
      this.showToast(this.t('atticCollect', { coins: res.coins }));
    }
  }

  getAtticSummary(): {
    litCount: number;
    nextItem: ReturnType<typeof nextCoreAtticItem>;
    rates: { coinsPerMin: number; shardsPerMin: number };
    vaultCoins: number;
    vaultShards: number;
    toolFragments: number;
    actionsCount: number;
  } {
    const owned = this.session.progress.house;
    const litCount = CORE_ATTIC_IDS.filter((id) => owned.includes(id)).length;
    return {
      litCount,
      nextItem: nextCoreAtticItem(owned),
      rates: houseProductionRates(owned),
      vaultCoins: Math.floor(this.session.progress.houseVaultCoins),
      vaultShards: Math.floor(this.session.progress.houseVaultShards),
      toolFragments: this.session.progress.toolFragments,
      actionsCount: litCount,
    };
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
    const poses = this.getUnlockedHomePoses();
    this.homePoseIndex = (this.homePoseIndex + 1) % poses.length;
    this.catPose = poses[this.homePoseIndex];
    this.catPoseTtl = 2.4;
    const weather = this.getWeatherState();
    const litCore = CORE_ATTIC_IDS.filter((id) => this.session.progress.house.includes(id));
    if (weather.weather === 'rain' || weather.weather === 'snow') {
      if (this.homePoseIndex === 0) {
        this.catBubbleText = this.weatherSpeechText(weather);
        this.catPose = 'idle';
      } else if (litCore.length > 0) {
        const targetId = litCore[(this.homePoseIndex - 1) % litCore.length];
        this.atticInteractId = targetId;
        this.atticInteractTtl = 1.6;
        this.catBubbleText = this.furnitureSpeechLine(targetId);
      } else {
        this.catBubbleText = this.weatherSpeechText(weather);
      }
    } else if (litCore.length === 0) {
      this.catBubbleText = this.t('atticActDefault');
    } else if (this.homePoseIndex > 0) {
      const targetId = litCore[(this.homePoseIndex - 1) % litCore.length];
      this.atticInteractId = targetId;
      this.atticInteractTtl = 1.6;
      this.catBubbleText = this.furnitureSpeechLine(targetId);
    } else {
      this.catBubbleText = this.pickSceneLine(Math.floor(Math.random() * 4));
    }
    this.catBubbleTtl = 4.5;
  }

  petGameCat(): void {
    this.play('meow');
    const pose = CAT_POSE_ORDER[1 + Math.floor(Math.random() * 3)];
    this.showCatSpeech(this.pickSceneLine(this.session.level.region), pose, 3.8);
  }

  currentHomePose(): CatPoseId {
    if (this.session.screen === 'home' && this.catPoseTtl > 0) return this.catPose;
    const poses = this.getUnlockedHomePoses();
    return poses[this.homePoseIndex % poses.length] ?? 'idle';
  }

  currentHeroLine(): string {
    if (this.catBubbleText && this.catBubbleTtl > 0) return this.catBubbleText;
    const currentLvl = Math.min(LEVELS.length, this.session.progress.lastLevel + 1);
    return this.pickSceneLine(Math.min(3, Math.floor((currentLvl - 1) / 30)));
  }

  getCatToolAction(): CatToolActionState | undefined {
    if (this.toolSequence) {
      return {
        tool: mapToolToCatTool(this.toolSequence.tool),
        progress: Math.min(1, this.toolSequence.elapsed / this.toolSequence.duration),
      };
    }
    if (this.armedTool) {
      return {
        tool: mapToolToCatTool(this.armedTool),
        progress: Math.min(0.38, (this.armedGrabElapsed / 0.36) * 0.38),
        armed: true,
      };
    }
    return undefined;
  }

  update(dt: number): void {
    if (!this.ready) return;
    this.clockMs += dt * 1000;
    if (this.comboTtl > 0) this.comboTtl = Math.max(0, this.comboTtl - dt);
    if (this.shakeTtl > 0) this.shakeTtl = Math.max(0, this.shakeTtl - dt);
    if (this.boxFlashTtl > 0) this.boxFlashTtl = Math.max(0, this.boxFlashTtl - dt);
    if (this.houseCollectFlashTtl > 0) this.houseCollectFlashTtl = Math.max(0, this.houseCollectFlashTtl - dt);
    if (this.atticInteractTtl > 0) {
      this.atticInteractTtl = Math.max(0, this.atticInteractTtl - dt);
      if (this.atticInteractTtl === 0) this.atticInteractId = null;
    }
    this.houseSyncAccum += dt;
    if (this.houseSyncAccum >= 4) {
      this.houseSyncAccum = 0;
      if (this.session.progress.house.length > 0) {
        this.session.syncHouseProduction(this.adapter.now(), this.getWeatherEffects().efficiencyMultiplier);
      }
    }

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

    // Flash & particle decay
    if (this.flashes.length) {
      this.flashes = this.flashes
        .map((f) => ({ ...f, ttl: f.ttl - dt }))
        .filter((f) => f.ttl > 0);
    }
    if (this.particles.length) {
      const nextParticles: SparkParticle[] = [];
      for (const p of this.particles) {
        const ttl = p.ttl - dt;
        if (ttl <= 0) continue;
        const drag = Math.pow(0.18, dt);
        nextParticles.push({
          ...p,
          gx: p.gx + p.vx * dt,
          gy: p.gy + p.vy * dt,
          vx: p.vx * drag,
          vy: p.vy * drag + (p.kind === 'shard' ? 1.8 * dt : 0),
          rot: p.rot !== undefined && p.vrot !== undefined ? p.rot + p.vrot * dt : p.rot,
          ttl,
        });
      }
      this.particles = nextParticles;
    }

    // Toast / Speech / Pose / Tool Hint decay
    if (this.toastTtl > 0) {
      this.toastTtl = Math.max(0, this.toastTtl - dt);
      if (this.toastTtl === 0) this.toastText = '';
    }
    if (this.pulseToolHintTtl > 0) {
      this.pulseToolHintTtl = Math.max(0, this.pulseToolHintTtl - dt);
      if (this.pulseToolHintTtl === 0) this.pulseToolHint = null;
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

    if (this.armedTool) {
      this.armedGrabElapsed = Math.min(0.36, this.armedGrabElapsed + dt);
    }

    // Synchronized Cat Toolbox Grab -> Operate Sequence & Circuit Impact
    if (this.toolSequence) {
      this.toolSequence.elapsed += dt;
      const progress = this.toolSequence.elapsed / this.toolSequence.duration;
      if (!this.toolSequence.applied && progress >= 0.56) {
        this.toolSequence.applied = true;
        const { tool, cell } = this.toolSequence;
        if (this.session.useTool(tool, cell)) {
          this.play(tool);
          this.shakeTtl = this.session.progress.reducedMotion ? 0 : 0.14;
        }
      }
      if (this.toolSequence.elapsed >= this.toolSequence.duration) {
        this.toolSequence = null;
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

    // Run countdown clock (paused briefly during active tool strike, scaled by dynamic weather)
    const awaitingToolStrike = Boolean(this.toolSequence && !this.toolSequence.applied);
    if (!awaitingToolStrike && this.session.running && this.session.phase === 'playing' && this.session.timeLeft !== null) {
      const tickScale = this.getWeatherEffects().timeTickScale;
      this.session.tick(dt * tickScale);
      if (this.session.phase === 'playing' && this.session.overlay === null && this.session.timeLeft !== null && this.session.timeLeft <= 5 && this.session.timeLeft > 0) {
        const sec = Math.ceil(this.session.timeLeft);
        if (sec !== this.lastTickSecond) {
          this.lastTickSecond = sec;
          this.play('tick');
        }
      } else {
        this.lastTickSecond = -1;
      }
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
    this.toolSequence = null;
    if (this.session.running) this.session.endRun(true);
    else this.session.openHome();
  }

  openLevels(): void {
    this.play('select');
    this.armedTool = null;
    this.toolSequence = null;
    this.levelScrollY = Math.max(0, this.session.level.region * 195);
    this.session.openLevels();
  }

  goBackFromLevels(): void {
    this.play('select');
    this.session.goBack();
  }

  openWorkshop(tab?: 'house' | 'gear' | 'poses' | 'bulbs' | 'tools'): void {
    this.play('select');
    this.session.syncHouseProduction(this.adapter.now(), this.getWeatherEffects().efficiencyMultiplier);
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
    const bonusTime = this.session.run.kind === 'endless' ? (earnedStars >= 3 ? 15 : earnedStars === 2 ? 10 : 6) : 0;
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
    let modifier = 'none';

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
      const pool = ['none', 'tight', 'crowded'];
      modifier = pool[seed % pool.length] ?? 'none';
    } else {
      const isTactical = index > 0 && index % 4 === 3;
      size = 4 + Math.min(3, Math.floor(index / 4));
      bulbs = 1 + Math.min(3, Math.floor(index / 3));
      obstacles = Math.min(2, Math.floor(index / 3));
      locked = isTactical ? Math.max(2, Math.min(4, Math.floor(index / 2) + 1)) : (index >= 1 ? Math.min(3, Math.floor(index / 2)) : 0);
      bridges = (index >= 3 || isTactical) && size >= 5 ? 1 : 0;
      links = index >= 4 && size >= 5 ? Math.min(2, Math.floor((index - 2) / 3)) : 0;
      rocks = isTactical ? Math.max(1, Math.min(3, Math.floor(index / 3) + 1)) : (index >= 1 ? Math.min(2, Math.floor(index / 3)) : 0);
      pits = isTactical ? Math.max(1, Math.min(2, Math.floor(index / 4) + 1)) : (index >= 2 ? Math.min(2, Math.floor(index / 4)) : 0);
      seed = this.runSeed + index * 7919;
      if (isTactical) {
        modifier = 'tactical';
      } else {
        const pool = ['none', 'tight', 'timed', 'crowded'];
        modifier = pool[seed % pool.length] ?? 'none';
      }
    }

    if (modifier === 'crowded') {
      obstacles += 1;
      if (kind === 'endless' && size >= 5) rocks = Math.max(1, rocks);
    }

    // Dynamic weather terrain & time effects
    const eff = this.getWeatherEffects();
    obstacles = Math.max(0, obstacles + eff.obstacleDelta);
    pits = Math.max(0, Math.min(3, pits + eff.pitDelta));
    rocks = Math.max(0, Math.min(4, rocks + eff.rockDelta));
    locked = Math.max(0, Math.min(4, locked + eff.lockedDelta));

    const name = kind === 'daily' ? `${this.t('daily')} ${index + 1}` : `${this.t('endless')} ${index + 1}`;
    const region = Math.min(3, Math.max(0, size - 4));
    const level = generateLevel(seed, { size, bulbs, obstacles, rocks, pits, bridges, locked, links, name, region });
    const steps = modifier === 'tight'
      ? Math.max(level.reference + 3, Math.ceil(level.reference * 1.45))
      : Math.max(level.reference + 8, Math.ceil(level.reference * 1.9));
    const baseTime = kind === 'endless'
      ? Math.max(20, (modifier === 'timed' ? 42 : modifier === 'tactical' ? 52 : 48) - index * 2)
      : modifier === 'timed' ? Math.max(35, level.reference * 4 + 18) : null;
    const time = baseTime !== null ? Math.max(15, Math.min(99, baseTime + eff.timeDeltaSec)) : null;
    return { level, steps, time, modifier };
  }

  tapTile(index: number): void {
    if (!this.session.active) return;
    if (this.toolSequence && !this.toolSequence.applied) return;
    this.selectedCell = index;
    const tile = this.session.level.tiles[index];
    if (!tile) return;

    if (this.armedTool) {
      if (!this.session.canUseTool(this.armedTool, index)) {
        this.play('locked');
        this.showToast(this.t('selectToolTarget'));
        return;
      }
      const tool = this.armedTool;
      this.armedTool = null;
      this.pulseToolHint = null;
      if (this.session.progress.reducedMotion) {
        if (this.session.useTool(tool, index)) {
          this.play(tool);
        }
      } else {
        this.play('select');
        const speedScale = this.getWeatherEffects().toolSpeedScale;
        this.toolSequence = {
          tool,
          cell: index,
          elapsed: 0,
          duration: Math.max(0.42, Math.round((0.68 / speedScale) * 100) / 100),
          applied: false,
        };
        this.catPose = 'salute';
        this.catPoseTtl = 0.9;
      }
      return;
    }

    if (!this.session.rotate(index) && tile.kind !== 'empty') {
      this.play('locked');
      if (tile.locked || (tile.linkGroup ?? 0) > 0) {
        this.showCatSpeech(this.t('ruleCampus'), 'salute', 2.8);
        if (this.session.running) {
          this.pulseToolHint = 'wrench';
          this.pulseToolHintTtl = 1.8;
        }
      } else if (tile.kind === 'rock') {
        this.showCatSpeech(this.t('toolDrillTip'), 'salute', 2.8);
        if (this.session.running) {
          this.pulseToolHint = 'drill';
          this.pulseToolHintTtl = 1.8;
        }
      } else if (tile.kind === 'pit') {
        this.showCatSpeech(this.t('toolPatchTip'), 'salute', 2.8);
        if (this.session.running) {
          this.pulseToolHint = 'patch';
          this.pulseToolHintTtl = 1.8;
        }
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
    const label = this.t(tool === 'drill' ? 'toolDrill' : tool === 'patch' ? 'toolPatch' : 'toolWrench');
    if (this.session.progress.tools[tool] <= 0) {
      this.armedTool = null;
      this.showToast(this.t('noToolLeft', { tool: label }));
      this.openWorkshop('tools');
      return;
    }
    const hasTarget = this.session.level.tiles.some((_t, idx) => this.session.canUseTool(tool, idx));
    if (!hasTarget) {
      this.armedTool = null;
      this.showToast(this.t('toolNoTarget', { tool: label }));
      return;
    }
    if (this.armedTool === tool) {
      this.armedTool = null;
    } else {
      this.armedTool = tool;
      this.armedGrabElapsed = 0;
      this.pulseToolHint = null;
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
        if (hint) {
          this.spawnRing(hint.cell, '#38e8d8', 0.55);
          this.showCatSpeech(this.t('hintGuideTip', { turns: hint.turns }), 'salute', 3.4);
        }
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
      const modKey: TextKey | null = this.runModifier === 'tight'
        ? 'modTight'
        : this.runModifier === 'timed'
          ? 'modTimed'
          : this.runModifier === 'crowded'
            ? 'modCrowded'
            : this.runModifier === 'tactical'
              ? 'modTactical'
              : null;
      const modTag = modKey ? ` · ${this.t(modKey)}` : '';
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

  getMetaSummary(): { stars: number; maxStars: number; cleared: number; total: number; coins: number; tools: Progress['tools']; regions: typeof REGIONS; skins: typeof SKINS; accessories: typeof CAT_ACCESSORIES; outfits: typeof CAT_OUTFITS; poses: typeof CAT_POSES; toolsCatalog: typeof TOOLS } {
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
      outfits: CAT_OUTFITS,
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

  hasUnlockedOutfit(id: string, cost: number): boolean {
    return isItemUnlocked(this.session.progress, `outfit:${id}`, cost);
  }

  hasUnlockedPose(id: string, cost: number): boolean {
    return isItemUnlocked(this.session.progress, `pose:${id}`, cost);
  }
}
