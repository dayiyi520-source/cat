import { _decorator, Color, Component, Graphics, Label, Layers, Node, profiler, Sprite, tween, UIOpacity, UITransform, Vec3, view } from 'cc';
import { DEBUG } from 'cc/env';
import { Art, loadBundle, loadKey, regionKeyOf, SHARED_KEYS } from './Art';
import { BoardView } from './BoardView';
import { createSave } from './platform/SaveWx';
import { GameAudio } from './platform/AudioWx';
import { GameSession } from './core/session';
import { LEVELS } from './core/campaign';
import { REGIONS } from './core/levels';
import { HOUSE_ITEMS } from './core/house';
import { generateLevel } from './core/generate';
import type { Level, ToolKind } from './core/rules';
import { levelName, REGION_NAMES, text } from './core/i18n';
import type { Change } from './core/session';
import { SKINS, totalStars } from './core/save';
import { readInsets } from './platform/Screen';
import { createAdService } from './platform/AdsWx';
import { publishEndlessBest } from './platform/RankWx';
import { createTracker } from './platform/AnalyticsWx';
import type { AdReason } from './platform/AdsWx';
import type { Insets } from './platform/Screen';

const { ccclass } = _decorator;

const INK = new Color(244, 247, 251, 255);
const MUTED = new Color(166, 190, 214, 255);
const GOLD = new Color(255, 214, 99, 255);
const PANEL = new Color(20, 40, 60, 235);

function uiNode(name: string, parent: Node): Node {
  const node = new Node(name);
  node.layer = Layers.Enum.UI_2D;
  parent.addChild(node);
  node.addComponent(UITransform);
  return node;
}

@ccclass('GameRoot')
export class GameRoot extends Component {
  private session!: GameSession;
  private art!: Art;
  private board!: BoardView;
  private audio = new GameAudio();
  private width = 750;
  private height = 1334;

  private title!: Label;
  private subtitle!: Label;
  private starBank!: Label;
  private movesLabel!: Label;
  private litLabel!: Label;
  private stars: Sprite[] = [];
  private undoButton!: Node;
  private hintButton!: Node;
  private resultLayer!: Node;
  private levelsLayer!: Node;
  private resultStars: Sprite[] = [];
  private resultMoves!: Label;
  private resultTitle!: Label;
  private backdrop!: Sprite;
  private loadingLayer!: Node;
  private loadingBar!: Graphics;
  private loadingPercent!: Label;
  private insets: Insets = { top: 0, bottom: 0 };
  private boardSize = 0;
  private boardCenter = 0;
  private regionToken = 0;
  private lastRegion = -1;
  private ads = createAdService();
  private settingsLayer!: Node;
  private soundRow!: Label;
  private motionRow!: Label;
  private languageRow!: Label;
  private skinRows: { node: Node; label: Label }[] = [];
  private coinsLabel!: Label;
  private doubleButton: Node | null = null;
  private coinsEarned = 0;
  private doubleClaimed = false;
  private firstClear = true;
  private toastLabel: Label | null = null;
  private modeLayer!: Node;
  private modeCaptions: Label[] = [];
  private regionTabs: Node[] = [];
  private selectedRegion = 0;
  private failLayer!: Node;
  private runLayer!: Node;
  private runTitle!: Label;
  private runInfo!: Label;
  private failTitle!: Label;
  private failInfo!: Label;
  private runBar!: Label;
  private runCoins: Label | null = null;
  private lastClock = -1;
  private tracker = createTracker();
  private levelStartedAt = 0;
  private lastScreen = 'game';
  private runNext: Node | null = null;
  private endlessSeed = 0;
  private dailySeed = 0;
  private modifier = '';
  private stageTotal = 0;
  private starRow!: Node;
  private homeLayer!: Node;
  private houseLayer!: Node;
  private houseCards: { node: Node; label: Label; id: string }[] = [];
  private chestBadge!: Node;
  private gameLayer!: Node;
  private homeStats!: Label;
  private homeCtaLabel!: Label;
  private homeSoundLabel!: Label;
  private helpLayer!: Node;
  private armedTool: ToolKind | null = null;
  private toolLabels: Record<ToolKind, Label | null> = { drill: null, patch: null, wrench: null };

  async start(): Promise<void> {
    if (!DEBUG) profiler.hideStats();
    const size = view.getVisibleSize();
    this.width = size.width;
    this.height = size.height;
    this.insets = readInsets();

    const save = createSave();
    save.progress.language = 'zh';
    this.session = new GameSession(save.progress, save.persist);
    this.session.refreshDailyHints(this.today());
    this.session.refreshDailyChallenge(this.today());
    this.session.openHome();
    this.tracker.track('app_open', { lang: this.session.progress.language, coins: this.session.progress.coins });
    this.audio.setMuted(this.session.progress.muted);
    this.firstClear = this.session.progress.stars[this.session.levelIndex] === 0;

    this.buildLoading();
    this.art = await Art.preload(SHARED_KEYS, (ratio) => this.drawLoading(ratio));
    this.build();
    this.loadingLayer.setSiblingIndex(this.node.children.length - 1);
    this.session.subscribe((change) => this.changed(change));
    this.syncScreens();
    this.loadingLayer.destroy();
    this.trackLevelStart();
    // Debug handle used by the headless smoke test (tools/cocos-smoke.mjs).
    if (DEBUG) (globalThis as unknown as Record<string, unknown>).__dsh = this;
  }

  private buildLoading(): void {
    const layer = uiNode('Loading', this.node);
    const g = layer.addComponent(Graphics);
    g.fillColor = new Color(10, 24, 38, 255);
    g.rect(-this.width / 2, -this.height / 2, this.width, this.height);
    g.fill();
    this.makeLabel('LoadingTitle', layer, this.t('gameTitle'), 46, INK).node.setPosition(0, 96);
    this.makeLabel('LoadingSub', layer, this.t('loading'), 26, MUTED).node.setPosition(0, 36);
    const bar = uiNode('LoadingBar', layer);
    bar.setPosition(0, -40);
    this.loadingBar = bar.addComponent(Graphics);
    this.loadingPercent = this.makeLabel('LoadingPercent', layer, '0%', 24, MUTED);
    this.loadingPercent.node.setPosition(0, -92);
    this.loadingLayer = layer;
    this.drawLoading(0);
  }

  private drawLoading(ratio: number): void {
    const clamped = Math.max(0, Math.min(1, ratio));
    const width = Math.min(460, this.width - 160);
    const g = this.loadingBar;
    g.clear();
    g.fillColor = new Color(255, 255, 255, 38);
    g.roundRect(-width / 2, -12, width, 24, 12);
    g.fill();
    if (clamped > 0) {
      g.fillColor = GOLD;
      g.roundRect(-width / 2, -12, Math.max(24, width * clamped), 24, 12);
      g.fill();
    }
    if (this.loadingPercent) this.loadingPercent.string = `${Math.round(clamped * 100)}%`;
  }

  private async applyRegion(): Promise<void> {
    const region = REGIONS[this.session.level.region];
    const token = ++this.regionToken;
    try {
      await loadBundle(regionKeyOf(region.key));
      await loadKey(`background-${region.key}`);
      if (token !== this.regionToken) return;
      this.backdrop.spriteFrame = this.art.frame(`background-${region.key}`);
      this.backdrop.color = new Color(255, 255, 255, 255);
      const next = REGIONS[(this.session.level.region + 1) % REGIONS.length];
      void loadBundle(regionKeyOf(next.key)).catch(() => undefined);
    } catch (error) {
      console.warn(`[art] region ${region.key} failed`, error);
    }
  }

  update(dt: number): void {
    if (this.board) this.board.tick(dt);
    const session = this.session as GameSession | undefined;
    if (!session || !session.running || session.phase !== 'playing') return;
    session.tick(dt);
    if (session.timeLeft === null) return;
    const clock = Math.ceil(session.timeLeft);
    if (clock !== this.lastClock) {
      this.lastClock = clock;
      this.render();
    }
  }

