import { LEVELS } from './campaign';
import { canRotateTile, evaluate, linkedCells, score, threeStarPar, tilePorts } from './rules';
import type { Circuit, Level, ToolKind } from './rules';
import {
  calendarDayDiff, CAT_ACCESSORIES, CAT_OUTFITS, CAT_POSES, isItemUnlocked, isSkinUnlocked, refreshDaily,
  refreshDailyChallenge, SKINS, SMELTER_FALLBACK_SHARD_COST, SMELTER_RECIPES, TOOLS, totalStars, weekStartKey,
} from './save';
import type { ArenaRecordEntry, CatPoseId, FriendChallengeRecord, Progress, SmelterRecipe, TownOrderLogEntry } from './save';
import type { Hint } from './hint';
import {
  HOUSE_ITEMS, applyHousePowerBonus, canUnlockTechNode, computeStageModifiers, computeTechTreeBuffs,
  findTechNodeUnlockItem, getCatHouseTechTree, getDailyTownRequests, getTechTreeProgress, houseDailyCaps,
  housePowerBonus, houseProductionRates, summarizeTownOrderLog,
} from './house';
import type { CatHouseTechTreeBuffs, StageAttributeModifiers, TechTreeNodeState, TechTreeProgress, TownOrderSummary } from './house';
import { ACHIEVEMENTS, FIRST_WEEK_QUESTS, WEEKLY_LOOP_GOALS, goalState, weeklyGoalState } from './goals';
import type { GoalReward } from './goals';
import {
  calculateDailyBoxPower, calculateDailyCompletionBonus, ECONOMY_WEIGHTS, HOUSE_EXPANSION, MAX_TOOLS_PER_LEVEL, PRESTIGE, prestigeCost,
  WEEKLY_ATTENDANCE_TARGET, WEEKLY_MID_MILESTONE_DAY,
} from './economy';
import { isWeatherPreset } from './weather';
import type { WeatherPreset } from './weather';

export type Overlay = 'result' | 'fail' | 'settings' | 'skins' | 'modes' | 'help' | 'house' | 'tech' | 'daily' | 'hintAsk' | 'atticCollect' | 'dailyReward' | 'upgrade' | 'progress' | 'intro' | 'leaderboard' | 'editor' | null;
export type RunKind = 'daily' | 'endless' | 'arena' | 'custom';

export interface RunLimits {
  steps: number | null;
  time: number | null;
}

export interface RunState extends RunLimits {
  kind: RunKind;
  stage: number;
  streak: number;
  best: number;
  total: number;
}
export interface Change {
  type: 'load' | 'rotate' | 'restart' | 'hint' | 'shuffle' | 'screen' | 'settings' | 'tool' | 'win' | 'lose' | 'box' | 'house';
  cell?: number;
  cells?: number[];
  newlyLit?: number[];
  newlyPowered?: number[];
  newlyEdges?: [number, number][];
  toolUsed?: ToolKind;
  freeMove?: boolean;
}

export class GameSession {
  levelIndex = 0;
  rotations: number[] = [];
  moves = 0;
  usedHint = false;
  toolsUsedThisLevel = 0;
  firstRotateFreeUsed = false;
  phase: 'playing' | 'won' | 'lost' = 'playing';
  screen: 'home' | 'game' | 'levels' = 'game';
  overlay: Overlay = null;
  hint: Hint | null = null;
  hintBusy = false;
  revision = 0;
  earned = 0;
  circuit!: Circuit;
  readonly listeners = new Set<(change: Change) => void>();
  run: RunState | null = null;
  timeLeft: number | null = null;
  lostReason: 'steps' | 'time' | null = null;

  constructor(public progress: Progress, private persist: (progress: Progress) => void = () => {}, private transient = false) {
    const resume = progress.resume;
    this.load(resume?.level ?? progress.lastLevel, true);
    if (resume && resume.level === this.levelIndex) {
      this.rotations = this.level.tiles.map((tile, index) => canRotateTile(tile) ? resume.rotations[index] : tile.initial);
      if (!evaluate(this.level, this.rotations).solved) {
        this.moves = resume.moves;
        this.usedHint = resume.usedHint;
        this.toolsUsedThisLevel = Math.min(this.maxToolsPerLevel, Math.max(0, resume.toolsUsed ?? 0));
        this.firstRotateFreeUsed = resume.firstRotateFreeUsed === true || this.moves > 0;
      } else this.rotations = this.level.tiles.map((tile) => tile.initial);
      this.circuit = evaluate(this.level, this.rotations);
    }
  }

  private staged: Level | null = null;
  private working: Level | null = null;
  private returnScreen: 'home' | 'game' = 'game';

  private resetWorking(): void {
    const base = this.staged ?? LEVELS[this.levelIndex];
    this.working = {
      ...base,
      tiles: base.tiles.map((t) => ({ ...t })),
    };
  }

  get level(): Level { return this.working ?? this.staged ?? LEVELS[this.levelIndex]; }

  get threeStarTarget(): number {
    if (this.run?.kind === 'daily' && this.run.stage === 0) {
      return this.level.par + 1;
    }
    return threeStarPar(this.level.par, this.level.id, !this.run);
  }

  get running(): boolean { return this.run !== null; }

  get mode(): 'campaign' | RunKind { return this.run?.kind ?? 'campaign'; }

  get stepLimit(): number | null { return this.run?.steps ?? null; }

  get limitReached(): boolean { return this.run?.steps !== null && this.run?.steps !== undefined && this.moves >= this.run.steps; }
  get active(): boolean { return this.screen === 'game' && this.overlay === null && this.phase === 'playing'; }

  /** Base cap is 2; the scratching post tech node adds one more tactical use per level. */
  get maxToolsPerLevel(): number {
    return MAX_TOOLS_PER_LEVEL + this.techBuffs.extraTools;
  }

  get toolsRemainingThisLevel(): number { return Math.max(0, this.maxToolsPerLevel - this.toolsUsedThisLevel); }

