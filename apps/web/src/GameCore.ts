import { LEVELS, LEVELS_PER_REGION } from '@circuit/core/campaign';
import { arenaSeedForDay, endlessStageProfile, generateArenaLevel, generateLevel } from '@circuit/core/generate';
import {
  ACCESSORY_NAMES, CAMPAIGN_NARRATIVE_LINES, CAT_SCENE_LINES, levelName, OUTFIT_NAMES, POSE_NAMES, REGION_NAMES,
  SKIN_NAMES, text,
} from '@circuit/core/i18n';
import type { TextKey } from '@circuit/core/i18n';
import { REGIONS } from '@circuit/core/levels';
import { canRotateTile, DIRECTIONS, evaluate, isRotatable, score, tilePorts } from '@circuit/core/rules';
import type { Level, ToolKind } from '@circuit/core/rules';
import {
  CAT_ACCESSORIES, CAT_OUTFITS, CAT_POSES, DAILY_HINTS, calendarDayDiff, isItemUnlocked, isSkinUnlocked, loadProgress, SAVE_KEY,
  saveProgress, SKINS, SMELTER_FALLBACK_SHARD_COST, SMELTER_RECIPES, TOOLS, TUTORIAL_FLAGS, totalStars, weekStartKey,
} from '@circuit/core/save';
import type {
  ArenaRecordEntry, CatPoseId, DisclosureKey, FriendChallengeRecord, Progress, ProgressStore, SmelterRecipe,
  TownOrderLogEntry,
} from '@circuit/core/save';
import { GameSession } from '@circuit/core/session';
import {
  CAT_HOUSE_TECH_TREE, CORE_ATTIC_IDS, HOUSE_ITEMS, TOWN_DISTRICTS, calculateCityElectrificationPct, findTechNodeUnlockItem,
  getDailyTownRequests, getTownRequestById, houseDailyCaps, houseProductionRates, nextCoreAtticItem, nextDayKey,
} from '@circuit/core/house';
import type {
  CatHouseTechTreeBuffs, TechTreeNodeState, TownDistrictId, TownOrderSummary, TownRequest,
} from '@circuit/core/house';
import type { Change, RunKind } from '@circuit/core/session';
import {
  WEATHER_BACKDROP_MAP, computeWeatherEffects, getWeatherBackdrop, resolveWeather, tomorrowWeatherForecast,
} from '@circuit/core/weather';
import type { WeatherBackdropSpec, WeatherEffects, WeatherKey, WeatherPreset, WeatherState } from '@circuit/core/weather';
import {
  AD_CONFIG, AD_PLACEMENT_CAPS, markPlacement, markRewarded,
  placementReady, placementUsed, refreshAdDay, rewardedReady,
} from '@circuit/core/ads';
import { Tracker } from '@circuit/core/analytics';
import type { AdPlacement } from '@circuit/core/ads';
import type { AnalyticsEvent } from '@circuit/core/analytics';
import {
  applyRunUpgrade, createRunUpgradeState, maxedRunUpgrades, rollRunUpgrades, upgradeDefinition,
} from '@circuit/core/upgrades';
import type { RunUpgradeId, RunUpgradeState } from '@circuit/core/upgrades';
import {
  ACHIEVEMENTS, FIRST_WEEK_QUESTS, WEEKLY_LOOP_GOALS, campaignClearedCount,
  campaignMilestoneProgress, claimableGoals, crossedCampaignMilestone, goalState, unlockedCampaignMilestones,
  weeklyGoalState,
} from '@circuit/core/goals';
import type { CampaignMilestoneDef, CampaignMilestoneProgress, GoalReward } from '@circuit/core/goals';
import { drawArenaShareCard, drawCustomShareCard, drawShareCard } from './ShareCard';
import {
  calculateArenaStageReward, calculateCampaignStageReward, calculateDailyStageReward, calculateEndlessStageReward, ECONOMY_WEIGHTS,
  HOUSE_EXPANSION, PRESTIGE, WEEKLY_ATTENDANCE_TARGET, WEEKLY_MID_MILESTONE_DAY,
} from '@circuit/core/economy';
import { findHint } from '@circuit/core/solver';
import {
  buildCustomDraftSlot, canCarryRelayMechanic, compileCustomDraft, createDefaultCustomVault,
  createEmptyCustomDraft, createRandomCustomDraft, CUSTOM_DRAFT_SLOT_COUNT, decodeCustomLevel,
  evaluateCustomDraftPreview, isStrictCustomShareCode, resizeCustomDraft, sanitizeCustomCellDraft,
  sanitizeCustomDraft, sanitizeCustomVault,
} from '@circuit/core/custom';
import type {
  CompileCustomFailure, CustomDraftPreview, CustomDraftVault, CustomGridSize, CustomLevelDraft,
  CustomPaletteKind,
} from '@circuit/core/custom';
import {
  buildArenaChallengeQueryString, buildArenaChallengeTitle, buildCustomChallengeQueryString,
  buildCustomChallengeTitle, LOGICAL_HEIGHT, LOGICAL_WIDTH, SAFE_TOP,
} from './PlatformAdapter';
import type {
  ChallengeSharePayload, FeedbackRequest, LaunchChallengeQuery, PlatformAdapter, SoundName, TouchPoint,
  UgcSecurityRejectReason,
} from './PlatformAdapter';
import type { CatShockKind, CatToolActionState, CatToolId, CatWeatherMood } from './CatVectorRenderer';

export type EditorTool =
  | CustomPaletteKind
  | 'rotate'
  | 'lock'
  | 'link'
  | 'switch'
  | 'gate'
  | 'link1'
  | 'link2'
  | 'switch1'
  | 'gate1'
  | 'switch2'
  | 'gate2'
  | 'clearMod';

export interface ToolSequenceState {
  tool: ToolKind;
  cell: number;
  elapsed: number;
  duration: number;
  applied: boolean;
}

/** C major pentatonic ratios (C5 -> D5 -> E5 -> G5 -> A5 -> C6) relative to G5 (783.99 Hz). */
export const LIGHT_PENTATONIC_RATIOS = [0.6674, 0.7492, 0.8409, 1.0, 1.1225, 1.3348] as const;

function mapToolToCatTool(tool: ToolKind): CatToolId {
  if (tool === 'drill') return 'drill';
  if (tool === 'wrench') return 'wrench';
  return 'screwdriver';
}

export interface TownDistrictStatus {
  index: number;
  id: TownDistrictId;
  name: string;
  cleared: number;
  dailyOrders: number;
  progressPct: number;
  total: number;
  lit: boolean;
  active: boolean;
}

export interface TownStatus {
  pct: number;
  districts: TownDistrictStatus[];
  currentDistrict: TownDistrictStatus;
  allLit: boolean;
  houseLitCount: number;
  houseTotal: number;
}

export interface HitRegion {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  clipY?: number;
  clipH?: number;
  cursor?: 'pointer' | 'default';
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

export interface WeeklyGoldParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  ttl: number;
  maxTtl: number;
  rot: number;
  vrot: number;
  kind: 'star' | 'coin' | 'spark';
}

export type HouseParticleKind = 'glow' | 'sparkle' | 'ring' | 'star' | 'orb';

export interface HouseParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  glowColor: string;
  ttl: number;
  maxTtl: number;
  rot: number;
  vrot: number;
  kind: HouseParticleKind;
  gravity: number;
  drag: number;
  itemId: string;
}

export interface MechanicGuidePair {
  from: number;
  to: number;
  color?: 'red' | 'blue' | 'link' | 'switch';
}

export interface MechanicGuideState {
  kind: 'link' | 'oneWay' | 'switch' | 'color';
  cells: number[];
  pairs: MechanicGuidePair[];
  ttl: number;
  maxTtl: number;
}

export interface SwitchPulseArc {
  fromCell: number;
  toCell: number;
  pairId: number;
  elapsed: number;
  duration: number;
  opened: boolean;
}

export interface OrderEnergyParticle {
  sx: number;
  sy: number;
  cx: number;
  cy: number;
  tx: number;
  ty: number;
  x: number;
  y: number;
  delay: number;
  elapsed: number;
  duration: number;
  size: number;
  color: string;
  glowColor: string;
  trail: { x: number; y: number }[];
  arrived: boolean;
  fadeTtl: number;
  targetKind: 'home-tech' | 'modal-tech' | 'home-house';
}

export interface HouseParticleTheme {
  readonly palette: readonly string[];
  readonly glowColor: string;
  readonly ringColor: string;
  readonly primaryKind: HouseParticleKind;
  readonly secondaryKind: HouseParticleKind;
  readonly count: number;
  readonly upwardLift: number;
  readonly gravity: number;
}

const HOUSE_PARTICLE_THEMES: Record<string, HouseParticleTheme> = {
  feeder: {
    palette: ['#fb923c', '#fde047', '#34d399', '#fffbeb'],
    glowColor: '#fb923c',
    ringColor: '#34d399',
    primaryKind: 'glow',
    secondaryKind: 'orb',
    count: 24,
    upwardLift: 58,
    gravity: 45,
  },
  post: {
    palette: ['#fb7185', '#f59e0b', '#fde68a', '#ffffff'],
    glowColor: '#fb7185',
    ringColor: '#f59e0b',
    primaryKind: 'sparkle',
    secondaryKind: 'orb',
    count: 20,
    upwardLift: 52,
    gravity: 110,
  },
  lamp: {
    palette: ['#fef08a', '#fbbf24', '#fffbeb', '#fde047'],
    glowColor: '#fbbf24',
    ringColor: '#fde047',
    primaryKind: 'glow',
    secondaryKind: 'orb',
    count: 26,
    upwardLift: 64,
    gravity: -18,
  },
  pinwheel: {
    palette: ['#fde047', '#38bdf8', '#f472b6', '#a78bfa', '#ffffff'],
    glowColor: '#38bdf8',
    ringColor: '#a78bfa',
    primaryKind: 'star',
    secondaryKind: 'sparkle',
    count: 28,
    upwardLift: 46,
    gravity: 55,
  },
  cushion: {
    palette: ['#fda4af', '#fbcfe8', '#fff1f2', '#fde047'],
    glowColor: '#fda4af',
    ringColor: '#f472b6',
    primaryKind: 'glow',
    secondaryKind: 'star',
    count: 22,
    upwardLift: 54,
    gravity: 25,
  },
  shelf: {
    palette: ['#38bdf8', '#fbbf24', '#bae6fd', '#fef08a'],
    glowColor: '#38bdf8',
    ringColor: '#fbbf24',
    primaryKind: 'sparkle',
    secondaryKind: 'star',
    count: 22,
    upwardLift: 50,
    gravity: 65,
  },
  flywheel: {
    palette: ['#34d399', '#fde047', '#6ee7b7', '#ffffff'],
    glowColor: '#10b981',
    ringColor: '#34d399',
    primaryKind: 'sparkle',
    secondaryKind: 'star',
    count: 24,
    upwardLift: 54,
    gravity: 35,
  },
  collector: {
    palette: ['#38bdf8', '#c084fc', '#fde047', '#ffffff'],
    glowColor: '#38bdf8',
    ringColor: '#c084fc',
    primaryKind: 'star',
    secondaryKind: 'orb',
    count: 24,
    upwardLift: 54,
    gravity: 40,
  },
  expansion: {
    palette: ['#38bdf8', '#fde047', '#34d399', '#ffffff'],
    glowColor: '#38bdf8',
    ringColor: '#fde047',
    primaryKind: 'sparkle',
    secondaryKind: 'orb',
    count: 26,
    upwardLift: 56,
    gravity: 60,
  },
  prestige: {
    palette: ['#c084fc', '#fde047', '#f472b6', '#ffffff'],
    glowColor: '#a78bfa',
    ringColor: '#fde047',
    primaryKind: 'star',
    secondaryKind: 'glow',
    count: 28,
    upwardLift: 58,
    gravity: 45,
  },
};

const CAT_POSE_ORDER: CatPoseId[] = ['idle', 'wave', 'salute', 'celebrate'];