  private themeOf(): string {
    if (this.session.running && this.session.run?.kind === 'endless') {
      const cycle = ['station', 'square', 'street', 'campus', 'storm', 'dawn'];
      return cycle[Math.floor(this.session.run.stage / 10) % cycle.length];
    }
    const keys = ['street', 'campus', 'station', 'square'] as const;
    return keys[this.session.level.region] ?? 'street';
  }

  private themeName(): string {
    const map: Record<string, Parameters<typeof text>[1]> = {
      street: 'themeDusk', campus: 'themeMorning', station: 'themeRain',
      square: 'themeFestival', storm: 'themeStorm', dawn: 'themeDawn',
    };
    return this.t(map[this.themeOf()] ?? 'themeDusk');
  }

  private themeTint(): Color {
    const tints: Record<string, Color> = {
      street: new Color(255, 226, 190, 255),
      campus: new Color(214, 236, 255, 255),
      station: new Color(150, 168, 214, 255),
      square: new Color(196, 176, 245, 255),
      storm: new Color(126, 146, 196, 255),
      dawn: new Color(255, 238, 206, 255),
    };
    return tints[this.themeOf()] ?? new Color(255, 255, 255, 255);
  }

  private showCombo(count: number): void {
    if (count < 2) return;
    const label = this.makeLabel(`Combo${this.session.revision}`, this.gameLayer, `⚡ 超导连击 ×${count}`, 46, new Color(255, 246, 190, 255));
    label.node.setPosition(0, this.boardCenter);
    const opacity = label.node.addComponent(UIOpacity);
    label.node.setScale(0.6, 0.6, 1);
    tween(label.node)
      .to(0.12, { scale: new Vec3(1.12, 1.12, 1) }, { easing: 'backOut' })
      .to(0.1, { scale: new Vec3(1, 1, 1) })
      .delay(0.75)
      .call(() => label.node.destroy())
      .start();
    tween(opacity).delay(0.75).to(0.25, { opacity: 0 }).start();
    if (!this.session.progress.reducedMotion) {
      const origin = this.gameLayer.position.clone();
      tween(this.gameLayer)
        .to(0.04, { position: new Vec3(origin.x + 5, origin.y - 3, 0) })
        .to(0.04, { position: new Vec3(origin.x - 4, origin.y + 3, 0) })
        .to(0.05, { position: origin })
        .start();
    }
  }

  private get lang() { return this.session.progress.language; }
  private t(key: Parameters<typeof text>[1], values?: Record<string, string | number>): string {
    return text(this.lang, key, values);
  }

  private build(): void {
    const root = this.node;
    const halfW = this.width / 2;
    const halfH = this.height / 2;

    this.background(root);

    const header = halfH - this.insets.top;
    const toolbarY = -halfH + this.insets.bottom + 96;
    const toolStripY = toolbarY + 96;
    const statusY = toolStripY + 68;
    const boardTop = header - 120;
    const boardBottom = statusY + 90;
    this.boardSize = Math.max(240, Math.min(700, halfW * 2 - 56, boardTop - boardBottom));
    this.boardCenter = (boardTop + boardBottom) / 2;

    const gameLayer = uiNode('GameLayer', root);
    this.gameLayer = gameLayer;

    // Header: left coins+stars, right Home icon only
    this.starBank = this.makeLabel('Stars', gameLayer, '', 26, GOLD);
    this.starBank.node.setPosition(-halfW + 150, header - 42);
    const homeBtn = this.makeButton('HomeButton', gameLayer, 'action-blue', this.t('home'), 120, 62, () => {
      this.armedTool = null;
      if (this.session.running) this.session.endRun(true);
      else this.session.openHome();
    }, 0, 22, INK);
    homeBtn.setPosition(halfW - 84, header - 42);

    this.title = this.makeLabel('Title', gameLayer, this.t('gameTitle'), 40, INK);
    this.title.node.setPosition(0, header - 86);
    this.subtitle = this.makeLabel('Subtitle', gameLayer, '', 24, MUTED);
    this.subtitle.node.setPosition(0, header - 124);

    const boardNode = uiNode('BoardHost', gameLayer);
    boardNode.setPosition(0, this.boardCenter);
    this.board = new BoardView(this.session, this.art, boardNode);
    this.board.build(this.boardSize);
    this.board.onTileTap = (index: number) => {
      if (!this.armedTool) return false;
      if (this.session.useTool(this.armedTool, index)) {
        this.armedTool = null;
        this.audio.unlock();
        this.audio.rotate();
        this.render();
      } else {
        this.toast(this.t('selectToolTarget'));
      }
      return true;
    };
    this.board.onRotate = () => { this.audio.unlock(); this.audio.rotate(); this.render(); };
    this.board.onDenied = () => { this.audio.unlock(); };

    // Tactical Tool Strip
    const toolDefs: { id: ToolKind; label: string }[] = [
      { id: 'drill', label: this.t('toolDrill') },
      { id: 'patch', label: this.t('toolPatch') },
      { id: 'wrench', label: this.t('toolWrench') },
    ];
    toolDefs.forEach((td, idx) => {
      const btn = this.makeButton(`Tool_${td.id}`, gameLayer, 'action-blue', '', 200, 56, () => {
        if (this.session.progress.tools[td.id] <= 0) {
          this.armedTool = null;
          this.toast(this.t('noToolLeft', { tool: td.label }));
          return;
        }
        this.armedTool = this.armedTool === td.id ? null : td.id;
        if (this.armedTool) this.toast(this.t(td.id === 'drill' ? 'toolDrillTip' : td.id === 'patch' ? 'toolPatchTip' : 'toolWrenchTip'));
        this.render();
      }, 0, 22, INK);
      btn.setPosition((idx - 1) * 214, toolStripY);
      this.toolLabels[td.id] = btn.getChildByName(`Tool_${td.id}Label`)?.getComponent(Label) ?? null;
    });

    this.movesLabel = this.makeLabel('Moves', gameLayer, '', 30, INK);
    this.movesLabel.node.setPosition(-halfW * 0.55, statusY);
    this.litLabel = this.makeLabel('Lit', gameLayer, '', 30, INK);
    this.litLabel.node.setPosition(halfW * 0.55, statusY);
    const starRow = uiNode('AttemptStars', gameLayer);
    this.starRow = starRow;
    starRow.setPosition(0, statusY);
    this.stars = [0, 1, 2].map((index) => {
      const node = this.makeSprite(`Star${index}`, starRow, 'star-empty', 46, 46);
      node.setPosition((index - 1) * 56, 0);
      return node.getComponent(Sprite)!;
    });

    // Toolbar
    const gap = Math.min(132, (this.width - 72) / 5);
    const size = gap * 0.66;
    const buttons: [string, string, () => void, boolean][] = [
      ['button-undo', 'undo', () => { this.armedTool = null; if (this.session.undo()) this.render(); }, false],
      ['button-restart', 'restart', () => { this.armedTool = null; this.session.restart(); this.render(); }, false],
      ['level-unlocked', 'shuffle', () => this.useShuffle(), true],
      ['button-hint', 'hint', () => this.useHint(), false],
      ['button-levels', 'levels', () => { this.armedTool = null; this.session.openLevels(); }, false],
    ];
    buttons.forEach(([art, key, action, plate], index) => {
      const node = this.makeButton(`Toolbar${key}`, gameLayer, art, this.t(key as never), size, size, action, plate ? 0 : -size * 0.62, 22);
      node.setPosition((index - 2) * gap, toolbarY);
      if (plate) {
        node.getComponent(Sprite)!.color = new Color(78, 138, 204, 255);
        node.getChildByName('ToolbarshuffleLabel')!.getComponent(Label)!.color = INK;
      }
      if (key === 'undo') this.undoButton = node;
      if (key === 'hint') this.hintButton = node;
    });

    this.runBar = this.makeLabel('RunBar', gameLayer, '', 24, GOLD);
    this.runBar.node.setPosition(0, header - 148);
    this.runBar.node.active = false;

    this.buildHome(root);
    this.buildHouse(root);
    this.buildLevels(root);
    this.buildResult(root);
    this.buildSettings(root);
    this.buildModes(root);
    this.buildRunLayers(root);
    this.buildHelp(root);
  }