  subscribe(listener: (change: Change) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Flush progress to the injected store (used after ad pacing counters change). */
  persistNow(): void {
    this.store();
  }

  hasTutorial(flag: number): boolean {
    return (this.progress.tutorialFlags & flag) !== 0;
  }

  markTutorial(flag: number): void {
    if (this.hasTutorial(flag)) return;
    this.progress.tutorialFlags |= flag;
    this.store();
  }

  private emit(change: Change): void {
    for (const listener of this.listeners) listener(change);
  }

  private store(): void {
    if (this.transient) return;
    if (this.run) { this.progress.resume = null; this.persist(this.progress); return; }
    this.progress.resume = this.phase === 'playing' ? {
      level: this.levelIndex, rotations: [...this.rotations], moves: this.moves,
      usedHint: this.usedHint, toolsUsed: this.toolsUsedThisLevel,
      ...(this.firstRotateFreeUsed ? { firstRotateFreeUsed: true } : {}),
    } : null;
    this.persist(this.progress);
  }

  load(index: number, initializing = false): boolean {
    if (!Number.isInteger(index) || index < 0 || index >= LEVELS.length || (!this.transient && index >= this.progress.unlocked)) return false;
    this.run = null;
    this.staged = null;
    this.timeLeft = null;
    this.lostReason = null;
    this.levelIndex = index;
    this.resetWorking();
    this.rotations = this.level.tiles.map((tile) => tile.initial);
    this.moves = 0;
    this.usedHint = false;
    this.toolsUsedThisLevel = 0;
    this.firstRotateFreeUsed = false;
    this.phase = 'playing';
    this.screen = 'game';
    this.returnScreen = 'game';
    this.overlay = null;
    this.hint = null;
    this.hintBusy = false;
    this.earned = 0;
    this.revision++;
    this.circuit = evaluate(this.level, this.rotations);
    if (!initializing) {
      this.progress.lastLevel = index;
      this.store();
      this.emit({ type: 'load' });
    }
    return true;
  }

  startRun(kind: RunKind, level: Level, limits: Partial<RunLimits> = {}, total = 0, startStage = 0): void {
    this.run = {
      kind, stage: Math.max(0, startStage), streak: 0, best: 0, total,
      steps: limits.steps ?? null, time: limits.time ?? null,
    };
    this.staged = level;
    this.enterStage();
  }

  nextRunStage(level: Level, limits: Partial<RunLimits> = {}): void {
    if (!this.run) return;
    this.run.stage += 1;
    this.run.steps = limits.steps ?? null;
    this.run.time = limits.time ?? null;
    this.staged = level;
    this.enterStage();
  }

  endRun(toHome = false): void {
    this.run = null;
    this.staged = null;
    this.timeLeft = null;
    this.lostReason = null;
    this.screen = toHome ? 'home' : 'game';
    this.overlay = null;
    this.emit({ type: 'screen' });
  }

  extendRun(extra: Partial<RunLimits>): void {
    if (!this.run) return;
    if (extra.steps && this.run.steps !== null) this.run.steps += extra.steps;
    if (extra.time) this.timeLeft = (this.timeLeft ?? 0) + extra.time;
    this.phase = 'playing';
    this.overlay = null;
    this.lostReason = null;
    this.emit({ type: 'load' });
  }

  refundRunSteps(amount: number): number {
    if (!this.run || this.run.steps === null || this.phase !== 'playing') return 0;
    const added = Math.max(0, Math.round(amount));
    if (added <= 0) return 0;
    this.run.steps += added;
    this.emit({ type: 'settings' });
    return added;
  }

  private enterStage(): void {
    this.resetWorking();
    const level = this.level;
    this.rotations = level.tiles.map((tile) => tile.initial);
    this.moves = 0;
    this.usedHint = false;
    this.toolsUsedThisLevel = 0;
    this.firstRotateFreeUsed = false;
    this.phase = 'playing';
    this.screen = 'game';
    this.returnScreen = 'game';
    this.overlay = null;
    this.hint = null;
    this.hintBusy = false;
    this.earned = 0;
    this.lostReason = null;
    this.timeLeft = this.run?.time ?? null;
    this.revision++;
    this.circuit = evaluate(level, this.rotations);
    this.emit({ type: 'load' });
  }

  tick(dt: number): void {
    if (!this.run || this.phase !== 'playing' || this.overlay !== null || this.screen !== 'game' || this.timeLeft === null) return;
    this.timeLeft = Math.max(0, this.timeLeft - dt);
    if (this.timeLeft <= 0) this.fail('time');
  }

  fail(reason: 'steps' | 'time'): void {
    if (!this.run || this.phase !== 'playing') return;
    this.phase = 'lost';
    this.lostReason = reason;
    this.emit({ type: 'lose' });
  }

  rotate(cell: number): boolean {
    const tile = this.level.tiles[cell];
    if (!this.active || !tile || !canRotateTile(tile)) return false;
    const cells = linkedCells(this.level, cell);
    const isFreeFirstRotate = !this.firstRotateFreeUsed && this.techBuffs.firstRotateFree;
    if (isFreeFirstRotate) {
      this.firstRotateFreeUsed = true;
    } else {
      this.moves++;
    }
    for (const c of cells) {
      const dir = this.level.tiles[c].linkDir === -1 ? 3 : 1;
      this.rotations[c] = (this.rotations[c] + dir) % 4;
    }
    this.revision++;
    this.hint = null;
    this.hintBusy = false;
    this.reconcile({ type: 'rotate', cell, cells, ...(isFreeFirstRotate ? { freeMove: true } : {}) });
    if (this.run && this.phase === 'playing' && this.run.steps !== null && this.moves >= this.run.steps) this.fail('steps');
    return true;
  }

  restart(): void {
    if (this.run) { this.enterStage(); return; }
    const screen = this.screen;
    this.load(this.levelIndex);
    this.screen = screen;
    this.emit({ type: 'restart' });
  }

  private reconcile(change: Change): void {
    const previous = this.circuit.lit;
    const prevPowered = this.circuit.powered;
    const prevEdgeKeys = new Set(this.circuit.edges.map(([a, b]) => `${Math.min(a, b)}-${Math.max(a, b)}`));
    this.circuit = evaluate(this.level, this.rotations);
    change.newlyLit = [...this.circuit.lit].filter((goal) => !previous.has(goal));
    change.newlyPowered = [...this.circuit.powered].filter((cell) => !prevPowered.has(cell));
    change.newlyEdges = this.circuit.edges.filter(([a, b]) => !prevEdgeKeys.has(`${Math.min(a, b)}-${Math.max(a, b)}`));
    if (this.circuit.solved && this.phase !== 'won') {
      this.phase = 'won';
      this.earned = score(this.moves, this.threeStarTarget, this.usedHint);
      if (this.run) {
        this.run.streak += 1;
        this.run.best = Math.max(this.run.best, this.run.streak);
        this.emit(change);
        this.emit({ type: 'win', newlyLit: change.newlyLit, newlyPowered: change.newlyPowered, newlyEdges: change.newlyEdges });
        return;
      }
      this.progress.stars[this.levelIndex] = Math.max(this.progress.stars[this.levelIndex], this.earned);
      const best = this.progress.bestMoves[this.levelIndex];
      this.progress.bestMoves[this.levelIndex] = best === null ? this.moves : Math.min(best, this.moves);
      this.progress.unlocked = Math.max(this.progress.unlocked, Math.min(LEVELS.length, this.levelIndex + 2));
      this.progress.lastLevel = Math.min(LEVELS.length - 1, this.levelIndex + 1);
      this.store();
      this.emit(change);
      this.emit({ type: 'win', newlyLit: change.newlyLit });
    } else {
      this.store();
      this.emit(change);
    }
  }

  applyHint(hint: Hint | null, revision: number): boolean {
    if (!this.active || revision !== this.revision || !hint) return false;
    const hintTile = this.level.tiles[hint.cell];
    const curPorts = tilePorts(hintTile, this.rotations[hint.cell]);
    const solPorts = tilePorts(hintTile, hint.solution[hint.cell]);
    if (!canRotateTile(hintTile) || this.circuit.lit.has(hint.bulb)
      || !evaluate(this.level, hint.solution).solved
      || (curPorts.inMask === solPorts.inMask && curPorts.outMask === solPorts.outMask)) return false;
    this.hint = hint;
    this.hintBusy = false;
    this.usedHint = true;
    this.store();
    this.emit({ type: 'hint' });
    return true;
  }

  openHome(): void {
    this.screen = 'home';
    this.returnScreen = 'home';
    this.overlay = null;
    this.hintBusy = false;
    this.emit({ type: 'screen' });
  }

  openLevels(): void {
    if (this.screen === 'home' || this.screen === 'game') {
      this.returnScreen = this.screen;
    }
    this.screen = 'levels';
    this.overlay = null;
    this.hintBusy = false;
    this.emit({ type: 'screen' });
  }

  goBack(): void {
    if (this.returnScreen === 'home') this.openHome();
    else this.returnToGame();
  }

  returnToGame(): void {
    this.screen = 'game';
    this.returnScreen = 'game';
    this.overlay = this.phase === 'won' ? 'result' : this.phase === 'lost' ? 'fail' : null;
    this.emit({ type: 'screen' });
  }

  setOverlay(overlay: Overlay): void {
    this.overlay = overlay;
    this.emit({ type: 'screen' });
  }

  addCoins(amount: number): void {
    const delta = Math.round(amount);
    if (!Number.isFinite(delta) || delta === 0) return;
    this.progress.coins = Math.max(0, Math.min(10_000_000, this.progress.coins + delta));
    this.store();
    this.emit({ type: 'settings' });
  }

  spendCoins(amount: number): boolean {
    const cost = Math.max(0, Math.round(amount));
    if (cost <= 0) return true;
    if (this.progress.coins < cost) return false;
    this.addCoins(-cost);
    return true;
  }

  takeHint(): boolean {
    if (this.progress.dailyHints > 0) {
      this.progress.dailyHints -= 1;
      this.store();
      return true;
    }
    return false;
  }

  addDailyHint(count = 1): void {
    const amount = Math.max(1, Math.round(count));
    this.progress.dailyHints = Math.min(99, this.progress.dailyHints + amount);
    this.store();
    this.emit({ type: 'settings' });
  }

  refreshDailyHints(day: string): boolean {
    const changed = refreshDaily(this.progress, day);
    if (changed) this.store();
    return changed;
  }

  get housePowerBonus(): number {
    return housePowerBonus(this.progress.house);
  }

  get techBuffs(): CatHouseTechTreeBuffs {
    return computeTechTreeBuffs(this.progress.house);
  }

  get techTree(): TechTreeNodeState[] {
    return getCatHouseTechTree(this.progress.house);
  }

  get techProgress(): TechTreeProgress {
    return getTechTreeProgress(this.progress.house);
  }

  unlockTechNode(id: string, nowMs?: number): boolean {
    if (!canUnlockTechNode(this.progress.house, id)) return false;
    return this.buyHouseItem(id, nowMs);
  }

  applyTechEnergyBonus(basePower: number): number {
    return applyHousePowerBonus(basePower, this.progress.house);
  }

  computeStageModifiers(base: {
    steps: number | null;
    obstacles: number;
    powerReward: number;
    firstClear3Star?: boolean;
  }): StageAttributeModifiers {
    return computeStageModifiers(base, this.progress.house);
  }

  buyHouseItem(id: string, nowMs?: number): boolean {
    const item = findTechNodeUnlockItem(id);
    if (!item || this.progress.house.includes(id)) return false;
    if (this.progress.coins < item.cost) return false;
    const isAtticFurniture = HOUSE_ITEMS.some((entry) => entry.id === id);
    if (isAtticFurniture && nowMs !== undefined) this.syncHouseProduction(nowMs);
    this.progress.coins -= item.cost;
    this.progress.house.push(id);
    if (isAtticFurniture && nowMs !== undefined && this.progress.houseLastCollectAt <= 0) {
      this.progress.houseLastCollectAt = Math.max(0, Math.round(nowMs));
    }
    if (isAtticFurniture && (item.actionPose === 'salute' || item.actionPose === 'wave')) {
      const poseKey = `pose:${item.actionPose}`;
      if (!this.progress.unlockedItems.includes(poseKey)) {
        this.progress.unlockedItems.push(poseKey);
      }
    }
    this.store();
    this.emit({ type: 'house' });
    return true;
  }

  get houseExpansionLevel(): number {
    return Math.max(0, Math.min(HOUSE_EXPANSION.maxLevel, this.progress.houseExpansionLevel));
  }

  get houseExpansionCost(): number | null {
    return HOUSE_EXPANSION.costs[this.houseExpansionLevel] ?? null;
  }

  buyHouseExpansion(nowMs?: number): boolean {
    const cost = this.houseExpansionCost;
    if (cost === null || this.progress.coins < cost) return false;
    if (nowMs !== undefined) {
      this.syncHouseProduction(nowMs, 1, undefined);
    }
    this.progress.coins -= cost;
    this.progress.houseExpansionLevel = this.houseExpansionLevel + 1;
    this.store();
    this.emit({ type: 'house' });
    return true;
  }

  get prestigeLevel(): number {
    return Math.max(0, Math.min(PRESTIGE.maxLevel, this.progress.prestigeLevel));
  }

  get prestigeCost(): number | null {
    return prestigeCost(this.prestigeLevel);
  }

  buyPrestige(): boolean {
    const cost = this.prestigeCost;
    if (cost === null || this.progress.coins < cost) return false;
    this.progress.coins -= cost;
    this.progress.prestigeLevel = this.prestigeLevel + 1;
    this.store();
    this.emit({ type: 'settings' });
    return true;
  }

  syncHouseProduction(nowMs: number, efficiencyMultiplier = 1, dayKey?: string): boolean {
    const safeNow = Math.max(0, Math.round(nowMs));
    if (dayKey && this.progress.houseCapDay !== dayKey) {
      this.progress.houseCapDay = dayKey;
      this.progress.houseDailyCoins = 0;
      this.progress.houseDailyShards = 0;
    }
    if (this.progress.house.length === 0) {
      this.progress.houseLastCollectAt = safeNow;
      return false;
    }
    if (this.progress.houseLastCollectAt <= 0 || this.progress.houseLastCollectAt > safeNow) {
      this.progress.houseLastCollectAt = safeNow;
      this.store();
      return false;
    }
    const elapsedMs = safeNow - this.progress.houseLastCollectAt;
    if (elapsedMs < 2000) return false;
    const elapsedHours = Math.min(ECONOMY_WEIGHTS.coins.atticMaxOfflineHours, elapsedMs / 3_600_000);
    const mult = Math.max(0.5, Math.min(3, efficiencyMultiplier));
    const rates = houseProductionRates(this.progress.house);
    const caps = houseDailyCaps(this.progress.house);
    const expansion = 1 + this.houseExpansionLevel * HOUSE_EXPANSION.bonusPerLevel;
    const prestige = 1 + this.prestigeLevel * (PRESTIGE.housePctPerLevel / 100);

    const remainingCoinsCap = Math.max(0, caps.coinsCap - this.progress.houseDailyCoins);
    const remainingShardsCap = Math.max(0, caps.shardsCap - this.progress.houseDailyShards);
    const gainedCoins = Math.min(remainingCoinsCap, rates.coinsPerHour * mult * expansion * prestige * elapsedHours);
    const gainedShards = Math.min(remainingShardsCap, rates.shardsPerHour * mult * expansion * prestige * elapsedHours);

    const nextCoins = Math.min(caps.coinsCap, Math.round((this.progress.houseVaultCoins + gainedCoins) * 1000) / 1000);
    const nextShards = Math.min(caps.shardsCap, Math.round((this.progress.houseVaultShards + gainedShards) * 1000) / 1000);
    const changed = Math.floor(nextCoins) !== Math.floor(this.progress.houseVaultCoins)
      || Math.floor(nextShards) !== Math.floor(this.progress.houseVaultShards);

    this.progress.houseVaultCoins = nextCoins;
    this.progress.houseVaultShards = nextShards;
    this.progress.houseDailyCoins = Math.min(caps.coinsCap, Math.round((this.progress.houseDailyCoins + gainedCoins) * 1000) / 1000);
    this.progress.houseDailyShards = Math.min(caps.shardsCap, Math.round((this.progress.houseDailyShards + gainedShards) * 1000) / 1000);
    this.progress.houseLastCollectAt = safeNow;
    this.store();
    if (changed) this.emit({ type: 'house' });
    return changed;
  }

  collectHouseOutput(
    nowMs: number,
    efficiencyMultiplier = 1,
    dayKey?: string,
    target: 'all' | 'coins' | 'shards' = 'all',
    multiplier = 1,
  ): { coins: number; shards: number } | null {
    this.syncHouseProduction(nowMs, efficiencyMultiplier, dayKey);
    const safeMult = Math.max(1, Math.min(3, Math.round(multiplier)));
    const baseCoins = target === 'shards' ? 0 : Math.floor(this.progress.houseVaultCoins);
    const baseShards = target === 'coins' ? 0 : Math.floor(this.progress.houseVaultShards);
    if (baseCoins <= 0 && baseShards <= 0) return null;
    const coins = baseCoins * safeMult;
    const shards = baseShards * safeMult;
    if (baseCoins > 0) {
      this.progress.houseVaultCoins = Math.round((this.progress.houseVaultCoins - baseCoins) * 1000) / 1000;
      this.progress.coins = Math.min(10_000_000, this.progress.coins + coins);
    }
    if (baseShards > 0) {
      this.progress.houseVaultShards = Math.round((this.progress.houseVaultShards - baseShards) * 1000) / 1000;
      this.progress.gearShards = Math.min(999, this.progress.gearShards + shards);
    }
    this.progress.houseLastCollectAt = Math.max(0, Math.round(nowMs));
    this.store();
    this.emit({ type: 'house' });
    return { coins, shards };
  }

  refreshDailyBox(day: string): boolean {
    if (this.progress.dailyBoxDay === day) return false;
    this.progress.dailyBoxDay = day;
    this.progress.dailyBoxOpened = 0;
    this.store();
    return true;
  }

  get canOpenDailyBox(): boolean {
    // One cleared daily stage is enough for the supply chest; the third clear
    // still pays the separate completion bonus.
    return this.progress.dailyBoxOpened === 0 && this.progress.dailyCleared >= 1;
  }

  openDailyBox(multiplier = 1): { power: number; fragments: number; basePower: number; gainedShards: number; multiplier: number } | null {
    if (!this.canOpenDailyBox) return null;
    const basePower = calculateDailyBoxPower();
    const safeMult = Math.max(1, Math.min(3, Math.round(multiplier)));
    const power = basePower * safeMult;
    const gainedShards = ECONOMY_WEIGHTS.coins.dailyBoxGearShards * safeMult;
    this.progress.dailyBoxOpened = 1;
    this.progress.coins += power;
    this.progress.gearShards = Math.min(999, this.progress.gearShards + gainedShards);
    this.store();
    this.emit({ type: 'box' });
    return { power, fragments: this.progress.gearShards, basePower, gainedShards, multiplier: safeMult };
  }

  refreshDailyChallenge(day: string): boolean {
    const changed = refreshDailyChallenge(this.progress, day);
    if (changed) this.store();
    return changed;
  }

  get townOrderLog(): readonly TownOrderLogEntry[] {
    return this.progress.townOrderLog;
  }

  get townOrderSummary(): TownOrderSummary {
    return summarizeTownOrderLog(this.progress.townOrderLog);
  }

  recordTownOrderLog(entry: TownOrderLogEntry): boolean {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(entry.day)) return false;
    const stage = Math.max(0, Math.min(2, Math.round(entry.stage)));
    const normalized: TownOrderLogEntry = {
      day: entry.day,
      stage,
      requestId: entry.requestId,
      power: Math.max(0, Math.round(entry.power)),
      shards: Math.max(0, Math.round(entry.shards)),
      weather: entry.weather || 'clear',
    };
    const existingIdx = this.progress.townOrderLog.findIndex((item) => item.day === normalized.day && item.stage === stage);
    if (existingIdx >= 0) {
      const prev = this.progress.townOrderLog[existingIdx];
      if (
        prev.requestId === normalized.requestId
        && prev.power === normalized.power
        && prev.shards === normalized.shards
        && prev.weather === normalized.weather
      ) {
        return false;
      }
      this.progress.townOrderLog[existingIdx] = normalized;
    } else {
      this.progress.townOrderLog.push(normalized);
      if (this.progress.townOrderLog.length > 60) {
        this.progress.townOrderLog = this.progress.townOrderLog.slice(-60);
      }
    }
    this.store();
    this.emit({ type: 'settings' });
    return true;
  }

