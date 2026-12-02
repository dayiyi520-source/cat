import { isLanguage } from './i18n';
import type { Language } from './i18n';
import { LEVELS } from './campaign';
import { canRotateTile, evaluate, linkedCells, score, tileMask } from './rules';
import type { Circuit, Level, ToolKind } from './rules';
import { CAT_ACCESSORIES, CAT_POSES, isItemUnlocked, refreshDaily, refreshDailyChallenge, SKINS, TOOLS, totalStars } from './save';
import type { CatPoseId, HistoryEntry, Progress } from './save';
import type { Hint } from './hint';
import { HOUSE_ITEMS, housePowerBonus } from './house';

export type Overlay = 'result' | 'fail' | 'settings' | 'skins' | 'modes' | 'help' | 'house' | null;
export type RunKind = 'daily' | 'endless';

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
  type: 'load' | 'rotate' | 'undo' | 'restart' | 'hint' | 'shuffle' | 'screen' | 'settings' | 'tool' | 'win' | 'lose' | 'box' | 'house';
  cell?: number;
  cells?: number[];
  newlyLit?: number[];
  toolUsed?: ToolKind;
}

export class GameSession {
  levelIndex = 0;
  rotations: number[] = [];
  moves = 0;
  usedHint = false;
  history: HistoryEntry[] = [];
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
        this.history = resume.history.filter((entry) => canRotateTile(this.level.tiles[entry.cell]));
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

  get running(): boolean { return this.run !== null; }

  get mode(): 'campaign' | RunKind { return this.run?.kind ?? 'campaign'; }

  get stepLimit(): number | null { return this.run?.steps ?? null; }

  get limitReached(): boolean { return this.run?.steps !== null && this.run?.steps !== undefined && this.moves >= this.run.steps; }
  get active(): boolean { return this.screen === 'game' && this.overlay === null && this.phase === 'playing'; }