  private background(root: Node): void {
    const node = uiNode('Backdrop', root);
    const sprite = node.addComponent(Sprite);
    sprite.sizeMode = Sprite.SizeMode.CUSTOM;
    sprite.color = new Color(36, 71, 101, 255);
    const scale = Math.max(this.width / 1536, this.height / 1024);
    node.getComponent(UITransform)!.setContentSize(1536 * scale, 1024 * scale);
    this.backdrop = sprite;
    node.setSiblingIndex(0);
    const shade = uiNode('Shade', root);
    const g = shade.addComponent(Graphics);
    g.fillColor = new Color(12, 28, 44, 110);
    g.rect(-this.width / 2, -this.height / 2, this.width, this.height);
    g.fill();
    shade.setSiblingIndex(1);
  }

  private makeLabel(name: string, parent: Node, value: string, size: number, color: Color): Label {
    const node = uiNode(name, parent);
    const label = node.addComponent(Label);
    label.string = value;
    label.fontSize = size;
    label.lineHeight = Math.round(size * 1.25);
    label.color = color;
    label.horizontalAlign = Label.HorizontalAlign.CENTER;
    label.verticalAlign = Label.VerticalAlign.CENTER;
    label.overflow = Label.Overflow.NONE;
    return label;
  }

  private makeSprite(name: string, parent: Node, key: string, width: number, height: number): Node {
    const node = uiNode(name, parent);
    const sprite = node.addComponent(Sprite);
    sprite.sizeMode = Sprite.SizeMode.CUSTOM;
    sprite.spriteFrame = this.art.frame(key as never);
    node.getComponent(UITransform)!.setContentSize(width, height);
    return node;
  }

  private makeButton(name: string, parent: Node, art: string, caption: string, width: number, height: number, action: () => void, labelY = 0, labelSize = 24, labelColor = MUTED): Node {
    const node = uiNode(name, parent);
    const sprite = node.addComponent(Sprite);
    sprite.sizeMode = Sprite.SizeMode.CUSTOM;
    sprite.spriteFrame = this.art.frame(art as never);
    node.getComponent(UITransform)!.setContentSize(width, height);
    const label = this.makeLabel(`${name}Label`, node, caption, labelSize, labelColor);
    label.node.setPosition(0, labelY);
    node.on(Node.EventType.TOUCH_END, () => {
      tween(node).to(0.06, { scale: new Vec3(0.92, 0.92, 1) }).to(0.1, { scale: new Vec3(1, 1, 1) }).start();
      action();
    });
    return node;
  }

  private render(): void {
    const level = this.session.level;
    const region = REGIONS[level.region];
    if (level.region !== this.lastRegion) {
      this.lastRegion = level.region;
      void this.applyRegion();
    }
    this.title.string = levelName(this.lang, level);
    if (this.session.running && this.session.run) {
      const run = this.session.run;
      const clock = this.session.timeLeft !== null ? ` · ${Math.ceil(this.session.timeLeft)}秒` : '';
      this.subtitle.string = `${this.t('streak')} ${run.streak}${this.modifier ? ` · ${this.modifier}` : ''}${clock}`;
    } else {
      this.subtitle.string = `第 ${level.id} 关 · ${this.regionRuleText(level.region)} · ${this.themeName()}`;
    }
    if (this.backdrop) this.backdrop.color = this.themeTint();
    this.starBank.string = `${this.session.progress.coins}电量 · ${totalStars(this.session.progress)}/${LEVELS.length * 3}星`;
    const limit = this.session.run?.steps ? ` / ${this.session.run.steps}` : '';
    this.movesLabel.string = `${this.t('moves')} ${String(this.session.moves).padStart(2, '0')}${limit}`;
    if (this.starRow) this.starRow.active = !this.session.running;
    this.litLabel.string = `${this.session.circuit.lit.size} / ${level.goals.length} ${this.t('lit')}`;
    const earned = this.session.phase === 'won' ? this.session.earned : this.starsFor(this.session.moves);
    this.stars.forEach((sprite, index) => {
      sprite.spriteFrame = this.art.frame(index < earned ? 'star-earned' : 'star-empty');
    });
    (['drill', 'patch', 'wrench'] as const).forEach((toolId) => {
      const lbl = this.toolLabels[toolId];
      if (!lbl) return;
      const name = this.t(toolId === 'drill' ? 'toolDrill' : toolId === 'patch' ? 'toolPatch' : 'toolWrench');
      lbl.string = `${this.armedTool === toolId ? '● ' : ''}${name} ×${this.session.progress.tools[toolId]}`;
    });
    if (this.settingsLayer && this.settingsLayer.active) this.refreshSettings();
    this.undoButton.getComponent(Sprite)!.color = this.session.history.length ? new Color(255, 255, 255, 255) : new Color(130, 150, 170, 255);
    this.hintButton.getComponent(Sprite)!.color = this.session.usedHint ? new Color(160, 160, 160, 255) : new Color(255, 255, 255, 255);
    if (this.backdrop) {
      const frame = this.art.frame(`background-${region.key}`);
      if (frame) this.backdrop.spriteFrame = frame;
    }
    this.refreshHome();
  }

  private starsFor(moves: number): number {
    const reference = this.session.level.reference;
    const earned = moves <= reference ? 3 : moves <= Math.ceil(1.5 * reference) ? 2 : 1;
    return this.session.usedHint ? Math.min(2, earned) : earned;
  }

  private useHint(): void {
    if (this.session.phase === 'won') return;
    const suggestion = this.findHint();
    if (!suggestion) return;
    if (this.session.takeHint()) {
      const source = this.session.progress.dailyHints > 0 || this.session.progress.hintCredits > 0 ? 'stock' : 'free';
      this.tracker.track('hint_use', { source, mode: this.session.mode });
      this.applyHint(suggestion);
      return;
    }
    void this.hintFromAd(suggestion);
  }

  private useShuffle(): void {
    if (!this.session.active) return;
    if (this.session.progress.coins >= 80) {
      this.grantCoins(-80, 'shuffle');
      if (this.session.shuffle()) {
        this.tracker.track('shuffle_use', { source: 'coins', mode: this.session.mode });
        this.render();
        this.toast(this.t('shuffled'));
      }
      return;
    }
    void this.shuffleFromAd();
  }

  private async shuffleFromAd(): Promise<void> {
    if (!this.ads.isReady('reshuffle')) { this.toast(this.t('adFallback')); return; }
    const rewarded = await this.showRewarded('reshuffle');
    if (!rewarded) { this.toast(this.t('adFallback')); return; }
    if (this.session.shuffle()) {
      this.tracker.track('shuffle_use', { source: 'ad', mode: this.session.mode });
      this.render();
      this.toast(this.t('shuffled'));
    }
  }

  private findHint(): { cell: number; bulb: number; solution: number[] } | null {
    const level = this.session.level;
    const solution = level.tiles.map((tile) => tile.solution);
    const cell = level.tiles.findIndex((tile, index) => tile.required
      && (tile.kind === 'straight' || tile.kind === 'elbow' || tile.kind === 'tee')
      && this.session.rotations[index] !== tile.solution);
    if (cell < 0) return null;
    const bulb = level.goals.find((goal) => !this.session.circuit.lit.has(goal)) ?? level.goals[0];
    return { cell, bulb, solution };
  }