  markDailyClear(
    stage: number,
    dayKey?: string,
    logMeta?: { power?: number; shards?: number; weather?: string },
  ): number {
    const activeDay = dayKey ?? this.progress.dailyDay;
    const clampedStage = Math.max(0, Math.min(2, Math.round(stage)));
    const previousCleared = this.progress.dailyCleared;
    const cleared = Math.max(previousCleared, Math.min(3, clampedStage + 1));
    this.progress.dailyCleared = cleared;
    if (cleared > previousCleared) this.progress.totalDailyStages += 1;
    let bonus = 0;
    const stage3Shards = ECONOMY_WEIGHTS.coins.dailyCompletionGearShards + this.techBuffs.dailyThirdOrderShard;
    if (cleared >= 3 && !this.progress.dailyRewarded) {
      this.progress.dailyRewarded = true;
      bonus = calculateDailyCompletionBonus(this.housePowerBonus);
      this.progress.coins += bonus;
      this.progress.gearShards = Math.min(999, this.progress.gearShards + stage3Shards);

      if (activeDay && this.progress.dailyLastCompletedDay !== activeDay) {
        const gap = this.progress.dailyLastCompletedDay
          ? calendarDayDiff(this.progress.dailyLastCompletedDay, activeDay)
          : null;
        this.progress.dailyStreak = gap === 1
          ? Math.min(3650, this.progress.dailyStreak + 1)
          : 1;
        this.progress.dailyLastCompletedDay = activeDay;
      }
    }

    if (cleared > previousCleared && /^\d{4}-\d{2}-\d{2}$/.test(activeDay)) {
      const req = getDailyTownRequests(activeDay)[clampedStage];
      if (req) {
        this.recordTownOrderLog({
          day: activeDay,
          stage: clampedStage,
          requestId: req.id,
          power: logMeta?.power ?? bonus,
          shards: logMeta?.shards ?? (clampedStage === 2 ? stage3Shards : 0),
          weather: logMeta?.weather ?? 'clear',
        });
      }
    }

    // Weekly attendance = one stamp per calendar day the player clears at
    // least one daily stage. Full three-stage clears still pay the extra chest
    // bonus above, so casual players can stamp without a 3-clear barrier.
    if (activeDay && this.progress.weeklyStampDay !== activeDay) {
      this.progress.weeklyStampDay = activeDay;
      this.progress.weeklyStreak = Math.min(WEEKLY_ATTENDANCE_TARGET, this.progress.weeklyStreak + 1);
      if (this.progress.weeklyStreak >= WEEKLY_MID_MILESTONE_DAY && !this.progress.weeklyMidClaimed) {
        this.progress.weeklyMidClaimed = true;
        this.progress.coins = Math.min(10_000_000, this.progress.coins + ECONOMY_WEIGHTS.coins.weeklyMidMilestonePower);
        this.progress.gearShards = Math.min(999, this.progress.gearShards + ECONOMY_WEIGHTS.coins.weeklyMidMilestoneShards);
      }
    }

    this.store();
    return bonus;
  }