  subscribe(listener: (change: Change) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(change: Change): void {
    for (const listener of this.listeners) listener(change);
  }

  private store(): void {
    if (this.transient) return;
    if (this.run) { this.progress.resume = null; this.persist(this.progress); return; }
    this.progress.resume = this.phase === 'playing' ? {
      level: this.levelIndex, rotations: [...this.rotations], moves: this.moves,
      usedHint: this.usedHint, history: this.history.slice(-1000),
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
    this.history = [];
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

  startRun(kind: RunKind, level: Level, limits: Partial<RunLimits> = {}, total = 0): void {
    this.run = {
      kind, stage: 0, streak: 0, best: 0, total,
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

  private enterStage(): void {
    this.resetWorking();
    const level = this.level;
    this.rotations = level.tiles.map((tile) => tile.initial);
    this.moves = 0;
    this.usedHint = false;
    this.history = [];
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
    const entry: HistoryEntry = { cell, before: this.rotations[cell] };
    if (cells.length > 1) {
      entry.cells = cells;
      entry.befores = cells.map((c) => this.rotations[c]);
    }
    this.history.push(entry);
    for (const c of cells) this.rotations[c] = (this.rotations[c] + 1) % 4;
    this.moves++;
    this.revision++;
    this.hint = null;
    this.hintBusy = false;
    this.reconcile({ type: 'rotate', cell, cells });
    if (this.run && this.phase === 'playing' && this.run.steps !== null && this.moves >= this.run.steps) this.fail('steps');
    return true;
  }

  undo(): boolean {
    if (!this.active || !this.history.length) return false;
    const previous = this.history.pop()!;
    const cells = previous.cells ?? [previous.cell];
    if (previous.cells && previous.befores) {
      previous.cells.forEach((c, idx) => { this.rotations[c] = previous.befores![idx]; });
    } else {
      this.rotations[previous.cell] = previous.before;
    }
    this.revision++;
    this.hint = null;
    this.hintBusy = false;
    this.reconcile({ type: 'undo', cell: previous.cell, cells });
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
    this.circuit = evaluate(this.level, this.rotations);
    change.newlyLit = [...this.circuit.lit].filter((goal) => !previous.has(goal));
    if (this.circuit.solved && this.phase !== 'won') {
      this.phase = 'won';
      this.earned = score(this.moves, this.level.reference, this.usedHint);
      if (this.run) {
        this.run.streak += 1;
        this.run.best = Math.max(this.run.best, this.run.streak);
        this.emit(change);
        this.emit({ type: 'win', newlyLit: change.newlyLit });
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
    if (!canRotateTile(this.level.tiles[hint.cell]) || this.circuit.lit.has(hint.bulb)
      || !evaluate(this.level, hint.solution).solved
      || tileMask(this.level.tiles[hint.cell], this.rotations[hint.cell]) === tileMask(this.level.tiles[hint.cell], hint.solution[hint.cell])) return false;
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

  takeHint(): boolean {
    if (this.progress.dailyHints > 0) {
      this.progress.dailyHints -= 1;
      this.store();
      return true;
    }
    if (this.progress.hintCredits > 0) {
      this.progress.hintCredits -= 1;
      this.store();
      return true;
    }
    return false;
  }

  addHintCredit(): void {
    this.progress.hintCredits = Math.min(999, this.progress.hintCredits + 1);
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

  buyHouseItem(id: string): boolean {
    const item = HOUSE_ITEMS.find((entry) => entry.id === id);
    if (!item || this.progress.house.includes(id)) return false;
    if (this.progress.coins < item.cost) return false;
    this.progress.coins -= item.cost;
    this.progress.house.push(id);
    this.store();
    this.emit({ type: 'house' });
    return true;
  }

  refreshDailyBox(day: string): boolean {
    if (this.progress.dailyBoxDay === day) return false;
    this.progress.dailyBoxDay = day;
    this.progress.dailyBoxOpened = 0;
    this.store();
    return true;
  }

  get canOpenDailyBox(): boolean {
    return this.progress.dailyBoxOpened === 0;
  }

  openDailyBox(): { power: number; fragments: number } | null {
    if (!this.canOpenDailyBox) return null;
    const power = 30 + Math.floor(Math.random() * 21);
    this.progress.dailyBoxOpened = 1;
    this.progress.coins += power;
    this.progress.hintFragments = Math.min(9, this.progress.hintFragments + 1);
    if (this.progress.hintFragments >= 3) {
      this.progress.hintFragments -= 3;
      this.progress.hintCredits += 1;
    }
    this.store();
    this.emit({ type: 'box' });
    return { power, fragments: this.progress.hintFragments };
  }

  refreshDailyChallenge(day: string): boolean {
    const changed = refreshDailyChallenge(this.progress, day);
    if (changed) this.store();
    return changed;
  }

  markDailyClear(stage: number): number {
    const cleared = Math.max(this.progress.dailyCleared, Math.min(3, stage + 1));
    this.progress.dailyCleared = cleared;
    let bonus = 0;
    if (cleared >= 3 && !this.progress.dailyRewarded) {
      this.progress.dailyRewarded = true;
      bonus = 20 + this.housePowerBonus;
    }
    this.store();
    return bonus;
  }

  recordEndless(streak: number): void {
    if (streak <= this.progress.bestEndless) return;
    this.progress.bestEndless = streak;
    this.store();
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
          next[index] = (next[index] + groupDeltas.get(group)!) % 4;
        } else {
          next[index] = Math.floor(Math.random() * 4);
        }
      }
      if (evaluate(this.level, next).solved) continue;
      this.rotations = next;
      this.history = [];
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

  setLanguage(language: Language): void {
    if (!isLanguage(language) || this.progress.language === language) return;
    this.progress.language = language;
    this.store();
    this.emit({ type: 'settings' });
  }

  setSkin(id: string): boolean {
    const skin = SKINS.find((skin) => skin.id === id);
    if (!skin || totalStars(this.progress) < skin.cost) return false;
    this.progress.skin = id;
    this.store();
    this.emit({ type: 'settings' });
    return true;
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
    if (!this.active) return false;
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
    if (tool === 'drill' || tool === 'patch') {
      this.level.tiles[cell] = { kind: 'cross', initial: 0, solution: 0, required: false };
      this.rotations[cell] = 0;
      this.history = [];
    } else if (tool === 'wrench') {
      tile.locked = false;
      tile.linkGroup = undefined;
    }
    this.moves++;
    this.revision++;
    this.hint = null;
    this.hintBusy = false;
    this.reconcile({ type: 'tool', cell, toolUsed: tool });
    if (this.run && this.phase === 'playing' && this.run.steps !== null && this.moves >= this.run.steps) this.fail('steps');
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
}