  private applyHint(hint: { cell: number; bulb: number; solution: number[] }): void {
    if (this.session.applyHint({ cell: hint.cell, bulb: hint.bulb, turns: 1, solution: hint.solution }, this.session.revision)) {
      this.audio.unlock();
      this.audio.hint();
      this.render();
    }
  }

  private trackLevelStart(): void {
    this.levelStartedAt = Date.now();
    const run = this.session.run;
    this.tracker.track('level_start', {
      mode: this.session.mode,
      stage: run ? run.stage + 1 : this.session.levelIndex + 1,
      size: this.session.level.size,
      bulbs: this.session.level.goals.length,
      limit: run?.steps ?? 0,
      time: run?.time ?? 0,
    });
  }

  private grantCoins(amount: number, source: string): void {
    if (!Number.isFinite(amount) || amount === 0) return;
    this.session.addCoins(amount);
    this.tracker.track(amount > 0 ? 'coin_gain' : 'coin_spend', { amount: Math.abs(amount), source });
  }

  private async showRewarded(reason: AdReason): Promise<boolean> {
    const started = Date.now();
    this.tracker.track('ad_request', { reason, mode: this.session.mode });
    const rewarded = await this.ads.showRewarded(reason);
    this.tracker.track('ad_result', { reason, ok: rewarded ? 1 : 0, ms: Date.now() - started, mode: this.session.mode });
    return rewarded;
  }

  private async hintFromAd(hint: { cell: number; bulb: number; solution: number[] }): Promise<void> {
    if (!this.ads.isReady('hint')) { this.toast(this.t('hintError')); return; }
    const rewarded = await this.showRewarded('hint');
    if (!rewarded) { this.toast(this.t('hintError')); return; }
    this.session.addHintCredit();
    if (this.session.takeHint()) {
      this.tracker.track('hint_use', { source: 'ad', mode: this.session.mode });
      this.applyHint(hint);
    }
  }

  private toast(message: string): void {
    if (!this.toastLabel) {
      this.toastLabel = this.makeLabel('Toast', this.node, '', 26, INK);
      const node = this.toastLabel.node;
      node.setPosition(0, -this.height / 2 + 260);
      const backdrop = uiNode('ToastBg', node);
      const g = backdrop.addComponent(Graphics);
      g.fillColor = new Color(10, 24, 38, 220);
      g.roundRect(-220, -34, 440, 68, 18);
      g.fill();
      backdrop.setSiblingIndex(0);
      node.addComponent(UIOpacity);
    }
    const label = this.toastLabel;
    label.string = message;
    label.node.active = true;
    const opacity = label.node.getComponent(UIOpacity)!;
    tween(opacity).set({ opacity: 255 }).to(1.6, { opacity: 0 }).call(() => { label.node.active = false; }).start();
  }

  private today(): string {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }

  private changed(change: Change): void {
    if (change.type === 'screen') {
      if (this.session.screen === 'levels' && this.lastScreen !== 'levels') {
        this.tracker.track('level_quit', {
          mode: this.session.mode,
          stage: this.session.run ? this.session.run.stage + 1 : this.session.levelIndex + 1,
          moves: this.session.moves,
        });
      }
      this.lastScreen = this.session.screen;
      this.syncScreens();
      return;
    }
    if (change.type === 'load' || change.type === 'restart' || change.type === 'shuffle') {
      if (change.type !== 'shuffle') this.trackLevelStart();
      if (change.type !== 'shuffle') this.firstClear = this.session.progress.stars[this.session.levelIndex] === 0;
      this.board.build(this.boardArea());
      this.resultLayer.active = false;
      this.levelsLayer.active = false;
      this.syncScreens();
      this.render();
      return;
    }
    if (change.type === 'lose') {
      this.tracker.track('level_lose', {
        mode: this.session.mode,
        stage: this.session.run ? this.session.run.stage + 1 : this.session.levelIndex + 1,
        reason: this.session.lostReason ?? 'unknown',
        moves: this.session.moves,
      });
      this.showFail();
      return;
    }
    if (change.newlyLit?.length) {
      for (const index of change.newlyLit) {
        if (this.session.level.goals.includes(index)) this.board.popBulb(index);
      }
      this.board.surge();
      const combo = change.type === 'win' ? this.session.level.goals.length : change.newlyLit.length;
      this.showCombo(combo);
    }

    if (change.type === 'win') {
      this.audio.complete();
      this.tracker.track('level_win', {
        mode: this.session.mode,
        stage: this.session.run ? this.session.run.stage + 1 : this.session.levelIndex + 1,
        moves: this.session.moves,
        stars: this.session.earned,
        hint: this.session.usedHint ? 1 : 0,
        sec: this.levelStartedAt ? Math.round((Date.now() - this.levelStartedAt) / 1000) : 0,
      });
      if (this.session.running) {
        const revision = this.session.revision;
        this.render();
        this.scheduleOnce(() => { if (this.session.revision === revision) this.showRunResult(); }, this.session.progress.reducedMotion ? 0.05 : 0.45);
        return;
      }
      this.coinsEarned = (this.firstClear ? 10 : 5) * this.session.earned;
      this.doubleClaimed = false;
      this.grantCoins(this.coinsEarned, 'clear');
      this.render();
      const revision = this.session.revision;
      this.scheduleOnce(() => { if (this.session.revision === revision) this.showResult(); }, this.session.progress.reducedMotion ? 0.05 : 0.5);
      return;
    }
    if (change.type === 'hint') this.audio.hint();
    if (change.type === 'settings') {
      this.audio.setMuted(this.session.progress.muted);
      if (this.session.overlay !== null) this.syncScreens();
    }
    this.board.apply(change);
    this.render();
  }

  private boardArea(): number {
    return this.boardSize;
  }

  private buildResult(root: Node): void {
    this.resultLayer = uiNode('Result', root);
    this.resultLayer.active = false;
    const dim = this.resultLayer.addComponent(Graphics);
    dim.fillColor = new Color(6, 16, 26, 190);
    dim.rect(-this.width / 2, -this.height / 2, this.width, this.height);
    dim.fill();

    const panel = this.makeSprite('Panel', this.resultLayer, 'results-panel', 660, 550);
    this.resultTitle = this.makeLabel('ResultTitle', panel, '', 34, new Color(112, 66, 14, 255));
    this.resultTitle.node.setPosition(0, 196);
    this.resultStars = [0, 1, 2].map((index) => {
      const node = this.makeSprite(`ResultStar${index}`, panel, 'star-empty', 92, 92);
      node.setPosition((index - 1) * 104, 76);
      return node.getComponent(Sprite)!;
    });
    this.resultMoves = this.makeLabel('ResultMoves', panel, '', 26, new Color(74, 107, 138, 255));
    this.resultMoves.node.setPosition(0, -6);
    this.coinsLabel = this.makeLabel('ResultCoins', panel, '', 24, new Color(176, 122, 12, 255));
    this.coinsLabel.node.setPosition(0, -48);
    const retry = this.makeButton('Retry', panel, 'action-blue', this.t('tryAgain'), 230, 94, () => {
      this.session.restart();
      this.resultLayer.active = false;
    }, 2, 28, INK);
    retry.setPosition(-124, -190);
    const next = this.makeButton('Next', panel, 'action-gold', this.t('next'), 230, 94, () => {
      this.ads.maybeInterstitial(this.session.levelIndex + 1);
      const target = Math.min(LEVELS.length - 1, this.session.levelIndex + 1);
      this.session.load(target);
      this.resultLayer.active = false;
    }, 2, 28, INK);
    next.setPosition(124, -190);
  }