function hashStr(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export const WORKSHOP_UNLOCK_LEVEL = 5;
export const EDITOR_UNLOCK_LEVEL = 20;
export const HINT_COIN_COST = 20;
export const STARTER_POWER_GRANT = 30;

export class GameCore {
  readonly session: GameSession;
  readonly workshopUnlockLevel = WORKSHOP_UNLOCK_LEVEL;
  readonly editorUnlockLevel = EDITOR_UNLOCK_LEVEL;
  ready = false;
  loadError = false;
  splashActive = false;
  splashFirstBoot = false;
  splashElapsedSec = 0;
  splashDurationSec = 0.55;
  armedTool: ToolKind | null = null;
  workshopTab: 'house' | 'gear' | 'poses' | 'bulbs' | 'tools' = 'house';
  houseSubTab: 'station' | 'tech' | 'upgrade' = 'station';
  selectedCell = 0;
  hoveredRegionId: string | null = null;
  coachCell: number | null = null;
  coachTtl = 0;
  mechanicGuide: MechanicGuideState | null = null;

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
  winSurgeTtl = 0;
  readonly winSurgeDuration = 0.45;
  focusedSwitchPair: { id: number; originCell: number; ttl: number; maxTtl: number } | null = null;
  focusedLinkGroup: { group: number; originCell: number; ttl: number; maxTtl: number } | null = null;
  switchPulseArcs: SwitchPulseArc[] = [];
  private prevPitLeaks = new Set<number>();
  private prevMixedCells = new Set<number>();
  private prevLitSwitches = new Set<number>();
  catShockKind: CatShockKind | null = null;
  catShockTtl = 0;
  catShockCell: number | null = null;
  unlockedMilestoneCard: CampaignMilestoneDef | null = null;
  unlockedDailyResidentCard: TownRequest | null = null;
  milestoneCardModal: {
    title: string;
    badge: string;
    district: TownDistrictId;
    residentId: string;
    residentName: string;
    quote: string;
    footer: string;
  } | null = null;
  lastLightPitchScale = 1;
  comboCount = 0;
  comboTtl = 0;
  shakeTtl = 0;
  boxFlashTtl = 0;
  houseCollectFlashTtl = 0;
  smelterIndex = 0;
  smelterFlashTtl = 0;
  atticInteractId: string | null = null;
  atticInteractTtl = 0;
  catBubbleText = '';
  catBubbleSpeaker = '';
  catBubbleQuote = '';
  catBubbleResidentId: string | null = null;
  catBubbleResidentIndex: number | null = null;
  catBubbleTtl = 0;
  pulseToolHint: ToolKind | null = null;
  pulseToolHintTtl = 0;
  toolSequence: ToolSequenceState | null = null;
  armedGrabElapsed = 0;
  weeklyAnimFromRatio = 0;
  weeklyAnimToRatio = 0;
  weeklyAnimElapsed = 0;
  weeklyAnimDuration = 0;
  weeklyPendingGrowthFrom: number | null = null;
  weeklyPendingGoldenOnComplete = false;
  weeklyGoldBurstTtl = 0;
  weeklyGoldBurstDuration = 1.9;
  weeklyParticles: WeeklyGoldParticle[] = [];
  houseParticles: HouseParticle[] = [];
  houseNodeGlowTtl: Record<string, number> = {};
  orderEnergyParticles: OrderEnergyParticle[] = [];
  orderArrivalSparks: HouseParticle[] = [];
  pendingOrderEnergyTransfer = false;
  pendingDailyDistrictClimax = false;
  dailyClimaxTtl = 0;
  readonly dailyClimaxDuration = 2.6;
  homeHouseArcGlowTtl = 0;
  techButtonGlowTtl = 0;
  pendingAtticCollectTarget: 'all' | 'coins' | 'shards' = 'all';
  private atticCollectBusy = false;
  private weeklyMakeupBusy = false;
  private dailyRewardBusy = false;
  doubleBurstTtl = 0;
  readonly doubleBurstDuration = 2.0;
  doubleBurstKind: 'attic' | 'daily' = 'attic';
  doubleBurstValues = { coins: 0, shards: 0, hours: 0 };
  doubleBurstParticles: {
    x: number;
    y: number;
    vx: number;
    vy: number;
    rot: number;
    vrot: number;
    kind: 'coin' | 'shard' | 'spark' | 'clock';
    size: number;
    alpha: number;
  }[] = [];
  private dailyClimaxChimeStep = 0;
  private orderEnergyArrivalPending = false;
  private orderHouseArrivalPending = false;
  pendingStarterPowerBubble = false;
  private pendingDailyDistrictBubble: string | null = null;
  private viewportWidth = LOGICAL_WIDTH;
  private viewportHeight = LOGICAL_HEIGHT;
  private viewportSafeTop = SAFE_TOP;
  private houseSyncAccum = 0;
  private lastRegionSeen = -1;
  private lastTickSecond = -1;

  // Scroll & district selection state
  levelScrollY = 0;
  levelMaxScrollY = 0;
  levelRegionIndex = 0;
  workshopScrollY = 0;
  workshopMaxScrollY = 0;
  techScrollY = 0;
  techMaxScrollY = 0;
  progressTab: 'weekly' | 'quests' | 'achievements' | 'collection' = 'quests';
  progressScrollY = 0;
  progressMaxScrollY = 0;
  dailySection: 'today' | 'log' | 'week' | 'arena' = 'today';
  dailyOrderTab: 'today' | 'log' = 'today';
  dailyLogSubTab: 'history' | 'album' = 'history';
  selectedResidentId: string | null = null;
  dailyTodayScrollY = 0;
  dailyTodayMaxScrollY = 0;
  dailyLogScrollY = 0;
  dailyLogMaxScrollY = 0;
  dashboardVisible = false;
  introPage = 0;

  // Run state
  private runSeed = 0;
  runModifier = '';
  runFreeReviveUsed = false;
  runUpgradeRerollUsed = false;
  bulbStepRefundedThisStage = 0;
  runUpgradeState: RunUpgradeState = createRunUpgradeState();
  upgradeChoices: RunUpgradeId[] = [];
  runCoinsEarned = 0;
  runShardsEarned = 0;
  runToolEarned: ToolKind | null = null;
  runNewRecord = false;
  doubleClaimed = false;
  dailyStageWeather: WeatherPreset | null = null;
  dailyBoxClaimReward: { power: number; fragments: number } | null = null;
  arenaChallengeSeed: number | null = null;
  arenaFriendTarget: LaunchChallengeQuery | null = null;
  arenaChallengeRound = 1;
  arenaChallengeReplied = false;
  arenaElapsedSeconds = 0;
  arenaIsOfficialClear = false;
  arenaIsPracticeClear = false;
  arenaRewardKind: 'first' | 'record' | 'cap' | 'none' = 'none';
  arenaRecordDeltaSeconds = 0;
  private handledChallengeKey = '';
  private readonly customDraftStorageKey = 'circuit-custom-draft-v1';
  private readonly customVaultStorageKey = 'circuit-custom-vault-v2';
  editorDraft: CustomLevelDraft = createEmptyCustomDraft(4);
  editorVault: CustomDraftVault = createDefaultCustomVault(this.editorDraft);
  editorPaletteTab: 'base' | 'adv' = 'base';
  editorTool: EditorTool = 'elbow';
  editorPreview: CustomDraftPreview = evaluateCustomDraftPreview(this.editorDraft);
  editorShareCode: string | null = null;
  editorSharePar: number | null = null;
  editorShareBestMoves: number | null = null;
  editorCodeModalOpen = false;
  editorVaultModalOpen = false;
  editorGuideModalOpen = false;
  editorRulesModalOpen = false;
  editorCodeModalTab: 'share' | 'import' = 'import';
  editorCodeInput = '';
  editorCodeError: string | null = null;
  ugcShareDegradedReason: UgcSecurityRejectReason | null = null;
  private ugcVerifiedShareCode: string | null = null;
  customPlayCode: string | null = null;
  customPlayIsAuthor = false;
  customFriendBestMoves: number | null = null;
  customChallengeRound = 1;
  customChallengeReplied = false;
  customPlayTimeLimit: number | null = null;
  private customActiveLevel: Level | null = null;
  private handledCustomKey = '';
  private firstClearBeforeWin = true;
  private pendingOverlay: 'result' | 'fail' | null = null;
  private pendingOverlayTtl = 0;
  private readonly tracker: Tracker;
  private levelStartedAt = 0;

  // Touch & hit regions
  private regions: HitRegion[] = [];
  private touchDownPt: TouchPoint | null = null;
  private touchLastPt: TouchPoint | null = null;
  draggingScroll = false;
  pressedRegionId: string | null = null;
  tapPulseId: string | null = null;
  tapPulseTtl = 0;
  readonly tapPulseDuration = 0.22;
  soundSwitchPos = 1;
  motionSwitchPos = 0;

  constructor(private adapter: PlatformAdapter) {
    const store: ProgressStore = {
      read: () => this.adapter.loadData(SAVE_KEY),
      write: (v) => this.adapter.saveData(SAVE_KEY, v),
    };
    const progress: Progress = loadProgress(store);

    this.session = new GameSession(progress, (p) => {
      if (!saveProgress(p, store)) {
        this.showToast(this.t('storageError'));
      }
    });
    // Migrate old saves that predate the first-run onboarding flag.
    if (!this.session.progress.onboarded
      && (this.session.progress.unlocked > 1 || this.session.progress.stars.some((stars) => stars > 0))) {
      this.session.progress.onboarded = true;
    }
    const today = this.adapter.getDayKey();
    if (!this.session.progress.installDay) {
      this.session.progress.installDay = today;
    }
    this.session.progress.statOpens += 1;
    if (!this.session.progress.activeDays.includes(today)) {
      this.session.progress.activeDays = [...this.session.progress.activeDays, today].slice(-90);
    }
    this.session.persistNow();

    this.tracker = new Tracker(
      { send: (event, data) => this.adapter.track(event, data) },
      () => this.adapter.now(),
    );
    refreshAdDay(this.session.progress, today);
    this.session.refreshDailyHints(today);
    this.session.refreshDailyChallenge(today);
    this.session.refreshDailyBox(today);
    this.session.syncHouseProduction(this.adapter.now(), this.getWeatherEffects().efficiencyMultiplier, today);
    this.session.openHome();
    this.adapter.setMuted(this.session.progress.muted);
    this.soundSwitchPos = this.session.progress.muted ? 0 : 1;
    this.motionSwitchPos = this.session.progress.reducedMotion ? 1 : 0;
    this.syncTitle();
    this.syncAnglesFromSession(true);
    this.loadSavedCustomDraft();
    this.checkStarterPowerGrant();

    this.track('app_open', {
      coins: this.session.progress.coins,
    });
    this.session.subscribe((change) => this.onSessionChange(change));
    this.adapter.setPassiveShareProvider?.(() => this.buildPassiveSharePayload());
    this.applyLaunchChallenge();
    this.applyLaunchCustomCode();
    if (!this.session.progress.onboarded && this.session.mode === 'campaign') {
      this.session.progress.onboarded = true;
      this.session.load(0);
      this.trackLevelStart();
    }
  }

  advanceIntro(): void {
    if (this.session.overlay !== 'intro') return;
    this.play('select');
    if (this.introPage < 2) {
      this.introPage += 1;
      return;
    }
    this.finishIntro(true);
  }

  skipIntro(): void {
    if (this.session.overlay !== 'intro') return;
    this.finishIntro(false);
  }

  private finishIntro(startLevel: boolean): void {
    this.session.progress.onboarded = true;
    this.session.persistNow();
    this.session.setOverlay(null);
    if (startLevel) this.loadLevel(0);
  }

  getWeatherState(): WeatherState {
    // Weather is a world state: campaign/endless follow the real clock, while
    // the daily order keeps a deterministic theme for the three boards.
    return resolveWeather(this.dailyStageWeather ?? 'auto', this.adapter.now());
  }

  showWeatherInfo(): void {
    this.play('select');
    this.showToast(this.t('weatherAutoHint'));
  }

  private pickDailyStageWeather(stage: number, seed: number): WeatherPreset {
    const pool: WeatherPreset[] = ['day', 'night', 'rain', 'snow'];
    return pool[Math.abs(seed + stage) % pool.length] ?? 'day';
  }

  hasWarmLamp(): boolean {
    return this.session.progress.house.includes('lamp');
  }

  getWeatherEffects(): WeatherEffects {
    return computeWeatherEffects(this.getWeatherState(), this.hasWarmLamp(), this.session.techBuffs.weatherShieldPct);
  }

  getWeatherBackdrop(w: WeatherState = this.getWeatherState()): WeatherBackdropSpec {
    return getWeatherBackdrop(w);
  }

  weatherBackdropDesc(w: WeatherState = this.getWeatherState()): string {
    return this.t(this.getWeatherBackdrop(w).backdropDescKey);
  }

  weatherSettlementDesc(w: WeatherState = this.getWeatherState()): string {
    const pct = computeWeatherEffects(w, this.hasWarmLamp(), this.session.techBuffs.weatherShieldPct).powerBonusPct;
    return this.t(this.getWeatherBackdrop(w).settlementDescKey, { pct });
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
    return this.t(this.getWeatherBackdrop(w).labelKey);
  }

  weatherIcon(_w: WeatherState = this.getWeatherState()): string {
    // Weather icons are drawn programmatically by CanvasRenderer.
    return '';
  }

  weatherTerrainTag(w: WeatherState = this.getWeatherState()): string {
    if (w.weather === 'rain') return this.t('weatherTagRain');
    if (w.weather === 'snow') return this.t('weatherTagSnow');
    return this.t(w.timeOfDay === 'night' ? 'weatherTagNight' : 'weatherTagDay');
  }

  weatherSpeechForNow(): { line: string; pose: CatPoseId } {
    const resolved = this.getWeatherState();
    const pose: CatPoseId = (resolved.weather === 'rain' || resolved.weather === 'snow') && this.hasWarmLamp()
      ? 'idle'
      : resolved.timeOfDay === 'day'
        ? 'wave'
        : 'idle';
    return { line: this.weatherSpeechText(resolved), pose };
  }

  t(key: TextKey, values?: Record<string, string | number>): string {
    return text(key, values);
  }

  localizedLevel(): string {
    return levelName(this.session.level);
  }

  regionName(index: number): string {
    return REGION_NAMES[index] ?? '';
  }

  skinName(id: string): string {
    return SKIN_NAMES[id] ?? id;
  }

  accessoryName(id: string): string {
    return ACCESSORY_NAMES[id] ?? id;
  }

  outfitName(id: string): string {
    return OUTFIT_NAMES[id] ?? id;
  }

  poseName(id: string): string {
    return POSE_NAMES[id] ?? id;
  }

  private syncTitle(): void {
    this.adapter.setTitle(this.t('gameTitle'));
  }

  private setupTutorial(): void {
    if (this.session.running) return;
    const progress = this.session.progress;
    if (this.session.level.id === 1 && !progress.stars[0] && !this.session.hasTutorial(TUTORIAL_FLAGS.rotate)) {
      const needed = this.session.level.tiles.findIndex(
        (tile) => tile.required && canRotateTile(tile) && tile.initial !== tile.solution,
      );
      const first = needed >= 0
        ? needed
        : this.session.level.tiles.findIndex((tile) => canRotateTile(tile));
      if (first >= 0) {
        this.coachCell = first;
        this.coachTtl = 20;
      }
      return;
    }
    const tiles = this.session.level.tiles;
    const rock = tiles.findIndex((tile) => tile.kind === 'rock');
    if (rock >= 0 && !this.session.hasTutorial(TUTORIAL_FLAGS.rock)) {
      this.session.markTutorial(TUTORIAL_FLAGS.rock);
      this.pulseToolHint = 'drill';
      this.pulseToolHintTtl = 6;
      this.showCatSpeech(this.t('tutorialRock'), 'salute', 4.8);
      return;
    }
    const pit = tiles.findIndex((tile) => tile.kind === 'pit');
    if (pit >= 0 && !this.session.hasTutorial(TUTORIAL_FLAGS.pit)) {
      this.session.markTutorial(TUTORIAL_FLAGS.pit);
      this.pulseToolHint = 'patch';
      this.pulseToolHintTtl = 6;
      this.showCatSpeech(this.t('tutorialPit'), 'salute', 4.8);
      return;
    }
    const locked = tiles.findIndex((tile) => tile.locked);
    if (locked >= 0 && !this.session.hasTutorial(TUTORIAL_FLAGS.lock)) {
      this.session.markTutorial(TUTORIAL_FLAGS.lock);
      this.pulseToolHint = 'wrench';
      this.pulseToolHintTtl = 6;
      this.showCatSpeech(this.t('tutorialLock'), 'salute', 4.8);
      return;
    }
    const linked = tiles.findIndex((tile) => (tile.linkGroup ?? 0) > 0);
    if (linked >= 0 && !this.session.hasTutorial(TUTORIAL_FLAGS.link)) {
      this.session.markTutorial(TUTORIAL_FLAGS.link);
      this.pulseToolHint = 'wrench';
      this.pulseToolHintTtl = 6;
      const groups = new Map<number, number[]>();
      tiles.forEach((tile, idx) => {
        if ((tile.linkGroup ?? 0) > 0) {
          const list = groups.get(tile.linkGroup!) ?? [];
          list.push(idx);
          groups.set(tile.linkGroup!, list);
        }
      });
      const cells: number[] = [];
      const pairs: MechanicGuidePair[] = [];
      groups.forEach((groupCells) => {
        cells.push(...groupCells);
        for (let i = 0; i + 1 < groupCells.length; i++) {
          pairs.push({ from: groupCells[i], to: groupCells[i + 1], color: 'link' });
        }
      });
      this.mechanicGuide = { kind: 'link', cells, pairs, ttl: 9, maxTtl: 9 };
      this.showCatSpeech(this.t('tutorialLink'), 'salute', 4.8);
      return;
    }
    const oneWay = tiles.findIndex((tile) => tile.kind === 'oneWay');
    if (oneWay >= 0 && !this.session.hasTutorial(TUTORIAL_FLAGS.oneWay)) {
      this.session.markTutorial(TUTORIAL_FLAGS.oneWay);
      const cells = tiles.reduce<number[]>((acc, tile, idx) => {
        if (tile.kind === 'oneWay') acc.push(idx);
        return acc;
      }, []);
      this.mechanicGuide = { kind: 'oneWay', cells, pairs: [], ttl: 9.5, maxTtl: 9.5 };
      this.showCatSpeech(this.t('tutorialOneWay'), 'salute', 5.2);
      return;
    }
    const switchTile = tiles.findIndex((tile) => tile.switchId !== undefined);
    if (switchTile >= 0 && !this.session.hasTutorial(TUTORIAL_FLAGS.switch)) {
      this.session.markTutorial(TUTORIAL_FLAGS.switch);
      const triggers = new Map<number, number>();
      const gates = new Map<number, number>();
      const cells: number[] = [];
      tiles.forEach((tile, idx) => {
        if (tile.switchId !== undefined) {
          triggers.set(tile.switchId, idx);
          cells.push(idx);
        }
        if (tile.gateId !== undefined) {
          gates.set(tile.gateId, idx);
          cells.push(idx);
        }
      });
      const pairs: MechanicGuidePair[] = [];
      triggers.forEach((fromIdx, id) => {
        const toIdx = gates.get(id);
        if (toIdx !== undefined) pairs.push({ from: fromIdx, to: toIdx, color: 'switch' });
      });
      this.mechanicGuide = { kind: 'switch', cells, pairs, ttl: 10, maxTtl: 10 };
      this.showCatSpeech(this.t('tutorialSwitch'), 'salute', 5.2);
      return;
    }
    if ((this.session.level.sources?.length ?? 0) > 1 && !this.session.hasTutorial(TUTORIAL_FLAGS.color)) {
      this.session.markTutorial(TUTORIAL_FLAGS.color);
      const sources = this.session.level.sources ?? [];
      const goals = this.session.level.goals ?? [];
      const goalColors = this.session.level.goalColors ?? [];
      const cells: number[] = [];
      const pairs: MechanicGuidePair[] = [];
      for (const src of sources) {
        cells.push(src.cell);
        goals.forEach((goalCell, gIdx) => {
          if (goalColors[gIdx] === src.color) {
            if (!cells.includes(goalCell)) cells.push(goalCell);
            pairs.push({ from: src.cell, to: goalCell, color: src.color });
          }
        });
      }
      this.mechanicGuide = { kind: 'color', cells, pairs, ttl: 10, maxTtl: 10 };
      this.showCatSpeech(this.t('tutorialColor'), 'salute', 5.4);
    }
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

  private track(event: AnalyticsEvent, data: Record<string, string | number | boolean> = {}): void {
    this.tracker.track(event, data);
    const p = this.session.progress;
    switch (event) {
      case 'level_start': p.statLevelStarts += 1; break;
      case 'level_win': p.statLevelWins += 1; break;
      case 'level_lose': p.statLevelLoses += 1; break;
      case 'level_quit': p.statLevelQuits += 1; break;
      case 'ad_request': p.statAdRequests += 1; break;
      case 'ad_result':
        p.statAdResults += 1;
        if (data.ok === true) p.statAdSuccess += 1;
        break;
      case 'hint_use': p.statHintUses += 1; break;
      case 'upgrade_pick': p.statUpgradePicks += 1; break;
      default: break;
    }
  }

  toggleDashboard(): void {
    this.dashboardVisible = !this.dashboardVisible;
  }

  private onSessionChange(change: Change): void {
    this.adapter.setMuted(this.session.progress.muted);
    this.syncTitle();

    if (change.type === 'load' || change.type === 'restart' || change.type === 'shuffle') {
      this.armedTool = null;
      if (change.type === 'load' || change.type === 'restart') {
        this.bulbStepRefundedThisStage = 0;
      }
      this.pendingOverlay = null;
      this.pendingOverlayTtl = 0;
      this.firstClearBeforeWin = !this.session.running && this.session.progress.stars[this.session.levelIndex] === 0;
      this.doubleClaimed = false;
      this.runCoinsEarned = 0;
      this.runShardsEarned = 0;
      this.runToolEarned = null;
      this.runNewRecord = false;
      this.arenaElapsedSeconds = 0;
      this.arenaIsOfficialClear = false;
      this.arenaIsPracticeClear = false;
      this.arenaRewardKind = 'none';
      this.arenaRecordDeltaSeconds = 0;
      this.particles = [];
      this.tilePopAt = {};
      this.litAt = {};
      this.mechanicGuide = null;
      this.focusedSwitchPair = null;
      this.focusedLinkGroup = null;
      this.switchPulseArcs = [];
      this.prevPitLeaks = new Set(this.session.circuit.pitLeaks ?? []);
      this.prevMixedCells = new Set(this.session.circuit.mixed ?? []);
      this.prevLitSwitches = new Set(this.session.circuit.litSwitches ?? []);
      this.catShockKind = null;
      this.catShockTtl = 0;
      this.catShockCell = null;
      this.unlockedMilestoneCard = null;
      this.unlockedDailyResidentCard = null;
      this.milestoneCardModal = null;
      this.winSurgeTtl = 0;
      this.pulseToolHint = null;
      this.pulseToolHintTtl = 0;
      this.toolSequence = null;
      this.armedGrabElapsed = 0;
      this.lastTickSecond = -1;
      this.syncAnglesFromSession(true);
      this.selectedCell = Math.max(0, this.session.level.tiles.findIndex((t) => canRotateTile(t)));
      if (change.type === 'load' && this.session.screen === 'game') {
        const activeBuffs = this.getActiveLevelTechBuffLabels();
        const buffText = activeBuffs.length > 0
          ? this.t('stageBuffBubble', { buffs: activeBuffs.join(' · ') })
          : '';
        const storyLine = !this.session.running && this.session.levelIndex >= 0 && this.session.levelIndex < CAMPAIGN_NARRATIVE_LINES.length
          ? CAMPAIGN_NARRATIVE_LINES[this.session.levelIndex]
          : '';
        if (this.session.mode === 'arena') {
          this.showCatSpeech(
            this.t(this.arenaFriendTarget ? 'friendIntroBubble' : 'arenaIntroBubble'),
            this.arenaFriendTarget ? 'wave' : 'celebrate',
            4.4,
          );
        } else if (this.session.mode === 'daily') {
          const isStarterOrder = this.session.run?.stage === 0;
          const weatherText = isStarterOrder
            ? `${this.weatherLabel()} · 暖心首单`
            : this.weatherBackdropDesc();
          const line = buffText ? `${weatherText}｜${buffText}` : weatherText;
          this.showCatSpeech(line, 'salute', buffText ? 4.4 : 3.6);
        } else if (storyLine) {
          const line = buffText ? `${storyLine}｜${buffText}` : storyLine;
          this.showCatSpeech(line, this.session.levelIndex === 0 ? 'wave' : 'salute', 4.6);
        } else if (buffText) {
          this.showCatSpeech(buffText, 'salute', 4.2);
        } else if (this.session.running && this.session.run?.kind === 'endless' && this.runModifier === 'tactical') {
          this.showCatSpeech(this.t('helpRule3'), 'salute', 3.4);
        } else if (this.session.level.region !== this.lastRegionSeen) {
          this.lastRegionSeen = this.session.level.region;
          this.showCatSpeech(this.pickSceneLine(this.session.level.region), 'salute', 4.2);
        }
      }
      this.setupTutorial();
    }

    if (change.type === 'rotate') {
      this.play('rotate');
      this.coachCell = null;
      this.coachTtl = 0;
      this.session.markTutorial(TUTORIAL_FLAGS.rotate);
      if (change.freeMove) {
        this.showToast(this.t('firstRotateFreeToast'));
        if (change.cell !== undefined) {
          this.spawnRing(change.cell, '#34d399', 0.48);
        }
        this.play('spark');
      }
      if (this.mechanicGuide && this.session.moves >= 3) {
        this.mechanicGuide = null;
      }
      const cells = change.cells ?? (change.cell !== undefined ? [change.cell] : []);
      for (const c of cells) {
        this.tilePopAt[c] = this.clockMs;
        this.flashes.push({ cell: c, color: '#7dd3fc', ttl: 0.28, maxTtl: 0.28 });
        this.spawnRotationSparks(c);
      }
      if (change.newlyPowered?.length || change.newlyEdges?.length) {
        this.flowStartedAt = this.clockMs;
        if (!change.newlyLit?.length) {
          this.play('connect');
          if (change.newlyPowered?.length && !this.session.progress.reducedMotion) {
            this.shakeTtl = Math.max(this.shakeTtl, 0.055);
          }
          if (change.newlyPowered?.length && change.cell !== undefined) {
            this.spawnRing(change.cell, '#38bdf8', 0.24);
          }
        }
        if (change.newlyEdges?.length) {
          const poweredSet = new Set(change.newlyPowered ?? []);
          for (const [a, b] of change.newlyEdges) {
            if (poweredSet.has(a) || poweredSet.has(b) || poweredSet.size === 0) {
              this.spawnSeamSparks(a, b, 6);
            }
          }
        }
        for (const c of change.newlyPowered ?? []) {
          this.flashes.push({ cell: c, color: '#fde047', ttl: 0.34, maxTtl: 0.34 });
        }
      }
    }

    if (change.type === 'tool' && change.cell !== undefined) {
      if (this.mechanicGuide && this.session.moves >= 3) {
        this.mechanicGuide = null;
      }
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
      if (change.newlyPowered?.length || change.newlyEdges?.length) {
        this.flowStartedAt = this.clockMs;
        if (!change.newlyLit?.length) {
          this.play('connect');
        }
        for (const [a, b] of change.newlyEdges ?? []) {
          this.spawnSeamSparks(a, b, 6);
        }
      }
    }

    if (change.type === 'rotate' || change.type === 'tool') {
      const leaks = this.session.circuit.pitLeaks;
      if (leaks && leaks.size > 0) {
        let newlyLeaked = false;
        let firstLeakCell: number | null = null;
        for (const pitIdx of leaks) {
          if (!this.prevPitLeaks.has(pitIdx)) {
            newlyLeaked = true;
            if (firstLeakCell === null) firstLeakCell = pitIdx;
            this.spawnRing(pitIdx, '#ef4444', 0.44);
            this.spawnCellBurst(pitIdx, 8, ['#ef4444', '#fde047', '#38bdf8'], 'spark', 2.0);
          }
        }
        for (const [wireIdx, pitIdx] of this.session.circuit.leakEdges ?? []) {
          this.spawnSeamSparks(wireIdx, pitIdx, 4);
        }
        if (newlyLeaked) {
          this.catShockKind = 'leak';
          this.catShockTtl = 2.4;
          this.catShockCell = firstLeakCell;
          this.catPose = 'idle';
          this.catPoseTtl = 0;
          if (!this.session.progress.reducedMotion) {
            this.shakeTtl = Math.max(this.shakeTtl, 0.22);
          }
          this.adapter.vibrateLight?.();
          this.play('locked');
          this.showToast(this.t('pitLeakToast'));
          this.showCatSpeech(this.t('pitLeakSpeech'), 'idle', 3.8);
        }
        this.prevPitLeaks = new Set(leaks);
      } else {
        this.prevPitLeaks.clear();
      }

      const mixed = this.session.circuit.mixed;
      if (mixed && mixed.size > 0) {
        let newlyMixed = false;
        let firstMixedCell: number | null = null;
        for (const mixIdx of mixed) {
          if (!this.prevMixedCells.has(mixIdx)) {
            newlyMixed = true;
            if (firstMixedCell === null) firstMixedCell = mixIdx;
            this.spawnRing(mixIdx, '#c084fc', 0.46);
            this.spawnCellBurst(mixIdx, 10, ['#c084fc', '#f43f5e', '#fde047'], 'spark', 2.2);
          }
        }
        if (newlyMixed) {
          this.catShockKind = 'mix';
          this.catShockTtl = 2.4;
          this.catShockCell = firstMixedCell;
          this.catPose = 'idle';
          this.catPoseTtl = 0;
          if (!this.session.progress.reducedMotion) {
            this.shakeTtl = Math.max(this.shakeTtl, 0.22);
          }
          this.adapter.vibrateLight?.();
          this.play('locked');
          this.showToast(this.t('colorMixToast'));
          this.showCatSpeech(this.t('colorMixSpeech'), 'idle', 3.8);
        }
        this.prevMixedCells = new Set(mixed);
      } else {
        this.prevMixedCells.clear();
      }

      if ((!leaks || leaks.size === 0) && (!mixed || mixed.size === 0)) {
        this.catShockKind = null;
        this.catShockTtl = 0;
        this.catShockCell = null;
      }

      const litSw = this.session.circuit.litSwitches ?? new Set<number>();
      const tiles = this.session.level.tiles;
      const hasSwitchMechanism = tiles.some((t) => t.switchId !== undefined || t.gateId !== undefined);
      if (hasSwitchMechanism) {
        let newlyOpenedPair = false;
        for (const id of litSw) {
          if (this.prevLitSwitches.has(id)) continue;
          newlyOpenedPair = true;
          const switchCells: number[] = [];
          const gateCells: number[] = [];
          tiles.forEach((t, idx) => {
            if (t.switchId === id) switchCells.push(idx);
            if (t.gateId === id) gateCells.push(idx);
          });
          if (switchCells.length > 0 && gateCells.length > 0) {
            this.focusedSwitchPair = { id, originCell: switchCells[0], ttl: 2.2, maxTtl: 2.2 };
            for (const sCell of switchCells) {
              this.spawnRing(sCell, '#fde047', 0.36);
              for (const gCell of gateCells) {
                this.switchPulseArcs.push({
                  fromCell: sCell,
                  toCell: gCell,
                  pairId: id,
                  elapsed: 0,
                  duration: 0.55,
                  opened: true,
                });
                this.flashes.push({ cell: gCell, color: '#34d399', ttl: 0.48, maxTtl: 0.48 });
                this.tilePopAt[gCell] = this.clockMs;
                this.spawnRing(gCell, '#34d399', 0.5);
                this.spawnCellBurst(gCell, 10, ['#34d399', '#fde047', '#ffffff'], 'spark', 2.2);
              }
            }
            if (!change.newlyLit?.length) {
              this.play('spark');
            }
            this.adapter.vibrateLight?.();
            this.showToast(this.t('switchOpenedToast', { id }));
          }
        }
        if (!newlyOpenedPair && change.type === 'rotate' && change.cell !== undefined) {
          const rotCell = change.cell;
          const size = this.session.level.size;
          const rotTile = tiles[rotCell];
          if (rotTile && this.session.circuit.powered.has(rotCell)) {
            const { outMask } = tilePorts(rotTile, this.session.rotations[rotCell]);
            const rx = rotCell % size;
            const ry = Math.floor(rotCell / size);
            for (const dir of DIRECTIONS) {
              if ((outMask & dir.bit) === 0) continue;
              const nx = rx + dir.dx;
              const ny = ry + dir.dy;
              if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
              const gIdx = ny * size + nx;
              const gTile = tiles[gIdx];
              if (gTile?.gateId !== undefined && !litSw.has(gTile.gateId)) {
                this.focusedSwitchPair = { id: gTile.gateId, originCell: gIdx, ttl: 2.4, maxTtl: 2.4 };
                this.flashes.push({ cell: gIdx, color: '#f59e0b', ttl: 0.42, maxTtl: 0.42 });
                this.spawnRing(gIdx, '#f59e0b', 0.36);
                this.showToast(this.t('switchBlockedToast', { id: gTile.gateId }));
                break;
              }
            }
          }
        }
        this.prevLitSwitches = new Set(litSw);
      } else {
        this.prevLitSwitches.clear();
      }
    }

    if (change.newlyLit?.length && change.type !== 'win') {
      const litStep = Math.max(0, Math.min(LIGHT_PENTATONIC_RATIOS.length - 1, this.session.circuit.lit.size - 1));
      const pitchScale = LIGHT_PENTATONIC_RATIOS[litStep];
      this.lastLightPitchScale = pitchScale;
      this.play('light', pitchScale);
      this.adapter.vibrateLight?.();
      for (const c of change.newlyLit) {
        this.flashes.push({ cell: c, color: '#fde047', ttl: 0.45, maxTtl: 0.45 });
        this.litAt[c] = this.clockMs;
        this.spawnCellBurst(c, 12, ['#fde047', '#fb923c', '#fffbeb'], 'star', 2.3);
        this.spawnRing(c, '#fde047', 0.5);
      }
      this.flowStartedAt = this.clockMs;
      if (!this.session.progress.reducedMotion) {
        this.shakeTtl = Math.max(this.shakeTtl, change.newlyLit.length >= 2 ? 0.18 : 0.09);
      }
      if (change.newlyLit.length >= 2) {
        this.comboCount = change.newlyLit.length;
        this.comboTtl = 1.3;
        this.catPose = 'celebrate';
        this.catPoseTtl = 1.4;
      }
      if (
        this.session.run?.kind === 'endless'
        && this.runUpgradeState.bulbStep
        && this.session.phase === 'playing'
        && (change.type === 'rotate' || change.type === 'tool')
      ) {
        const refund = Math.min(2 - this.bulbStepRefundedThisStage, change.newlyLit.length);
        if (refund > 0) {
          this.bulbStepRefundedThisStage += refund;
          const added = this.session.refundRunSteps(refund);
          if (added > 0) this.showToast(this.t('upgradeBulbStepToast', { count: added }));
        }
      }
      if (change.type === 'load' && this.session.screen === 'game') {
        const line = this.session.mode === 'daily'
          ? this.weatherSpeechText(this.getWeatherState())
          : this.pickSceneLine(this.session.level.region);
        this.showCatSpeech(line, 'wave', 2.4);
      }
    }

    if (change.type === 'win') {
      this.catShockKind = null;
      this.catShockTtl = 0;
      this.catShockCell = null;
      this.prevMixedCells.clear();
      this.focusedSwitchPair = null;
      this.focusedLinkGroup = null;
      if (!this.session.progress.reducedMotion) {
        this.winSurgeTtl = this.winSurgeDuration;
        this.flowStartedAt = this.clockMs;
        for (const goalCell of this.session.level.goals) {
          this.spawnRing(goalCell, '#fde047', 0.42);
          this.spawnCellBurst(goalCell, 8, ['#fde047', '#ffffff', '#fb923c'], 'star', 2.0);
        }
      }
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
        const isHardMod = this.runModifier === 'tactical' || this.runModifier === 'timed';
        if (this.session.run.kind === 'endless') {
          const noHintMult = this.runUpgradeState.noHintPower && !this.session.usedHint ? 1.3 : 1;
          this.runCoinsEarned = Math.round(
            this.session.applyTechEnergyBonus(
              calculateEndlessStageReward(this.session.run.stage, isHardMod, weatherBonusPct),
            ) * (1 + this.runUpgradeState.powerPct / 100) * this.prestigePowerMultiplier() * noHintMult,
          );
          if (this.session.run.streak > this.session.progress.bestEndless) {
            this.runNewRecord = true;
          }
          this.session.recordEndless(this.session.run.streak);
          if (this.session.run.streak % 3 === 0) {
            this.session.addGearShards(1);
            this.runShardsEarned += 1;
          }
        } else if (this.session.run.kind === 'arena') {
          const remaining = this.session.timeLeft ?? 0;
          const elapsed = Math.max(0.1, Math.min(60, Math.round((60 - remaining) * 10) / 10));
          this.arenaElapsedSeconds = elapsed;
          this.runCoinsEarned = 0;
          this.arenaRewardKind = 'none';
          this.arenaRecordDeltaSeconds = 0;
          if (!this.isFriendChallenge()) {
            const rec = this.session.recordArenaOfficialResult(
              this.adapter.getDayKey(),
              elapsed,
              this.session.moves,
              this.session.level.par,
            );
            this.arenaIsOfficialClear = rec.recordedOfficial;
            this.arenaIsPracticeClear = !rec.recordedOfficial;
            this.arenaRewardKind = rec.rewardType;
            this.arenaRecordDeltaSeconds = rec.recordDeltaSeconds;
            const baseArenaPower = calculateArenaStageReward(
              rec.rewardType === 'first',
              rec.rewardType === 'record',
            );
            if (baseArenaPower > 0) {
              this.runCoinsEarned = Math.round(
                this.session.applyTechEnergyBonus(baseArenaPower) * this.prestigePowerMultiplier(),
              );
            }
          } else if (this.arenaFriendTarget) {
            const seed = this.arenaChallengeSeed ?? this.runSeed;
            const comp = this.getFriendComparison();
            const outcome: FriendChallengeRecord['outcome'] = comp
              ? (comp.deltaSeconds < -0.05 ? 'win' : Math.abs(comp.deltaSeconds) <= 0.05 ? 'tie' : 'loss')
              : 'win';
            this.session.recordFriendChallenge({
              id: `arena:${seed}`,
              mode: 'arena',
              seed,
              par: this.session.level.par,
              round: this.arenaChallengeRound,
              mySeconds: elapsed,
              myMoves: this.session.moves,
              friendSeconds: this.arenaFriendTarget.seconds,
              friendMoves: this.arenaFriendTarget.moves,
              outcome,
              replied: false,
              updatedAt: this.adapter.now(),
            });
          }
          this.track('arena_clear', {
            seed: this.arenaChallengeSeed ?? this.runSeed,
            sec: elapsed,
            moves: this.session.moves,
            par: this.session.level.par,
            official: this.arenaIsOfficialClear,
            friend: this.isFriendChallenge(),
            reward: this.arenaRewardKind,
            coins: this.runCoinsEarned,
          });
        } else if (this.session.run.kind === 'daily') {
          const prevWeekly = this.session.progress.weeklyStreak;
          const stageIdx = Math.max(0, Math.min(2, this.session.run.stage));
          const today = this.adapter.getDayKey();
          const stagePower = calculateDailyStageReward(stageIdx, weatherBonusPct);
          const completionBonus = this.session.markDailyClear(stageIdx, today);
          const stage3Shards = stageIdx === 2
            ? (completionBonus > 0 ? ECONOMY_WEIGHTS.coins.dailyCompletionGearShards : 1) + this.session.techBuffs.dailyThirdOrderShard
            : 0;
          this.runShardsEarned = stage3Shards;
          this.runCoinsEarned = Math.round(
            this.session.applyTechEnergyBonus(stagePower + completionBonus) * this.prestigePowerMultiplier(),
          );
          const reqs = this.getDailyTownRequests();
          const req = reqs[stageIdx];
          if (req) {
            const hadResidentBefore = this.session.progress.townOrderLog.some((item) => item.requestId === req.id);
            const logged = this.session.recordTownOrderLog({
              day: today,
              stage: stageIdx,
              requestId: req.id,
              power: this.runCoinsEarned,
              shards: stage3Shards,
              weather: this.getWeatherState().weather,
            });
            if (!hadResidentBefore && logged) {
              this.unlockedDailyResidentCard = req;
            }
            if (logged) {
              this.pendingOrderEnergyTransfer = true;
              this.triggerLightShake(0.15, true);
            }
            if (completionBonus > 0) {
              this.pendingDailyDistrictClimax = true;
              const climaxBubble = this.t('dailyClimaxSpeech', {
                residents: reqs.map((entry) => entry.resident).join('、'),
              });
              this.pendingDailyDistrictBubble = climaxBubble;
              this.showCatSpeech(climaxBubble, 'celebrate', 5.2);
            } else {
              const districtKey: TextKey = req.district === 'campus'
                ? 'dailyDistrictClearCampus'
                : req.district === 'station'
                  ? 'dailyDistrictClearStation'
                  : req.district === 'square'
                    ? 'dailyDistrictClearSquare'
                    : 'dailyDistrictClearStreet';
              const districtBubble = this.t(districtKey, { resident: req.resident });
              this.pendingDailyDistrictBubble = districtBubble;
              this.showCatSpeech(districtBubble, 'celebrate', 4.8);
            }
          }
          const nextWeekly = this.session.progress.weeklyStreak;
          if (nextWeekly !== prevWeekly) {
            this.weeklyPendingGrowthFrom = nextWeekly < prevWeekly ? 0 : prevWeekly;
          }
          if (completionBonus > 0) {
            this.track('daily_clear', { stages: 3, streak: this.session.progress.dailyStreak });
          }
        } else if (this.session.run.kind === 'custom') {
          this.runCoinsEarned = 0;
          this.runShardsEarned = 0;
          if (this.customPlayIsAuthor) {
            const prevBest = this.editorDraft.creatorBestMoves ?? null;
            const best = prevBest === null ? this.session.moves : Math.min(prevBest, this.session.moves);
            this.editorDraft = { ...this.editorDraft, creatorBestMoves: best };
            const recompiled = compileCustomDraft(this.editorDraft);
            if (recompiled.ok) {
              this.editorShareCode = recompiled.code;
              this.editorSharePar = recompiled.par;
              this.editorShareBestMoves = recompiled.creatorBestMoves;
              this.customPlayCode = recompiled.code;
            }
            this.saveCustomDraft();
            this.showToast(this.t('customWinAuthorBestToast', { moves: best }));
          } else if (this.customPlayCode) {
            const fMoves = this.customFriendBestMoves;
            const outcome: FriendChallengeRecord['outcome'] = fMoves === null
              ? 'win'
              : (this.session.moves < fMoves ? 'win' : this.session.moves === fMoves ? 'tie' : 'loss');
            this.session.recordFriendChallenge({
              id: `custom:${this.customPlayCode}`,
              mode: 'custom',
              code: this.customPlayCode,
              size: this.session.level.size,
              par: this.session.level.par,
              round: this.customChallengeRound,
              mySeconds: null,
              myMoves: this.session.moves,
              friendSeconds: null,
              friendMoves: fMoves,
              outcome,
              replied: false,
              updatedAt: this.adapter.now(),
            });
          }
        }
        if (this.runCoinsEarned > 0) {
          this.session.addCoins(this.runCoinsEarned);
        }
      } else {
        const mods = this.session.computeStageModifiers({
          steps: null,
          obstacles: 0,
          powerReward: calculateCampaignStageReward(this.session.earned, this.firstClearBeforeWin, weatherBonusPct),
          firstClear3Star: this.firstClearBeforeWin && this.session.earned === 3,
        });
        const feederBonus = this.session.progress.house.includes('feeder') ? 5 : 0;
        this.runCoinsEarned = Math.round(mods.powerReward * this.prestigePowerMultiplier()) + feederBonus;
        this.session.addCoins(this.runCoinsEarned);
        if (this.firstClearBeforeWin && this.session.earned === 3) {
          const milestoneShard = (this.session.levelIndex + 1) % 3 === 0 ? 1 : 0;
          const totalShards = milestoneShard + mods.bonusShards;
          if (totalShards > 0) {
            this.session.addGearShards(totalShards);
            this.runShardsEarned = totalShards;
          }
        }
        this.checkStarterPowerGrant();
        if (this.firstClearBeforeWin) {
          const nextCleared = campaignClearedCount(this.session.progress.stars);
          const prevCleared = Math.max(0, nextCleared - 1);
          this.unlockedMilestoneCard = crossedCampaignMilestone(prevCleared, nextCleared);
        }
      }
      if (this.session.mode !== 'custom') {
        this.session.recordWeeklyWin(this.session.mode, this.adapter.getDayKey());
      }
      this.track('level_win', {
        mode: this.session.mode,
        stage: this.session.running && this.session.run ? this.session.run.stage + 1 : this.session.levelIndex + 1,
        moves: this.session.moves,
        stars: this.session.earned,
        hint: this.session.usedHint ? 1 : 0,
        sec: Math.max(0, Math.round((this.adapter.now() - this.levelStartedAt) / 1000)),
      });
      if (this.runCoinsEarned > 0) {
        this.track('coin_gain', { amount: this.runCoinsEarned, source: 'clear' });
      }
      this.pendingOverlay = 'result';
      this.pendingOverlayTtl = this.session.progress.reducedMotion ? 0.08 : 0.38;
    }

    if (change.type === 'lose') {
      this.catShockKind = null;
      this.catShockTtl = 0;
      this.catShockCell = null;
      this.prevMixedCells.clear();
      this.focusedSwitchPair = null;
      this.focusedLinkGroup = null;
      this.play('locked');
      this.armedTool = null;
      this.catPose = this.session.progress.catFailPose;
      this.track('level_lose', {
        mode: this.session.mode,
        stage: this.session.running && this.session.run ? this.session.run.stage + 1 : this.session.levelIndex + 1,
        reason: this.session.lostReason ?? 'steps',
        moves: this.session.moves,
      });
      if (this.session.run?.kind === 'endless') {
        if (this.session.run.streak > this.session.progress.bestEndless) {
          this.runNewRecord = true;
        }
        this.session.recordEndless(this.session.run.streak);
        this.track('endless_end', {
          streak: this.session.run.streak,
          stage: this.session.run.stage + 1,
          best: this.session.progress.bestEndless,
        });
      }
      if (this.session.run?.kind === 'arena' && this.isFriendChallenge() && this.arenaFriendTarget) {
        const seed = this.arenaChallengeSeed ?? this.runSeed;
        const existing = (this.session.progress.friendChallenges ?? []).find((r) => r.id === `arena:${seed}`);
        if (!existing || (existing.outcome !== 'win' && existing.outcome !== 'tie')) {
          this.session.recordFriendChallenge({
            id: `arena:${seed}`,
            mode: 'arena',
            seed,
            par: this.session.level.par,
            round: this.arenaChallengeRound,
            mySeconds: null,
            myMoves: this.session.moves,
            friendSeconds: this.arenaFriendTarget.seconds,
            friendMoves: this.arenaFriendTarget.moves,
            outcome: 'loss',
            replied: false,
            updatedAt: this.adapter.now(),
          });
        }
      }
      this.pendingOverlay = 'fail';
      this.pendingOverlayTtl = this.session.progress.reducedMotion ? 0.05 : 0.3;
    }
  }

  openDailyBox(multiplier = 1): ReturnType<GameSession['openDailyBox']> {
    return this.claimDailySupplyBox(multiplier);
  }

  canWatchDailyDouble(): boolean {
    return this.session.canOpenDailyBox && this.canWatchPlacement('daily-double');
  }

  requestDailyBoxReward(): void {
    if (this.canWatchDailyDouble()) {
      this.play('select');
      this.session.setOverlay('dailyReward');
      return;
    }
    this.claimDailySupplyBox(1);
  }

  confirmDailyRewardNormal(): void {
    if (this.session.overlay === 'dailyReward') this.session.setOverlay(null);
    this.claimDailySupplyBox(1);
  }

  async confirmDailyRewardDouble(): Promise<boolean> {
    if (this.dailyRewardBusy) return false;
    if (!this.canWatchDailyDouble()) {
      this.confirmDailyRewardNormal();
      return false;
    }
    this.dailyRewardBusy = true;
    let ok = false;
    try {
      ok = await this.showRewarded('daily-double');
    } finally {
      this.dailyRewardBusy = false;
    }
    if (!ok) {
      this.showToast(this.t('adUnavailable'));
      return false;
    }
    if (this.session.overlay === 'dailyReward') this.session.setOverlay(null);
    const reward = this.claimDailySupplyBox(2);
    if (reward) {
      this.triggerDoubleRewardAnimation('daily', reward.power, reward.gainedShards ?? 4);
    }
    return true;
  }

  claimDailySupplyBox(multiplier = 1): ReturnType<GameSession['openDailyBox']> {
    const reward = this.session.openDailyBox(multiplier);
    if (!reward) {
      this.showToast(this.t('boxClaimed'));
      return null;
    }
    this.dailyBoxClaimReward = reward;
    this.play('complete');
    this.boxFlashTtl = 1.1;
    this.showToast(this.t('boxReward', { power: reward.power, frag: reward.fragments }));
    this.catPose = 'celebrate';
    this.catPoseTtl = 2.2;
    if (this.weeklyPendingGrowthFrom === null && this.session.progress.weeklyStreak > 0) {
      this.weeklyPendingGrowthFrom = Math.max(0, this.session.progress.weeklyStreak - 1);
    }
    this.triggerLightShake(0.16, true);
    if (this.session.overlay === 'daily') {
      const mx = 16;
      const my = this.viewportSafeTop + 20;
      this.triggerOrderToTechTransfer('modal', { x: mx + 44, y: my + 66 + 180 });
    } else {
      this.pendingOrderEnergyTransfer = true;
    }
    if (this.session.overlay === 'daily' && this.weeklyPendingGrowthFrom !== null) {
      this.triggerWeeklyProgressAnimation();
    }
    return reward;
  }

  openDailyFeature(): void {
    const cleared = this.session.progress.stars.filter((s) => s > 0).length;
    if (cleared < WORKSHOP_UNLOCK_LEVEL) {
      this.play('locked');
      this.showToast(this.t('unlockHint', { level: WORKSHOP_UNLOCK_LEVEL }));
      return;
    }
    this.play('select');
    this.markDisclosureSeen('daily');
    const today = this.adapter.getDayKey();
    this.session.refreshDailyChallenge(today);
    this.session.refreshDailyBox(today);
    this.dailySection = 'today';
    this.dailyOrderTab = 'today';
    this.dailyLogSubTab = 'history';
    this.dailyTodayScrollY = 0;
    this.dailyLogScrollY = 0;
    this.session.setOverlay('daily');
    if (this.weeklyPendingGrowthFrom !== null) {
      this.triggerWeeklyProgressAnimation();
    } else if (
      this.session.progress.weeklyStreak >= WEEKLY_ATTENDANCE_TARGET
      && !this.session.progress.weeklyRewardClaimed
      && this.weeklyGoldBurstTtl <= 0
    ) {
      this.triggerWeeklyGoldenUnlockFx(false);
    }
  }

  setDailySection(section: 'today' | 'log' | 'week' | 'arena'): void {
    this.play('select');
    const normalized = section === 'week' ? 'today' : section;
    this.dailySection = normalized;
    this.dailyOrderTab = normalized === 'log' ? 'log' : 'today';
    this.dailyTodayScrollY = 0;
    this.dailyLogScrollY = 0;
    if (normalized === 'log' && this.pendingOrderEnergyTransfer) {
      this.triggerOrderToTechTransfer('modal');
    }
  }

  setDailyOrderTab(tab: 'today' | 'log'): void {
    this.setDailySection(tab);
  }

  setDailyLogSubTab(sub: 'history' | 'album'): void {
    this.play('select');
    this.dailyLogSubTab = sub;
    this.dailyLogScrollY = 0;
  }

  selectResidentPostcard(requestId: string): void {
    this.play('select');
    this.selectedResidentId = requestId;
    this.dailyLogSubTab = 'album';
    this.dailyLogScrollY = 0;
  }

  getTownOrderLogView(): {
    summary: TownOrderSummary;
    entries: { entry: TownOrderLogEntry; request: TownRequest | null }[];
  } {
    const summary = this.session.townOrderSummary;
    return {
      summary,
      entries: summary.recentEntries.map((entry) => ({
        entry,
        request: getTownRequestById(entry.requestId),
      })),
    };
  }

  getCatShockKind(): CatShockKind | null {
    return this.catShockTtl > 0 ? this.catShockKind : null;
  }

  getCampaignMilestoneProgress(): CampaignMilestoneProgress {
    return campaignMilestoneProgress(this.session.progress.stars);
  }

  getUnlockedCampaignMilestones(): CampaignMilestoneDef[] {
    return unlockedCampaignMilestones(this.session.progress.stars);
  }

  openMilestonePostcardModal(): void {
    const ms = this.unlockedMilestoneCard;
    if (ms) {
      this.openSpecificMilestoneModal(ms);
      return;
    }
    const req = this.unlockedDailyResidentCard;
    if (req) {
      this.play('select');
      this.milestoneCardModal = {
        title: `新邻里明信片 · ${req.title}`,
        badge: '今日首发援助感谢卡',
        district: req.district,
        residentId: req.id,
        residentName: req.resident,
        quote: req.thankYou,
        footer: `已收录至【小镇来电 › 镇民图鉴】`,
      };
    }
  }

  openSpecificMilestoneModal(ms: CampaignMilestoneDef): void {
    this.play('select');
    this.milestoneCardModal = {
      title: ms.cardTitle,
      badge: `L${ms.targetLevels} 里程碑 · ${ms.title}`,
      district: ms.district,
      residentId: ms.residentId,
      residentName: ms.residentName,
      quote: ms.quote,
      footer: ms.unlockLabel,
    };
  }

  closeMilestoneModal(): void {
    this.play('select');
    this.milestoneCardModal = null;
  }

  openAlbumFromMilestone(): void {
    const targetResidentId = this.milestoneCardModal?.residentId ?? null;
    this.milestoneCardModal = null;
    const cleared = campaignClearedCount(this.session.progress.stars);
    if (cleared >= WORKSHOP_UNLOCK_LEVEL) {
      this.play('select');
      this.markDisclosureSeen('daily');
      const today = this.adapter.getDayKey();
      this.session.refreshDailyChallenge(today);
      this.session.refreshDailyBox(today);
      this.dailySection = 'log';
      this.dailyOrderTab = 'log';
      this.dailyLogSubTab = 'album';
      this.selectedResidentId = targetResidentId;
      this.dailyLogScrollY = 0;
      this.session.setOverlay('daily');
      return;
    }
    this.openProgress('achievements');
  }

  triggerWeeklyProgressAnimation(): void {
    const currentStreak = Math.max(0, Math.min(WEEKLY_ATTENDANCE_TARGET, this.session.progress.weeklyStreak));
    const fromStreak = this.weeklyPendingGrowthFrom ?? Math.max(0, currentStreak - 1);
    this.weeklyPendingGrowthFrom = null;
    const fromRatio = Math.max(0, Math.min(1, fromStreak / WEEKLY_ATTENDANCE_TARGET));
    const toRatio = Math.max(0, Math.min(1, currentStreak / WEEKLY_ATTENDANCE_TARGET));
    if (this.session.progress.reducedMotion || Math.abs(toRatio - fromRatio) < 0.001) {
      this.weeklyAnimFromRatio = toRatio;
      this.weeklyAnimToRatio = toRatio;
      this.weeklyAnimElapsed = 0;
      this.weeklyAnimDuration = 0;
      this.weeklyPendingGoldenOnComplete = false;
      if (currentStreak >= WEEKLY_ATTENDANCE_TARGET) {
        this.triggerWeeklyGoldenUnlockFx(false);
      }
      return;
    }
    this.weeklyAnimFromRatio = fromRatio;
    this.weeklyAnimToRatio = toRatio;
    this.weeklyAnimElapsed = 0;
    this.weeklyAnimDuration = 0.85;
    this.weeklyPendingGoldenOnComplete = currentStreak >= WEEKLY_ATTENDANCE_TARGET;
  }

  triggerWeeklyGoldenUnlockFx(playSound = true): void {
    if (playSound) this.play('complete');
    this.weeklyGoldBurstTtl = this.session.progress.reducedMotion ? 0.55 : this.weeklyGoldBurstDuration;
    this.boxFlashTtl = Math.max(this.boxFlashTtl, 1.3);
    if (this.session.progress.reducedMotion) return;

    const palette = ['#fef08a', '#fbbf24', '#f59e0b', '#fde047', '#ffffff'];
    const origins = [
      { x: 188, y: 483 },
      { x: 304, y: 483 },
      { x: 74, y: 420 },
    ];
    for (let i = 0; i < 28; i++) {
      const origin = origins[i % origins.length];
      const angle = (Math.PI * 2 * i) / 28 + (Math.random() - 0.5) * 0.25;
      const speed = 55 + Math.random() * 145;
      const ttl = 0.75 + Math.random() * 0.85;
      this.weeklyParticles.push({
        x: origin.x + (Math.random() - 0.5) * 20,
        y: origin.y + (Math.random() - 0.5) * 10,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 48,
        size: 3.5 + Math.random() * 4.5,
        color: palette[i % palette.length],
        ttl,
        maxTtl: ttl,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 8,
        kind: i % 3 === 0 ? 'star' : i % 3 === 1 ? 'coin' : 'spark',
      });
    }
  }

  inspectWeeklyDay(day: number): void {
    const w = this.getWeeklyAttendanceState();
    if (day === w.target && w.canClaim) {
      this.claimWeeklyAttendance();
      return;
    }
    if (w.canMakeup && day === w.weeklyStreak + 1) {
      void this.requestWeeklyMakeup();
      return;
    }
    this.play('select');
    if (day <= w.weeklyStreak) {
      this.showToast(this.t('weeklyDayDoneToast', { day, done: w.weeklyStreak, max: w.target }));
    } else {
      this.showToast(this.t('weeklyDayLockedToast', { day, done: w.weeklyStreak, max: w.target }));
    }
  }

  get hasRewardedAds(): boolean {
    return this.adapter.rewardedAvailable();
  }

  canWatchWeeklyMakeup(): boolean {
    return this.session.canClaimWeeklyMakeup && this.canWatchPlacement('weekly-makeup');
  }

  async requestWeeklyMakeup(): Promise<boolean> {
    if (!this.session.canClaimWeeklyMakeup || this.weeklyMakeupBusy) return false;
    if (this.adapter.rewardedAvailable()) {
      if (!this.canWatchWeeklyMakeup()) {
        this.play('locked');
        this.showToast(this.t('adUnavailable'));
        return false;
      }
      this.weeklyMakeupBusy = true;
      let ok = false;
      try {
        ok = await this.showRewarded('weekly-makeup');
      } finally {
        this.weeklyMakeupBusy = false;
      }
      if (!ok) {
        this.showToast(this.t('adUnavailable'));
        return false;
      }
    }
    return this.claimWeeklyMakeup();
  }

  claimWeeklyMakeup(): boolean {
    const res = this.session.claimWeeklyMakeup();
    if (!res) return false;
    this.play('complete');
    this.weeklyPendingGrowthFrom = Math.max(0, res.streak - 1);
    this.triggerWeeklyProgressAnimation();
    this.showToast(this.t('weeklyMakeupToast', { day: res.streak }));
    return true;
  }

  startDailyPatrol(): void {
    const cleared = this.getDailyClearedCount();
    if (this.session.canOpenDailyBox) {
      this.requestDailyBoxReward();
      return;
    }
    if (cleared < 3) {
      this.startRun('daily');
    } else {
      this.showToast(this.t('dailyCompletedToast'));
    }
  }

  claimWeeklyAttendance(): boolean {
    const res = this.session.claimWeeklyReward();
    if (!res) {
      this.play('locked');
      this.showToast(this.t('weeklyStartHint'));
      return false;
    }
    this.play('complete');
    this.triggerWeeklyGoldenUnlockFx(false);
    this.catPose = 'celebrate';
    this.catPoseTtl = 2.6;
    if (res.unlockedOutfitId) {
      this.showToast(this.t('weeklyClaimToastOutfit', {
        days: WEEKLY_ATTENDANCE_TARGET,
        item: this.outfitName(res.unlockedOutfitId),
        power: res.power,
        shards: res.shards,
      }));
    } else {
      const toolKey = res.bonusTool === 'drill' ? 'toolDrill' : res.bonusTool === 'patch' ? 'toolPatch' : 'toolWrench';
      this.showToast(this.t('weeklyClaimToastRepeat', {
        days: WEEKLY_ATTENDANCE_TARGET,
        power: res.power,
        shards: res.shards,
        tool: this.t(toolKey),
      }));
    }
    return true;
  }

  getWeeklyAttendanceState(): {
    dailyStreak: number;
    weeklyStreak: number;
    target: number;
    midTarget: number;
    midClaimed: boolean;
    rewardClaimed: boolean;
    canClaim: boolean;
    canMakeup: boolean;
    progressRatio: number;
    displayRatio: number;
    isAnimating: boolean;
    goldenBurstRatio: number;
    outfitUnlocked: boolean;
  } {
    const p = this.session.progress;
    const weeklyStreak = Math.max(0, Math.min(WEEKLY_ATTENDANCE_TARGET, p.weeklyStreak));
    const progressRatio = Math.max(0, Math.min(1, weeklyStreak / WEEKLY_ATTENDANCE_TARGET));
    const isAnimating = this.weeklyAnimDuration > 0 && this.weeklyAnimElapsed < this.weeklyAnimDuration;
    let displayRatio = progressRatio;
    if (isAnimating) {
      const t = Math.max(0, Math.min(1, this.weeklyAnimElapsed / this.weeklyAnimDuration));
      const eased = 1 - Math.pow(1 - t, 3);
      displayRatio = this.weeklyAnimFromRatio + (this.weeklyAnimToRatio - this.weeklyAnimFromRatio) * eased;
    }
    const goldenBurstRatio = this.weeklyGoldBurstTtl > 0
      ? Math.max(0, Math.min(1, this.weeklyGoldBurstTtl / this.weeklyGoldBurstDuration))
      : 0;
    return {
      dailyStreak: p.dailyStreak,
      weeklyStreak,
      target: WEEKLY_ATTENDANCE_TARGET,
      midTarget: WEEKLY_MID_MILESTONE_DAY,
      midClaimed: p.weeklyMidClaimed,
      rewardClaimed: p.weeklyRewardClaimed,
      canClaim: this.session.canClaimWeeklyReward,
      canMakeup: this.session.canClaimWeeklyMakeup,
      progressRatio,
      displayRatio,
      isAnimating,
      goldenBurstRatio,
      outfitUnlocked: p.unlockedItems.includes('outfit:engineer'),
    };
  }

  getTomorrowRetentionHook(): {
    tomorrowDayKey: string;
    weatherKey: WeatherKey;
    weatherLabel: string;
    resident: string;
    district: TownDistrictId;
    forecastLine: string;
    milestoneText: string;
    homeLabel: string;
    compactLabel: string;
  } {
    const today = this.adapter.getDayKey();
    const tomorrowDayKey = nextDayKey(today) || today;
    const weatherKey = tomorrowWeatherForecast(today, this.session.progress.weatherPreset);
    const spec = WEATHER_BACKDROP_MAP[weatherKey];
    const weatherLabel = this.t(spec.labelKey);
    const req = getDailyTownRequests(tomorrowDayKey)[0];
    const weekly = this.getWeeklyAttendanceState();

    let milestoneText: string;
    let compactMilestone: string;
    if (weekly.canClaim) {
      milestoneText = this.t('weeklyGrandReadyHook', { item: this.outfitName('engineer') });
      compactMilestone = '5天全勤大奖待领';
    } else if (weekly.weeklyStreak < weekly.midTarget && !weekly.midClaimed) {
      const left = Math.max(1, weekly.midTarget - weekly.weeklyStreak);
      milestoneText = this.t('weeklyNextMidHook', {
        left,
        power: ECONOMY_WEIGHTS.coins.weeklyMidMilestonePower,
        shards: ECONOMY_WEIGHTS.coins.weeklyMidMilestoneShards,
      });
      compactMilestone = `再打卡${left}天领第3天补给`;
    } else if (weekly.weeklyStreak < weekly.target) {
      const left = Math.max(1, weekly.target - weekly.weeklyStreak);
      milestoneText = this.t('weeklyNextGrandHook', {
        left,
        item: this.outfitName('engineer'),
        power: ECONOMY_WEIGHTS.coins.weeklyGrandPower,
      });
      compactMilestone = `再打卡${left}天解锁传奇工装`;
    } else {
      const streak = Math.max(1, weekly.dailyStreak);
      milestoneText = this.t('dailyStreakKeepHook', { days: streak });
      compactMilestone = `已连勤 ${streak} 天`;
    }

    const homeLabel = weekly.weeklyStreak < weekly.target
      ? this.t('tomorrowHomeHook', { weather: weatherLabel.slice(0, 2), done: weekly.weeklyStreak, target: weekly.target })
      : this.t('tomorrowHomeStreakHook', { weather: weatherLabel.slice(0, 2), days: Math.max(1, weekly.dailyStreak) });

    return {
      tomorrowDayKey,
      weatherKey,
      weatherLabel,
      resident: req.resident,
      district: req.district,
      forecastLine: this.t('tomorrowForecastLine', { weather: weatherLabel, resident: req.resident }),
      milestoneText,
      homeLabel,
      compactLabel: `明日${weatherLabel.slice(0, 2)} · ${compactMilestone}`,
    };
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
      flywheel: 'houseFlywheel',
      collector: 'houseCollector',
    };
    return this.t(map[id] ?? 'houseFeeder');
  }

  private furnitureSpeechLine(id: string): string {
    if (id === 'feeder') return this.t('atticActFeeder');
    if (id === 'post') return this.t('atticActPost');
    if (id === 'lamp') return this.t('atticActLamp');
    if (id === 'pinwheel') return this.t('atticActPinwheel');
    if (id === 'flywheel') return this.t('firstRotateFreeToast');
    if (id === 'collector') return this.t('feedDailyThirdShard', { n: 1 });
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

  syncViewport(width: number, height: number, safeTop: number): void {
    this.viewportWidth = width;
    this.viewportHeight = height;
    this.viewportSafeTop = safeTop;
  }

  getHomeDailyPillAnchor(): { x: number; y: number } {
    const topY = this.viewportSafeTop + 8;
    const cardY = topY + 42 + 10;
    const barY = cardY + 52 + 6;
    const dailyW = 154;
    const weatherW = 126;
    const pillGap = 8;
    const rowX = (this.viewportWidth - (dailyW + weatherW + pillGap)) / 2;
    return { x: rowX + dailyW / 2, y: barY + 15 };
  }

  getHomeTechButtonAnchor(): { x: number; y: number } {
    const dockW = 72;
    const dockGap = 8;
    const dockCount = 4;
    const dockStartX = (this.viewportWidth - (dockW * dockCount + dockGap * (dockCount - 1))) / 2;
    const workshopX = dockStartX + 3 * (dockW + dockGap) + dockW / 2;
    const dockY = this.viewportHeight - 68;
    const dockH = 52;
    return { x: workshopX, y: dockY + dockH / 2 };
  }

  getDailyModalOrderAnchor(): { x: number; y: number } {
    const my = this.viewportSafeTop;
    return { x: this.viewportWidth / 2, y: my + 104 + 180 };
  }

  getDailyModalTechAnchor(): { x: number; y: number } {
    return { x: this.viewportWidth / 2, y: this.viewportSafeTop + 48 };
  }

  hasTownOrdersAttention(): { todayIncomplete: boolean; weekIncomplete: boolean; any: boolean } {
    const todayIncomplete = this.getDailyClearedCount() < 3 || this.session.canOpenDailyBox;
    const weekIncomplete = this.getWeeklyAttendanceState().canClaim;
    return {
      todayIncomplete,
      weekIncomplete,
      any: todayIncomplete || weekIncomplete,
    };
  }

  triggerLightShake(duration = 0.16, haptic = true): void {
    if (!this.session.progress.reducedMotion) {
      this.shakeTtl = Math.max(this.shakeTtl, duration);
    }
    if (haptic) {
      this.adapter.vibrateLight?.();
    }
  }

  private spawnOrderArrivalSparks(x: number, y: number): void {
    this.orderArrivalSparks.push({
      x,
      y,
      vx: 0,
      vy: 0,
      size: 32,
      color: '#34d399',
      glowColor: '#fde047',
      ttl: 0.52,
      maxTtl: 0.52,
      rot: 0,
      vrot: 0,
      kind: 'ring',
      gravity: 0,
      drag: 1,
      itemId: 'order-tech',
    });
    if (this.session.progress.reducedMotion) return;
    const palette = ['#fde047', '#34d399', '#38bdf8', '#ffffff'];
    for (let i = 0; i < 12; i++) {
      const angle = (Math.PI * 2 * i) / 12 + (Math.random() - 0.5) * 0.3;
      const speed = 34 + Math.random() * 68;
      const ttl = 0.45 + Math.random() * 0.35;
      this.orderArrivalSparks.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: 3 + Math.random() * 3.5,
        color: palette[i % palette.length],
        glowColor: '#34d399',
        ttl,
        maxTtl: ttl,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 8,
        kind: i % 2 === 0 ? 'sparkle' : 'star',
        gravity: 30,
        drag: 0.3,
        itemId: 'order-tech',
      });
    }
  }

  getHomeCatHouseAnchor(): { x: number; y: number } {
    const stageCy = 422 + Math.max(0, this.viewportHeight - 667) * 0.32;
    return { x: this.viewportWidth / 2, y: stageCy - 18 };
  }

  interactResidentCat(index: number): void {
    const req = this.getDailyTownRequests()[index];
    if (!req) return;
    if (this.catBubbleTtl > 0 && this.catBubbleResidentIndex === index) {
      this.play('select');
      this.dismissCatSpeech();
      return;
    }
    this.play('meow');
    const cleanQuote = req.thankYou.replace(/^[“"]|[”"]$/g, '');
    this.showCatSpeech(
      this.t('residentTapSpeech', { resident: req.resident, quote: cleanQuote }),
      'wave',
      4.2,
      {
        speaker: req.resident,
        quote: `“${cleanQuote}”`,
        residentId: req.id,
        residentIndex: index,
      },
    );
  }

  cycleResidentThankYou(): void {
    const reqs = this.getDailyTownRequests();
    const nextIdx = this.catBubbleResidentIndex === null
      ? 0
      : (this.catBubbleResidentIndex + 1) % reqs.length;
    this.interactResidentCat(nextIdx);
  }

  launchDailyDistrictClimax(): void {
    this.pendingDailyDistrictClimax = false;
    this.pendingOrderEnergyTransfer = false;
    this.dailyClimaxTtl = this.dailyClimaxDuration;
    this.dailyClimaxChimeStep = 0;
    this.homeHouseArcGlowTtl = Math.max(this.homeHouseArcGlowTtl, 2.6);
    this.triggerOrderToTechTransfer('home', undefined, true);
    const reqs = this.getDailyTownRequests();
    const climaxSpeech = this.pendingDailyDistrictBubble
      ?? this.t('dailyClimaxSpeech', { residents: reqs.map((entry) => entry.resident).join('、') });
    this.pendingDailyDistrictBubble = null;
    this.showCatSpeech(climaxSpeech, 'celebrate', 4.8, {
      speaker: this.t('dailyClimaxCardTitle'),
      quote: climaxSpeech,
      residentId: reqs[0]?.id ?? null,
      residentIndex: null,
    });
    this.play('celebrate');
  }

  triggerOrderToTechTransfer(
    mode: 'home' | 'modal' = 'home',
    origin?: { x: number; y: number },
    includeHouseArc = false,
  ): void {
    this.pendingOrderEnergyTransfer = false;
    const from = origin ?? (mode === 'home' ? this.getHomeDailyPillAnchor() : this.getDailyModalOrderAnchor());
    const to = mode === 'home' ? this.getHomeTechButtonAnchor() : this.getDailyModalTechAnchor();
    const targetKind: 'home-tech' | 'modal-tech' = mode === 'home' ? 'home-tech' : 'modal-tech';

    this.triggerLightShake(0.16, true);
    this.techButtonGlowTtl = Math.max(this.techButtonGlowTtl, 1.35);
    if (mode === 'home' && includeHouseArc) {
      this.homeHouseArcGlowTtl = Math.max(this.homeHouseArcGlowTtl, 2.4);
    }

    if (this.session.progress.reducedMotion) {
      this.play('spark');
      this.spawnOrderArrivalSparks(to.x, to.y);
      if (mode === 'home' && includeHouseArc) {
        this.houseCollectFlashTtl = Math.max(this.houseCollectFlashTtl, 1.4);
      }
      return;
    }

    this.orderEnergyArrivalPending = true;
    const palette = [
      { color: '#fde047', glow: '#f59e0b' },
      { color: '#34d399', glow: '#10b981' },
      { color: '#38bdf8', glow: '#0284c7' },
      { color: '#fef08a', glow: '#fbbf24' },
    ];
    const count = 14;
    for (let i = 0; i < count; i++) {
      const swatch = palette[i % palette.length];
      const sx = from.x + (Math.random() - 0.5) * 32;
      const sy = from.y + (Math.random() - 0.5) * 14;
      const midX = (sx + to.x) * 0.5;
      const midY = (sy + to.y) * 0.5;
      const arcLift = mode === 'home' ? -16 + (Math.random() - 0.5) * 44 : (i % 2 === 0 ? -72 : 34);
      const arcSide = (i - (count - 1) / 2) * 14 + (Math.random() - 0.5) * 22;
      this.orderEnergyParticles.push({
        sx,
        sy,
        cx: midX + arcSide,
        cy: midY + arcLift,
        tx: to.x,
        ty: to.y,
        x: sx,
        y: sy,
        delay: i * 0.028,
        elapsed: 0,
        duration: 0.56 + Math.random() * 0.22,
        size: 3.8 + Math.random() * 2.6,
        color: swatch.color,
        glowColor: swatch.glow,
        trail: [{ x: sx, y: sy }],
        arrived: false,
        fadeTtl: 0.14,
        targetKind,
      });
    }

    if (mode === 'home' && includeHouseArc) {
      const houseTarget = this.getHomeCatHouseAnchor();
      this.orderHouseArrivalPending = true;
      const houseCount = 12;
      for (let i = 0; i < houseCount; i++) {
        const swatch = palette[(i + 1) % palette.length];
        const sx = from.x + (Math.random() - 0.5) * 28;
        const sy = from.y + (Math.random() - 0.5) * 10;
        const midX = (sx + houseTarget.x) * 0.5;
        const midY = (sy + houseTarget.y) * 0.5;
        const arcSide = (i - (houseCount - 1) / 2) * 16 + (Math.random() - 0.5) * 20;
        this.orderEnergyParticles.push({
          sx,
          sy,
          cx: midX + arcSide,
          cy: midY - 18 + (Math.random() - 0.5) * 24,
          tx: houseTarget.x,
          ty: houseTarget.y,
          x: sx,
          y: sy,
          delay: 0.08 + i * 0.032,
          elapsed: 0,
          duration: 0.68 + Math.random() * 0.2,
          size: 4.2 + Math.random() * 2.4,
          color: swatch.color,
          glowColor: swatch.glow,
          trail: [{ x: sx, y: sy }],
          arrived: false,
          fadeTtl: 0.14,
          targetKind: 'home-house',
        });
      }
    }
  }

  getHouseAtticAnchor(id: string): { x: number; y: number } {
    switch (id) {
      case 'feeder': return { x: 321, y: 406 };
      case 'post': return { x: 76, y: 402 };
      case 'lamp': return { x: 38, y: 318 };
      case 'pinwheel': return { x: 331, y: 320 };
      case 'cushion': return { x: 255, y: 428 };
      case 'shelf': return { x: 44, y: 210 };
      case 'flywheel': return { x: 96, y: 252 };
      case 'collector': return { x: 244, y: 252 };
      default: return { x: 187, y: 372 };
    }
  }

  getHouseNodeGlowAlpha(id: string): number {
    const ttl = this.houseNodeGlowTtl[id] ?? 0;
    if (ttl <= 0) return 0;
    return Math.min(1, ttl / 1.4);
  }

  triggerHouseUpgradeParticles(id: string, origin?: { x: number; y: number }): void {
    const theme = HOUSE_PARTICLE_THEMES[id] ?? HOUSE_PARTICLE_THEMES.feeder;
    const anchor = origin ?? this.getHouseAtticAnchor(id);
    this.houseNodeGlowTtl[id] = 2.6;

    if (this.session.progress.reducedMotion) {
      this.houseParticles.push({
        x: anchor.x,
        y: anchor.y,
        vx: 0,
        vy: 0,
        size: 36,
        color: theme.palette[0],
        glowColor: theme.glowColor,
        ttl: 1.1,
        maxTtl: 1.1,
        rot: 0,
        vrot: 0,
        kind: 'glow',
        gravity: 0,
        drag: 1,
        itemId: id,
      });
      return;
    }

    // Inner & outer expanding aura rings
    for (let r = 0; r < 2; r++) {
      const ttl = 0.65 + r * 0.25;
      this.houseParticles.push({
        x: anchor.x,
        y: anchor.y,
        vx: 0,
        vy: 0,
        size: 26 + r * 22,
        color: r === 0 ? theme.ringColor : theme.glowColor,
        glowColor: theme.glowColor,
        ttl,
        maxTtl: ttl,
        rot: 0,
        vrot: 0,
        kind: 'ring',
        gravity: 0,
        drag: 1,
        itemId: id,
      });
    }

    // Soft ambient glow halos drifting from the upgraded node
    for (let g = 0; g < 6; g++) {
      const angle = (Math.PI * 2 * g) / 6 + Math.random() * 0.4;
      const speed = 18 + Math.random() * 34;
      const ttl = 0.85 + Math.random() * 0.55;
      this.houseParticles.push({
        x: anchor.x + (Math.random() - 0.5) * 20,
        y: anchor.y + (Math.random() - 0.5) * 16,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - theme.upwardLift * 0.35,
        size: 16 + Math.random() * 14,
        color: theme.palette[g % theme.palette.length],
        glowColor: theme.glowColor,
        ttl,
        maxTtl: ttl,
        rot: 0,
        vrot: 0,
        kind: 'glow',
        gravity: theme.gravity * 0.3,
        drag: 0.35,
        itemId: id,
      });
    }

    // Primary & secondary celebratory sparkles / stars / glowing orbs
    for (let i = 0; i < theme.count; i++) {
      const angle = (Math.PI * 2 * i) / theme.count + (Math.random() - 0.5) * 0.32;
      const speed = 46 + Math.random() * 118;
      const ttl = 0.72 + Math.random() * 0.78;
      const kind = i % 3 === 0 ? theme.primaryKind : i % 3 === 1 ? theme.secondaryKind : 'sparkle';
      this.houseParticles.push({
        x: anchor.x + (Math.random() - 0.5) * 18,
        y: anchor.y + (Math.random() - 0.5) * 14,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - theme.upwardLift,
        size: kind === 'glow' ? 9 + Math.random() * 7 : 3.4 + Math.random() * 4.4,
        color: theme.palette[i % theme.palette.length],
        glowColor: theme.glowColor,
        ttl,
        maxTtl: ttl,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * (id === 'pinwheel' ? 11 : 7),
        kind,
        gravity: theme.gravity,
        drag: 0.28,
        itemId: id,
      });
    }
  }

  triggerHouseInteractParticles(id: string): void {
    const theme = HOUSE_PARTICLE_THEMES[id] ?? HOUSE_PARTICLE_THEMES.feeder;
    const anchor = this.getHouseAtticAnchor(id);
    this.houseNodeGlowTtl[id] = Math.max(this.houseNodeGlowTtl[id] ?? 0, 1.4);
    if (this.session.progress.reducedMotion) return;

    this.houseParticles.push({
      x: anchor.x,
      y: anchor.y,
      vx: 0,
      vy: 0,
      size: 28,
      color: theme.ringColor,
      glowColor: theme.glowColor,
      ttl: 0.55,
      maxTtl: 0.55,
      rot: 0,
      vrot: 0,
      kind: 'ring',
      gravity: 0,
      drag: 1,
      itemId: id,
    });
    for (let i = 0; i < 8; i++) {
      const angle = (Math.PI * 2 * i) / 8 + (Math.random() - 0.5) * 0.3;
      const speed = 32 + Math.random() * 58;
      const ttl = 0.55 + Math.random() * 0.45;
      const kind = i % 2 === 0 ? theme.primaryKind : theme.secondaryKind;
      this.houseParticles.push({
        x: anchor.x + (Math.random() - 0.5) * 12,
        y: anchor.y + (Math.random() - 0.5) * 10,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - theme.upwardLift * 0.65,
        size: kind === 'glow' ? 10 + Math.random() * 5 : 3.2 + Math.random() * 3.2,
        color: theme.palette[i % theme.palette.length],
        glowColor: theme.glowColor,
        ttl,
        maxTtl: ttl,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 8,
        kind,
        gravity: theme.gravity * 0.7,
        drag: 0.32,
        itemId: id,
      });
    }
  }

  buyHouseItem(id: string, origin?: { x: number; y: number }): void {
    const item = findTechNodeUnlockItem(id);
    if (!item) return;
    const isFurniture = HOUSE_ITEMS.some((entry) => entry.id === id);
    if (this.session.progress.house.includes(id)) {
      if (isFurniture) {
        this.interactFurniture(id);
      } else {
        this.play('meow');
        const label = this.getTechNodeEffectLabel(id) || this.houseItemName(id);
        this.showToast(label);
      }
      return;
    }
    const nextCore = nextCoreAtticItem(this.session.progress.house);
    if ((CORE_ATTIC_IDS as readonly string[]).includes(id) && nextCore && nextCore.id !== id) {
      this.play('locked');
      this.showToast(this.t('atticOrderHint', { item: this.houseItemName(nextCore.id) }));
      return;
    }
    if (this.session.unlockTechNode(id, this.adapter.now())) {
      this.play('complete');
      const poses = this.getUnlockedHomePoses();
      const idx = poses.indexOf(item.actionPose);
      if (idx >= 0) this.homePoseIndex = idx;
      this.catPose = item.actionPose;
      this.catPoseTtl = 3.0;
      this.houseCollectFlashTtl = 1.6;
      this.atticInteractId = id;
      this.atticInteractTtl = 2.4;
      this.showCatSpeech(this.furnitureSpeechLine(id), item.actionPose, 4.6);
      this.catPoseTtl = 3.0;
      this.triggerHouseUpgradeParticles(id, origin);
      const effect = this.getTechNodeEffectLabel(id);
      this.showToast(this.t('techConnectedToast', { effect: effect || this.houseItemName(id) }));
      return;
    }
    this.play('locked');
    this.showToast(this.t('houseNeed', { count: Math.max(0, item.cost - this.session.progress.coins) }));
  }

  buyHouseExpansion(origin?: { x: number; y: number }): void {
    const cost = this.session.houseExpansionCost;
    if (cost === null) {
      this.showToast(this.t('houseExpansionMax'));
      return;
    }
    this.session.syncHouseProduction(
      this.adapter.now(),
      this.getWeatherEffects().efficiencyMultiplier,
      this.adapter.getDayKey(),
    );
    if (!this.session.buyHouseExpansion()) {
      this.showToast(this.t('houseNeed', { count: Math.max(0, cost - this.session.progress.coins) }));
      return;
    }
    this.play('complete');
    this.houseCollectFlashTtl = 1.2;
    this.triggerHouseUpgradeParticles('expansion', origin);
    this.showToast(this.t('houseExpansionToast', {
      level: this.session.houseExpansionLevel,
      pct: Math.round(this.session.houseExpansionLevel * 10),
    }));
  }

  buyPrestige(origin?: { x: number; y: number }): void {
    const cost = this.session.prestigeCost;
    if (cost === null) {
      this.showToast(this.t('prestigeMax'));
      return;
    }
    if (!this.session.buyPrestige()) {
      this.showToast(this.t('houseNeed', { count: Math.max(0, cost - this.session.progress.coins) }));
      return;
    }
    this.play('complete');
    this.triggerHouseUpgradeParticles('prestige', origin);
    this.showToast(this.t('prestigeToast', {
      level: this.session.prestigeLevel,
      power: this.session.prestigeLevel * PRESTIGE.powerPctPerLevel,
      house: this.session.prestigeLevel * PRESTIGE.housePctPerLevel,
    }));
  }

  interactFurniture(id: string): void {
    const item = HOUSE_ITEMS.find((entry) => entry.id === id);
    if (!item) return;
    if (!this.session.progress.house.includes(id)) {
      this.play('locked');
      this.showToast(this.t('atticLockedHint'));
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
    this.showCatSpeech(this.furnitureSpeechLine(id), item.actionPose, 4.4);
    this.catPoseTtl = 2.6;
    this.triggerHouseInteractParticles(id);
  }

  atticDoubleLeft(): number {
    const day = this.adapter.getDayKey();
    refreshAdDay(this.session.progress, day);
    const cap = AD_PLACEMENT_CAPS['attic-double'] ?? 3;
    return Math.max(0, cap - placementUsed(this.session.progress, 'attic-double'));
  }

  atticDoubleMax(): number {
    return AD_PLACEMENT_CAPS['attic-double'] ?? 3;
  }

  canWatchAtticDouble(): boolean {
    const attic = this.getAtticSummary();
    return (attic.vaultCoins > 0 || attic.vaultShards > 0) && this.canWatchPlacement('attic-double');
  }

  requestHouseCollect(_target: 'all' | 'coins' | 'shards' = 'all'): void {
    const unifiedTarget = 'all' as const;
    if (this.canWatchAtticDouble()) {
      this.pendingAtticCollectTarget = unifiedTarget;
      this.play('select');
      this.session.setOverlay('atticCollect');
      return;
    }
    this.collectHouseOutput(unifiedTarget, 1);
  }

  confirmAtticCollectNormal(): void {
    this.pendingAtticCollectTarget = 'all';
    if (this.session.overlay === 'atticCollect') this.session.setOverlay(null);
    this.collectHouseOutput('all', 1);
  }

  async confirmAtticCollectDouble(): Promise<boolean> {
    const ok = await this.collectHouseOutputDouble('all');
    if (ok && this.session.overlay === 'atticCollect') {
      this.session.setOverlay(null);
    }
    return ok;
  }

  getAtticOfflineHours(): number {
    const lastCollect = this.session.progress.houseLastCollectAt;
    if (lastCollect <= 0) return 2.0;
    const elapsed = Math.max(0.5, (this.adapter.now() - lastCollect) / 3_600_000);
    return Math.round(Math.min(8, elapsed) * 10) / 10;
  }

  async collectHouseOutputDouble(target: 'all' | 'coins' | 'shards' = 'all'): Promise<boolean> {
    if (this.atticCollectBusy) return false;
    if (!this.canWatchAtticDouble()) {
      this.showToast(this.t('adUnavailable'));
      return false;
    }
    this.atticCollectBusy = true;
    let ok = false;
    try {
      ok = await this.showRewarded('attic-double');
    } finally {
      this.atticCollectBusy = false;
    }
    if (!ok) {
      this.showToast(this.t('adUnavailable'));
      return false;
    }
    if (this.session.overlay === 'atticCollect') {
      this.session.setOverlay(null);
    }
    this.pendingAtticCollectTarget = 'all';
    const hours = this.getAtticOfflineHours();
    const res = this.collectHouseOutput(target, 2);
    if (res) {
      this.triggerDoubleRewardAnimation('attic', res.coins, res.shards, hours);
      return true;
    }
    return false;
  }

  collectHouseOutput(target: 'all' | 'coins' | 'shards' = 'all', multiplier = 1): { coins: number; shards: number } | null {
    const dayKey = this.adapter.getDayKey();
    const res = this.session.collectHouseOutput(
      this.adapter.now(),
      this.getWeatherEffects().efficiencyMultiplier,
      dayKey,
      target,
      multiplier,
    );
    if (!res) {
      const rates = houseProductionRates(this.session.progress.house);
      this.play('select');
      this.showToast(this.t('atticRate', { coins: rates.coinsPerHour, shards: rates.shardsPerHour }));
      return null;
    }
    this.play('complete');
    this.houseCollectFlashTtl = 1.4;
    this.catPose = 'celebrate';
    this.catPoseTtl = 2.2;
    if (res.coins > 0) {
      this.track('coin_gain', { amount: res.coins, source: multiplier > 1 ? 'attic_double' : 'attic' });
    }
    if (res.coins > 0 && res.shards > 0) {
      this.showToast(this.t('atticCollectBoth', { coins: res.coins, shards: res.shards }));
    } else if (res.shards > 0) {
      this.showToast(this.t('atticCollectShards', { shards: res.shards }));
    } else {
      this.showToast(this.t('atticCollect', { coins: res.coins }));
    }
    return res;
  }

  triggerDoubleRewardAnimation(kind: 'attic' | 'daily', coins: number, shards: number, hours = 0): void {
    this.doubleBurstKind = kind;
    this.doubleBurstValues = { coins, shards, hours };
    this.doubleBurstTtl = this.session.progress.reducedMotion ? 0.75 : this.doubleBurstDuration;
    this.play('celebrate');
    this.play('spark');
    this.catPose = 'celebrate';
    this.catPoseTtl = 2.4;
    this.triggerLightShake(0.2, true);

    const particles: typeof this.doubleBurstParticles = [];
    const count = this.session.progress.reducedMotion ? 12 : 36;
    const cx = LOGICAL_WIDTH / 2;
    const cy = LOGICAL_HEIGHT / 2 - 20;
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const speed = 70 + Math.random() * 160;
      particles.push({
        x: cx,
        y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 50,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 10,
        kind: i % 4 === 0 ? 'clock' : i % 4 === 1 ? 'coin' : i % 4 === 2 ? 'shard' : 'spark',
        size: 10 + Math.random() * 8,
        alpha: 1,
      });
    }
    this.doubleBurstParticles = particles;
  }

  dismissDoubleBurst(): void {
    if (this.doubleBurstTtl > 0) {
      this.doubleBurstTtl = 0;
      this.doubleBurstParticles = [];
    }
  }

  getCityElectrificationPct(): number {
    const p = this.session.progress;
    const cleared = p.stars.filter((s, i) => s > 0 || p.bestMoves[i] !== null).length;
    return calculateCityElectrificationPct(cleared, p.house, p.townOrderLog.length);
  }

  districtName(district: TownDistrictId): string {
    const idx = TOWN_DISTRICTS.indexOf(district);
    return REGION_NAMES[idx] ?? REGION_NAMES[0];
  }

  getTownStatus(): TownStatus {
    const p = this.session.progress;
    const pct = this.getCityElectrificationPct();
    const dailyOrdersByDistrict: Record<TownDistrictId, number> = {
      street: 0,
      campus: 0,
      station: 0,
      square: 0,
    };
    for (const entry of p.townOrderLog) {
      const req = getTownRequestById(entry.requestId);
      if (req) dailyOrdersByDistrict[req.district] += 1;
    }

    const districts: TownDistrictStatus[] = REGIONS.map((region, index) => {
      const id = TOWN_DISTRICTS[index] ?? 'street';
      const start = index * LEVELS_PER_REGION;
      const end = Math.min(LEVELS.length, start + LEVELS_PER_REGION);
      let cleared = 0;
      for (let i = start; i < end; i++) {
        if ((p.stars[i] ?? 0) > 0 || p.bestMoves[i] !== null) {
          cleared += 1;
        }
      }
      const total = Math.max(1, end - start);
      const dailyOrders = dailyOrdersByDistrict[id];
      const progressPct = Math.min(100, Math.round(((cleared + dailyOrders * 2) / total) * 100));
      return {
        index,
        id,
        name: region.name,
        cleared,
        dailyOrders,
        progressPct,
        total,
        lit: cleared >= total,
        active: false,
      };
    });

    const unlit = districts.filter((d) => !d.lit);
    const allLit = unlit.length === 0;
    let currentDistrict: TownDistrictStatus;
    if (allLit) {
      currentDistrict = districts[districts.length - 1];
    } else {
      const withProgress = unlit.filter((d) => d.cleared > 0 || d.dailyOrders > 0);
      if (withProgress.length > 0) {
        currentDistrict = withProgress.reduce(
          (best, d) => ((d.cleared + d.dailyOrders) >= (best.cleared + best.dailyOrders) ? d : best),
          withProgress[0],
        );
      } else {
        currentDistrict = unlit[0];
      }
      currentDistrict.active = true;
    }

    const houseTotal = CAT_HOUSE_TECH_TREE.length;
    const houseLitCount = CAT_HOUSE_TECH_TREE.filter((node) => p.house.includes(node.id)).length;

    return {
      pct,
      districts,
      currentDistrict,
      allLit,
      houseLitCount,
      houseTotal,
    };
  }

  getTechNodeEffectLabel(id: string): string {
    const node = CAT_HOUSE_TECH_TREE.find((entry) => entry.id === id);
    if (!node) return '';
    switch (node.stat) {
      case 'extraSteps': return this.t('feedExtraSteps', { n: node.value });
      case 'extraTools': return this.t('feedExtraTools', { n: node.value });
      case 'powerPct': return this.t('feedPowerPct', { n: node.value });
      case 'weatherShieldPct': return this.t('feedWeatherShield', { n: node.value });
      case 'obstacleReduction': return this.t('feedObstacleReduction', { n: node.value });
      case 'shardOn3Star': return this.t('feedShardOn3Star', { n: node.value });
      case 'firstRotateFree': return this.t('feedFirstRotateFree');
      case 'dailyThirdOrderShard': return this.t('feedDailyThirdShard', { n: node.value });
    }
  }

  getOwnedTechBuffLabels(): string[] {
    const b = this.session.techBuffs;
    const labels: string[] = [];
    if (b.extraSteps > 0) labels.push(this.t('feedExtraSteps', { n: b.extraSteps }));
    if (b.extraTools > 0) labels.push(this.t('feedExtraTools', { n: b.extraTools }));
    if (b.powerPct > 0) labels.push(this.t('feedPowerPct', { n: b.powerPct }));
    if (b.weatherShieldPct > 0) labels.push(this.t('feedWeatherShield', { n: b.weatherShieldPct }));
    if (b.obstacleReduction > 0) labels.push(this.t('feedObstacleReduction', { n: b.obstacleReduction }));
    if (b.shardOn3Star) labels.push(this.t('feedShardOn3Star', { n: 1 }));
    if (b.firstRotateFree) labels.push(this.t('feedFirstRotateFree'));
    if (b.dailyThirdOrderShard > 0) labels.push(this.t('feedDailyThirdShard', { n: b.dailyThirdOrderShard }));
    return labels;
  }

  getActiveLevelTechBuffLabels(): string[] {
    const b = this.session.techBuffs;
    const mode = this.session.mode;
    if (mode === 'custom' || mode === 'arena') return [];
    const w = this.getWeatherState();
    const isAdverseOrNight = w.weather === 'rain' || w.weather === 'snow' || w.timeOfDay === 'night';
    const labels: string[] = [];
    if (b.extraSteps > 0 && (mode === 'daily' || mode === 'endless')) {
      labels.push(this.t('feedExtraSteps', { n: b.extraSteps }));
    }
    if (this.session.progress.house.includes('feeder') && mode === 'campaign') {
      labels.push(this.t('feedCampaignBonus', { n: 5 }));
    }
    if (b.extraTools > 0 && (mode === 'campaign' || mode === 'daily' || mode === 'endless')) {
      labels.push(this.t('feedExtraTools', { n: b.extraTools }));
    }
    if (b.powerPct > 0) {
      labels.push(this.t('feedPowerPct', { n: b.powerPct }));
    }
    if (b.weatherShieldPct > 0 && isAdverseOrNight) {
      labels.push(this.t('feedWeatherShield', { n: b.weatherShieldPct }));
    }
    if (b.obstacleReduction > 0 && (mode === 'daily' || mode === 'endless')) {
      labels.push(this.t('feedObstacleReduction', { n: b.obstacleReduction }));
    }
    if (b.shardOn3Star && mode === 'campaign' && !this.session.running && (this.session.progress.stars[this.session.levelIndex] ?? 0) === 0) {
      labels.push(this.t('feedShardOn3Star', { n: 1 }));
    }
    if (b.firstRotateFree && !this.session.firstRotateFreeUsed) {
      labels.push(this.t('feedFirstRotateFree'));
    }
    if (b.dailyThirdOrderShard > 0 && mode === 'daily' && this.session.run?.stage === 2) {
      labels.push(this.t('feedDailyThirdShard', { n: b.dailyThirdOrderShard }));
    }
    return labels;
  }

  checkStarterPowerGrant(): boolean {
    const p = this.session.progress;
    if (p.starterPowerGranted || p.house.includes('feeder')) return false;
    const cleared = p.stars.filter((s, i) => s > 0 || p.bestMoves[i] !== null).length;
    if (cleared < WORKSHOP_UNLOCK_LEVEL) return false;
    p.starterPowerGranted = true;
    this.session.addCoins(STARTER_POWER_GRANT);
    this.pendingStarterPowerBubble = true;
    this.techButtonGlowTtl = Math.max(this.techButtonGlowTtl, 2.5);
    this.showCatSpeech(this.t('starterPowerBubble'), 'celebrate', 5.0);
    this.track('coin_gain', { amount: STARTER_POWER_GRANT, source: 'starter_power' });
    return true;
  }

  getDailyTownRequests(): readonly [TownRequest, TownRequest, TownRequest] {
    return getDailyTownRequests(this.adapter.getDayKey());
  }

  getTownBlessingKey(id: string): TextKey {
    return id === 'feeder' ? 'buffFeeder'
      : id === 'post' ? 'buffPost'
        : id === 'lamp' ? 'buffLamp'
          : id === 'pinwheel' ? 'buffPinwheel'
            : id === 'flywheel' ? 'buffFlywheel'
              : id === 'collector' ? 'buffCollector'
                : id === 'cushion' ? 'buffCushion'
                  : 'buffShelf';
  }

  getTechNodeState(): { buffs: CatHouseTechTreeBuffs; nodes: TechTreeNodeState[] } {
    return this.getTechTreeState();
  }

  getTechTreeState(): { buffs: CatHouseTechTreeBuffs; nodes: TechTreeNodeState[] } {
    return {
      buffs: this.session.techBuffs,
      nodes: this.session.techTree,
    };
  }

  setHouseSubTab(sub: 'station' | 'tech' | 'upgrade'): void {
    this.play('select');
    this.houseSubTab = sub;
    this.workshopScrollY = 0;
  }

  hasUnlockableTech(): boolean {
    const coins = this.session.progress.coins;
    return this.session.techTree.some((entry) => entry.available && coins >= entry.item.cost);
  }

  getTechNodeMeta(id: string): { icon: string; bonusKey: TextKey; scopeKey: TextKey } {
    switch (id) {
      case 'feeder': return { icon: 'foot', bonusKey: 'techBonusTagSteps', scopeKey: 'techNodeScopeDailyEndless' };
      case 'post': return { icon: 'toolbox', bonusKey: 'techBonusTagTools', scopeKey: 'techNodeScopeAllLevels' };
      case 'lamp': return { icon: 'lamp', bonusKey: 'techBonusTagLamp', scopeKey: 'techNodeScopeWeather' };
      case 'pinwheel': return { icon: 'pinwheel', bonusKey: 'techBonusTagPinwheel', scopeKey: 'techNodeScopeFirst3Star' };
      case 'flywheel': return { icon: 'bolt', bonusKey: 'techBonusTagFlywheel', scopeKey: 'techNodeScopeAllLevels' };
      case 'collector': return { icon: 'shard', bonusKey: 'techBonusTagCollector', scopeKey: 'techNodeScopeDailyOrder3' };
      case 'cushion': return { icon: 'bed', bonusKey: 'techBonusTagCushion', scopeKey: 'techNodeScopeDailyEndless' };
      case 'shelf':
      default: return { icon: 'fish', bonusKey: 'techBonusTagShelf', scopeKey: 'techNodeScopeAllLevels' };
    }
  }

  getAtticSummary(): {
    litCount: number;
    nextItem: ReturnType<typeof nextCoreAtticItem>;
    rates: ReturnType<typeof houseProductionRates>;
    coinsCap: number;
    shardsCap: number;
    dailyCoins: number;
    dailyShards: number;
    vaultCoins: number;
    vaultShards: number;
    actionsCount: number;
  } {
    const owned = this.session.progress.house;
    const litCount = CORE_ATTIC_IDS.filter((id) => owned.includes(id)).length;
    const caps = houseDailyCaps(owned);
    const sameDay = this.session.progress.houseCapDay === this.adapter.getDayKey();
    const baseRates = houseProductionRates(owned);
    const expansion = 1 + this.session.houseExpansionLevel * HOUSE_EXPANSION.bonusPerLevel;
    const prestige = 1 + this.session.prestigeLevel * (PRESTIGE.housePctPerLevel / 100);
    const rates = {
      ...baseRates,
      coinsPerHour: Math.round(baseRates.coinsPerHour * expansion * prestige * 100) / 100,
      shardsPerHour: Math.round(baseRates.shardsPerHour * expansion * prestige * 100) / 100,
    };
    return {
      litCount,
      nextItem: nextCoreAtticItem(owned),
      rates,
      coinsCap: caps.coinsCap,
      shardsCap: caps.shardsCap,
      dailyCoins: sameDay ? Math.floor(this.session.progress.houseDailyCoins) : 0,
      dailyShards: sameDay ? Math.floor(this.session.progress.houseDailyShards) : 0,
      vaultCoins: Math.floor(this.session.progress.houseVaultCoins),
      vaultShards: Math.floor(this.session.progress.houseVaultShards),
      actionsCount: litCount,
    };
  }

  play(sound: SoundName, pitchScale?: number): void {
    this.adapter.playSound(sound, pitchScale);
  }

  showToast(message: string): void {
    this.toastText = message;
    this.toastTtl = 2.5;
  }

  pickSceneLine(region: number): string {
    const lines = CAT_SCENE_LINES[region] ?? CAT_SCENE_LINES[0];
    return lines[Math.floor(Math.random() * lines.length)];
  }

  showCatSpeech(
    line: string,
    pose: CatPoseId = 'wave',
    durationSec = 3.8,
    meta?: {
      speaker?: string;
      quote?: string;
      residentId?: string | null;
      residentIndex?: number | null;
    },
  ): void {
    this.catBubbleText = line;
    this.catBubbleSpeaker = meta?.speaker ?? this.t('catMasterSpeaker');
    this.catBubbleQuote = meta?.quote ?? line;
    this.catBubbleResidentId = meta?.residentId ?? null;
    this.catBubbleResidentIndex = meta?.residentIndex ?? null;
    this.catBubbleTtl = durationSec;
    this.catPose = pose;
    this.catPoseTtl = Math.min(2.2, durationSec);
  }

  dismissCatSpeech(): void {
    this.catBubbleTtl = 0;
    this.catBubbleText = '';
    this.catBubbleSpeaker = '';
    this.catBubbleQuote = '';
    this.catBubbleResidentId = null;
    this.catBubbleResidentIndex = null;
  }

  petHomeCat(): void {
    this.play('meow');
    const poses = this.getUnlockedHomePoses();
    this.homePoseIndex = (this.homePoseIndex + 1) % poses.length;
    this.catPose = poses[this.homePoseIndex];
    this.catPoseTtl = 2.4;
    const weather = this.getWeatherState();
    const litCore = CORE_ATTIC_IDS.filter((id) => this.session.progress.house.includes(id));
    let line = '';
    if (weather.weather === 'rain' || weather.weather === 'snow') {
      if (this.homePoseIndex === 0) {
        line = this.weatherSpeechText(weather);
        this.catPose = 'idle';
      } else if (litCore.length > 0) {
        const targetId = litCore[(this.homePoseIndex - 1) % litCore.length];
        this.atticInteractId = targetId;
        this.atticInteractTtl = 1.6;
        line = this.furnitureSpeechLine(targetId);
      } else {
        line = this.weatherSpeechText(weather);
      }
    } else if (litCore.length === 0) {
      line = this.t('atticActDefault');
    } else if (this.homePoseIndex > 0) {
      const targetId = litCore[(this.homePoseIndex - 1) % litCore.length];
      this.atticInteractId = targetId;
      this.atticInteractTtl = 1.6;
      line = this.furnitureSpeechLine(targetId);
    } else {
      line = this.pickSceneLine(Math.floor(Math.random() * 4));
    }
    this.catBubbleText = line;
    this.catBubbleSpeaker = this.t('catMasterSpeaker');
    this.catBubbleQuote = line;
    this.catBubbleResidentId = null;
    this.catBubbleResidentIndex = null;
    this.catBubbleTtl = 4.5;
  }

  petGameCat(): void {
    this.play('meow');
    const pose = CAT_POSE_ORDER[1 + Math.floor(Math.random() * 3)];
    const line = this.session.mode === 'daily'
      ? this.weatherSpeechText(this.getWeatherState())
      : this.pickSceneLine(this.session.level.region);
    this.showCatSpeech(line, pose, 3.8);
  }

  currentHomePose(): CatPoseId {
    if (this.session.screen === 'home') {
      return this.catPoseTtl > 0 ? this.catPose : 'idle';
    }
    const poses = this.getUnlockedHomePoses();
    return poses[this.homePoseIndex % poses.length] ?? 'idle';
  }

  currentHeroLine(): string {
    if (this.catBubbleText && this.catBubbleTtl > 0) return this.catBubbleText;
    const currentLvl = Math.min(LEVELS.length, this.session.progress.lastLevel + 1);
    return this.pickSceneLine(Math.min(3, Math.floor((currentLvl - 1) / LEVELS_PER_REGION)));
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

  beginBootSplash(): void {
    const seen = this.adapter.loadData('circuit_splash_seen_v1') === '1';
    this.splashFirstBoot = !seen;
    this.splashDurationSec = this.splashFirstBoot ? 1.2 : 0.55;
    this.splashElapsedSec = 0;
    this.splashActive = true;
    this.ready = false;
  }

  canSkipSplash(): boolean {
    return this.splashActive && this.splashFirstBoot && this.splashElapsedSec >= 0.6;
  }

  skipSplash(): void {
    if (!this.canSkipSplash()) return;
    this.play('select');
    this.finishBootSplash();
  }

  finishBootSplash(): void {
    if (!this.splashActive && this.ready) return;
    this.splashActive = false;
    this.ready = true;
    this.adapter.saveData('circuit_splash_seen_v1', '1');
  }

  update(dt: number): void {
    if (this.splashActive) {
      this.clockMs += dt * 1000;
      this.splashElapsedSec += dt;
      if (this.splashElapsedSec >= this.splashDurationSec) {
        this.finishBootSplash();
      }
      return;
    }
    if (!this.ready) return;
    this.clockMs += dt * 1000;
    if (this.comboTtl > 0) this.comboTtl = Math.max(0, this.comboTtl - dt);
    if (this.coachTtl > 0) {
      this.coachTtl = Math.max(0, this.coachTtl - dt);
      if (this.coachTtl === 0) this.coachCell = null;
    }
    if (this.mechanicGuide) {
      this.mechanicGuide.ttl = Math.max(0, this.mechanicGuide.ttl - dt);
      if (this.mechanicGuide.ttl === 0) this.mechanicGuide = null;
    }
    if (this.focusedSwitchPair) {
      this.focusedSwitchPair.ttl = Math.max(0, this.focusedSwitchPair.ttl - dt);
      if (this.focusedSwitchPair.ttl === 0) this.focusedSwitchPair = null;
    }
    if (this.switchPulseArcs.length > 0) {
      this.switchPulseArcs = this.switchPulseArcs
        .map((arc) => ({ ...arc, elapsed: arc.elapsed + dt }))
        .filter((arc) => arc.elapsed < arc.duration);
    }
    if (this.focusedLinkGroup) {
      this.focusedLinkGroup.ttl = Math.max(0, this.focusedLinkGroup.ttl - dt);
      if (this.focusedLinkGroup.ttl === 0) this.focusedLinkGroup = null;
    }
    if (this.winSurgeTtl > 0) {
      this.winSurgeTtl = Math.max(0, this.winSurgeTtl - dt);
    }
    if (this.shakeTtl > 0) this.shakeTtl = Math.max(0, this.shakeTtl - dt);
    if (this.boxFlashTtl > 0) this.boxFlashTtl = Math.max(0, this.boxFlashTtl - dt);
    if (this.houseCollectFlashTtl > 0) this.houseCollectFlashTtl = Math.max(0, this.houseCollectFlashTtl - dt);
    if (this.smelterFlashTtl > 0) this.smelterFlashTtl = Math.max(0, this.smelterFlashTtl - dt);
    if (this.weeklyGoldBurstTtl > 0) this.weeklyGoldBurstTtl = Math.max(0, this.weeklyGoldBurstTtl - dt);
    if (this.doubleBurstTtl > 0) {
      this.doubleBurstTtl = Math.max(0, this.doubleBurstTtl - dt);
      if (this.doubleBurstTtl === 0) {
        this.doubleBurstParticles = [];
      }
    }
    if (this.doubleBurstParticles.length) {
      const nextDoubleParticles: typeof this.doubleBurstParticles = [];
      for (const p of this.doubleBurstParticles) {
        const drag = Math.pow(0.35, dt);
        const vy = p.vy * drag + 180 * dt;
        const vx = p.vx * drag;
        const alpha = Math.max(0, this.doubleBurstTtl / this.doubleBurstDuration);
        nextDoubleParticles.push({
          ...p,
          x: p.x + vx * dt,
          y: p.y + vy * dt,
          vx,
          vy,
          rot: p.rot + p.vrot * dt,
          alpha,
        });
      }
      this.doubleBurstParticles = nextDoubleParticles;
    }
    if (this.tapPulseTtl > 0) {
      this.tapPulseTtl = Math.max(0, this.tapPulseTtl - dt);
      if (this.tapPulseTtl === 0) this.tapPulseId = null;
    }
    const targetSound = this.session.progress.muted ? 0 : 1;
    const targetMotion = this.session.progress.reducedMotion ? 1 : 0;
    if (this.session.progress.reducedMotion) {
      this.soundSwitchPos = targetSound;
      this.motionSwitchPos = targetMotion;
    } else {
      const swLerp = Math.min(1, dt * 16);
      this.soundSwitchPos += (targetSound - this.soundSwitchPos) * swLerp;
      this.motionSwitchPos += (targetMotion - this.motionSwitchPos) * swLerp;
    }
    if (this.weeklyAnimDuration > 0 && this.weeklyAnimElapsed < this.weeklyAnimDuration) {
      this.weeklyAnimElapsed = Math.min(this.weeklyAnimDuration, this.weeklyAnimElapsed + dt);
      if (this.weeklyAnimElapsed >= this.weeklyAnimDuration) {
        this.weeklyAnimDuration = 0;
        if (this.weeklyPendingGoldenOnComplete) {
          this.weeklyPendingGoldenOnComplete = false;
          this.triggerWeeklyGoldenUnlockFx();
        }
      }
    }
    if (this.weeklyParticles.length) {
      const nextWeeklyParticles: WeeklyGoldParticle[] = [];
      for (const wp of this.weeklyParticles) {
        const ttl = wp.ttl - dt;
        if (ttl <= 0) continue;
        const drag = Math.pow(0.32, dt);
        nextWeeklyParticles.push({
          ...wp,
          x: wp.x + wp.vx * dt,
          y: wp.y + wp.vy * dt,
          vx: wp.vx * drag,
          vy: wp.vy * drag + 165 * dt,
          rot: wp.rot + wp.vrot * dt,
          ttl,
        });
      }
      this.weeklyParticles = nextWeeklyParticles;
    }
    if (this.houseParticles.length) {
      const nextHouseParticles: HouseParticle[] = [];
      for (const hp of this.houseParticles) {
        const ttl = hp.ttl - dt;
        if (ttl <= 0) continue;
        const drag = Math.pow(hp.drag, dt);
        nextHouseParticles.push({
          ...hp,
          x: hp.x + hp.vx * dt,
          y: hp.y + hp.vy * dt,
          vx: hp.vx * drag,
          vy: hp.vy * drag + hp.gravity * dt,
          rot: hp.rot + hp.vrot * dt,
          ttl,
        });
      }
      this.houseParticles = nextHouseParticles;
    }
    for (const key of Object.keys(this.houseNodeGlowTtl)) {
      const rem = this.houseNodeGlowTtl[key] - dt;
      if (rem <= 0) {
        delete this.houseNodeGlowTtl[key];
      } else {
        this.houseNodeGlowTtl[key] = rem;
      }
    }
    if (this.techButtonGlowTtl > 0) {
      this.techButtonGlowTtl = Math.max(0, this.techButtonGlowTtl - dt);
    }
    if (this.dailyClimaxTtl > 0) {
      this.dailyClimaxTtl = Math.max(0, this.dailyClimaxTtl - dt);
      const climaxAge = this.dailyClimaxDuration - this.dailyClimaxTtl;
      if (climaxAge >= 0.45 && this.dailyClimaxChimeStep < 1) {
        this.dailyClimaxChimeStep = 1;
        this.play('light');
      }
      if (climaxAge >= 0.85 && this.dailyClimaxChimeStep < 2) {
        this.dailyClimaxChimeStep = 2;
        this.play('meow');
      }
    }
    if (this.homeHouseArcGlowTtl > 0) {
      this.homeHouseArcGlowTtl = Math.max(0, this.homeHouseArcGlowTtl - dt);
    }
    if (this.pendingDailyDistrictClimax && this.session.screen === 'home' && this.session.overlay === null) {
      this.launchDailyDistrictClimax();
    } else if (this.pendingOrderEnergyTransfer && this.session.screen === 'home' && this.session.overlay === null) {
      this.triggerOrderToTechTransfer('home');
    }
    if (this.orderEnergyParticles.length) {
      const nextOrderParticles: OrderEnergyParticle[] = [];
      for (const op of this.orderEnergyParticles) {
        if (op.delay > 0) {
          nextOrderParticles.push({ ...op, delay: Math.max(0, op.delay - dt) });
          continue;
        }
        if (op.arrived) {
          const fadeTtl = op.fadeTtl - dt;
          if (fadeTtl <= 0) continue;
          const trimmedTrail = op.trail.length > 1 ? op.trail.slice(1) : op.trail;
          nextOrderParticles.push({ ...op, fadeTtl, trail: trimmedTrail });
          continue;
        }
        const elapsed = op.elapsed + dt;
        const rawT = Math.min(1, elapsed / op.duration);
        const u = rawT < 0.5 ? 2 * rawT * rawT : 1 - Math.pow(-2 * rawT + 2, 2) / 2;
        const inv = 1 - u;
        const nx = inv * inv * op.sx + 2 * inv * u * op.cx + u * u * op.tx;
        const ny = inv * inv * op.sy + 2 * inv * u * op.cy + u * u * op.ty;
        const trail = [...op.trail, { x: nx, y: ny }].slice(-7);
        const arrived = rawT >= 1;
        if (arrived) {
          if (op.targetKind === 'home-house') {
            this.houseCollectFlashTtl = Math.max(this.houseCollectFlashTtl, 1.5);
            this.homeHouseArcGlowTtl = Math.max(this.homeHouseArcGlowTtl, 2.0);
            if (this.orderHouseArrivalPending) {
              this.orderHouseArrivalPending = false;
              this.play('spark');
              this.triggerLightShake(0.14, true);
              this.spawnOrderArrivalSparks(op.tx, op.ty);
            }
          } else {
            this.techButtonGlowTtl = Math.max(this.techButtonGlowTtl, 1.55);
            if (this.orderEnergyArrivalPending) {
              this.orderEnergyArrivalPending = false;
              this.play('spark');
              this.triggerLightShake(0.12, true);
              this.spawnOrderArrivalSparks(op.tx, op.ty);
            }
          }
        }
        nextOrderParticles.push({ ...op, elapsed, x: nx, y: ny, trail, arrived });
      }
      this.orderEnergyParticles = nextOrderParticles;
    }
    if (this.orderArrivalSparks.length) {
      const nextSparks: HouseParticle[] = [];
      for (const sp of this.orderArrivalSparks) {
        const ttl = sp.ttl - dt;
        if (ttl <= 0) continue;
        const drag = Math.pow(sp.drag, dt);
        nextSparks.push({
          ...sp,
          x: sp.x + sp.vx * dt,
          y: sp.y + sp.vy * dt,
          vx: sp.vx * drag,
          vy: sp.vy * drag + sp.gravity * dt,
          rot: sp.rot + sp.vrot * dt,
          ttl,
        });
      }
      this.orderArrivalSparks = nextSparks;
    }
    if (this.atticInteractTtl > 0) {
      this.atticInteractTtl = Math.max(0, this.atticInteractTtl - dt);
      if (this.atticInteractTtl === 0) this.atticInteractId = null;
    }
    this.houseSyncAccum += dt;
    if (this.houseSyncAccum >= 4) {
      this.houseSyncAccum = 0;
      if (this.session.progress.house.length > 0) {
        this.session.syncHouseProduction(this.adapter.now(), this.getWeatherEffects().efficiencyMultiplier, this.adapter.getDayKey());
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
          // Reverse-linked tiles animate counter-clockwise; regular tiles animate clockwise
          if (tiles[i].linkDir === -1) {
            if (diff > 10) diff -= 360;
          } else {
            if (diff < -10) diff += 360;
          }
          this.visualAngles[i] = cur + diff * Math.min(1, dt * 20);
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
      if (this.catBubbleTtl === 0) {
        this.dismissCatSpeech();
      }
    }
    if (this.catShockTtl > 0) {
      this.catShockTtl = Math.max(0, this.catShockTtl - dt);
      if (this.catShockTtl === 0) {
        this.catShockKind = null;
        this.catShockCell = null;
      }
    }
    if (this.catPoseTtl > 0) {
      this.catPoseTtl = Math.max(0, this.catPoseTtl - dt);
      if (this.catPoseTtl === 0) {
        if (this.session.phase === 'playing') {
          this.catPose = this.session.hint ? 'salute' : 'idle';
        } else if (this.session.screen === 'home') {
          this.catPose = 'idle';
        }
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
      const tickScale = this.session.mode === 'arena' ? 1 : this.getWeatherEffects().timeTickScale;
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

  get pressedTileIndex(): number | null {
    if (this.session.screen !== 'game' || this.session.overlay !== null) return null;
    if (!this.touchDownPt && !this.pressedRegionId) return null;
    const activeId = this.pressedRegionId ?? this.hoveredRegionId;
    if (activeId && activeId.startsWith('tile-')) {
      const idx = parseInt(activeId.slice(5), 10);
      return Number.isFinite(idx) && idx >= 0 && idx < this.session.level.tiles.length ? idx : null;
    }
    return null;
  }

  private hitTest(pt: TouchPoint): HitRegion | null {
    let bestTileHit: { region: HitRegion; distSq: number } | null = null;
    for (let i = this.regions.length - 1; i >= 0; i--) {
      const r = this.regions[i];
      if (r.clipY !== undefined && r.clipH !== undefined) {
        if (pt.y < r.clipY || pt.y > r.clipY + r.clipH) continue;
      }
      if (pt.x >= r.x && pt.x <= r.x + r.w && pt.y >= r.y && pt.y <= r.y + r.h) {
        if (r.id.startsWith('tile-')) {
          const cx = r.x + r.w / 2;
          const cy = r.y + r.h / 2;
          const distSq = (pt.x - cx) ** 2 + (pt.y - cy) ** 2;
          if (!bestTileHit || distSq < bestTileHit.distSq) {
            bestTileHit = { region: r, distSq };
          }
        } else {
          return r;
        }
      }
    }
    if (bestTileHit) return bestTileHit.region;
    return null;
  }

  handleTouchStart(pt: TouchPoint): void {
    this.touchDownPt = pt;
    this.touchLastPt = pt;
    this.draggingScroll = false;
    const hit = this.hitTest(pt);
    this.pressedRegionId = hit?.id ?? null;
    if (hit) this.hoveredRegionId = hit.id;
  }

  handleTouchMove(pt: TouchPoint): void {
    const hit = this.hitTest(pt);
    this.hoveredRegionId = hit?.id ?? null;
    this.adapter.setCursor(hit && hit.cursor !== 'default' ? 'pointer' : 'default');

    if (!this.touchDownPt || !this.touchLastPt) return;
    const totalDy = Math.abs(pt.y - this.touchDownPt.y);
    const stepDy = pt.y - this.touchLastPt.y;
    const dailyScrollable = this.session.overlay === 'daily'
      && (this.dailyOrderTab === 'log' || (this.dailySection === 'today' && this.dailyTodayMaxScrollY > 0));
    if (totalDy > 8 && (this.session.screen === 'levels' || this.session.overlay === 'skins' || this.session.overlay === 'progress' || this.session.overlay === 'tech' || dailyScrollable)) {
      this.draggingScroll = true;
      this.pressedRegionId = null;
      this.applyScroll(-stepDy);
    } else if (!this.draggingScroll && this.session.screen === 'game') {
      this.pressedRegionId = hit?.id ?? null;
    }
    this.touchLastPt = pt;
  }

  handleTouchEnd(pt: TouchPoint): void {
    const wasDragging = this.draggingScroll;
    this.touchDownPt = null;
    this.touchLastPt = null;
    this.draggingScroll = false;
    this.pressedRegionId = null;
    if (wasDragging) return;
    if (!this.ready) {
      if (this.splashActive) {
        const hit = this.hitTest(pt);
        if (hit && hit.id === 'splash-skip') {
          hit.onTap();
        }
      }
      return;
    }

    const hit = this.hitTest(pt);
    if (hit) {
      if (!this.session.progress.reducedMotion) {
        this.tapPulseId = hit.id;
        this.tapPulseTtl = this.tapPulseDuration;
      }
      hit.onTap();
    }
  }

  handleScroll(deltaY: number): void {
    if (!this.ready) return;
    const dailyScrollable = this.session.overlay === 'daily'
      && (this.dailyOrderTab === 'log' || (this.dailySection === 'today' && this.dailyTodayMaxScrollY > 0));
    if (this.session.screen === 'levels' || this.session.overlay === 'skins' || this.session.overlay === 'progress' || this.session.overlay === 'tech' || dailyScrollable) {
      this.applyScroll(deltaY * 0.45);
    }
  }

  private applyScroll(delta: number): void {
    if (this.session.overlay === 'progress') {
      this.progressScrollY = Math.max(0, Math.min(this.progressMaxScrollY, this.progressScrollY + delta));
    } else if (this.session.overlay === 'skins') {
      this.workshopScrollY = Math.max(0, Math.min(this.workshopMaxScrollY, this.workshopScrollY + delta));
    } else if (this.session.overlay === 'tech') {
      this.techScrollY = Math.max(0, Math.min(this.techMaxScrollY, this.techScrollY + delta));
    } else if (this.session.overlay === 'daily' && this.dailyOrderTab === 'log') {
      this.dailyLogScrollY = Math.max(0, Math.min(this.dailyLogMaxScrollY, this.dailyLogScrollY + delta));
    } else if (this.session.overlay === 'daily' && this.dailySection === 'today') {
      this.dailyTodayScrollY = Math.max(0, Math.min(this.dailyTodayMaxScrollY, this.dailyTodayScrollY + delta));
    } else if (this.session.screen === 'levels') {
      this.levelScrollY = Math.max(0, Math.min(this.levelMaxScrollY, this.levelScrollY + delta));
    }
  }

  handleKeyDown(key: string): void {
    if (!this.ready) return;
    if (this.session.overlay === 'editor' && this.editorCodeModalOpen) {
      if (key === 'Escape') {
        this.closeEditorCodeModal();
      } else if (key === 'Backspace') {
        this.backspaceEditorCode();
      } else if (key === 'Enter') {
        this.submitEditorCode();
      } else if (key.length === 1) {
        const up = key.toUpperCase();
        if (/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]$/.test(up)) {
          this.appendEditorCodeChar(up);
        }
      }
      return;
    }
    if (key === 'Escape') {
      if (this.armedTool) {
        this.armedTool = null;
        return;
      }
      if (this.session.overlay === 'editor') {
        this.closeEditor();
        return;
      }
      if (this.session.overlay === 'result' || this.session.overlay === 'fail') {
        if (this.session.mode === 'custom' && this.customPlayIsAuthor) {
          this.returnToEditorFromCustom();
        } else if (this.session.running) {
          this.dailyStageWeather = null;
          this.session.endRun(true);
        } else {
          this.session.openLevels();
        }
      } else if (this.session.overlay) {
        this.session.setOverlay(null);
      } else if (this.session.screen === 'levels') {
        this.session.goBack();
      } else if (this.session.screen === 'game') {
        if (this.session.mode === 'custom' && this.customPlayIsAuthor) {
          this.returnToEditorFromCustom();
        } else if (this.session.running) {
          this.dailyStageWeather = null;
          this.session.endRun(true);
        } else {
          this.session.openHome();
        }
      }
    }
  }

  // User Actions
  openHome(): void {
    if (!this.pendingDailyDistrictClimax) {
      this.play('select');
    }
    if (this.session.screen === 'game' && this.session.phase === 'playing') {
      this.track('level_quit', {
        mode: this.session.mode,
        stage: this.session.running && this.session.run ? this.session.run.stage + 1 : this.session.levelIndex + 1,
        moves: this.session.moves,
      });
    }
    this.armedTool = null;
    this.toolSequence = null;
    this.dailyStageWeather = null;
    this.dailyBoxClaimReward = null;
    this.arenaFriendTarget = null;
    this.arenaChallengeSeed = null;
    this.arenaChallengeRound = 1;
    this.arenaChallengeReplied = false;
    this.handledChallengeKey = '';
    this.customPlayCode = null;
    this.customPlayIsAuthor = false;
    this.customFriendBestMoves = null;
    this.customChallengeRound = 1;
    this.customChallengeReplied = false;
    this.customActiveLevel = null;
    this.handledCustomKey = '';
    if (this.session.running) this.session.endRun(true);
    else this.session.openHome();
    this.checkStarterPowerGrant();
    if (this.pendingStarterPowerBubble && this.session.screen === 'home' && this.session.overlay === null) {
      this.pendingStarterPowerBubble = false;
      this.showCatSpeech(this.t('starterPowerBubble'), 'celebrate', 5.0);
    } else if (this.pendingDailyDistrictClimax && this.session.screen === 'home' && this.session.overlay === null) {
      this.launchDailyDistrictClimax();
    } else if (this.pendingDailyDistrictBubble && this.session.screen === 'home' && this.session.overlay === null) {
      const bubble = this.pendingDailyDistrictBubble;
      this.pendingDailyDistrictBubble = null;
      this.showCatSpeech(bubble, 'celebrate', 4.8);
    }
    if (this.pendingOrderEnergyTransfer && this.session.screen === 'home' && this.session.overlay === null) {
      this.triggerOrderToTechTransfer('home');
    }
  }

  openLevels(): void {
    this.play('select');
    this.armedTool = null;
    this.toolSequence = null;
    this.dailyStageWeather = null;
    this.levelRegionIndex = Math.max(0, Math.min(3, this.session.level.region));
    this.levelScrollY = 0;
    this.session.openLevels();
  }

  selectLevelRegion(regionIdx: number): void {
    this.play('select');
    this.levelRegionIndex = Math.max(0, Math.min(3, regionIdx));
    this.levelScrollY = 0;
  }

  goBackFromLevels(): void {
    this.play('select');
    this.session.goBack();
  }

  openProgress(tab: 'weekly' | 'quests' | 'achievements' | 'collection' = 'weekly'): void {
    this.play('select');
    this.session.refreshDailyChallenge(this.adapter.getDayKey());
    this.progressTab = tab;
    this.progressScrollY = 0;
    this.session.setOverlay('progress');
  }

  setProgressTab(tab: 'weekly' | 'quests' | 'achievements' | 'collection'): void {
    this.play('select');
    this.progressTab = tab;
    this.progressScrollY = 0;
  }

  getWeeklyLoopWeekKey(): string {
    return this.session.progress.weeklyLoopWeekKey || weekStartKey(this.adapter.getDayKey()) || this.adapter.getDayKey();
  }

  hasClaimableGoalTab(tab: 'weekly' | 'quests' | 'achievements'): boolean {
    if (tab === 'weekly') {
      return WEEKLY_LOOP_GOALS.some((def) => {
        const s = weeklyGoalState(this.session.progress, def);
        return s.complete && !s.claimed;
      });
    }
    const defs = tab === 'quests' ? FIRST_WEEK_QUESTS : ACHIEVEMENTS;
    const claimedIds = tab === 'quests' ? this.session.progress.questClaimed : this.session.progress.achievementClaimed;
    const weekDay = this.getWeekDay();
    return defs.some((def) => {
      if (tab === 'quests' && (def.unlockDay ?? 1) > weekDay) return false;
      const s = goalState(this.session.progress, def, claimedIds);
      return s.complete && !s.claimed;
    });
  }

  getWeekDay(): number {
    const today = this.adapter.getDayKey();
    const install = this.session.progress.installDay || today;
    return Math.max(1, Math.min(7, calendarDayDiff(install, today) + 1));
  }

  private prestigePowerMultiplier(): number {
    return 1 + this.session.prestigeLevel * (PRESTIGE.powerPctPerLevel / 100);
  }

  hasClaimableGoals(): boolean {
    return claimableGoals(this.session.progress, this.getWeekDay());
  }

  hasSeenDisclosure(key: DisclosureKey): boolean {
    return this.session.progress.seenDisclosures.includes(key);
  }

  markDisclosureSeen(key: DisclosureKey): void {
    if (this.hasSeenDisclosure(key)) return;
    this.session.progress.seenDisclosures = [...this.session.progress.seenDisclosures, key];
    this.session.persistNow();
  }

  shouldPromoteDailyCta(): boolean {
    const meta = this.getMetaSummary();
    if (meta.cleared < WORKSHOP_UNLOCK_LEVEL) return false;
    if (this.getDailyClearedCount() >= 3) return false;
    const currentIdx = Math.min(LEVELS.length - 1, Math.max(0, this.session.progress.lastLevel));
    return (this.session.progress.stars[currentIdx] ?? 0) >= 3;
  }

  getHomeRedDotTarget(): 'progress' | 'daily' | 'workshop' | null {
    if (this.hasClaimableGoals()) return 'progress';
    const cleared = this.session.progress.stars.filter((s) => s > 0).length;
    if (cleared >= WORKSHOP_UNLOCK_LEVEL) {
      const dailyCleared = this.getDailyClearedCount();
      const dailyChestReady = dailyCleared >= 1 && this.session.canOpenDailyBox;
      const ordersAlert = this.hasTownOrdersAttention().any;
      if (dailyChestReady || ordersAlert) return 'daily';
      const attic = this.getAtticSummary();
      const hasCollectible = attic.vaultCoins > 0 || attic.vaultShards > 0;
      const canAffordNext = Boolean(attic.nextItem && this.session.progress.coins >= attic.nextItem.cost);
      if (hasCollectible || canAffordNext) return 'workshop';
    }
    return null;
  }

  private goalRewardLabel(reward: GoalReward): string {
    const parts = [`+${reward.power}电量`];
    if (reward.shards) parts.push(`+${reward.shards}齿轮碎片`);
    if (reward.tool) {
      const key = reward.tool === 'drill' ? 'toolDrill' : reward.tool === 'patch' ? 'toolPatch' : 'toolWrench';
      parts.push(`+1 ${this.t(key)}`);
    }
    return parts.join(' · ');
  }

  getGoalRows(kind: 'weekly' | 'quests' | 'achievements'): {
    id: string;
    title: string;
    desc: string;
    value: number;
    target: number;
    complete: boolean;
    claimed: boolean;
    locked: boolean;
    unlockDay: number;
    reward: string;
    rewardSpec: GoalReward;
  }[] {
    if (kind === 'weekly') {
      this.session.refreshDailyChallenge(this.adapter.getDayKey());
      return WEEKLY_LOOP_GOALS.map((def) => {
        const state = weeklyGoalState(this.session.progress, def);
        return {
          id: def.id,
          title: this.t(def.titleKey),
          desc: this.t(def.descKey),
          value: state.value,
          target: def.target,
          complete: state.complete,
          claimed: state.claimed,
          locked: false,
          unlockDay: 1,
          reward: this.goalRewardLabel(def.reward),
          rewardSpec: def.reward,
        };
      });
    }
    const defs = kind === 'quests' ? FIRST_WEEK_QUESTS : ACHIEVEMENTS;
    const claimedIds = kind === 'quests' ? this.session.progress.questClaimed : this.session.progress.achievementClaimed;
    return defs.map((def) => {
      const state = goalState(this.session.progress, def, claimedIds);
      const unlockDay = def.unlockDay ?? 1;
      return {
        id: def.id,
        title: this.t(def.titleKey),
        desc: this.t(def.descKey),
        value: state.value,
        target: def.target,
        complete: state.complete,
        claimed: state.claimed,
        locked: kind === 'quests' && this.getWeekDay() < unlockDay,
        unlockDay,
        reward: this.goalRewardLabel(def.reward),
        rewardSpec: def.reward,
      };
    });
  }

  tapGoalCard(kind: 'weekly' | 'quests' | 'achievements', id: string): void {
    const row = this.getGoalRows(kind).find((entry) => entry.id === id);
    if (!row) return;
    if (row.locked) {
      this.play('locked');
      this.showToast(this.t('goalUnlockDay', { day: row.unlockDay }));
      return;
    }
    if (row.complete && !row.claimed) {
      this.claimGoal(kind, id);
      return;
    }
    this.play('select');
  }

  claimGoal(kind: 'weekly' | 'quests' | 'achievements', id: string): boolean {
    if (kind === 'quests') {
      const def = FIRST_WEEK_QUESTS.find((entry) => entry.id === id);
      if (def && (def.unlockDay ?? 1) > this.getWeekDay()) {
        this.play('locked');
        this.showToast(this.t('goalUnlockDay', { day: def.unlockDay ?? 1 }));
        return false;
      }
    }
    const reward = kind === 'weekly'
      ? this.session.claimWeeklyGoal(id, this.adapter.getDayKey())
      : kind === 'quests'
        ? this.session.claimQuest(id, this.getWeekDay())
        : this.session.claimAchievement(id);
    if (!reward) {
      this.play('locked');
      return false;
    }
    this.play('complete');
    this.track(kind === 'quests' ? 'quest_claim' : 'achievement_claim', { id });
    this.showToast(this.t('goalClaimToast', { reward: this.goalRewardLabel(reward) }));
    return true;
  }

  getCollectionGroups(): {
    title: string;
    icon: string;
    items: { name: string; owned: boolean }[];
  }[] {
    const p = this.session.progress;
    return [
      {
        title: this.t('collectionSkins'), icon: 'shard',
        items: SKINS.map((skin) => ({ name: this.skinName(skin.id), owned: isSkinUnlocked(p, skin) })),
      },
      {
        title: this.t('collectionOutfits'), icon: 'shirt',
        items: CAT_OUTFITS.map((outfit) => ({
          name: this.outfitName(outfit.id),
          owned: isItemUnlocked(p, `outfit:${outfit.id}`, outfit.costCoins, outfit.exclusive),
        })),
      },
      {
        title: this.t('collectionAccessories'), icon: 'hat',
        items: CAT_ACCESSORIES.map((accessory) => ({
          name: this.accessoryName(accessory.id),
          owned: isItemUnlocked(p, `acc:${accessory.id}`, accessory.costCoins),
        })),
      },
      {
        title: this.t('collectionPoses'), icon: 'sparkle',
        items: CAT_POSES.map((pose) => ({
          name: this.poseName(pose.id),
          owned: isItemUnlocked(p, `pose:${pose.id}`, pose.costCoins),
        })),
      },
      {
        title: this.t('collectionHouse'), icon: 'chair',
        items: HOUSE_ITEMS.map((item) => ({ name: this.houseItemName(item.id), owned: p.house.includes(item.id) })),
      },
    ];
  }

  isWorkshopUnlocked(): boolean {
    return this.session.progress.stars.filter((s) => s > 0).length >= WORKSHOP_UNLOCK_LEVEL;
  }

  isEditorUnlocked(): boolean {
    return this.session.progress.stars.filter((s) => s > 0).length >= EDITOR_UNLOCK_LEVEL;
  }

  openWorkshop(tab?: 'house' | 'gear' | 'poses' | 'bulbs' | 'tools'): void {
    if (!this.isWorkshopUnlocked()) {
      this.play('locked');
      this.showToast(this.t('unlockHint', { level: WORKSHOP_UNLOCK_LEVEL }));
      return;
    }
    this.play('select');
    this.markDisclosureSeen('workshop');
    this.session.syncHouseProduction(this.adapter.now(), this.getWeatherEffects().efficiencyMultiplier, this.adapter.getDayKey());
    if (tab) this.workshopTab = tab;
    this.workshopScrollY = 0;
    this.session.setOverlay('skins');
  }

  openTechTree(): void {
    if (!this.isWorkshopUnlocked()) {
      this.play('locked');
      this.showToast(this.t('unlockHint', { level: WORKSHOP_UNLOCK_LEVEL }));
      return;
    }
    this.play('select');
    this.session.syncHouseProduction(this.adapter.now(), this.getWeatherEffects().efficiencyMultiplier, this.adapter.getDayKey());
    this.techScrollY = 0;
    this.session.setOverlay('tech');
  }

  openSettings(): void {
    this.play('select');
    this.session.setOverlay('settings');
  }

  toggleMuted(): void {
    const next = !this.session.progress.muted;
    this.session.setMuted(next);
    if (!next) this.play('select');
    this.track('settings_change', { key: 'muted', value: next });
  }

  toggleReducedMotion(): void {
    const next = !this.session.progress.reducedMotion;
    this.session.setReducedMotion(next);
    this.play('select');
    this.track('settings_change', { key: 'motion', value: next });
  }

  /** Catch-up work after WeChat brings the game back from the background. */
  handleAppShow(): void {
    const today = this.adapter.getDayKey();
    refreshAdDay(this.session.progress, today);
    this.session.refreshDailyHints(today);
    this.session.refreshDailyChallenge(today);
    this.session.refreshDailyBox(today);
    this.session.syncHouseProduction(
      this.adapter.now(),
      this.getWeatherEffects().efficiencyMultiplier,
      today,
    );
    this.applyLaunchChallenge();
    this.applyLaunchCustomCode();
  }

  private applyLaunchChallenge(): void {
    const query = this.adapter.getLaunchChallenge?.();
    if (!query || !Number.isFinite(query.seed) || query.seed <= 0) return;
    const key = `${query.seed}:${query.seconds ?? ''}:${query.moves ?? ''}:${query.round ?? 1}`;
    if (this.handledChallengeKey === key && this.session.mode === 'arena') return;
    this.handledChallengeKey = key;
    this.adapter.consumeLaunchChallenge?.();
    if (!this.session.progress.onboarded) {
      this.session.progress.onboarded = true;
      this.session.persistNow();
    }
    this.startFriendChallenge(query.seed, query.seconds, query.moves, query.round ?? 1);
    if (query.seconds !== null) {
      this.showToast(this.t('friendChallengeReceivedToast', {
        round: this.arenaChallengeRound,
        target: `${query.seconds.toFixed(1)}秒`,
      }));
    }
  }

  private applyLaunchCustomCode(): void {
    const payload = this.adapter.getLaunchCustomPayload?.()
      ?? (() => {
        const c = this.adapter.getLaunchCustomCode?.();
        return c ? { code: c, friendMoves: null, round: 1 } : null;
      })();
    if (!payload) return;
    const key = `${payload.code}:${payload.friendMoves ?? ''}:${payload.round}`;
    if (this.handledCustomKey === key && this.session.mode === 'custom') return;
    const decoded = decodeCustomLevel(payload.code);
    if (!decoded.ok) return;
    this.handledCustomKey = key;
    this.adapter.consumeLaunchCustomCode?.();
    if (!this.session.progress.onboarded) {
      this.session.progress.onboarded = true;
      this.session.persistNow();
    }
    const friendBest = payload.friendMoves ?? decoded.creatorBestMoves;
    this.launchCustomLevel(decoded.level, decoded.code, false, friendBest, null, payload.round);
    if (friendBest !== null) {
      this.showToast(this.t('friendChallengeReceivedToast', {
        round: payload.round,
        target: `${friendBest}步`,
      }));
    }
  }

  getArenaDailyInfo(): {
    day: string;
    seed: number;
    arenaPar: number;
    hasOfficialToday: boolean;
    bestSeconds: number | null;
    bestMoves: number | null;
    bestPar: number | null;
    fastestSeconds: number | null;
    topRecords: ArenaRecordEntry[];
    recordRewardsUsed: number;
    recordRewardsCap: number;
    firstWinPower: number;
    recordBreakPower: number;
  } {
    const today = this.adapter.getDayKey();
    const p = this.session.progress;
    const seed = arenaSeedForDay(today);
    const hasOfficialToday = p.arenaDay === today && p.arenaBestSeconds !== null;
    const arenaPar = hasOfficialToday && p.arenaBestPar !== null
      ? p.arenaBestPar
      : generateArenaLevel(seed, this.t('arenaLevelName')).par;
    let topRecords = (p.arenaTopRecords ?? [])
      .filter((entry) => entry.day === today)
      .slice()
      .sort((a, b) => (a.seconds !== b.seconds ? a.seconds - b.seconds : a.moves - b.moves))
      .slice(0, 3);
    if (hasOfficialToday && topRecords.length === 0 && p.arenaBestSeconds !== null) {
      topRecords = [{
        day: today,
        seconds: p.arenaBestSeconds,
        moves: p.arenaBestMoves ?? 0,
        par: p.arenaBestPar ?? arenaPar,
        official: true,
      }];
    }
    const fastestSeconds = topRecords[0]?.seconds ?? (hasOfficialToday ? p.arenaBestSeconds : null);
    const recordRewardsCap = ECONOMY_WEIGHTS.power.arenaRecordDailyCap;
    const recordRewardsUsed = hasOfficialToday
      ? Math.max(0, Math.min(recordRewardsCap, p.arenaRecordRewardCount ?? 0))
      : 0;
    const firstWinPower = Math.round(
      this.session.applyTechEnergyBonus(ECONOMY_WEIGHTS.power.arenaFirstWinBase) * this.prestigePowerMultiplier(),
    );
    const recordBreakPower = Math.round(
      this.session.applyTechEnergyBonus(ECONOMY_WEIGHTS.power.arenaRecordBreakBase) * this.prestigePowerMultiplier(),
    );
    return {
      day: today,
      seed,
      arenaPar,
      hasOfficialToday,
      bestSeconds: hasOfficialToday ? p.arenaBestSeconds : null,
      bestMoves: hasOfficialToday ? p.arenaBestMoves : null,
      bestPar: hasOfficialToday ? p.arenaBestPar : null,
      fastestSeconds,
      topRecords,
      recordRewardsUsed,
      recordRewardsCap,
      firstWinPower,
      recordBreakPower,
    };
  }

  isFriendChallenge(): boolean {
    return this.session.mode === 'arena' && this.arenaFriendTarget !== null;
  }

  getArenaSpeedTier(seconds: number): string {
    if (seconds <= 12) return this.t('arenaTierSPlus');
    if (seconds <= 22) return this.t('arenaTierS');
    if (seconds <= 40) return this.t('arenaTierA');
    return this.t('arenaTierB');
  }

  getFriendComparison(): { deltaSeconds: number; text: string; moveDeltaText?: string } | null {
    if (!this.arenaFriendTarget || this.arenaFriendTarget.seconds === null) return null;
    const rawDelta = Math.round((this.arenaElapsedSeconds - this.arenaFriendTarget.seconds) * 10) / 10;
    let moveDeltaText: string | undefined;
    if (this.arenaFriendTarget.moves != null) {
      const moveDiff = this.session.moves - this.arenaFriendTarget.moves;
      moveDeltaText = moveDiff < 0
        ? this.t('arenaMovesDeltaBetter', { n: Math.abs(moveDiff) })
        : moveDiff > 0
          ? this.t('arenaMovesDeltaWorse', { n: moveDiff })
          : this.t('arenaMovesDeltaSame');
    }
    if (Math.abs(rawDelta) < 0.05) {
      return { deltaSeconds: 0, text: this.t('friendTie'), moveDeltaText };
    }
    if (rawDelta < 0) {
      return { deltaSeconds: rawDelta, text: this.t('friendFaster', { sec: Math.abs(rawDelta).toFixed(1) }), moveDeltaText };
    }
    return { deltaSeconds: rawDelta, text: this.t('friendSlower', { sec: rawDelta.toFixed(1) }), moveDeltaText };
  }

  private shareStats() {
    const p = this.session.progress;
    return {
      totalStars: p.stars.reduce((sum, stars) => sum + stars, 0),
      cleared: p.stars.filter((stars) => stars > 0).length,
      total: p.stars.length,
      coins: p.coins,
      streak: Math.max(p.bestEndless, this.session.run?.streak ?? 0),
    };
  }

  async shareResult(): Promise<boolean> {
    if (this.session.mode === 'custom') {
      const code = this.customPlayCode ?? this.editorShareCode ?? this.compileEditorShareCode();
      if (!code) return false;
      const safeOk = await this.verifyUgcShareSecurity(code, 'custom-card');
      if (!safeOk) return false;
      const isAuthor = this.customPlayIsAuthor;
      const moves = this.session.moves;
      const par = this.session.level.par;
      const compText = this.getCustomFriendComparisonText();
      const authorBest = isAuthor
        ? (this.editorDraft.creatorBestMoves ?? moves)
        : (this.customFriendBestMoves ?? par);
      const recordLine = isAuthor
        ? `我的成绩 ${moves} 步（最优 ≤${par} 步）`
        : `我的步数 ${moves} 步 · 出题者 ${authorBest} 步`;
      const compareLine = compText
        ?? (isAuthor ? this.t('customShareAuthorBadge', { par }) : this.t('customShareChallengerBadge'));
      const data = {
        brand: this.t('gameTitle'),
        title: this.t('customShareCardTitle', { size: this.session.level.size }),
        headline: this.t(isAuthor ? 'customAuthorWinTitle' : 'customWinTitle'),
        moves,
        par,
        size: this.session.level.size,
        tiles: this.session.level.tiles,
        rotations: this.session.rotations,
        code,
        isAuthor,
        recordLine,
        compareLine,
        copyHint: this.t('customShareCopyHint', { code: code.slice(0, 12) }),
        accessory: this.session.progress.catAccessory,
        outfit: this.session.progress.catOutfit,
        pose: this.session.progress.catVictoryPose,
      };
      this.track('share', {
        mode: 'custom',
        size: this.session.level.size,
        moves,
        par,
      });
      const shareQuery = buildCustomChallengeQueryString(
        {
          code,
          size: this.session.level.size,
          par,
          moves,
          friendMoves: moves,
          rivalMoves: !isAuthor ? this.customFriendBestMoves : null,
          round: !isAuthor ? Math.min(99, this.customChallengeRound + 1) : 1,
        },
        code,
      );
      const ok = await this.adapter.shareScoreCard(
        data.title,
        (ctx, width, height) => drawCustomShareCard(ctx, data, width, height),
        shareQuery,
      );
      if (!ok) {
        return this.shareCustomLevel();
      }
      return true;
    }

    if (this.session.mode === 'arena') {
      const sec = this.arenaElapsedSeconds > 0
        ? this.arenaElapsedSeconds
        : Math.max(0.1, Math.min(60, Math.round((60 - (this.session.timeLeft ?? 0)) * 10) / 10));
      const secStr = sec.toFixed(1);
      const seed = this.arenaChallengeSeed ?? arenaSeedForDay(this.adapter.getDayKey());
      const title = this.t('arenaShareTitle', { sec: secStr });
      const comp = this.getFriendComparison();
      const arenaInfo = this.getArenaDailyInfo();
      const friendDeltaLine = comp
        ? `${comp.text}${comp.moveDeltaText ? ` · ${comp.moveDeltaText}` : ''}`
        : undefined;
      const compareLine = !comp && arenaInfo.fastestSeconds !== null
        ? `今日最快 ${arenaInfo.fastestSeconds.toFixed(1)}秒 · 目标 ${this.session.level.par} 步`
        : undefined;
      const data = {
        brand: this.t('gameTitle'),
        headline: this.isFriendChallenge() ? this.t('friendWinTitle') : this.t('arenaWinTitle'),
        seconds: sec,
        moves: this.session.moves,
        par: this.session.level.par,
        seed,
        copyLine: this.t('arenaShareBanner', { sec: secStr }),
        seedLabel: this.t('arenaShareSeed', { seed }),
        speedTierLabel: this.getArenaSpeedTier(sec),
        compareLine,
        isFriendChallenge: this.isFriendChallenge(),
        friendDeltaLine,
        accessory: this.session.progress.catAccessory,
        outfit: this.session.progress.catOutfit,
        pose: this.session.progress.catVictoryPose,
      };
      this.track('share', {
        mode: 'arena',
        seed,
        sec,
        moves: this.session.moves,
      });
      const shareQuery = buildArenaChallengeQueryString({
        seed,
        seconds: sec,
        moves: this.session.moves,
        round: this.isFriendChallenge() ? Math.min(99, this.arenaChallengeRound + 1) : 1,
        friendSeconds: this.arenaFriendTarget?.seconds ?? null,
        friendMoves: this.arenaFriendTarget?.moves ?? null,
        deltaSeconds: comp?.deltaSeconds ?? null,
      });
      const ok = await this.adapter.shareScoreCard(
        title,
        (ctx, width, height) => drawArenaShareCard(ctx, data, width, height),
        shareQuery,
      );
      if (!ok) this.showToast(this.t('shareUnavailable'));
      return ok;
    }

    const stats = this.shareStats();
    const stars = this.session.earned || this.getAttemptStars();
    const level = this.localizedLevel();
    const levelNumber = String(this.session.level.id).padStart(2, '0');
    const subline = `${this.regionName(this.session.level.region)} · ${this.t('levelNumber', { level: levelNumber })}`;
    const title = this.t('shareTitle', { level, stars });
    const data = {
      brand: this.t('gameTitle'),
      headline: level,
      level: subline,
      stars,
      totalStars: stats.totalStars,
      streak: stats.streak,
      cleared: stats.cleared,
      total: stats.total,
      coins: stats.coins,
      accessory: this.session.progress.catAccessory,
      outfit: this.session.progress.catOutfit,
      pose: this.session.progress.catVictoryPose,
    };
    this.track('share', {
      mode: this.session.mode,
      stage: this.session.running && this.session.run ? this.session.run.stage + 1 : this.session.levelIndex + 1,
      stars,
    });
    const ok = await this.adapter.shareScoreCard(
      title,
      (ctx, width, height) => drawShareCard(ctx, data, width, height),
    );
    if (!ok) this.showToast(this.t('shareUnavailable'));
    return ok;
  }

  private buildPassiveSharePayload(): { title: string; query: string } | null {
    if (this.session.mode === 'arena') {
      const seed = this.arenaChallengeSeed ?? arenaSeedForDay(this.adapter.getDayKey());
      const sec = this.session.phase === 'won'
        ? (this.arenaElapsedSeconds > 0
          ? this.arenaElapsedSeconds
          : Math.max(0.1, Math.min(60, Math.round((60 - (this.session.timeLeft ?? 0)) * 10) / 10)))
        : (this.getArenaDailyInfo().fastestSeconds ?? 30);
      const comp = this.getFriendComparison();
      const payload: ChallengeSharePayload = {
        seed,
        seconds: sec,
        moves: this.session.phase === 'won' ? this.session.moves : this.session.level.par,
        round: this.isFriendChallenge() ? Math.min(99, this.arenaChallengeRound + 1) : 1,
        friendSeconds: this.arenaFriendTarget?.seconds ?? null,
        friendMoves: this.arenaFriendTarget?.moves ?? null,
        deltaSeconds: comp?.deltaSeconds ?? null,
      };
      return {
        title: buildArenaChallengeTitle(payload),
        query: buildArenaChallengeQueryString(payload),
      };
    }
    if (
      this.session.mode === 'custom'
      && this.customPlayCode
      && isStrictCustomShareCode(this.customPlayCode)
      && this.ugcShareDegradedReason === null
      && (!this.customPlayIsAuthor || this.ugcVerifiedShareCode === this.customPlayCode)
    ) {
      const isChallenger = !this.customPlayIsAuthor;
      const moves = this.session.phase === 'won'
        ? this.session.moves
        : (this.editorShareBestMoves ?? this.editorDraft.creatorBestMoves ?? null);
      const payload = {
        code: this.customPlayCode,
        size: this.session.level.size,
        par: this.session.level.par,
        moves,
        friendMoves: moves,
        rivalMoves: isChallenger ? this.customFriendBestMoves : null,
        round: isChallenger ? Math.min(99, this.customChallengeRound + 1) : 1,
      };
      return {
        title: buildCustomChallengeTitle(payload, this.customPlayCode),
        query: buildCustomChallengeQueryString(payload, this.customPlayCode),
      };
    }
    return null;
  }

  async shareArenaChallenge(): Promise<boolean> {
    const sec = this.arenaElapsedSeconds > 0
      ? this.arenaElapsedSeconds
      : Math.max(0.1, Math.min(60, Math.round((60 - (this.session.timeLeft ?? 0)) * 10) / 10));
    const seed = this.arenaChallengeSeed ?? arenaSeedForDay(this.adapter.getDayKey());
    const moves = this.session.moves;
    const isReply = this.isFriendChallenge();
    const comp = this.getFriendComparison();
    const nextRound = isReply ? Math.min(99, this.arenaChallengeRound + 1) : 1;
    this.track('share_challenge', {
      seed,
      sec,
      moves,
      friend: isReply,
    });
    try {
      const ok = this.adapter.shareChallenge
        ? await this.adapter.shareChallenge({
            seed,
            seconds: sec,
            moves,
            round: nextRound,
            friendSeconds: this.arenaFriendTarget?.seconds ?? null,
            friendMoves: this.arenaFriendTarget?.moves ?? null,
            deltaSeconds: comp?.deltaSeconds ?? null,
          })
        : false;
      if (ok) {
        this.arenaChallengeReplied = true;
        const outcome: FriendChallengeRecord['outcome'] = !isReply
          ? 'pending'
          : (comp ? (comp.deltaSeconds < -0.05 ? 'win' : Math.abs(comp.deltaSeconds) <= 0.05 ? 'tie' : 'loss') : 'win');
        this.session.recordFriendChallenge({
          id: `arena:${seed}`,
          mode: 'arena',
          seed,
          par: this.session.level.par,
          round: isReply ? this.arenaChallengeRound : 1,
          mySeconds: sec,
          myMoves: moves,
          friendSeconds: this.arenaFriendTarget?.seconds ?? null,
          friendMoves: this.arenaFriendTarget?.moves ?? null,
          outcome,
          replied: true,
          updatedAt: this.adapter.now(),
        });
        this.showToast(isReply ? this.t('friendChallengeRepliedToast', { round: nextRound }) : this.t('challengeSent'));
      } else {
        this.showToast(this.t('challengeUnavailable'));
      }
      return ok;
    } catch {
      return false;
    }
  }

  openHelp(): void {
    this.play('select');
    this.session.setOverlay('help');
  }

  closeOverlay(): void {
    this.play('select');
    this.session.setOverlay(null);
    if (this.session.screen === 'home' && this.pendingStarterPowerBubble) {
      this.pendingStarterPowerBubble = false;
      this.showCatSpeech(this.t('starterPowerBubble'), 'celebrate', 5.0);
    }
  }

  playCampaign(): void {
    this.play('select');
    this.armedTool = null;
    this.dailyStageWeather = null;
    this.session.load(this.session.progress.lastLevel);
    this.trackLevelStart();
  }

  loadLevel(index: number): void {
    this.play('select');
    this.armedTool = null;
    this.dailyStageWeather = null;
    this.session.load(index);
    this.trackLevelStart();
  }

  startRun(kind: RunKind): void {
    if (kind === 'arena') {
      this.startDailyArena();
      return;
    }
    this.play('select');
    this.armedTool = null;
    this.runFreeReviveUsed = false;
    this.runUpgradeRerollUsed = false;
    this.bulbStepRefundedThisStage = 0;
    this.runUpgradeState = createRunUpgradeState();
    this.upgradeChoices = [];
    this.dailyBoxClaimReward = null;
    this.arenaFriendTarget = null;
    this.arenaChallengeSeed = null;
    const today = this.adapter.getDayKey();
    if (kind === 'daily') {
      this.session.refreshDailyChallenge(today);
      const cleared = this.getDailyClearedCount();
      if (cleared >= 3) {
        if (this.session.canOpenDailyBox) {
          this.requestDailyBoxReward();
        } else {
          this.showToast(this.t('dailyCompletedToast'));
        }
        return;
      }
      const resumeStage = Math.min(2, cleared);
      // Fixed daily seed: every player gets the same three boards today, and
      // leaving/re-entering the order cannot reroll it.
      this.runSeed = hashStr(`daily-${today}`);
      this.dailyStageWeather = this.pickDailyStageWeather(resumeStage, this.runSeed);
      const plan = this.stagePlan('daily', resumeStage);
      this.runModifier = plan.modifier;
      this.session.startRun('daily', plan.level, { steps: plan.steps, time: plan.time }, 3, resumeStage);
    } else {
      this.markDisclosureSeen('endless');
      this.dailyStageWeather = null;
      this.runSeed = hashStr(`${today}-${this.adapter.now()}`);
      const plan = this.stagePlan('endless', 0);
      this.runModifier = plan.modifier;
      this.session.startRun('endless', plan.level, { steps: plan.steps, time: plan.time }, 0);
    }
    this.trackLevelStart();
  }

  startDailyArena(): void {
    const cleared = this.session.progress.stars.filter((s) => s > 0).length;
    if (cleared < WORKSHOP_UNLOCK_LEVEL) {
      this.play('locked');
      this.showToast(this.t('unlockHint', { level: WORKSHOP_UNLOCK_LEVEL }));
      return;
    }
    this.play('select');
    this.armedTool = null;
    this.toolSequence = null;
    this.dailyStageWeather = null;
    this.dailyBoxClaimReward = null;
    this.runFreeReviveUsed = false;
    this.runUpgradeRerollUsed = false;
    this.bulbStepRefundedThisStage = 0;
    this.runUpgradeState = createRunUpgradeState();
    this.upgradeChoices = [];
    const today = this.adapter.getDayKey();
    const seed = arenaSeedForDay(today);
    this.runSeed = seed;
    this.runModifier = 'none';
    this.arenaChallengeSeed = seed;
    this.arenaFriendTarget = null;
    this.arenaChallengeRound = 1;
    this.arenaChallengeReplied = false;
    this.arenaElapsedSeconds = 0;
    this.arenaIsOfficialClear = false;
    this.arenaIsPracticeClear = false;
    this.arenaRewardKind = 'none';
    this.arenaRecordDeltaSeconds = 0;
    const level = generateArenaLevel(seed, this.t('arenaLevelName'));
    this.session.startRun('arena', level, { steps: null, time: 60 }, 1, 0);
    this.track('arena_start', { seed, friend: false });
    this.trackLevelStart();
  }

  startFriendChallenge(
    seed: number,
    friendSeconds: number | null = null,
    friendMoves: number | null = null,
    round = 1,
  ): void {
    this.play('select');
    this.armedTool = null;
    this.toolSequence = null;
    this.dailyStageWeather = null;
    this.dailyBoxClaimReward = null;
    this.runFreeReviveUsed = false;
    this.runUpgradeRerollUsed = false;
    this.bulbStepRefundedThisStage = 0;
    this.runUpgradeState = createRunUpgradeState();
    this.upgradeChoices = [];
    const safeSeed = Math.max(1, Math.trunc(seed));
    this.runSeed = safeSeed;
    this.runModifier = 'none';
    this.arenaChallengeSeed = safeSeed;
    this.arenaChallengeRound = Math.max(1, Math.min(99, Math.round(round || 1)));
    this.arenaChallengeReplied = false;
    this.arenaFriendTarget = {
      seed: safeSeed,
      seconds: friendSeconds,
      moves: friendMoves,
      round: this.arenaChallengeRound,
    };
    this.arenaElapsedSeconds = 0;
    this.arenaIsOfficialClear = false;
    this.arenaIsPracticeClear = false;
    this.arenaRewardKind = 'none';
    this.arenaRecordDeltaSeconds = 0;
    const level = generateArenaLevel(safeSeed, this.t('friendChallengeLevelName'));
    this.session.startRun('arena', level, { steps: null, time: 60 }, 1, 0);
    this.track('arena_start', { seed: safeSeed, friend: true });
    this.trackLevelStart();
  }

  retryArena(): void {
    if (this.arenaFriendTarget) {
      this.startFriendChallenge(
        this.arenaFriendTarget.seed,
        this.arenaFriendTarget.seconds,
        this.arenaFriendTarget.moves,
        this.arenaChallengeRound,
      );
      return;
    }
    this.startDailyArena();
  }

  private loadSavedCustomDraft(): void {
    try {
      const vaultRaw = this.adapter.loadData(this.customVaultStorageKey);
      if (vaultRaw) {
        const parsedVault = sanitizeCustomVault(JSON.parse(vaultRaw));
        this.editorVault = parsedVault;
        const active = parsedVault.slots[parsedVault.activeSlot] ?? parsedVault.slots[0];
        this.editorDraft = active.draft;
        this.editorShareCode = active.code;
        this.editorSharePar = active.par;
        this.editorShareBestMoves = active.code ? (active.draft.creatorBestMoves ?? null) : null;
        this.refreshEditorPreview();
        return;
      }

      const legacyRaw = this.adapter.loadData(this.customDraftStorageKey);
      if (!legacyRaw) return;
      const legacyDraft = sanitizeCustomDraft(JSON.parse(legacyRaw));
      if (!legacyDraft) return;
      this.editorDraft = legacyDraft;
      this.editorVault = createDefaultCustomVault(legacyDraft, this.adapter.now());
      const slot0 = this.editorVault.slots[0];
      this.editorShareCode = slot0.code;
      this.editorSharePar = slot0.par;
      this.editorShareBestMoves = slot0.code ? (slot0.draft.creatorBestMoves ?? null) : null;
      this.refreshEditorPreview();
    } catch { /* ignore malformed custom draft */ }
  }

  private saveCustomDraft(): void {
    try {
      const idx = Math.max(0, Math.min(CUSTOM_DRAFT_SLOT_COUNT - 1, this.editorVault.activeSlot));
      const slots = this.editorVault.slots.map((slot, i) => (
        i === idx
          ? buildCustomDraftSlot(idx, this.editorDraft, this.adapter.now(), this.editorShareCode, this.editorSharePar)
          : slot
      ));
      this.editorVault = { activeSlot: idx, slots };
      this.adapter.saveData(this.customVaultStorageKey, JSON.stringify(this.editorVault));
      this.adapter.saveData(this.customDraftStorageKey, JSON.stringify(this.editorDraft));
    } catch { /* ignore storage limit */ }
  }

  private refreshEditorPreview(): void {
    this.editorPreview = evaluateCustomDraftPreview(this.editorDraft);
  }

  private invalidateEditorShareState(): void {
    this.editorDraft = { ...this.editorDraft, creatorBestMoves: null };
    this.editorShareCode = null;
    this.editorSharePar = null;
    this.editorShareBestMoves = null;
    this.ugcShareDegradedReason = null;
    this.saveCustomDraft();
  }

  private customCompileErrorText(reason: CompileCustomFailure['reason']): string {
    switch (reason) {
      case 'needPower': return this.t('editorErrNeedPower');
      case 'needBulb': return this.t('editorErrNeedBulb');
      case 'needWire': return this.t('editorErrNeedWire');
      case 'unsolvable': return this.t('editorErrUnsolvable');
    }
  }

  private customDecodeErrorText(reason: 'empty' | 'format' | 'checksum' | 'invalidBoard'): string {
    switch (reason) {
      case 'empty': return this.t('editorCodeErrEmpty');
      case 'format': return this.t('editorCodeErrFormat');
      case 'checksum': return this.t('editorCodeErrChecksum');
      case 'invalidBoard': return this.t('editorCodeErrBoard');
    }
  }

  openEditor(): void {
    if (!this.isEditorUnlocked()) {
      this.play('locked');
      this.showToast(this.t('unlockHint', { level: EDITOR_UNLOCK_LEVEL }));
      return;
    }
    this.play('select');
    this.markDisclosureSeen('editor');
    this.editorCodeModalOpen = false;
    this.editorVaultModalOpen = false;
    this.editorRulesModalOpen = false;
    this.editorGuideModalOpen = !this.hasSeenDisclosure('editorGuide');
    this.editorCodeError = null;
    this.refreshEditorPreview();
    this.session.setOverlay('editor');
  }

  dismissEditorGuide(): void {
    this.play('select');
    this.editorGuideModalOpen = false;
    this.markDisclosureSeen('editorGuide');
  }

  openEditorRulesModal(): void {
    this.play('select');
    this.editorRulesModalOpen = true;
  }

  closeEditorRulesModal(): void {
    this.play('select');
    this.editorRulesModalOpen = false;
  }

  closeEditor(): void {
    this.play('select');
    this.editorCodeModalOpen = false;
    this.editorVaultModalOpen = false;
    this.editorGuideModalOpen = false;
    this.editorRulesModalOpen = false;
    this.editorCodeError = null;
    this.session.setOverlay(null);
  }

  openEditorVaultModal(): void {
    this.play('select');
    this.editorCodeModalOpen = false;
    this.editorCodeError = null;
    const compiled = compileCustomDraft(this.editorDraft);
    if (compiled.ok) {
      this.editorShareCode = compiled.code;
      this.editorSharePar = compiled.par;
      this.editorShareBestMoves = compiled.creatorBestMoves;
    }
    this.saveCustomDraft();
    this.editorVaultModalOpen = true;
  }

  closeEditorVaultModal(): void {
    this.play('select');
    this.editorVaultModalOpen = false;
  }

  selectEditorVaultSlot(slotIndex: number): void {
    if (slotIndex < 0 || slotIndex >= CUSTOM_DRAFT_SLOT_COUNT) return;
    this.saveCustomDraft();
    const target = this.editorVault.slots[slotIndex];
    if (!target) return;
    this.play('select');
    this.editorVault = { ...this.editorVault, activeSlot: slotIndex };
    this.editorDraft = {
      size: target.draft.size,
      cells: target.draft.cells.map((c) => sanitizeCustomCellDraft(c)),
      creatorBestMoves: target.draft.creatorBestMoves ?? null,
    };
    const compiled = compileCustomDraft(this.editorDraft);
    if (compiled.ok) {
      this.editorShareCode = compiled.code;
      this.editorSharePar = compiled.par;
      this.editorShareBestMoves = compiled.creatorBestMoves;
    } else {
      this.editorShareCode = null;
      this.editorSharePar = null;
      this.editorShareBestMoves = null;
    }
    this.refreshEditorPreview();
    this.saveCustomDraft();
    this.editorVaultModalOpen = false;
    this.showToast(this.t('editorVaultSwitchedToast', { slot: slotIndex + 1 }));
  }

  resetEditorVaultSlot(slotIndex: number): void {
    if (slotIndex < 0 || slotIndex >= CUSTOM_DRAFT_SLOT_COUNT) return;
    this.play('select');
    const cur = this.editorVault.slots[slotIndex];
    const empty = createEmptyCustomDraft(cur?.draft.size ?? 4);
    const updatedSlot = buildCustomDraftSlot(slotIndex, empty, this.adapter.now(), null, null);
    const slots = this.editorVault.slots.map((s, i) => (i === slotIndex ? updatedSlot : s));
    this.editorVault = { ...this.editorVault, slots };
    if (slotIndex === this.editorVault.activeSlot) {
      this.editorDraft = updatedSlot.draft;
      this.editorShareCode = null;
      this.editorSharePar = null;
      this.editorShareBestMoves = null;
      this.refreshEditorPreview();
    }
    this.saveCustomDraft();
    this.showToast(this.t('editorVaultResetToast', { slot: slotIndex + 1 }));
  }

  seedEditorVaultSlot(slotIndex: number, advanced = false): void {
    if (slotIndex < 0 || slotIndex >= CUSTOM_DRAFT_SLOT_COUNT) return;
    this.play('spark');
    const cur = this.editorVault.slots[slotIndex];
    const size = cur?.draft.size ?? (slotIndex === 2 ? 5 : slotIndex === 3 ? 6 : 4);
    const seed = Math.max(1, (Math.trunc(this.adapter.now()) ^ Math.trunc(this.clockMs + 131 * (slotIndex + 1))) >>> 0);
    const useAdv = advanced || slotIndex >= 2;
    const draft = createRandomCustomDraft(size, seed, { advanced: useAdv });
    const updatedSlot = buildCustomDraftSlot(slotIndex, draft, this.adapter.now());
    const slots = this.editorVault.slots.map((s, i) => (i === slotIndex ? updatedSlot : s));
    this.editorVault = { ...this.editorVault, slots };
    if (slotIndex === this.editorVault.activeSlot) {
      this.editorDraft = updatedSlot.draft;
      this.editorShareCode = updatedSlot.code;
      this.editorSharePar = updatedSlot.par;
      this.editorShareBestMoves = null;
      this.refreshEditorPreview();
    }
    this.saveCustomDraft();
    this.showToast(this.t('editorVaultSeededToast', { slot: slotIndex + 1 }));
  }

  async copyEditorVaultSlotCode(slotIndex: number): Promise<boolean> {
    const slot = this.editorVault.slots[slotIndex];
    if (!slot) return false;
    let code = slot.code;
    if (!code) {
      const compiled = compileCustomDraft(slot.draft);
      if (!compiled.ok) {
        this.play('locked');
        this.showToast(this.customCompileErrorText(compiled.reason));
        return false;
      }
      code = compiled.code;
      const slots = this.editorVault.slots.map((s, i) => (
        i === slotIndex ? buildCustomDraftSlot(slotIndex, slot.draft, this.adapter.now(), compiled.code, compiled.par) : s
      ));
      this.editorVault = { ...this.editorVault, slots };
      this.saveCustomDraft();
    }
    const safeOk = await this.verifyUgcShareSecurity(code, 'custom-copy');
    if (!safeOk) return false;
    const ok = await this.adapter.copyText?.(code);
    if (ok) {
      this.play('complete');
      this.showToast(this.t('editorCopiedToast'));
      return true;
    }
    this.showToast(code);
    return false;
  }

  setEditorSize(size: CustomGridSize): void {
    if (this.editorDraft.size === size) return;
    this.play('select');
    this.editorDraft = resizeCustomDraft(this.editorDraft, size);
    this.invalidateEditorShareState();
    this.refreshEditorPreview();
  }

  setEditorPaletteTab(tab: 'base' | 'adv'): void {
    if (this.editorPaletteTab === tab) return;
    this.play('select');
    this.editorPaletteTab = tab;
    const isAdvTool =
      this.editorTool === 'lock'
      || this.editorTool === 'link'
      || this.editorTool === 'switch'
      || this.editorTool === 'gate'
      || this.editorTool === 'link1'
      || this.editorTool === 'link2'
      || this.editorTool === 'switch1'
      || this.editorTool === 'gate1'
      || this.editorTool === 'switch2'
      || this.editorTool === 'gate2'
      || this.editorTool === 'clearMod';
    if (tab === 'adv' && !isAdvTool && this.editorTool !== 'rotate') {
      this.editorTool = 'lock';
    } else if (tab === 'base' && isAdvTool) {
      this.editorTool = 'elbow';
    }
  }

  setEditorTool(tool: EditorTool): void {
    this.play('select');
    this.editorTool = tool;
  }

  tapEditorCell(index: number): void {
    if (index < 0 || index >= this.editorDraft.cells.length) return;
    const prevPowered = this.editorPreview.circuit.powered.size;
    const prevLit = this.editorPreview.circuit.lit.size;
    const prevEdges = this.editorPreview.circuit.edges.length;
    const prevPitLeaks = this.editorPreview.circuit.pitLeaks?.size ?? 0;
    const cells = this.editorDraft.cells.map((c) => ({ ...c }));
    const cur = cells[index];
    const tool = this.editorTool;

    if (tool === 'rotate') {
      if (
        cur.kind === 'empty'
        || cur.kind === 'rock'
        || cur.kind === 'pit'
        || cur.kind === 'power'
        || cur.kind === 'bulb'
        || cur.kind === 'cross'
      ) {
        this.play('locked');
        return;
      }
      cells[index] = sanitizeCustomCellDraft({ ...cur, rotation: (cur.rotation + 1) % 4 });
      this.play('rotate');
    } else if (tool === 'lock') {
      if (!isRotatable(cur.kind)) {
        this.play('locked');
        this.showToast(this.t('editorModNeedWireToast'));
        return;
      }
      const nextLocked = !cur.locked;
      cells[index] = sanitizeCustomCellDraft({
        ...cur,
        locked: nextLocked ? true : undefined,
        linkGroup: nextLocked ? undefined : cur.linkGroup,
        linkDir: nextLocked ? undefined : cur.linkDir,
      });
      this.play('select');
    } else if (tool === 'link') {
      if (!isRotatable(cur.kind)) {
        this.play('locked');
        this.showToast(this.t('editorModNeedWireToast'));
        return;
      }
      let nextGroup: 1 | 2 | undefined;
      let nextDir: 1 | -1 | undefined;
      if (cur.linkGroup === undefined) {
        nextGroup = 1;
      } else if (cur.linkGroup === 1 && cur.linkDir !== -1) {
        nextGroup = 1;
        nextDir = -1;
      } else if (cur.linkGroup === 1) {
        nextGroup = 2;
      } else if (cur.linkGroup === 2 && cur.linkDir !== -1) {
        nextGroup = 2;
        nextDir = -1;
      }
      cells[index] = sanitizeCustomCellDraft({
        ...cur,
        locked: nextGroup ? undefined : cur.locked,
        linkGroup: nextGroup,
        linkDir: nextDir,
      });
      this.play('select');
    } else if (tool === 'switch') {
      if (!canCarryRelayMechanic(cur.kind)) {
        this.play('locked');
        this.showToast(this.t('editorModNeedRelayToast'));
        return;
      }
      const hasS1 = cells.some((c, i) => i !== index && c.switchId === 1);
      const hasS2 = cells.some((c, i) => i !== index && c.switchId === 2);
      let nextSwitchId: 1 | 2 | undefined;
      if (cur.switchId === undefined) {
        nextSwitchId = !hasS1 ? 1 : !hasS2 ? 2 : 1;
      } else if (cur.switchId === 1) {
        nextSwitchId = !hasS2 ? 2 : undefined;
      } else {
        nextSwitchId = undefined;
      }
      if (nextSwitchId !== undefined) {
        for (let i = 0; i < cells.length; i++) {
          if (i !== index && cells[i].switchId === nextSwitchId) {
            cells[i] = sanitizeCustomCellDraft({ ...cells[i], switchId: undefined });
          }
        }
      }
      cells[index] = sanitizeCustomCellDraft({
        ...cur,
        switchId: nextSwitchId,
        gateId: nextSwitchId !== undefined ? undefined : cur.gateId,
      });
      this.play('select');
    } else if (tool === 'gate') {
      if (!canCarryRelayMechanic(cur.kind)) {
        this.play('locked');
        this.showToast(this.t('editorModNeedRelayToast'));
        return;
      }
      const hasS2 = cells.some((c) => c.switchId === 2);
      const hasG1 = cells.some((c, i) => i !== index && c.gateId === 1);
      const hasG2 = cells.some((c, i) => i !== index && c.gateId === 2);
      let nextGateId: 1 | 2 | undefined;
      if (cur.gateId === undefined) {
        nextGateId = hasS2 && hasG1 && !hasG2 ? 2 : 1;
      } else if (cur.gateId === 1) {
        nextGateId = 2;
      } else {
        nextGateId = undefined;
      }
      cells[index] = sanitizeCustomCellDraft({
        ...cur,
        gateId: nextGateId,
        switchId: nextGateId !== undefined ? undefined : cur.switchId,
      });
      this.play('select');
    } else if (tool === 'link1' || tool === 'link2') {
      if (!isRotatable(cur.kind)) {
        this.play('locked');
        this.showToast(this.t('editorModNeedWireToast'));
        return;
      }
      const targetGroup = tool === 'link1' ? 1 : 2;
      let nextGroup: 1 | 2 | undefined = targetGroup;
      let nextDir: 1 | -1 | undefined;
      if (cur.linkGroup === targetGroup && cur.linkDir !== -1) {
        nextDir = -1;
      } else if (cur.linkGroup === targetGroup && cur.linkDir === -1) {
        nextGroup = undefined;
      }
      cells[index] = sanitizeCustomCellDraft({
        ...cur,
        locked: nextGroup ? undefined : cur.locked,
        linkGroup: nextGroup,
        linkDir: nextDir,
      });
      this.play('select');
    } else if (tool === 'switch1' || tool === 'switch2') {
      if (!canCarryRelayMechanic(cur.kind)) {
        this.play('locked');
        this.showToast(this.t('editorModNeedRelayToast'));
        return;
      }
      const targetId = tool === 'switch1' ? 1 : 2;
      const turningOn = cur.switchId !== targetId;
      if (turningOn) {
        for (let i = 0; i < cells.length; i++) {
          if (i !== index && cells[i].switchId === targetId) {
            cells[i] = sanitizeCustomCellDraft({ ...cells[i], switchId: undefined });
          }
        }
      }
      cells[index] = sanitizeCustomCellDraft({
        ...cur,
        switchId: turningOn ? targetId : undefined,
        gateId: turningOn ? undefined : cur.gateId,
      });
      this.play('select');
    } else if (tool === 'gate1' || tool === 'gate2') {
      if (!canCarryRelayMechanic(cur.kind)) {
        this.play('locked');
        this.showToast(this.t('editorModNeedRelayToast'));
        return;
      }
      const targetId = tool === 'gate1' ? 1 : 2;
      const turningOn = cur.gateId !== targetId;
      cells[index] = sanitizeCustomCellDraft({
        ...cur,
        gateId: turningOn ? targetId : undefined,
        switchId: turningOn ? undefined : cur.switchId,
      });
      this.play('select');
    } else if (tool === 'clearMod') {
      if (!cur.locked && !cur.linkGroup && cur.linkDir !== -1 && cur.switchId === undefined && cur.gateId === undefined) {
        this.play('select');
        return;
      }
      cells[index] = { kind: cur.kind, rotation: cur.rotation };
      this.play('select');
    } else {
      if (cur.kind === tool) {
        if (tool === 'straight' || tool === 'elbow' || tool === 'tee' || tool === 'bridge' || tool === 'oneWay') {
          cells[index] = sanitizeCustomCellDraft({ ...cur, rotation: (cur.rotation + 1) % 4 });
          this.play('rotate');
        } else {
          this.play('select');
          return;
        }
      } else {
        if (tool === 'power') {
          for (let i = 0; i < cells.length; i++) {
            if (cells[i].kind === 'power') cells[i] = { kind: 'empty', rotation: 0 };
          }
        }
        cells[index] = tool === 'empty' || tool === 'rock' || tool === 'pit' || tool === 'power'
          ? { kind: tool, rotation: 0 }
          : sanitizeCustomCellDraft({ ...cur, kind: tool, rotation: 0 });
        this.play('select');
      }
    }
    this.editorDraft = { ...this.editorDraft, cells };
    this.invalidateEditorShareState();
    this.refreshEditorPreview();
    const nextCircuit = this.editorPreview.circuit;
    const nextPitLeaks = nextCircuit.pitLeaks?.size ?? 0;
    if (nextPitLeaks > prevPitLeaks) {
      this.play('locked');
      if (prevPitLeaks === 0) {
        this.showToast(this.t('editorPitLeakToast'));
      }
    } else if (nextCircuit.lit.size > prevLit) {
      const litStep = Math.max(0, Math.min(LIGHT_PENTATONIC_RATIOS.length - 1, nextCircuit.lit.size - 1));
      const pitchScale = LIGHT_PENTATONIC_RATIOS[litStep];
      this.lastLightPitchScale = pitchScale;
      this.play('light', pitchScale);
    } else if (nextCircuit.powered.size > prevPowered || nextCircuit.edges.length > prevEdges) {
      this.play('connect');
    }
  }

  clearEditor(): void {
    this.play('select');
    this.editorDraft = createEmptyCustomDraft(this.editorDraft.size);
    this.invalidateEditorShareState();
    this.refreshEditorPreview();
    this.showToast(this.t('editorClearedToast'));
  }

  randomizeEditor(advanced = false): void {
    this.play('spark');
    const seed = Math.max(1, (Math.trunc(this.adapter.now()) ^ Math.trunc(this.clockMs + 97)) >>> 0);
    this.editorDraft = createRandomCustomDraft(this.editorDraft.size, seed, { advanced });
    this.invalidateEditorShareState();
    this.refreshEditorPreview();
    this.showToast(this.t(advanced ? 'editorRandomAdvToast' : 'editorRandomToast'));
  }

  compileEditorShareCode(): string | null {
    const compiled = compileCustomDraft(this.editorDraft);
    if (!compiled.ok) {
      this.play('locked');
      this.showToast(this.customCompileErrorText(compiled.reason));
      return null;
    }
    this.editorShareCode = compiled.code;
    this.editorSharePar = compiled.par;
    this.editorShareBestMoves = compiled.creatorBestMoves;
    this.saveCustomDraft();
    this.play('complete');
    this.showToast(this.t('editorGeneratedToast', { par: compiled.par }));
    return compiled.code;
  }

  testPlayCustomLevel(): void {
    const compiled = compileCustomDraft(this.editorDraft);
    if (!compiled.ok) {
      this.play('locked');
      this.showToast(this.customCompileErrorText(compiled.reason));
      return;
    }
    this.editorShareCode = compiled.code;
    this.editorSharePar = compiled.par;
    this.editorShareBestMoves = compiled.creatorBestMoves;
    const level: Level = {
      ...compiled.level,
      name: this.t('customAuthorLevelTitle'),
    };
    this.launchCustomLevel(level, compiled.code, true, compiled.creatorBestMoves);
  }

  testPlayCustomBlitzLevel(): void {
    const compiled = compileCustomDraft(this.editorDraft);
    if (!compiled.ok) {
      this.play('locked');
      this.showToast(this.customCompileErrorText(compiled.reason));
      return;
    }
    this.editorShareCode = compiled.code;
    this.editorSharePar = compiled.par;
    this.editorShareBestMoves = compiled.creatorBestMoves;
    const level: Level = {
      ...compiled.level,
      name: `60s闪电 · ${this.t('customAuthorLevelTitle')}`,
    };
    this.launchCustomLevel(level, compiled.code, true, compiled.creatorBestMoves, 60);
  }

  private launchCustomLevel(
    level: Level,
    code: string,
    isAuthor: boolean,
    friendBestMoves: number | null,
    timeLimit: number | null = null,
    round = 1,
  ): void {
    this.play('select');
    this.armedTool = null;
    this.toolSequence = null;
    this.dailyStageWeather = null;
    this.dailyBoxClaimReward = null;
    this.arenaFriendTarget = null;
    this.arenaChallengeSeed = null;
    this.arenaChallengeRound = 1;
    this.arenaChallengeReplied = false;
    this.runFreeReviveUsed = false;
    this.runUpgradeRerollUsed = false;
    this.bulbStepRefundedThisStage = 0;
    this.runUpgradeState = createRunUpgradeState();
    this.upgradeChoices = [];
    this.runModifier = 'none';
    this.customPlayCode = code;
    this.customPlayIsAuthor = isAuthor;
    this.customFriendBestMoves = friendBestMoves;
    this.customChallengeRound = Math.max(1, Math.min(99, Math.round(round || 1)));
    this.customChallengeReplied = false;
    this.customPlayTimeLimit = timeLimit;
    this.customActiveLevel = { ...level, tiles: level.tiles.map((t) => ({ ...t })) };
    this.editorCodeModalOpen = false;
    this.editorVaultModalOpen = false;
    this.editorCodeError = null;
    this.session.startRun('custom', this.customActiveLevel, { steps: null, time: timeLimit }, 1, 0);
    this.trackLevelStart();
  }

  retryCustomLevel(): void {
    if (this.customActiveLevel && this.customPlayCode) {
      this.launchCustomLevel(
        this.customActiveLevel,
        this.customPlayCode,
        this.customPlayIsAuthor,
        this.customFriendBestMoves,
        this.customPlayTimeLimit,
        this.customChallengeRound,
      );
      return;
    }
    this.session.restart();
  }

  returnToEditorFromCustom(): void {
    this.play('select');
    this.session.endRun(true);
    this.openEditor();
  }

  private prepareEditorShareTab(): void {
    const existingCode = this.editorShareCode;
    const compiled = existingCode ? null : compileCustomDraft(this.editorDraft);
    const code = existingCode ?? (compiled && compiled.ok ? compiled.code : null);
    if (!code) return;
    if (compiled && compiled.ok) {
      this.editorSharePar = compiled.par;
      this.editorShareBestMoves = compiled.creatorBestMoves;
    }
    if (this.adapter.checkContentSecurity) {
      this.editorShareCode = null;
      void this.verifyUgcShareSecurity(code, 'custom-copy', undefined, true).then((ok) => {
        if (ok) {
          this.editorShareCode = code;
        }
      });
    } else {
      this.ugcShareDegradedReason = null;
      this.editorShareCode = code;
    }
  }

  openEditorCodeModal(tab: 'share' | 'import' = 'import'): void {
    this.play('select');
    this.editorCodeModalOpen = true;
    this.editorCodeModalTab = tab;
    this.editorCodeError = null;
    if (tab === 'share') {
      this.prepareEditorShareTab();
    } else {
      this.ugcShareDegradedReason = null;
    }
  }

  openEditorCodeHub(): void {
    const compiled = compileCustomDraft(this.editorDraft);
    if (compiled.ok) {
      this.editorSharePar = compiled.par;
      this.editorShareBestMoves = compiled.creatorBestMoves;
      if (!this.adapter.checkContentSecurity) {
        this.editorShareCode = compiled.code;
      }
      this.openEditorCodeModal('share');
      return;
    }
    this.openEditorCodeModal('import');
  }

  setEditorCodeModalTab(tab: 'share' | 'import'): void {
    if (this.editorCodeModalTab === tab) return;
    this.play('select');
    this.editorCodeModalTab = tab;
    this.editorCodeError = null;
    if (tab === 'share') {
      this.prepareEditorShareTab();
    } else {
      this.ugcShareDegradedReason = null;
    }
  }

  getEditorCompileIssue(): string | null {
    const compiled = compileCustomDraft(this.editorDraft);
    return compiled.ok ? null : this.customCompileErrorText(compiled.reason);
  }

  closeEditorCodeModal(): void {
    this.play('select');
    this.editorCodeModalOpen = false;
    this.editorCodeError = null;
    this.ugcShareDegradedReason = null;
  }

  appendEditorCodeChar(ch: string): void {
    const clean = ch.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!clean) return;
    if (this.editorCodeInput.length >= 160) {
      this.play('locked');
      return;
    }
    this.play('select');
    this.editorCodeInput += clean;
    this.editorCodeError = null;
  }

  backspaceEditorCode(): void {
    if (!this.editorCodeInput.length) return;
    this.play('select');
    this.editorCodeInput = this.editorCodeInput.slice(0, -1);
    this.editorCodeError = null;
  }

  clearEditorCodeInput(): void {
    this.play('select');
    this.editorCodeInput = '';
    this.editorCodeError = null;
  }

  async pasteEditorCode(): Promise<boolean> {
    try {
      const clip = await this.adapter.readText?.();
      if (!clip || !clip.trim()) {
        this.play('locked');
        this.editorCodeError = this.t('editorCodePasteEmpty');
        return false;
      }
      const cleaned = clip.trim();
      const extracted = decodeCustomLevel(cleaned);
      if (extracted.ok) {
        this.editorCodeInput = extracted.code;
        this.editorCodeError = null;
        this.play('complete');
        return true;
      }
      const fallbackClean = cleaned.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 160);
      if (!fallbackClean) {
        this.play('locked');
        this.editorCodeError = this.t('editorCodePasteEmpty');
        return false;
      }
      this.editorCodeInput = fallbackClean;
      this.editorCodeError = null;
      this.play('select');
      return true;
    } catch {
      this.play('locked');
      this.editorCodeError = this.t('editorCodePasteEmpty');
      return false;
    }
  }

  submitEditorCode(): boolean {
    const decoded = decodeCustomLevel(this.editorCodeInput);
    if (!decoded.ok) {
      this.play('locked');
      this.editorCodeError = this.customDecodeErrorText(decoded.reason);
      return false;
    }
    this.launchCustomLevel(decoded.level, decoded.code, false, decoded.creatorBestMoves);
    return true;
  }

  async verifyUgcShareSecurity(
    code: string,
    scene: 'custom-share' | 'custom-copy' | 'custom-card',
    customText?: string,
    silent = false,
  ): Promise<boolean> {
    if (!isStrictCustomShareCode(code)) {
      this.ugcShareDegradedReason = 'invalid-format';
      this.ugcVerifiedShareCode = null;
      this.editorShareCode = null;
      if (!silent) {
        this.play('locked');
        this.showToast(this.t('editorCodeErrBoard'));
      }
      return false;
    }
    if (this.adapter.checkContentSecurity) {
      try {
        const res = await this.adapter.checkContentSecurity({ code, customText, scene });
        if (!res.ok) {
          const reason: UgcSecurityRejectReason = res.reason ?? 'service-unavailable';
          this.ugcShareDegradedReason = reason;
          this.ugcVerifiedShareCode = null;
          this.editorShareCode = null;
          this.track('ugc_security_blocked', { reason, scene });
          if (!silent) {
            this.play('locked');
            this.showToast(
              reason === 'rejected'
                ? this.t('ugcSecRejectedToast')
                : reason === 'invalid-format'
                  ? this.t('editorCodeErrBoard')
                  : this.t('ugcSecDegradedLocalToast'),
            );
          }
          return false;
        }
      } catch {
        this.ugcShareDegradedReason = 'service-unavailable';
        this.ugcVerifiedShareCode = null;
        this.editorShareCode = null;
        this.track('ugc_security_blocked', { reason: 'service-unavailable', scene });
        if (!silent) {
          this.play('locked');
          this.showToast(this.t('ugcSecDegradedLocalToast'));
        }
        return false;
      }
    } else if (customText && customText.trim()) {
      this.ugcShareDegradedReason = 'service-unavailable';
      this.ugcVerifiedShareCode = null;
      this.editorShareCode = null;
      if (!silent) {
        this.play('locked');
        this.showToast(this.t('ugcSecDegradedLocalToast'));
      }
      return false;
    }
    this.ugcShareDegradedReason = null;
    this.ugcVerifiedShareCode = code;
    return true;
  }

  async requestEditorShareCode(): Promise<string | null> {
    const compiled = compileCustomDraft(this.editorDraft);
    if (!compiled.ok) {
      this.play('locked');
      this.showToast(this.customCompileErrorText(compiled.reason));
      return null;
    }
    this.editorSharePar = compiled.par;
    this.editorShareBestMoves = compiled.creatorBestMoves;
    this.editorShareCode = null;
    const safeOk = await this.verifyUgcShareSecurity(compiled.code, 'custom-copy');
    if (!safeOk) {
      this.editorShareCode = null;
      return null;
    }
    this.editorShareCode = compiled.code;
    this.saveCustomDraft();
    this.play('complete');
    this.showToast(this.t('editorGeneratedToast', { par: compiled.par }));
    return compiled.code;
  }

  async submitFeedback(source: FeedbackRequest['source']): Promise<boolean> {
    this.play('select');
    const code = this.customPlayCode ?? this.editorShareCode ?? null;
    const opened = await this.adapter.openFeedback?.({ source, code });
    if (opened) {
      this.showToast(this.t('feedbackOpenedToast'));
      return true;
    }
    const fallback = `猫咪小电工 · 举报与反馈 (${source})`;
    await this.adapter.copyText?.(fallback);
    this.showToast(this.t('feedbackCopiedToast'));
    return false;
  }

  async copyEditorShareCode(): Promise<boolean> {
    const compiled = !this.editorShareCode && !this.customPlayCode ? compileCustomDraft(this.editorDraft) : null;
    if (compiled && !compiled.ok) {
      this.play('locked');
      this.showToast(this.customCompileErrorText(compiled.reason));
      return false;
    }
    const code = this.editorShareCode ?? this.customPlayCode ?? (compiled && compiled.ok ? compiled.code : null);
    if (!code) return false;
    const safeOk = await this.verifyUgcShareSecurity(code, 'custom-copy');
    if (!safeOk) return false;
    if (!this.editorShareCode && compiled && compiled.ok) {
      this.editorShareCode = compiled.code;
      this.editorSharePar = compiled.par;
      this.editorShareBestMoves = compiled.creatorBestMoves;
      this.saveCustomDraft();
    }
    const ok = await this.adapter.copyText?.(code);
    if (ok) {
      this.play('complete');
      this.showToast(this.t('editorCopiedToast'));
      return true;
    }
    this.showToast(code);
    return false;
  }

  async shareCustomLevel(): Promise<boolean> {
    const compiled = this.session.mode !== 'custom' && !this.editorShareCode ? compileCustomDraft(this.editorDraft) : null;
    if (compiled && !compiled.ok) {
      this.play('locked');
      this.showToast(this.customCompileErrorText(compiled.reason));
      return false;
    }
    const code = this.session.mode === 'custom'
      ? (this.customPlayCode ?? this.editorShareCode)
      : (this.editorShareCode ?? (compiled && compiled.ok ? compiled.code : null));
    if (!code) return false;
    const safeOk = await this.verifyUgcShareSecurity(code, 'custom-share');
    if (!safeOk) return false;
    if (this.session.mode !== 'custom' && !this.editorShareCode && compiled && compiled.ok) {
      this.editorShareCode = compiled.code;
      this.editorSharePar = compiled.par;
      this.editorShareBestMoves = compiled.creatorBestMoves;
      this.saveCustomDraft();
    }
    const decoded = decodeCustomLevel(code);
    const size = decoded.ok ? decoded.level.size : this.editorDraft.size;
    const par = decoded.ok ? decoded.par : (this.editorSharePar ?? 1);
    const isChallenger = this.session.mode === 'custom' && !this.customPlayIsAuthor;
    const isWonCustom = this.session.mode === 'custom' && this.session.phase === 'won';
    const moves = isWonCustom
      ? this.session.moves
      : (this.editorShareBestMoves ?? this.editorDraft.creatorBestMoves ?? null);
    const nextRound = isChallenger ? Math.min(99, this.customChallengeRound + 1) : 1;
    this.track('share_challenge', { mode: 'custom', size, par, moves: moves ?? 0 });
    const ok = await this.adapter.shareCustomLevel?.({
      code,
      size,
      par,
      moves,
      friendMoves: moves,
      rivalMoves: isChallenger ? this.customFriendBestMoves : null,
      round: nextRound,
    });
    if (ok) {
      this.play('complete');
      if (isWonCustom) {
        this.customChallengeReplied = true;
        const outcome: FriendChallengeRecord['outcome'] = !isChallenger
          ? 'pending'
          : (this.customFriendBestMoves === null
            ? 'win'
            : (this.session.moves < this.customFriendBestMoves ? 'win' : this.session.moves === this.customFriendBestMoves ? 'tie' : 'loss'));
        this.session.recordFriendChallenge({
          id: `custom:${code}`,
          mode: 'custom',
          code,
          size,
          par,
          round: isChallenger ? this.customChallengeRound : 1,
          mySeconds: null,
          myMoves: this.session.moves,
          friendSeconds: null,
          friendMoves: isChallenger ? this.customFriendBestMoves : null,
          outcome,
          replied: true,
          updatedAt: this.adapter.now(),
        });
      }
      this.showToast(
        isChallenger
          ? this.t('friendChallengeRepliedToast', { round: nextRound })
          : this.t('editorShareToast'),
      );
      return true;
    }
    return this.copyEditorShareCode();
  }

  getFriendChallengeRecords(): FriendChallengeRecord[] {
    return (this.session.progress.friendChallenges ?? []).slice(0, 6);
  }

  replayFriendChallengeRecord(id: string): boolean {
    const rec = (this.session.progress.friendChallenges ?? []).find((item) => item.id === id);
    if (!rec) return false;
    this.pendingOverlay = null;
    this.pendingOverlayTtl = 0;
    if (rec.mode === 'arena' && rec.seed) {
      this.startFriendChallenge(rec.seed, rec.friendSeconds, rec.friendMoves, rec.round);
      return true;
    }
    if (rec.mode === 'custom' && rec.code) {
      const decoded = decodeCustomLevel(rec.code);
      if (!decoded.ok) {
        this.play('locked');
        this.showToast(this.customDecodeErrorText(decoded.reason));
        return false;
      }
      this.launchCustomLevel(
        decoded.level,
        decoded.code,
        false,
        rec.friendMoves ?? decoded.creatorBestMoves,
        null,
        rec.round,
      );
      return true;
    }
    return false;
  }

  async replyFriendChallengeRecord(id: string): Promise<boolean> {
    const rec = (this.session.progress.friendChallenges ?? []).find((item) => item.id === id);
    if (!rec) return false;
    const nextRound = Math.min(99, rec.round + 1);
    if (rec.mode === 'arena' && rec.seed && rec.mySeconds !== null) {
      const delta = rec.friendSeconds !== null
        ? Math.round((rec.mySeconds - rec.friendSeconds) * 10) / 10
        : null;
      const ok = this.adapter.shareChallenge
        ? await this.adapter.shareChallenge({
            seed: rec.seed,
            seconds: rec.mySeconds,
            moves: rec.myMoves ?? rec.par,
            round: nextRound,
            friendSeconds: rec.friendSeconds,
            friendMoves: rec.friendMoves,
            deltaSeconds: delta,
          })
        : false;
      if (ok) {
        this.session.recordFriendChallenge({ ...rec, replied: true, updatedAt: this.adapter.now() });
        this.showToast(this.t('friendChallengeRepliedToast', { round: nextRound }));
        return true;
      }
      this.showToast(this.t('challengeUnavailable'));
      return false;
    }
    if (rec.mode === 'custom' && rec.code) {
      const safeOk = await this.verifyUgcShareSecurity(rec.code, 'custom-share');
      if (!safeOk) return false;
      const ok = await this.adapter.shareCustomLevel?.({
        code: rec.code,
        size: rec.size ?? 4,
        par: rec.par,
        moves: rec.myMoves,
        friendMoves: rec.myMoves,
        rivalMoves: rec.friendMoves,
        round: nextRound,
      });
      if (ok) {
        this.session.recordFriendChallenge({ ...rec, replied: true, updatedAt: this.adapter.now() });
        this.showToast(this.t('friendChallengeRepliedToast', { round: nextRound }));
        return true;
      }
      return false;
    }
    return false;
  }

  getCustomFriendComparisonText(): string | null {
    if (this.session.mode !== 'custom' || this.customPlayIsAuthor || this.customFriendBestMoves === null) {
      return null;
    }
    const diff = this.session.moves - this.customFriendBestMoves;
    if (diff < 0) return this.t('customWinBeatFriend', { diff: Math.abs(diff) });
    if (diff === 0) return this.t('customWinTieFriend', { moves: this.session.moves });
    return this.t('customWinLostFriend', { diff });
  }

  private trackLevelStart(): void {
    const run = this.session.run;
    this.levelStartedAt = this.adapter.now();
    this.track('level_start', {
      mode: this.session.mode,
      stage: run ? run.stage + 1 : this.session.levelIndex + 1,
      size: this.session.level.size,
      bulbs: this.session.level.goals.length,
      limit: run?.steps ?? 0,
      time: run?.time ?? 0,
    });
  }

  openLeaderboard(): void {
    this.play('select');
    this.session.setOverlay('leaderboard' as any);
  }

  advanceRunStage(): void {
    if (!this.session.run) return;
    if (this.session.overlay === 'upgrade') return;
    this.play('select');
    if (this.session.run.kind === 'endless' && (this.session.run.stage + 1) % 3 === 0) {
      this.openRunUpgrade();
      return;
    }
    this.advanceRunStageNow();
  }

  private advanceRunStageNow(): void {
    if (!this.session.run) return;
    if (this.session.run.kind === 'daily' && this.session.run.stage + 1 >= this.session.run.total) {
      this.dailyStageWeather = null;
      this.session.endRun(true);
      return;
    }
    const nextStage = this.session.run.stage + 1;
    if (this.session.run.kind === 'daily') {
      this.dailyStageWeather = this.pickDailyStageWeather(nextStage, this.runSeed);
    }
    const earnedStars = this.getAttemptStars();
    const bonusTime = this.session.run.kind === 'endless' ? (earnedStars >= 3 ? 15 : earnedStars === 2 ? 10 : 6) : 0;
    const plan = this.stagePlan(this.session.run.kind, nextStage);
    this.runModifier = plan.modifier;
    const nextTime = plan.time !== null ? Math.min(99, plan.time + bonusTime) : null;
    this.session.nextRunStage(plan.level, { steps: plan.steps, time: nextTime });
    this.trackLevelStart();
  }

  private ownedOneTimeUpgrades(): RunUpgradeId[] {
    const owned: RunUpgradeId[] = [];
    if (this.runUpgradeState.bulbStep) owned.push('bulbStep');
    if (this.runUpgradeState.noHintPower) owned.push('noHintPower');
    return owned;
  }

  private openRunUpgrade(): void {
    const maxed = maxedRunUpgrades(this.runUpgradeState);
    let picks = rollRunUpgrades(3, maxed);
    if (picks.length < 3) {
      picks = rollRunUpgrades(3, this.ownedOneTimeUpgrades());
    }
    this.upgradeChoices = picks;
    this.session.setOverlay('upgrade');
  }

  canRerollRunUpgrade(): boolean {
    return this.session.run?.kind === 'endless'
      && this.session.overlay === 'upgrade'
      && !this.runUpgradeRerollUsed
      && this.canWatchPlacement('endless-reroll');
  }

  async rerollRunUpgrades(): Promise<boolean> {
    if (!this.canRerollRunUpgrade()) return false;
    this.play('select');
    const ok = await this.showRewarded('endless-reroll');
    if (!ok) {
      this.showToast(this.t('adUnavailable'));
      return false;
    }
    this.runUpgradeRerollUsed = true;
    const maxed = maxedRunUpgrades(this.runUpgradeState);
    const avoid = [...new Set<RunUpgradeId>([...this.upgradeChoices, ...maxed])];
    let nextChoices = rollRunUpgrades(3, avoid);
    if (nextChoices.length < 3) {
      nextChoices = rollRunUpgrades(3, [...new Set<RunUpgradeId>([...this.upgradeChoices, ...this.ownedOneTimeUpgrades()])]);
    }
    if (nextChoices.length < 3) {
      nextChoices = rollRunUpgrades(3, this.ownedOneTimeUpgrades());
    }
    this.upgradeChoices = nextChoices;
    this.showToast(this.t('upgradeRerolled'));
    this.track('upgrade_reroll', { stage: (this.session.run?.stage ?? 0) + 1 });
    return true;
  }

  getRunUpgradeChoices(): { id: RunUpgradeId; icon: string; title: string; desc: string }[] {
    return this.upgradeChoices.map((id) => {
      const def = upgradeDefinition(id);
      return { id, icon: def.icon, title: this.t(def.titleKey), desc: this.t(def.descKey) };
    });
  }

  chooseRunUpgrade(id: RunUpgradeId): void {
    if (!this.upgradeChoices.includes(id) || !this.session.run) return;
    this.play('complete');
    const def = upgradeDefinition(id);
    const prevState = this.runUpgradeState;
    const nextState = applyRunUpgrade(prevState, id);
    this.runUpgradeState = nextState;
    const statWasCapped = (
      (id === 'steps' && nextState.stepBonus === prevState.stepBonus)
      || (id === 'time' && nextState.timeBonus === prevState.timeBonus)
      || (id === 'power' && nextState.powerPct === prevState.powerPct)
      || (id === 'shield' && nextState.shields === prevState.shields)
    );
    if (id === 'tool') {
      const pool: ToolKind[] = ['drill', 'patch', 'wrench'];
      const tool = pool[Math.floor(Math.random() * pool.length)];
      this.session.addTool(tool, 1);
      this.showToast(this.t('upgradePickToast', { name: this.t(def.titleKey) }));
    } else if (id === 'hint') {
      this.session.addDailyHint(1);
      this.session.addCoins(12);
      this.showToast(this.t('upgradePickToast', { name: this.t(def.titleKey) }));
    } else if (statWasCapped) {
      this.session.addCoins(15);
      this.showToast(this.t('upgradeFallbackCoins', { count: 15 }));
    } else {
      this.showToast(this.t('upgradePickToast', { name: this.t(def.titleKey) }));
    }
    this.track('upgrade_pick', { upgrade: id, stage: this.session.run.stage + 1 });
    this.upgradeChoices = [];
    this.session.setOverlay(null);
    this.advanceRunStageNow();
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
    let oneWay = 0;
    let switches = 0;
    let color = false;
    let seed: number;
    let modifier = 'none';

    if (kind === 'daily') {
      const stage = Math.min(index, 2);
      seed = this.runSeed + index * 1337;
      if (stage === 0) {
        // Daily Order 1: Friendly starter order (4x4, strictly 1 bulb, compact route, no hazards)
        size = 4;
        bulbs = 1;
        obstacles = 0;
        locked = 0;
        bridges = 0;
        links = 0;
        rocks = 0;
        pits = 0;
        oneWay = 0;
        switches = 0;
        color = false;
        modifier = 'none';
      } else if (stage === 1) {
        // Daily Order 2: Moderate progression (5x5, gentle obstacles)
        size = 5;
        bulbs = 2 + (Math.abs(seed >> 2) % 2);
        obstacles = Math.abs(seed >> 4) % 2;
        locked = Math.abs(seed) % 2 === 0 ? 1 : 0;
        bridges = 1;
        links = 0;
        rocks = Math.abs(seed >> 1) % 2 === 0 ? 1 : 0;
        pits = 0;
        oneWay = 0;
        switches = 0;
        color = false;
        const pool = ['none', 'crowded'];
        modifier = pool[Math.abs(seed) % pool.length] ?? 'none';
      } else {
        // Daily Order 3: Full challenge (5x5 - 6x6, deeper features)
        size = 5 + (Math.abs(seed) % 2);
        bulbs = 2 + (Math.abs(seed >> 2) % 2);
        obstacles = 1 + (Math.abs(seed >> 4) % 2);
        locked = 1;
        bridges = 1;
        links = 1;
        rocks = 1;
        pits = 1;
        oneWay = 0;
        switches = 1;
        color = false;
        const pool = ['none', 'tight', 'crowded'];
        modifier = pool[Math.abs(seed) % pool.length] ?? 'none';
      }
    } else {
      const profile = endlessStageProfile(index, this.runSeed);
      size = profile.size;
      bulbs = profile.bulbs;
      obstacles = profile.obstacles;
      locked = profile.locked;
      bridges = profile.bridges;
      links = profile.links;
      rocks = profile.rocks;
      pits = profile.pits;
      oneWay = profile.oneWay;
      switches = profile.switches;
      color = profile.color;
      seed = profile.seed;
      modifier = profile.modifier;
    }

    if (modifier === 'crowded') {
      obstacles += 1;
      if (kind === 'endless' && size >= 5) rocks = Math.max(1, rocks);
    }

    // Cat House Tech Tree softens generated runs: cushion removes one obstacle and
    // the automatic feeder adds one extra move per stage.
    const preStageMods = this.session.computeStageModifiers({
      steps: null,
      obstacles,
      powerReward: 0,
    });
    obstacles = preStageMods.obstacles;

    // Dynamic weather terrain & time effects
    const eff = this.getWeatherEffects();
    if (kind === 'daily' && index === 0) {
      // First daily order remains completely clean of terrain hazards
      obstacles = 0;
      pits = 0;
      rocks = 0;
      locked = 0;
    } else {
      obstacles = Math.max(0, obstacles + eff.obstacleDelta);
      pits = Math.max(0, Math.min(3, pits + eff.pitDelta));
      rocks = Math.max(0, Math.min(4, rocks + eff.rockDelta));
      locked = Math.max(0, Math.min(4, locked + eff.lockedDelta));
    }

    const dailyReq = kind === 'daily' ? this.getDailyTownRequests()[Math.max(0, Math.min(2, index))] : null;
    const name = dailyReq
      ? `${dailyReq.resident} · ${dailyReq.title}`
      : `${this.t('endless')} ${index + 1}`;
    const backdrop = this.getWeatherBackdrop();
    const region = kind === 'daily'
      ? (backdrop.matchedRegions[(seed + index) % backdrop.matchedRegions.length] ?? 0)
      : Math.min(3, Math.max(0, size - 4));
    const isDailyStarter = kind === 'daily' && index === 0;
    const isDailyModerate = kind === 'daily' && index === 1;
    const level = generateLevel(seed, {
      size,
      bulbs,
      obstacles,
      rocks,
      pits,
      bridges,
      locked,
      links,
      oneWay,
      switches,
      color,
      name,
      region,
      ...(isDailyStarter
        ? { maxReference: 6, minReference: 3, maxPathLength: 6 }
        : isDailyModerate
          ? { maxReference: 10, minReference: 5, maxPathLength: 9 }
          : {}),
    });
    const baseSteps = isDailyStarter
      ? Math.max(12, Math.ceil(level.reference * 1.8) + 4)
      : modifier === 'tight'
        ? Math.max(level.reference + 4, Math.ceil(level.reference * 1.45))
        : Math.max(level.reference + 8, Math.ceil(level.reference * 1.9));
    const stepMods = this.session.computeStageModifiers({
      steps: baseSteps,
      obstacles,
      powerReward: 0,
    });
    const steps = (stepMods.steps ?? baseSteps) + (kind === 'endless' ? this.runUpgradeState.stepBonus : 0);
    const sizeGrace = size >= 7 ? 12 : size === 6 ? 8 : size === 5 ? 4 : 0;
    const baseTime = kind === 'endless'
      ? Math.max(24, (modifier === 'timed' ? 40 : modifier === 'tactical' ? 50 : 46) - Math.floor(index * 1.4) + sizeGrace)
      : modifier === 'timed' ? Math.max(35, level.reference * 4 + 18) : null;
    const rawTime = baseTime !== null ? Math.max(15, Math.min(99, baseTime + eff.timeDeltaSec)) : null;
    const time = rawTime !== null
      ? Math.min(99, rawTime + (kind === 'endless' ? this.runUpgradeState.timeBonus : 0))
      : null;
    return { level, steps, time, modifier };
  }

  getAvailableToolsForLevel(): ToolKind[] {
    const tools: ToolKind[] = [];
    const tiles = this.session.level.tiles;
    if (tiles.some((_t, idx) => this.session.canUseTool('wrench', idx))) tools.push('wrench');
    if (tiles.some((_t, idx) => this.session.canUseTool('drill', idx))) tools.push('drill');
    if (tiles.some((_t, idx) => this.session.canUseTool('patch', idx))) tools.push('patch');
    return tools;
  }

  restartAttempt(): void {
    if (!this.session.active) return;
    this.play('select');
    this.session.restart();
    this.levelStartedAt = this.adapter.now();
    this.showToast(this.t('restartToast'));
  }

  tapTile(index: number): void {
    if (!this.session.active) return;
    if (this.toolSequence && !this.toolSequence.applied) return;
    this.selectedCell = index;
    const tile = this.session.level.tiles[index];
    if (!tile) return;

    const pairId = tile.switchId ?? tile.gateId;
    if (pairId !== undefined) {
      this.focusedSwitchPair = { id: pairId, originCell: index, ttl: 2.8, maxTtl: 2.8 };
    } else if (!this.armedTool) {
      this.focusedSwitchPair = null;
    }

    if ((tile.linkGroup ?? 0) > 0) {
      this.focusedLinkGroup = { group: tile.linkGroup!, originCell: index, ttl: 2.8, maxTtl: 2.8 };
    } else if (!this.armedTool) {
      this.focusedLinkGroup = null;
    }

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
      const canUseToolsHere = this.session.toolsRemainingThisLevel > 0;
      if (tile.locked) {
        this.play('locked');
        const isSnow = this.getWeatherState().weather === 'snow';
        const hasWrench = canUseToolsHere && this.session.progress.tools.wrench > 0;
        const msgKey: TextKey = isSnow
          ? (hasWrench ? 'tapFrozenLockWithWrench' : 'tapFrozenLockNoTool')
          : (hasWrench ? 'tapLockedWithWrench' : 'tapLockedNoTool');
        this.showCatSpeech(this.t(msgKey), 'salute', 3.2);
        if (hasWrench) {
          this.pulseToolHint = 'wrench';
          this.pulseToolHintTtl = 1.8;
        }
      } else if ((tile.linkGroup ?? 0) > 0) {
        this.play('locked');
        this.showCatSpeech(this.t('toolWrenchTip'), 'salute', 2.8);
        if (canUseToolsHere && this.session.progress.tools.wrench > 0) {
          this.pulseToolHint = 'wrench';
          this.pulseToolHintTtl = 1.8;
        }
      } else if (tile.kind === 'rock') {
        this.play('locked');
        this.showCatSpeech(this.t('toolDrillTip'), 'salute', 2.8);
        if (canUseToolsHere) {
          this.pulseToolHint = 'drill';
          this.pulseToolHintTtl = 1.8;
        }
      } else if (tile.kind === 'pit') {
        this.play('locked');
        this.showCatSpeech(this.t('toolPatchTip'), 'salute', 2.8);
        if (canUseToolsHere) {
          this.pulseToolHint = 'patch';
          this.pulseToolHintTtl = 1.8;
        }
      } else if (pairId !== undefined) {
        this.play('select');
      } else {
        this.play('locked');
      }
    }
  }

  toggleTool(tool: ToolKind): void {
    this.play('select');
    if (
      this.session.mode !== 'campaign'
      && this.session.mode !== 'daily'
      && this.session.mode !== 'endless'
      
    ) {
      this.armedTool = null;
      this.showToast(this.t('toolOnlyEndless'));
      return;
    }
    if (this.session.toolsRemainingThisLevel <= 0) {
      this.armedTool = null;
      this.play('locked');
      this.showToast(this.t('toolStageLimitReached', { max: this.session.maxToolsPerLevel }));
      return;
    }
    const label = this.t(tool === 'drill' ? 'toolDrill' : tool === 'patch' ? 'toolPatch' : 'toolWrench');
    if (this.session.progress.tools[tool] <= 0) {
      this.armedTool = null;
      this.showToast(this.t('noToolLeft', { tool: label }));
      if (this.isWorkshopUnlocked()) {
        this.openWorkshop('tools');
      }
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

  get hintFreeLeft(): number {
    return Math.max(0, this.session.progress.dailyHints);
  }

  get hintFreeMax(): number {
    return DAILY_HINTS;
  }

  get hintAdReward(): number {
    return AD_CONFIG.hintAdReward;
  }

  canWatchRewarded(): boolean {
    return this.rewardedReadyNow();
  }

  private rewardedReadyNow(): boolean {
    const day = this.adapter.getDayKey();
    refreshAdDay(this.session.progress, day);
    return this.adapter.rewardedAvailable()
      && rewardedReady(this.session.progress, this.adapter.now(), day);
  }

  private canWatchPlacement(placement: AdPlacement): boolean {
    return this.rewardedReadyNow() && placementReady(this.session.progress, placement);
  }

  private async showRewarded(placement: AdPlacement): Promise<boolean> {
    if (!this.canWatchPlacement(placement)) return false;
    this.track('ad_request', { reason: placement, mode: this.session.mode });
    let ok = false;
    try {
      ok = await this.adapter.showRewardedAd();
    } catch {
      ok = false;
    }
    this.track('ad_result', { reason: placement, ok });
    if (ok) {
      markRewarded(this.session.progress, this.adapter.now(), this.adapter.getDayKey());
      markPlacement(this.session.progress, placement);
      this.session.persistNow();
    }
    return ok;
  }

  requestHint(): void {
    if (!this.session.active || this.session.hintBusy) return;
    if (this.session.mode !== 'campaign' && this.session.mode !== 'endless' ) {
      this.showToast(this.t('hintDailyUnavailable'));
      return;
    }
    this.session.refreshDailyHints(this.adapter.getDayKey());
    if (this.hintFreeLeft <= 0) {
      this.openHintAsk();
      return;
    }
    this.performHint('free');
  }

  private performHint(source: 'free' | 'ad' | 'coin'): void {
    this.armedTool = null;
    this.session.hintBusy = true;
    const rev = this.session.revision;
    try {
      const hint = findHint(this.session.level, this.session.rotations);
      this.session.hintBusy = false;
      if (this.session.applyHint(hint, rev)) {
        this.session.takeHint();
        this.track('hint_use', { source, mode: this.session.mode });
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

  openHintAsk(): void {
    this.play('select');
    this.session.setOverlay('hintAsk');
  }

  canBuyHintWithCoins(): boolean {
    return (this.session.mode === 'campaign' || this.session.mode === 'endless')
      && this.session.progress.coins >= HINT_COIN_COST;
  }

  buyHintWithCoins(): void {
    if (!this.canBuyHintWithCoins()) {
      this.showToast(this.t('needCoins', { count: Math.max(0, HINT_COIN_COST - this.session.progress.coins) }));
      return;
    }
    if (!this.session.spendCoins(HINT_COIN_COST)) return;
    this.session.addDailyHint(1);
    this.session.setOverlay(null);
    this.track('coin_spend', { amount: HINT_COIN_COST, source: 'hint' });
    this.performHint('coin');
  }

  async watchHintAd(): Promise<void> {
    if (this.session.overlay !== 'hintAsk') return;
    if (!this.canWatchRewarded()) {
      this.showToast(this.t('adUnavailable'));
      return;
    }
    const ok = await this.showRewarded('hint');
    if (!ok) {
      this.showToast(this.t('adUnavailable'));
      return;
    }
    this.session.addDailyHint(AD_CONFIG.hintAdReward);
    this.session.setOverlay(null);
    this.performHint('ad');
  }

  canWatchDoubleCoins(): boolean {
    return !this.doubleClaimed && this.runCoinsEarned > 0 && this.canWatchRewarded();
  }

  doubleClaimLabel(): string {
    return this.t('doubleAdBtn');
  }

  reviveLabel(kind: 'run' | 'steps'): string {
    if (this.runUpgradeState.shields > 0) return this.t('upgradeShieldReady');
    if (this.canAdRevive(kind)) return this.t(kind === 'steps' ? 'reviveStepsAdBtn' : 'reviveAdBtn');
    return this.t(kind === 'steps' ? 'reviveStepsCost' : 'reviveCost', {
      count: AD_CONFIG.reviveCoinCost,
    });
  }

  private revivePlacement(kind: 'run' | 'steps'): AdPlacement {
    if (this.session.mode === 'daily') return kind === 'steps' ? 'daily-steps' : 'daily-revive';
    return 'endless-revive';
  }

  private canAdRevive(kind: 'run' | 'steps' = 'run'): boolean {
    if (this.session.mode === 'arena') return false;
    return !this.runFreeReviveUsed && this.canWatchPlacement(this.revivePlacement(kind));
  }

  async reviveRun(): Promise<void> {
    if (!this.session.run) return;
    if (this.useShieldRevive('run')) return;
    if (this.canAdRevive('run')) {
      const ok = await this.showRewarded(this.revivePlacement('run'));
      if (!ok) {
        this.showToast(this.t('adUnavailable'));
        return;
      }
    } else {
      if (!this.spendReviveCoins()) return;
    }
    this.runFreeReviveUsed = true;
    this.play('revive');
    this.track('revive', { mode: this.session.mode });
    this.session.extendRun({ steps: 8, time: this.session.run?.time ? 25 : undefined });
  }

  async reviveSteps(): Promise<void> {
    if (this.useShieldRevive('steps')) return;
    if (this.canAdRevive('steps')) {
      const ok = await this.showRewarded(this.revivePlacement('steps'));
      if (!ok) {
        this.showToast(this.t('adUnavailable'));
        return;
      }
    } else {
      if (!this.spendReviveCoins()) return;
    }
    this.runFreeReviveUsed = true;
    this.play('revive');
    this.track('revive', { mode: this.session.mode });
    this.session.extendRun({ steps: 5 });
    this.showToast(this.t('reviveSuccess'));
  }

  private useShieldRevive(kind: 'run' | 'steps'): boolean {
    if (this.runUpgradeState.shields <= 0) return false;
    this.runUpgradeState = { ...this.runUpgradeState, shields: this.runUpgradeState.shields - 1 };
    this.play('revive');
    this.track('revive', { mode: this.session.mode, shield: 1 });
    if (kind === 'run') this.session.extendRun({ steps: 8, time: this.session.run?.time ? 25 : undefined });
    else this.session.extendRun({ steps: 5 });
    this.showToast(this.t('upgradeShieldReady'));
    return true;
  }

  private spendReviveCoins(): boolean {
    const cost = AD_CONFIG.reviveCoinCost;
    if (!this.session.spendCoins(cost)) {
      this.showToast(this.t('needCoins', { count: Math.max(0, cost - this.session.progress.coins) }));
      return false;
    }
    this.track('coin_spend', { amount: cost, source: 'revive' });
    return true;
  }

  canWatchToolRefill(): boolean {
    return this.canWatchPlacement('tool-refill');
  }

  async watchToolRefill(tool: ToolKind): Promise<boolean> {
    if (!this.canWatchToolRefill()) {
      this.showToast(this.t('adUnavailable'));
      return false;
    }
    const ok = await this.showRewarded('tool-refill');
    if (!ok) {
      this.showToast(this.t('adUnavailable'));
      return false;
    }
    this.session.addTool(tool, 1);
    const name = this.t(tool === 'drill' ? 'toolDrill' : tool === 'patch' ? 'toolPatch' : 'toolWrench');
    this.showToast(this.t('toolRefillToast', { tool: name }));
    return true;
  }

  async claimDoubleCoins(): Promise<void> {
    if (this.doubleClaimed || this.runCoinsEarned <= 0) return;
    if (!this.canWatchRewarded()) {
      this.showToast(this.t('adUnavailable'));
      return;
    }
    this.doubleClaimed = true;
    this.play('select');
    const ok = await this.showRewarded('double');
    if (!ok) {
      this.doubleClaimed = false;
      this.showToast(this.t('adUnavailable'));
      return;
    }
    const bonus = Math.round(this.runCoinsEarned * (ECONOMY_WEIGHTS.power.doubleClaimMultiplier - 1));
    this.session.addCoins(bonus);
    this.track('coin_gain', { amount: bonus, source: 'double' });
    this.runCoinsEarned += bonus;
  }

  getAttemptStars(): number {
    return score(this.session.moves, this.session.threeStarTarget, this.session.usedHint);
  }

  getLevelSubtitle(): string {
    const level = this.session.level;
    if (this.session.running && this.session.run) {
      if (this.session.run.kind === 'arena') {
        if (this.arenaFriendTarget) {
          return this.arenaFriendTarget.seconds !== null
            ? this.t('friendHudSub', { sec: this.arenaFriendTarget.seconds.toFixed(1) })
            : this.t('friendHudSubNoTime');
        }
        return this.t('arenaHudSub');
      }
      if (this.session.run.kind === 'daily') {
        return '';
      }
      if (this.session.run.kind === 'custom') {
        return this.customFriendBestMoves !== null && !this.customPlayIsAuthor
          ? `${this.t('customHudFriend', { moves: this.customFriendBestMoves })} · ${this.t('customHudRef', { par: level.par })}`
          : this.t('customHudRef', { par: level.par });
      }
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

  getMetaSummary(): { stars: number; maxStars: number; cleared: number; total: number; coins: number; gearShards: number; tools: Progress['tools']; regions: typeof REGIONS; skins: typeof SKINS; accessories: typeof CAT_ACCESSORIES; outfits: typeof CAT_OUTFITS; poses: typeof CAT_POSES; toolsCatalog: typeof TOOLS } {
    return {
      stars: totalStars(this.session.progress),
      maxStars: LEVELS.length * 3,
      cleared: this.session.progress.stars.filter((s) => s > 0).length,
      total: LEVELS.length,
      coins: this.session.progress.coins,
      gearShards: this.session.progress.gearShards,
      tools: this.session.progress.tools,
      regions: REGIONS,
      skins: SKINS,
      accessories: CAT_ACCESSORIES,
      outfits: CAT_OUTFITS,
      poses: CAT_POSES,
      toolsCatalog: TOOLS,
    };
  }

  getSmelterState(): {
    shards: number;
    lockedRecipes: SmelterRecipe[];
    activeRecipe: SmelterRecipe | null;
    recipeIndex: number;
    totalLocked: number;
    required: number;
    progressRatio: number;
    canForge: boolean;
    isSupplyMode: boolean;
  } {
    const shards = this.session.progress.gearShards;
    const lockedRecipes = this.session.getLockedSmelterRecipes();
    const totalLocked = lockedRecipes.length;
    const recipeIndex = totalLocked > 0 ? ((this.smelterIndex % totalLocked) + totalLocked) % totalLocked : 0;
    const activeRecipe = totalLocked > 0 ? lockedRecipes[recipeIndex] : null;
    const required = activeRecipe ? activeRecipe.shardCost : SMELTER_FALLBACK_SHARD_COST;
    const progressRatio = Math.max(0, Math.min(1, shards / required));
    return {
      shards,
      lockedRecipes,
      activeRecipe,
      recipeIndex,
      totalLocked,
      required,
      progressRatio,
      canForge: shards >= required,
      isSupplyMode: activeRecipe === null,
    };
  }

  getRecipeShardCost(key: string): number | null {
    return SMELTER_RECIPES.find((r) => r.key === key)?.shardCost ?? null;
  }

  cycleSmelterRecipe(delta: number): void {
    const state = this.getSmelterState();
    if (state.totalLocked <= 1) return;
    this.play('select');
    this.smelterIndex = ((this.smelterIndex + delta) % state.totalLocked + state.totalLocked) % state.totalLocked;
  }

  forgeSmelter(): boolean {
    const state = this.getSmelterState();
    if (!state.canForge) {
      this.play('locked');
      this.showToast(this.t('smelterNeedMore', { need: Math.max(1, state.required - state.shards) }));
      return false;
    }
    const res = this.session.forgeFromSmelter(state.activeRecipe?.key ?? 'supply');
    if (!res) return false;
    this.play('complete');
    this.smelterFlashTtl = 1.4;
    this.boxFlashTtl = 1.0;
    this.catPose = 'celebrate';
    this.catPoseTtl = 2.6;
    this.smelterIndex = 0;
    if (res.kind === 'supply') {
      const toolKey = res.bonusTool === 'drill' ? 'toolDrill' : res.bonusTool === 'patch' ? 'toolPatch' : 'toolWrench';
      this.showToast(this.t('smelterForgedSupply', { coins: res.bonusCoins, tool: this.t(toolKey) }));
    } else {
      const itemName = res.kind === 'outfit' ? this.outfitName(res.itemId) : this.accessoryName(res.itemId);
      this.showToast(this.t('smelterForgedGear', { item: itemName }));
    }
    return true;
  }

  evaluateSolvedSnapshot(): boolean {
    return evaluate(this.session.level, this.session.rotations).solved;
  }

  hasUnlockedAccessory(id: string, cost: number): boolean {
    return isItemUnlocked(this.session.progress, `acc:${id}`, cost);
  }

  hasUnlockedOutfit(id: string, cost: number, exclusive?: string): boolean {
    return isItemUnlocked(this.session.progress, `outfit:${id}`, cost, exclusive);
  }

  hasUnlockedPose(id: string, cost: number): boolean {
    return isItemUnlocked(this.session.progress, `pose:${id}`, cost);
  }

  hasUnlockedSkin(id: string): boolean {
    const skin = SKINS.find((entry) => entry.id === id);
    return skin ? isSkinUnlocked(this.session.progress, skin) : false;
  }
}