  get canClaimWeeklyMakeup(): boolean {
    return !this.progress.weeklyMakeupUsed
      && this.progress.weeklyStreak > 0
      && this.progress.weeklyStreak < WEEKLY_ATTENDANCE_TARGET;
  }

  claimWeeklyMakeup(): { streak: number } | null {
    if (!this.canClaimWeeklyMakeup) return null;
    this.progress.weeklyMakeupUsed = true;
    this.progress.weeklyStreak = Math.min(WEEKLY_ATTENDANCE_TARGET, this.progress.weeklyStreak + 1);
    if (this.progress.weeklyStreak >= WEEKLY_MID_MILESTONE_DAY && !this.progress.weeklyMidClaimed) {
      this.progress.weeklyMidClaimed = true;
      this.progress.coins = Math.min(10_000_000, this.progress.coins + ECONOMY_WEIGHTS.coins.weeklyMidMilestonePower);
      this.progress.gearShards = Math.min(999, this.progress.gearShards + ECONOMY_WEIGHTS.coins.weeklyMidMilestoneShards);
    }
    this.store();
    return { streak: this.progress.weeklyStreak };
  }

  claimQuest(id: string, weekDay = 7): GoalReward | null {
    const def = FIRST_WEEK_QUESTS.find((entry) => entry.id === id);
    if (!def || (def.unlockDay ?? 1) > weekDay) return null;
    const state = goalState(this.progress, def, this.progress.questClaimed);
    if (!state.complete || state.claimed) return null;
    this.progress.questClaimed.push(def.id);
    this.applyGoalReward(def.reward);
    this.store();
    this.emit({ type: 'settings' });
    return def.reward;
  }