  private showResult(): void {
    this.resultLayer.active = true;
    this.coinsLabel.string = this.doubleClaimed
      ? `${this.t('coins')} +${this.coinsEarned * 2}`
      : `${this.t('coins')} +${this.coinsEarned}`;
    if (this.doubleButton) { this.doubleButton.destroy(); this.doubleButton = null; }
    if (this.ads.available && !this.doubleClaimed) {
      const panel = this.resultLayer.getChildByName('Panel') ?? this.resultLayer;
      const button = this.makeButton('DoubleCoins', panel, 'action-blue', this.t('doubleCoins'), 300, 74, () => { void this.doubleCoins(); }, 0, 22, INK);
      button.setPosition(0, -108);
      this.doubleButton = button;
    }
    this.resultTitle.string = this.t('repairComplete');
    this.resultMoves.string = `${this.t('thisMoves')} ${this.session.moves} · ${this.t('best')} ${this.session.progress.bestMoves[this.session.levelIndex] ?? this.session.moves}`;
    this.resultStars.forEach((sprite, index) => {
      sprite.spriteFrame = this.art.frame(index < this.session.earned ? 'star-earned' : 'star-empty');
    });
    tween(this.resultLayer).set({ scale: new Vec3(0.9, 0.9, 1) }).to(0.18, { scale: new Vec3(1, 1, 1) }, { easing: 'backOut' }).start();
  }

  private async doubleCoins(): Promise<void> {
    if (this.doubleClaimed) return;
    const rewarded = await this.showRewarded('double-coins');
    if (!rewarded) { this.toast(this.t('hintError')); return; }
    this.doubleClaimed = true;
    this.grantCoins(this.coinsEarned, 'double');
    this.showResult();
  }

  private buildLevels(root: Node): void {
    this.levelsLayer = uiNode('Levels', root);
    this.levelsLayer.active = false;
    const dim = this.levelsLayer.addComponent(Graphics);
    dim.fillColor = new Color(9, 22, 36, 255);
    dim.rect(-this.width / 2, -this.height / 2, this.width, this.height);
    dim.fill();
    const header = this.height / 2 - this.insets.top - 90;
    this.makeLabel('LevelsTitle', this.levelsLayer, this.t('levels'), 42, INK).node.setPosition(0, header);
    const back = this.makeButton('LevelsBack', this.levelsLayer, 'action-blue', this.t('close'), 190, 78, () => this.session.goBack(), 0, 26, INK);
    back.setPosition(this.width / 2 - 125, header);

    this.regionTabs = [];
    REGIONS.forEach((_region, index) => {
      const tab = this.makeButton(`RegionTab${index}`, this.levelsLayer, 'action-blue', '', 156, 66, () => {
        this.selectedRegion = index;
        this.refreshLevels();
      }, 0, 24, INK);
      tab.setPosition((index - (REGIONS.length - 1) / 2) * 168, header - 92);
      this.regionTabs.push(tab);
    });
    this.refreshLevels();
  }

  private regionRuleText(region: number): string {
    const keys = ['ruleStreet', 'ruleCampus', 'ruleStation', 'ruleSquare'] as const;
    return this.t(keys[region] ?? 'ruleStreet');
  }

  private refreshLevels(): void {
    this.levelsLayer.getChildByName('Grid')?.destroy();
    const grid = uiNode('Grid', this.levelsLayer);
    const regionIndex = Math.max(0, Math.min(REGIONS.length - 1, this.selectedRegion));
    this.selectedRegion = regionIndex;
    REGIONS.forEach((region, index) => {
      const tab = this.regionTabs[index];
      if (!tab) return;
      const active = index === regionIndex;
      tab.getComponent(Sprite)!.color = active ? new Color().fromHEX(region.accent) : new Color(60, 92, 128, 255);
      const label = tab.getChildByName(`RegionTab${index}Label`);
      if (label) label.getComponent(Label)!.string = REGION_NAMES[this.lang][index];
    });

    this.makeLabel('RegionRule', grid, this.regionRuleText(regionIndex), 24, MUTED)
      .node.setPosition(0, this.height / 2 - this.insets.top - 232);
    const rows = 6;
    const cols = 5;
    const cell = Math.min(112, (this.width - 90) / cols);
    const top = this.height / 2 - this.insets.top - 312;
    const levels = LEVELS.filter((level) => level.region === regionIndex);
    levels.forEach((level, index) => {
      const ordinal = level.id - 1;
      const unlocked = ordinal < this.session.progress.unlocked;
      const node = this.makeSprite(`Level${ordinal}`, grid, unlocked ? 'level-unlocked' : 'level-locked', cell * 0.88, cell * 0.88);
      const x = (index % cols - (cols - 1) / 2) * cell;
      const y = top - Math.floor(index / cols) * cell * 1.22;
      node.setPosition(x, y);
      const sprite = node.getComponent(Sprite)!;
      sprite.color = unlocked ? new Color().fromHEX(REGIONS[level.region].accent) : new Color(64, 80, 98, 255);
      const label = this.makeLabel(`Level${ordinal}Text`, node, String(level.id), 30,
        unlocked ? new Color(38, 58, 78, 255) : new Color(206, 216, 228, 210));
      label.node.setPosition(0, unlocked ? 14 : 30);
      const stars = this.session.progress.stars[ordinal] ?? 0;
      if (unlocked) {
        for (let i = 0; i < 3; i++) {
          const star = this.makeSprite(`Level${ordinal}Star${i}`, node, i < stars ? 'star-earned' : 'star-empty', 20, 20);
          star.setPosition((i - 1) * 24, -28);
          star.getComponent(Sprite)!.color = new Color(255, 255, 255, i < stars ? 255 : 120);
        }
        node.on(Node.EventType.TOUCH_END, () => {
          this.session.load(ordinal);
          this.levelsLayer.active = false;
        });
      }
    });
    void rows;
  }

  private buildSettings(root: Node): void {
    const layer = uiNode('Settings', root);
    layer.active = false;
    const g = layer.addComponent(Graphics);
    g.fillColor = new Color(9, 22, 36, 255);
    g.rect(-this.width / 2, -this.height / 2, this.width, this.height);
    g.fill();
    const header = this.height / 2 - this.insets.top - 90;
    this.makeLabel('SettingsTitle', layer, this.t('settings'), 42, INK).node.setPosition(0, header);
    const close = this.makeButton('SettingsClose', layer, 'action-blue', this.t('backGame'), 200, 78, () => this.session.setOverlay(null), 0, 26, INK);
    close.setPosition(this.width / 2 - 130, header);

    const halfW = this.width / 2;
    const rowX = 0;
    let y = header - 150;
    const row = (name: string, key: Parameters<typeof text>[1], action: () => void): Label => {
      const label = this.makeLabel(`${name}Label`, layer, this.t(key), 30, INK);
      label.node.setPosition(-halfW * 0.62, y);
      const button = this.makeButton(`${name}Button`, layer, 'action-blue', '', 200, 78, action, 0, 26, INK);
      button.setPosition(halfW * 0.5, y);
      const value = this.makeLabel(`${name}Value`, button, '', 26, INK);
      value.node.setPosition(0, 0);
      y -= 118;
      return value;
    };
    this.soundRow = row('Sound', 'sound', () => {
      const next = !this.session.progress.muted;
      this.session.setMuted(next);
      this.tracker.track('settings_change', { key: 'muted', value: next ? 1 : 0 });
    });
    this.motionRow = row('Motion', 'motion', () => {
      const next = !this.session.progress.reducedMotion;
      this.session.setReducedMotion(next);
      this.tracker.track('settings_change', { key: 'motion', value: next ? 1 : 0 });
    });
    this.languageRow = row('Language', 'language', () => {
      const next = this.session.progress.language === 'zh' ? 'en' : 'zh';
      this.session.setLanguage(next);
      this.tracker.track('settings_change', { key: 'language', value: next });
    });

    this.makeLabel('SkinsLabel', layer, this.t('workshop'), 30, INK).node.setPosition(-halfW * 0.62, y);
    const skinY = y;
    this.skinRows = [];
    SKINS.forEach((skin, index) => {
      const node = this.makeSprite(`Skin${skin.id}`, layer, 'level-unlocked', 104, 104);
      node.setPosition((index - (SKINS.length - 1) / 2) * 128, skinY - 96);
      node.getComponent(Sprite)!.color = new Color().fromHEX(skin.color);
      const label = this.makeLabel(`Skin${skin.id}Label`, node, '', 20, new Color(32, 56, 78, 255));
      label.node.setPosition(0, 0);
      node.on(Node.EventType.TOUCH_END, () => {
        if (totalStars(this.session.progress) < skin.cost) { this.toast(this.t('skinLocked', { count: skin.cost })); return; }
        this.session.setSkin(skin.id);
        this.tracker.track('settings_change', { key: 'skin', value: skin.id });
      });
      this.skinRows.push({ node, label });
    });

    this.settingsLayer = layer;
    this.refreshSettings();
  }