  claimAchievement(id: string): GoalReward | null {
    const def = ACHIEVEMENTS.find((entry) => entry.id === id);
    if (!def) return null;
    const state = goalState(this.progress, def, this.progress.achievementClaimed);
    if (!state.complete || state.claimed) return null;
    this.progress.achievementClaimed.push(def.id);
    this.applyGoalReward(def.reward);
    this.store();
    this.emit({ type: 'settings' });
    return def.reward;
  }

  private ensureWeeklyLoopWeek(dayKey: string): void {
    const week = weekStartKey(dayKey);
    if (week && this.progress.weeklyLoopWeekKey !== week) {
      this.progress.weeklyLoopWeekKey = week;
      this.progress.weeklyLoopStats = { dailyStages: 0, endlessStages: 0, arenaRuns: 0, totalClears: 0 };
      this.progress.weeklyLoopClaimed = [];
    }
  }

  recordWeeklyWin(kind: 'campaign' | 'daily' | 'endless' | 'arena', dayKey: string): void {
    if (dayKey) this.ensureWeeklyLoopWeek(dayKey);
    this.progress.weeklyLoopStats.totalClears = Math.min(9999, this.progress.weeklyLoopStats.totalClears + 1);
    if (kind === 'daily') {
      this.progress.weeklyLoopStats.dailyStages = Math.min(9999, this.progress.weeklyLoopStats.dailyStages + 1);
    } else if (kind === 'endless') {
      this.progress.weeklyLoopStats.endlessStages = Math.min(9999, this.progress.weeklyLoopStats.endlessStages + 1);
    } else if (kind === 'arena') {
      this.progress.weeklyLoopStats.arenaRuns = Math.min(9999, this.progress.weeklyLoopStats.arenaRuns + 1);
    }
    this.store();
  }

  claimWeeklyGoal(id: string, dayKey?: string): GoalReward | null {
    if (dayKey) this.ensureWeeklyLoopWeek(dayKey);
    const def = WEEKLY_LOOP_GOALS.find((entry) => entry.id === id);
    if (!def) return null;
    const state = weeklyGoalState(this.progress, def);
    if (!state.complete || state.claimed) return null;
    this.progress.weeklyLoopClaimed.push(def.id);
    this.applyGoalReward(def.reward);
    this.store();
    this.emit({ type: 'settings' });
    return def.reward;
  }

  private applyGoalReward(reward: GoalReward): void {
    this.progress.coins = Math.min(10_000_000, this.progress.coins + reward.power);
    if (reward.shards) this.progress.gearShards = Math.min(999, this.progress.gearShards + reward.shards);
    if (reward.tool) this.progress.tools[reward.tool] = Math.min(999, this.progress.tools[reward.tool] + 1);
  }

  get canClaimWeeklyReward(): boolean {
    return this.progress.weeklyStreak >= WEEKLY_ATTENDANCE_TARGET && !this.progress.weeklyRewardClaimed;
  }

  claimWeeklyReward(): {
    power: number;
    shards: number;
    unlockedOutfitId: string | null;
    bonusTool: ToolKind | null;
  } | null {
    if (!this.canClaimWeeklyReward) return null;
    this.progress.weeklyRewardClaimed = true;
    const outfitKey = 'outfit:engineer';
    const firstUnlock = !this.progress.unlockedItems.includes(outfitKey);
    const power = firstUnlock ? ECONOMY_WEIGHTS.coins.weeklyGrandPower : ECONOMY_WEIGHTS.coins.weeklyRepeatBonusPower;
    const shards = firstUnlock ? ECONOMY_WEIGHTS.coins.weeklyGrandShards : ECONOMY_WEIGHTS.coins.weeklyRepeatBonusShards;
    this.progress.coins = Math.min(10_000_000, this.progress.coins + power);
    this.progress.gearShards = Math.min(999, this.progress.gearShards + shards);

    let unlockedOutfitId: string | null = null;
    let bonusTool: ToolKind | null = null;
    if (firstUnlock) {
      this.progress.unlockedItems.push(outfitKey);
      this.progress.catOutfit = 'engineer';
      unlockedOutfitId = 'engineer';
    } else {
      const pool: ToolKind[] = ['drill', 'patch', 'wrench'];
      const picked = pool.reduce((best, cur) =>
        this.progress.tools[cur] < this.progress.tools[best] ? cur : best, pool[0]);
      this.progress.tools[picked] = Math.min(999, this.progress.tools[picked] + 1);
      bonusTool = picked;
    }
    this.store();
    this.emit({ type: 'box' });
    this.emit({ type: 'settings' });
    return { power, shards, unlockedOutfitId, bonusTool };
  }

  recordEndless(streak: number): void {
    if (streak <= this.progress.bestEndless) return;
    this.progress.bestEndless = streak;
    this.store();
  }