  private refreshSettings(): void {
    if (!this.settingsLayer) return;
    const progress = this.session.progress;
    this.soundRow.string = this.t(progress.muted ? 'off' : 'on');
    this.motionRow.string = this.t(progress.reducedMotion ? 'on' : 'off');
    this.languageRow.string = progress.language === 'zh' ? '中文' : '英文';
    SKINS.forEach((skin, index) => {
      const entry = this.skinRows[index];
      if (!entry) return;
      const unlocked = totalStars(progress) >= skin.cost;
      const selected = progress.skin === skin.id;
      entry.label.string = selected ? this.t('selected') : unlocked ? this.t('starPrice', { count: skin.cost }) : this.t('locked');
      const base = new Color().fromHEX(skin.color);
      const shade = unlocked ? 1 : 0.45;
      entry.node.getComponent(Sprite)!.color = new Color(
        Math.round(255 - (255 - base.r) * shade),
        Math.round(255 - (255 - base.g) * shade),
        Math.round(255 - (255 - base.b) * shade),
        255,
      );
      void selected;
    });
    this.starBank.string = `${totalStars(progress)} / ${LEVELS.length * 3} · ${this.t('coins')} ${progress.coins}`;
  }

  private buildModes(root: Node): void {
    const layer = uiNode('Modes', root);
    layer.active = false;
    const g = layer.addComponent(Graphics);
    g.fillColor = new Color(9, 22, 36, 255);
    g.rect(-this.width / 2, -this.height / 2, this.width, this.height);
    g.fill();
    const header = this.height / 2 - this.insets.top - 110;
    this.makeLabel('ModesTitle', layer, this.t('modes'), 44, INK).node.setPosition(0, header);
    const close = this.makeButton('ModesClose', layer, 'action-blue', this.t('backGame'), 190, 76, () => this.session.setOverlay(null), 0, 26, INK);
    close.setPosition(this.width / 2 - 125, header);

    const cards: [string, string, () => void][] = [
      [this.t('campaign'), `${LEVELS.length} 关`, () => this.session.setOverlay(null)],
      [this.t('daily'), '3 关 · 每天刷新', () => this.startDaily()],
      [this.t('endless'), '随机关卡 · 连击', () => this.startEndless()],
    ];
    this.modeCaptions = [];
    cards.forEach(([title, caption, action], index) => {
      const button = this.makeButton(`Mode${index}`, layer, 'action-gold', '', 560, 132, action, 0, 1, INK);
      button.setPosition(0, header - 190 - index * 170);
      this.makeLabel(`Mode${index}Title`, button, title, 34, INK).node.setPosition(0, 26);
      this.modeCaptions.push(this.makeLabel(`Mode${index}Caption`, button, caption, 24, new Color(92, 58, 12, 255)));
      this.modeCaptions[index].node.setPosition(0, -30);
    });
    this.modeLayer = layer;
    this.refreshModes();
  }

  private buildRunLayers(root: Node): void {
    const runLayer = uiNode('RunResult', root);
    runLayer.active = false;
    const dim = runLayer.addComponent(Graphics);
    dim.fillColor = new Color(6, 16, 26, 190);
    dim.rect(-this.width / 2, -this.height / 2, this.width, this.height);
    dim.fill();
    const panel = this.makeSprite('RunPanel', runLayer, 'results-panel', 640, 520);
    this.runTitle = this.makeLabel('RunTitle', panel, '', 34, new Color(112, 66, 14, 255));
    this.runTitle.node.setPosition(0, 186);
    this.runInfo = this.makeLabel('RunInfo', panel, '', 28, new Color(74, 107, 138, 255));
    this.runInfo.node.setPosition(0, 60);
    this.runCoins = this.makeLabel('RunCoins', panel, '', 24, new Color(176, 122, 12, 255));
    this.runCoins.node.setPosition(0, 6);
    const next = this.makeButton('RunNext', panel, 'action-gold', this.t('nextStage'), 240, 92, () => this.nextStage(), 0, 28, INK);
    this.runNext = next;
    next.setPosition(-130, -140);
    const stop = this.makeButton('RunStop', panel, 'action-blue', this.t('endRun'), 240, 92, () => this.endRun(), 0, 28, INK);
    stop.setPosition(130, -140);
    this.runLayer = runLayer;

    const failLayer = uiNode('RunFail', root);
    failLayer.active = false;
    const fade = failLayer.addComponent(Graphics);
    fade.fillColor = new Color(6, 16, 26, 200);
    fade.rect(-this.width / 2, -this.height / 2, this.width, this.height);
    fade.fill();
    const failPanel = this.makeSprite('FailPanel', failLayer, 'results-panel', 640, 520);
    this.failTitle = this.makeLabel('FailTitle', failPanel, '', 36, new Color(112, 66, 14, 255));
    this.failTitle.node.setPosition(0, 186);
    this.failInfo = this.makeLabel('FailInfo', failPanel, '', 28, new Color(74, 107, 138, 255));
    this.failInfo.node.setPosition(0, 60);
    const revive = this.makeButton('Revive', failPanel, 'action-gold', this.t('revive'), 300, 92, () => { void this.revive(); }, 0, 26, INK);
    revive.setPosition(0, -60);
    const quit = this.makeButton('FailQuit', failPanel, 'action-blue', this.t('endRun'), 240, 84, () => this.endRun(), 0, 26, INK);
    quit.setPosition(0, -170);
    this.failLayer = failLayer;
  }

  private hash(text: string): number {
    let value = 2166136261;
    for (let index = 0; index < text.length; index++) {
      value ^= text.charCodeAt(index);
      value = Math.imul(value, 16777619);
    }
    return value >>> 0;
  }

  private refreshModes(): void {
    if (!this.modeCaptions.length) return;
    const progress = this.session.progress;
    const today = this.today();
    const cleared = progress.dailyDay === today ? progress.dailyCleared : 0;
    this.modeCaptions[0].string = `${LEVELS.length} 关 · ${totalStars(progress)} 星`;
    this.modeCaptions[1].string = `${cleared}/3 · ${this.t('coins')} +30`;
    this.modeCaptions[2].string = `${this.t('bestStreak')} ${progress.bestEndless}`;
  }

  private startDaily(): void {
    this.session.refreshDailyChallenge(this.today());
    this.dailySeed = this.hash(this.today());
    this.stageTotal = 3;
    this.session.setOverlay(null);
    this.startStage('daily', 0, true);
  }

  private startEndless(): void {
    this.endlessSeed = this.hash(`${this.today()}-${Date.now()}`);
    this.stageTotal = 0;
    this.session.setOverlay(null);
    this.startStage('endless', 0, true);
  }

  private stagePlan(kind: 'daily' | 'endless', index: number): {
    level: Level;
    limits: { steps: number; time: number | null };
    modifier: string;
  } {
    let size: number;
    let bulbs: number;
    let obstacles: number;
    let seed: number;
    if (kind === 'daily') {
      const stage = Math.min(index, 2);
      size = [5, 6, 7][stage];
      bulbs = [2, 3, 4][stage];
      obstacles = [1, 2, 2][stage];
      seed = this.dailySeed + index * 1013;
    } else {
      size = 4 + Math.min(3, Math.floor(index / 4));
      bulbs = 1 + Math.min(3, Math.floor(index / 3));
      obstacles = Math.min(3, Math.floor(index / 2));
      seed = this.endlessSeed + index * 7919;
    }
    const pool = kind === 'daily' ? ['none', 'tight', 'crowded'] : ['none', 'tight', 'timed', 'crowded'];
    const roll = (seed % 1000) / 1000;
    const mod = pool[Math.floor(roll * pool.length)] ?? 'none';
    if (mod === 'crowded') obstacles += 2;
    const title = kind === 'daily' ? `${this.t('daily')} ${index + 1}` : `${this.t('endless')} ${index + 1}`;
    const level = generateLevel(seed, { size, bulbs, obstacles, id: 1000 + index, name: title });
    const steps = level.reference + (mod === 'tight' ? 5 : 12);
    const time = mod === 'timed' ? 80 + size * 8 : null;
    const label = mod === 'tight' ? this.t('modTight') : mod === 'timed' ? this.t('modTimed') : mod === 'crowded' ? this.t('modCrowded') : '';
    return { level, limits: { steps, time }, modifier: label };
  }

  private startStage(kind: 'daily' | 'endless', index: number, reset: boolean): void {
    const plan = this.stagePlan(kind, index);
    this.modifier = plan.modifier;
    this.hidePanels();
    if (reset) this.session.startRun(kind, plan.level, plan.limits, this.stageTotal);
    else this.session.nextRunStage(plan.level, plan.limits);
  }

  private nextStage(): void {
    const run = this.session.run;
    if (!run) return;
    const index = run.stage + 1;
    if (run.kind === 'daily' && index >= 3) { this.endRun(); return; }
    this.startStage(run.kind, index, false);
  }

  private endRun(): void {
    const run = this.session.run;
    if (run?.kind === 'endless') {
      this.tracker.track('endless_end', { streak: run.streak, stage: run.stage + 1, best: run.best });
    }
    this.hidePanels();
    this.modifier = '';
    this.session.endRun();
    this.session.openLevels();
  }

  private hidePanels(): void {
    if (this.runLayer) this.runLayer.active = false;
    if (this.failLayer) this.failLayer.active = false;
  }

  private showRunResult(): void {
    const run = this.session.run;
    if (!run) return;
    this.hidePanels();
    this.runLayer.active = true;
    const dailyFinal = run.kind === 'daily' && run.stage >= 2;
    this.runTitle.string = dailyFinal ? this.t('dailyDone') : this.t('stageClear');
    this.runInfo.string = `${this.t('streak')} ${run.streak} · ${this.t('bestStreak')} ${run.best}`;
    if (run.kind === 'endless') {
      this.session.recordEndless(run.streak);
      publishEndlessBest(run.streak);
    }
    const bonus = run.kind === 'daily' ? this.session.markDailyClear(run.stage) : 0;
    const reward = 5 + run.streak * 2 + bonus;
    this.grantCoins(reward, 'run');
    if (bonus > 0) this.tracker.track('daily_clear', { stages: 3, streak: run.streak });
    if (this.runCoins) this.runCoins.string = `${this.t('coins')} +${reward}`;
    if (this.runNext) this.runNext.active = !dailyFinal;
  }

  private showFail(): void {
    const run = this.session.run;
    if (!run) return;
    this.hidePanels();
    this.failLayer.active = true;
    this.failTitle.string = this.session.lostReason === 'time' ? this.t('lostTime') : this.t('lostSteps');
    this.failInfo.string = `${this.t('streak')} ${run.streak} · ${this.t('stage')} ${run.stage + 1}`;
  }

  private async revive(): Promise<void> {
    if (!this.session.running) return;
    if (!this.ads.isReady('revive')) { this.toast(this.t('adFallback')); return; }
    const rewarded = await this.showRewarded('revive');
    if (!rewarded) { this.toast(this.t('adFallback')); return; }
    this.hidePanels();
    this.tracker.track('revive', { mode: this.session.mode });
    this.session.extendRun({ steps: 8, time: 30 });
    this.render();
  }

  private buildHome(root: Node): void {
    const layer = uiNode('HomeLayer', root);
    const bg = layer.addComponent(Graphics);
    bg.fillColor = new Color(16, 38, 60, 155);
    bg.rect(-this.width / 2, -this.height / 2, this.width, this.height);
    bg.fill();

    const topY = this.height / 2 - this.insets.top - 58;
    const halfW = this.width / 2;

    const helpBtn = this.makeButton('HomeHelp', layer, 'action-gold', '?', 84, 84, () => this.session.setOverlay('help'), 0, 34, INK);
    helpBtn.setPosition(-halfW + 74, topY);

    const chestBtn = this.makeButton('HomeChest', layer, 'action-gold', '🎁', 84, 84, () => {
      const reward = this.session.openDailyBox();
      if (!reward) { this.toast(this.t('boxClaimed')); return; }
      this.audio.unlock();
      this.audio.complete();
      this.toast(this.t('boxReward', { power: reward.power, frag: reward.fragments }));
      this.refreshHome();
    }, 0, 30, INK);
    chestBtn.setPosition(-halfW + 176, topY);
    this.chestBadge = this.makeSprite('HomeChestBadge', chestBtn, 'star-earned', 22, 22);
    this.chestBadge.setPosition(34, 30);

    const houseBtn = this.makeButton('HomeHouse', layer, 'action-blue', '🏠', 84, 84, () => this.session.setOverlay('house'), 0, 30, INK);
    houseBtn.setPosition(-halfW + 278, topY);
    const gearBtn = this.makeButton('HomeSettings', layer, 'button-settings', '', 84, 84, () => this.session.setOverlay('settings'), 0, 24, INK);
    gearBtn.setPosition(halfW - 172, topY);
    const soundBtn = this.makeButton('HomeSound', layer, 'action-blue', '音效', 84, 84, () => {
      this.session.setMuted(!this.session.progress.muted);
    }, 0, 22, INK);
    soundBtn.setPosition(halfW - 74, topY);
    this.homeSoundLabel = soundBtn.getChildByName('HomeSoundLabel')!.getComponent(Label)!;

    // Hero Title Card
    const card = uiNode('HomeHeroCard', layer);
    card.setPosition(0, this.height * 0.23);
    const cg = card.addComponent(Graphics);
    cg.fillColor = new Color(20, 44, 70, 220);
    cg.strokeColor = GOLD;
    cg.lineWidth = 4;
    cg.roundRect(-305, -120, 610, 240, 32);
    cg.fill();
    cg.stroke();

    this.makeLabel('HomeTitle', card, this.t('gameTitle'), 64, INK).node.setPosition(0, 28);
    this.homeStats = this.makeLabel('HomeStats', card, '', 24, new Color(255, 244, 207, 255));
    this.homeStats.node.setPosition(0, -52);

    // Center Cat Spotlight
    const stageG = uiNode('HomeStage', layer).addComponent(Graphics);
    stageG.node.setPosition(0, -148);
    stageG.fillColor = new Color(255, 198, 64, 210);
    stageG.ellipse(0, 0, 150, 36);
    stageG.fill();
    if (this.art.has('cat-idle')) {
      const cat = this.makeSprite('HomeCat', layer, 'cat-idle', 310, 310);
      cat.setPosition(0, -10);
      cat.on(Node.EventType.TOUCH_END, () => {
        this.audio.unlock();
        this.audio.light();
        const poses = ['cat-idle', 'cat-wave', 'cat-salute', 'cat-celebrate'];
        const pick = poses[Math.floor(Math.random() * poses.length)];
        if (this.art.has(pick)) cat.getComponent(Sprite)!.spriteFrame = this.art.frame(pick as never);
      });
    }

    // Primary CTA Button
    const cta = this.makeButton('HomeStart', layer, 'action-gold', this.t('campaign'), 520, 112, () => {
      this.session.load(this.session.progress.lastLevel);
    }, 2, 38, INK);
    cta.setPosition(0, -290);
    this.homeCtaLabel = cta.getChildByName('HomeStartLabel')!.getComponent(Label)!;

    // 4 Bottom Dock Buttons
    const dock: [string, () => void][] = [
      [this.t('levels'), () => this.session.openLevels()],
      [this.t('endless'), () => this.startEndless()],
      [this.t('daily'), () => this.startDaily()],
      [this.t('workshop'), () => this.session.setOverlay('settings')],
    ];
    dock.forEach(([label, action], idx) => {
      const btn = this.makeButton(`HomeDock${idx}`, layer, 'action-blue', label, 156, 94, action, 0, 26, INK);
      btn.setPosition((idx - 1.5) * 172, -430);
    });

    this.homeLayer = layer;
    this.refreshHome();
  }