  /** Record today's official Arena result once per calendar day and keep today's top 3 fastest runs for comparison. */
  recordArenaOfficialResult(
    dayKey: string,
    seconds: number,
    moves: number,
    par: number,
  ): {
    recordedOfficial: boolean;
    isNewDay: boolean;
    isNewRecord: boolean;
    recordDeltaSeconds: number;
    rewardType: 'first' | 'record' | 'cap' | 'none';
    recordRewardsUsed: number;
    recordRewardsCap: number;
  } {
    const cap = ECONOMY_WEIGHTS.power.arenaRecordDailyCap;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dayKey)) {
      return {
        recordedOfficial: false,
        isNewDay: false,
        isNewRecord: false,
        recordDeltaSeconds: 0,
        rewardType: 'none',
        recordRewardsUsed: 0,
        recordRewardsCap: cap,
      };
    }
    const clampedSeconds = Math.max(0.1, Math.min(60, Math.round(seconds * 10) / 10));
    const safeMoves = Math.max(0, Math.round(moves));
    const safePar = Math.max(1, Math.round(par));
    const isFirstOfficial = !(this.progress.arenaDay === dayKey && this.progress.arenaBestSeconds !== null);
    const sameDayRecords = (this.progress.arenaTopRecords ?? [])
      .filter((entry) => entry.day === dayKey);
    const prevFastest = sameDayRecords.length > 0
      ? Math.min(...sameDayRecords.map((entry) => entry.seconds))
      : (this.progress.arenaDay === dayKey ? this.progress.arenaBestSeconds : null);

    if (isFirstOfficial) {
      this.progress.arenaDay = dayKey;
      this.progress.arenaBestSeconds = clampedSeconds;
      this.progress.arenaBestMoves = safeMoves;
      this.progress.arenaBestPar = safePar;
      this.progress.arenaRecordRewardCount = 0;
    }

    const isNewRecord = !isFirstOfficial && prevFastest !== null && clampedSeconds < prevFastest;
    const recordDeltaSeconds = isNewRecord && prevFastest !== null
      ? Math.round((prevFastest - clampedSeconds) * 10) / 10
      : 0;

    let rewardType: 'first' | 'record' | 'cap' | 'none' = 'none';
    if (isFirstOfficial) {
      rewardType = 'first';
    } else if (isNewRecord) {
      const used = Math.max(0, this.progress.arenaRecordRewardCount ?? 0);
      if (used < cap) {
        this.progress.arenaRecordRewardCount = used + 1;
        rewardType = 'record';
      } else {
        rewardType = 'cap';
      }
    }

    const nextEntry: ArenaRecordEntry = {
      day: dayKey,
      seconds: clampedSeconds,
      moves: safeMoves,
      par: safePar,
      official: isFirstOfficial,
    };
    this.progress.arenaTopRecords = [...sameDayRecords, nextEntry]
      .sort((a, b) => (a.seconds !== b.seconds ? a.seconds - b.seconds : a.moves - b.moves))
      .slice(0, 3);

    this.store();
    this.emit({ type: 'settings' });
    return {
      recordedOfficial: isFirstOfficial,
      isNewDay: isFirstOfficial,
      isNewRecord,
      recordDeltaSeconds,
      rewardType,
      recordRewardsUsed: Math.min(cap, this.progress.arenaRecordRewardCount ?? 0),
      recordRewardsCap: cap,
    };
  }

  recordFriendChallenge(entry: FriendChallengeRecord): void {
    const existing = (this.progress.friendChallenges ?? []).filter((item) => item.id !== entry.id);
    this.progress.friendChallenges = [entry, ...existing]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 12);
    this.store();
    this.emit({ type: 'settings' });
  }

  shuffle(): boolean {
    if (!this.active) return false;
    const cells = this.level.tiles
      .map((tile, index) => canRotateTile(tile) ? index : -1)
      .filter((index) => index >= 0);
    if (!cells.length) return false;
    for (let attempt = 0; attempt < 16; attempt++) {
      const next = [...this.rotations];
      const groupDeltas = new Map<number, number>();
      for (const index of cells) {
        const group = this.level.tiles[index].linkGroup;
        if (group) {
          if (!groupDeltas.has(group)) groupDeltas.set(group, Math.floor(Math.random() * 4));
          const dir = this.level.tiles[index].linkDir === -1 ? 3 : 1;
          next[index] = (next[index] + groupDeltas.get(group)! * dir) % 4;
        } else {
          next[index] = Math.floor(Math.random() * 4);
        }
      }
      if (evaluate(this.level, next).solved) continue;
      this.rotations = next;
      this.hint = null;
      this.hintBusy = false;
      this.revision++;
      this.reconcile({ type: 'shuffle' });
      return true;
    }
    return false;
  }

  setMuted(muted: boolean): void {
    this.progress.muted = muted;
    this.store();
    this.emit({ type: 'settings' });
  }

  setReducedMotion(reduced: boolean): void {
    this.progress.reducedMotion = reduced;
    this.store();
    this.emit({ type: 'settings' });
  }

  setSkin(id: string): boolean {
    const skin = SKINS.find((skin) => skin.id === id);
    if (!skin || !isSkinUnlocked(this.progress, skin)) return false;
    this.progress.skin = id;
    this.store();
    this.emit({ type: 'settings' });
    return true;
  }

  buyOrEquipSkin(id: string): boolean {
    const skin = SKINS.find((entry) => entry.id === id);
    if (!skin) return false;
    if (!isSkinUnlocked(this.progress, skin)) {
      if (this.progress.coins < skin.costCoins) return false;
      this.progress.coins -= skin.costCoins;
      this.progress.unlockedItems.push(`skin:${skin.id}`);
    }
    this.progress.skin = skin.id;
    this.store();
    this.emit({ type: 'settings' });
    return true;
  }

  setWeatherPreset(preset: WeatherPreset): void {
    if (!isWeatherPreset(preset) || this.progress.weatherPreset === preset) return;
    this.progress.weatherPreset = preset;
    this.store();
    this.emit({ type: 'settings' });
  }

  buyOrEquipAccessory(id: string): boolean {
    const item = CAT_ACCESSORIES.find((a) => a.id === id);
    if (!item) return false;
    const key = `acc:${item.id}`;
    if (!isItemUnlocked(this.progress, key, item.costCoins)) {
      if (this.progress.coins < item.costCoins) return false;
      this.progress.coins -= item.costCoins;
      this.progress.unlockedItems.push(key);
    }
    this.progress.catAccessory = item.id;
    this.store();
    this.emit({ type: 'settings' });
    return true;
  }

  buyOrEquipOutfit(id: string): boolean {
    const item = CAT_OUTFITS.find((o) => o.id === id);
    if (!item) return false;
    const key = `outfit:${item.id}`;
    if (!isItemUnlocked(this.progress, key, item.costCoins, item.exclusive)) {
      if (item.exclusive || this.progress.coins < item.costCoins) return false;
      this.progress.coins -= item.costCoins;
      this.progress.unlockedItems.push(key);
    }
    this.progress.catOutfit = item.id;
    this.store();
    this.emit({ type: 'settings' });
    return true;
  }

  addGearShards(count: number): void {
    const amount = Math.max(0, Math.round(count));
    if (!amount) return;
    this.progress.gearShards = Math.min(999, this.progress.gearShards + amount);
    this.store();
    this.emit({ type: 'settings' });
  }

  getLockedSmelterRecipes(): SmelterRecipe[] {
    return SMELTER_RECIPES.filter((r) => !this.progress.unlockedItems.includes(r.key));
  }

  forgeFromSmelter(recipeKey?: string): {
    kind: 'accessory' | 'outfit' | 'supply';
    itemId: string;
    key: string;
    shardCost: number;
    bonusCoins: number;
    bonusTool: ToolKind | null;
  } | null {
    const locked = this.getLockedSmelterRecipes();
    if (locked.length > 0 && recipeKey !== 'supply') {
      const target = recipeKey
        ? locked.find((r) => r.key === recipeKey)
        : locked[0];
      if (!target || this.progress.gearShards < target.shardCost) return null;
      this.progress.gearShards -= target.shardCost;
      this.progress.unlockedItems.push(target.key);
      if (target.kind === 'outfit') {
        this.progress.catOutfit = target.itemId;
      } else {
        this.progress.catAccessory = target.itemId;
      }
      this.store();
      this.emit({ type: 'settings' });
      return {
        kind: target.kind,
        itemId: target.itemId,
        key: target.key,
        shardCost: target.shardCost,
        bonusCoins: 0,
        bonusTool: null,
      };
    }

    if (locked.length === 0) {
      if (this.progress.gearShards < SMELTER_FALLBACK_SHARD_COST) return null;
      this.progress.gearShards -= SMELTER_FALLBACK_SHARD_COST;
      const bonusCoins = ECONOMY_WEIGHTS.coins.smelterFallbackCoins;
      this.progress.coins = Math.min(10_000_000, this.progress.coins + bonusCoins);
      const pool: ToolKind[] = ['drill', 'patch', 'wrench'];
      const picked = pool.reduce((best, cur) =>
        this.progress.tools[cur] < this.progress.tools[best] ? cur : best, pool[0]);
      this.progress.tools[picked] = Math.min(999, this.progress.tools[picked] + 1);
      this.store();
      this.emit({ type: 'settings' });
      return {
        kind: 'supply',
        itemId: 'supply',
        key: 'supply',
        shardCost: SMELTER_FALLBACK_SHARD_COST,
        bonusCoins,
        bonusTool: picked,
      };
    }

    return null;
  }

  buyOrEquipPose(target: 'victory' | 'fail', id: CatPoseId): boolean {
    const item = CAT_POSES.find((p) => p.id === id);
    if (!item) return false;
    const key = `pose:${item.id}`;
    if (!isItemUnlocked(this.progress, key, item.costCoins)) {
      if (this.progress.coins < item.costCoins) return false;
      this.progress.coins -= item.costCoins;
      this.progress.unlockedItems.push(key);
    }
    if (target === 'victory') this.progress.catVictoryPose = item.id;
    else this.progress.catFailPose = item.id;
    this.store();
    this.emit({ type: 'settings' });
    return true;
  }

  canUseTool(tool: ToolKind, cell: number): boolean {
    if (!this.active || this.toolsUsedThisLevel >= this.maxToolsPerLevel) return false;
    const tile = this.level.tiles[cell];
    if (!tile || this.progress.tools[tool] <= 0) return false;
    if (tool === 'drill') return tile.kind === 'rock' || tile.kind === 'obstacle';
    if (tool === 'patch') return tile.kind === 'pit';
    if (tool === 'wrench') return Boolean(tile.locked || (tile.linkGroup ?? 0) > 0);
    return false;
  }

  useTool(tool: ToolKind, cell: number): boolean {
    if (!this.canUseTool(tool, cell)) return false;
    const tile = this.level.tiles[cell];
    this.progress.tools[tool] -= 1;
    this.toolsUsedThisLevel += 1;
    this.progress.totalToolsUsed += 1;
    if (tool === 'drill' || tool === 'patch') {
      this.level.tiles[cell] = { kind: 'cross', initial: 0, solution: 0, required: false };
      this.rotations[cell] = 0;
    } else if (tool === 'wrench') {
      tile.locked = false;
      tile.linkGroup = undefined;
      tile.linkDir = undefined;
    }
    this.revision++;
    this.hint = null;
    this.hintBusy = false;
    this.reconcile({ type: 'tool', cell, toolUsed: tool });
    return true;
  }

  buyTool(tool: ToolKind): boolean {
    const item = TOOLS.find((t) => t.id === tool);
    if (!item || this.progress.coins < item.costCoins || this.progress.tools[tool] >= 999) return false;
    this.progress.coins -= item.costCoins;
    this.progress.tools[tool] += 1;
    this.store();
    this.emit({ type: 'settings' });
    return true;
  }

  addTool(tool: ToolKind, count = 1): void {
    const amount = Math.max(0, Math.round(count));
    if (!amount) return;
    this.progress.tools[tool] = Math.min(999, this.progress.tools[tool] + amount);
    this.store();
    this.emit({ type: 'settings' });
  }
}