  private buildHouse(root: Node): void {
    const layer = uiNode('HouseLayer', root);
    layer.active = false;
    const g = layer.addComponent(Graphics);
    g.fillColor = new Color(9, 22, 36, 250);
    g.rect(-this.width / 2, -this.height / 2, this.width, this.height);
    g.fill();
    const header = this.height / 2 - this.insets.top - 90;
    this.makeLabel('HouseTitle', layer, `🏠 ${this.t('houseTitle')}`, 42, INK).node.setPosition(0, header);
    this.makeLabel('HouseDesc', layer, this.t('houseDesc'), 22, MUTED).node.setPosition(0, header - 44);
    const close = this.makeButton('HouseClose', layer, 'action-blue', this.t('backGame'), 190, 74, () => this.session.setOverlay(null), 0, 24, INK);
    close.setPosition(this.width / 2 - 120, header);

    this.houseCards = [];
    HOUSE_ITEMS.forEach((item, index) => {
      const col = index % 2;
      const row = Math.floor(index / 2);
      const btn = this.makeButton(`HouseItem${item.id}`, layer, 'action-gold', '', 300, 132, () => {
        if (this.session.progress.house.includes(item.id)) { this.toast(this.t('houseOwned')); return; }
        if (this.session.buyHouseItem(item.id)) {
          this.audio.unlock();
          this.audio.complete();
          this.refreshHouse();
          this.refreshHome();
          this.toast(this.t('houseOwned'));
          return;
        }
        this.toast(this.t('houseNeed', { count: Math.max(0, item.cost - this.session.progress.coins) }));
      }, 0, 1, INK);
      btn.setPosition((col - 0.5) * 330, header - 190 - row * 152);
      const label = this.makeLabel(`HouseItem${item.id}Label`, btn, '', 24, INK);
      this.houseCards.push({ node: btn, label, id: item.id });
    });
    this.houseLayer = layer;
    this.refreshHouse();
  }

  private refreshHouse(): void {
    if (!this.houseLayer) return;
    const p = this.session.progress;
    for (const card of this.houseCards) {
      const item = HOUSE_ITEMS.find((entry) => entry.id === card.id);
      if (!item) continue;
      const owned = p.house.includes(card.id);
      const name = this.t(`house${card.id[0].toUpperCase()}${card.id.slice(1)}` as never);
      card.label.string = owned
        ? `${name}\n✓ ${this.t('houseOwned')}`
        : `${name}\n⚡ ${item.cost} · ${this.t('houseBuy')}`;
      card.label.fontSize = 24;
      card.node.getComponent(Sprite)!.color = owned ? new Color(255, 236, 170, 255) : new Color(255, 255, 255, 255);
    }
    const bonus = this.session.housePowerBonus;
    const footer = this.houseLayer.getChildByName('HouseBonus');
    if (footer) footer.getComponent(Label)!.string = this.t('houseBonus', { count: bonus });
    else this.makeLabel('HouseBonus', this.houseLayer, this.t('houseBonus', { count: bonus }), 22, GOLD).node.setPosition(0, -this.height / 2 + 120);
  }

  private refreshHome(): void {
    if (!this.homeLayer) return;
    const p = this.session.progress;
    const cleared = p.stars.filter((s) => s > 0).length;
    const currentLvl = Math.min(LEVELS.length, p.lastLevel + 1);
    if (this.homeStats) {
      this.homeStats.string = `${totalStars(p)}星 · ${p.coins}电量 · 已通关 ${cleared}/${LEVELS.length}`;
    }
    if (this.homeCtaLabel) {
      this.homeCtaLabel.string = currentLvl === 1 && cleared === 0
        ? this.t('campaign')
        : this.t('continueLevel', { level: currentLvl });
    }
    if (this.chestBadge) this.chestBadge.active = this.session.canOpenDailyBox;
    if (this.homeSoundLabel) {
      this.homeSoundLabel.string = p.muted ? '静音' : '音效';
    }
  }

  private buildHelp(root: Node): void {
    const layer = uiNode('HelpLayer', root);
    layer.active = false;
    const g = layer.addComponent(Graphics);
    g.fillColor = new Color(9, 22, 36, 220);
    g.rect(-this.width / 2, -this.height / 2, this.width, this.height);
    g.fill();

    const panel = uiNode('HelpPanel', layer);
    const pg = panel.addComponent(Graphics);
    pg.fillColor = PANEL;
    pg.strokeColor = GOLD;
    pg.lineWidth = 4;
    pg.roundRect(-320, -340, 640, 680, 28);
    pg.fill();
    pg.stroke();

    this.makeLabel('HelpTitle', panel, this.t('helpTitle'), 40, GOLD).node.setPosition(0, 270);
    (['helpRule1', 'helpRule2', 'helpRule3', 'helpRule4'] as const).forEach((key, idx) => {
      const lbl = this.makeLabel(`HelpR${idx}`, panel, this.t(key), 24, INK);
      lbl.node.setPosition(0, 150 - idx * 96);
    });
    const ok = this.makeButton('HelpOk', panel, 'action-gold', this.t('close'), 260, 90, () => this.session.setOverlay(null), 0, 30, INK);
    ok.setPosition(0, -250);
    this.helpLayer = layer;
  }

  private syncScreens(): void {
    if (this.gameLayer) {
      this.gameLayer.active = this.session.screen === 'game';
    }
    if (this.homeLayer) {
      this.homeLayer.active = this.session.screen === 'home';
      if (this.homeLayer.active) this.refreshHome();
    }
    this.levelsLayer.active = this.session.screen === 'levels';
    if (this.levelsLayer.active) {
      this.selectedRegion = this.session.level.region;
      this.refreshLevels();
    }
    if (this.session.overlay !== null) this.hidePanels();
    if (this.helpLayer) this.helpLayer.active = this.session.overlay === 'help';
    if (this.houseLayer) {
      this.houseLayer.active = this.session.overlay === 'house';
      if (this.houseLayer.active) this.refreshHouse();
    }
    if (this.modeLayer) {
      this.modeLayer.active = this.session.overlay === 'modes';
      if (this.modeLayer.active) this.refreshModes();
    }
    const settingsOpen = this.session.overlay === 'settings';
    if (this.settingsLayer) this.settingsLayer.active = settingsOpen;
    if (settingsOpen) this.refreshSettings();
    this.resultLayer.active = this.session.screen === 'game' && this.session.phase === 'won';
    this.render();
  }
}
