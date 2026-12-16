import { AUTHORED_PER_REGION, LEVELS, LEVELS_PER_REGION } from '@circuit/core/campaign';
import {
  BASE_MASK, canRotateTile, DIRECTIONS, isRotatable, neighbor, rotateMask, score, turnsToMask,
} from '@circuit/core/rules';
import type { BulbColorState, Circuit, CircuitColor, ToolKind } from '@circuit/core/rules';
import type { CatPoseId } from '@circuit/core/save';
import type { WeatherBackdropSpec } from '@circuit/core/weather';
import geometry from '@circuit/core/geometry';
import { HOUSE_ITEMS, TOWN_REQUEST_POOL } from '@circuit/core/house';
import {
  ECONOMY_CONFIG, HOUSE_EXPANSION, PRESTIGE, WEEKLY_ATTENDANCE_TARGET, calculateDailyStageReward,
} from '@circuit/core/economy';
import { calendarDayDiff } from '@circuit/core/save';
import { CAMPAIGN_MILESTONES } from '@circuit/core/goals';
import {
  CUSTOM_DRAFT_SLOT_COUNT, CUSTOM_GRID_SIZES, decodeCustomLevel, formatCustomShareCode,
  summarizeCustomDraft, tileHasAdvancedMechanic,
} from '@circuit/core/custom';
import type { CustomPaletteKind } from '@circuit/core/custom';
import { HINT_COIN_COST } from './GameCore';
import type { EditorTool, GameCore } from './GameCore';
import { LOGICAL_HEIGHT, LOGICAL_WIDTH, SAFE_TOP } from './PlatformAdapter';
import type { ResourceManager } from './ResourceManager';
import { drawVectorCat } from './CatVectorRenderer';
import { drawUiIcon } from './UiIcons';
import type { UiIconName } from './UiIcons';
import type { CatShockKind, CatToolActionState, CatWeatherMood } from './CatVectorRenderer';

const FONT_FAMILY = "-apple-system, BlinkMacSystemFont, 'PingFang SC', 'Noto Sans SC', 'Microsoft YaHei', sans-serif";
const LINK_COLORS = ['#3b82f6', '#ec4899', '#10b981', '#a855f7', '#f97316'];
const LINK_LABELS = ['甲', '乙', '丙', '丁', '戊'];
const TOOL_COLORS: Record<ToolKind, string> = {
  drill: '#fb923c',
  patch: '#34d399',
  wrench: '#38bdf8',
};
const TOOL_ICONS: Record<ToolKind, UiIconName> = {
  drill: 'drill',
  patch: 'brick',
  wrench: 'wrench',
};

export class CanvasRenderer {
  private vw = LOGICAL_WIDTH;
  private vh = LOGICAL_HEIGHT;
  private vt = SAFE_TOP;
  private activeRes?: ResourceManager;

  render(ctx: CanvasRenderingContext2D, core: GameCore, res: ResourceManager, timeMs: number, viewport?: { width: number; height: number; safeTop?: number }): void {
    this.vw = viewport?.width ?? this.vw;
    this.vh = viewport?.height ?? this.vh;
    this.vt = viewport?.safeTop ?? this.vt;
    this.activeRes = res;
    core.syncViewport(this.vw, this.vh, this.vt);
    core.clearRegions();
    ctx.save();
    ctx.textBaseline = 'middle';
    if (core.shakeTtl > 0 && !core.session.progress.reducedMotion) {
      const power = Math.min(2.6, (core.shakeTtl / 0.18) * 2.4);
      ctx.translate(Math.sin(core.clockMs / 24) * power, Math.cos(core.clockMs / 21) * power * 0.7);
    }

    if (core.splashActive || (!res.loaded && !core.ready)) {
      this.drawLoading(ctx, core, res, timeMs);
      ctx.restore();
      return;
    }

    // 1. Background sky/district art (Home renders its own zero-DOM cream wool-felt room)
    if (core.session.screen !== 'home') {
      this.drawBackdrop(ctx, core, res, timeMs);
    }

    // 2. Safe top status clearance (protects against phone bezel / WeChat capsule)
    this.drawSafeTopBar(ctx, core.session.screen === 'home');

    // 3. Persistent Header on Game / Levels screens (Home uses floating cartoon buttons)
    if (core.session.screen !== 'home') {
      this.drawHeader(ctx, core, res, timeMs);
    }

    // 4. Active Screen
    if (core.session.screen === 'home') {
      this.drawHomeScreen(ctx, core, res, timeMs);
    } else if (core.session.screen === 'game') {
      this.drawGameScreen(ctx, core, res, timeMs);
    } else if (core.session.screen === 'levels') {
      this.drawLevelsScreen(ctx, core, res, timeMs);
    }

    // 5. Overlay Modal
    if (core.session.overlay) {
      this.drawOverlay(ctx, core, res, timeMs);
    }

    // 5.2 Double Reward Time Burst Animation
    if (core.doubleBurstTtl > 0) {
      this.drawDoubleBurstAnimation(ctx, core, timeMs);
    }

    // 5.5 Top-Layer Order-to-Tech Energy Particles & Arrival Sparks
    if (core.orderEnergyParticles.length > 0 || core.orderArrivalSparks.length > 0) {
      this.drawOrderEnergyParticles(ctx, core);
    }

    // 6. Floating Toast
    if (core.toastText && core.toastTtl > 0) {
      this.drawToast(ctx, core, core.toastText);
    }

    if (core.dashboardVisible) {
      this.drawDashboard(ctx, core);
    }

    ctx.restore();
  }

  private drawDashboard(ctx: CanvasRenderingContext2D, core: GameCore): void {
    const p = core.session.progress;
    const mx = 12;
    const my = this.vt + 16;
    const mw = this.vw - 24;
    const mh = this.vh - my - 16;
    ctx.save();
    ctx.fillStyle = 'rgba(3, 10, 20, 0.9)';
    ctx.fillRect(0, 0, this.vw, this.vh);
    core.addRegion({ id: 'dashboard-backdrop', x: 0, y: 0, w: this.vw, h: this.vh, onTap: () => {} });
    this.fillRoundRect(ctx, mx, my, mw, mh, 14, '#0d1b2a', '#38bdf8', 1.6);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#7dd3fc';
    ctx.font = `900 15px ${FONT_FAMILY}`;
    ctx.fillText(' 本地数据看板（开发）', mx + 16, my + 24);
    const dashCloseTex = this.activeRes?.get('icon-close');
    if (dashCloseTex) {
      this.drawAspectImage(ctx, dashCloseTex, mx + mw - 25, my + 22, 26, 26, 111, 112);
    } else {
      this.fillRoundRect(ctx, mx + mw - 38, my + 10, 26, 26, 13, '#1e40af', '#93c5fd', 1.2);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 13px ${FONT_FAMILY}`;
      drawUiIcon(ctx, 'close', mx + mw - 25, my + 23.5, 14);
    }
    core.addRegion({ id: 'dashboard-close', x: mx + mw - 42, y: my + 6, w: 34, h: 34, onTap: () => core.toggleDashboard() });

    const install = p.installDay || '-';
    const active = p.activeDays.length;
    const d1 = p.installDay ? p.activeDays.some((day) => calendarDayDiff(p.installDay, day) === 1) : false;
    const d7 = p.installDay
      ? p.activeDays.filter((day) => { const diff = calendarDayDiff(p.installDay, day); return diff >= 0 && diff < 7; }).length
      : 0;
    const winRate = p.statLevelStarts > 0 ? `${Math.round((p.statLevelWins / p.statLevelStarts) * 100)}%` : '-';
    const adFill = p.statAdRequests > 0 ? `${Math.round((p.statAdSuccess / p.statAdRequests) * 100)}%` : '-';
    const lines = [
      `安装日 ${install} · 活跃 ${active} 天`,
      `D1 活跃 ${d1 ? '是' : '否'} · 首周活跃 ${d7} 天`,
      `关卡 开始 ${p.statLevelStarts} / 胜 ${p.statLevelWins} / 负 ${p.statLevelLoses} / 退 ${p.statLevelQuits} · 胜率 ${winRate}`,
      `广告 请求 ${p.statAdRequests} / 结果 ${p.statAdResults} / 成功 ${p.statAdSuccess} · 填充胜率 ${adFill}`,
      `提示 ${p.statHintUses} 次 · 无尽强化 ${p.statUpgradePicks} 次`,
      `进度 通关 ${p.stars.filter((s) => s > 0).length} 关 · ${p.stars.reduce((a, b) => a + b, 0)} · 无尽最佳 ${p.bestEndless}`,
      `每日 ${p.dailyCleared}/3 · 周签到 ${p.weeklyStreak}/5 · 任务 ${p.questClaimed.length}/7 · 成就 ${p.achievementClaimed.length}/8`,
      `猫窝扩建 Lv.${p.houseExpansionLevel}/6`,
    ];
    ctx.textAlign = 'left';
    ctx.font = `700 10.5px ${FONT_FAMILY}`;
    lines.forEach((line, index) => {
      ctx.fillStyle = index === 0 ? '#bae6fd' : '#cbd5e1';
      ctx.fillText(line, mx + 16, my + 54 + index * 25, mw - 32);
    });
    ctx.fillStyle = '#64748b';
    ctx.font = `600 9px ${FONT_FAMILY}`;
    ctx.fillText('仅本地开发面板；正式留存/漏斗请用微信自定义分析。', mx + 16, my + 54 + lines.length * 25 + 6, mw - 32);
    ctx.restore();
  }

  private drawModalCloseButton(
    ctx: CanvasRenderingContext2D,
    core: GameCore,
    id: string,
    centerX: number,
    y: number,
    width = 175,
    height = 46,
  ): void {
    const x = centerX - width / 2;
    const mintTex = this.activeRes?.get('btn-secondary-mint');
    if (mintTex) {
      this.drawNineSlice(ctx, mintTex, 320, 131, x, y - 2, width, height + 5, 64, 34, 64, 36);
      ctx.textAlign = 'center';
      ctx.font = `900 15px ${FONT_FAMILY}`;
      this.drawOutlinedText(ctx, core.t('close'), centerX, y + height / 2 + 1, '#1b4d38', '#f2fbf5', 2.4);
    } else {
      this.fillRoundRect(ctx, x, y + 5, width, height, height / 2, '#a33905');
      const grad = ctx.createLinearGradient(0, y, 0, y + height + 8);
      grad.addColorStop(0, '#ffa933');
      grad.addColorStop(1, '#e86610');
      this.fillRoundRect(ctx, x, y, width, height, height / 2, grad, '#ffffff', 2.2);
      ctx.textAlign = 'center';
      ctx.font = `900 15px ${FONT_FAMILY}`;
      this.drawOutlinedText(ctx, core.t('close'), centerX, y + height / 2 + 1, '#ffffff', '#7d2902', 3);
    }
    core.addRegion({ id, x: x - 2, y: y - 2, w: width + 4, h: height + 4, onTap: () => core.closeOverlay() });
  }

  private roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  private fillRoundRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    fill: string | CanvasGradient,
    stroke?: string,
    lineWidth = 1.5,
  ): void {
    this.roundRectPath(ctx, x, y, w, h, r);
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
    }
  }

  private drawWrappedText(
    ctx: CanvasRenderingContext2D,
    textStr: string,
    x: number,
    y: number,
    maxWidth: number,
    lineHeight: number,
    maxLines = 2,
  ): void {
    const chars = Array.from(textStr);
    const lines: string[] = [];
    let current = '';
    for (const ch of chars) {
      const testLine = current + ch;
      if (ctx.measureText(testLine).width > maxWidth && current.length > 0) {
        lines.push(current);
        current = ch;
        if (lines.length >= maxLines) break;
      } else {
        current = testLine;
      }
    }
    if (current && lines.length < maxLines) lines.push(current);
    const startY = y - ((lines.length - 1) * lineHeight) / 2;
    lines.forEach((line, idx) => {
      ctx.fillText(line, x, startY + idx * lineHeight);
    });
  }

  private drawOutlinedText(
    ctx: CanvasRenderingContext2D,
    label: string,
    x: number,
    y: number,
    fill: string,
    stroke: string,
    strokeW: number,
    maxWidth?: number,
  ): void {
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = stroke;
    ctx.lineWidth = strokeW;
    ctx.fillStyle = fill;
    if (maxWidth !== undefined) {
      ctx.strokeText(label, x, y, maxWidth);
      ctx.fillText(label, x, y, maxWidth);
    } else {
      ctx.strokeText(label, x, y);
      ctx.fillText(label, x, y);
    }
    ctx.restore();
  }

  private drawCartoonIconButton(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    size: number,
    topColor: string,
    botColor: string,
    lipColor: string,
    iconKind: 'help' | 'workshop' | 'sound-on' | 'sound-off' | 'settings' | 'award' | 'tech' | 'daily-progress' | 'daily-ready' | 'daily-done' | 'editor',
    extraCount = 0,
  ): void {
    this.fillRoundRect(ctx, x, y + 3, size, size, 12, lipColor);
    const grad = ctx.createLinearGradient(x, y, x, y + size);
    grad.addColorStop(0, topColor);
    grad.addColorStop(1, botColor);
    this.fillRoundRect(ctx, x, y, size, size, 12, grad, '#fff7e6', 2);
    // Subtle top gloss
    this.fillRoundRect(ctx, x + 5, y + 3, size - 10, size * 0.28, 5, 'rgba(255,255,255,0.32)');
    this.drawHomeVectorIcon(ctx, iconKind, x + size / 2, y + size / 2 + 0.5, size * 0.58, extraCount);
  }

  private drawHomeVectorIcon(
    ctx: CanvasRenderingContext2D,
    kind:
      | 'help'
      | 'workshop'
      | 'sound-on'
      | 'sound-off'
      | 'settings'
      | 'award'
      | 'tech'
      | 'levels'
      | 'endless'
      | 'daily-progress'
      | 'daily-ready'
      | 'daily-done'
      | 'leaderboard'
      | 'play'
      | 'editor',
    cx: number,
    cy: number,
    size: number,
    extraCount = 0,
  ): void {
    ctx.save();
    ctx.translate(cx, cy);
    const s = size / 24;
    ctx.scale(s, s);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (kind === 'award') {
      // Medal with ribbon
      ctx.fillStyle = '#fde047';
      ctx.strokeStyle = '#92400e';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, -2, 7.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#b45309';
      ctx.beginPath();
      ctx.moveTo(-5, 4);
      ctx.lineTo(-8.5, 11);
      ctx.lineTo(-2.2, 9.2);
      ctx.lineTo(1.8, 11);
      ctx.lineTo(5, 4);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#fffdf5';
      ctx.beginPath();
      ctx.arc(0, -2, 3.2, 0, Math.PI * 2);
      ctx.fill();
    } else if (kind === 'tech') {
      // Circuit Tech Tree branch emblem
      ctx.strokeStyle = '#064e3b';
      ctx.lineWidth = 4.0;
      ctx.beginPath();
      ctx.moveTo(0, 8.5);
      ctx.lineTo(0, -6.5);
      ctx.moveTo(0, 2);
      ctx.lineTo(-6.2, -3.2);
      ctx.moveTo(0, 0);
      ctx.lineTo(6.2, -4.5);
      ctx.stroke();

      ctx.strokeStyle = '#ecfdf5';
      ctx.lineWidth = 2.0;
      ctx.stroke();

      const techNodes: [number, number, string][] = [
        [0, 8.5, '#fde047'],
        [0, -7.2, '#fde047'],
        [-6.5, -3.5, '#7dd3fc'],
        [6.5, -4.8, '#fde047'],
      ];
      for (const [nx, ny, col] of techNodes) {
        ctx.fillStyle = col;
        ctx.strokeStyle = '#064e3b';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(nx, ny, 3.1, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    } else if (kind === 'settings') {
      // Simple gear: outer teeth + inner ring
      ctx.fillStyle = 'rgba(255, 251, 235, 0.2)';
      ctx.beginPath();
      ctx.arc(0, 0, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0c4a6e';
      ctx.lineWidth = 4.4;
      for (let i = 0; i < 8; i++) {
        const a = (Math.PI * 2 * i) / 8;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 7.2, Math.sin(a) * 7.2);
        ctx.lineTo(Math.cos(a) * 10.2, Math.sin(a) * 10.2);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(0, 0, 6.2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#fffdf5';
      ctx.lineWidth = 2.4;
      for (let i = 0; i < 8; i++) {
        const a = (Math.PI * 2 * i) / 8;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 7.4, Math.sin(a) * 7.4);
        ctx.lineTo(Math.cos(a) * 10, Math.sin(a) * 10);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(0, 0, 6.2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#0c4a6e';
      ctx.beginPath();
      ctx.arc(0, 0, 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(0, 0, 1.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (kind === 'help') {
      // Glowing circuit question badge
      ctx.fillStyle = 'rgba(255, 251, 235, 0.22)';
      ctx.beginPath();
      ctx.arc(0, 0, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0c4a6e';
      ctx.lineWidth = 4.6;
      ctx.beginPath();
      ctx.arc(0, -3.5, 4.3, Math.PI * 0.9, Math.PI * 0.2);
      ctx.quadraticCurveTo(0, 2.2, 0, 3.6);
      ctx.stroke();
      ctx.strokeStyle = '#fffdf5';
      ctx.lineWidth = 2.6;
      ctx.stroke();
      ctx.fillStyle = '#0c4a6e';
      ctx.beginPath();
      ctx.arc(0, 8.2, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(0, 8.2, 1.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (kind === 'workshop') {
      // Cat-ear Attic Cottage icon matching electric cat style
      ctx.fillStyle = '#fff8e1';
      ctx.strokeStyle = '#5c2d06';
      ctx.lineWidth = 1.9;
      // Cat ears on roof
      ctx.beginPath();
      ctx.moveTo(-7.5, -3.5);
      ctx.lineTo(-6, -10.5);
      ctx.lineTo(-1.8, -6.8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(7.5, -3.5);
      ctx.lineTo(6, -10.5);
      ctx.lineTo(1.8, -6.8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Cottage body
      ctx.fillStyle = '#fffbeb';
      ctx.beginPath();
      ctx.moveTo(-8.5, -1);
      ctx.lineTo(0, -8.5);
      ctx.lineTo(8.5, -1);
      ctx.lineTo(7.2, -1);
      ctx.lineTo(7.2, 8.8);
      ctx.lineTo(-7.2, 8.8);
      ctx.lineTo(-7.2, -1);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Glowing amber attic window
      ctx.fillStyle = '#f59e0b';
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(0, 3.6, 3.4, Math.PI, 0);
      ctx.lineTo(3.4, 8.6);
      ctx.lineTo(-3.4, 8.6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (kind === 'sound-on' || kind === 'sound-off') {
      ctx.fillStyle = kind === 'sound-on' ? '#fffdf5' : '#f1f5f9';
      ctx.strokeStyle = kind === 'sound-on' ? '#1e3a8a' : '#475569';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(-8.5, -3.2);
      ctx.lineTo(-4.2, -3.2);
      ctx.lineTo(1.2, -7.8);
      ctx.lineTo(1.2, 7.8);
      ctx.lineTo(-4.2, 3.2);
      ctx.lineTo(-8.5, 3.2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      if (kind === 'sound-on') {
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 2.1;
        ctx.beginPath();
        ctx.arc(2.8, 0, 4.6, -0.78, 0.78);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(2.8, 0, 8.2, -0.72, 0.72);
        ctx.stroke();
      } else {
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(4.2, -4.4);
        ctx.lineTo(10.2, 4.4);
        ctx.moveTo(10.2, -4.4);
        ctx.lineTo(4.2, 4.4);
        ctx.stroke();
      }
    } else if (kind === 'levels') {
      // 2x2 Connected Circuit Map Nodes
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-6, -5.5);
      ctx.lineTo(6, -5.5);
      ctx.lineTo(6, 5.5);
      ctx.lineTo(-6, 5.5);
      ctx.stroke();
      const nodes: [number, number, string][] = [
        [-6, -5.5, '#fde047'],
        [6, -5.5, '#38bdf8'],
        [6, 5.5, '#fde047'],
        [-6, 5.5, '#fb923c'],
      ];
      for (const [nx, ny, fill] of nodes) {
        ctx.fillStyle = fill;
        ctx.strokeStyle = '#163859';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(nx, ny, 3.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    } else if (kind === 'endless') {
      // Twin-loop Infinity Voltage Wire
      ctx.strokeStyle = '#163859';
      ctx.lineWidth = 4.6;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(3.5, -7, 10.5, -7, 10.5, 0);
      ctx.bezierCurveTo(10.5, 7, 3.5, 7, 0, 0);
      ctx.bezierCurveTo(-3.5, -7, -10.5, -7, -10.5, 0);
      ctx.bezierCurveTo(-10.5, 7, -3.5, 7, 0, 0);
      ctx.stroke();
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      // Center lightning spark
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#b45309';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(1.2, -5.8);
      ctx.lineTo(-2.6, 0.4);
      ctx.lineTo(0.4, 0.4);
      ctx.lineTo(-1.2, 5.8);
      ctx.lineTo(2.6, -0.4);
      ctx.lineTo(-0.4, -0.4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (kind === 'daily-progress') {
      // Electrician Work-Order Clipboard with 3 stage dots
      ctx.fillStyle = '#fffbeb';
      ctx.strokeStyle = '#163859';
      ctx.lineWidth = 1.7;
      this.roundRectPath(ctx, -7.8, -7.8, 15.6, 17.2, 3);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#f59e0b';
      this.roundRectPath(ctx, -4, -10, 8, 4.2, 1.5);
      ctx.fill();
      ctx.stroke();
      for (let i = 0; i < 3; i++) {
        const ry = -2.2 + i * 4.6;
        ctx.fillStyle = i < extraCount ? '#22c55e' : '#cbd5e1';
        ctx.beginPath();
        ctx.arc(-4.1, ry, 1.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = i < extraCount ? '#15803d' : '#64748b';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(-1, ry);
        ctx.lineTo(4.8, ry);
        ctx.stroke();
      }
    } else if (kind === 'daily-ready') {
      // Glowing Supply Chest
      ctx.fillStyle = '#f59e0b';
      ctx.strokeStyle = '#451a03';
      ctx.lineWidth = 1.6;
      this.roundRectPath(ctx, -9, -3.5, 18, 12.5, 2.5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fbbf24';
      this.roundRectPath(ctx, -9.8, -8.5, 19.6, 6, 2.5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fef08a';
      this.roundRectPath(ctx, -2.2, -4.5, 4.4, 4.6, 1.2);
      ctx.fill();
      ctx.stroke();
    } else if (kind === 'daily-done') {
      // Emerald Checkmark Seal
      ctx.fillStyle = '#34d399';
      ctx.strokeStyle = '#064e3b';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(0, 0, 9.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(-4.2, 0.2);
      ctx.lineTo(-1, 3.6);
      ctx.lineTo(4.8, -3.4);
      ctx.stroke();
    } else if (kind === 'leaderboard') {
      // Golden Champion Trophy with Star
      ctx.fillStyle = '#fde047';
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 1.6;
      // Handles
      ctx.beginPath();
      ctx.arc(-6.8, -3.2, 3.2, Math.PI * 0.5, Math.PI * 1.5);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(6.8, -3.2, 3.2, -Math.PI * 0.5, Math.PI * 0.5);
      ctx.stroke();
      // Cup
      ctx.beginPath();
      ctx.moveTo(-6.2, -8);
      ctx.lineTo(6.2, -8);
      ctx.quadraticCurveTo(6.2, 2, 0, 3.5);
      ctx.quadraticCurveTo(-6.2, 2, -6.2, -8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Stem & base
      ctx.fillRect(-1.6, 3.5, 3.2, 4.2);
      this.roundRectPath(ctx, -5.4, 7.2, 10.8, 3, 1.2);
      ctx.fill();
      ctx.stroke();
    } else if (kind === 'play') {
      // Play badge with subtle lightning glow
      ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
      ctx.beginPath();
      ctx.arc(0, 0, 10.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fffdf5';
      ctx.strokeStyle = '#7d2902';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-3.6, -5.8);
      ctx.lineTo(6.4, 0);
      ctx.lineTo(-3.6, 5.8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (kind === 'editor') {
      // Blueprint grid with glowing elbow wire & drafting stylus
      ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
      this.roundRectPath(ctx, -9, -9, 18, 18, 3.5);
      ctx.fill();
      ctx.strokeStyle = '#ecfdf5';
      ctx.lineWidth = 1.7;
      ctx.stroke();
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(-5.2, -3.2);
      ctx.lineTo(0, -3.2);
      ctx.lineTo(0, 4.2);
      ctx.lineTo(5.2, 4.2);
      ctx.stroke();
      ctx.fillStyle = '#fde047';
      ctx.strokeStyle = '#064e3b';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(-5.2, -3.2, 2.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#7dd3fc';
      ctx.beginPath();
      ctx.arc(5.2, 4.2, 2.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawStarShape(ctx: CanvasRenderingContext2D, cx: number, cy: number, outerR: number, innerR: number, fill: string, stroke?: string): void {
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? outerR : innerR;
      const angle = (Math.PI / 5) * i - Math.PI / 2;
      const px = cx + Math.cos(angle) * r;
      const py = cy + Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawFourPointSparkle(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    outerR: number,
    innerR: number,
    rot: number,
    fill: string,
  ): void {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const r = i % 2 === 0 ? outerR : innerR;
      const angle = (Math.PI / 4) * i;
      const px = Math.cos(angle) * r;
      const py = Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(0.8, innerR * 0.55), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawHouseParticleLayer(ctx: CanvasRenderingContext2D, core: GameCore): void {
    if (core.houseParticles.length === 0) return;
    ctx.save();
    for (const hp of core.houseParticles) {
      const lifeRatio = Math.max(0, Math.min(1, hp.ttl / hp.maxTtl));
      const progress = 1 - lifeRatio;
      const alpha = Math.max(0, Math.min(1, lifeRatio * 1.45));
      ctx.globalAlpha = alpha;

      if (hp.kind === 'ring') {
        const radius = Math.max(4, hp.size * (0.28 + 0.92 * progress));
        ctx.strokeStyle = hp.color;
        ctx.lineWidth = Math.max(0.9, 2.8 * lifeRatio);
        ctx.beginPath();
        ctx.arc(hp.x, hp.y, radius, 0, Math.PI * 2);
        ctx.stroke();
      } else if (hp.kind === 'glow') {
        const radius = Math.max(6, hp.size * (0.7 + 0.45 * progress));
        const glow = ctx.createRadialGradient(hp.x, hp.y, 1, hp.x, hp.y, radius);
        glow.addColorStop(0, '#ffffff');
        glow.addColorStop(0.28, hp.color);
        glow.addColorStop(0.65, hp.glowColor);
        glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(hp.x, hp.y, radius, 0, Math.PI * 2);
        ctx.fill();
      } else if (hp.kind === 'star') {
        ctx.save();
        ctx.translate(hp.x, hp.y);
        ctx.rotate(hp.rot);
        this.drawStarShape(ctx, 0, 0, hp.size * 1.4, hp.size * 0.55, hp.color, '#ffffff');
        ctx.restore();
      } else if (hp.kind === 'sparkle') {
        this.drawFourPointSparkle(ctx, hp.x, hp.y, hp.size * 1.5, hp.size * 0.34, hp.rot, hp.color);
      } else {
        const orbR = Math.max(2, hp.size * 0.72);
        const orbGrad = ctx.createRadialGradient(hp.x, hp.y, 0.5, hp.x, hp.y, orbR * 2.1);
        orbGrad.addColorStop(0, '#ffffff');
        orbGrad.addColorStop(0.35, hp.color);
        orbGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = orbGrad;
        ctx.beginPath();
        ctx.arc(hp.x, hp.y, orbR * 2.1, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  private drawOrderEnergyParticles(ctx: CanvasRenderingContext2D, core: GameCore): void {
    ctx.save();
    for (const op of core.orderEnergyParticles) {
      if (op.delay > 0) continue;
      const alpha = op.arrived ? Math.max(0, Math.min(1, op.fadeTtl / 0.14)) : 1;
      ctx.globalAlpha = alpha;

      // Comet trail
      if (op.trail.length >= 2) {
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (let i = 1; i < op.trail.length; i++) {
          const prev = op.trail[i - 1];
          const curr = op.trail[i];
          const segRatio = i / (op.trail.length - 1);
          ctx.globalAlpha = alpha * segRatio * 0.72;
          ctx.strokeStyle = i === op.trail.length - 1 ? '#ffffff' : op.color;
          ctx.lineWidth = Math.max(1.2, op.size * 1.15 * segRatio);
          ctx.beginPath();
          ctx.moveTo(prev.x, prev.y);
          ctx.lineTo(curr.x, curr.y);
          ctx.stroke();
        }
        ctx.restore();
      }

      if (!op.arrived) {
        ctx.globalAlpha = alpha;
        const glowR = op.size * 2.5;
        const grad = ctx.createRadialGradient(op.x, op.y, 0.5, op.x, op.y, glowR);
        grad.addColorStop(0, '#ffffff');
        grad.addColorStop(0.35, op.color);
        grad.addColorStop(0.75, op.glowColor);
        grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(op.x, op.y, glowR, 0, Math.PI * 2);
        ctx.fill();

        this.drawFourPointSparkle(ctx, op.x, op.y, op.size * 1.45, op.size * 0.36, op.elapsed * 7, '#ffffff');
      }
    }

    for (const sp of core.orderArrivalSparks) {
      const lifeRatio = Math.max(0, Math.min(1, sp.ttl / sp.maxTtl));
      const progress = 1 - lifeRatio;
      ctx.globalAlpha = Math.max(0, Math.min(1, lifeRatio * 1.45));
      if (sp.kind === 'ring') {
        const radius = Math.max(6, sp.size * (0.35 + 0.95 * progress));
        ctx.strokeStyle = sp.color;
        ctx.lineWidth = Math.max(1.1, 3.0 * lifeRatio);
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, radius, 0, Math.PI * 2);
        ctx.stroke();
      } else if (sp.kind === 'star') {
        ctx.save();
        ctx.translate(sp.x, sp.y);
        ctx.rotate(sp.rot);
        this.drawStarShape(ctx, 0, 0, sp.size * 1.35, sp.size * 0.52, sp.color, '#ffffff');
        ctx.restore();
      } else {
        this.drawFourPointSparkle(ctx, sp.x, sp.y, sp.size * 1.45, sp.size * 0.34, sp.rot, sp.color);
      }
    }
    ctx.restore();
  }

  private drawCatEmblem(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
    ctx.save();
    ctx.translate(cx, cy);
    // Ears
    ctx.fillStyle = '#f3a3a8';
    ctx.strokeStyle = '#244765';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-r * 0.65, -r * 0.25);
    ctx.lineTo(-r * 0.45, -r * 0.92);
    ctx.lineTo(-r * 0.05, -r * 0.55);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(r * 0.65, -r * 0.25);
    ctx.lineTo(r * 0.45, -r * 0.92);
    ctx.lineTo(r * 0.05, -r * 0.55);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Head circle
    ctx.fillStyle = '#ffd966';
    ctx.beginPath();
    ctx.arc(0, r * 0.08, r * 0.78, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Eyes
    ctx.fillStyle = '#244765';
    ctx.beginPath();
    ctx.arc(-r * 0.26, r * 0.05, r * 0.1, 0, Math.PI * 2);
    ctx.arc(r * 0.26, r * 0.05, r * 0.1, 0, Math.PI * 2);
    ctx.fill();

    // Lightning bolt badge
    ctx.strokeStyle = '#ea580c';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(r * 0.48, -r * 0.56);
    ctx.lineTo(r * 0.22, -r * 0.1);
    ctx.lineTo(r * 0.5, -r * 0.1);
    ctx.lineTo(r * 0.26, r * 0.36);
    ctx.stroke();
    ctx.restore();
  }

  private drawTiledPattern(
    ctx: CanvasRenderingContext2D,
    tex: CanvasImageSource,
    tileW: number,
    tileH: number,
  ): void {
    if (tileW <= 0 || tileH <= 0) return;
    ctx.save();
    for (let y = 0; y < this.vh; y += tileH) {
      for (let x = 0; x < this.vw; x += tileW) {
        ctx.drawImage(tex, x, y, tileW, tileH);
      }
    }
    ctx.restore();
  }

  private drawNineSlice(
    ctx: CanvasRenderingContext2D,
    tex: CanvasImageSource,
    srcW: number,
    srcH: number,
    x: number,
    y: number,
    w: number,
    h: number,
    sl: number,
    st: number,
    sr: number,
    sb: number,
  ): void {
    const actualW = (tex as { width?: number }).width || srcW;
    const actualH = (tex as { height?: number }).height || srcH;
    const sx = actualW / srcW;
    const sy = actualH / srcH;
    const sL = Math.round(sl * sx);
    const sT = Math.round(st * sy);
    const sR = Math.round(sr * sx);
    const sB = Math.round(sb * sy);

    const cornerScale = Math.min(1, w / (sl + sr + 16), (h / Math.max(1, srcH)) * 1.15, h / (st + sb + 12));
    const dl = sl * cornerScale;
    const dt = st * cornerScale;
    const dr = sr * cornerScale;
    const db = sb * cornerScale;
    const swMid = Math.max(1, actualW - sL - sR);
    const shMid = Math.max(1, actualH - sT - sB);
    const dwMid = Math.max(0, w - dl - dr);
    const dhMid = Math.max(0, h - dt - db);

    // Top row
    ctx.drawImage(tex, 0, 0, sL, sT, x, y, dl, dt);
    if (dwMid > 0) ctx.drawImage(tex, sL, 0, swMid, sT, x + dl, y, dwMid, dt);
    ctx.drawImage(tex, actualW - sR, 0, sR, sT, x + w - dr, y, dr, dt);
    // Middle row
    if (dhMid > 0) {
      ctx.drawImage(tex, 0, sT, sL, shMid, x, y + dt, dl, dhMid);
      if (dwMid > 0) ctx.drawImage(tex, sL, sT, swMid, shMid, x + dl, y + dt, dwMid, dhMid);
      ctx.drawImage(tex, actualW - sR, sT, sR, shMid, x + w - dr, y + dt, dr, dhMid);
    }
    // Bottom row
    ctx.drawImage(tex, 0, actualH - sB, sL, sB, x, y + h - db, dl, db);
    if (dwMid > 0) ctx.drawImage(tex, sL, actualH - sB, swMid, sB, x + dl, y + h - db, dwMid, db);
    ctx.drawImage(tex, actualW - sR, actualH - sB, sR, sB, x + w - dr, y + h - db, dr, db);
  }

  private drawAspectImage(
    ctx: CanvasRenderingContext2D,
    tex: CanvasImageSource,
    cx: number,
    cy: number,
    maxW: number,
    maxH: number,
    naturalW: number,
    naturalH: number,
  ): void {
    const scale = Math.min(maxW / Math.max(1, naturalW), maxH / Math.max(1, naturalH));
    const dw = naturalW * scale;
    const dh = naturalH * scale;
    ctx.drawImage(tex, cx - dw / 2, cy - dh / 2, dw, dh);
  }

  private drawShardBadgeIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number): void {
    const tex = this.activeRes?.get('icon-shard');
    if (tex) {
      this.drawAspectImage(ctx, tex, cx, cy, size + 2, size + 2, 112, 95);
    } else {
      drawUiIcon(ctx, 'shard', cx, cy, size);
    }
  }

  private drawToolBadgeIcon(
    ctx: CanvasRenderingContext2D,
    kind: string,
    fallbackIcon: UiIconName,
    cx: number,
    cy: number,
    texSize: number,
    fallbackSize: number,
  ): void {
    const spec = kind === 'drill'
      ? { key: 'icon-tool-drill', nw: 107, nh: 128 }
      : kind === 'wrench'
        ? { key: 'icon-tool-wrench', nw: 128, nh: 128 }
        : kind === 'patch'
          ? { key: 'icon-tool-patch', nw: 105, nh: 128 }
          : null;
    const tex = spec ? this.activeRes?.get(spec.key) : undefined;
    if (tex && spec) {
      this.drawAspectImage(ctx, tex, cx, cy, texSize, texSize, spec.nw, spec.nh);
    } else {
      drawUiIcon(ctx, fallbackIcon, cx, cy, fallbackSize);
    }
  }

  private drawLockBadgeIcon(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    size: number,
    fallbackOpts?: { fill?: string; stroke?: string; accent?: string },
  ): void {
    const tex = this.activeRes?.get('icon-lock');
    if (tex) {
      this.drawAspectImage(ctx, tex, cx, cy, size + 2, size + 2, 114, 128);
    } else {
      drawUiIcon(ctx, 'lock', cx, cy, size, fallbackOpts);
    }
  }

  private drawFeltPillBg(
    ctx: CanvasRenderingContext2D,
    key: 'btn-secondary-mint' | 'btn-secondary-blue' | 'btn-disabled-grey',
    x: number,
    y: number,
    w: number,
    h: number,
  ): boolean {
    const tex = this.activeRes?.get(key);
    if (!tex) return false;
    this.drawNineSlice(ctx, tex, 320, 131, x - 1, y - 2, w + 2, h + 5, 64, 34, 64, 36);
    return true;
  }

  private drawFeltCloseCornerIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, size = 24): void {
    const tex = this.activeRes?.get('icon-close');
    if (tex) {
      this.drawAspectImage(ctx, tex, cx, cy, size, size, 111, 112);
    } else {
      this.fillRoundRect(ctx, cx - 13, cy - 13, 26, 26, 8, '#fee2e2', '#ef4444', 1.3);
      drawUiIcon(ctx, 'close', cx, cy, 13);
    }
  }

  private drawCatSprite(
    ctx: CanvasRenderingContext2D,
    pose: CatPoseId,
    accId: string,
    outfitId: string,
    x: number,
    y: number,
    size: number,
    timeMs: number,
    toolAction?: CatToolActionState,
    weatherMood?: CatWeatherMood,
    shockKind?: CatShockKind | null,
    preferPose = false,
    animId?: string,
    reducedMotion = false,
  ): void {
    drawVectorCat(ctx, {
      pose,
      accessory: accId,
      outfit: outfitId,
      x,
      y,
      size,
      timeMs,
      toolAction,
      weatherMood,
      shockKind,
      preferPose,
      animId,
      reducedMotion,
      getTexture: this.activeRes ? (key: string) => this.activeRes!.get(key) : undefined,
    });
  }

  private drawLoading(ctx: CanvasRenderingContext2D, core: GameCore, res: ResourceManager, timeMs: number): void {
    const cx = this.vw / 2;
    const cy = this.vh * 0.40;
    const t = timeMs / 1000;
    const reduced = core.session.progress.reducedMotion;

    // 1. Warm cream wool-felt backdrop (bg-pattern-cream.jpg tiled, solid cream fallback)
    const cream = ctx.createLinearGradient(0, 0, 0, this.vh);
    cream.addColorStop(0, '#fdf9ef');
    cream.addColorStop(0.55, '#faf2df');
    cream.addColorStop(1, '#f4e6cb');
    ctx.fillStyle = cream;
    ctx.fillRect(0, 0, this.vw, this.vh);

    const bgTex = res.get('bg-pattern-cream');
    if (bgTex) {
      this.drawTiledPattern(ctx, bgTex, 256, 256);
      const veil = ctx.createLinearGradient(0, 0, 0, this.vh);
      veil.addColorStop(0, 'rgba(255, 251, 240, 0.28)');
      veil.addColorStop(0.6, 'rgba(255, 248, 232, 0.08)');
      veil.addColorStop(1, 'rgba(245, 226, 192, 0.34)');
      ctx.fillStyle = veil;
      ctx.fillRect(0, 0, this.vw, this.vh);
    }

    // Soft floating warm felt sparkles
    for (let s = 0; s < 12; s++) {
      const sx = 24 + ((s * 67) % Math.max(80, this.vw - 48));
      const sy = this.vt + 36 + ((s * 49) % Math.max(80, Math.floor(this.vh * 0.42)));
      const alpha = reduced ? 0.5 : 0.25 + 0.45 * Math.abs(Math.sin(t * 1.8 + s * 1.1));
      ctx.fillStyle = s % 2 === 0 ? `rgba(245, 158, 11, ${alpha.toFixed(2)})` : `rgba(234, 88, 12, ${(alpha * 0.7).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, s % 3 === 0 ? 2.4 : 1.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. Warm felt halo + knitted cat-bed stage under Orange the Cat
    const stageY = cy + 44;
    const aura = ctx.createRadialGradient(cx, cy - 10, 12, cx, cy - 10, 134);
    aura.addColorStop(0, 'rgba(253, 224, 71, 0.46)');
    aura.addColorStop(0.55, 'rgba(245, 158, 11, 0.16)');
    aura.addColorStop(1, 'rgba(245, 158, 11, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(cx, cy - 10, 134, 0, Math.PI * 2);
    ctx.fill();

    const bedTex = res.get('cat-bed');
    if (bedTex) {
      const bedW = 148;
      const bedH = Math.round(bedW * (217 / 360));
      ctx.drawImage(bedTex, cx - bedW / 2, stageY - bedH * 0.56 + 10, bedW, bedH);
    } else {
      ctx.fillStyle = '#d9b589';
      ctx.beginPath();
      ctx.ellipse(cx, stageY + 5, 62, 15, 0, 0, Math.PI * 2);
      ctx.fill();
      this.fillRoundRect(ctx, cx - 58, stageY - 12, 116, 26, 13, '#fffaf0', '#dfb56b', 2);
    }

    // Hero Orange Cat (paws grounded on cat-bed, organic breathing from sole pivot)
    const p = core.session.progress;
    const loadCatSize = 128;
    const loadCatTop = stageY - Math.round(loadCatSize * 0.916) + 2;
    this.drawCatSprite(
      ctx,
      'wave',
      p.catAccessory,
      p.catOutfit,
      cx - loadCatSize / 2,
      loadCatTop,
      loadCatSize,
      timeMs,
      undefined,
      undefined,
      undefined,
      false,
      'loading-cat',
      reduced,
    );

    const starBob = reduced ? 0 : Math.sin(t * 2.2) * 2.2;
    this.drawStarShape(ctx, cx - 68, cy - 52 + starBob, 8, 3.4, '#fef08a', '#d97706');
    this.drawStarShape(ctx, cx + 70, cy - 38 - starBob, 6.5, 2.8, '#fdba74', '#ea580c');

    // 3. Handcrafted Wool-Felt Main Logo (logo-main.png with warm outlined title fallback)
    const logoTex = res.get('logo-main');
    const titleY = stageY + 56;
    if (logoTex) {
      const logoW = Math.min(246, this.vw - 64);
      const logoH = Math.round(logoW * (199 / 520));
      ctx.drawImage(logoTex, cx - logoW / 2, stageY + 18, logoW, logoH);
    } else {
      ctx.textAlign = 'center';
      ctx.font = `900 28px ${FONT_FAMILY}`;
      this.drawOutlinedText(ctx, core.t('gameTitle'), cx, titleY, '#78350f', '#fffbeb', 4.5);
    }

    const subY = logoTex ? stageY + 18 + Math.round(Math.min(246, this.vw - 64) * (199 / 520)) + 10 : titleY + 24;
    this.fillRoundRect(ctx, cx - 118, subY, 236, 25, 12.5, 'rgba(255, 250, 238, 0.94)', '#dfb56b', 1.4);
    const boltTex = res.get('icon-bolt');
    if (boltTex) {
      this.drawAspectImage(ctx, boltTex, cx - 98, subY + 12.5, 14, 14, 60, 88);
    } else {
      drawUiIcon(ctx, 'bolt', cx - 98, subY + 12.5, 12);
    }
    ctx.fillStyle = '#78350f';
    ctx.font = `800 11.5px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText(core.t('splashSubtitle'), cx + 6, subY + 13, 200);

    // 4. Warm Caramel-Orange Loading Progress Bar + Spark Tip
    const barW = Math.min(236, this.vw - 72);
    const barH = 12;
    const barX = (this.vw - barW) / 2;
    const barY = subY + 42;
    const timePct = core.splashActive
      ? Math.min(1, core.splashElapsedSec / Math.max(0.1, core.splashDurationSec))
      : res.progress;
    const pct = Math.max(0.06, Math.min(1, Math.max(res.progress * 0.45, timePct)));

    this.fillRoundRect(ctx, barX, barY, barW, barH, 6, 'rgba(255, 250, 238, 0.96)', '#d9a42e', 1.5);
    const fillW = Math.max(14, (barW - 4) * pct);
    const fillGrad = ctx.createLinearGradient(barX, barY, barX + fillW, barY);
    fillGrad.addColorStop(0, '#fbbf24');
    fillGrad.addColorStop(1, '#f97316');
    this.fillRoundRect(ctx, barX + 2, barY + 2, fillW, barH - 4, 4, fillGrad);

    const tipX = barX + 2 + fillW;
    const tipY = barY + barH / 2;
    ctx.fillStyle = 'rgba(251, 191, 36, 0.48)';
    ctx.beginPath();
    ctx.arc(tipX, tipY, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fffbeb';
    ctx.beginPath();
    ctx.arc(tipX, tipY, 2.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = core.loadError ? '#b91c1c' : '#854d0e';
    ctx.font = `700 12px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    const statusText = core.loadError
      ? core.t('loadError')
      : `${core.t('splashLoading')} ${Math.round(pct * 100)}%`;
    ctx.fillText(statusText, cx, barY + 28);

    // 5. Top-right Skip pill button unlocked after 0.6s on first boot
    if (core.canSkipSplash()) {
      const skipW = 70;
      const skipH = 28;
      const skipX = this.vw - skipW - 16;
      const skipY = this.vt + 12;
      this.fillRoundRect(ctx, skipX, skipY, skipW, skipH, 14, 'rgba(255, 250, 238, 0.95)', '#d97706', 1.6);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#92400e';
      ctx.font = `900 12px ${FONT_FAMILY}`;
      ctx.fillText(core.t('splashSkip'), skipX + skipW / 2, skipY + skipH / 2 + 0.5);
      core.addRegion({
        id: 'splash-skip',
        x: skipX - 4,
        y: skipY - 4,
        w: skipW + 8,
        h: skipH + 8,
        cursor: 'pointer',
        onTap: () => core.skipSplash(),
      });
    }
  }

  private drawBackdrop(ctx: CanvasRenderingContext2D, core: GameCore, res: ResourceManager, timeMs: number): void {
    const theme = core.currentTheme();
    const order = ['street', 'campus', 'station', 'square'];
    const regIdx = Math.max(0, order.indexOf(theme));
    const bg = res.get(`background-${theme}`);
    if (bg) {
      const sized = bg as { width?: number; height?: number };
      const imgW = sized.width || 450;
      const imgH = sized.height || 800;
      const scale = Math.max(this.vw / imgW, this.vh / imgH);
      const dw = imgW * scale;
      const dh = imgH * scale;
      ctx.drawImage(bg, (this.vw - dw) / 2, (this.vh - dh) / 2, dw, dh);
    } else {
      ctx.fillStyle = '#f5eedc';
      ctx.fillRect(0, 0, this.vw, this.vh);
      const bgTex = res.get('bg-pattern-cream');
      if (bgTex) this.drawTiledPattern(ctx, bgTex, 256, 256);
    }
    void regIdx;

    // Theme + Mapped Weather Backdrop grade (keeps visual lighting/particles strictly aligned with weather state)
    const backdrop = core.getWeatherBackdrop();
    if (theme === 'storm') {
      ctx.fillStyle = 'rgba(10, 18, 44, 0.44)';
      ctx.fillRect(0, 0, this.vw, this.vh);
    } else {
      ctx.fillStyle = backdrop.backdropTint;
      ctx.fillRect(0, 0, this.vw, this.vh);
      ctx.fillStyle = backdrop.weatherWash;
      ctx.fillRect(0, 0, this.vw, this.vh);
    }
    this.drawWeather(ctx, theme, backdrop, core.session.progress.reducedMotion, timeMs);
  }

  private drawWeather(
    ctx: CanvasRenderingContext2D,
    theme: string,
    backdrop: WeatherBackdropSpec,
    reducedMotion: boolean,
    timeMs: number,
  ): void {
    if (reducedMotion) return;
    const t = timeMs / 1000;
    const mode = theme === 'storm' ? 'rain' : backdrop.particleMode;
    const hasLightning = theme === 'storm' || backdrop.lightning;
    ctx.save();
    if (mode === 'rain') {
      // Rain streaks + occasional distant lightning.
      ctx.strokeStyle = backdrop.key === 'rain' ? 'rgba(186, 230, 253, 0.45)' : 'rgba(196, 224, 255, 0.35)';
      ctx.lineWidth = backdrop.key === 'rain' ? 1.25 : 1;
      const count = backdrop.key === 'rain' ? 58 : 46;
      for (let i = 0; i < count; i++) {
        const x = ((i * 97 + t * 145) % (this.vw + 40)) - 20;
        const y = ((i * 151 + t * 650) % (this.vh + 80)) - 40;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x - 6, y + 16);
        ctx.stroke();
      }
      if (hasLightning) {
        const flash = Math.sin(t * (theme === 'storm' || backdrop.key === 'rain' ? 2.4 : 1.7));
        if (flash > (theme === 'storm' ? 0.985 : 0.993)) {
          ctx.fillStyle = `rgba(214, 235, 255, ${(flash - 0.992) * 38})`;
          ctx.fillRect(0, 0, this.vw, this.vh);
        }
      }
    } else if (mode === 'snow') {
      // Drifting soft snowflakes across gameplay backdrop
      for (let i = 0; i < 42; i++) {
        const x = ((i * 83 + Math.sin(t * 0.9 + i) * 20 + t * 14) % (this.vw + 20)) - 10;
        const y = ((i * 119 + t * (44 + (i % 3) * 14)) % (this.vh + 20)) - 10;
        const r = 1.6 + (i % 3) * 0.9;
        ctx.fillStyle = i % 3 === 0 ? 'rgba(224, 242, 254, 0.78)' : 'rgba(255, 255, 255, 0.65)';
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (mode === 'sunbeams') {
      // Warm sunlit dust motes
      for (let i = 0; i < 16; i++) {
        const x = (i * 71 + Math.sin(t * 0.6 + i) * 22) % this.vw;
        const y = ((i * 113 - t * 18) % this.vh + this.vh) % this.vh;
        ctx.fillStyle = 'rgba(255, 224, 150, 0.35)';
        ctx.beginPath();
        ctx.arc(x, y, 2.2 + (i % 3) * 0.6, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // Starry night bokeh lights
      for (let i = 0; i < 18; i++) {
        const x = (i * 83 + Math.sin(t * 0.4 + i) * 12) % this.vw;
        const y = (i * 59 + Math.cos(t * 0.5 + i) * 10) % this.vh;
        const r = 3 + (i % 4) * 2.4;
        ctx.fillStyle = `rgba(255, 214, 120, ${0.10 + 0.10 * Math.sin(t + i)})`;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  private drawSafeTopBar(ctx: CanvasRenderingContext2D, lightTheme = false): void {
    // Reserves this.vt (34px) at top of 375x667 so no header text/button ever hits mobile chrome or WeChat capsule
    ctx.fillStyle = lightTheme ? 'rgba(247, 239, 222, 0.56)' : 'rgba(19, 44, 70, 0.28)';
    ctx.fillRect(0, 0, this.vw, this.vt);
    // Subtle decorative safe-area status line
    this.fillRoundRect(
      ctx,
      16,
      12,
      36,
      10,
      5,
      lightTheme ? 'rgba(146, 64, 14, 0.14)' : 'rgba(255,255,255,0.22)',
    );
    // WeChat right capsule outline hint (subtle, non-intrusive)
    this.fillRoundRect(
      ctx,
      this.vw - 84,
      7,
      72,
      22,
      11,
      lightTheme ? 'rgba(146, 64, 14, 0.10)' : 'rgba(15, 34, 54, 0.24)',
      lightTheme ? 'rgba(146, 64, 14, 0.22)' : 'rgba(255,255,255,0.28)',
      1,
    );
  }

  private drawSupplyChestIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, isOpen: boolean, timeMs: number, size = 24): void {
    ctx.save();
    ctx.translate(cx, cy);
    if (isOpen) {
      const pulse = 0.75 + 0.25 * Math.sin(timeMs / 240);
      const glowR = Math.max(15, size * 0.65);
      const glow = ctx.createRadialGradient(0, -2, 2, 0, -2, glowR);
      glow.addColorStop(0, `rgba(254, 240, 138, ${0.85 * pulse})`);
      glow.addColorStop(1, 'rgba(250, 204, 21, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, -2, glowR, 0, Math.PI * 2);
      ctx.fill();
    }

    const chestTex = this.activeRes?.get('icon-chest');
    if (chestTex) {
      this.drawAspectImage(ctx, chestTex, 0, 0, size, size, 116, 128);
      if (isOpen) {
        const sparkOff = Math.sin(timeMs / 220) * 1.5;
        this.drawStarShape(ctx, size * 0.34, -size * 0.32 + sparkOff, 3.6, 1.4, '#fef08a', '#d97706');
      }
      ctx.restore();
      return;
    }

    // Chest base box
    this.fillRoundRect(ctx, -10, -2, 20, 11, 2.5, '#b45309', '#5c2805', 1.3);
    // Golden base trim
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(-10, -2, 20, 2.4);
    ctx.fillRect(-3, -2, 6, 11);

    if (isOpen) {
      // Glowing gold treasure inside
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.ellipse(0, -2.5, 7.5, 3, 0, Math.PI, 0);
      ctx.fill();
      // Tilted open lid
      ctx.save();
      ctx.translate(-9, -2.5);
      ctx.rotate(-0.46);
      this.fillRoundRect(ctx, 0, -7, 19, 6.5, 3, '#d97706', '#5c2805', 1.3);
      ctx.fillStyle = '#fde68a';
      ctx.fillRect(2, -5.2, 15, 1.8);
      ctx.restore();
      // Tiny sparkle
      this.drawStarShape(ctx, 8, -9, 3.6, 1.4, '#fef08a', '#d97706');
    } else {
      // Closed arched lid
      this.fillRoundRect(ctx, -10.5, -8.5, 21, 7, 3.2, '#d97706', '#5c2805', 1.3);
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(-3, -8.5, 6, 7);
      // Lock clasp
      this.fillRoundRect(ctx, -2.6, -3.4, 5.2, 5.4, 1.2, '#fde047', '#78350f', 1);
    }
    ctx.restore();
  }

  private drawHeader(ctx: CanvasRenderingContext2D, core: GameCore, res: ResourceManager, timeMs = 0): void {
    const y = this.vt;
    const h = 44;
    ctx.fillStyle = 'rgba(244, 249, 255, 0.96)';
    ctx.fillRect(0, y, this.vw, h);
    ctx.fillStyle = '#8eb8dc';
    ctx.fillRect(0, y + h - 2, this.vw, 2);

    const meta = core.getMetaSummary();

    if (core.session.run?.kind === 'daily') {
      const stage = Math.min(3, core.session.run.stage + 1);
      const cleared = core.getDailyClearedCount();
      const isChestOpen = cleared >= 3 || (core.session.run.stage + 1 >= core.session.run.total && core.session.phase === 'won');
      const label = core.t('dailyOrderHeader', { stage });
      ctx.font = `800 12.5px ${FONT_FAMILY}`;
      const textW = Math.min(205, ctx.measureText(label).width);
      const pillW = Math.min(this.vw - 74, textW + 52);
      this.fillRoundRect(
        ctx, 14, y + 7, pillW, 30, 15,
        isChestOpen ? '#fff8dc' : '#eaf4fd',
        isChestOpen ? '#f59e0b' : '#7db4dd',
        1.5,
      );
      ctx.fillStyle = isChestOpen ? '#92400e' : '#1d4f79';
      ctx.textAlign = 'left';
      ctx.fillText(label, 26, y + 22.5, textW);
      this.drawSupplyChestIcon(ctx, 26 + textW + 18, y + 22.5, isChestOpen, timeMs);
    } else {
      // Left: Coins pill + Gear Shards pill + Stars pill
      this.fillRoundRect(ctx, 14, y + 9, 68, 26, 13, '#eaf7ff', '#7db4dd', 1.4);
      ctx.fillStyle = '#f0a021';
      ctx.beginPath();
      ctx.moveTo(27.5, y + 14.5);
      ctx.lineTo(22.5, y + 23.5);
      ctx.lineTo(25.6, y + 23.5);
      ctx.lineTo(23.8, y + 30);
      ctx.lineTo(30.2, y + 20.6);
      ctx.lineTo(26.8, y + 20.6);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#1d4f79';
      ctx.font = `800 12px ${FONT_FAMILY}`;
      ctx.textAlign = 'left';
      ctx.fillText(String(meta.coins), 36, y + 22.5, 42);

      this.fillRoundRect(ctx, 88, y + 9, 58, 26, 13, '#fef3c7', '#e5a432', 1.4);
      this.drawShardBadgeIcon(ctx, 101, y + 22, 14);
      ctx.font = `800 12px ${FONT_FAMILY}`;
      ctx.fillStyle = '#92400e';
      ctx.textAlign = 'left';
      ctx.fillText(String(meta.gearShards), 112, y + 22.5, 32);

      this.fillRoundRect(ctx, 152, y + 9, 62, 26, 13, '#eaf4fd', '#9ec5e6', 1.4);
      const starTex = res.get('star-earned');
      if (starTex) ctx.drawImage(starTex, 158, y + 14, 15, 15);
      ctx.fillStyle = '#23527a';
      ctx.font = `800 12px ${FONT_FAMILY}`;
      ctx.fillText(String(meta.stars), 177, y + 22.5, 32);
    }

    // Right: Home icon button (always available across Campaign, Daily, Endless, Levels)
    const hx = this.vw - 44;
    const hy = y + 7;

    const active = core.hoveredRegionId === 'top-home';
    this.fillRoundRect(ctx, hx, hy, 30, 30, 8, active ? '#cde6fd' : '#e4f2ff', '#7cb0db', 1.4);
    ctx.save();
    ctx.strokeStyle = '#245d8f';
    ctx.fillStyle = '#245d8f';
    ctx.lineWidth = 1.8;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const cx = hx + 15;
    const cy = hy + 15.5;
    // Clean vector home house icon
    ctx.beginPath();
    ctx.moveTo(cx - 7.5, cy - 0.5);
    ctx.lineTo(cx, cy - 7);
    ctx.lineTo(cx + 7.5, cy - 0.5);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - 5.2, cy - 1.5);
    ctx.lineTo(cx - 5.2, cy + 6.5);
    ctx.lineTo(cx + 5.2, cy + 6.5);
    ctx.lineTo(cx + 5.2, cy - 1.5);
    ctx.stroke();
    ctx.restore();
    core.addRegion({ id: 'top-home', x: hx - 4, y: y + 2, w: 38, h: 40, onTap: () => core.openHome() });
  }

  private drawHomeAtticScene(
    ctx: CanvasRenderingContext2D,
    core: GameCore,
    res: ResourceManager,
    timeMs: number,
    stageCy: number,
    cardBottom = 165,
  ): void {
    const owned = core.session.progress.house;
    const hasFeeder = owned.includes('feeder');
    const hasPost = owned.includes('post');
    const hasLamp = owned.includes('lamp');
    const hasPinwheel = owned.includes('pinwheel');
    const hasCushion = owned.includes('cushion');
    const hasShelf = owned.includes('shelf');
    const attic = core.getAtticSummary();
    const litCount = attic.litCount;
    const nextId = attic.nextItem?.id ?? null;
    const weather = core.getWeatherState();
    const isNight = weather.timeOfDay === 'night';
    const isRain = weather.weather === 'rain';
    const isSnow = weather.weather === 'snow';
    const t = timeMs / 1000;

    ctx.save();

    // 0. Full-viewport Zero-DOM Warm Cream Wool-Felt Backdrop (with Weather & Time-of-Day tint)
    ctx.fillStyle = '#f6efe2';
    ctx.fillRect(0, 0, this.vw, this.vh);
    const bgTex = res.get('bg-pattern-cream');
    if (bgTex) {
      this.drawTiledPattern(ctx, bgTex, 256, 256);
    }

    if (isNight && !hasLamp) {
      ctx.fillStyle = isRain ? 'rgba(30, 41, 59, 0.16)' : isSnow ? 'rgba(30, 58, 138, 0.14)' : 'rgba(49, 46, 129, 0.12)';
      ctx.fillRect(0, 0, this.vw, this.vh);
    } else if (isNight && hasLamp) {
      ctx.fillStyle = 'rgba(254, 243, 199, 0.20)';
      ctx.fillRect(0, 0, this.vw, this.vh);
    } else if (isRain) {
      ctx.fillStyle = 'rgba(148, 163, 184, 0.14)';
      ctx.fillRect(0, 0, this.vw, this.vh);
    } else if (isSnow) {
      ctx.fillStyle = 'rgba(224, 242, 254, 0.18)';
      ctx.fillRect(0, 0, this.vw, this.vh);
    }

    // Soft woven rug horizon grounding the stage floor (gentle fade instead of hard seam)
    const floorY = stageCy - 24;
    const floorGrad = ctx.createLinearGradient(0, floorY - 12, 0, this.vh);
    floorGrad.addColorStop(0, 'rgba(226, 207, 176, 0)');
    floorGrad.addColorStop(0.18, 'rgba(226, 207, 176, 0.28)');
    floorGrad.addColorStop(0.6, 'rgba(237, 222, 196, 0.24)');
    floorGrad.addColorStop(1, 'rgba(218, 194, 158, 0.32)');
    ctx.fillStyle = floorGrad;
    ctx.fillRect(0, floorY - 12, this.vw, this.vh - (floorY - 12));

    // Soft woven stage rug under cat bed & flanking props
    const rugGrad = ctx.createRadialGradient(this.vw / 2, stageCy + 14, 18, this.vw / 2, stageCy + 14, 156);
    rugGrad.addColorStop(0, 'rgba(232, 204, 154, 0.32)');
    rugGrad.addColorStop(0.65, 'rgba(222, 190, 138, 0.16)');
    rugGrad.addColorStop(1, 'rgba(222, 190, 138, 0)');
    ctx.fillStyle = rugGrad;
    ctx.beginPath();
    ctx.ellipse(this.vw / 2, stageCy + 14, 156, 46, 0, 0, Math.PI * 2);
    ctx.fill();

    // 0.5 Cozy Framed Town District Skyline Window (anchored cleanly above the cat stage)
    const panH = 60;
    const panY = Math.max(cardBottom + 18, stageCy - 178 - panH);
    const wainscotY = panY + panH + 4;
    const panX = 76;
    const panW = Math.max(150, Math.min(188, this.vw - 178));
    {
      const dailyCleared = core.getDailyClearedCount();
      const rawClimax = core.dailyClimaxTtl > 0
        ? Math.max(0, Math.min(1, 1 - core.dailyClimaxTtl / core.dailyClimaxDuration))
        : 1;
      const litSweep = dailyCleared >= 3
        ? (core.session.progress.reducedMotion ? 1 : rawClimax)
        : Math.min(0.45, dailyCleared * 0.15);

      if (dailyCleared >= 3 || dailyCleared > 0) {
        const spillAlpha = dailyCleared >= 3 ? (0.24 + 0.20 * litSweep) : 0.08 * dailyCleared;
        const winGlow = ctx.createRadialGradient(
          panX + panW * 0.5, panY + panH * 0.55, 14,
          panX + panW * 0.5, panY + panH * 0.7, panW * 0.85,
        );
        winGlow.addColorStop(0, `rgba(253, 224, 71, ${spillAlpha.toFixed(2)})`);
        winGlow.addColorStop(0.55, `rgba(245, 158, 11, ${(spillAlpha * 0.5).toFixed(2)})`);
        winGlow.addColorStop(1, 'rgba(245, 158, 11, 0)');
        ctx.fillStyle = winGlow;
        ctx.beginPath();
        ctx.arc(panX + panW * 0.5, panY + panH * 0.55, panW * 0.85, 0, Math.PI * 2);
        ctx.fill();
      }

      // Warm stitched felt window frame
      this.fillRoundRect(
        ctx,
        panX - 4,
        panY - 4,
        panW + 8,
        panH + 8,
        10,
        '#c99e6b',
        dailyCleared >= 3 ? '#f59e0b' : '#9c6e3f',
        1.8,
      );
      const skyWinGrad = ctx.createLinearGradient(panX, panY, panX, panY + panH);
      if (dailyCleared >= 3) {
        const warmAlpha = 0.55 + 0.45 * litSweep;
        skyWinGrad.addColorStop(0, '#1d4477');
        skyWinGrad.addColorStop(0.45, `rgba(217, 119, 6, ${(warmAlpha * 0.62).toFixed(2)})`);
        skyWinGrad.addColorStop(1, `rgba(253, 224, 71, ${(warmAlpha * 0.85).toFixed(2)})`);
      } else {
        skyWinGrad.addColorStop(0, isNight ? '#132445' : '#63a8db');
        skyWinGrad.addColorStop(1, isNight ? (dailyCleared > 0 ? '#244573' : '#1b3154') : '#bae6fd');
      }
      this.fillRoundRect(ctx, panX, panY, panW, panH, 7, skyWinGrad);

      ctx.save();
      this.roundRectPath(ctx, panX, panY, panW, panH, 7);
      ctx.clip();

      if (isNight || dailyCleared >= 3) {
        for (let s = 0; s < 10; s++) {
          const sx = panX + 8 + ((s * 21) % Math.max(20, panW - 16));
          const sy = panY + 6 + ((s * 13) % 22);
          const tw = core.session.progress.reducedMotion ? 0.75 : 0.4 + 0.6 * Math.abs(Math.sin(timeMs / 400 + s));
          ctx.fillStyle = dailyCleared >= 3 ? `rgba(254, 240, 138, ${tw})` : `rgba(186, 230, 253, ${tw * 0.55})`;
          ctx.beginPath();
          ctx.arc(sx, sy, s % 3 === 0 ? 1.8 : 1.1, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      if (dailyCleared >= 3 && !core.session.progress.reducedMotion) {
        for (let l = 0; l < 6; l++) {
          const wingX = l < 3 ? panX + 12 + l * 16 : panX + panW - 14 - (l - 3) * 16;
          const rise = ((t * (11 + (l % 3) * 4) + l * 19) % (panH - 12));
          const ly = panY + panH - 10 - rise;
          const sway = Math.sin(t * 2.1 + l) * 2.5;
          ctx.fillStyle = 'rgba(253, 224, 71, 0.36)';
          ctx.beginPath();
          ctx.arc(wingX + sway, ly, 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#fef08a';
          ctx.beginPath();
          ctx.arc(wingX + sway, ly, 2, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      const buildings = [
        { rx: 0.01, rw: 0.14, h: 36, cols: 2, rows: 3, neon: '#fb7185' },
        { rx: 0.16, rw: 0.14, h: 44, cols: 2, rows: 3, neon: '#38bdf8' },
        { rx: 0.32, rw: 0.16, h: 48, cols: 3, rows: 3, spire: true },
        { rx: 0.50, rw: 0.15, h: 35, cols: 2, rows: 2 },
        { rx: 0.67, rw: 0.15, h: 42, cols: 2, rows: 3, neon: '#fde047' },
        { rx: 0.83, rw: 0.16, h: 38, cols: 2, rows: 3, neon: '#34d399' },
      ];
      buildings.forEach((b, bi) => {
        const bx = panX + panW * b.rx;
        const bw = panW * b.rw;
        const by = panY + panH - b.h;
        const bProgress = dailyCleared >= 3
          ? Math.max(0, Math.min(1, litSweep * 1.45 - bi * 0.06))
          : bi < dailyCleared * 2 ? 0.85 : 0;

        ctx.fillStyle = bProgress > 0.35 ? '#2d4b75' : isNight ? '#16243d' : '#7a98ba';
        ctx.fillRect(bx, by, bw, b.h);
        if (b.spire) {
          ctx.beginPath();
          ctx.moveTo(bx + bw * 0.2, by);
          ctx.lineTo(bx + bw * 0.5, by - 10);
          ctx.lineTo(bx + bw * 0.8, by);
          ctx.closePath();
          ctx.fill();
          if (bProgress > 0.35) {
            ctx.fillStyle = '#fef08a';
            ctx.beginPath();
            ctx.arc(bx + bw * 0.5, by + 6, 3, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        if (b.neon && bProgress > 0.35) {
          ctx.fillStyle = b.neon;
          ctx.fillRect(bx + bw * 0.2, by - 4, bw * 0.6, 3);
        }

        const winGapX = bw / (b.cols + 1);
        const winGapY = Math.max(8, (b.h - 10) / (b.rows + 1));
        for (let r = 0; r < b.rows; r++) {
          for (let c = 0; c < b.cols; c++) {
            const wx = bx + winGapX * (c + 1) - 2.4;
            const wy = by + 8 + r * winGapY;
            const isWinLit = bProgress > 0.25 && (dailyCleared >= 3 || (r + c + bi) % 2 === 0);
            if (isWinLit) {
              ctx.fillStyle = `rgba(254, 249, 195, ${(0.65 + 0.35 * bProgress).toFixed(2)})`;
              ctx.fillRect(wx, wy, 4.8, 4.8);
            } else {
              ctx.fillStyle = isNight ? 'rgba(51, 65, 85, 0.55)' : 'rgba(255, 255, 255, 0.45)';
              ctx.fillRect(wx, wy, 4.5, 4.5);
            }
          }
        }
      });

      if (dailyCleared >= 3 && litSweep > 0.15) {
        for (const frac of [0.09, 0.22, 0.74, 0.89]) {
          const lx = panX + panW * frac;
          const ly = panY + panH - 8;
          ctx.strokeStyle = '#fde68a';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(lx, panY + panH);
          ctx.lineTo(lx, ly);
          ctx.stroke();

          const halo = ctx.createRadialGradient(lx, ly, 1, lx, ly, 15);
          halo.addColorStop(0, `rgba(255, 251, 235, ${0.95 * litSweep})`);
          halo.addColorStop(0.45, `rgba(253, 224, 71, ${0.68 * litSweep})`);
          halo.addColorStop(1, 'rgba(253, 224, 71, 0)');
          ctx.fillStyle = halo;
          ctx.beginPath();
          ctx.arc(lx, ly, 15, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.strokeStyle = 'rgba(139, 90, 43, 0.65)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(panX + panW * 0.5, panY);
      ctx.lineTo(panX + panW * 0.5, panY + panH);
      ctx.stroke();
      ctx.restore();
    }

    // 2. Interactive Dynamic Weather Skylight Rooftop Window (upper-right gable, uncluttered)
    const skyW = 70;
    const skyH = 52;
    const skyX = this.vw - 16 - skyW;
    const skyY = panY + 2;

    if (!isNight) {
      const sunBeam = ctx.createRadialGradient(skyX + skyW * 0.4, skyY + skyH, 6, skyX - 24, skyY + skyH + 56, 132);
      sunBeam.addColorStop(0, 'rgba(254, 240, 138, 0.24)');
      sunBeam.addColorStop(0.6, 'rgba(254, 240, 138, 0.09)');
      sunBeam.addColorStop(1, 'rgba(254, 240, 138, 0)');
      ctx.fillStyle = sunBeam;
      ctx.beginPath();
      ctx.arc(skyX - 18, skyY + skyH + 46, 132, 0, Math.PI * 2);
      ctx.fill();
    }

    this.fillRoundRect(ctx, skyX - 4, skyY - 4, skyW + 8, skyH + 8, 10, '#c99e6b', isSnow ? '#93c5fd' : '#9c6e3f', 1.8);
    const skyGrad = ctx.createLinearGradient(skyX, skyY, skyX, skyY + skyH);
    if (!isNight) {
      skyGrad.addColorStop(0, '#0284c7');
      skyGrad.addColorStop(1, '#7dd3fc');
    } else if (isRain) {
      skyGrad.addColorStop(0, '#071124');
      skyGrad.addColorStop(1, '#1e3554');
    } else if (isSnow) {
      skyGrad.addColorStop(0, '#0a1b38');
      skyGrad.addColorStop(1, '#264673');
    } else {
      skyGrad.addColorStop(0, '#07132b');
      skyGrad.addColorStop(1, '#1a3668');
    }
    this.fillRoundRect(ctx, skyX, skyY, skyW, skyH, 7, skyGrad, isSnow ? '#bae6fd' : '#6b8ab8', 1);

    ctx.save();
    this.roundRectPath(ctx, skyX, skyY, skyW, skyH, 7);
    ctx.clip();
    if (!isNight) {
      const sunHalo = ctx.createRadialGradient(skyX + 55, skyY + 16, 2, skyX + 55, skyY + 16, 22);
      sunHalo.addColorStop(0, 'rgba(254, 240, 138, 0.95)');
      sunHalo.addColorStop(1, 'rgba(254, 240, 138, 0)');
      ctx.fillStyle = sunHalo;
      ctx.beginPath();
      ctx.arc(skyX + 55, skyY + 16, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(skyX + 55, skyY + 16, 8, 0, Math.PI * 2);
      ctx.fill();

      const cloudX = skyX + 12 + Math.sin(t * 0.4) * 10;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.beginPath();
      ctx.arc(cloudX + 8, skyY + 34, 8, 0, Math.PI * 2);
      ctx.arc(cloudX + 17, skyY + 32, 10, 0, Math.PI * 2);
      ctx.arc(cloudX + 27, skyY + 35, 7, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.globalAlpha = isRain ? 0.28 : 1;
      ctx.fillStyle = '#fef3c7';
      ctx.beginPath();
      ctx.arc(skyX + 19, skyY + 18, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = isSnow ? '#0e2347' : '#0d2045';
      ctx.beginPath();
      ctx.arc(skyX + 22, skyY + 16, 6.5, 0, Math.PI * 2);
      ctx.fill();
      for (let s = 0; s < 5; s++) {
        const sx = skyX + 30 + (s * 11) % (skyW - 36);
        const sy = skyY + 10 + ((s * 17) % (skyH - 18));
        const twinkle = core.session.progress.reducedMotion ? 0.75 : 0.4 + 0.6 * Math.abs(Math.sin(timeMs / 420 + s * 1.4));
        ctx.fillStyle = `rgba(255, 244, 180, ${twinkle})`;
        ctx.beginPath();
        ctx.arc(sx, sy, s === 2 ? 2 : 1.3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      if (isRain) {
        ctx.strokeStyle = 'rgba(186, 230, 253, 0.72)';
        ctx.lineWidth = 1.2;
        for (let r = 0; r < 14; r++) {
          const rx = skyX + ((r * 19 + t * 55) % (skyW + 14)) - 7;
          const ry = skyY + ((r * 23 + t * 210) % (skyH + 12)) - 6;
          ctx.beginPath();
          ctx.moveTo(rx, ry);
          ctx.lineTo(rx - 3.5, ry + 9);
          ctx.stroke();
        }
      } else if (isSnow) {
        for (let f = 0; f < 14; f++) {
          const fx = skyX + ((f * 17 + Math.sin(t * 1.2 + f) * 6 + t * 8) % skyW);
          const fy = skyY + ((f * 13 + t * (22 + (f % 3) * 8)) % skyH);
          ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
          ctx.beginPath();
          ctx.arc(fx, fy, 1.3 + (f % 2) * 0.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    ctx.restore();

    ctx.strokeStyle = isSnow ? 'rgba(186, 230, 253, 0.85)' : 'rgba(139, 90, 43, 0.85)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(skyX + skyW / 2, skyY);
    ctx.lineTo(skyX + skyW / 2, skyY + skyH);
    ctx.moveTo(skyX, skyY + skyH / 2);
    ctx.lineTo(skyX + skyW, skyY + skyH / 2);
    ctx.stroke();
    core.addRegion({
      id: 'home-skylight',
      x: skyX - 6,
      y: skyY - 6,
      w: skyW + 12,
      h: skyH + 12,
      onTap: () => (core.catBubbleTtl > 0 ? core.dismissCatSpeech() : core.showWeatherInfo()),
    });

    // 4. Warm volumetric light cone from Floor Lamp (Item #3)
    if (hasLamp) {
      const lampPulse = core.session.progress.reducedMotion ? 1 : 0.92 + 0.08 * Math.sin(timeMs / 520);
      const cozyBoost = isRain || isSnow ? 1.24 : 1;
      const cone = ctx.createRadialGradient(46, stageCy - 96, 6, 108, stageCy - 32, 236);
      cone.addColorStop(0, `rgba(255, 232, 145, ${Math.min(0.56, 0.42 * lampPulse * cozyBoost)})`);
      cone.addColorStop(0.45, `rgba(255, 198, 92, ${Math.min(0.28, 0.20 * lampPulse * cozyBoost)})`);
      cone.addColorStop(1, 'rgba(255, 190, 72, 0)');
      ctx.fillStyle = cone;
      ctx.beginPath();
      ctx.arc(92, stageCy - 38, 236, 0, Math.PI * 2);
      ctx.fill();
    }

    const drawNextBadge = (bx: number, by: number, stepNum: number, activeNext: boolean, affordable: boolean) => {
      const pulse = activeNext ? (core.session.progress.reducedMotion ? 1 : 0.78 + 0.22 * Math.sin(timeMs / 260)) : 0.75;
      ctx.save();
      ctx.globalAlpha = pulse;
      this.fillRoundRect(
        ctx, bx - 10, by - 9, 20, 18, 9,
        activeNext ? (affordable ? '#f59e0b' : '#3b82f6') : 'rgba(120, 74, 38, 0.76)',
        '#ffffff', 1.3,
      );
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 10px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(String(stepNum), bx, by + 0.5);
      ctx.restore();
    };

    const isReacting = (id: string) => core.atticInteractId === id && core.atticInteractTtl > 0;

    // 5. Furniture #3: Warm Floor Lamp (暖光落地灯) - far-left attic corner
    {
      const lx = 34;
      const baseY = stageCy - 18;
      const shake = isReacting('lamp') ? Math.sin(timeMs / 45) * 2 : 0;
      const lampTex = res.get('prop-lamp');
      ctx.save();
      if (!hasLamp) ctx.globalAlpha = nextId === 'lamp' ? 0.58 : 0.30;
      if (lampTex) {
        const lh = 104;
        const lw = lh * (128 / 220);
        ctx.drawImage(lampTex, lx + 8 - lw / 2 + shake * 0.5, baseY - lh + 10, lw, lh);
      } else {
        ctx.fillStyle = hasLamp ? '#d99b38' : '#8c7a6b';
        ctx.beginPath();
        ctx.ellipse(lx, baseY, 16, 5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = hasLamp ? '#e5b154' : '#9c8b7a';
        ctx.lineWidth = 4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(lx, baseY - 2);
        ctx.lineTo(lx, baseY - 88);
        ctx.quadraticCurveTo(lx + 2, baseY - 102, lx + 14, baseY - 98);
        ctx.stroke();

        ctx.translate(lx + 14 + shake, baseY - 88);
        ctx.fillStyle = hasLamp ? '#ffe58f' : '#b8a99a';
        ctx.strokeStyle = hasLamp ? '#b45309' : '#78685a';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(-14, -10);
        ctx.lineTo(14, -10);
        ctx.lineTo(20, 12);
        ctx.lineTo(-20, 12);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
      if (!hasLamp) drawNextBadge(lx + 12, baseY - 106, 3, nextId === 'lamp', core.session.progress.coins >= ECONOMY_CONFIG.costs.house.lamp);
      core.addRegion({
        id: 'home-furn-lamp',
        x: 10,
        y: baseY - 108,
        w: 60,
        h: 114,
        onTap: () => (core.catBubbleTtl > 0 ? core.dismissCatSpeech() : core.interactFurniture('lamp')),
      });
    }

    // 6. Furniture #2: Scratching Post (猫抓板) - left foreground, cleanly staggered from lamp
    {
      const px = 78;
      const py = stageCy + 24;
      const bob = isReacting('post') ? Math.sin(timeMs / 40) * 2.5 : 0;
      const postTex = res.get('prop-post');
      ctx.save();
      if (!hasPost) ctx.globalAlpha = nextId === 'post' ? 0.58 : 0.30;
      if (postTex) {
        const ph = 66;
        const pw = ph * (140 / 220);
        ctx.drawImage(postTex, px - pw / 2 + bob * 0.5, py - ph + 8, pw, ph);
      } else {
        this.fillRoundRect(ctx, px - 24, py - 8, 48, 12, 6, hasPost ? '#a96b38' : '#9c8b7a', hasPost ? '#ffd59e' : '#78685a', 1.4);
        this.fillRoundRect(ctx, px - 10 + bob * 0.4, py - 56, 20, 50, 5, hasPost ? '#e3b97b' : '#b8a99a', hasPost ? '#8c5319' : '#78685a', 1.4);
        this.fillRoundRect(ctx, px - 18 + bob * 0.5, py - 62, 36, 9, 4.5, hasPost ? '#f59e0b' : '#9c8b7a', hasPost ? '#fff3d1' : '#78685a', 1.3);
      }
      ctx.restore();
      if (!hasPost) drawNextBadge(px, py - 68, 2, nextId === 'post', core.session.progress.coins >= ECONOMY_CONFIG.costs.house.post);
      core.addRegion({
        id: 'home-furn-post',
        x: px - 28,
        y: py - 70,
        w: 56,
        h: 82,
        onTap: () => (core.catBubbleTtl > 0 ? core.dismissCatSpeech() : core.interactFurniture('post')),
      });
    }

    // 7. Furniture #4: Rooftop Star Pinwheel (风车) - right mid-wall cleanly ABOVE feeder & below window
    const pinX = this.vw - 36;
    const pinY = Math.max(skyY + skyH + 38, stageCy - 84);
    {
      const pinTex = res.get('prop-pinwheel');
      ctx.save();
      if (!hasPinwheel) ctx.globalAlpha = nextId === 'pinwheel' ? 0.58 : 0.30;
      if (pinTex) {
        const wh = 64;
        const ww = wh * (118 / 220);
        const sway = hasPinwheel && !core.session.progress.reducedMotion
          ? Math.sin(timeMs / (isReacting('pinwheel') ? 90 : 380)) * (isReacting('pinwheel') ? 0.08 : 0.03)
          : 0;
        ctx.translate(pinX, pinY + 24);
        ctx.rotate(sway);
        ctx.drawImage(pinTex, -ww / 2, -wh + 10, ww, wh);
      } else {
        ctx.strokeStyle = hasPinwheel ? '#8b5a2b' : '#9c8b7a';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(pinX, pinY - 10);
        ctx.lineTo(pinX, pinY + 34);
        ctx.stroke();

        const spinSpeed = hasPinwheel ? (isReacting('pinwheel') ? 140 : 420) : 999999;
        const spin = hasPinwheel ? timeMs / spinSpeed : 0.35;
        ctx.translate(pinX, pinY - 10);
        ctx.rotate(spin);
        const bladeColors = hasPinwheel ? ['#fde047', '#38bdf8', '#f472b6', '#a78bfa'] : ['#b8a99a', '#a39485', '#b8a99a', '#a39485'];
        for (let b = 0; b < 4; b++) {
          ctx.save();
          ctx.rotate((b * Math.PI) / 2);
          ctx.fillStyle = bladeColors[b];
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.quadraticCurveTo(14, -14, 26, -3);
          ctx.quadraticCurveTo(14, 10, 0, 0);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      }
      ctx.restore();
      if (!hasPinwheel) drawNextBadge(pinX, pinY - 34, 4, nextId === 'pinwheel', core.session.progress.coins >= ECONOMY_CONFIG.costs.house.pinwheel);
      core.addRegion({
        id: 'home-furn-pinwheel',
        x: pinX - 28,
        y: pinY - 38,
        w: 56,
        h: 82,
        onTap: () => (core.catBubbleTtl > 0 ? core.dismissCatSpeech() : core.interactFurniture('pinwheel')),
      });
    }

    // 8. Furniture #1: Auto Feeder (自动喂食器) - right foreground cleanly below pinwheel
    const feederX = this.vw - 46;
    const feederY = stageCy + 34;
    {
      const bounce = isReacting('feeder') ? Math.abs(Math.sin(timeMs / 90)) * 3 : 0;
      const feederTex = res.get('prop-feeder');
      ctx.save();
      if (!hasFeeder) ctx.globalAlpha = nextId === 'feeder' ? 0.58 : 0.30;
      if (feederTex) {
        const fh = 64;
        const fw = fh * (159 / 220);
        ctx.drawImage(feederTex, feederX - fw / 2, feederY - fh + 8 - bounce, fw, fh);
      } else {
        this.fillRoundRect(ctx, feederX - 16, feederY - 45 - bounce, 32, 38, 8, hasFeeder ? '#fff8eb' : '#b8a99a', hasFeeder ? '#ea580c' : '#78685a', 1.6);
        this.fillRoundRect(ctx, feederX - 10, feederY - 37 - bounce, 20, 15, 4, hasFeeder ? '#d97706' : '#8c7a6b');
        this.fillRoundRect(ctx, feederX - 21, feederY - 8, 42, 12, 6, hasFeeder ? '#38bdf8' : '#9c8b7a', '#ffffff', 1.3);
      }
      ctx.restore();
      if (!hasFeeder) drawNextBadge(feederX, feederY - 62, 1, nextId === 'feeder', core.session.progress.coins >= ECONOMY_CONFIG.costs.house.feeder);
      core.addRegion({
        id: 'home-furn-feeder',
        x: feederX - 26,
        y: feederY - 62,
        w: 52,
        h: 76,
        onTap: () => (core.catBubbleTtl > 0 ? core.dismissCatSpeech() : core.interactFurniture('feeder')),
      });
    }

    // 9. Bonus Props: Cloud Cushion (云朵软垫) & Dried Fish Shelf (鱼干罐架) + Tech Badges
    {
      const cx = this.vw / 2 + 68;
      const cy = stageCy + 24;
      const cushionTex = res.get('prop-cushion');
      const bounce = isReacting('cushion') ? Math.abs(Math.sin(timeMs / 80)) * 2.5 : 0;
      if (hasCushion) {
        if (cushionTex) {
          const cw = 56;
          const ch = cw * (155 / 220);
          ctx.drawImage(cushionTex, cx - cw / 2, cy - ch / 2 - bounce, cw, ch);
        } else {
          this.fillRoundRect(ctx, this.vw / 2 - 54, stageCy - 7, 108, 18, 9, '#fda4af', '#fff1f2', 1.5);
        }
        core.addRegion({
          id: 'home-furn-cushion',
          x: cx - 28,
          y: cy - 22,
          w: 56,
          h: 42,
          onTap: () => (core.catBubbleTtl > 0 ? core.dismissCatSpeech() : core.interactFurniture('cushion')),
        });
      }
    }
    const shelfX = 44;
    const shelfY = panY + 30;
    {
      const shelfTex = res.get('prop-shelf');
      const shake = isReacting('shelf') ? Math.sin(timeMs / 45) * 1.8 : 0;
      if (hasShelf) {
        if (shelfTex) {
          const sw = 56;
          const sh = sw * (216 / 220);
          ctx.drawImage(shelfTex, shelfX - sw / 2 + shake, shelfY - sh / 2, sw, sh);
        } else {
          this.fillRoundRect(ctx, 18, shelfY + 8, 52, 9, 4, '#a96b38', '#ffe4b5', 1.2);
          drawUiIcon(ctx, 'fish', shelfX, shelfY, 18);
        }
        core.addRegion({
          id: 'home-furn-shelf',
          x: shelfX - 28,
          y: shelfY - 28,
          w: 56,
          h: 56,
          onTap: () => (core.catBubbleTtl > 0 ? core.dismissCatSpeech() : core.interactFurniture('shelf')),
        });
      }
    }
    if (owned.includes('flywheel')) {
      const fx = panX + 20;
      const fy = wainscotY + 10;
      this.fillRoundRect(ctx, fx - 11, fy - 11, 22, 22, 11, 'rgba(6, 95, 70, 0.88)', '#34d399', 1.4);
      drawUiIcon(ctx, 'bolt', fx, fy, 13);
    }
    if (owned.includes('collector')) {
      const cxp = panX + panW - 20;
      const cyp = wainscotY + 10;
      this.fillRoundRect(ctx, cxp - 11, cyp - 11, 22, 22, 11, 'rgba(30, 58, 138, 0.88)', '#38bdf8', 1.4);
      this.drawShardBadgeIcon(ctx, cxp, cyp, 13);
    }

    // 8.5 Ambient Shimmer & Upgrade Glow Auras on Unlocked Cat House Tech Furniture
    if (!core.session.progress.reducedMotion) {
      if (hasFeeder) {
        const feederPulse = 0.5 + 0.5 * Math.sin(t * 2.6);
        const fGlow = ctx.createRadialGradient(feederX, feederY - 18, 4, feederX, feederY - 18, 26 + feederPulse * 6);
        fGlow.addColorStop(0, `rgba(251, 146, 60, ${0.22 + feederPulse * 0.14})`);
        fGlow.addColorStop(0.6, `rgba(52, 211, 153, ${0.12 + feederPulse * 0.08})`);
        fGlow.addColorStop(1, 'rgba(52, 211, 153, 0)');
        ctx.fillStyle = fGlow;
        ctx.beginPath();
        ctx.arc(feederX, feederY - 18, 32, 0, Math.PI * 2);
        ctx.fill();
        const motePhase = (t * 0.7) % 1;
        this.drawFourPointSparkle(ctx, feederX - 6 + Math.sin(t * 2.2) * 8, feederY - 30 - motePhase * 22, 3.4, 1.1, t * 1.4, '#f59e0b');
      }
      if (hasPinwheel) {
        for (let s = 0; s < 3; s++) {
          const ang = t * 1.3 + (s * Math.PI * 2) / 3;
          const dist = 18 + Math.sin(t * 2.1 + s) * 5;
          const sx = pinX + Math.cos(ang) * dist;
          const sy = pinY - 14 + Math.sin(ang) * dist;
          const tw = 0.55 + 0.45 * Math.sin(t * 4.2 + s * 1.7);
          ctx.save();
          ctx.globalAlpha = tw;
          this.drawFourPointSparkle(ctx, sx, sy, 3.8, 1.2, t * 2 + s, s % 2 === 0 ? '#f59e0b' : '#38bdf8');
          ctx.restore();
        }
      }
      if (hasShelf) {
        const shAlpha = 0.4 + 0.4 * Math.sin(t * 3.1);
        ctx.save();
        ctx.globalAlpha = shAlpha;
        this.drawFourPointSparkle(ctx, shelfX + 12, shelfY - 12, 3.6, 1.1, t * 1.5, '#38bdf8');
        ctx.restore();
      }
    }
    const glowTargets: { id: string; color: string; r: number }[] = [
      { id: 'feeder', color: 'rgba(251, 146, 60,', r: 42 },
      { id: 'post', color: 'rgba(251, 113, 133,', r: 42 },
      { id: 'lamp', color: 'rgba(253, 224, 71,', r: 48 },
      { id: 'pinwheel', color: 'rgba(56, 189, 248,', r: 44 },
      { id: 'cushion', color: 'rgba(253, 164, 175,', r: 44 },
      { id: 'shelf', color: 'rgba(56, 189, 248,', r: 36 },
      { id: 'flywheel', color: 'rgba(52, 211, 153,', r: 36 },
      { id: 'collector', color: 'rgba(56, 189, 248,', r: 36 },
    ];
    for (const gt of glowTargets) {
      const gAlpha = core.getHouseNodeGlowAlpha(gt.id);
      if (gAlpha <= 0) continue;
      const anchor = core.getHouseAtticAnchor(gt.id);
      const pulse = core.session.progress.reducedMotion ? 1 : 0.85 + 0.15 * Math.sin(timeMs / 90);
      const aura = ctx.createRadialGradient(anchor.x, anchor.y, 4, anchor.x, anchor.y, gt.r * pulse);
      aura.addColorStop(0, `${gt.color} ${0.46 * gAlpha})`);
      aura.addColorStop(1, `${gt.color} 0)`);
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(anchor.x, anchor.y, gt.r * pulse, 0, Math.PI * 2);
      ctx.fill();
    }

    // 9. Home Screen Dynamic Weather Particle Overlay (Rain / Snow / Sunlight Dust)
    this.drawHomeWeatherParticles(ctx, core, timeMs);

    // 10. Cat House Upgrade & Interaction Particle Effects (when no modal covers Home)
    if (!core.session.overlay) {
      this.drawHouseParticleLayer(ctx, core);
    }

    ctx.restore();
  }

  private drawHomeWeatherParticles(ctx: CanvasRenderingContext2D, core: GameCore, timeMs: number): void {
    if (core.session.progress.reducedMotion) return;
    const weather = core.getWeatherState();
    const t = timeMs / 1000;
    ctx.save();
    if (weather.weather === 'rain') {
      // Atmospheric rain streaks drifting around the attic skylight & eaves
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.42)';
      ctx.lineWidth = 1.2;
      for (let i = 0; i < 42; i++) {
        const rx = ((i * 89 + t * 140) % (this.vw + 30)) - 15;
        const ry = ((i * 137 + t * 620) % (this.vh + 60)) - 30;
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 5, ry + 15);
        ctx.stroke();
      }
      // Subtle splash droplets bouncing off the bottom floor edge
      for (let s = 0; s < 6; s++) {
        const phase = (t * 2.2 + s * 0.43) % 1;
        const sx = 32 + ((s * 61) % (this.vw - 64));
        const sy = 446 + (s % 2) * 14;
        ctx.strokeStyle = `rgba(186, 230, 253, ${(1 - phase) * 0.48})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.ellipse(sx, sy, 3 + phase * 7, 1.2 + phase * 2.2, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (weather.weather === 'snow') {
      // Shimmering snowflakes drifting gently across the home attic scene
      for (let i = 0; i < 38; i++) {
        const sx = ((i * 73 + Math.sin(t * 0.85 + i * 0.9) * 18 + t * 10) % (this.vw + 16)) - 8;
        const sy = ((i * 113 + t * (36 + (i % 3) * 13)) % (this.vh + 16)) - 8;
        const r = 1.5 + (i % 3) * 0.95;
        ctx.fillStyle = i % 4 === 0 ? 'rgba(186, 230, 253, 0.82)' : 'rgba(255, 255, 255, 0.72)';
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (weather.timeOfDay === 'day') {
      // Warm sunlit floating motes
      for (let i = 0; i < 14; i++) {
        const mx = (i * 67 + Math.sin(t * 0.55 + i) * 18) % this.vw;
        const my = ((i * 97 - t * 14) % this.vh + this.vh) % this.vh;
        ctx.fillStyle = 'rgba(254, 240, 138, 0.34)';
        ctx.beginPath();
        ctx.arc(mx, my, 1.9 + (i % 3) * 0.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  private drawHomeScreen(ctx: CanvasRenderingContext2D, core: GameCore, res: ResourceManager, timeMs: number): void {
    const meta = core.getMetaSummary();
    const p = core.session.progress;

    if (core.catBubbleText && core.catBubbleTtl > 0 && core.session.overlay === null) {
      core.addRegion({
        id: 'home-speech-dismiss',
        x: 0,
        y: 0,
        w: this.vw,
        h: this.vh,
        cursor: 'default',
        onTap: () => core.dismissCatSpeech(),
      });
    }

    // 1. Balanced utility corners: Progress (left) & Help + Settings (right) + Wool-Felt Main Logo
    const topY = this.vt + 8;
    const btnSize = 34;
    const left1X = 14;
    const right2X = this.vw - 14 - btnSize;
    const right1X = right2X - btnSize - 8;

    const logoTex = res.get('logo-main');
    const logoW = 176;
    const logoH = Math.round(logoW * (199 / 520));
    const logoY = topY + 12;

    const cardX = 20;
    const cardY = logoY + logoH + 10;
    const cardW = this.vw - 40;
    const cardH = 68;
    const cardBottom = cardY + cardH;

    // Bottom Stack vertical rhythm anchored cleanly from bottom edge with breathing room
    const dockH = 52;
    const dockY = this.vh - 66;
    const subCtaH = 30;
    const subCtaY = dockY - 42;
    const ctaX = 44;
    const ctaW = this.vw - 88;
    const ctaH = 44;
    const ctaY = subCtaY - 56;
    const statsY = ctaY - 32;
    const statsW = ctaW;
    const statsH = 22;

    // Responsive stage anchor balanced between top status card and bottom stats bar
    const stageCy = Math.round(cardBottom + (statsY - cardBottom) * 0.68);

    this.drawHomeAtticScene(ctx, core, res, timeMs, stageCy, cardBottom);

    const attic = core.getAtticSummary();
    const dailyCleared = core.getDailyClearedCount();
    const dailyAllDone = dailyCleared >= 3;
    const dailyChestReady = dailyCleared >= 1 && core.session.canOpenDailyBox;
    const dailyCompleted = dailyAllDone && !core.session.canOpenDailyBox;
    const weeklyState = core.getWeeklyAttendanceState();
    const redDotTarget = core.getHomeRedDotTarget();

    // Soft circular wool-felt Progress medal button matching right-side felt utility buttons
    {
      const cx = left1X + btnSize / 2;
      const cy = topY + btnSize / 2;
      const r = btnSize / 2;
      ctx.save();
      ctx.fillStyle = 'rgba(139, 90, 43, 0.22)';
      ctx.beginPath();
      ctx.arc(cx, cy + 2, r, 0, Math.PI * 2);
      ctx.fill();
      const medGrad = ctx.createRadialGradient(cx - 4, cy - 5, 2, cx, cy, r);
      medGrad.addColorStop(0, '#fde68a');
      medGrad.addColorStop(0.65, '#f59e0b');
      medGrad.addColorStop(1, '#d97706');
      ctx.fillStyle = medGrad;
      ctx.strokeStyle = '#fffbeb';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = 'rgba(120, 53, 15, 0.28)';
      ctx.lineWidth = 1.1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.arc(cx, cy, r - 3.2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      this.drawHomeVectorIcon(ctx, 'award', cx, cy + 0.5, btnSize * 0.54);
      ctx.restore();
    }
    if (redDotTarget === 'progress') {
      const pulse = p.reducedMotion ? 1 : 0.6 + 0.4 * Math.sin(timeMs / 280);
      ctx.fillStyle = `rgba(239, 68, 68, ${pulse})`;
      ctx.beginPath();
      ctx.arc(left1X + btnSize - 4, topY + 5, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
    core.addRegion({ id: 'home-progress', x: left1X - 2, y: topY - 2, w: btnSize + 6, h: btnSize + 6, onTap: () => core.openProgress() });

    const helpTex = res.get('icon-help');
    if (helpTex) {
      ctx.drawImage(helpTex, right1X, topY, btnSize, btnSize);
    } else {
      this.drawCartoonIconButton(ctx, right1X, topY, btnSize, '#38bdf8', '#0284c7', '#075985', 'help');
    }
    core.addRegion({ id: 'home-help', x: right1X - 2, y: topY - 2, w: btnSize + 6, h: btnSize + 6, onTap: () => core.openHelp() });

    const settingsTex = res.get('icon-settings');
    if (settingsTex) {
      ctx.drawImage(settingsTex, right2X, topY, btnSize, btnSize);
    } else {
      this.drawCartoonIconButton(ctx, right2X, topY, btnSize, '#a78bfa', '#7c3aed', '#4c1d95', 'settings');
    }
    core.addRegion({
      id: 'home-settings', x: right2X - 2, y: topY - 2, w: btnSize + 6, h: btnSize + 6,
      onTap: () => core.openSettings(),
    });

    // Main Handcrafted Felt Logo + Cozy Cream Status Strip
    if (logoTex) {
      ctx.drawImage(logoTex, (this.vw - logoW) / 2, logoY, logoW, logoH);
    } else {
      ctx.textAlign = 'center';
      ctx.font = `900 22px ${FONT_FAMILY}`;
      this.drawOutlinedText(ctx, core.t('heroTitle'), this.vw / 2, logoY + logoH / 2, '#5b3a1a', '#fffbeb', 3.4);
    }

    this.fillRoundRect(ctx, cardX, cardY + 2, cardW, cardH, 15, 'rgba(139, 90, 43, 0.10)');
    this.fillRoundRect(ctx, cardX, cardY, cardW, cardH, 15, 'rgba(255, 250, 238, 0.94)', '#e5c88c', 1.5);

    // 3. Unified Daily Order & Weather Pills inside card
    const barY = cardY + 9;
    const pillGap = 10;
    const innerW = cardW - 24;
    const dailyW = Math.round(innerW * 0.52);
    const weatherW = innerW - dailyW - pillGap;
    const rowX = cardX + 12;
    const dailyX = rowX;
    const weatherX = rowX + dailyW + pillGap;
    const weather = core.getWeatherState();
    const eff = core.getWeatherEffects();
    const effPct = Math.round(eff.efficiencyMultiplier * 100);

    const dailyLocked = meta.cleared < core.workshopUnlockLevel;
    const ordersAlert = !dailyLocked && core.hasTownOrdersAttention().any;
    if (dailyLocked) {
      this.fillRoundRect(ctx, dailyX, barY, dailyW, 26, 13, '#fffbeb', '#e2b248', 1.3);
      drawUiIcon(ctx, 'bolt', dailyX + 14, barY + 13, 12);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#78350f';
      ctx.font = `800 10px ${FONT_FAMILY}`;
      ctx.fillText(core.t('homeEarlyInspectPill', { cleared: meta.cleared }), dailyX + 26, barY + 13.5, dailyW - 34);
    } else {
      const dailyBorder = dailyCompleted ? '#059669' : dailyChestReady ? '#d97706' : weeklyState.canClaim ? '#f59e0b' : '#3b82f6';
      const dailyBg = dailyCompleted ? '#ecfdf5' : dailyChestReady ? '#fef3c7' : '#fffbeb';
      ctx.save();
      this.fillRoundRect(ctx, dailyX, barY, dailyW, 26, 13, dailyBg, dailyBorder, 1.4);
      const tgTex = res.get('icon-telegram');
      if (tgTex) {
        this.drawAspectImage(ctx, tgTex, dailyX + 14, barY + 13, 16, 16, 128, 123);
      } else {
        drawUiIcon(ctx, 'calendar', dailyX + 14, barY + 13, 12);
      }
      ctx.textAlign = 'left';
      ctx.fillStyle = '#78350f';
      ctx.font = `800 10px ${FONT_FAMILY}`;
      ctx.fillText(core.t('dailyPill', { done: dailyCleared }), dailyX + 26, barY + 13.5, dailyW - 42);
      if (redDotTarget === 'daily' && (dailyChestReady || ordersAlert)) {
        const pulse = p.reducedMotion ? 1 : 0.6 + 0.4 * Math.sin(timeMs / 260);
        ctx.fillStyle = dailyChestReady
          ? `rgba(217, 119, 6, ${0.55 + pulse * 0.45})`
          : `rgba(239, 68, 68, ${pulse})`;
        ctx.beginPath();
        ctx.arc(dailyX + dailyW - 13, barY + 13, 4.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (dailyCompleted) {
        ctx.fillStyle = '#059669';
        drawUiIcon(ctx, 'check', dailyX + dailyW - 13, barY + 13, 10);
      }
      ctx.restore();
      core.addRegion({ id: 'home-daily', x: dailyX, y: barY - 2, w: dailyW + 4, h: 30, onTap: () => core.openDailyFeature() });
    }

    const weatherBorder = weather.weather === 'rain' ? '#0284c7' : weather.weather === 'snow' ? '#38bdf8' : weather.timeOfDay === 'night' ? '#7c3aed' : '#d97706';
    const weatherBg = weather.weather === 'rain' ? '#f0f9ff' : weather.weather === 'snow' ? '#e0f2fe' : weather.timeOfDay === 'night' ? '#f3e8ff' : '#fef3c7';
    this.fillRoundRect(ctx, weatherX, barY, weatherW, 26, 13, weatherBg, weatherBorder, 1.4);
    const homeWeatherIcon: UiIconName = weather.weather === 'rain' ? 'rain' : weather.weather === 'snow' ? 'snow' : weather.timeOfDay === 'night' ? 'moon' : 'sun';
    drawUiIcon(ctx, homeWeatherIcon, weatherX + 14, barY + 13, 12);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#78350f';
    ctx.font = `800 10px ${FONT_FAMILY}`;
    ctx.fillText(`${core.weatherLabel(weather)} ${effPct}%`, weatherX + 26, barY + 13.5, weatherW - 36);
    core.addRegion({ id: 'home-weather', x: weatherX - 2, y: barY, w: weatherW + 4, h: 28, onTap: () => core.showWeatherInfo() });

    // 3.5 Town Electrification Status Bar inside card
    const town = core.getTownStatus();
    const townX = cardX + 12;
    const townY = barY + 34;
    const townW = cardW - 24;
    const townH = 22;
    this.fillRoundRect(
      ctx, townX, townY, townW, townH, 11,
      town.allLit ? '#ecfdf5' : '#fffbeb',
      town.allLit ? '#34d399' : '#d9a42e',
      1.3,
    );
    drawUiIcon(ctx, 'bolt', townX + 12, townY + townH / 2, 10);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#92400e';
    ctx.font = `800 9.5px ${FONT_FAMILY}`;
    ctx.fillText(core.t('townStatusRate', { pct: town.pct }), townX + 22, townY + townH / 2 + 0.5, 90);

    const dotsStartX = townX + 114;
    const dotStep = 13;
    town.districts.forEach((d, idx) => {
      const dx = dotsStartX + idx * dotStep;
      const dy = townY + townH / 2;
      if (d.lit) {
        ctx.fillStyle = '#f59e0b';
        ctx.strokeStyle = '#fffbeb';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(dx, dy, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (d.active) {
        ctx.fillStyle = '#fb923c';
        ctx.strokeStyle = '#fef3c7';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(dx, dy, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (d.cleared > 0 || d.dailyOrders > 0) {
        ctx.fillStyle = 'rgba(245, 158, 11, 0.35)';
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.arc(dx, dy, 3.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.fillStyle = '#d4d4d8';
        ctx.strokeStyle = '#a1a1aa';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(dx, dy, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    });

    const districtLabel = town.allLit
      ? core.t('townDistrictAllLit')
      : core.t('townDistrictPowering', { n: town.currentDistrict.index + 1 });
    ctx.textAlign = 'right';
    ctx.fillStyle = town.allLit ? '#059669' : '#b45309';
    ctx.font = `800 9.5px ${FONT_FAMILY}`;
    ctx.fillText(districtLabel, townX + townW - 8, townY + townH / 2 + 0.5, 110);

    // 4. Center Mascot Spotlight Stage & Knitted Cat Bed (cat-bed.png)
    const warming = core.isCatWarmingByLamp() && !core.atticInteractId;
    const climaxGlow = core.homeHouseArcGlowTtl > 0 ? Math.min(1, core.homeHouseArcGlowTtl / 1.4) : 0;
    const stageCx = this.vw / 2;
    const floorGlow = ctx.createRadialGradient(stageCx, stageCy, 8, stageCx, stageCy, 118 + climaxGlow * 28);
    floorGlow.addColorStop(0, climaxGlow > 0 ? `rgba(253, 224, 71, ${(0.55 + climaxGlow * 0.35).toFixed(2)})` : attic.litCount > 0 ? 'rgba(255, 212, 92, 0.45)' : 'rgba(255, 198, 86, 0.28)');
    floorGlow.addColorStop(0.6, climaxGlow > 0 ? 'rgba(52, 211, 153, 0.22)' : 'rgba(255, 190, 64, 0.12)');
    floorGlow.addColorStop(1, 'rgba(255, 190, 64, 0)');
    ctx.fillStyle = floorGlow;
    ctx.beginPath();
    ctx.ellipse(stageCx, stageCy, 118 + climaxGlow * 28, 44 + climaxGlow * 10, 0, 0, Math.PI * 2);
    ctx.fill();

    const bedTex = res.get('cat-bed');
    if (bedTex) {
      const bedW = 144;
      const bedH = Math.round(bedW * (229 / 320));
      ctx.drawImage(bedTex, stageCx - bedW / 2, stageCy - bedH * 0.50, bedW, bedH);
    } else {
      ctx.fillStyle = '#9e5c0a';
      ctx.beginPath();
      ctx.ellipse(stageCx, stageCy + 6, 76, 20, 0, 0, Math.PI * 2);
      ctx.fill();
      const pedGrad = ctx.createLinearGradient(stageCx - 76, stageCy - 20, stageCx + 76, stageCy + 20);
      pedGrad.addColorStop(0, '#ffe885');
      pedGrad.addColorStop(0.5, '#ffbe3b');
      pedGrad.addColorStop(1, '#e88b12');
      ctx.fillStyle = pedGrad;
      ctx.strokeStyle = climaxGlow > 0 ? '#6ee7b7' : '#fff5cf';
      ctx.lineWidth = climaxGlow > 0 ? 3.0 : 2.4;
      ctx.beginPath();
      ctx.ellipse(stageCx, stageCy, 76, 19, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = 'rgba(255, 252, 232, 0.65)';
      ctx.beginPath();
      ctx.ellipse(stageCx, stageCy - 2, 48, 9, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    const sparkOffsets = [
      { dx: -88, dy: -74, r: 4.5, phase: 0 },
      { dx: 92, dy: -66, r: 4.2, phase: 1.8 },
      { dx: -74, dy: -18, r: 3.2, phase: 3.1 },
      { dx: 78, dy: -14, r: 3.6, phase: 4.4 },
    ];
    for (const sp of sparkOffsets) {
      const bob = p.reducedMotion ? 0 : Math.sin(timeMs / 460 + sp.phase) * 4;
      const alpha = (attic.litCount > 0 ? 0.50 : 0.28) + (p.reducedMotion ? 0.2 : 0.35 * Math.sin(timeMs / 340 + sp.phase));
      ctx.save();
      ctx.globalAlpha = alpha;
      this.drawStarShape(ctx, stageCx + sp.dx, stageCy + sp.dy + bob, sp.r * 1.6, sp.r * 0.65, '#ffe573', '#d97706');
      ctx.restore();
    }

    const catCx = stageCx;
    if (warming) {
      // Soft radial hearth light enveloping the cat without hard polygon edges
      const lampBloom = ctx.createRadialGradient(catCx - 36, stageCy - 68, 10, catCx - 16, stageCy - 48, 134);
      lampBloom.addColorStop(0, 'rgba(253, 224, 71, 0.26)');
      lampBloom.addColorStop(0.55, 'rgba(253, 224, 71, 0.11)');
      lampBloom.addColorStop(1, 'rgba(253, 224, 71, 0)');
      ctx.fillStyle = lampBloom;
      ctx.beginPath();
      ctx.arc(catCx - 16, stageCy - 48, 134, 0, Math.PI * 2);
      ctx.fill();
    }
    const catSize = 148;
    const catTop = stageCy - Math.round(catSize * 0.916) + 2;
    const homePose: CatPoseId = core.currentHomePose();
    this.drawCatSprite(
      ctx,
      homePose,
      p.catAccessory,
      p.catOutfit,
      catCx - catSize / 2,
      catTop,
      catSize,
      timeMs,
      undefined,
      core.getCatWeatherMood(),
      undefined,
      core.catPoseTtl > 0 && homePose !== 'idle',
      'home-cat',
      p.reducedMotion,
    );
    core.addRegion({
      id: 'home-cat',
      x: catCx - 48,
      y: catTop + 14,
      w: 96,
      h: 142,
      onTap: () => (core.catBubbleTtl > 0 && core.catBubbleResidentId !== null ? core.dismissCatSpeech() : core.petHomeCat()),
    });

    // Visiting Neighbor Resident Cats appear along the outer rim of the cat bed without overlapping props
    if (dailyAllDone) {
      const residentReqs = core.getDailyTownRequests();
      const leftFront = Math.max(104, stageCx - 80);
      const rightFront = Math.min(this.vw - 114, stageCx + 70);
      const rightBack = Math.min(this.vw - 88, stageCx + 98);
      const residentSpots = [
        { x: leftFront, y: stageCy + 28 },
        { x: rightFront, y: stageCy + 32 },
        { x: rightBack, y: stageCy - 2 },
      ];
      const climaxAge = core.dailyClimaxTtl > 0
        ? core.dailyClimaxDuration - core.dailyClimaxTtl
        : 99;
      residentReqs.forEach((req, idx) => {
        const spot = residentSpots[idx];
        if (!spot) return;
        const popT = core.session.progress.reducedMotion
          ? 1
          : Math.max(0, Math.min(1, (climaxAge - idx * 0.22) / 0.42));
        if (popT <= 0.02) return;
        const bounceOffset = popT < 1 ? (1 - popT) * 10 : 0;
        const idleBob = core.session.progress.reducedMotion ? 0 : Math.sin(timeMs / 680 + idx * 1.5) * 1.4;
        const breath = core.session.progress.reducedMotion ? 1 : 1 + 0.025 * Math.sin(timeMs / 820 + idx * 1.3);
        ctx.save();
        ctx.globalAlpha = Math.min(1, popT * 1.15);
        this.drawResidentCatSprite(
          ctx,
          spot.x,
          spot.y + bounceOffset + idleBob,
          30 * breath,
          req.id,
          timeMs,
          core.dailyClimaxTtl > 0,
          core.session.progress.reducedMotion,
        );
        ctx.restore();
        const badgePulse = core.session.progress.reducedMotion ? 0 : Math.sin(timeMs / 460 + idx * 1.3) * 1.5;
        const badgeY = spot.y + bounceOffset - 36 + badgePulse;
        const isSelectedRes = core.catBubbleResidentIndex === idx && core.catBubbleTtl > 0;
        this.fillRoundRect(
          ctx,
          spot.x - 9,
          badgeY - 7,
          18,
          13,
          6.5,
          isSelectedRes ? '#fde047' : 'rgba(255, 253, 242, 0.94)',
          '#4a2c11',
          1.2,
        );
        ctx.textAlign = 'center';
        ctx.fillStyle = isSelectedRes ? '#92400e' : '#ea580c';
        ctx.font = `900 8.5px ${FONT_FAMILY}`;
        ctx.fillText('♥', spot.x, badgeY + 0.5);
        core.addRegion({
          id: `home-resident-${idx}`,
          x: spot.x - 18,
          y: spot.y - 44,
          w: 36,
          h: 48,
          cursor: 'pointer',
          onTap: () => core.interactResidentCat(idx),
        });
      });
    }

    // District Light-Up Climax celebratory ribbon banner while climax plays
    if (core.dailyClimaxTtl > 0) {
      const fade = Math.min(1, core.dailyClimaxTtl / 0.45);
      ctx.save();
      ctx.globalAlpha = fade;
      const bW = Math.min(this.vw - 60, 232);
      const bX = (this.vw - bW) / 2;
      const bY = townY + townH + 4;
      this.fillRoundRect(ctx, bX, bY, bW, 20, 10, 'rgba(6, 78, 59, 0.92)', '#fde047', 1.4);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fef08a';
      ctx.font = `900 10.5px ${FONT_FAMILY}`;
      ctx.fillText(core.t('dailyClimaxBanner'), this.vw / 2, bY + 10.5, bW - 14);
      ctx.restore();
    }

    // Glowing Attic Pickup Orbs (电量光圈 & 碎片光圈) flanking the cat cleanly without overlapping lamp/drill
    const canDoubleAttic = core.canWatchAtticDouble();
    if (attic.vaultCoins > 0) {
      const orbX = stageCx - 86;
      const orbY = stageCy - 122 + (p.reducedMotion ? 0 : Math.sin(timeMs / 340) * 3.5);
      this.drawHomePickupOrb(ctx, orbX, orbY, 'power', attic.vaultCoins, timeMs, p.reducedMotion, canDoubleAttic);
      core.addRegion({ id: 'home-collect-power', x: orbX - 25, y: orbY - 25, w: 50, h: 56, onTap: () => core.requestHouseCollect('all') });
    }
    if (attic.vaultShards > 0) {
      const orbX = stageCx + 86;
      const orbY = stageCy - 122 + (p.reducedMotion ? 0 : Math.sin(timeMs / 340 + 2.1) * 3.5);
      this.drawHomePickupOrb(ctx, orbX, orbY, 'shards', attic.vaultShards, timeMs, p.reducedMotion, canDoubleAttic);
      core.addRegion({ id: 'home-collect-shards', x: orbX - 25, y: orbY - 25, w: 50, h: 56, onTap: () => core.requestHouseCollect('all') });
    }

    // Portrait Card Speech Bubble
    if (core.catBubbleText && core.catBubbleTtl > 0) {
      const bubW = Math.min(this.vw - 24, 342);
      const bubH = 74;
      const cardTop = townY + townH + (core.dailyClimaxTtl > 0 ? 28 : 8);
      const bubCy = cardTop + bubH / 2;
      const speaker = core.catBubbleSpeaker || core.t('catMasterSpeaker');
      const quote = core.catBubbleQuote || core.catBubbleText;
      const actionLabel = dailyAllDone
        ? core.t(core.catBubbleResidentIndex !== null ? 'residentCardNextAction' : 'residentCardListenAction')
        : undefined;
      const cardLeft = (this.vw - bubW) / 2;
      this.drawPortraitSpeechCard(
        ctx,
        core,
        speaker,
        quote,
        this.vw / 2,
        bubCy,
        bubW,
        bubH,
        timeMs,
        core.catBubbleResidentId,
        actionLabel,
      );
      if (core.session.overlay === null) {
        core.addRegion({
          id: 'home-speech-card',
          x: cardLeft,
          y: cardTop,
          w: bubW,
          h: bubH,
          cursor: 'pointer',
          onTap: () => (dailyAllDone ? core.cycleResidentThankYou() : core.dismissCatSpeech()),
        });
        core.addRegion({
          id: 'home-speech-exit',
          x: cardLeft + bubW - 32,
          y: cardTop - 2,
          w: 34,
          h: 32,
          cursor: 'pointer',
          onTap: () => core.dismissCatSpeech(),
        });
      }
    }

    // 5.2 Secondary Information / Progress Stats Bar (Wool-Felt Icons)
    this.fillRoundRect(ctx, ctaX, statsY, statsW, statsH, 11, 'rgba(255, 250, 238, 0.94)', '#e5c88c', 1.3);
    ctx.textAlign = 'center';
    const statParts: {
      iconKey: string;
      nw: number;
      nh: number;
      fallback: UiIconName;
      text: string;
    }[] = [
      { iconKey: 'icon-star', nw: 88, nh: 86, fallback: 'star', text: String(meta.stars) },
      { iconKey: 'icon-bolt', nw: 60, nh: 88, fallback: 'bolt', text: String(meta.coins) },
      { iconKey: 'icon-shard', nw: 112, nh: 95, fallback: 'shard', text: String(meta.gearShards) },
      { iconKey: 'icon-battery', nw: 50, nh: 88, fallback: 'trophy', text: `${meta.cleared}/${meta.total}` },
    ];
    ctx.font = `900 10.5px ${FONT_FAMILY}`;
    const statGap = 10;
    const statWidths = statParts.map((part) => 14 + 4 + ctx.measureText(part.text).width);
    const statTotal = statWidths.reduce((sum, value) => sum + value, 0) + statGap * (statParts.length - 1);
    let statX = ctaX + statsW / 2 - statTotal / 2;
    statParts.forEach((part, index) => {
      const iconTex = res.get(part.iconKey);
      if (iconTex) {
        this.drawAspectImage(ctx, iconTex, statX + 7, statsY + statsH / 2, 14, 15, part.nw, part.nh);
      } else {
        drawUiIcon(ctx, part.fallback, statX + 7, statsY + statsH / 2, 12);
      }
      ctx.fillStyle = '#6b3b12';
      ctx.textAlign = 'left';
      ctx.fillText(part.text, statX + 16, statsY + statsH / 2 + 0.5);
      statX += statWidths[index] + statGap;
    });

    // 5.3 Primary CTA (9-slice stretched btn-primary-orange.png with gradient fallback)
    const clearedCount = meta.cleared;
    const isEarlyGame = clearedCount < core.workshopUnlockLevel;
    const promoteDaily = core.shouldPromoteDailyCta();

    const btnTex = res.get('btn-primary-orange');
    if (btnTex) {
      this.drawNineSlice(ctx, btnTex, 320, 118, ctaX, ctaY - 2, ctaW, ctaH + 7, 48, 28, 48, 32);
    } else {
      this.fillRoundRect(ctx, ctaX, ctaY + 4, ctaW, ctaH, 23, '#a33905');
      const ctaGrad = ctx.createLinearGradient(ctaX, ctaY, ctaX, ctaY + ctaH);
      ctaGrad.addColorStop(0, '#ffa933');
      ctaGrad.addColorStop(0.55, '#f57c16');
      ctaGrad.addColorStop(1, '#e35a0c');
      this.fillRoundRect(ctx, ctaX, ctaY, ctaW, ctaH, 23, ctaGrad, '#fff6e3', 2.6);
      this.fillRoundRect(ctx, ctaX + 18, ctaY + 4, ctaW - 36, 12, 6, 'rgba(255,255,255,0.28)');
    }

    if (isEarlyGame) {
      const ctaText = core.t('homeEarlyCampaignCta');
      ctx.textAlign = 'center';
      ctx.font = `900 18px ${FONT_FAMILY}`;
      const ctaTextW = Math.min(ctaW - 60, ctx.measureText(ctaText).width);
      const playIconX = this.vw / 2 - ctaTextW / 2 - 14;
      this.drawHomeVectorIcon(ctx, 'play', playIconX, ctaY + ctaH / 2, 20);
      this.drawOutlinedText(ctx, ctaText, this.vw / 2 + 10, ctaY + ctaH / 2 + 0.5, '#ffffff', '#7d2902', 3.4, ctaW - 56);
      core.addRegion({ id: 'home-campaign', x: ctaX, y: ctaY, w: ctaW, h: ctaH + 5, onTap: () => core.playCampaign() });
    } else if (promoteDaily) {
      const ctaText = core.t('dailyPill', { done: core.getDailyClearedCount() });
      ctx.textAlign = 'center';
      ctx.font = `900 18px ${FONT_FAMILY}`;
      const ctaTextW = Math.min(ctaW - 60, ctx.measureText(ctaText).width);
      const iconX = this.vw / 2 - ctaTextW / 2 - 14;
      const tgTex = res.get('icon-telegram');
      if (tgTex) {
        this.drawAspectImage(ctx, tgTex, iconX, ctaY + ctaH / 2, 22, 22, 128, 123);
      } else {
        this.drawHomeVectorIcon(ctx, 'daily-progress', iconX, ctaY + ctaH / 2, 20);
      }
      this.drawOutlinedText(ctx, ctaText, this.vw / 2 + 10, ctaY + ctaH / 2 + 0.5, '#ffffff', '#7d2902', 3.4, ctaW - 56);
      core.addRegion({ id: 'home-daily-cta', x: ctaX, y: ctaY, w: ctaW, h: ctaH + 5, onTap: () => core.openDailyFeature() });

      const subW = 196;
      const subX = (this.vw - subW) / 2;
      const mintTex = res.get('btn-secondary-mint');
      if (mintTex) {
        this.drawNineSlice(ctx, mintTex, 320, 131, subX - 2, subCtaY - 2, subW + 4, subCtaH + 5, 64, 34, 64, 36);
      } else {
        this.fillRoundRect(ctx, subX, subCtaY, subW, subCtaH, 13, 'rgba(255, 250, 238, 0.94)', '#38bdf8', 1.4);
      }
      this.drawHomeVectorIcon(ctx, 'play', subX + 20, subCtaY + subCtaH / 2, 13);
      ctx.textAlign = 'center';
      ctx.font = `800 12px ${FONT_FAMILY}`;
      ctx.fillStyle = mintTex ? '#1b4d38' : '#0369a1';
      ctx.fillText(core.t('homeCampaignContinueCta'), this.vw / 2 + 7, subCtaY + subCtaH / 2 + 0.5, subW - 44);
      core.addRegion({ id: 'home-campaign', x: subX, y: subCtaY, w: subW, h: subCtaH, onTap: () => core.playCampaign() });
    } else {
      const ctaText = core.t('homeCampaignContinueCta');
      ctx.textAlign = 'center';
      ctx.font = `900 18px ${FONT_FAMILY}`;
      const ctaTextW = Math.min(ctaW - 60, ctx.measureText(ctaText).width);
      const playIconX = this.vw / 2 - ctaTextW / 2 - 14;
      this.drawHomeVectorIcon(ctx, 'play', playIconX, ctaY + ctaH / 2, 20);
      this.drawOutlinedText(ctx, ctaText, this.vw / 2 + 10, ctaY + ctaH / 2 + 0.5, '#ffffff', '#7d2902', 3.4, ctaW - 56);
      core.addRegion({ id: 'home-campaign', x: ctaX, y: ctaY, w: ctaW, h: ctaH + 5, onTap: () => core.playCampaign() });

      const subW = 196;
      const subX = (this.vw - subW) / 2;
      const hasSupply = dailyAllDone && core.session.canOpenDailyBox;
      const mintTex = !dailyAllDone ? res.get('btn-secondary-mint') : null;
      const subBg = !dailyAllDone
        ? 'rgba(255, 250, 238, 0.94)'
        : hasSupply
          ? '#fef3c7'
          : '#ecfdf5';
      const subBorder = !dailyAllDone ? '#38bdf8' : hasSupply ? '#f59e0b' : '#10b981';
      const subFg = mintTex ? '#1b4d38' : !dailyAllDone ? '#0369a1' : hasSupply ? '#92400e' : '#047857';
      const subIcon = !dailyAllDone ? 'daily-progress' : hasSupply ? 'daily-ready' : 'daily-done';
      if (mintTex) {
        this.drawNineSlice(ctx, mintTex, 320, 131, subX - 2, subCtaY - 2, subW + 4, subCtaH + 5, 64, 34, 64, 36);
      } else {
        this.fillRoundRect(ctx, subX, subCtaY, subW, subCtaH, 13, subBg, subBorder, 1.4);
      }
      const subTex = hasSupply ? res.get('icon-chest') : res.get('icon-telegram');
      if (subTex) {
        this.drawAspectImage(
          ctx,
          subTex,
          subX + 20,
          subCtaY + subCtaH / 2,
          16,
          16,
          hasSupply ? 116 : 128,
          hasSupply ? 128 : 123,
        );
      } else {
        this.drawHomeVectorIcon(ctx, subIcon, subX + 20, subCtaY + subCtaH / 2, 13);
      }
      ctx.textAlign = 'center';
      ctx.font = `800 12px ${FONT_FAMILY}`;
      ctx.fillStyle = subFg;
      const subText = !dailyAllDone
        ? core.t('dailyPill', { done: dailyCleared })
        : hasSupply
          ? core.t('homeDailySupplySub')
          : core.getTomorrowRetentionHook().homeLabel;
      ctx.fillText(subText, this.vw / 2 + 7, subCtaY + subCtaH / 2 + 0.5, subW - 36);
      core.addRegion({
        id: 'home-daily-sub',
        x: subX,
        y: subCtaY,
        w: subW,
        h: subCtaH,
        onTap: hasSupply ? () => core.requestDailyBoxReward() : () => core.openDailyFeature(),
      });
    }

    // 6. Balanced 4-destination Wool-Felt Dock (Map / Endless / Workshop / Editor@L20)
    const dockItems: {
      id: string;
      iconKind: 'levels' | 'endless' | 'workshop' | 'editor';
      texKey: string;
      nw: number;
      nh: number;
      label: string;
      unlockLevel: number;
      onTap: () => void;
    }[] = [
      { id: 'home-levels', iconKind: 'levels', texKey: 'icon-dock-map', nw: 144, nh: 116, label: core.t('levels'), unlockLevel: 0, onTap: () => core.openLevels() },
      { id: 'home-endless', iconKind: 'endless', texKey: 'icon-dock-endless', nw: 144, nh: 114, label: core.t('endless'), unlockLevel: 8, onTap: () => core.startRun('endless') },
      { id: 'home-workshop', iconKind: 'workshop', texKey: 'icon-dock-workshop', nw: 144, nh: 122, label: core.t('workshop'), unlockLevel: core.workshopUnlockLevel, onTap: () => core.openWorkshop('house') },
      { id: 'home-editor', iconKind: 'editor', texKey: 'icon-dock-editor', nw: 144, nh: 141, label: core.t('homeEditorDock'), unlockLevel: core.editorUnlockLevel, onTap: () => core.openEditor() },
    ];
    const dockGap = 8;
    const dockW = Math.min(82, Math.floor((this.vw - 32 - dockGap * (dockItems.length - 1)) / dockItems.length));
    const dockStartX = (this.vw - (dockW * dockItems.length + dockGap * (dockItems.length - 1))) / 2;

    dockItems.forEach((d, idx) => {
      const dx = dockStartX + idx * (dockW + dockGap);
      const locked = clearedCount < d.unlockLevel;
      const isWorkshop = d.id === 'home-workshop';
      const workshopAlert = !locked && isWorkshop && redDotTarget === 'workshop';

      ctx.save();
      if (locked) ctx.globalAlpha = 0.65;
      if (isWorkshop && core.techButtonGlowTtl > 0) {
        const ga = Math.min(1, core.techButtonGlowTtl / 1.2);
        const halo = ctx.createRadialGradient(dx + dockW / 2, dockY + dockH / 2, 6, dx + dockW / 2, dockY + dockH / 2, dockW * 0.85);
        halo.addColorStop(0, `rgba(253, 224, 71, ${(0.52 * ga).toFixed(2)})`);
        halo.addColorStop(0.6, `rgba(52, 211, 153, ${(0.34 * ga).toFixed(2)})`);
        halo.addColorStop(1, 'rgba(52, 211, 153, 0)');
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(dx + dockW / 2, dockY + dockH / 2, dockW * 0.85, 0, Math.PI * 2);
        ctx.fill();
      }
      const lipColor = workshopAlert || (isWorkshop && core.techButtonGlowTtl > 0) ? '#d97706' : '#d2a973';
      const fillColor = '#fffaf0';
      const borderColor = (isWorkshop && core.techButtonGlowTtl > 0)
        ? '#10b981'
        : workshopAlert
          ? '#f59e0b'
          : locked
            ? '#ccb596'
            : '#e2b248';
      const borderWidth = workshopAlert || (isWorkshop && core.techButtonGlowTtl > 0) ? 2.2 : 1.7;

      this.fillRoundRect(ctx, dx, dockY + 3, dockW, dockH, 13, lipColor);
      this.fillRoundRect(ctx, dx, dockY, dockW, dockH, 13, fillColor, borderColor, borderWidth);
      const dockTex = res.get(d.texKey);
      if (dockTex) {
        this.drawAspectImage(ctx, dockTex, dx + dockW / 2, dockY + 18, 30, 26, d.nw, d.nh);
      } else {
        this.drawHomeVectorIcon(ctx, d.iconKind, dx + dockW / 2, dockY + 17, 21);
      }
      ctx.textAlign = 'center';
      ctx.font = `800 10.5px ${FONT_FAMILY}`;
      ctx.fillStyle = locked ? '#8c7258' : '#6b3b12';
      ctx.fillText(d.label, dx + dockW / 2, dockY + 41.5, dockW - 8);
      if (locked) {
        this.fillRoundRect(ctx, dx + dockW - 22, dockY + 4, 18, 15, 6, 'rgba(120, 74, 38, 0.72)');
        this.drawLockBadgeIcon(ctx, dx + dockW - 13, dockY + 11.5, 11);
      }

      if (workshopAlert) {
        const pulse = p.reducedMotion ? 1 : 0.6 + 0.4 * Math.sin(timeMs / 280);
        ctx.fillStyle = `rgba(239, 68, 68, ${pulse})`;
        ctx.beginPath();
        ctx.arc(dx + dockW - 8, dockY + 8, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
      ctx.restore();
      core.addRegion({
        id: d.id, x: dx, y: dockY, w: dockW, h: dockH + 4,
        onTap: locked
          ? () => core.showToast(core.t('unlockHint', { level: d.unlockLevel }))
          : d.onTap,
      });
    });
  }

  private drawPortraitSpeechCard(
    ctx: CanvasRenderingContext2D,
    core: GameCore,
    speaker: string,
    quote: string,
    cx: number,
    cy: number,
    w: number,
    h: number,
    timeMs: number,
    residentId: string | null = null,
    actionLabel?: string,
  ): void {
    const cardX = cx - w / 2;
    const cardY = cy - h / 2;
    // Soft shadow + cream dialogue card with crisp dark-brown border matching reference style
    this.fillRoundRect(ctx, cardX, cardY + 3, w, h, 16, 'rgba(38, 18, 4, 0.28)');
    this.fillRoundRect(ctx, cardX, cardY, w, h, 16, 'rgba(255, 253, 245, 0.98)', '#4a2c11', 2.6);

    // Overhanging full character sprite on bottom-left corner of card
    if (residentId) {
      this.drawResidentCatSprite(
        ctx,
        cardX + 34,
        cardY + h + 6,
        54,
        residentId,
        timeMs,
        core.dailyClimaxTtl > 0,
        core.session.progress.reducedMotion,
      );
    } else {
      const p = core.session.progress;
      this.drawCatSprite(
        ctx,
        core.currentHomePose(),
        p.catAccessory,
        p.catOutfit,
        cardX + 4,
        cardY + h - 52,
        58,
        timeMs,
        undefined,
        core.getCatWeatherMood(),
        undefined,
        core.catPoseTtl > 0 && core.currentHomePose() !== 'idle',
        'home-speech-cat',
        p.reducedMotion,
      );
    }

    const textX = cardX + 68;
    const textW = w - 82;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#5c3814';
    ctx.font = `900 13.5px ${FONT_FAMILY}`;
    ctx.fillText(speaker, textX, cardY + 14, textW - 24);

    // Subtle close badge in top-right corner of the card
    const closeCx = cardX + w - 15;
    const closeCy = cardY + 14;
    this.fillRoundRect(ctx, closeCx - 8.5, closeCy - 8.5, 17, 17, 8.5, '#fef3c7', '#b45309', 1.2);
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(closeCx - 3.2, closeCy - 3.2);
    ctx.lineTo(closeCx + 3.2, closeCy + 3.2);
    ctx.moveTo(closeCx + 3.2, closeCy - 3.2);
    ctx.lineTo(closeCx - 3.2, closeCy + 3.2);
    ctx.stroke();

    ctx.fillStyle = '#6e471f';
    ctx.font = `700 10.5px ${FONT_FAMILY}`;
    this.drawWrappedText(ctx, quote, textX, cardY + 34, textW, 13, 2);

    if (actionLabel) {
      ctx.textAlign = 'right';
      ctx.fillStyle = '#b45309';
      ctx.font = `800 10px ${FONT_FAMILY}`;
      ctx.fillText(actionLabel, cardX + w - 12, cardY + h - 10, textW);
    }
  }

  private residentArtKey(requestId: string): 'cat-resident-orange' | 'cat-resident-siamese' | 'cat-resident-calico' | 'cat-resident-grey' {
    switch (requestId) {
      case 'alley-lamp':
      case 'florist-warm':
        return 'cat-resident-orange';
      case 'bookshop-desk':
      case 'oden-stall':
        return 'cat-resident-siamese';
      case 'bakery-oven':
      case 'cafe-neon':
        return 'cat-resident-calico';
      case 'station-signal':
      case 'rooftop-stars':
      case 'clock-tower':
      default:
        return 'cat-resident-grey';
    }
  }

  private drawResidentCatSprite(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    size: number,
    requestId: string,
    timeMs: number,
    celebrating: boolean,
    reducedMotion: boolean,
  ): void {
    const styleMap: Record<string, { felt: string; border: string; accent: string }> = {
      'cafe-neon': { felt: '#fdf5e6', border: '#d9c2a3', accent: '#d97706' },
      'alley-lamp': { felt: '#fff3e0', border: '#e5b887', accent: '#ea580c' },
      'bakery-oven': { felt: '#fef8e8', border: '#dfc49a', accent: '#b45309' },
      'bookshop-desk': { felt: '#f7efe3', border: '#c7b093', accent: '#78350f' },
      'station-signal': { felt: '#f4f0e8', border: '#c9bfae', accent: '#0284c7' },
      'rooftop-stars': { felt: '#f5efe6', border: '#cbbba4', accent: '#475569' },
      'florist-warm': { felt: '#fef6e4', border: '#e2c58e', accent: '#b45309' },
      'oden-stall': { felt: '#f5ede0', border: '#c7b59b', accent: '#7c2d12' },
      'clock-tower': { felt: '#faf3e6', border: '#d5c5ad', accent: '#2563eb' },
    };
    const pal = styleMap[requestId] ?? styleMap['cafe-neon'];
    const s = size / 34;

    ctx.save();
    ctx.translate(cx, cy);

    // Soft warm drop shadow
    ctx.fillStyle = 'rgba(74, 44, 17, 0.22)';
    ctx.beginPath();
    ctx.ellipse(0, 1.5 * s, 11 * s, 3.4 * s, 0, 0, Math.PI * 2);
    ctx.fill();

    const artKey = this.residentArtKey(requestId);
    const tex = artKey ? this.activeRes?.get(artKey) : null;
    if (tex) {
      const sized = tex as { width?: number; height?: number };
      const imgW = sized.width || 128;
      const imgH = sized.height || 184;
      const drawH = size * 1.18;
      const drawW = drawH * (imgW / imgH);
      ctx.drawImage(tex, -drawW / 2, 2 * s - drawH, drawW, drawH);
    } else {
      // Warm cream/beige wool-felt badge fallback when texture is unavailable or loading
      const r = 13.5 * s;
      const badgeCy = -14 * s;
      ctx.fillStyle = pal.felt;
      ctx.strokeStyle = pal.border;
      ctx.lineWidth = Math.max(1.2, 1.5 * s);
      ctx.beginPath();
      ctx.arc(0, badgeCy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Subtle dashed felt-stitch inner ring
      ctx.save();
      ctx.strokeStyle = 'rgba(146, 98, 57, 0.28)';
      ctx.lineWidth = Math.max(0.8, 0.9 * s);
      ctx.setLineDash([2.5 * s, 2.2 * s]);
      ctx.beginPath();
      ctx.arc(0, badgeCy, r - 2.6 * s, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Cozy felt cat-head silhouette + ear accents inside badge
      ctx.fillStyle = '#e7d5bc';
      ctx.beginPath();
      ctx.moveTo(-6.2 * s, badgeCy - 2 * s);
      ctx.lineTo(-7.2 * s, badgeCy - 7.8 * s);
      ctx.lineTo(-2.4 * s, badgeCy - 5.2 * s);
      ctx.lineTo(2.4 * s, badgeCy - 5.2 * s);
      ctx.lineTo(7.2 * s, badgeCy - 7.8 * s);
      ctx.lineTo(6.2 * s, badgeCy - 2 * s);
      ctx.arc(0, badgeCy + 1 * s, 6.8 * s, 0, Math.PI, false);
      ctx.closePath();
      ctx.fill();

      // Warm cocoa eyes + rosy felt nose
      ctx.fillStyle = '#5c3a21';
      ctx.beginPath();
      ctx.arc(-2.4 * s, badgeCy + 0.5 * s, 1.15 * s, 0, Math.PI * 2);
      ctx.arc(2.4 * s, badgeCy + 0.5 * s, 1.15 * s, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = pal.accent;
      ctx.beginPath();
      ctx.arc(0, badgeCy + 2.6 * s, 1.1 * s, 0, Math.PI * 2);
      ctx.fill();
    }

    // Floating thank-you sparkle during climax
    if (celebrating && !reducedMotion) {
      const floatOff = Math.sin(timeMs / 240 + cx) * 2.5;
      this.drawFourPointSparkle(ctx, 8 * s, (-34 + floatOff) * s, 3.6 * s, 1.1 * s, timeMs / 350, '#fde047');
    }

    ctx.restore();
  }

  private drawHomePickupOrb(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    kind: 'power' | 'shards',
    amount: number,
    timeMs: number,
    reducedMotion: boolean,
    canDouble = false,
  ): void {
    const isPower = kind === 'power';
    const pulse = reducedMotion ? 1 : 0.92 + 0.08 * Math.sin(timeMs / 240);
    const spin = reducedMotion ? 0 : (timeMs / 1000) * (isPower ? 1.5 : -1.5);

    ctx.save();
    // Outer soft aura halo
    const aura = ctx.createRadialGradient(cx, cy, 4, cx, cy, 27 * pulse);
    if (isPower) {
      aura.addColorStop(0, 'rgba(253, 224, 71, 0.72)');
      aura.addColorStop(0.55, 'rgba(245, 158, 11, 0.36)');
      aura.addColorStop(1, 'rgba(245, 158, 11, 0)');
    } else {
      aura.addColorStop(0, 'rgba(125, 211, 252, 0.75)');
      aura.addColorStop(0.55, 'rgba(168, 85, 247, 0.36)');
      aura.addColorStop(1, 'rgba(168, 85, 247, 0)');
    }
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(cx, cy, 27 * pulse, 0, Math.PI * 2);
    ctx.fill();

    // Rotating dashed halo ring
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(spin);
    ctx.strokeStyle = isPower ? 'rgba(254, 240, 138, 0.92)' : 'rgba(186, 230, 253, 0.95)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.arc(0, 0, 21, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // Solid cartoon orb badge
    const orbGrad = ctx.createRadialGradient(cx - 4, cy - 5, 2, cx, cy, 17);
    if (isPower) {
      orbGrad.addColorStop(0, '#fffbeb');
      orbGrad.addColorStop(0.45, '#fde047');
      orbGrad.addColorStop(1, '#d97706');
    } else {
      orbGrad.addColorStop(0, '#f0f9ff');
      orbGrad.addColorStop(0.45, '#38bdf8');
      orbGrad.addColorStop(1, '#7c3aed');
    }
    ctx.fillStyle = orbGrad;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 16.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (isPower) {
      drawUiIcon(ctx, 'bolt', cx, cy, 18);
    } else {
      this.drawShardBadgeIcon(ctx, cx, cy, 18);
    }

    // Compact pickup count pill below orb
    const pillText = isPower ? `+${amount}` : `×${amount}`;
    ctx.font = `900 10px ${FONT_FAMILY}`;
    const pillW = Math.max(26, ctx.measureText(pillText).width + 10);
    this.fillRoundRect(
      ctx,
      cx - pillW / 2,
      cy + 13,
      pillW,
      15,
      7.5,
      isPower ? '#b45309' : '#4c1d95',
      '#ffffff',
      1.3,
    );
    ctx.fillStyle = '#fffbeb';
    ctx.textAlign = 'center';
    ctx.fillText(pillText, cx, cy + 20.5);

    if (canDouble) {
      this.fillRoundRect(ctx, cx + 8, cy - 23, 21, 13, 6.5, '#059669', '#ffffff', 1.2);
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 8.5px ${FONT_FAMILY}`;
      ctx.fillText('×2', cx + 18.5, cy - 16);
    }

    ctx.restore();
  }

  private drawGameScreen(ctx: CanvasRenderingContext2D, core: GameCore, res: ResourceManager, timeMs: number): void {
    const level = core.session.level;
    const p = core.session.progress;
    const headTop = this.vt + 46;
    const statusTop = headTop + 46;

    // 1. Level Header (clean warm parchment card, zero redundant pill clutter)
    const burstShock = core.getCatShockKind();
    const hazardKind: CatShockKind | null = burstShock
      ?? ((core.session.circuit.pitLeaks?.size ?? 0) > 0
        ? 'leak'
        : (core.session.circuit.mixed?.size ?? 0) > 0
          ? 'mix'
          : null);
    const portraitBg = hazardKind === 'mix' ? '#f3e8ff' : hazardKind === 'leak' ? '#fee2e2' : '#fef3c7';
    const portraitBorder = hazardKind === 'mix' ? '#9333ea' : hazardKind === 'leak' ? '#dc2626' : '#e2c275';
    this.fillRoundRect(ctx, 14, headTop, 347, 42, 12, 'rgba(255, 252, 244, 0.94)', '#e2c992', 1.2);
    this.fillRoundRect(ctx, 19, headTop + 4, 34, 34, 8, portraitBg, portraitBorder, hazardKind ? 1.8 : 1.1);
    this.drawCatSprite(ctx, core.catPose, p.catAccessory, p.catOutfit, 20, headTop + 5, 32, timeMs, core.getCatToolAction(), core.getCatWeatherMood(), burstShock);
    if (hazardKind) {
      this.fillRoundRect(ctx, 35, headTop + 2, 20, 11, 5.5, hazardKind === 'mix' ? '#9333ea' : '#dc2626', '#ffffff', 1);
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 7.5px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(hazardKind === 'mix' ? '混' : '漏', 45, headTop + 8);
    }
    core.addRegion({ id: 'game-cat', x: 15, y: headTop + 2, w: 42, h: 42, onTap: () => core.petGameCat() });

    ctx.textAlign = 'left';
    const levelTitle = core.localizedLevel();
    const levelSub = core.getLevelSubtitle();
    const slotInDistrict = level.id - level.region * LEVELS_PER_REGION;
    const isDaily = Boolean(core.session.running && core.session.run?.kind === 'daily');
    const isDuplicateTitle = isDaily
      || (!core.session.running && (slotInDistrict >= AUTHORED_PER_REGION || levelSub.replace(/\s*\/\s*/g, ' ') === levelTitle));
    const hudBuffs = core.getActiveLevelTechBuffLabels().slice(0, 2);

    if (hudBuffs.length > 0) {
      ctx.fillStyle = '#451a03';
      ctx.font = `900 15px ${FONT_FAMILY}`;
      ctx.fillText(levelTitle, 60, headTop + 14.5, 214);

      hudBuffs.forEach((label, idx) => {
        const bx = idx === 0 ? 60 : 172;
        const bw = hudBuffs.length === 1 ? 210 : 106;
        const by = headTop + 23;
        this.fillRoundRect(ctx, bx, by, bw, 15, 7.5, 'rgba(236, 253, 245, 0.92)');
        ctx.fillStyle = '#047857';
        ctx.font = `700 9px ${FONT_FAMILY}`;
        ctx.textAlign = 'center';
        ctx.fillText(label, bx + bw / 2, by + 8, bw - 8);
      });
      ctx.textAlign = 'left';
    } else if (isDuplicateTitle) {
      ctx.fillStyle = '#451a03';
      ctx.font = `900 17px ${FONT_FAMILY}`;
      ctx.fillText(levelTitle, 60, headTop + 21.5, 212);
    } else {
      ctx.fillStyle = '#92400e';
      ctx.font = `700 10.5px ${FONT_FAMILY}`;
      ctx.fillText(levelSub, 60, headTop + 13.5, 214);

      ctx.fillStyle = '#451a03';
      ctx.font = `900 15.5px ${FONT_FAMILY}`;
      ctx.fillText(levelTitle, 60, headTop + 30.5, 212);
    }

    // 3-star goal on right (or pure target in Arena speedrun)
    const starTex = res.get('star-earned');
    const isArenaHud = core.session.mode === 'arena';
    if (isArenaHud) {
      drawUiIcon(ctx, 'clock', 292, headTop + 14, 13);
    } else if (starTex) {
      ctx.drawImage(starTex, 286, headTop + 7, 14, 14);
    } else {
      drawUiIcon(ctx, 'star', 293, headTop + 14, 13);
    }
    ctx.fillStyle = '#78350f';
    ctx.font = `700 10px ${FONT_FAMILY}`;
    ctx.fillText(core.t('target'), 303, headTop + 14);
    ctx.fillStyle = '#b45309';
    ctx.font = `900 13px ${FONT_FAMILY}`;
    ctx.fillText(`≤ ${core.session.threeStarTarget} 步`, 286, headTop + 32);

    // 2. Status Bar (airy warm bar with soft hairline border)
    this.fillRoundRect(ctx, 14, statusTop, 347, 30, 10, 'rgba(255, 252, 244, 0.92)', '#e5cfa0', 1.2);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#92400e';
    ctx.font = `700 11px ${FONT_FAMILY}`;
    ctx.fillText(core.t('moves'), 22, statusTop + 17);
    ctx.fillStyle = '#451a03';
    ctx.font = `900 20px ${FONT_FAMILY}`;
    const moveText = String(core.session.moves).padStart(2, '0');
    ctx.fillText(moveText, 54, statusTop + 17.5);
    if (core.session.stepLimit !== null) {
      ctx.fillStyle = '#78350f';
      ctx.font = `800 11.5px ${FONT_FAMILY}`;
      ctx.fillText(`/${core.session.stepLimit}`, 82, statusTop + 19);
    }

    if (core.session.techBuffs.firstRotateFree && !core.session.firstRotateFreeUsed && core.session.phase === 'playing') {
      this.fillRoundRect(ctx, 106, statusTop + 8, 60, 18, 9, '#ecfdf5', '#10b981', 1.1);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#047857';
      ctx.font = `900 8.5px ${FONT_FAMILY}`;
      ctx.fillText(core.t('firstRotateFreeHud'), 136, statusTop + 17.5, 54);
    }

    const bulbCounterTex = res.get('icon-bulb');
    if (bulbCounterTex) {
      this.drawAspectImage(ctx, bulbCounterTex, 174, statusTop + 16, 15, 16, 58, 88);
    } else {
      drawUiIcon(ctx, 'hint', 174, statusTop + 16, 13);
    }
    ctx.textAlign = 'left';
    ctx.fillStyle = core.session.phase === 'won' ? '#d97706' : '#78350f';
    ctx.font = `800 14px ${FONT_FAMILY}`;
    ctx.fillText(`${core.session.circuit.lit.size} / ${level.goals.length}`, 184, statusTop + 17.5);

    if (core.session.running && core.session.timeLeft !== null) {
      const urgent = core.session.timeLeft <= 10;
      const pulse = urgent ? 0.65 + 0.35 * Math.sin(timeMs / 120) : 1;
      if (urgent) {
        this.fillRoundRect(ctx, 294, statusTop + 5, 64, 24, 12, `rgba(220, 38, 38, ${0.14 * pulse})`, `rgba(220, 38, 38, ${0.75 * pulse})`, 1.4);
      }
      drawUiIcon(ctx, 'clock', 334, statusTop + 16, 12);
      ctx.textAlign = 'left';
      ctx.fillStyle = urgent ? '#dc2626' : '#78350f';
      ctx.font = `900 14px ${FONT_FAMILY}`;
      ctx.fillText(`${Math.ceil(core.session.timeLeft)}秒`, 343, statusTop + 17.5);
    } else {
      const earned = core.getAttemptStars();
      const emptyStarTex = res.get('star-empty');
      for (let s = 0; s < 3; s++) {
        const tex = s < earned ? starTex : emptyStarTex;
        if (tex) ctx.drawImage(tex, 294 + s * 20, statusTop + 7, 19, 19);
      }
    }

    // 3. Circuit Board Frame (centered with clean top/bottom breathing room)
    const frameSize = 334;
    const frameX = (this.vw - frameSize) / 2;
    const frameY = statusTop + 34 + Math.max(0, this.vh - 667) * 0.42;
    this.fillRoundRect(ctx, frameX, frameY + 5, frameSize, frameSize, 10, 'rgba(120, 53, 15, 0.35)');
    this.fillRoundRect(ctx, frameX, frameY, frameSize, frameSize, 10, '#fefae0', '#d9a42e', 2.2);

    this.drawBoard(ctx, core, res, frameX + 10, frameY + 10, frameSize - 20, timeMs);

    if (core.session.running && core.session.phase === 'playing' && core.session.timeLeft !== null && core.session.timeLeft <= 10) {
      const danger = 0.28 + 0.35 * Math.abs(Math.sin(timeMs / 160));
      ctx.save();
      ctx.strokeStyle = `rgba(239, 68, 68, ${danger})`;
      ctx.lineWidth = 4;
      this.roundRectPath(ctx, frameX + 1, frameY + 1, frameSize - 2, frameSize - 2, 10);
      ctx.stroke();
      ctx.restore();
    }

    // Active weather & mapped backdrop description tag floating on the board frame edge
    const gameMode = core.session.mode;
    const toolsAllowed = gameMode === 'campaign' || gameMode === 'daily' || gameMode === 'endless';
    const availableTools = toolsAllowed ? core.getAvailableToolsForLevel() : [];
    const showToolBar = toolsAllowed && availableTools.length > 0;
    const remTools = core.session.toolsRemainingThisLevel;
    const maxTools = core.session.maxToolsPerLevel;
    const limitLabel = core.t('toolStageLimit', { left: remTools, max: maxTools });
    let limitW = 0;
    if (showToolBar) {
      ctx.font = `800 9.5px ${FONT_FAMILY}`;
      limitW = Math.min(150, ctx.measureText(limitLabel).width + 30);
    }

    let rightTagW = limitW;
    if (gameMode === 'arena') {
      const seedText = core.t('arenaShareSeed', { seed: core.arenaChallengeSeed ?? 0 });
      ctx.font = `800 9.5px ${FONT_FAMILY}`;
      rightTagW = Math.min(136, ctx.measureText(seedText).width + 24);
    } else if (gameMode === 'custom') {
      const customTag = core.customPlayIsAuthor
        ? core.t('customAuthorLevelTitle')
        : core.customFriendBestMoves !== null
          ? core.t('customHudFriend', { moves: core.customFriendBestMoves })
          : core.t('customLevelTitle');
      ctx.font = `800 9.5px ${FONT_FAMILY}`;
      rightTagW = Math.min(148, ctx.measureText(customTag).width + 24);
    }

    const weather = core.getWeatherState();
    const backdrop = core.getWeatherBackdrop(weather);
    const chipLabel = core.session.mode === 'daily'
      ? (core.session.run?.stage === 0
          ? `${core.weatherLabel(weather)} · 暖心首单`
          : core.weatherBackdropDesc(weather))
      : core.session.running
        ? `${core.weatherLabel(weather)} · ${core.weatherTerrainTag(weather)}`
        : core.weatherLabel(weather);
    const chipIcon: UiIconName = weather.weather === 'rain' ? 'rain' : weather.weather === 'snow' ? 'snow' : weather.timeOfDay === 'night' ? 'moon' : 'sun';
    ctx.font = `800 10px ${FONT_FAMILY}`;
    const maxChipW = rightTagW > 0 ? frameSize - rightTagW - 22 : frameSize - 16;
    const chipW = Math.min(maxChipW, ctx.measureText(chipLabel).width + 32);
    const chipY = frameY + frameSize + 4;
    this.fillRoundRect(ctx, frameX + 4, chipY, chipW, 16, 8, 'rgba(91, 66, 31, 0.88)', '#e2b857', 1.0);
    drawUiIcon(ctx, chipIcon, frameX + 12, chipY + 8, 10);
    ctx.fillStyle = '#fef3c7';
    ctx.textAlign = 'left';
    ctx.fillText(chipLabel, frameX + 23, chipY + 8.5, chipW - 28);

    // Combo burst
    if (core.comboTtl > 0) {
      const age = 1.3 - core.comboTtl;
      const scale = 0.7 + Math.min(0.45, age * 2.4);
      const alpha = core.comboTtl < 0.35 ? core.comboTtl / 0.35 : 1;
      ctx.save();
      ctx.translate(frameX + frameSize / 2, frameY + frameSize / 2 - 6);
      ctx.scale(scale, scale);
      ctx.globalAlpha = alpha;
      ctx.textAlign = 'center';
      ctx.font = `900 26px ${FONT_FAMILY}`;
      this.drawOutlinedText(ctx, `${core.t('superConduct')} ×${core.comboCount}`, 0, 0, '#fff7c2', '#a34a05', 6);
      ctx.restore();
    }

    // 4. Cat speech toast positioned strictly below board/weather chip and above action toolbar
    if (core.catBubbleText && core.catBubbleTtl > 0) {
      const bubbleY = this.vh - 150;
      const speechShock = core.getCatShockKind();
      const bBg = speechShock === 'mix'
        ? 'rgba(250, 245, 255, 0.97)'
        : speechShock === 'leak'
          ? 'rgba(254, 242, 242, 0.97)'
          : 'rgba(255, 253, 242, 0.96)';
      const bStroke = speechShock === 'mix' ? '#9333ea' : speechShock === 'leak' ? '#dc2626' : '#dfb457';
      const bText = speechShock === 'mix' ? '#581c87' : speechShock === 'leak' ? '#991b1b' : '#5b421f';
      this.fillRoundRect(ctx, 18, bubbleY, this.vw - 36, 30, 14, bBg, bStroke, speechShock ? 1.8 : 1.2);
      ctx.fillStyle = bText;
      ctx.textAlign = 'center';
      ctx.font = `700 10.5px ${FONT_FAMILY}`;
      if (ctx.measureText(core.catBubbleText).width > this.vw - 56) {
        ctx.font = `700 9.5px ${FONT_FAMILY}`;
        this.drawWrappedText(ctx, core.catBubbleText, this.vw / 2, bubbleY + 15.5, this.vw - 54, 12, 2);
      } else {
        ctx.fillText(core.catBubbleText, this.vw / 2, bubbleY + 15.5, this.vw - 54);
      }
    }

    if (toolsAllowed) {
      if (showToolBar) {
        ctx.font = `800 9.5px ${FONT_FAMILY}`;
        this.fillRoundRect(
          ctx,
          frameX + frameSize - limitW - 8,
          chipY,
          limitW,
          18,
          9,
          remTools > 0 ? 'rgba(91, 66, 31, 0.94)' : 'rgba(127, 29, 29, 0.92)',
          remTools > 0 ? '#f59e0b' : '#f87171',
          1.2,
        );
        drawUiIcon(ctx, 'toolbox', frameX + frameSize - limitW + 6, chipY + 9, 11);
        ctx.fillStyle = remTools > 0 ? '#fef3c7' : '#fee2e2';
        ctx.textAlign = 'left';
        ctx.fillText(limitLabel, frameX + frameSize - limitW + 18, chipY + 9.5, limitW - 26);
      }

      const actions: { id: string; label: string; icon: UiIconName; kind: string; count?: number; capped?: boolean; disabled?: boolean; onTap: () => void }[] = [
        {
          id: 'act-restart', label: core.t('restart'), icon: 'restart', kind: 'restart',
          onTap: () => core.restartAttempt(),
        },
        {
          id: 'act-hint', label: core.t(core.session.hintBusy ? 'computing' : 'hint'), icon: 'hint', kind: 'hint',
          count: core.hintFreeLeft,
          disabled: gameMode === 'daily',
          onTap: () => core.requestHint(),
        },
      ];
      if (availableTools.includes('wrench')) {
        actions.push({
          id: 'tool-wrench', label: core.t('toolWrench'), icon: TOOL_ICONS.wrench, kind: 'wrench', count: p.tools.wrench,
          capped: remTools <= 0, onTap: () => core.toggleTool('wrench'),
        });
      }
      if (availableTools.includes('drill')) {
        actions.push({
          id: 'tool-drill', label: core.t('toolDrill'), icon: TOOL_ICONS.drill, kind: 'drill', count: p.tools.drill,
          capped: remTools <= 0, onTap: () => core.toggleTool('drill'),
        });
      }
      if (availableTools.includes('patch')) {
        actions.push({
          id: 'tool-patch', label: core.t('toolPatch'), icon: TOOL_ICONS.patch, kind: 'patch', count: p.tools.patch,
          capped: remTools <= 0, onTap: () => core.toggleTool('patch'),
        });
      }

      const count = actions.length;
      const gap = count >= 5 ? 8 : count === 4 ? 10 : count === 3 ? 14 : 18;
      const maxDockW = this.vw - 30;
      const btnW = count <= 2
        ? Math.min(116, Math.floor((maxDockW - gap) / 2))
        : count === 3
          ? Math.min(96, Math.floor((maxDockW - gap * 2) / 3))
          : Math.min(74, Math.floor((maxDockW - gap * (count - 1)) / count));
      const startX = (this.vw - (btnW * count + gap * (count - 1))) / 2;
      actions.forEach((act, idx) => {
        const bx = startX + idx * (btnW + gap);
        const by = this.vh - 98;
        const bh = 62;
        const isArmedTool = core.armedTool === act.kind;
        const isHintedTool = core.pulseToolHint === act.kind && !act.capped;
        const isDisabled = act.capped || act.disabled;
        ctx.save();
        if (isDisabled) ctx.globalAlpha = 0.52;
        this.fillRoundRect(ctx, bx, by + 2, btnW, bh, 14, 'rgba(120, 53, 15, 0.14)');
        const bg = isArmedTool
          ? '#d97706'
          : isHintedTool
            ? '#fff7dc'
            : '#fffcf2';
        const border = isArmedTool
          ? '#b45309'
          : isHintedTool
            ? '#f59e0b'
            : '#e2c992';
        this.fillRoundRect(ctx, bx, by, btnW, bh, 14, bg, border, isHintedTool ? 2.0 : 1.3);
        ctx.textAlign = 'center';
        const iconY = act.count === undefined ? by + 21 : by + 18;
        const labelY = act.count === undefined ? by + 44 : by + 39;
        this.drawToolBadgeIcon(ctx, act.kind, act.icon, bx + btnW / 2, iconY, 22, 18);
        ctx.fillStyle = isArmedTool
          ? '#ffffff'
          : act.kind === 'hint'
            ? '#8c5a12'
            : '#5b421f';
        ctx.font = `800 ${btnW < 68 ? 10.5 : 11.5}px ${FONT_FAMILY}`;
        ctx.fillText(act.label, bx + btnW / 2, labelY, btnW - 8);

        if (act.count !== undefined) {
          ctx.fillStyle = act.capped ? '#dc2626' : act.count > 0 ? '#b45309' : '#94a3b8';
          ctx.font = `800 10px ${FONT_FAMILY}`;
          ctx.fillText(act.capped ? `${remTools}/${maxTools}` : `×${act.count}`, bx + btnW / 2, by + 53);
        }

        if (act.kind === 'hint' && core.session.usedHint) {
          ctx.fillStyle = '#eab308';
          ctx.beginPath();
          ctx.arc(bx + btnW - 11, by + 11, 4, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
        core.addRegion({ id: act.id, x: bx, y: by, w: btnW, h: bh + 4, onTap: act.onTap });
      });

      const footerNote = showToolBar ? core.t('toolFreeMoveHint') : core.t('boardTapHint');
      ctx.font = `700 10px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255, 251, 235, 0.9)';
      ctx.fillText(footerNote, this.vw / 2, this.vh - 18, this.vw - 36);
    }

    if (gameMode === 'arena') {
      const seedText = core.t('arenaShareSeed', { seed: core.arenaChallengeSeed ?? 0 });
      ctx.font = `800 9.5px ${FONT_FAMILY}`;
      const tagW = Math.min(136, ctx.measureText(seedText).width + 24);
      this.fillRoundRect(
        ctx,
        frameX + frameSize - tagW - 8,
        chipY,
        tagW,
        18,
        9,
        'rgba(16, 38, 60, 0.92)',
        '#f59e0b',
        1.2,
      );
      ctx.fillStyle = '#fef3c7';
      ctx.textAlign = 'center';
      ctx.fillText(seedText, frameX + frameSize - tagW / 2 - 8, chipY + 9.5, tagW - 10);

      const arenaActions: { id: string; label: string; icon: UiIconName; bg: string; border: string; textColor: string; disabled?: boolean; onTap: () => void }[] = [
        {
          id: 'arena-restart',
          label: core.t('arenaRestartBtn'),
          icon: 'clock',
          bg: '#fff7ed',
          border: '#f59e0b',
          textColor: '#9a3412',
          onTap: () => core.retryArena(),
        },
      ];
      const bw = 168;
      const gap = 16;
      const startX = (this.vw - (bw * arenaActions.length + gap * Math.max(0, arenaActions.length - 1))) / 2;
      const by = this.vh - 104;
      const bh = 58;
      arenaActions.forEach((act, idx) => {
        const bx = startX + idx * (bw + gap);
        ctx.save();
        if (act.disabled) ctx.globalAlpha = 0.52;
        this.fillRoundRect(ctx, bx, by + 3, bw, bh, 12, '#2d5780');
        this.fillRoundRect(ctx, bx, by, bw, bh, 12, act.bg, act.border, 1.8);
        drawUiIcon(ctx, act.icon, bx + 28, by + bh / 2, 20);
        ctx.textAlign = 'left';
        ctx.fillStyle = act.textColor;
        ctx.font = `900 13px ${FONT_FAMILY}`;
        ctx.fillText(act.label, bx + 46, by + bh / 2 + 1, bw - 54);
        ctx.restore();
        core.addRegion({ id: act.id, x: bx, y: by, w: bw, h: bh + 4, onTap: act.onTap });
      });
    }

    if (gameMode === 'custom') {
      const customTag = core.customPlayIsAuthor
        ? core.t('customAuthorLevelTitle')
        : core.customFriendBestMoves !== null
          ? core.t('customHudFriend', { moves: core.customFriendBestMoves })
          : core.t('customLevelTitle');
      ctx.font = `800 9.5px ${FONT_FAMILY}`;
      const tagW = Math.min(148, ctx.measureText(customTag).width + 24);
      this.fillRoundRect(
        ctx,
        frameX + frameSize - tagW - 8,
        chipY,
        tagW,
        18,
        9,
        'rgba(16, 38, 60, 0.92)',
        '#34d399',
        1.2,
      );
      ctx.fillStyle = '#a7f3d0';
      ctx.textAlign = 'center';
      ctx.fillText(customTag, frameX + frameSize - tagW / 2 - 8, chipY + 9.5, tagW - 10);

      const customActions: { id: string; label: string; icon: UiIconName; bg: string; border: string; textColor: string; onTap: () => void }[] = [
        {
          id: core.customPlayIsAuthor ? 'custom-back-editor' : 'custom-restart',
          label: core.t(core.customPlayIsAuthor ? 'customBackEditorBtn' : 'restart'),
          icon: core.customPlayIsAuthor ? 'wrench' : 'clock',
          bg: '#eff6ff',
          border: '#3b82f6',
          textColor: '#1e3a8a',
          onTap: () => (core.customPlayIsAuthor ? core.returnToEditorFromCustom() : core.retryCustomLevel()),
        },
        {
          id: 'custom-share',
          label: core.t('customShareCodeAction'),
          icon: 'sparkle',
          bg: '#ecfdf5',
          border: '#10b981',
          textColor: '#065f46',
          onTap: () => { void core.shareCustomLevel(); },
        },
      ];
      const bw = Math.min(158, Math.floor((this.vw - 48) / 2));
      const gap = 16;
      const startX = (this.vw - (bw * customActions.length + gap * (customActions.length - 1))) / 2;
      const by = this.vh - 104;
      const bh = 58;
      customActions.forEach((act, idx) => {
        const bx = startX + idx * (bw + gap);
        this.fillRoundRect(ctx, bx, by + 3, bw, bh, 12, '#2d5780');
        this.fillRoundRect(ctx, bx, by, bw, bh, 12, act.bg, act.border, 1.8);
        this.drawToolBadgeIcon(ctx, act.icon, act.icon, bx + 26, by + bh / 2, 24, 20);
        ctx.textAlign = 'left';
        ctx.fillStyle = act.textColor;
        ctx.font = `900 13px ${FONT_FAMILY}`;
        ctx.fillText(act.label, bx + 44, by + bh / 2 + 1, bw - 52);
        core.addRegion({ id: act.id, x: bx, y: by, w: bw, h: bh + 4, onTap: act.onTap });
      });
    }
  }

  private drawBoard(
    ctx: CanvasRenderingContext2D,
    core: GameCore,
    res: ResourceManager,
    bx: number,
    by: number,
    boardSide: number,
    timeMs: number,
  ): void {
    const level = core.session.level;
    const size = level.size;
    const gap = Math.max(3, Math.min(6, boardSide * 0.015));
    const cellSize = (boardSide - gap * (size - 1)) / size;
    const stride = cellSize + gap;
    const positions = level.tiles.map((_t, index) => ({
      x: bx + (index % size) * stride + cellSize / 2,
      y: by + Math.floor(index / size) * stride + cellSize / 2,
    }));

    const unit = (cellSize * geometry.displayScale) / geometry.textureSize;
    const face = (geometry.center - geometry.faceInset - 1) * unit;

    const connectedNeighbor = (idx: number, dirIdx: number): number | null => {
      const next = neighbor(idx, dirIdx, size);
      const d = DIRECTIONS[dirIdx];
      return next !== null
        && (core.session.circuit.masks[idx] & d.bit)
        && (core.session.circuit.masks[next] & d.opposite)
        ? next
        : null;
    };

    // 1. Copper joins between connected neighbors
    positions.forEach((at, idx) => {
      DIRECTIONS.forEach((d, dirIdx) => {
        const next = connectedNeighbor(idx, dirIdx);
        if (next === null || next < idx) return;
        const other = positions[next];
        const ax = at.x + d.dx * face;
        const ay = at.y + d.dy * face;
        const obx = other.x - d.dx * face;
        const oby = other.y - d.dy * face;
        ctx.lineCap = 'butt';
        ctx.strokeStyle = '#5b3a1a';
        ctx.lineWidth = geometry.collarWidth * unit;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(obx, oby);
        ctx.stroke();

        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = (geometry.collarWidth - 4) * unit;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(obx, oby);
        ctx.stroke();
      });
    });

    // 2. Tile sprites + designer bulbs & base mechanics (rock, pit, bridge lower)
    level.tiles.forEach((tile, idx) => {
      const at = positions[idx];
      let texKey = `tile-${tile.kind}`;
      if (tile.kind === 'bulb' || tile.kind === 'bridge' || tile.kind === 'rock' || tile.kind === 'pit') {
        texKey = 'tile-empty';
      } else if (tile.kind === 'oneWay') {
        texKey = 'tile-straight';
      }

      const tex = res.get(texKey);
      const drawDim = cellSize * geometry.displayScale;
      const angleDeg = canRotateTile(tile) ? (core.visualAngles[idx] ?? core.session.rotations[idx] * 90) : tile.initial * 90;

      const litAge = tile.kind === 'bulb' && core.litAt[idx] !== undefined
        ? core.clockMs - core.litAt[idx]
        : 99999;
      const popAge = core.tilePopAt[idx] !== undefined
        ? core.clockMs - core.tilePopAt[idx]
        : 99999;
      const bulbPop = litAge < 520
        ? 1 + 0.22 * Math.exp(-litAge / 150) * Math.sin(litAge / 34)
        : 1;
      const rotPop = !core.session.progress.reducedMotion && popAge >= 0 && popAge < 220
        ? 1 + 0.13 * Math.exp(-popAge / 65) * Math.sin(popAge / 24)
        : 1;
      const isPressed = core.pressedTileIndex === idx;
      const pressScale = isPressed ? (size >= 6 ? 1.08 : 1.06) : 1;
      const pop = bulbPop * rotPop * pressScale;
      ctx.save();
      ctx.translate(at.x, at.y);
      if (pop !== 1) ctx.scale(pop, pop);
      if (tile.kind === 'empty') ctx.globalAlpha = 0.42;
      else if (tile.kind === 'bulb') ctx.globalAlpha = 0.92;
      else if (tile.kind === 'bridge') ctx.globalAlpha = 0.75;
      else if (tile.kind === 'rock') ctx.globalAlpha = 0.88;
      else if (tile.kind === 'pit') ctx.globalAlpha = 0.72;
      else if (tile.kind === 'obstacle') ctx.globalAlpha = 0.84;
      ctx.rotate((angleDeg * Math.PI) / 180);
      if (tex) ctx.drawImage(tex, -drawDim / 2, -drawDim / 2, drawDim, drawDim);
      ctx.restore();

      if (!core.session.progress.reducedMotion && popAge >= 0 && popAge < 220) {
        const rotFx = res.get('fx-rotation');
        if (rotFx) {
          const tRot = popAge / 220;
          const fxSize = cellSize * (1.02 + tRot * 0.18);
          ctx.save();
          ctx.translate(at.x, at.y);
          ctx.rotate(tRot * 0.9);
          ctx.globalAlpha = (1 - tRot) * 0.72;
          ctx.drawImage(rotFx, -fxSize / 2, -fxSize / 2, fxSize, fxSize);
          ctx.restore();
        }
      }

      if (tile.kind === 'bulb') {
        const isLit = core.session.circuit.lit.has(idx);
        const goalPos = level.goals.indexOf(idx);
        const targetColor = goalPos >= 0 ? level.goalColors?.[goalPos] : undefined;
        const bulbState = core.session.circuit.bulbStates?.get(idx);
        const bulbTint = bulbState === 'mixed'
          ? 'mixed'
          : isLit && targetColor
            ? targetColor
            : bulbState && bulbState !== 'off'
              ? bulbState
              : undefined;

        // Copper port stem + collar connecting bottom edge (dir=2) to bulb base
        ctx.save();
        ctx.translate(at.x, at.y);
        if (pop !== 1) ctx.scale(pop, pop);
        const portBottom = (geometry.center - geometry.faceInset) * unit;
        const collarTop = cellSize * 0.14;
        ctx.lineCap = 'butt';
        ctx.strokeStyle = '#5b3a1a';
        ctx.lineWidth = geometry.collarWidth * unit;
        ctx.beginPath();
        ctx.moveTo(0, portBottom);
        ctx.lineTo(0, collarTop);
        ctx.stroke();
        ctx.strokeStyle = isLit ? (targetColor === 'red' ? '#f87171' : targetColor === 'blue' ? '#38bdf8' : '#f6b952') : '#f59e0b';
        ctx.lineWidth = (geometry.collarWidth - 5) * unit;
        ctx.beginPath();
        ctx.moveTo(0, portBottom);
        ctx.lineTo(0, collarTop);
        ctx.stroke();
        ctx.restore();

        const skinOrColoredBulb = targetColor && !isLit && bulbState === 'off' ? 'sunlight' : core.session.progress.skin;
        this.drawDesignerBulb(ctx, at.x, at.y, cellSize * pop, skinOrColoredBulb, isLit || bulbState === 'mixed', timeMs, bulbTint);
        if (targetColor) {
          this.drawColorRoleBadge(ctx, at.x, at.y, cellSize, targetColor, 'bulb');
        }
      }

      if (tile.kind === 'power' && level.sources?.length) {
        const srcSpec = level.sources.find((s) => s.cell === idx);
        if (srcSpec) {
          const dualTex = res.get('tile-dual-power');
          if (dualTex) {
            const ds = cellSize * 0.44;
            ctx.drawImage(dualTex, at.x - cellSize * 0.46, at.y - cellSize * 0.46, ds, ds);
          }
          this.drawColorRoleBadge(ctx, at.x, at.y, cellSize, srcSpec.color, 'power');
        }
      }

      if (tile.kind === 'bulb' && litAge < 360) {
        const ratio = litAge / 360;
        const goalPos = level.goals.indexOf(idx);
        const targetColor = goalPos >= 0 ? level.goalColors?.[goalPos] : undefined;
        const ignTex = res.get('fx-bulb-ignition');
        ctx.save();
        ctx.globalAlpha = 1 - ratio;
        if (ignTex && !targetColor) {
          const fxSize = cellSize * (0.9 + ratio * 0.55);
          ctx.drawImage(ignTex, at.x - fxSize / 2, at.y - fxSize / 2, fxSize, fxSize);
        } else {
          ctx.strokeStyle = targetColor === 'red' ? '#fca5a5' : targetColor === 'blue' ? '#7dd3fc' : '#fff6c9';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(at.x, at.y, cellSize * (0.5 + ratio * 0.45), 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      }
      if (tile.kind === 'bridge') this.drawBridgeLower(ctx, at.x, at.y, cellSize);
      const boardWeather = core.getWeatherState().weather;
      if (tile.kind === 'rock') this.drawRockTile(ctx, at.x, at.y, cellSize, boardWeather === 'snow');
      if (tile.kind === 'pit') {
        const leaking = core.session.circuit.pitLeaks?.has(idx) ?? false;
        this.drawPitTile(ctx, at.x, at.y, cellSize, boardWeather === 'rain', timeMs, leaking, core.t('pitLeakWarning'));
      }

      const expand = size >= 6 ? 5 : 0;
      core.addRegion({
        id: `tile-${idx}`,
        x: at.x - cellSize / 2 - expand,
        y: at.y - cellSize / 2 - expand,
        w: cellSize + expand * 2,
        h: cellSize + expand * 2,
        onTap: () => core.tapTile(idx),
      });
    });

    // 3. Lower / normal current glow
    const faceGlow = (geometry.center - geometry.faceInset) * unit;
    for (const idx of core.session.circuit.powered) {
      const tile = level.tiles[idx];
      const at = positions[idx];
      const mask = core.session.circuit.masks[idx];
      if (!at || tile.kind === 'bulb' || tile.kind === 'power') continue;
      const extent = (ord: number) => (connectedNeighbor(idx, ord) === null ? faceGlow : stride / 2);

      if (tile.kind === 'bridge') {
        const ch = core.session.circuit.poweredChannels.get(idx);
        if (ch?.h) {
          const tone = this.wireGlowTone(core.session.circuit, idx, 'h');
          this.drawGlowLine(ctx, at, [{ x: -extent(3), y: 0 }, { x: extent(1), y: 0 }], cellSize, idx * 0.163 + 0.11, timeMs, tone);
        }
        continue;
      }

      const tone = this.wireGlowTone(core.session.circuit, idx);
      if (tile.kind === 'elbow') {
        const radius = geometry.elbowRadius * unit;
        const rot = core.session.rotations[idx];
        const pts: { x: number; y: number }[] = [{ x: extent((1 + rot) % 4), y: 0 }, { x: radius, y: 0 }];
        for (let step = 1; step <= 18; step++) {
          const t = step / 18;
          pts.push({ x: (1 - t) ** 2 * radius, y: t ** 2 * radius });
        }
        pts.push({ x: 0, y: extent((2 + rot) % 4) });
        const rad = (rot * Math.PI) / 2;
        const rotPts = pts.map((pt) => ({
          x: pt.x * Math.cos(rad) - pt.y * Math.sin(rad),
          y: pt.x * Math.sin(rad) + pt.y * Math.cos(rad),
        }));
        this.drawGlowLine(ctx, at, rotPts, cellSize, idx * 0.163, timeMs, tone);
      } else {
        DIRECTIONS.forEach((d, ord) => {
          if (mask & d.bit) {
            this.drawGlowLine(ctx, at, [{ x: 0, y: 0 }, { x: d.dx * extent(ord), y: d.dy * extent(ord) }], cellSize, idx * 0.163 + ord * 0.29, timeMs, tone);
          }
        });
      }
    }

    // 3.3 Live current open-end tips (subtle electric sparks where live current awaits connection)
    if (core.session.active && !core.session.progress.reducedMotion) {
      const tipPulse = 0.5 + 0.5 * Math.sin(timeMs / 170);
      for (const idx of core.session.circuit.powered) {
        const tile = level.tiles[idx];
        if (tile.kind === 'bulb') continue;
        const at = positions[idx];
        const mask = core.session.circuit.masks[idx];
        DIRECTIONS.forEach((d, ord) => {
          if (!(mask & d.bit) || connectedNeighbor(idx, ord) !== null) return;
          if (tile.kind === 'bridge') {
            const ch = core.session.circuit.poweredChannels.get(idx);
            if ((ord === 1 || ord === 3) && !ch?.h) return;
            if ((ord === 0 || ord === 2) && !ch?.v) return;
          }
          const nxt = neighbor(idx, ord, size);
          if (nxt === null) return;
          const nt = level.tiles[nxt];
          if (!isRotatable(nt.kind) && nt.kind !== 'bulb' && nt.kind !== 'bridge') return;
          const tx = at.x + d.dx * (faceGlow + 1.5);
          const ty = at.y + d.dy * (faceGlow + 1.5);
          ctx.save();
          ctx.fillStyle = '#fef08a';
          ctx.globalAlpha = 0.45 + 0.45 * tipPulse;
          ctx.beginPath();
          ctx.arc(tx, ty, Math.max(2.1, cellSize * (0.045 + 0.02 * tipPulse)), 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#38e8d8';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(tx, ty);
          ctx.lineTo(tx + d.dx * (3 + 2.5 * tipPulse), ty + d.dy * (3 + 2.5 * tipPulse));
          ctx.stroke();
          ctx.restore();
        });
      }
    }

    // 3.35 Live pit ground-fault leakage arcs
    if (core.session.circuit.leakEdges?.length) {
      const leakPulse = 0.55 + 0.45 * Math.sin(timeMs / 95);
      for (const [wireIdx, pitIdx] of core.session.circuit.leakEdges) {
        const pa = positions[wireIdx];
        const pb = positions[pitIdx];
        if (!pa || !pb) continue;
        const dx = pb.x - pa.x;
        const dy = pb.y - pa.y;
        const len = Math.max(1, Math.hypot(dx, dy));
        const nx = -dy / len;
        const ny = dx / len;
        const startX = pa.x + dx * 0.36;
        const startY = pa.y + dy * 0.36;
        const endX = pa.x + dx * 0.72;
        const endY = pa.y + dy * 0.72;
        const jitter = Math.sin(timeMs / 48 + wireIdx * 1.7) * Math.max(2.5, cellSize * 0.08);
        const midX = (startX + endX) / 2 + nx * jitter;
        const midY = (startY + endY) / 2 + ny * jitter;

        ctx.save();
        ctx.lineCap = 'round';
        ctx.strokeStyle = `rgba(239, 68, 68, ${0.42 + 0.42 * leakPulse})`;
        ctx.lineWidth = Math.max(4.5, cellSize * 0.11);
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.lineTo(midX, midY);
        ctx.lineTo(endX, endY);
        ctx.stroke();

        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = Math.max(1.8, cellSize * 0.042);
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.lineTo(midX, midY);
        ctx.lineTo(endX, endY);
        ctx.stroke();

        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        ctx.arc(endX, endY, Math.max(2.2, cellSize * 0.055), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // 3.5 Current surge: a bright plasma wavefront advancing from the source
    const surgeAge = core.clockMs - core.flowStartedAt;
    if (surgeAge >= 0 && surgeAge < 950) {
      const depth = new Map<number, number>();
      depth.set(level.source, 0);
      const queue = [level.source];
      const adjacency = new Map<number, number[]>();
      for (const [a, b] of core.session.circuit.edges) {
        (adjacency.get(a) ?? adjacency.set(a, []).get(a)!).push(b);
        (adjacency.get(b) ?? adjacency.set(b, []).get(b)!).push(a);
      }
      let maxDepth = 0;
      for (let head = 0; head < queue.length; head++) {
        const node = queue[head];
        const d = depth.get(node) ?? 0;
        maxDepth = Math.max(maxDepth, d);
        for (const next of adjacency.get(node) ?? []) {
          if (depth.has(next)) continue;
          depth.set(next, d + 1);
          queue.push(next);
        }
      }
      const progress = Math.min(1, surgeAge / 650);
      const front = progress * (maxDepth + 1.5);
      for (const [a, b] of core.session.circuit.edges) {
        const da = depth.get(a) ?? 0;
        const db = depth.get(b) ?? 0;
        const d = Math.max(da, db);
        if (d > front + 0.08 || d < front - 1.7) continue;
        const pa = positions[a];
        const pb = positions[b];
        if (!pa || !pb) continue;
        const from = da <= db ? pa : pb;
        const to = da <= db ? pb : pa;
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        this.drawGlowLine(ctx, from, [{ x: 0, y: 0 }, { x: dx, y: dy }], cellSize * 1.12, d * 0.1, timeMs);
        const localT = Math.max(0, Math.min(1, front - (d - 1)));
        ctx.save();
        ctx.fillStyle = '#ffffff';
        ctx.globalAlpha = 0.92 * (1 - progress * 0.35);
        ctx.beginPath();
        ctx.arc(from.x + dx * localT, from.y + dy * localT, Math.max(2.6, cellSize * 0.065), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // 3.6 Victory full-circuit climax surge & bulb bloom before Result modal
    if (core.winSurgeTtl > 0) {
      const surgeProg = 1 - Math.max(0, Math.min(1, core.winSurgeTtl / core.winSurgeDuration));
      const flashAlpha = Math.sin(surgeProg * Math.PI);
      ctx.save();
      ctx.fillStyle = `rgba(254, 240, 138, ${0.14 * flashAlpha})`;
      this.roundRectPath(ctx, bx - 4, by - 4, boardSide + 8, boardSide + 8, 8);
      ctx.fill();

      // Golden core current boost over all connected circuit edges
      ctx.lineCap = 'round';
      for (const [a, b] of core.session.circuit.edges) {
        const pa = positions[a];
        const pb = positions[b];
        if (!pa || !pb) continue;
        ctx.strokeStyle = `rgba(253, 224, 71, ${0.42 * flashAlpha})`;
        ctx.lineWidth = Math.max(7, cellSize * 0.16);
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
        ctx.stroke();

        ctx.strokeStyle = `rgba(255, 255, 255, ${0.78 * flashAlpha})`;
        ctx.lineWidth = Math.max(2.2, cellSize * 0.055);
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
        ctx.stroke();
      }

      // Blooming shockwave rings around every lit bulb
      for (const goalIdx of level.goals) {
        const at = positions[goalIdx];
        if (!at) continue;
        const ringR = cellSize * (0.36 + surgeProg * 0.62);
        ctx.strokeStyle = `rgba(253, 224, 71, ${(1 - surgeProg * 0.7) * 0.92})`;
        ctx.lineWidth = Math.max(2.2, 4.2 * (1 - surgeProg * 0.5));
        ctx.beginPath();
        ctx.arc(at.x, at.y, ringR, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 4. Bridge overpass + upper vertical glow
    level.tiles.forEach((tile, idx) => {
      if (tile.kind !== 'bridge') return;
      const at = positions[idx];
      this.drawBridgeUpper(ctx, at.x, at.y, cellSize);
      const ch = core.session.circuit.poweredChannels.get(idx);
      if (ch?.v && core.session.circuit.powered.has(idx)) {
        const extent = (ord: number) => (connectedNeighbor(idx, ord) === null ? faceGlow : stride / 2);
        const tone = this.wireGlowTone(core.session.circuit, idx, 'v');
        this.drawGlowLine(ctx, at, [{ x: 0, y: -extent(0) }, { x: 0, y: extent(2) }], cellSize, idx * 0.163 + 0.53, timeMs, tone);
      }
    });

    // 5. Mechanic overlays: oneWay gates, locks, link badges, port arrows, mixed-circuit alerts
    const isSnowWeather = core.getWeatherState().weather === 'snow';
    level.tiles.forEach((tile, idx) => {
      const at = positions[idx];
      if (tile.kind === 'oneWay') {
        const angleDeg = canRotateTile(tile) ? (core.visualAngles[idx] ?? core.session.rotations[idx] * 90) : tile.initial * 90;
        const isPowered = core.session.circuit.powered.has(idx);
        this.drawOneWayGate(ctx, at.x, at.y, cellSize, angleDeg, isPowered, timeMs);
      }
      if (tile.switchId !== undefined) {
        const lit = core.session.circuit.litSwitches?.has(tile.switchId) ?? false;
        this.drawSwitchTriggerBadge(ctx, at.x, at.y, cellSize, tile.switchId, lit, timeMs);
      }
      if (tile.gateId !== undefined) {
        const open = core.session.circuit.openGates?.has(tile.gateId) ?? false;
        this.drawRelayGateBadge(ctx, at.x, at.y, cellSize, tile.gateId, open, timeMs);
      }
      if (tile.locked) this.drawLockedBadge(ctx, at.x, at.y, cellSize, isSnowWeather);
      if (tile.linkGroup) {
        this.drawLinkBadge(ctx, at.x, at.y, cellSize, tile.linkGroup, tile.linkDir === -1);
      }
      if (tile.kind === 'power' || tile.kind === 'bulb') this.drawPortArrow(ctx, at.x, at.y, cellSize, tile.kind);
      if (core.session.circuit.mixed?.has(idx)) {
        this.drawMixedWarningBadge(ctx, at.x, at.y, cellSize, core.t('colorMixedWarning'), timeMs);
      }
    });

    // 5.4 Active pressed tile pre-selection highlight (micro-enlarged glow & corner brackets)
    const pressedTile = core.pressedTileIndex;
    if (pressedTile !== null && positions[pressedTile]) {
      const at = positions[pressedTile];
      const pressScale = size >= 6 ? 1.08 : 1.06;
      const boxSize = cellSize * pressScale;
      const r = Math.max(6, Math.min(10, boxSize * 0.18));
      ctx.save();
      ctx.translate(at.x, at.y);

      // Subtle inner tint wash
      ctx.fillStyle = 'rgba(56, 189, 248, 0.18)';
      this.roundRectPath(ctx, -boxSize / 2, -boxSize / 2, boxSize, boxSize, r);
      ctx.fill();

      // Outer glowing halo
      ctx.shadowColor = '#38bdf8';
      ctx.shadowBlur = 10;
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.6;
      ctx.stroke();

      // Inner crisp white-cyan highlight
      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#f0f9ff';
      ctx.lineWidth = 1.4;
      this.roundRectPath(ctx, -boxSize / 2 + 1.2, -boxSize / 2 + 1.2, boxSize - 2.4, boxSize - 2.4, Math.max(4, r - 1.2));
      ctx.stroke();

      // Precision tech reticle corner brackets for craftsman aesthetic
      const bracketLen = Math.max(6, Math.min(12, boxSize * 0.22));
      const offset = boxSize / 2 + 2.5;
      ctx.strokeStyle = '#7dd3fc';
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      // Top-Left
      ctx.moveTo(-offset + bracketLen, -offset);
      ctx.lineTo(-offset, -offset);
      ctx.lineTo(-offset, -offset + bracketLen);
      // Top-Right
      ctx.moveTo(offset - bracketLen, -offset);
      ctx.lineTo(offset, -offset);
      ctx.lineTo(offset, -offset + bracketLen);
      // Bottom-Left
      ctx.moveTo(-offset + bracketLen, offset);
      ctx.lineTo(-offset, offset);
      ctx.lineTo(-offset, offset - bracketLen);
      // Bottom-Right
      ctx.moveTo(offset - bracketLen, offset);
      ctx.lineTo(offset, offset);
      ctx.lineTo(offset, offset - bracketLen);
      ctx.stroke();
      ctx.restore();
    }

    // 5.5 First-run coach mark: pulsing ring + pointing finger above the tile
    if (core.coachCell !== null && core.coachTtl > 0) {
      const at = positions[core.coachCell];
      if (at) {
        const pulse = 0.5 + 0.5 * Math.sin(timeMs / 220);
        ctx.save();
        ctx.strokeStyle = `rgba(253, 224, 71, ${0.55 + pulse * 0.4})`;
        ctx.lineWidth = 3.5;
        this.roundRectPath(
          ctx,
          at.x - cellSize * 0.58,
          at.y - cellSize * 0.58,
          cellSize * 1.16,
          cellSize * 1.16,
          10,
        );
        ctx.stroke();
        const bob = Math.sin(timeMs / 260) * 4;
        ctx.textAlign = 'center';
        ctx.font = `900 ${Math.max(18, cellSize * 0.42)}px ${FONT_FAMILY}`;
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = 'rgba(120, 53, 15, 0.85)';
        ctx.lineWidth = 3;
        ctx.strokeText('', at.x, at.y - cellSize * 0.78 + bob);
        drawUiIcon(ctx, 'hand', at.x, at.y - cellSize * 0.78 + bob, 28);
        ctx.restore();
      }
    }

    // 5.6 First-appearance mechanic weak-glow visual guide (link, oneWay, switch, color)
    if (core.mechanicGuide && core.mechanicGuide.ttl > 0) {
      const guide = core.mechanicGuide;
      const fade = Math.min(1, guide.ttl / 1.2);
      const pulse = 0.5 + 0.5 * Math.sin(timeMs / 260);
      ctx.save();
      ctx.globalAlpha = fade;

      for (const pair of guide.pairs) {
        const pa = positions[pair.from];
        const pb = positions[pair.to];
        if (!pa || !pb) continue;
        const lineColor = pair.color === 'red'
          ? 'rgba(251, 113, 133, 0.72)'
          : pair.color === 'blue'
            ? 'rgba(56, 189, 248, 0.75)'
            : pair.color === 'link'
              ? 'rgba(192, 132, 252, 0.75)'
              : 'rgba(253, 224, 71, 0.80)';
        const haloColor = pair.color === 'red'
          ? 'rgba(251, 113, 133, 0.20)'
          : pair.color === 'blue'
            ? 'rgba(56, 189, 248, 0.22)'
            : pair.color === 'link'
              ? 'rgba(192, 132, 252, 0.20)'
              : 'rgba(253, 224, 71, 0.24)';

        const mx0 = (pa.x + pb.x) / 2;
        const my0 = (pa.y + pb.y) / 2;
        const dx0 = pb.x - pa.x;
        const dy0 = pb.y - pa.y;
        const len = Math.max(1, Math.hypot(dx0, dy0));
        const arcLift = Math.min(28, len * 0.22);
        const cx0 = mx0 + (-dy0 / len) * arcLift;
        const cy0 = my0 + (dx0 / len) * arcLift;

        // Soft outer halo path
        ctx.lineCap = 'round';
        ctx.strokeStyle = haloColor;
        ctx.lineWidth = Math.max(6, cellSize * 0.14);
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.quadraticCurveTo(cx0, cy0, pb.x, pb.y);
        ctx.stroke();

        // Flowing weak-glow dashed line
        ctx.strokeStyle = lineColor;
        ctx.lineWidth = 2.2;
        ctx.setLineDash([6, 5]);
        ctx.lineDashOffset = -(timeMs / 32);
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.quadraticCurveTo(cx0, cy0, pb.x, pb.y);
        ctx.stroke();
        ctx.setLineDash([]);

        // Animated flowing bead from `from` -> `to`
        const bt = ((timeMs / 1000) * 0.85) % 1;
        const inv = 1 - bt;
        const bxDot = inv * inv * pa.x + 2 * inv * bt * cx0 + bt * bt * pb.x;
        const byDot = inv * inv * pa.y + 2 * inv * bt * cy0 + bt * bt * pb.y;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(bxDot, byDot, Math.max(2.8, cellSize * 0.065), 0, Math.PI * 2);
        ctx.fill();
      }

      for (const cellIdx of guide.cells) {
        const at = positions[cellIdx];
        const tile = level.tiles[cellIdx];
        if (!at || !tile) continue;
        let ringColor = '#38e8d8';
        if (guide.kind === 'switch') {
          ringColor = tile.switchId !== undefined ? '#fde047' : '#38bdf8';
        } else if (guide.kind === 'link') {
          ringColor = '#c084fc';
        } else if (guide.kind === 'color') {
          const src = level.sources?.find((s) => s.cell === cellIdx);
          const goalPos = level.goals.indexOf(cellIdx);
          const c = src?.color ?? (goalPos >= 0 ? level.goalColors?.[goalPos] : undefined);
          ringColor = c === 'red' ? '#fb7185' : '#38bdf8';
        }
        ctx.strokeStyle = ringColor;
        ctx.lineWidth = 2.4 + pulse * 0.9;
        ctx.globalAlpha = fade * (0.52 + pulse * 0.38);
        this.roundRectPath(
          ctx,
          at.x - cellSize * 0.54,
          at.y - cellSize * 0.54,
          cellSize * 1.08,
          cellSize * 1.08,
          8,
        );
        ctx.stroke();
      }
      ctx.restore();
    }

    // 5.7 Interactive Switch S <-> Gate G link preview when tapping or holding a Switch/Gate tile
    const hoveredPairTile = pressedTile !== null ? level.tiles[pressedTile] : null;
    const activePairId = hoveredPairTile?.switchId ?? hoveredPairTile?.gateId ?? core.focusedSwitchPair?.id ?? null;
    if (activePairId !== null) {
      const switchCells: number[] = [];
      const gateCells: number[] = [];
      level.tiles.forEach((t, idx) => {
        if (t.switchId === activePairId) switchCells.push(idx);
        if (t.gateId === activePairId) gateCells.push(idx);
      });
      if (switchCells.length > 0 && gateCells.length > 0) {
        const isOpen = core.session.circuit.litSwitches?.has(activePairId) ?? false;
        const fade = hoveredPairTile
          ? 1
          : Math.min(1, (core.focusedSwitchPair?.ttl ?? 1) / 0.5);
        const pulse = 0.5 + 0.5 * Math.sin(timeMs / 180);
        const strokeColor = isOpen
          ? 'rgba(52, 211, 153, 0.92)'
          : activePairId % 2 === 1
            ? 'rgba(251, 191, 36, 0.94)'
            : 'rgba(56, 189, 248, 0.94)';
        const haloColor = isOpen
          ? 'rgba(52, 211, 153, 0.28)'
          : activePairId % 2 === 1
            ? 'rgba(251, 191, 36, 0.28)'
            : 'rgba(56, 189, 248, 0.28)';

        ctx.save();
        ctx.globalAlpha = fade;
        for (const sIdx of switchCells) {
          const pa = positions[sIdx];
          if (!pa) continue;
          for (const gIdx of gateCells) {
            const pb = positions[gIdx];
            if (!pb) continue;
            const mx0 = (pa.x + pb.x) / 2;
            const my0 = (pa.y + pb.y) / 2;
            const dx0 = pb.x - pa.x;
            const dy0 = pb.y - pa.y;
            const len = Math.max(1, Math.hypot(dx0, dy0));
            const arcLift = Math.min(30, len * 0.22);
            const cx0 = mx0 + (-dy0 / len) * arcLift;
            const cy0 = my0 + (dx0 / len) * arcLift;

            ctx.lineCap = 'round';
            ctx.strokeStyle = haloColor;
            ctx.lineWidth = Math.max(7, cellSize * 0.16);
            ctx.setLineDash([]);
            ctx.beginPath();
            ctx.moveTo(pa.x, pa.y);
            ctx.quadraticCurveTo(cx0, cy0, pb.x, pb.y);
            ctx.stroke();

            ctx.strokeStyle = strokeColor;
            ctx.lineWidth = 2.6;
            ctx.setLineDash([7, 5]);
            ctx.lineDashOffset = -(timeMs / 26);
            ctx.beginPath();
            ctx.moveTo(pa.x, pa.y);
            ctx.quadraticCurveTo(cx0, cy0, pb.x, pb.y);
            ctx.stroke();
            ctx.setLineDash([]);

            const bt = ((timeMs / 1000) * 1.1) % 1;
            const inv = 1 - bt;
            const bxDot = inv * inv * pa.x + 2 * inv * bt * cx0 + bt * bt * pb.x;
            const byDot = inv * inv * pa.y + 2 * inv * bt * cy0 + bt * bt * pb.y;
            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.arc(bxDot, byDot, Math.max(3, cellSize * 0.07), 0, Math.PI * 2);
            ctx.fill();

            // Midpoint S->G label pill clamped within board area
            const labelText = isOpen ? `S${activePairId} ✓ G${activePairId}` : `S${activePairId} → G${activePairId}`;
            ctx.font = `900 10px ${FONT_FAMILY}`;
            const lw = ctx.measureText(labelText).width + 14;
            const pillX = Math.max(bx + 4, Math.min(bx + boardSide - lw - 4, 0.25 * pa.x + 0.5 * cx0 + 0.25 * pb.x - lw / 2));
            const pillY = Math.max(by + 4, Math.min(by + boardSide - 22, 0.25 * pa.y + 0.5 * cy0 + 0.25 * pb.y - 9));
            this.fillRoundRect(ctx, pillX, pillY, lw, 18, 9, isOpen ? 'rgba(6, 78, 59, 0.94)' : 'rgba(15, 23, 42, 0.92)', strokeColor, 1.4);
            ctx.fillStyle = isOpen ? '#a7f3d0' : '#fef08a';
            ctx.textAlign = 'center';
            ctx.fillText(labelText, pillX + lw / 2, pillY + 9.5);
          }
        }

        for (const cIdx of [...switchCells, ...gateCells]) {
          const at = positions[cIdx];
          if (!at) continue;
          ctx.strokeStyle = strokeColor;
          ctx.lineWidth = 2.8 + pulse * 0.9;
          ctx.globalAlpha = fade * (0.68 + pulse * 0.3);
          this.roundRectPath(
            ctx,
            at.x - cellSize * 0.55,
            at.y - cellSize * 0.55,
            cellSize * 1.1,
            cellSize * 1.1,
            8,
          );
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    if (core.switchPulseArcs.length > 0) {
      ctx.save();
      for (const arc of core.switchPulseArcs) {
        const pa = positions[arc.fromCell];
        const pb = positions[arc.toCell];
        if (!pa || !pb) continue;
        const t = Math.max(0, Math.min(1, arc.elapsed / arc.duration));
        const mx0 = (pa.x + pb.x) / 2;
        const my0 = (pa.y + pb.y) / 2;
        const dx0 = pb.x - pa.x;
        const dy0 = pb.y - pa.y;
        const len = Math.max(1, Math.hypot(dx0, dy0));
        const arcLift = Math.min(34, len * 0.24);
        const cx0 = mx0 + (-dy0 / len) * arcLift;
        const cy0 = my0 + (dx0 / len) * arcLift;

        const fade = t < 0.7 ? 1 : Math.max(0, 1 - (t - 0.7) / 0.3);
        ctx.globalAlpha = fade;
        ctx.lineCap = 'round';
        ctx.strokeStyle = 'rgba(52, 211, 153, 0.38)';
        ctx.lineWidth = Math.max(8, cellSize * 0.18);
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.quadraticCurveTo(cx0, cy0, pb.x, pb.y);
        ctx.stroke();

        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.quadraticCurveTo(cx0, cy0, pb.x, pb.y);
        ctx.stroke();

        const inv = 1 - t;
        const bxDot = inv * inv * pa.x + 2 * inv * t * cx0 + t * t * pb.x;
        const byDot = inv * inv * pa.y + 2 * inv * t * cy0 + t * t * pb.y;
        ctx.fillStyle = '#34d399';
        ctx.beginPath();
        ctx.arc(bxDot, byDot, Math.max(6, cellSize * 0.15), 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(bxDot, byDot, Math.max(3, cellSize * 0.08), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 5.8 Interactive Link-Group preview when pressing/holding or tapping a linked tile
    const activeLinkGroup = hoveredPairTile?.linkGroup ?? core.focusedLinkGroup?.group ?? null;
    if (activeLinkGroup !== null && activeLinkGroup > 0) {
      const groupCells: number[] = [];
      level.tiles.forEach((t, idx) => {
        if (t.linkGroup === activeLinkGroup) groupCells.push(idx);
      });
      if (groupCells.length >= 2) {
        const color = LINK_COLORS[(activeLinkGroup - 1) % LINK_COLORS.length];
        const label = LINK_LABELS[(activeLinkGroup - 1) % LINK_LABELS.length];
        const fade = hoveredPairTile
          ? 1
          : Math.min(1, (core.focusedLinkGroup?.ttl ?? 1) / 0.5);
        const pulse = 0.5 + 0.5 * Math.sin(timeMs / 190);
        ctx.save();
        ctx.globalAlpha = fade;

        for (let i = 0; i + 1 < groupCells.length; i++) {
          const pa = positions[groupCells[i]];
          const pb = positions[groupCells[i + 1]];
          if (!pa || !pb) continue;
          const mx0 = (pa.x + pb.x) / 2;
          const my0 = (pa.y + pb.y) / 2;
          const dx0 = pb.x - pa.x;
          const dy0 = pb.y - pa.y;
          const len = Math.max(1, Math.hypot(dx0, dy0));
          const arcLift = Math.min(26, len * 0.2);
          const cx0 = mx0 + (-dy0 / len) * arcLift;
          const cy0 = my0 + (dx0 / len) * arcLift;

          ctx.lineCap = 'round';
          ctx.strokeStyle = 'rgba(192, 132, 252, 0.28)';
          ctx.lineWidth = Math.max(6, cellSize * 0.14);
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.moveTo(pa.x, pa.y);
          ctx.quadraticCurveTo(cx0, cy0, pb.x, pb.y);
          ctx.stroke();

          ctx.strokeStyle = color;
          ctx.lineWidth = 2.4;
          ctx.setLineDash([6, 4]);
          ctx.lineDashOffset = -(timeMs / 28);
          ctx.beginPath();
          ctx.moveTo(pa.x, pa.y);
          ctx.quadraticCurveTo(cx0, cy0, pb.x, pb.y);
          ctx.stroke();
          ctx.setLineDash([]);

          if (i === 0) {
            const hasReverse = groupCells.some((cIdx) => level.tiles[cIdx]?.linkDir === -1);
            const labelText = `${hasReverse ? '正反联动' : '联动'} ${label} ×${groupCells.length}`;
            ctx.font = `900 10px ${FONT_FAMILY}`;
            const lw = ctx.measureText(labelText).width + 14;
            const pillX = Math.max(bx + 4, Math.min(bx + boardSide - lw - 4, 0.25 * pa.x + 0.5 * cx0 + 0.25 * pb.x - lw / 2));
            const pillY = Math.max(by + 4, Math.min(by + boardSide - 22, 0.25 * pa.y + 0.5 * cy0 + 0.25 * pb.y - 9));
            this.fillRoundRect(ctx, pillX, pillY, lw, 18, 9, 'rgba(30, 18, 56, 0.92)', color, 1.4);
            ctx.fillStyle = '#f3e8ff';
            ctx.textAlign = 'center';
            ctx.fillText(labelText, pillX + lw / 2, pillY + 9.5);
          }
        }

        for (const cIdx of groupCells) {
          const at = positions[cIdx];
          if (!at) continue;
          const isReverse = level.tiles[cIdx]?.linkDir === -1;
          ctx.fillStyle = isReverse ? 'rgba(244, 114, 182, 0.16)' : 'rgba(192, 132, 252, 0.14)';
          this.roundRectPath(
            ctx,
            at.x - cellSize * 0.52,
            at.y - cellSize * 0.52,
            cellSize * 1.04,
            cellSize * 1.04,
            8,
          );
          ctx.fill();
          ctx.strokeStyle = isReverse ? '#f472b6' : color;
          ctx.lineWidth = 2.6 + pulse * 0.9;
          ctx.globalAlpha = fade * (0.68 + pulse * 0.3);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // 6. Flash pulses, Recommended Current Path (Hint) & Armed-tool targets
    for (const f of core.flashes) {
      const at = positions[f.cell];
      if (!at) continue;
      const ratio = f.ttl / f.maxTtl;
      ctx.save();
      ctx.strokeStyle = f.color;
      ctx.globalAlpha = ratio * 0.9;
      ctx.lineWidth = 3;
      this.roundRectPath(ctx, at.x - cellSize / 2, at.y - cellSize / 2, cellSize, cellSize, 7);
      ctx.stroke();
      ctx.restore();
    }

    if (core.session.active) {
      const hintCell = core.getBoardHintGuideCell();
      if (hintCell !== null && core.session.hint) {
        const hint = core.session.hint;
        const pulse = 0.6 + Math.sin(timeMs / 240) * 0.35;

        // Recommended electrified current conduction route (source -> hint.cell -> hint.bulb)
        const guidePath = hint.path && hint.path.length >= 2 ? hint.path : [level.source, hintCell, hint.bulb];
        if (guidePath.length >= 2) {
          ctx.save();
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.strokeStyle = 'rgba(56, 232, 216, 0.34)';
          ctx.lineWidth = Math.max(6, cellSize * 0.14);
          ctx.beginPath();
          guidePath.forEach((cellIdx, i) => {
            const p = positions[cellIdx];
            if (!p) return;
            if (i === 0) ctx.moveTo(p.x, p.y);
            else ctx.lineTo(p.x, p.y);
          });
          ctx.stroke();

          ctx.strokeStyle = '#fef08a';
          ctx.globalAlpha = 0.85;
          ctx.lineWidth = Math.max(2.5, cellSize * 0.055);
          ctx.setLineDash([7, 6]);
          ctx.lineDashOffset = -(timeMs / 26);
          ctx.beginPath();
          guidePath.forEach((cellIdx, i) => {
            const p = positions[cellIdx];
            if (!p) return;
            if (i === 0) ctx.moveTo(p.x, p.y);
            else ctx.lineTo(p.x, p.y);
          });
          ctx.stroke();
          ctx.setLineDash([]);

          // Flowing energy bead along the recommended route
          const totalSegs = guidePath.length - 1;
          const phase = ((timeMs / 1000) * 1.15) % 1;
          const exactSeg = phase * totalSegs;
          const segIdx = Math.min(totalSegs - 1, Math.floor(exactSeg));
          const segT = exactSeg - segIdx;
          const pa = positions[guidePath[segIdx]];
          const pb = positions[guidePath[segIdx + 1]];
          if (pa && pb) {
            const bxDot = pa.x + (pb.x - pa.x) * segT;
            const byDot = pa.y + (pb.y - pa.y) * segT;
            ctx.fillStyle = '#ffffff';
            ctx.globalAlpha = 0.95;
            ctx.beginPath();
            ctx.arc(bxDot, byDot, Math.max(3, cellSize * 0.075), 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }

        const hintRingTex = res.get('fx-hint-ring');
        for (const hIdx of [hintCell, hint.bulb]) {
          const at = positions[hIdx];
          if (!at) continue;
          ctx.save();
          ctx.globalAlpha = pulse;
          if (hintRingTex) {
            const rs = cellSize * 1.14;
            ctx.drawImage(hintRingTex, at.x - rs / 2, at.y - rs / 2, rs, rs);
          } else {
            ctx.strokeStyle = hIdx === hintCell ? '#38e8d8' : '#fde047';
            ctx.lineWidth = 3;
            this.roundRectPath(ctx, at.x - cellSize / 2, at.y - cellSize / 2, cellSize, cellSize, 7);
            ctx.stroke();
          }
          ctx.restore();
        }

        const hcAt = positions[hintCell];
        if (hcAt) {
          ctx.save();
          const badgeR = Math.max(9, cellSize * 0.19);
          const bx0 = hcAt.x + cellSize / 2 - badgeR * 0.65;
          const by0 = hcAt.y - cellSize / 2 + badgeR * 0.65;
          ctx.fillStyle = '#0f766e';
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(bx0, by0, badgeR, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#fef08a';
          ctx.font = `900 ${Math.max(9, Math.round(badgeR * 1.05))}px ${FONT_FAMILY}`;
          ctx.textAlign = 'center';
          ctx.fillText(`↻${hint.turns}`, bx0, by0 + 0.5);
          ctx.restore();
        }
      }

      if (core.armedTool) {
        const tc = TOOL_COLORS[core.armedTool];
        const pulse = 0.6 + Math.sin(timeMs / 170) * 0.35;
        level.tiles.forEach((_t, idx) => {
          if (!core.session.canUseTool(core.armedTool!, idx)) return;
          const at = positions[idx];
          ctx.save();
          ctx.fillStyle = tc;
          ctx.globalAlpha = 0.16;
          this.roundRectPath(ctx, at.x - cellSize / 2, at.y - cellSize / 2, cellSize, cellSize, 7);
          ctx.fill();
          ctx.globalAlpha = pulse;
          ctx.strokeStyle = tc;
          ctx.lineWidth = 3;
          ctx.stroke();
          ctx.restore();
        });
      }

      if (core.toolSequence) {
        const seq = core.toolSequence;
        const at = positions[seq.cell];
        const toolAction = core.getCatToolAction();
        if (at && toolAction) {
          const prog = toolAction.progress;
          const tc = TOOL_COLORS[seq.tool];

          // Target tile synchronized lock-on frame & corner brackets
          ctx.save();
          const lockScale = seq.applied ? 1.08 : 1 + Math.sin(prog * Math.PI * 6) * 0.04;
          ctx.translate(at.x, at.y);
          ctx.scale(lockScale, lockScale);
          ctx.strokeStyle = tc;
          ctx.lineWidth = 2.8;
          ctx.globalAlpha = prog > 0.85 ? (1 - prog) / 0.15 : 0.92;
          this.roundRectPath(ctx, -cellSize / 2 - 2, -cellSize / 2 - 2, cellSize + 4, cellSize + 4, 8);
          ctx.stroke();
          ctx.restore();

          // Live Master Whiskers Toolbox Grab -> Tool Operate Vignette beside target tile
          const vigSize = 84;
          const preferLeft = at.x > bx + cellSize * 1.3;
          const vx = preferLeft
            ? Math.max(bx - 4, at.x - vigSize * 0.86)
            : Math.min(bx + boardSide - vigSize + 4, at.x - vigSize * 0.24);
          const vy = Math.max(by - 6, Math.min(by + boardSide - vigSize + 4, at.y - vigSize * 0.56));
          const fadeAlpha = prog < 0.12 ? prog / 0.12 : prog > 0.86 ? Math.max(0, (1 - prog) / 0.14) : 1;

          ctx.save();
          ctx.globalAlpha = fadeAlpha;
          const cx = vx + vigSize / 2;
          const cy = vy + vigSize / 2 + 4;
          const halo = ctx.createRadialGradient(cx, cy, 8, cx, cy, vigSize * 0.54);
          halo.addColorStop(0, 'rgba(15, 34, 56, 0.82)');
          halo.addColorStop(0.75, 'rgba(15, 34, 56, 0.52)');
          halo.addColorStop(1, 'rgba(15, 34, 56, 0)');
          ctx.fillStyle = halo;
          ctx.beginPath();
          ctx.arc(cx, cy, vigSize * 0.54, 0, Math.PI * 2);
          ctx.fill();

          this.drawCatSprite(
            ctx,
            core.catPose,
            core.session.progress.catAccessory,
            core.session.progress.catOutfit,
            vx,
            vy,
            vigSize,
            timeMs,
            toolAction,
          );
          ctx.restore();
        }
      }
    }

    // 6b. Startled Orange Cat Shock Vignette right next to leaking pit or dual-color short cell
    const boardShock = core.getCatShockKind();
    if (!core.toolSequence && boardShock && core.catShockCell !== null && core.catShockTtl > 0.65) {
      const sCol = core.catShockCell % size;
      const sRow = Math.floor(core.catShockCell / size);
      const sAtX = bx + sCol * stride + cellSize / 2;
      const sAtY = by + sRow * stride + cellSize / 2;
      const vigSize = 72;
      const preferLeft = sAtX > bx + cellSize * 1.2;
      const vx = preferLeft
        ? Math.max(bx - 4, sAtX - vigSize * 0.85)
        : Math.min(bx + boardSide - vigSize + 4, sAtX - vigSize * 0.2);
      const vy = Math.max(by - 6, Math.min(by + boardSide - vigSize + 4, sAtY - vigSize * 0.56));
      const fadeAlpha = Math.min(1, (core.catShockTtl - 0.65) / 0.35);

      ctx.save();
      ctx.globalAlpha = fadeAlpha;
      const cx = vx + vigSize / 2;
      const cy = vy + vigSize / 2;
      const haloColor = boardShock === 'mix' ? 'rgba(126, 34, 206, 0.86)' : 'rgba(185, 28, 28, 0.86)';
      const halo = ctx.createRadialGradient(cx, cy, 6, cx, cy, vigSize * 0.56);
      halo.addColorStop(0, haloColor);
      halo.addColorStop(0.75, boardShock === 'mix' ? 'rgba(88, 28, 135, 0.45)' : 'rgba(127, 29, 29, 0.45)');
      halo.addColorStop(1, 'rgba(15, 23, 42, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, vigSize * 0.56, 0, Math.PI * 2);
      ctx.fill();

      this.drawCatSprite(
        ctx,
        'idle',
        core.session.progress.catAccessory,
        core.session.progress.catOutfit,
        vx,
        vy,
        vigSize,
        timeMs,
        undefined,
        undefined,
        boardShock,
        false,
        undefined,
        core.session.progress.reducedMotion,
      );
      this.fillRoundRect(
        ctx,
        cx - 26,
        vy + vigSize - 10,
        52,
        15,
        7.5,
        boardShock === 'mix' ? '#9333ea' : '#dc2626',
        '#fef08a',
        1.2,
      );
      ctx.fillStyle = '#fffbeb';
      ctx.font = `900 8.5px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(core.t(boardShock === 'mix' ? 'colorMixAlertTag' : 'pitLeakAlertTag'), cx, vy + vigSize - 2);
      ctx.restore();
    }

    // 7. Highlight Particles (rotation arcs, seam sparks, bulb starbursts, tool debris)
    for (const p of core.particles) {
      const px = bx + (p.gx - 0.5) * stride + cellSize / 2;
      const py = by + (p.gy - 0.5) * stride + cellSize / 2;
      const ratio = Math.max(0, Math.min(1, p.ttl / p.maxTtl));
      ctx.save();
      ctx.globalAlpha = ratio;
      if (p.kind === 'ring') {
        const radius = cellSize * (p.size + (1 - ratio) * 0.55);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(1.5, 3.5 * ratio);
        ctx.beginPath();
        ctx.arc(px, py, radius, 0, Math.PI * 2);
        ctx.stroke();
      } else if (p.kind === 'star') {
        ctx.translate(px, py);
        if (p.rot) ctx.rotate(p.rot);
        this.drawStarShape(ctx, 0, 0, p.size * (0.65 + 0.45 * ratio), p.size * 0.36, p.color, p.coreColor);
      } else if (p.kind === 'shard') {
        ctx.translate(px, py);
        if (p.rot) ctx.rotate(p.rot);
        const s = p.size * (0.65 + 0.35 * ratio);
        ctx.fillStyle = p.color;
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = 1;
        ctx.fillRect(-s, -s, s * 2, s * 2);
        ctx.strokeRect(-s, -s, s * 2, s * 2);
      } else {
        // 'spark': glowing halo + bright core
        const r = p.size * (0.55 + 0.45 * ratio);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(px, py, r * 1.45, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = p.coreColor;
        ctx.beginPath();
        ctx.arc(px, py, r * 0.72, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private wireGlowTone(circuit: Circuit, idx: number, channel?: 'h' | 'v'): 'gold' | 'red' | 'blue' | 'mixed' {
    if (!circuit.redReach && !circuit.blueReach) return 'gold';
    if (channel) {
      const hasR = Boolean(circuit.redChannels?.get(idx)?.[channel]);
      const hasB = Boolean(circuit.blueChannels?.get(idx)?.[channel]);
      if (hasR && hasB) return 'mixed';
      if (hasR) return 'red';
      if (hasB) return 'blue';
      return 'gold';
    }
    if (circuit.mixed?.has(idx)) return 'mixed';
    const hasR = Boolean(circuit.redReach?.has(idx));
    const hasB = Boolean(circuit.blueReach?.has(idx));
    if (hasR && hasB) return 'mixed';
    if (hasR) return 'red';
    if (hasB) return 'blue';
    return 'gold';
  }

  private drawGlowLine(
    ctx: CanvasRenderingContext2D,
    at: { x: number; y: number },
    points: { x: number; y: number }[],
    scale: number,
    seed: number,
    timeMs: number,
    tone: 'gold' | 'red' | 'blue' | 'mixed' = 'gold',
  ): void {
    if (points.length < 2) return;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const outerColor = tone === 'red'
      ? '#ef4444'
      : tone === 'blue'
        ? '#38bdf8'
        : tone === 'mixed'
          ? '#c084fc'
          : '#ffd663';
    const coreColor = tone === 'red'
      ? '#fee2e2'
      : tone === 'blue'
        ? '#e0f2fe'
        : tone === 'mixed'
          ? '#fef08a'
          : '#fff5b7';
    const passes: [number, string, number][] = [
      [scale * 0.16, outerColor, 0.2],
      [scale * 0.065, outerColor, 0.7],
      [scale * 0.022, coreColor, 0.94],
    ];
    for (const [w, color, alpha] of passes) {
      ctx.strokeStyle = color;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(at.x + points[0].x, at.y + points[0].y);
      for (let i = 1; i < points.length; i++) ctx.lineTo(at.x + points[i].x, at.y + points[i].y);
      ctx.stroke();
    }

    // Animated moving spark dot
    const lengths: number[] = [];
    let total = 0;
    for (let i = 1; i < points.length; i++) {
      const len = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
      lengths.push(len);
      total += len;
    }
    if (total > 1) {
      for (const offset of [0, 0.5]) {
        const t = (timeMs / 850 + seed + offset) % 1;
        let dist = t * total;
        let seg = 0;
        while (seg < lengths.length - 1 && dist > lengths[seg]) {
          dist -= lengths[seg++];
        }
        const local = dist / Math.max(0.001, lengths[seg]);
        const p0 = points[seg];
        const p1 = points[seg + 1];
        const sx = at.x + p0.x + (p1.x - p0.x) * local;
        const sy = at.y + p0.y + (p1.y - p0.y) * local;
        const particleTex = tone === 'gold' && offset === 0 ? this.activeRes?.get('fx-current-particle') : undefined;
        if (particleTex) {
          const ps = Math.max(9, scale * 0.24);
          ctx.globalAlpha = 0.92;
          ctx.drawImage(particleTex, sx - ps / 2, sy - ps / 2, ps, ps);
        } else {
          ctx.fillStyle = offset === 0 ? coreColor : outerColor;
          ctx.globalAlpha = offset === 0 ? 0.94 : 0.7;
          ctx.beginPath();
          ctx.arc(sx, sy, Math.max(2, scale * (offset === 0 ? 0.048 : 0.036)), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    ctx.restore();
  }

  private drawBridgeLower(ctx: CanvasRenderingContext2D, cx: number, cy: number, cellSize: number): void {
    const half = cellSize * 0.49;
    ctx.save();
    ctx.lineCap = 'butt';
    ctx.strokeStyle = '#193047';
    ctx.lineWidth = Math.max(7, cellSize * 0.24);
    ctx.beginPath();
    ctx.moveTo(cx - half, cy);
    ctx.lineTo(cx + half, cy);
    ctx.stroke();

    ctx.strokeStyle = '#6b8aa6';
    ctx.lineWidth = Math.max(4, cellSize * 0.14);
    ctx.beginPath();
    ctx.moveTo(cx - half, cy);
    ctx.lineTo(cx + half, cy);
    ctx.stroke();
    ctx.restore();
  }

  private drawBridgeUpper(ctx: CanvasRenderingContext2D, cx: number, cy: number, cellSize: number): void {
    const bridgeTex = this.activeRes?.get('tile-bridge');
    if (bridgeTex) {
      const sized = bridgeTex as { width?: number; height?: number };
      const imgW = sized.width || 144;
      const imgH = sized.height || 132;
      const drawW = cellSize * 0.96;
      const drawH = drawW * (imgH / imgW);
      ctx.drawImage(bridgeTex, cx - drawW / 2, cy - drawH / 2, drawW, drawH);
      return;
    }
    const half = cellSize * 0.49;
    const sw = Math.max(10, cellSize * 0.34);
    ctx.save();
    this.fillRoundRect(ctx, cx - sw / 2, cy - half * 0.65, sw, half * 1.3, 4, 'rgba(15, 32, 51, 0.45)');
    ctx.lineCap = 'butt';
    ctx.strokeStyle = '#162d44';
    ctx.lineWidth = Math.max(9, cellSize * 0.27);
    ctx.beginPath();
    ctx.moveTo(cx, cy - half);
    ctx.lineTo(cx, cy + half);
    ctx.stroke();

    ctx.strokeStyle = '#d89d58';
    ctx.lineWidth = Math.max(5, cellSize * 0.16);
    ctx.beginPath();
    ctx.moveTo(cx, cy - half);
    ctx.lineTo(cx, cy + half);
    ctx.stroke();

    const guard = cellSize * 0.21;
    ctx.strokeStyle = 'rgba(246, 230, 194, 0.9)';
    ctx.lineWidth = Math.max(1.5, cellSize * 0.03);
    ctx.beginPath();
    ctx.moveTo(cx - guard * 0.72, cy - guard);
    ctx.lineTo(cx - guard * 0.72, cy + guard);
    ctx.moveTo(cx + guard * 0.72, cy - guard);
    ctx.lineTo(cx + guard * 0.72, cy + guard);
    ctx.stroke();
    ctx.restore();
  }

  private drawRockTile(ctx: CanvasRenderingContext2D, cx: number, cy: number, cellSize: number, frosted = false): void {
    const rockTex = this.activeRes?.get('tile-rock');
    if (rockTex) {
      const s = cellSize * 0.90;
      ctx.save();
      ctx.drawImage(rockTex, cx - s / 2, cy - s / 2, s, s);
      if (frosted) {
        ctx.fillStyle = 'rgba(186, 230, 253, 0.28)';
        this.roundRectPath(ctx, cx - s / 2, cy - s / 2, s, s, 6);
        ctx.fill();
      }
      ctx.restore();
      return;
    }
    const r = cellSize * 0.36;
    ctx.save();
    ctx.fillStyle = 'rgba(31, 45, 59, 0.45)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + r * 0.72, r * 0.82, r * 0.23, 0, 0, Math.PI * 2);
    ctx.fill();

    const pts = [
      [cx - r * 0.85, cy + r * 0.45],
      [cx - r * 0.95, cy - r * 0.15],
      [cx - r * 0.45, cy - r * 0.82],
      [cx + r * 0.35, cy - r * 0.88],
      [cx + r * 0.92, cy - r * 0.25],
      [cx + r * 0.82, cy + r * 0.52],
      [cx + r * 0.15, cy + r * 0.75],
    ];
    ctx.fillStyle = frosted ? '#647d99' : '#697a8c';
    ctx.strokeStyle = frosted ? '#bae6fd' : '#2b3b4c';
    ctx.lineWidth = Math.max(1.5, cellSize * 0.035);
    ctx.beginPath();
    pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = frosted ? 'rgba(224, 242, 254, 0.88)' : 'rgba(156, 176, 196, 0.72)';
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.45, cy - r * 0.8);
    ctx.lineTo(cx + r * 0.34, cy - r * 0.84);
    ctx.lineTo(cx - r * 0.1, cy - r * 0.15);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = frosted ? '#7dd3fc' : '#f6a947';
    ctx.lineWidth = Math.max(1.5, cellSize * 0.035);
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.25, cy - r * 0.55);
    ctx.lineTo(cx + r * 0.08, cy - r * 0.05);
    ctx.lineTo(cx - r * 0.12, cy + r * 0.22);
    ctx.lineTo(cx + r * 0.28, cy + r * 0.52);
    ctx.stroke();
    ctx.restore();
  }

  private drawPitTile(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    cellSize: number,
    rainyPuddle = false,
    timeMs = 0,
    leaking = false,
    leakLabel = '漏电',
  ): void {
    const half = cellSize * 0.36;
    ctx.save();
    const pitTex = this.activeRes?.get('tile-pit');
    if (pitTex) {
      const sized = pitTex as { width?: number; height?: number };
      const imgW = sized.width || 144;
      const imgH = sized.height || 106;
      const drawW = cellSize * 0.90;
      const drawH = drawW * (imgH / imgW);
      ctx.drawImage(pitTex, cx - drawW / 2, cy - drawH / 2, drawW, drawH);
      if (leaking || rainyPuddle) {
        ctx.strokeStyle = leaking ? '#ef4444' : '#38bdf8';
        ctx.lineWidth = Math.max(1.8, cellSize * (leaking ? 0.055 : 0.04));
        this.roundRectPath(ctx, cx - drawW / 2, cy - drawH / 2, drawW, drawH, 6);
        ctx.stroke();
      }
      if (leaking) {
        const pulse = 0.65 + 0.35 * Math.sin(timeMs / 170);
        ctx.fillStyle = `rgba(239, 68, 68, ${(0.22 * pulse).toFixed(2)})`;
        this.roundRectPath(ctx, cx - drawW / 2, cy - drawH / 2, drawW, drawH, 6);
        ctx.fill();
        ctx.fillStyle = '#fef2f2';
        ctx.font = `900 ${Math.max(8, Math.round(cellSize * 0.16))}px ${FONT_FAMILY}`;
        ctx.textAlign = 'center';
        ctx.fillText(leakLabel, cx, cy);
      }
      ctx.restore();
      return;
    }
    const fill = leaking
      ? 'rgba(69, 10, 10, 0.96)'
      : rainyPuddle
        ? 'rgba(14, 42, 72, 0.95)'
        : 'rgba(12, 27, 41, 0.95)';
    const rim = leaking ? '#ef4444' : rainyPuddle ? '#38bdf8' : '#3b6384';
    this.fillRoundRect(ctx, cx - half, cy - half, half * 2, half * 2, 6, fill, rim, Math.max(1.8, cellSize * (leaking ? 0.06 : 0.045)));
    const dashW = half * 0.44;
    ctx.strokeStyle = leaking ? '#fca5a5' : rainyPuddle ? '#7dd3fc' : '#38b28b';
    ctx.lineWidth = Math.max(2, cellSize * 0.055);
    ctx.beginPath();
    ctx.moveTo(cx - dashW, cy - half * 0.55);
    ctx.lineTo(cx + dashW, cy - half * 0.55);
    ctx.moveTo(cx - dashW, cy + half * 0.55);
    ctx.lineTo(cx + dashW, cy + half * 0.55);
    ctx.stroke();

    if (rainyPuddle || leaking) {
      const ripple = ((timeMs / (leaking ? 520 : 900)) % 1);
      ctx.strokeStyle = leaking
        ? `rgba(254, 240, 138, ${(1 - ripple) * 0.85})`
        : `rgba(186, 230, 253, ${(1 - ripple) * 0.72})`;
      ctx.lineWidth = Math.max(1.1, cellSize * (leaking ? 0.036 : 0.025));
      ctx.beginPath();
      ctx.ellipse(cx, cy, half * (0.2 + ripple * 0.55), half * (0.12 + ripple * 0.32), 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    const edge = cellSize * 0.48;
    const stub = cellSize * 0.31;
    ctx.strokeStyle = leaking ? '#f87171' : '#d89b52';
    ctx.lineWidth = Math.max(2.2, cellSize * 0.075);
    ctx.beginPath();
    ctx.moveTo(cx - edge, cy); ctx.lineTo(cx - stub, cy);
    ctx.moveTo(cx + edge, cy); ctx.lineTo(cx + stub, cy);
    ctx.moveTo(cx, cy - edge); ctx.lineTo(cx, cy - stub);
    ctx.moveTo(cx, cy + edge); ctx.lineTo(cx, cy + stub);
    ctx.stroke();

    if (leaking) {
      const pulse = 0.55 + 0.45 * Math.sin(timeMs / 130);
      ctx.strokeStyle = `rgba(248, 113, 113, ${pulse})`;
      ctx.lineWidth = Math.max(2, cellSize * 0.05);
      ctx.setLineDash([4, 3]);
      this.roundRectPath(ctx, cx - cellSize / 2 + 2, cy - cellSize / 2 + 2, cellSize - 4, cellSize - 4, 6);
      ctx.stroke();
      ctx.setLineDash([]);

      const pw = Math.max(28, cellSize * 0.58);
      const ph = Math.max(13, cellSize * 0.25);
      const px = cx - pw / 2;
      const py = cy + cellSize / 2 - ph - 2;
      this.fillRoundRect(ctx, px, py, pw, ph, ph / 2, '#991b1b', '#fde047', 1.3);
      ctx.fillStyle = '#fef08a';
      ctx.font = `900 ${Math.max(8, Math.round(ph * 0.68))}px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(leakLabel, cx, py + ph / 2 + 0.5);
    }
    ctx.restore();
  }

  private drawLockedBadge(ctx: CanvasRenderingContext2D, cx: number, cy: number, cellSize: number, frosted = false): void {
    const half = cellSize / 2;
    const inset = Math.max(2, cellSize * 0.04);
    const left = cx - half + inset;
    const top = cy - half + inset;
    const size = cellSize - inset * 2;
    ctx.save();

    if (frosted) {
      // Translucent wool-felt ice tile (tile-ice.png) with procedural frost glaze fallback
      const iceOverlay = { alpha: 0.72, scale: 1.0, offsetX: 0, offsetY: 0 };
      const iceTex = this.activeRes?.get('tile-ice');
      ctx.save();
      this.roundRectPath(ctx, left, top, size, size, 5);
      ctx.clip();
      if (iceTex) {
        const drawS = size * iceOverlay.scale;
        const drawX = left + (size - drawS) / 2 + iceOverlay.offsetX;
        const drawY = top + (size - drawS) / 2 + iceOverlay.offsetY;
        ctx.globalAlpha *= iceOverlay.alpha;
        ctx.drawImage(iceTex, drawX, drawY, drawS, drawS);
      } else {
        const iceGrad = ctx.createLinearGradient(left, top, left + size, top + size);
        iceGrad.addColorStop(0, 'rgba(224, 242, 254, 0.30)');
        iceGrad.addColorStop(0.5, 'rgba(125, 211, 252, 0.18)');
        iceGrad.addColorStop(1, 'rgba(56, 189, 248, 0.30)');
        ctx.fillStyle = iceGrad;
        ctx.fillRect(left, top, size, size);
      }

      // Diagonal specular ice streaks
      ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
      ctx.beginPath();
      ctx.moveTo(left + size * 0.14, top);
      ctx.lineTo(left + size * 0.34, top);
      ctx.lineTo(left, top + size * 0.34);
      ctx.lineTo(left, top + size * 0.14);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(left + size * 0.56, top + size);
      ctx.lineTo(left + size * 0.72, top + size);
      ctx.lineTo(left + size, top + size * 0.72);
      ctx.lineTo(left + size, top + size * 0.56);
      ctx.closePath();
      ctx.fill();

      // Corner ice crystal spikes (bottom-left & bottom-right)
      ctx.fillStyle = 'rgba(224, 242, 254, 0.72)';
      const spike = size * 0.2;
      ctx.beginPath();
      ctx.moveTo(left, top + size);
      ctx.lineTo(left, top + size - spike);
      ctx.lineTo(left + spike * 0.55, top + size - spike * 0.35);
      ctx.lineTo(left + spike, top + size);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(left + size, top + size);
      ctx.lineTo(left + size, top + size - spike);
      ctx.lineTo(left + size - spike * 0.45, top + size - spike * 0.35);
      ctx.lineTo(left + size - spike, top + size);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Crisp outer lock frame
    ctx.strokeStyle = frosted ? '#7dd3fc' : 'rgba(245, 158, 11, 0.92)';
    ctx.lineWidth = Math.max(1.8, cellSize * 0.042);
    this.roundRectPath(ctx, left, top, size, size, 5);
    ctx.stroke();

    if (frosted) {
      // Top-left 6-arm snowflake crystal indicator for Snow freeze lock
      const sx = left + cellSize * 0.16;
      const sy = top + cellSize * 0.16;
      const sr = Math.max(4.8, cellSize * 0.095);
      ctx.strokeStyle = '#e0f2fe';
      ctx.lineWidth = Math.max(1.3, cellSize * 0.024);
      ctx.lineCap = 'round';
      for (let a = 0; a < 3; a++) {
        const ang = (a * Math.PI) / 3;
        const dx = Math.cos(ang) * sr;
        const dy = Math.sin(ang) * sr;
        ctx.beginPath();
        ctx.moveTo(sx - dx, sy - dy);
        ctx.lineTo(sx + dx, sy + dy);
        ctx.stroke();
      }
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(sx, sy, Math.max(1.2, sr * 0.25), 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Subtle brass corner rivets for mechanical lock
      const rv = Math.max(1.5, cellSize * 0.032);
      ctx.fillStyle = '#fbbf24';
      for (const [rx, ry] of [
        [left + rv * 2.2, top + rv * 2.2],
        [left + rv * 2.2, top + size - rv * 2.2],
        [left + size - rv * 2.2, top + size - rv * 2.2],
      ]) {
        ctx.beginPath();
        ctx.arc(rx, ry, rv, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Top-right Lock Badge with wool-felt padlock or stepped-shoulder vector padlock silhouette
    const bx = cx + half - cellSize * 0.19;
    const by = cy - half + cellSize * 0.19;
    const r = Math.max(7.4, cellSize * 0.15);
    ctx.fillStyle = frosted ? '#075985' : '#1e3a5f';
    ctx.strokeStyle = frosted ? '#e0f2fe' : '#fbbf24';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(bx, by, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    const feltLockTex = !frosted ? this.activeRes?.get('icon-lock') : undefined;
    if (feltLockTex) {
      this.drawAspectImage(ctx, feltLockTex, bx, by, r * 1.48, r * 1.48, 114, 128);
      ctx.restore();
      return;
    }

    const lockFill = frosted ? '#e0f2fe' : '#fde047';
    const keyholeFill = frosted ? '#0c4a6e' : '#451a03';
    const bodyW = r * 1.04;
    const bodyH = r * 0.66;
    const bodyX = bx - bodyW / 2;
    const bodyY = by - r * 0.04;
    const archR = r * 0.27;

    // Stepped shackle legs + top arch (narrower than lock body so padlock silhouette reads cleanly)
    ctx.strokeStyle = lockFill;
    ctx.lineWidth = Math.max(1.5, r * 0.2);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(bx - archR, bodyY + 0.5);
    ctx.lineTo(bx - archR, by - r * 0.2);
    ctx.arc(bx, by - r * 0.2, archR, Math.PI, 0);
    ctx.lineTo(bx + archR, bodyY + 0.5);
    ctx.stroke();

    // Crisp rectangular lock body
    this.fillRoundRect(ctx, bodyX, bodyY, bodyW, bodyH, Math.max(1.2, r * 0.14), lockFill);

    // Classic keyhole notch (small circle + vertical slot)
    ctx.fillStyle = keyholeFill;
    const khR = Math.max(1.0, r * 0.12);
    ctx.beginPath();
    ctx.arc(bx, bodyY + bodyH * 0.4, khR, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(bx - khR * 0.55, bodyY + bodyH * 0.42, khR * 1.1, bodyH * 0.36);

    ctx.restore();
  }

  private drawLinkBadge(ctx: CanvasRenderingContext2D, cx: number, cy: number, cellSize: number, group: number, reverse = false): void {
    const color = LINK_COLORS[(group - 1) % LINK_COLORS.length];
    const label = LINK_LABELS[(group - 1) % LINK_LABELS.length];
    const half = cellSize / 2;
    const bx = cx - half + cellSize * (reverse ? 0.24 : 0.19);
    const by = cy - half + cellSize * 0.19;
    const r = Math.max(6.5, cellSize * 0.135);
    ctx.save();
    if (reverse) {
      const pw = Math.max(r * 2.55, cellSize * 0.38);
      const ph = r * 1.95;
      this.fillRoundRect(ctx, bx - pw / 2, by - ph / 2, pw, ph, ph / 2, '#be185d', '#fde047', 1.4);
      ctx.fillStyle = '#fef08a';
      ctx.font = `900 ${Math.max(8.5, Math.round(r * 1.1))}px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(`${label}↺`, bx, by + 0.5);
    } else {
      ctx.fillStyle = color;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(bx, by, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 ${Math.max(9, Math.round(r * 1.25))}px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(label, bx, by + 0.5);
    }
    ctx.restore();
  }

  private drawSwitchTriggerBadge(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    cellSize: number,
    switchId: number,
    lit: boolean,
    timeMs: number,
  ): void {
    const pairFill = switchId % 2 === 1 ? '#f59e0b' : '#06b6d4';
    const half = cellSize / 2;
    const inset = Math.max(2, cellSize * 0.045);
    const pulse = lit ? 0.8 + 0.2 * Math.sin(timeMs / 180) : 1;

    ctx.save();
    // Outer frame highlighting trigger pad
    ctx.strokeStyle = lit ? `rgba(52, 211, 153, ${pulse})` : pairFill;
    ctx.lineWidth = Math.max(1.8, cellSize * 0.04);
    this.roundRectPath(ctx, cx - half + inset, cy - half + inset, cellSize - inset * 2, cellSize - inset * 2, 6);
    ctx.stroke();

    const switchTex = this.activeRes?.get('tile-switch');
    if (switchTex) {
      const s = cellSize * 0.74;
      ctx.globalAlpha = lit ? 1 : 0.92;
      ctx.drawImage(switchTex, cx - s / 2, cy - s / 2, s, s);
      ctx.restore();
      return;
    }

    // Central switch contact diamond
    const r = Math.max(6, cellSize * 0.16);
    ctx.fillStyle = lit ? '#059669' : '#1e293b';
    ctx.strokeStyle = lit ? '#fde047' : pairFill;
    ctx.lineWidth = Math.max(1.5, cellSize * 0.036);
    ctx.beginPath();
    ctx.moveTo(cx, cy - r);
    ctx.lineTo(cx + r, cy);
    ctx.lineTo(cx, cy + r);
    ctx.lineTo(cx - r, cy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Small lightning indicator inside switch diamond
    ctx.fillStyle = lit ? '#fef08a' : '#f8fafc';
    ctx.beginPath();
    ctx.moveTo(cx + r * 0.1, cy - r * 0.48);
    ctx.lineTo(cx - r * 0.34, cy + r * 0.06);
    ctx.lineTo(cx + r * 0.04, cy + r * 0.06);
    ctx.lineTo(cx - r * 0.1, cy + r * 0.48);
    ctx.lineTo(cx + r * 0.34, cy - r * 0.06);
    ctx.lineTo(cx - r * 0.04, cy - r * 0.06);
    ctx.closePath();
    ctx.fill();

    // Top-right corner pair tag: S1 / S2
    const pw = Math.max(18, cellSize * 0.36);
    const ph = Math.max(12, cellSize * 0.22);
    const px = cx + half - pw - inset * 0.7;
    const py = cy - half + inset * 0.7;
    this.fillRoundRect(ctx, px, py, pw, ph, ph / 2, lit ? '#059669' : pairFill, '#ffffff', 1.1);
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 ${Math.max(8, Math.round(ph * 0.72))}px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText(`S${switchId}`, px + pw / 2, py + ph / 2 + 0.5);
    ctx.restore();
  }

  private drawRelayGateBadge(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    cellSize: number,
    gateId: number,
    open: boolean,
    timeMs: number,
  ): void {
    const pairFill = gateId % 2 === 1 ? '#f59e0b' : '#06b6d4';
    const half = cellSize / 2;
    const inset = Math.max(2, cellSize * 0.045);
    const pulse = open ? 0.8 + 0.2 * Math.sin(timeMs / 200) : 0.75 + 0.25 * Math.sin(timeMs / 320);

    ctx.save();
    // Border: dashed amber/cyan when waiting for switch, solid glowing emerald when open
    ctx.strokeStyle = open ? `rgba(16, 185, 129, ${pulse})` : pairFill;
    ctx.lineWidth = Math.max(1.8, cellSize * 0.042);
    if (!open) ctx.setLineDash([Math.max(4, cellSize * 0.12), Math.max(3, cellSize * 0.08)]);
    this.roundRectPath(ctx, cx - half + inset, cy - half + inset, cellSize - inset * 2, cellSize - inset * 2, 6);
    ctx.stroke();
    ctx.setLineDash([]);

    // Single clean status pill at top-right (avoiding duplicate center + corner badges)
    const bw = Math.max(28, cellSize * 0.52);
    const bh = Math.max(13, cellSize * 0.24);
    const bx = cx + half - bw - inset * 0.8;
    const by = cy - half + inset * 0.8;
    this.fillRoundRect(
      ctx,
      bx,
      by,
      bw,
      bh,
      bh / 2,
      open ? 'rgba(6, 95, 70, 0.92)' : 'rgba(124, 45, 18, 0.92)',
      open ? '#34d399' : '#fbbf24',
      1.2,
    );
    ctx.fillStyle = open ? '#a7f3d0' : '#fef08a';
    ctx.font = `900 ${Math.max(8, Math.round(bh * 0.68))}px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText(open ? `G${gateId} 开` : `G${gateId} 闭`, bx + bw / 2, by + bh / 2 + 0.5, bw - 4);
    ctx.restore();
  }

  private drawOneWayGate(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    cellSize: number,
    angleDeg: number,
    powered: boolean,
    timeMs: number,
  ): void {
    const w = cellSize * 0.64;
    const h = cellSize * 0.42;
    const pulse = powered ? 0.8 + 0.2 * Math.sin(timeMs / 200) : 1;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((angleDeg * Math.PI) / 180);

    const oneWayTex = this.activeRes?.get('tile-oneway');
    if (oneWayTex) {
      const s = cellSize * 0.76;
      ctx.save();
      ctx.rotate(Math.PI / 2);
      ctx.globalAlpha = powered ? 1 : 0.86;
      ctx.drawImage(oneWayTex, -s / 2, -s / 2, s, s);
      ctx.restore();
      ctx.restore();
      return;
    }

    // Diode housing casing with high contrast
    this.fillRoundRect(
      ctx,
      -w / 2,
      -h / 2,
      w,
      h,
      Math.max(5, cellSize * 0.1),
      powered ? '#083344' : '#0f1f35',
      powered ? '#fde047' : '#38bdf8',
      Math.max(1.8, cellSize * 0.04),
    );

    // Inlet badge ("IN" or dot) on left
    ctx.fillStyle = '#93c5fd';
    ctx.beginPath();
    ctx.arc(-w * 0.28, 0, Math.max(2.5, cellSize * 0.05), 0, Math.PI * 2);
    ctx.fill();

    // Bold Directional Arrow pointing Right (IN -> OUT)
    const arrowLen = w * 0.42;
    ctx.strokeStyle = powered ? `rgba(254, 240, 138, ${pulse})` : '#38bdf8';
    ctx.lineWidth = Math.max(2.5, cellSize * 0.065);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-arrowLen * 0.6, 0);
    ctx.lineTo(arrowLen * 0.35, 0);
    ctx.stroke();

    // Arrowhead pointer
    ctx.fillStyle = powered ? '#fde047' : '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(arrowLen * 0.52, 0);
    ctx.lineTo(arrowLen * 0.16, -h * 0.32);
    ctx.lineTo(arrowLen * 0.16, h * 0.32);
    ctx.closePath();
    ctx.fill();

    // Outlet vertical cathode bar on right side
    const barX = w * 0.35;
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = Math.max(2.5, cellSize * 0.06);
    ctx.beginPath();
    ctx.moveTo(barX, -h * 0.38);
    ctx.lineTo(barX, h * 0.38);
    ctx.stroke();

    ctx.restore();
  }

  private drawPortArrow(ctx: CanvasRenderingContext2D, cx: number, cy: number, cellSize: number, kind: 'power' | 'bulb'): void {
    const half = cellSize / 2;
    const s = Math.max(3, cellSize * 0.08);
    ctx.save();
    ctx.fillStyle = kind === 'power' ? '#ffd768' : '#8be2f7';
    ctx.beginPath();
    if (kind === 'power') {
      const px = cx + half - s * 0.55;
      ctx.moveTo(px + s * 0.8, cy);
      ctx.lineTo(px - s * 0.4, cy - s * 0.7);
      ctx.lineTo(px - s * 0.4, cy + s * 0.7);
    } else {
      const py = cy + half - s * 0.55;
      ctx.moveTo(cx, py - s * 0.8);
      ctx.lineTo(cx - s * 0.7, py + s * 0.4);
      ctx.lineTo(cx + s * 0.7, py + s * 0.4);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private drawColorRoleBadge(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    cellSize: number,
    color: CircuitColor,
    role: 'power' | 'bulb',
  ): void {
    const half = cellSize / 2;
    const isRed = color === 'red';
    const fill = isRed ? '#dc2626' : '#0284c7';
    const rim = isRed ? '#fecaca' : '#bae6fd';
    const inset = Math.max(2, cellSize * 0.045);

    ctx.save();
    // Colored border frame so colorblind + sighted players both clearly identify source/goal color
    ctx.strokeStyle = isRed ? 'rgba(239, 68, 68, 0.85)' : 'rgba(56, 189, 248, 0.88)';
    ctx.lineWidth = Math.max(1.8, cellSize * 0.04);
    if (!isRed) ctx.setLineDash([Math.max(3, cellSize * 0.1), Math.max(2, cellSize * 0.06)]);
    this.roundRectPath(ctx, cx - half + inset, cy - half + inset, cellSize - inset * 2, cellSize - inset * 2, 6);
    ctx.stroke();
    ctx.setLineDash([]);

    // Top-left geometric badge: diamond (◆) for Red, circle (●) for Blue
    const bx = cx - half + cellSize * 0.21;
    const by = cy - half + cellSize * 0.21;
    const r = Math.max(6.5, cellSize * 0.145);
    ctx.fillStyle = fill;
    ctx.strokeStyle = rim;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(bx, by, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = `900 ${Math.max(8, Math.round(r * 1.15))}px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText(isRed ? '◆' : '●', bx, by + 0.5);

    if (role === 'power') {
      const label = isRed ? '红' : '蓝';
      const pw = Math.max(18, cellSize * 0.34);
      const ph = Math.max(13, cellSize * 0.22);
      const lx = cx + half - pw - inset * 0.9;
      const ly = cy + half - ph - inset * 0.9;
      this.fillRoundRect(ctx, lx, ly, pw, ph, ph / 2, fill, rim, 1);
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 ${Math.max(8, Math.round(ph * 0.7))}px ${FONT_FAMILY}`;
      ctx.fillText(label, lx + pw / 2, ly + ph / 2 + 0.5);
    }
    ctx.restore();
  }

  private drawMixedWarningBadge(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    cellSize: number,
    label: string,
    timeMs: number,
  ): void {
    const half = cellSize / 2;
    const pulse = 0.55 + 0.45 * Math.sin(timeMs / 140);
    ctx.save();
    ctx.strokeStyle = `rgba(245, 158, 11, ${pulse})`;
    ctx.lineWidth = Math.max(2.2, cellSize * 0.055);
    ctx.setLineDash([5, 4]);
    this.roundRectPath(ctx, cx - half + 2, cy - half + 2, cellSize - 4, cellSize - 4, 6);
    ctx.stroke();
    ctx.setLineDash([]);

    const pw = Math.max(30, cellSize * 0.62);
    const ph = Math.max(14, cellSize * 0.26);
    const px = cx - pw / 2;
    const py = cy + half - ph - 2;
    this.fillRoundRect(ctx, px, py, pw, ph, ph / 2, '#991b1b', '#fde047', 1.4);
    ctx.fillStyle = '#fef08a';
    ctx.font = `900 ${Math.max(8.5, Math.round(ph * 0.68))}px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText(`${label}`, cx, py + ph / 2 + 0.5);
    ctx.restore();
  }

  private drawDesignerBulb(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    cellSize: number,
    skinId: string,
    lit: boolean,
    timeMs: number,
    colorTint?: BulbColorState,
  ): void {
    const r = cellSize * 0.28;
    const bulbCy = cy - cellSize * 0.08;
    const pulse = lit ? 0.92 + 0.08 * Math.sin(timeMs / 240) : 1;

    const palette: Record<string, { glow: string; rim: string; glassA: string; glassB: string; filament: string }> = {
      sunlight: {
        glow: 'rgba(255, 206, 68, 0.56)',
        rim: lit ? '#b45309' : '#475569',
        glassA: lit ? '#fffbeb' : '#cbd5e1',
        glassB: lit ? '#f59e0b' : '#64748b',
        filament: lit ? '#ffffff' : '#94a3b8',
      },
      mint: {
        glow: 'rgba(52, 211, 153, 0.54)',
        rim: lit ? '#047857' : '#475569',
        glassA: lit ? '#ecfdf5' : '#cbd5e1',
        glassB: lit ? '#10b981' : '#64748b',
        filament: lit ? '#fef08a' : '#94a3b8',
      },
      ocean: {
        glow: 'rgba(56, 189, 248, 0.56)',
        rim: lit ? '#0369a1' : '#475569',
        glassA: lit ? '#f0f9ff' : '#cbd5e1',
        glassB: lit ? '#0284c7' : '#64748b',
        filament: lit ? '#fef9c3' : '#94a3b8',
      },
      rose: {
        glow: 'rgba(244, 114, 182, 0.56)',
        rim: lit ? '#be185d' : '#475569',
        glassA: lit ? '#fff1f2' : '#cbd5e1',
        glassB: lit ? '#ec4899' : '#64748b',
        filament: lit ? '#fffbeb' : '#94a3b8',
      },
    };
    const colorOverrides: Record<'red' | 'blue' | 'mixed', { glow: string; rim: string; glassA: string; glassB: string; filament: string }> = {
      red: {
        glow: 'rgba(239, 68, 68, 0.62)',
        rim: '#b91c1c',
        glassA: '#fff1f2',
        glassB: '#ef4444',
        filament: '#ffffff',
      },
      blue: {
        glow: 'rgba(56, 189, 248, 0.62)',
        rim: '#0369a1',
        glassA: '#f0f9ff',
        glassB: '#0ea5e9',
        filament: '#ffffff',
      },
      mixed: {
        glow: 'rgba(192, 132, 252, 0.6)',
        rim: '#b45309',
        glassA: '#fef08a',
        glassB: '#a855f7',
        filament: '#fef08a',
      },
    };
    const pal = (colorTint && colorTint !== 'off') ? colorOverrides[colorTint] : (palette[skinId] ?? palette.sunlight);

    ctx.save();
    ctx.translate(cx, bulbCy);

    // 1. Soft multi-ring ambient halo when lit
    if (lit) {
      const halo = ctx.createRadialGradient(0, 0, r * 0.15, 0, 0, r * 1.95 * pulse);
      halo.addColorStop(0, pal.glow);
      halo.addColorStop(0.55, pal.glow.replace('0.5', '0.2'));
      halo.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.95 * pulse, 0, Math.PI * 2);
      ctx.fill();
    }

    const skinTex = (!colorTint || colorTint === 'off') ? this.activeRes?.get(`bulb-${skinId}`) : undefined;
    if (skinTex) {
      const sized = skinTex as { width?: number; height?: number };
      const imgW = sized.width || 110;
      const imgH = sized.height || 144;
      const drawH = cellSize * 0.74;
      const drawW = drawH * (imgW / imgH);
      const drawX = Math.round(-drawW / 2);
      const drawY = Math.round(r * 1.28 - drawH);
      if (!lit) {
        ctx.globalAlpha *= 0.84;
      }
      ctx.drawImage(skinTex, drawX, drawY, Math.round(drawW), Math.round(drawH));
      ctx.restore();
      return;
    }

    // 2. Brass / dark steel screw socket base (procedural fallback)
    const baseW = r * 0.92;
    const baseH = r * 0.52;
    const baseY = r * 0.78;
    const baseGrad = ctx.createLinearGradient(-baseW / 2, baseY, baseW / 2, baseY);
    if (lit) {
      baseGrad.addColorStop(0, '#92400e');
      baseGrad.addColorStop(0.45, '#fde68a');
      baseGrad.addColorStop(1, '#b45309');
    } else {
      baseGrad.addColorStop(0, '#334155');
      baseGrad.addColorStop(0.5, '#94a3b8');
      baseGrad.addColorStop(1, '#475569');
    }
    this.fillRoundRect(ctx, -baseW / 2, baseY, baseW, baseH, 3, baseGrad, '#1e293b', Math.max(1.2, cellSize * 0.025));
    // Thread rib lines on screw base
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.45)';
    ctx.lineWidth = Math.max(1, cellSize * 0.02);
    ctx.beginPath();
    ctx.moveTo(-baseW * 0.44, baseY + baseH * 0.42);
    ctx.lineTo(baseW * 0.44, baseY + baseH * 0.42);
    ctx.moveTo(-baseW * 0.4, baseY + baseH * 0.74);
    ctx.lineTo(baseW * 0.4, baseY + baseH * 0.74);
    ctx.stroke();

    // 3. Unique Designer Silhouette per skin
    const glassGrad = ctx.createRadialGradient(-r * 0.25, -r * 0.3, r * 0.1, 0, 0, r * 1.15);
    glassGrad.addColorStop(0, pal.glassA);
    glassGrad.addColorStop(1, pal.glassB);

    ctx.lineWidth = Math.max(1.5, cellSize * 0.032);
    ctx.strokeStyle = pal.rim;
    ctx.fillStyle = glassGrad;

    if (skinId === 'mint') {
      // Emerald Hexagonal Prism Bulb
      ctx.beginPath();
      const pts: [number, number][] = [
        [0, -r * 1.15],
        [r * 0.98, -r * 0.5],
        [r * 0.85, r * 0.5],
        [r * 0.45, r * 0.82],
        [-r * 0.45, r * 0.82],
        [-r * 0.85, r * 0.5],
        [-r * 0.98, -r * 0.5],
      ];
      pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Crystal facet inner ridge lines
      ctx.strokeStyle = lit ? 'rgba(255,255,255,0.65)' : 'rgba(255,255,255,0.28)';
      ctx.lineWidth = Math.max(1, cellSize * 0.02);
      ctx.beginPath();
      ctx.moveTo(0, -r * 1.12);
      ctx.lineTo(0, r * 0.75);
      ctx.moveTo(-r * 0.88, -r * 0.45);
      ctx.lineTo(r * 0.88, -r * 0.45);
      ctx.stroke();
    } else if (skinId === 'ocean') {
      // Deep-Sea Star Lantern Bulb with protective ribs
      ctx.beginPath();
      ctx.arc(0, -r * 0.06, r * 0.96, Math.PI * 0.72, Math.PI * 2.28);
      ctx.lineTo(r * 0.46, r * 0.82);
      ctx.lineTo(-r * 0.46, r * 0.82);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Lantern metallic cap & guard arc
      this.fillRoundRect(ctx, -r * 0.5, -r * 1.12, r, r * 0.24, 3, lit ? '#38bdf8' : '#64748b', '#0f172a', 1.2);
      ctx.strokeStyle = lit ? 'rgba(14, 116, 144, 0.55)' : 'rgba(51, 65, 85, 0.55)';
      ctx.lineWidth = Math.max(1.2, cellSize * 0.022);
      ctx.beginPath();
      ctx.ellipse(0, -r * 0.05, r * 0.52, r * 0.92, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (skinId === 'rose') {
      // Sakura Neon Heart Globe Bulb
      ctx.beginPath();
      ctx.arc(0, -r * 0.05, r * 0.98, Math.PI * 0.72, Math.PI * 2.28);
      ctx.lineTo(r * 0.46, r * 0.82);
      ctx.lineTo(-r * 0.46, r * 0.82);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      // Default 'sunlight': Cute Cat-Ear Amber Bulb
      ctx.beginPath();
      // Left cat ear
      ctx.moveTo(-r * 0.74, -r * 0.54);
      ctx.lineTo(-r * 0.84, -r * 1.18);
      ctx.lineTo(-r * 0.24, -r * 0.88);
      // Top dome arc to right cat ear
      ctx.quadraticCurveTo(0, -r * 1.02, r * 0.24, -r * 0.88);
      ctx.lineTo(r * 0.84, -r * 1.18);
      ctx.lineTo(r * 0.74, -r * 0.54);
      // Side cheeks tapering down to socket
      ctx.quadraticCurveTo(r * 1.08, 0, r * 0.46, r * 0.82);
      ctx.lineTo(-r * 0.46, r * 0.82);
      ctx.quadraticCurveTo(-r * 1.08, 0, -r * 0.74, -r * 0.54);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Inner pink/amber cat ear tint
      ctx.fillStyle = lit ? 'rgba(251, 146, 60, 0.55)' : 'rgba(148, 163, 184, 0.4)';
      ctx.beginPath();
      ctx.moveTo(-r * 0.68, -r * 0.65); ctx.lineTo(-r * 0.72, -r * 1.0); ctx.lineTo(-r * 0.38, -r * 0.84); ctx.closePath();
      ctx.moveTo(r * 0.68, -r * 0.65); ctx.lineTo(r * 0.72, -r * 1.0); ctx.lineTo(r * 0.38, -r * 0.84); ctx.closePath();
      ctx.fill();
    }

    // 4. Inner Glowing Filament Emblem
    ctx.strokeStyle = pal.filament;
    ctx.fillStyle = pal.filament;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(1.4, cellSize * 0.032);
    if (skinId === 'rose') {
      // Glowing Neon Heart filament
      ctx.beginPath();
      ctx.moveTo(0, r * 0.28);
      ctx.bezierCurveTo(-r * 0.62, -r * 0.06, -r * 0.42, -r * 0.58, 0, -r * 0.24);
      ctx.bezierCurveTo(r * 0.42, -r * 0.58, r * 0.62, -r * 0.06, 0, r * 0.28);
      if (lit) ctx.fill();
      ctx.stroke();
    } else if (skinId === 'ocean') {
      // Glowing 4-point Compass Star
      this.drawStarShape(ctx, 0, -r * 0.06, r * 0.46, r * 0.16, pal.filament);
    } else {
      // Electric M-coil filament
      ctx.beginPath();
      ctx.moveTo(-r * 0.28, r * 0.68);
      ctx.lineTo(-r * 0.34, -r * 0.12);
      ctx.lineTo(-r * 0.12, -r * 0.36);
      ctx.lineTo(0, -r * 0.08);
      ctx.lineTo(r * 0.12, -r * 0.36);
      ctx.lineTo(r * 0.34, -r * 0.12);
      ctx.lineTo(r * 0.28, r * 0.68);
      ctx.stroke();
    }

    // 5. Crisp curved specular gloss highlight
    ctx.fillStyle = lit ? 'rgba(255, 255, 255, 0.75)' : 'rgba(255, 255, 255, 0.42)';
    ctx.beginPath();
    ctx.ellipse(-r * 0.34, -r * 0.32, r * 0.16, r * 0.3, 0.45, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  private drawLevelsScreen(ctx: CanvasRenderingContext2D, core: GameCore, res: ResourceManager, timeMs = 0): void {
    const startY = this.vt + 46;
    const activeRegion = Math.max(0, Math.min(3, core.levelRegionIndex));
    const regionKeys = ['street', 'campus', 'station', 'square'] as const;
    const ruleKeys = ['ruleStreet', 'ruleCampus', 'ruleStation', 'ruleSquare'] as const;
    const regKey = regionKeys[activeRegion];
    const reduced = core.session.progress.reducedMotion;

    // 1. Full-screen district background (background-*.jpg) + ultra-thin warm felt veil
    const bgTex = res.get(`background-${regKey}`);
    if (bgTex) {
      const sized = bgTex as { width?: number; height?: number };
      const imgW = sized.width || 450;
      const imgH = sized.height || 800;
      const scale = Math.max(this.vw / imgW, this.vh / imgH);
      const dw = imgW * scale;
      const dh = imgH * scale;
      ctx.drawImage(bgTex, (this.vw - dw) / 2, (this.vh - dh) / 2, dw, dh);
    } else {
      ctx.fillStyle = '#f8f3e6';
      ctx.fillRect(0, 0, this.vw, this.vh);
    }
    ctx.fillStyle = 'rgba(248, 243, 230, 0.16)';
    ctx.fillRect(0, 0, this.vw, this.vh);
    const feltTex = res.get('bg-pattern-cream');
    if (feltTex) {
      ctx.save();
      ctx.globalAlpha = 0.08;
      this.drawTiledPattern(ctx, feltTex, 256, 256);
      ctx.restore();
    }

    // 2. Top bar: stitched back button + district progress header
    const backW = 66;
    this.fillRoundRect(ctx, 12, startY + 6, backW, 32, 10, 'rgba(255, 250, 236, 0.94)', '#b45309', 1.6);
    const backTex = res.get('icon-back');
    ctx.fillStyle = '#78350f';
    ctx.font = `800 12px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    if (backTex) {
      this.drawAspectImage(ctx, backTex, 26, startY + 22, 18, 18, 112, 112);
      ctx.fillText('返回', 52, startY + 22.5);
    } else {
      ctx.fillText('‹ 返回', 12 + backW / 2, startY + 22.5);
    }
    core.addRegion({ id: 'lvl-back', x: 10, y: startY + 4, w: backW + 4, h: 36, onTap: () => core.goBackFromLevels() });

    const rangeStart = activeRegion * 20 + 1;
    const rangeEnd = rangeStart + 19;
    this.fillRoundRect(ctx, 86, startY + 6, this.vw - 98, 32, 10, 'rgba(255, 250, 236, 0.90)', '#d97706', 1.4);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#78350f';
    ctx.font = `900 14px ${FONT_FAMILY}`;
    ctx.fillText(`${core.regionName(activeRegion)} · ${rangeStart}-${rangeEnd}关`, 96, startY + 22.5, Math.max(120, this.vw - 120));

    // 3. Compact double-stitched wool-felt district sign / rule banner
    const signY = startY + 44;
    const signH = 42;
    const signW = this.vw - 24;
    this.fillRoundRect(ctx, 12, signY + 3, signW, signH, 12, 'rgba(92, 58, 25, 0.20)');
    this.fillRoundRect(ctx, 12, signY, signW, signH, 12, 'rgba(253, 248, 235, 0.94)', '#b45309', 1.6);
    ctx.save();
    ctx.strokeStyle = 'rgba(180, 83, 9, 0.42)';
    ctx.lineWidth = 1.0;
    ctx.setLineDash([4, 3]);
    this.roundRectPath(ctx, 16, signY + 3.5, signW - 8, signH - 7, 9);
    ctx.stroke();
    ctx.restore();

    const thumb = res.get(`thumbnail-${regKey}`);
    if (thumb) ctx.drawImage(thumb, 20, signY + 4, 34, 34);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#92400e';
    ctx.font = `900 12.5px ${FONT_FAMILY}`;
    ctx.fillText(`${core.regionName(activeRegion)}巡检路线`, thumb ? 62 : 22, signY + 14);
    ctx.fillStyle = '#78350f';
    ctx.font = `700 10px ${FONT_FAMILY}`;
    ctx.fillText(core.t(ruleKeys[activeRegion]), thumb ? 62 : 22, signY + 29, Math.max(180, signW - (thumb ? 66 : 26)));

    // 4. Winding S-curve wool-felt patrol route inside central cream clearing
    const footerH = 54;
    const clipY = signY + signH + 6;
    const clipH = Math.max(140, this.vh - footerH - clipY);

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, clipY, this.vw, clipH);
    ctx.clip();

    const starTex = res.get('star-earned');
    const emptyStarTex = res.get('star-empty');
    const regionLevels = LEVELS.filter((l) => l.region === activeRegion);
    const routeWaypoints: [number, number][] = [
      [0.14, 0.88], [0.32, 0.88], [0.49, 0.84], [0.54, 0.70], [0.37, 0.67],
      [0.19, 0.65], [0.13, 0.51], [0.29, 0.46], [0.43, 0.36], [0.25, 0.28],
      [0.36, 0.16], [0.55, 0.14], [0.74, 0.17], [0.86, 0.28], [0.85, 0.42],
      [0.68, 0.44], [0.69, 0.58], [0.85, 0.63], [0.86, 0.77], [0.73, 0.88],
    ];
    const mapPadX = 24;
    const mapW = Math.max(240, this.vw - mapPadX * 2);
    const mapTop = clipY + 6;
    const mapH = Math.max(260, clipH - 14);

    const nodes = regionLevels.map((lvl, i) => {
      const [fx, fy] = routeWaypoints[i] ?? [0.5, 0.5];
      const nx = mapPadX + fx * mapW;
      const ny = mapTop + fy * mapH;
      return { lvl, nx, ny };
    });

    // Draw hand-stitched yarn dashed S-curve connecting nodes sequentially
    for (let i = 0; i < nodes.length - 1; i++) {
      const a = nodes[i];
      const b = nodes[i + 1];
      const segUnlocked = b.lvl.id <= core.session.progress.unlocked;
      const midX = (a.nx + b.nx) / 2;
      const midY = (a.ny + b.ny) / 2;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.setLineDash([6, 5]);
      ctx.strokeStyle = 'rgba(255, 250, 236, 0.82)';
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.moveTo(a.nx, a.ny);
      ctx.quadraticCurveTo(midX, midY - 6, b.nx, b.ny);
      ctx.stroke();

      ctx.strokeStyle = segUnlocked ? '#b45309' : '#a89f91';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(a.nx, a.ny);
      ctx.quadraticCurveTo(midX, midY - 6, b.nx, b.ny);
      ctx.stroke();
      ctx.restore();
    }

    // Draw circular wool-felt level nodes (all 20 fit in a single screen)
    const nodeR = 17.5;
    const focusLevelId = Math.min(core.session.progress.unlocked, LEVELS.length);
    for (const { lvl, nx, ny } of nodes) {
      const locked = lvl.id > core.session.progress.unlocked;
      const count = core.session.progress.stars[lvl.id - 1];
      const isFocus = !locked && (lvl.id === focusLevelId || lvl.id === core.session.level.id);
      const cleared = !locked && count > 0;

      ctx.save();
      // Breathing outer halo for current playable level
      if (isFocus) {
        const pulse = reduced ? 1 : 1 + 0.08 * Math.sin(timeMs / 280);
        ctx.fillStyle = 'rgba(253, 224, 71, 0.48)';
        ctx.beginPath();
        ctx.arc(nx, ny, (nodeR + 7) * pulse, 0, Math.PI * 2);
        ctx.fill();
      }

      // Soft drop shadow
      ctx.fillStyle = 'rgba(74, 44, 17, 0.24)';
      ctx.beginPath();
      ctx.arc(nx, ny + 2.5, nodeR, 0, Math.PI * 2);
      ctx.fill();

      // Circular wool-felt badge fill
      if (locked) {
        ctx.fillStyle = '#e7dfd0';
      } else if (isFocus) {
        const g = ctx.createRadialGradient(nx - 5, ny - 5, 2, nx, ny, nodeR);
        g.addColorStop(0, '#fef9c3');
        g.addColorStop(1, '#f59e0b');
        ctx.fillStyle = g;
      } else if (cleared) {
        const g = ctx.createRadialGradient(nx - 5, ny - 5, 2, nx, ny, nodeR);
        g.addColorStop(0, '#fef3c7');
        g.addColorStop(1, '#fbbf24');
        ctx.fillStyle = g;
      } else {
        ctx.fillStyle = '#fffbeb';
      }
      ctx.strokeStyle = locked ? '#b5aa99' : isFocus ? '#b45309' : '#d97706';
      ctx.lineWidth = isFocus ? 2.2 : 1.6;
      ctx.beginPath();
      ctx.arc(nx, ny, nodeR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Inner felt stitch ring
      ctx.save();
      ctx.strokeStyle = locked ? 'rgba(120, 113, 108, 0.35)' : 'rgba(146, 64, 14, 0.42)';
      ctx.lineWidth = 1.0;
      ctx.setLineDash([3, 2.5]);
      ctx.beginPath();
      ctx.arc(nx, ny, nodeR - 3, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Level number
      ctx.textAlign = 'center';
      ctx.fillStyle = locked ? '#8c8273' : '#451a03';
      ctx.font = `900 12.5px ${FONT_FAMILY}`;
      ctx.fillText(String(lvl.id).padStart(2, '0'), nx, ny + (locked ? -2.5 : 0.5));

      // Cat-ear + lightning pointer above current playable node
      if (isFocus) {
        const bob = reduced ? 0 : Math.sin(timeMs / 260) * 1.8;
        const py = ny - nodeR - 8 + bob;
        ctx.fillStyle = '#f59e0b';
        ctx.strokeStyle = '#78350f';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.arc(nx, py, 7.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(nx - 6, py - 4);
        ctx.lineTo(nx - 7.5, py - 10);
        ctx.lineTo(nx - 1.5, py - 6.5);
        ctx.moveTo(nx + 6, py - 4);
        ctx.lineTo(nx + 7.5, py - 10);
        ctx.lineTo(nx + 1.5, py - 6.5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fffbeb';
        ctx.font = `900 8px ${FONT_FAMILY}`;
        ctx.fillText('⚡', nx, py + 0.5);
      }

      if (!locked) {
        // 3 stitched gold stars below circle
        const starSize = 9.5;
        for (let s = 0; s < 3; s++) {
          const t = s < count ? starTex : emptyStarTex;
          const sx = nx - 14.5 + s * 9.8;
          const sy = ny + nodeR - 1;
          if (t) {
            ctx.drawImage(t, sx, sy, starSize, starSize);
          } else {
            ctx.fillStyle = s < count ? '#f59e0b' : '#d6cbb8';
            ctx.font = `900 9px ${FONT_FAMILY}`;
            ctx.fillText('★', sx + starSize / 2, sy + starSize / 2);
          }
        }
        core.addRegion({
          id: `lvl-${lvl.id}`,
          x: nx - nodeR - 3,
          y: ny - nodeR - 3,
          w: (nodeR + 3) * 2,
          h: nodeR * 2 + 12,
          clipY,
          clipH,
          onTap: () => core.loadLevel(lvl.id - 1),
        });
      } else {
        this.drawLockBadgeIcon(ctx, nx + nodeR * 0.68, ny + nodeR * 0.68, 11);
      }
      ctx.restore();
    }

    core.levelMaxScrollY = 0;
    ctx.restore();

    // 5. Bottom stitched wool-felt district jump bar
    const footY = this.vh - footerH + 6;
    const nextReg = (activeRegion + 1) % 4;
    const nextStart = nextReg * 20 + 1;
    const nextEnd = nextStart + 19;
    const jumpLabel = activeRegion < 3
      ? `下一街区：${core.regionName(nextReg)} (第${nextStart}-${nextEnd}关) →`
      : `回到街角：${core.regionName(0)} (第1-20关) ↺`;

    const hasPrev = activeRegion > 0;
    const prevW = hasPrev ? 76 : 0;
    const gapW = hasPrev ? 8 : 0;
    const nextX = 12 + prevW + gapW;
    const nextW = this.vw - 24 - prevW - gapW;

    if (hasPrev) {
      this.fillRoundRect(ctx, 12, footY, prevW, 38, 12, 'rgba(255, 250, 236, 0.94)', '#b45309', 1.6);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#78350f';
      ctx.font = `800 12px ${FONT_FAMILY}`;
      ctx.fillText('‹ 上一街区', 12 + prevW / 2, footY + 19.5);
      core.addRegion({ id: 'lvl-prev-region', x: 12, y: footY, w: prevW, h: 38, onTap: () => core.selectLevelRegion(activeRegion - 1) });
    }

    this.fillRoundRect(ctx, nextX, footY + 3, nextW, 38, 12, 'rgba(92, 58, 25, 0.24)');
    this.fillRoundRect(ctx, nextX, footY, nextW, 38, 12, '#fef3c7', '#b45309', 1.8);
    ctx.save();
    ctx.strokeStyle = 'rgba(180, 83, 9, 0.45)';
    ctx.lineWidth = 1.1;
    ctx.setLineDash([4, 3]);
    this.roundRectPath(ctx, nextX + 4, footY + 4, nextW - 8, 30, 8);
    ctx.stroke();
    ctx.restore();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#78350f';
    ctx.font = `900 13px ${FONT_FAMILY}`;
    ctx.fillText(jumpLabel, nextX + nextW / 2, footY + 19.5, nextW - 18);
    core.addRegion({ id: 'lvl-next-region', x: nextX, y: footY, w: nextW, h: 38, onTap: () => core.selectLevelRegion(nextReg) });
  }

  private drawOverlay(ctx: CanvasRenderingContext2D, core: GameCore, res: ResourceManager, timeMs: number): void {
    const ov = core.session.overlay;
    const isFullScreenOverlay = ov === 'skins' || ov === 'house' || ov === 'tech' || ov === 'progress' || ov === 'daily' || ov === 'editor';
    if (isFullScreenOverlay) {
      ctx.fillStyle = '#fefae0';
      ctx.fillRect(0, 0, this.vw, this.vh);
      if (this.vt > 0) {
        ctx.fillStyle = '#5b3a1a';
        ctx.fillRect(0, 0, this.vw, this.vt);
      }
    } else {
      ctx.fillStyle = 'rgba(91, 66, 31, 0.65)';
      ctx.fillRect(0, 0, this.vw, this.vh);
    }
    core.addRegion({ id: 'overlay-backdrop', x: 0, y: 0, w: this.vw, h: this.vh, cursor: 'default', onTap: () => {} });

    if (ov === 'skins' || ov === 'house') {
      this.drawWorkshopModal(ctx, core, res, timeMs);
    } else if (ov === 'tech') {
      this.drawTechTreeModal(ctx, core, timeMs);
    } else if (ov === 'help') {
      this.drawHelpModal(ctx, core);
    } else if (ov === 'settings') {
      this.drawSettingsModal(ctx, core);
    } else if (ov === 'hintAsk') {
      this.drawHintAskModal(ctx, core);
    } else if (ov === 'atticCollect') {
      this.drawAtticCollectModal(ctx, core);
    } else if (ov === 'dailyReward') {
      this.drawDailyRewardModal(ctx, core, timeMs);
    } else if (ov === 'upgrade') {
      this.drawUpgradeModal(ctx, core);
    } else if (ov === 'progress') {
      this.drawProgressModal(ctx, core, res, timeMs);
    } else if (ov === 'intro') {
      this.drawIntroModal(ctx, core, res, timeMs);
    } else if (ov === 'daily') {
      this.drawDailyOrderModal(ctx, core, timeMs);
    } else if (ov === 'editor') {
      this.drawCustomEditorModal(ctx, core, res, timeMs);
    } else if (ov === 'leaderboard' as any) {
      this.drawLeaderboardModal(ctx, core);
    } else if (ov === 'result' || ov === 'fail') {
      this.drawResultModal(ctx, core, res, timeMs, ov === 'fail');
    }

    if (core.milestoneCardModal) {
      this.drawMilestonePostcardModal(ctx, core, timeMs);
    }
  }

  private drawLeaderboardModal(ctx: CanvasRenderingContext2D, core: GameCore): void {
    const mw = Math.min(340, this.vw - 24);
    const mx = Math.round((this.vw - mw) / 2);
    const records = core.getFriendChallengeRecords().slice(0, 2);
    const rowH = 58;
    const rowGap = 8;
    const recordsH = records.length === 0
      ? 22 + 52
      : 22 + records.length * rowH + (records.length - 1) * rowGap;
    const mh = 50 + 58 + 8 + 52 + 12 + recordsH + 10 + 42 + 10 + 42 + 14;
    const my = Math.max(this.vt + 8, Math.round((this.vt + this.vh - mh) / 2));

    this.fillRoundRect(ctx, mx, my + 6, mw, mh, 16, 'rgba(120, 53, 15, 0.28)');
    this.fillRoundRect(ctx, mx, my, mw, mh, 16, '#fefae0', '#d9a42e', 2.2);

    ctx.textAlign = 'center';
    ctx.font = `900 19px ${FONT_FAMILY}`;
    this.drawOutlinedText(ctx, core.t('leaderboardTitle'), mx + mw / 2, my + 28, '#78350f', '#ffffff', 3);

    const p = core.session.progress;
    const arenaInfo = core.getArenaDailyInfo();

    // Local Best 1: Today's 60s Arena
    const r1Y = my + 50;
    this.fillRoundRect(ctx, mx + 14, r1Y, mw - 28, 58, 12, '#fff7ed', '#f59e0b', 1.6);
    drawUiIcon(ctx, 'clock', mx + 34, r1Y + 29, 17);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#92400e';
    ctx.font = `900 13px ${FONT_FAMILY}`;
    ctx.fillText(core.t('leaderboardArenaToday'), mx + 52, r1Y + 21, mw - 120);
    ctx.fillStyle = '#b45309';
    ctx.font = `700 10.5px ${FONT_FAMILY}`;
    ctx.fillText(
      arenaInfo.hasOfficialToday && arenaInfo.bestSeconds !== null
        ? core.t('arenaEntryBest', {
            sec: arenaInfo.bestSeconds.toFixed(1),
            moves: arenaInfo.bestMoves ?? 0,
            par: arenaInfo.bestPar ?? 1,
          })
        : core.t('leaderboardArenaEmpty'),
      mx + 52,
      r1Y + 41,
      mw - 80,
    );

    // Local Best 2: Endless Streak
    const r2Y = r1Y + 66;
    this.fillRoundRect(ctx, mx + 14, r2Y, mw - 28, 52, 12, '#e8f3fe', '#80b1db', 1.5);
    drawUiIcon(ctx, 'medal', mx + 34, r2Y + 26, 17);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#1e4b72';
    ctx.font = `900 13px ${FONT_FAMILY}`;
    ctx.fillText(core.t('leaderboardEndlessBest'), mx + 52, r2Y + 26, mw - 150);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#d97706';
    ctx.font = `900 15.5px ${FONT_FAMILY}`;
    ctx.fillText(`${p.bestEndless} ${core.t('streak')}`, mx + mw - 26, r2Y + 26);

    // Friend Challenge Return-Loop Records (local-only, no cloud leaderboard)
    const secY = r2Y + 64;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#78350f';
    ctx.font = `900 12.5px ${FONT_FAMILY}`;
    ctx.fillText(core.t('leaderboardFriendTitle'), mx + 16, secY + 9, mw - 32);

    if (records.length === 0) {
      this.fillRoundRect(ctx, mx + 14, secY + 22, mw - 28, 52, 11, '#fffdf5', '#e2d4a5', 1.2);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#64748b';
      ctx.font = `700 10.5px ${FONT_FAMILY}`;
      this.drawWrappedText(ctx, core.t('leaderboardFriendEmpty'), mx + mw / 2, secY + 48, mw - 52, 15, 2);
    } else {
      records.forEach((rec, idx) => {
        const ry = secY + 22 + idx * (rowH + rowGap);
        const canReply = rec.mode === 'custom' || rec.mySeconds !== null;
        const cardBg = rec.outcome === 'win' ? '#f0fdf4' : rec.outcome === 'loss' ? '#fff7ed' : '#f8fafc';
        const cardBorder = rec.outcome === 'win' ? '#86efac' : rec.outcome === 'loss' ? '#fdba74' : '#cbd5e1';
        this.fillRoundRect(ctx, mx + 14, ry, mw - 28, rowH, 11, cardBg, cardBorder, 1.3);

        const outcomeStyle = rec.outcome === 'win'
          ? { key: 'leaderboardFriendOutcomeWin' as const, bg: '#dcfce7', fg: '#166534' }
          : rec.outcome === 'tie'
            ? { key: 'leaderboardFriendOutcomeTie' as const, bg: '#e0f2fe', fg: '#075985' }
            : rec.outcome === 'loss'
              ? { key: 'leaderboardFriendOutcomeLoss' as const, bg: '#ffedd5', fg: '#9a3412' }
              : { key: 'leaderboardFriendOutcomePending' as const, bg: '#e2e8f0', fg: '#475569' };

        const btnW = canReply ? 44 : 52;
        const btnH = 24;
        const btnGap = 5;
        const rightGroupW = canReply ? btnW * 2 + btnGap : btnW;
        const leftMaxW = mw - 28 - 20 - rightGroupW - 8;

        const titleText = rec.mode === 'arena'
          ? `擂台 #${rec.seed ?? 0} · 第${rec.round}轮`
          : `自建 ${rec.size ?? 4}×${rec.size ?? 4} · 第${rec.round}轮`;
        ctx.textAlign = 'left';
        ctx.fillStyle = '#1e3a5f';
        ctx.font = `900 11.5px ${FONT_FAMILY}`;
        ctx.fillText(titleText, mx + 24, ry + 19, Math.max(80, leftMaxW - 48));

        const badgeW = 40;
        const badgeH = 16;
        const badgeX = mx + 24 + Math.min(Math.max(80, leftMaxW - 48), ctx.measureText(titleText).width + 6);
        this.fillRoundRect(ctx, badgeX, ry + 11, badgeW, badgeH, 8, outcomeStyle.bg);
        ctx.fillStyle = outcomeStyle.fg;
        ctx.font = `800 9px ${FONT_FAMILY}`;
        ctx.textAlign = 'center';
        ctx.fillText(core.t(outcomeStyle.key), badgeX + badgeW / 2, ry + 19.5, badgeW - 6);

        const scoreText = rec.mode === 'arena'
          ? `我 ${rec.mySeconds != null ? `${rec.mySeconds.toFixed(1)}s` : '超时'} · 友 ${rec.friendSeconds != null ? `${rec.friendSeconds.toFixed(1)}s` : '待战'}`
          : `我 ${rec.myMoves != null ? `${rec.myMoves}步` : '-'} · 友 ${rec.friendMoves != null ? `${rec.friendMoves}步` : '待战'}`;
        ctx.textAlign = 'left';
        ctx.fillStyle = '#475569';
        ctx.font = `700 10.5px ${FONT_FAMILY}`;
        ctx.fillText(scoreText, mx + 24, ry + 40, leftMaxW);

        const btnY = ry + Math.round((rowH - btnH) / 2);
        const replayX = mx + mw - 14 - 8 - rightGroupW;
        this.fillRoundRect(ctx, replayX, btnY, btnW, btnH, 8, '#2d80c7', '#1a5284', 1.2);
        ctx.fillStyle = '#ffffff';
        ctx.font = `800 10px ${FONT_FAMILY}`;
        ctx.textAlign = 'center';
        ctx.fillText(core.t('leaderboardFriendReplayBtn'), replayX + btnW / 2, btnY + btnH / 2 + 0.5, btnW - 6);
        core.addRegion({
          id: `lb-fc-replay-${idx}`,
          x: replayX,
          y: btnY,
          w: btnW,
          h: btnH,
          onTap: () => {
            core.replayFriendChallengeRecord(rec.id);
          },
        });

        if (canReply) {
          const replyX = replayX + btnW + btnGap;
          this.fillRoundRect(
            ctx,
            replyX,
            btnY,
            btnW,
            btnH,
            8,
            rec.replied ? '#dcfce7' : '#ffd452',
            rec.replied ? '#16a34a' : '#bd8619',
            1.2,
          );
          ctx.fillStyle = rec.replied ? '#166534' : '#6f460d';
          ctx.font = `800 9.5px ${FONT_FAMILY}`;
          ctx.fillText(
            core.t(rec.replied ? 'leaderboardFriendRepliedChip' : 'leaderboardFriendReplyBtn'),
            replyX + btnW / 2,
            btnY + btnH / 2 + 0.5,
            btnW - 6,
          );
          core.addRegion({
            id: `lb-fc-reply-${idx}`,
            x: replyX,
            y: btnY,
            w: btnW,
            h: btnH,
            onTap: () => {
              void core.replyFriendChallengeRecord(rec.id);
            },
          });
        }
      });
    }

    // Honest no-cloud notice (no fake friend/NPC rows)
    const noticeY = secY + recordsH + 10;
    this.fillRoundRect(ctx, mx + 14, noticeY, mw - 28, 42, 10, '#f1f5f9', '#cbd5e1', 1.1);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#475569';
    ctx.font = `700 10.5px ${FONT_FAMILY}`;
    this.drawWrappedText(ctx, core.t('leaderboardNoCloud'), mx + mw / 2, noticeY + 21, mw - 48, 15, 2);

    this.drawModalCloseButton(ctx, core, 'lb-ok', mx + mw / 2, noticeY + 52 + 21, 172, 42);
  }

  private drawHelpModal(ctx: CanvasRenderingContext2D, core: GameCore): void {
    const mw = Math.min(340, this.vw - 32);
    const mx = Math.round((this.vw - mw) / 2);
    const rules: { icon: UiIconName; bg: string; border: string; text: string }[] = [
      { icon: 'bolt', bg: '#fff5d6', border: '#eab308', text: core.t('helpRule1') },
      { icon: 'bridge', bg: '#e6f4ff', border: '#60a5fa', text: core.t('helpRule2') },
      { icon: 'arrow', bg: '#ecfeff', border: '#06b6d4', text: core.t('helpRuleOneWay') },
      { icon: 'bolt', bg: '#fefce8', border: '#ca8a04', text: core.t('helpRuleSwitch') },
      { icon: 'sparkle', bg: '#fef2f2', border: '#ef4444', text: core.t('helpRuleColor') },
      { icon: 'toolbox', bg: '#eafaf1', border: '#34d399', text: core.t('helpRule3') },
      { icon: 'toolbox', bg: '#eff6ff', border: '#3b82f6', text: core.t('helpRuleTool') },
      { icon: 'cat', bg: '#fff0f5', border: '#f472b6', text: core.t('helpRule4') },
    ];
    const availH = Math.max(460, this.vh - this.vt - 20);
    const rowStep = Math.min(58, Math.floor((availH - 106) / rules.length));
    const rowH = Math.max(46, rowStep - 5);
    const mh = 48 + rules.length * rowStep + 56;
    const my = Math.max(this.vt + 10, Math.round((this.vh - mh) / 2));

    this.fillRoundRect(ctx, mx, my + 6, mw, mh, 18, '#284a6b');
    this.fillRoundRect(ctx, mx, my, mw, mh, 18, '#f4f9ff', '#ffd564', 2.8);

    ctx.textAlign = 'center';
    ctx.font = `900 19px ${FONT_FAMILY}`;
    this.drawOutlinedText(ctx, core.t('helpTitle'), mx + mw / 2, my + 24, '#1e4e78', '#ffffff', 3);

    rules.forEach((r, idx) => {
      const ry = my + 44 + idx * rowStep;
      this.fillRoundRect(ctx, mx + 14, ry, mw - 28, rowH, 11, r.bg, r.border, 1.4);
      const iconBox = Math.min(34, rowH - 14);
      this.fillRoundRect(ctx, mx + 21, ry + (rowH - iconBox) / 2, iconBox, iconBox, 9, r.border);
      drawUiIcon(ctx, r.icon, mx + 21 + iconBox / 2, ry + rowH / 2, 18);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#234a6d';
      ctx.font = `700 10.5px ${FONT_FAMILY}`;
      this.drawWrappedText(ctx, r.text, mx + 64, ry + rowH / 2, mw - 86, 13.5, 3);
    });

    this.drawModalCloseButton(ctx, core, 'help-ok', mx + mw / 2, my + mh - 50, 175, 40);
  }

  private drawIntroModal(ctx: CanvasRenderingContext2D, core: GameCore, res: ResourceManager, timeMs: number): void {
    const mx = 20;
    const my = 120;
    const mw = 335;
    const mh = 430;
    this.fillRoundRect(ctx, mx, my + 6, mw, mh, 20, '#284a6b');
    this.fillRoundRect(ctx, mx, my, mw, mh, 20, '#f4f9ff', '#fbbf24', 2.8);
    ctx.textAlign = 'center';
    ctx.font = `900 20px ${FONT_FAMILY}`;
    this.drawOutlinedText(ctx, core.t('introTitle'), mx + mw / 2, my + 34, '#1e4e78', '#ffffff', 3);

    this.fillRoundRect(ctx, mx + mw - 52, my + 14, 38, 22, 11, '#e0f2fe', '#7dd3fc', 1.2);
    ctx.fillStyle = '#075985';
    ctx.font = `800 9.5px ${FONT_FAMILY}`;
    ctx.fillText(core.t('introSkip'), mx + mw - 33, my + 25, 32);
    core.addRegion({ id: 'intro-skip', x: mx + mw - 56, y: my + 10, w: 46, h: 30, onTap: () => core.skipIntro() });

    const page = core.introPage;
    drawVectorCat(ctx, {
      pose: page === 2 ? 'salute' : page === 1 ? 'wave' : 'celebrate',
      accessory: core.session.progress.catAccessory,
      outfit: core.session.progress.catOutfit,
      x: mx + mw / 2 - 82,
      y: my + 62,
      size: 164,
      timeMs,
      preferPose: true,
      getTexture: (key: string) => res.get(key),
    });

    const titleKey = page === 0 ? 'introPage1Title' : page === 1 ? 'introPage2Title' : 'introPage3Title';
    const descKey = page === 0 ? 'introPage1Desc' : page === 1 ? 'introPage2Desc' : 'introPage3Desc';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#1e3a5f';
    ctx.font = `900 17px ${FONT_FAMILY}`;
    ctx.fillText(core.t(titleKey), mx + mw / 2, my + 258, mw - 40);
    ctx.fillStyle = '#5a7891';
    ctx.font = `700 12px ${FONT_FAMILY}`;
    this.drawWrappedText(ctx, core.t(descKey), mx + mw / 2, my + 292, mw - 64, 20, 3);

    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = i === page ? '#f59e0b' : '#cbd5e1';
      ctx.beginPath();
      ctx.arc(mx + mw / 2 + (i - 1) * 14, my + 340, i === page ? 5 : 4, 0, Math.PI * 2);
      ctx.fill();
    }

    this.fillRoundRect(ctx, mx + 48, my + 360, mw - 96, 46, 23, '#a33905');
    const grad = ctx.createLinearGradient(0, my + 356, 0, my + 408);
    grad.addColorStop(0, '#ffa933');
    grad.addColorStop(1, '#e86610');
    this.fillRoundRect(ctx, mx + 48, my + 358, mw - 96, 46, 23, grad, '#ffffff', 2.2);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.font = `900 15px ${FONT_FAMILY}`;
    ctx.fillText(page >= 2 ? core.t('introStart') : core.t('introNext'), mx + mw / 2, my + 382);
    core.addRegion({ id: 'intro-next', x: mx + 44, y: my + 354, w: mw - 88, h: 54, onTap: () => core.advanceIntro() });
  }

  private drawArenaBanner(
    ctx: CanvasRenderingContext2D,
    core: GameCore,
    x: number,
    y: number,
    w: number,
    h: number,
    regionId: string,
    arenaInfo: ReturnType<GameCore['getArenaDailyInfo']>,
  ): void {
    this.fillRoundRect(ctx, x, y, w, h, 10, '#eff6ff', '#3b82f6', 1.5);
    drawUiIcon(ctx, 'clock', x + 22, y + h / 2, 16);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#1e3a8a';
    ctx.font = `900 11.5px ${FONT_FAMILY}`;
    ctx.fillText(core.t('arenaEntryTitle'), x + 38, y + h * 0.36, w - 126);
    ctx.fillStyle = '#3b82f6';
    ctx.font = `700 9px ${FONT_FAMILY}`;
    const sub = arenaInfo.hasOfficialToday && arenaInfo.bestSeconds !== null
      ? core.t('arenaEntryBest', {
          sec: arenaInfo.bestSeconds.toFixed(1),
          moves: arenaInfo.bestMoves ?? 0,
          par: arenaInfo.bestPar ?? 1,
        })
      : core.t('arenaEntryOpen');
    ctx.fillText(sub, x + 38, y + h * 0.72, w - 126);

    const btnW = 76;
    const btnH = h - 14;
    const btnX = x + w - btnW - 8;
    const btnY = y + 7;
    this.fillRoundRect(ctx, btnX, btnY, btnW, btnH, 9, '#2563eb', '#1d4ed8', 1.4);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 10.5px ${FONT_FAMILY}`;
    ctx.fillText(core.t(arenaInfo.hasOfficialToday ? 'arenaPracticeBtn' : 'arenaStartBtn'), btnX + btnW / 2, btnY + btnH / 2 + 0.5, btnW - 8);
    core.addRegion({ id: regionId, x, y, w, h, cursor: 'pointer', onTap: () => core.startDailyArena() });
  }

  private drawGoalRewardLine(
    ctx: CanvasRenderingContext2D,
    core: GameCore,
    x: number,
    y: number,
    maxW: number,
    reward: { power: number; shards?: number; tool?: ToolKind },
    claimed: boolean,
  ): void {
    ctx.save();
    let cx = x;
    ctx.textAlign = 'left';
    ctx.font = `700 8.5px ${FONT_FAMILY}`;
    ctx.fillStyle = claimed ? '#059669' : '#94a3b8';
    ctx.fillText('奖励', cx, y);
    cx += ctx.measureText('奖励').width + 6;

    const drawReward = (icon: UiIconName, amount: string, color: string): void => {
      ctx.font = `800 9.5px ${FONT_FAMILY}`;
      const labelW = ctx.measureText(amount).width;
      if (cx + 12 + labelW > x + maxW) return;
      if (icon === 'shard') {
        this.drawShardBadgeIcon(ctx, cx + 5, y - 0.5, 11);
      } else {
        drawUiIcon(ctx, icon, cx + 5, y - 0.5, 10);
      }
      ctx.fillStyle = color;
      ctx.fillText(amount, cx + 12, y);
      cx += 12 + labelW + 7;
    };

    drawReward('bolt', `+${reward.power}`, claimed ? '#047857' : '#b45309');
    if (reward.shards) drawReward('shard', `+${reward.shards}`, claimed ? '#047857' : '#0369a1');
    if (reward.tool) {
      const toolKey = reward.tool === 'drill' ? 'toolDrill' : reward.tool === 'patch' ? 'toolPatch' : 'toolWrench';
      const label = `+1 ${core.t(toolKey)}`;
      ctx.font = `800 9px ${FONT_FAMILY}`;
      ctx.fillStyle = claimed ? '#047857' : '#c2410c';
      if (cx + ctx.measureText(label).width <= x + maxW) ctx.fillText(label, cx, y);
    }
    ctx.restore();
  }

  private drawProgressModal(ctx: CanvasRenderingContext2D, core: GameCore, res: ResourceManager, timeMs: number): void {
    const mw = Math.min(this.vw - 16, 460);
    const mx = Math.round((this.vw - mw) / 2);
    const my = this.vt;
    const mh = this.vh - my;

    // Full-screen Header Strip
    const bannerH = 60;
    ctx.fillStyle = '#10294a';
    ctx.fillRect(0, my, this.vw, bannerH);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(0, my + bannerH - 2, this.vw, 2);

    ctx.textAlign = 'left';
    ctx.font = `900 18px ${FONT_FAMILY}`;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(`${core.t('progressTitle')}`, mx + 12, my + 24);
    ctx.fillStyle = '#bae6fd';
    ctx.font = `700 10.5px ${FONT_FAMILY}`;
    ctx.fillText('猫镇电工成长手册 · 收集勋章与任务奖励', mx + 12, my + 43);

    const tabs: { id: 'weekly' | 'quests' | 'achievements' | 'collection'; label: string }[] = [
      { id: 'weekly', label: core.t('progressTabWeekly') },
      { id: 'quests', label: core.t('progressTabQuests') },
      { id: 'achievements', label: core.t('progressTabAchievements') },
      { id: 'collection', label: core.t('progressTabCollection') },
    ];
    const tabY = my + bannerH + 10;
    const tabH = 34;
    const tabGap = 4;
    const tabW = (mw - 26 - tabGap * (tabs.length - 1)) / tabs.length;
    this.fillRoundRect(ctx, mx + 10, tabY, mw - 20, tabH, 12, '#e2eef8', '#c7dff3', 1);
    tabs.forEach((tab, i) => {
      const tx = mx + 13 + i * (tabW + tabGap);
      const active = core.progressTab === tab.id;
      if (active) {
        this.fillRoundRect(ctx, tx, tabY + 3, tabW, tabH - 6, 9, '#ffffff', '#38bdf8', 1.4);
      }
      ctx.fillStyle = active ? '#0369a1' : '#475569';
      ctx.font = `${active ? '900' : '700'} 10.5px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(tab.label, tx + tabW / 2, tabY + tabH / 2 + 0.5, tabW - 8);
      if (tab.id !== 'collection' && core.hasClaimableGoalTab(tab.id)) {
        ctx.fillStyle = '#ef4444';
        ctx.beginPath();
        ctx.arc(tx + tabW - 7, tabY + 8, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
      core.addRegion({ id: `progress-tab-${tab.id}`, x: tx, y: tabY, w: tabW, h: tabH, cursor: 'pointer', onTap: () => core.setProgressTab(tab.id) });
    });

    const closeBtnH = 44;
    const closeBtnW = 180;
    const closeBtnY = my + mh - 56;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, closeBtnY - 10, this.vw, this.vh - (closeBtnY - 10));
    ctx.fillStyle = '#dbeafe';
    ctx.fillRect(0, closeBtnY - 10, this.vw, 1);

    const bodyY = tabY + tabH + 10;
    const bodyH = closeBtnY - 14 - bodyY;
    ctx.save();
    ctx.beginPath();
    ctx.rect(mx, bodyY, mw, bodyH);
    ctx.clip();

    if (core.progressTab === 'collection') {
      const groups = core.getCollectionGroups();
      const owned = groups.reduce((sum, group) => sum + group.items.filter((item) => item.owned).length, 0);
      const total = groups.reduce((sum, group) => sum + group.items.length, 0);
      let cy = bodyY + 4 - core.progressScrollY;
      ctx.textAlign = 'left';
      ctx.fillStyle = '#0369a1';
      ctx.font = `900 11px ${FONT_FAMILY}`;
      ctx.fillText(core.t('collectionCount', { owned, total }), mx + 18, cy + 10);
      cy += 24;

      const cols = mw >= 400 ? 4 : 3;
      const gap = 9;
      const cardW = (mw - 36 - gap * (cols - 1)) / cols;
      const cardH = 70;
      for (const group of groups) {
        this.fillRoundRect(ctx, mx + 14, cy, mw - 28, 24, 8, '#e0f2fe', '#bae6fd', 1.0);
        ctx.textAlign = 'left';
        ctx.fillStyle = '#0369a1';
        ctx.font = `900 11.5px ${FONT_FAMILY}`;
        drawUiIcon(ctx, group.icon as UiIconName, mx + 26, cy + 12, 13);
        ctx.textAlign = 'left';
        ctx.fillText(group.title, mx + 36, cy + 13.5);
        cy += 28;

        group.items.forEach((item, index) => {
          const col = index % cols;
          const row = Math.floor(index / cols);
          const x = mx + 18 + col * (cardW + gap);
          const y = cy + row * (cardH + gap);
          this.fillRoundRect(ctx, x, y, cardW, cardH, 11, item.owned ? '#f0fdf4' : '#ffffff', item.owned ? '#34d399' : '#cbd5e1', item.owned ? 1.5 : 1.1);
          ctx.textAlign = 'center';
          ctx.fillStyle = item.owned ? '#059669' : '#94a3b8';
          ctx.font = `800 10px ${FONT_FAMILY}`;
          drawUiIcon(ctx, item.owned ? 'check' : 'lock', x + cardW / 2, y + 16, 12);
          ctx.fillStyle = item.owned ? '#1e3a5f' : '#64748b';
          ctx.font = `900 10px ${FONT_FAMILY}`;
          ctx.fillText(item.name, x + cardW / 2, y + 38, cardW - 8);
          ctx.fillStyle = item.owned ? '#047857' : '#94a3b8';
          ctx.font = `800 8.5px ${FONT_FAMILY}`;
          ctx.fillText(item.owned ? core.t('collectionOwned') : core.t('collectionLocked'), x + cardW / 2, y + 54);
        });
        cy += Math.ceil(group.items.length / cols) * (cardH + gap) + 14;
      }
      core.progressMaxScrollY = Math.max(0, cy + core.progressScrollY - bodyY - bodyH + 16);
    } else {
      const kind = core.progressTab;
      const rows = core.getGoalRows(kind);
      const sidePad = 14;
      const gapX = 12;
      const gapY = 12;
      const cols = 2;
      const colW = (mw - sidePad * 2 - gapX) / cols;
      const cardH = 126;
      const rowH = cardH + gapY;
      const totalRows = Math.ceil(rows.length / cols);
      let cy = bodyY + 4 - core.progressScrollY;
      let bannerOffset = 0;
      if (kind === 'weekly') {
        const banH = 28;
        this.fillRoundRect(ctx, mx + sidePad, cy, mw - sidePad * 2, banH, 9, '#eff6ff', '#93c5fd', 1.1);
        ctx.textAlign = 'center';
        ctx.fillStyle = '#1d4ed8';
        ctx.font = `800 10px ${FONT_FAMILY}`;
        ctx.fillText(
          core.t('weeklyLoopBanner', { week: core.getWeeklyLoopWeekKey() }),
          mx + mw / 2,
          cy + banH / 2 + 0.5,
          mw - sidePad * 2 - 16,
        );
        cy += banH + 10;
        bannerOffset = banH + 10;
      }
      const reduced = core.session.progress.reducedMotion;

      rows.forEach((row, index) => {
        const col = index % cols;
        const rowIndex = Math.floor(index / cols);
        const cardX = mx + sidePad + col * (colW + gapX);
        const cardY = cy + rowIndex * rowH;
        const regionId = `goal-${kind}-${row.id}`;
        const claimable = !row.claimed && !row.locked && row.complete;

        let scale = 1;
        if (!reduced) {
          if (core.pressedRegionId === regionId || (core.hoveredRegionId === regionId && !core.draggingScroll && claimable)) {
            scale = 0.965;
          } else if (core.tapPulseId === regionId && core.tapPulseTtl > 0) {
            const p = 1 - core.tapPulseTtl / core.tapPulseDuration;
            scale = p < 0.45 ? 0.96 + (p / 0.45) * 0.06 : 1.02 - ((p - 0.45) / 0.55) * 0.02;
          }
        }

        ctx.save();
        if (scale !== 1) {
          const cxCenter = cardX + colW / 2;
          const cyCenter = cardY + cardH / 2;
          ctx.translate(cxCenter, cyCenter);
          ctx.scale(scale, scale);
          ctx.translate(-cxCenter, -cyCenter);
        }

        const cardBg = row.claimed ? '#f0fdf4' : claimable ? '#fffbeb' : '#ffffff';
        const cardBorder = row.claimed ? '#34d399' : claimable ? '#f59e0b' : '#cbd5e1';
        this.fillRoundRect(ctx, cardX, cardY, colW, cardH, 14, cardBg, cardBorder, claimable ? 1.8 : 1.2);

        const padX = 10;
        const innerW = colW - padX * 2;

        ctx.textAlign = 'left';
        ctx.fillStyle = row.claimed ? '#065f46' : '#1e3a5f';
        ctx.font = `900 12px ${FONT_FAMILY}`;
        ctx.fillText(row.title, cardX + padX, cardY + 18, innerW);

        ctx.fillStyle = row.claimed ? '#059669' : '#64748b';
        ctx.font = `700 9.5px ${FONT_FAMILY}`;
        ctx.fillText(row.desc, cardX + padX, cardY + 34, innerW);

        const barX = cardX + padX;
        const barY = cardY + 46;
        const barH = 6;
        const barW = innerW - 36;
        const ratio = row.target > 0 ? Math.min(1, row.value / row.target) : 1;
        this.fillRoundRect(ctx, barX, barY, barW, barH, 3, '#e2e8f0');
        this.fillRoundRect(
          ctx,
          barX,
          barY,
          Math.max(barH, barW * ratio),
          barH,
          3,
          row.complete || row.claimed ? '#10b981' : '#38bdf8',
        );

        ctx.fillStyle = row.complete || row.claimed ? '#059669' : '#64748b';
        ctx.font = `800 9px ${FONT_FAMILY}`;
        ctx.textAlign = 'right';
        ctx.fillText(`${row.value}/${row.target}`, cardX + colW - padX, barY + 3.5);

        const divY = cardY + 62;
        ctx.strokeStyle = row.claimed ? 'rgba(52, 211, 153, 0.25)' : 'rgba(203, 213, 225, 0.45)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(barX, divY);
        ctx.lineTo(cardX + colW - padX, divY);
        ctx.stroke();

        const rwY = cardY + 76;
        this.drawGoalRewardLine(ctx, core, barX, rwY, innerW, row.rewardSpec, row.claimed);

        if (claimable) {
          const btnW = innerW;
          const btnH = 24;
          const btnX = barX;
          const btnY = cardY + cardH - btnH - 8;
          this.fillRoundRect(ctx, btnX, btnY, btnW, btnH, 12, '#f59e0b', '#fde68a', 1.4);
          ctx.font = `900 10.5px ${FONT_FAMILY}`;
          ctx.textAlign = 'center';
          this.drawOutlinedText(ctx, core.t('goalClaim'), btnX + btnW / 2, btnY + btnH / 2 + 0.5, '#ffffff', '#92400e', 2);
        } else {
          const statusY = cardY + cardH - 14;
          ctx.textAlign = 'center';
          if (row.claimed) {
            ctx.fillStyle = '#059669';
            ctx.font = `800 10px ${FONT_FAMILY}`;
            drawUiIcon(ctx, 'check', cardX + colW / 2 - 34, statusY, 11);
            ctx.fillText(core.t('goalClaimed'), cardX + colW / 2 + 4, statusY);
          } else if (row.locked) {
            ctx.fillStyle = '#94a3b8';
            ctx.font = `800 9.5px ${FONT_FAMILY}`;
            this.drawLockBadgeIcon(ctx, cardX + colW / 2 - 48, statusY, 12);
            ctx.fillText(core.t('goalUnlockDay', { day: row.unlockDay }), cardX + colW / 2 + 4, statusY);
          } else {
            ctx.fillStyle = '#64748b';
            ctx.font = `800 9.5px ${FONT_FAMILY}`;
            ctx.fillText(core.t('goalInProgress'), cardX + colW / 2, statusY);
          }
        }

        core.addRegion({
          id: regionId,
          x: cardX,
          y: cardY,
          w: colW,
          h: cardH,
          clipY: bodyY,
          clipH: bodyH,
          cursor: claimable || row.locked ? 'pointer' : 'default',
          onTap: () => core.tapGoalCard(kind, row.id),
        });

        ctx.restore();
      });

      const totalH = bannerOffset + totalRows * rowH - gapY + 8;
      core.progressMaxScrollY = Math.max(0, totalH - bodyH + 4);
    }
    ctx.restore();

    if (core.progressMaxScrollY > 0) {
      const sbX = mx + mw - 12;
      const sbH = Math.max(22, (bodyH * bodyH) / (bodyH + core.progressMaxScrollY));
      const sbY = bodyY + (bodyH - sbH) * (core.progressScrollY / core.progressMaxScrollY);
      this.fillRoundRect(ctx, sbX, sbY, 3.5, sbH, 1.75, 'rgba(148, 163, 184, 0.45)');
    }

    this.drawModalCloseButton(ctx, core, 'progress-close', mx + mw / 2, closeBtnY, closeBtnW, closeBtnH);
  }

  private drawToggleSwitch(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    pos: number,
    on: boolean,
  ): void {
    const r = h / 2;
    const clampedPos = Math.max(0, Math.min(1, pos));
    const trackBg = on ? '#10b981' : '#cbd5e1';
    const trackBorder = on ? '#059669' : '#94a3b8';

    // Track pill with subtle inner top shine
    this.fillRoundRect(ctx, x, y, w, h, r, trackBg, trackBorder, 1.3);
    this.fillRoundRect(ctx, x + 3, y + 2, w - 6, h * 0.38, r * 0.5, on ? 'rgba(255, 255, 255, 0.18)' : 'rgba(255, 255, 255, 0.35)');

    // Sliding knob
    const knobR = r - 3;
    const knobTravel = w - (knobR + 3) * 2;
    const knobX = x + knobR + 3 + clampedPos * knobTravel;
    const knobY = y + r;

    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.18)';
    ctx.beginPath();
    ctx.arc(knobX, knobY + 1.4, knobR, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = on ? '#047857' : '#94a3b8';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(knobX, knobY, knobR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Subtle center dot accent on knob
    ctx.fillStyle = on ? 'rgba(16, 185, 129, 0.28)' : 'rgba(148, 163, 184, 0.25)';
    ctx.beginPath();
    ctx.arc(knobX, knobY, knobR * 0.36, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawNineSliceModalPanel(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    radius: number,
    fallbackFill: string,
    fallbackStroke: string,
    lineWidth = 2.2,
  ): void {
    const panelTex = this.activeRes?.get('panel-modal');
    if (!panelTex) {
      this.fillRoundRect(ctx, x, y, w, h, radius, fallbackFill, fallbackStroke, lineWidth);
      return;
    }
    const sized = panelTex as { width?: number; height?: number };
    const sw = sized.width || 180;
    const sh = sized.height || 171;
    const srcC = 38;
    const dstC = Math.min(34, Math.floor(Math.min(w, h) * 0.25));
    const sMidW = Math.max(1, sw - srcC * 2);
    const sMidH = Math.max(1, sh - srcC * 2);
    const dMidW = Math.max(1, w - dstC * 2);
    const dMidH = Math.max(1, h - dstC * 2);

    // 9-slice draw preserving stitched wool-felt corners
    ctx.drawImage(panelTex, 0, 0, srcC, srcC, x, y, dstC, dstC);
    ctx.drawImage(panelTex, srcC, 0, sMidW, srcC, x + dstC, y, dMidW, dstC);
    ctx.drawImage(panelTex, sw - srcC, 0, srcC, srcC, x + w - dstC, y, dstC, dstC);

    ctx.drawImage(panelTex, 0, srcC, srcC, sMidH, x, y + dstC, dstC, dMidH);
    ctx.drawImage(panelTex, srcC, srcC, sMidW, sMidH, x + dstC, y + dstC, dMidW, dMidH);
    ctx.drawImage(panelTex, sw - srcC, srcC, srcC, sMidH, x + w - dstC, y + dstC, dstC, dMidH);

    ctx.drawImage(panelTex, 0, sh - srcC, srcC, srcC, x, y + h - dstC, dstC, dstC);
    ctx.drawImage(panelTex, srcC, sh - srcC, sMidW, srcC, x + dstC, y + h - dstC, dMidW, dstC);
    ctx.drawImage(panelTex, sw - srcC, sh - srcC, srcC, srcC, x + w - dstC, y + h - dstC, dstC, dstC);
  }

  private drawSettingsModal(ctx: CanvasRenderingContext2D, core: GameCore): void {
    const mx = Math.max(20, (this.vw - 380) / 2);
    const mw = this.vw - mx * 2;
    const mh = 354;
    const my = Math.max(this.vt + 20, Math.round((this.vh - mh) / 2));

    this.fillRoundRect(ctx, mx, my + 6, mw, mh, 18, 'rgba(74, 44, 17, 0.25)');
    this.drawNineSliceModalPanel(ctx, mx, my, mw, mh, 18, '#f4f9ff', '#93c5fd', 2.4);

    ctx.textAlign = 'center';
    ctx.font = `900 20px ${FONT_FAMILY}`;
    this.drawOutlinedText(ctx, `${core.t('gameSettings')}`, mx + mw / 2, my + 31, '#1e4e78', '#ffffff', 3);

    // Subtle hairline separator under header
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(mx + 22, my + 54);
    ctx.lineTo(mx + mw - 22, my + 54);
    ctx.stroke();

    const p = core.session.progress;
    const rows: {
      id: string;
      kind: 'sound' | 'motion';
      label: string;
      on: boolean;
      pos: number;
      onTap: () => void;
    }[] = [
      {
        id: 'settings-sound',
        kind: 'sound',
        label: core.t('sound'),
        on: !p.muted,
        pos: core.soundSwitchPos,
        onTap: () => core.toggleMuted(),
      },
      {
        id: 'settings-motion',
        kind: 'motion',
        label: core.t('motion'),
        on: p.reducedMotion,
        pos: core.motionSwitchPos,
        onTap: () => core.toggleReducedMotion(),
      },
    ];

    const rowX = mx + 18;
    const rowW = mw - 36;
    const rowH = 62;
    const rowGap = 14;
    const swW = 56;
    const swH = 30;

    rows.forEach((row, idx) => {
      const ry = my + 68 + idx * (rowH + rowGap);
      const midY = ry + rowH / 2;

      this.fillRoundRect(ctx, rowX, ry, rowW, rowH, 14, '#ffffff', row.on ? '#bbf7d0' : '#e2e8f0', 1.4);

      // Left subtle vector glyph matching each setting
      ctx.save();
      ctx.translate(rowX + 26, midY);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (row.kind === 'sound') {
        ctx.fillStyle = row.on ? '#10b981' : '#94a3b8';
        ctx.beginPath();
        ctx.moveTo(-6, -2.5);
        ctx.lineTo(-2.5, -2.5);
        ctx.lineTo(1.5, -6);
        ctx.lineTo(1.5, 6);
        ctx.lineTo(-2.5, 2.5);
        ctx.lineTo(-6, 2.5);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = row.on ? '#10b981' : '#94a3b8';
        ctx.lineWidth = 1.6;
        if (row.on) {
          ctx.beginPath();
          ctx.arc(3, 0, 3.8, -0.75, 0.75);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(3, 0, 6.6, -0.7, 0.7);
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.moveTo(4, -3);
          ctx.lineTo(8, 3);
          ctx.moveTo(8, -3);
          ctx.lineTo(4, 3);
          ctx.stroke();
        }
      } else {
        ctx.strokeStyle = row.on ? '#10b981' : '#60a5fa';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(0, 0, 6.5, -Math.PI * 0.85, Math.PI * 0.45);
        ctx.stroke();
        ctx.fillStyle = row.on ? '#10b981' : '#60a5fa';
        ctx.beginPath();
        ctx.arc(0, 0, 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Label vertically centered with generous breathing room
      ctx.textAlign = 'left';
      ctx.fillStyle = '#1e3a5f';
      ctx.font = `800 15px ${FONT_FAMILY}`;
      ctx.fillText(row.label, rowX + 54, midY + 1);

      // Right Toggle Switch
      const swX = rowX + rowW - 18 - swW;
      const swY = ry + (rowH - swH) / 2;

      this.drawToggleSwitch(ctx, swX, swY, swW, swH, row.pos, row.on);

      core.addRegion({
        id: row.id,
        x: rowX,
        y: ry,
        w: rowW,
        h: rowH,
        cursor: 'pointer',
        onTap: row.onTap,
      });
    });

    const fbY = my + 68 + rows.length * (rowH + rowGap);
    const fbH = 44;
    this.fillRoundRect(ctx, rowX, fbY, rowW, fbH, 12, '#fffbeb', '#fcd34d', 1.3);
    drawUiIcon(ctx, 'alert', rowX + 26, fbY + fbH / 2, 16);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#92400e';
    ctx.font = `800 13.5px ${FONT_FAMILY}`;
    ctx.fillText(core.t('settingsFeedbackLabel'), rowX + 54, fbY + fbH / 2 + 0.5, rowW - 86);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#b45309';
    ctx.font = `900 14px ${FONT_FAMILY}`;
    ctx.fillText('›', rowX + rowW - 18, fbY + fbH / 2 + 0.5);
    core.addRegion({
      id: 'settings-feedback',
      x: rowX,
      y: fbY,
      w: rowW,
      h: fbH,
      cursor: 'pointer',
      onTap: () => { void core.submitFeedback('settings'); },
    });

    this.drawModalCloseButton(ctx, core, 'settings-close', mx + mw / 2, my + mh - 56, 168, 42);
  }

  private drawHintAskModal(ctx: CanvasRenderingContext2D, core: GameCore): void {
    const mx = 22;
    const my = 174;
    const mw = 331;
    const canAd = core.canWatchRewarded();
    const canCoin = core.canBuyHintWithCoins();
    const mh = canAd && canCoin ? 344 : 304;
    this.fillRoundRect(ctx, mx, my + 6, mw, mh, 16, 'rgba(74, 44, 17, 0.25)');
    this.drawNineSliceModalPanel(ctx, mx, my, mw, mh, 16, '#f4f9ff', '#ffd564', 2.4);

    ctx.textAlign = 'center';
    ctx.font = `900 21px ${FONT_FAMILY}`;
    this.drawOutlinedText(ctx, `${core.t('hintAskTitle')}`, mx + mw / 2, my + 34, '#1e4e78', '#ffffff', 3);

    this.fillRoundRect(ctx, mx + (mw - 168) / 2, my + 56, 168, 24, 12, '#e0f2fe', '#7db4dd', 1.2);
    ctx.fillStyle = '#1e4e78';
    ctx.font = `800 11.5px ${FONT_FAMILY}`;
    ctx.fillText(core.t('hintAskQuota', { free: core.hintFreeLeft, max: core.hintFreeMax }), mx + mw / 2, my + 68.5, 154);

    ctx.fillStyle = '#5a7891';
    ctx.font = `700 12px ${FONT_FAMILY}`;
    this.drawWrappedText(
      ctx,
      core.t(canAd ? 'hintAskDesc' : 'hintAskDescNoAd', {
        ad: core.hintAdReward,
        count: HINT_COIN_COST,
      }),
      mx + mw / 2,
      my + 104,
      mw - 56,
      18,
      3,
    );

    const bw = 204;
    const bh = 48;
    const adY = my + 156;
    const coinY = canAd ? adY + 58 : adY;
    if (canAd) {
      const adX = mx + (mw - bw) / 2;
      this.fillRoundRect(ctx, adX, adY, bw, bh, 12, '#2d80c7', '#1a5284', 1.8);
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 13.5px ${FONT_FAMILY}`;
      ctx.fillText(core.t('hintAdBtn', { ad: core.hintAdReward }), adX + bw / 2, adY + bh / 2 + 1, bw - 16);
      core.addRegion({ id: 'hint-ask-ad', x: adX, y: adY, w: bw, h: bh, onTap: () => { void core.watchHintAd(); } });
    }
    if (canCoin) {
      const coinX = mx + (mw - bw) / 2;
      this.fillRoundRect(ctx, coinX, coinY, bw, bh, 12, '#ffd866', '#c58f23', 1.8);
      ctx.fillStyle = '#6c430d';
      ctx.font = `800 12.5px ${FONT_FAMILY}`;
      ctx.fillText(core.t('hintCoinBtn', { count: HINT_COIN_COST }), coinX + bw / 2, coinY + bh / 2 + 1, bw - 16);
      core.addRegion({ id: 'hint-ask-coin', x: coinX, y: coinY, w: bw, h: bh, onTap: () => core.buyHintWithCoins() });
    }

    this.drawModalCloseButton(ctx, core, 'hint-ask-close', mx + mw / 2, my + mh - 62, 175, 46);
  }

  private drawAtticCollectModal(ctx: CanvasRenderingContext2D, core: GameCore): void {
    const attic = core.getAtticSummary();
    const normalCoins = attic.vaultCoins;
    const normalShards = attic.vaultShards;
    const dblCoins = attic.vaultCoins * 2;
    const dblShards = attic.vaultShards * 2;
    const offlineHours = core.getAtticOfflineHours();
    const doubledHours = Math.round(offlineHours * 2 * 10) / 10;

    const formatYield = (coins: number, shards: number) => {
      const parts: string[] = [];
      if (coins > 0) parts.push(`+${coins} ${core.t('coins')}`);
      if (shards > 0) parts.push(`+${shards} 碎片`);
      return parts.join(' · ') || '+0';
    };

    const mx = 22;
    const my = 154;
    const mw = 331;
    const mh = 360;
    this.fillRoundRect(ctx, mx, my + 6, mw, mh, 16, '#284a6b');
    this.fillRoundRect(ctx, mx, my, mw, mh, 16, '#f4f9ff', '#ffd564', 2.4);

    ctx.textAlign = 'center';
    ctx.font = `900 20px ${FONT_FAMILY}`;
    this.drawOutlinedText(ctx, core.t('atticCollectTitle'), mx + mw / 2, my + 34, '#1e4e78', '#ffffff', 3);

    this.fillRoundRect(ctx, mx + (mw - 178) / 2, my + 54, 178, 22, 11, '#ecfdf5', '#34d399', 1.2);
    ctx.fillStyle = '#065f46';
    ctx.font = `800 11px ${FONT_FAMILY}`;
    ctx.fillText(
      core.t('atticDoubleQuota', { left: core.atticDoubleLeft(), max: core.atticDoubleMax() }),
      mx + mw / 2,
      my + 65.5,
      166,
    );

    // Time doubling highlight banner
    this.fillRoundRect(ctx, mx + 16, my + 84, mw - 32, 26, 13, '#eff6ff', '#60a5fa', 1.2);
    ctx.fillStyle = '#1d4ed8';
    ctx.font = `800 10.5px ${FONT_FAMILY}`;
    ctx.fillText(
      `⏱ 累计 ${offlineHours}h 产出 · 看视频折算 ${doubledHours}h 双倍入账！`,
      mx + mw / 2,
      my + 97.5,
      mw - 36,
    );

    const bw = 236;
    const dblY = my + 124;
    const dblH = 54;
    const dblX = mx + (mw - bw) / 2;
    this.fillRoundRect(ctx, dblX, dblY + 4, bw, dblH, 14, '#065f46');
    this.fillRoundRect(ctx, dblX, dblY, bw, dblH, 14, '#059669', '#6ee7b7', 2);
    drawUiIcon(ctx, 'play', dblX + 26, dblY + dblH / 2, 18);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.font = `900 14px ${FONT_FAMILY}`;
    ctx.fillText(core.t('atticCollectDoubleBtn'), dblX + bw / 2 + 8, dblY + 20, bw - 48);
    ctx.fillStyle = '#fef08a';
    ctx.font = `800 11px ${FONT_FAMILY}`;
    ctx.fillText(formatYield(dblCoins, dblShards), dblX + bw / 2 + 8, dblY + 38, bw - 48);
    core.addRegion({
      id: 'attic-collect-double-btn',
      x: dblX,
      y: dblY,
      w: bw,
      h: dblH + 4,
      onTap: () => { void core.confirmAtticCollectDouble(); },
    });

    const normY = dblY + 68;
    const normH = 42;
    this.fillRoundRect(ctx, dblX, normY, bw, normH, 12, '#fffbeb', '#eab308', 1.6);
    ctx.fillStyle = '#854d0e';
    ctx.font = `800 12px ${FONT_FAMILY}`;
    ctx.fillText(
      `${core.t('atticCollectNormalBtn')} (${formatYield(normalCoins, normalShards)})`,
      dblX + bw / 2,
      normY + normH / 2 + 1,
      bw - 20,
    );
    core.addRegion({
      id: 'attic-collect-normal-btn',
      x: dblX,
      y: normY,
      w: bw,
      h: normH,
      onTap: () => core.confirmAtticCollectNormal(),
    });

    this.drawModalCloseButton(ctx, core, 'attic-collect-close', mx + mw / 2, my + mh - 56, 170, 42);
  }

  private drawDailyRewardModal(ctx: CanvasRenderingContext2D, core: GameCore, timeMs: number): void {
    const mx = 22;
    const my = 152;
    const mw = 331;
    const mh = 364;
    this.fillRoundRect(ctx, mx, my + 6, mw, mh, 16, '#284a6b');
    this.fillRoundRect(ctx, mx, my, mw, mh, 16, '#f4f9ff', '#ffd564', 2.4);

    ctx.textAlign = 'center';
    ctx.font = `900 20px ${FONT_FAMILY}`;
    this.drawOutlinedText(ctx, core.t('dailyRewardTitle'), mx + mw / 2, my + 34, '#1e4e78', '#ffffff', 3);

    // Subtitle badge
    this.fillRoundRect(ctx, mx + (mw - 188) / 2, my + 54, 188, 22, 11, '#eff6ff', '#60a5fa', 1.2);
    ctx.fillStyle = '#1d4ed8';
    ctx.font = `800 10.5px ${FONT_FAMILY}`;
    ctx.fillText('⚡ 全城通电答谢 · 奖励翻倍', mx + mw / 2, my + 65.5, 176);

    // Reward display cards (Base vs Double)
    const cardY = my + 86;
    const cardW = (mw - 36 - 10) / 2;
    const cardH = 76;

    // Normal Reward Preview Box (Left)
    const normBoxX = mx + 18;
    this.fillRoundRect(ctx, normBoxX, cardY, cardW, cardH, 12, '#ffffff', '#cbd5e1', 1.3);
    ctx.fillStyle = '#64748b';
    ctx.font = `800 11px ${FONT_FAMILY}`;
    ctx.fillText('基础答谢 (100%)', normBoxX + cardW / 2, cardY + 18, cardW - 12);
    ctx.fillStyle = '#1e3a5f';
    ctx.font = `900 13px ${FONT_FAMILY}`;
    ctx.fillText('+20~35 电量', normBoxX + cardW / 2, cardY + 40, cardW - 12);
    ctx.fillStyle = '#0284c7';
    ctx.font = `800 12px ${FONT_FAMILY}`;
    ctx.fillText('+2 齿轮碎片', normBoxX + cardW / 2, cardY + 59, cardW - 12);

    // Doubled Reward Preview Box (Right with golden glowing highlight)
    const dblBoxX = normBoxX + cardW + 10;
    this.fillRoundRect(ctx, dblBoxX, cardY, cardW, cardH, 12, '#fefce8', '#eab308', 2);
    // Double badge tag
    this.fillRoundRect(ctx, dblBoxX + cardW - 46, cardY - 7, 44, 18, 9, '#ef4444', '#b91c1c', 1);
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 10px ${FONT_FAMILY}`;
    ctx.fillText('×2 加倍', dblBoxX + cardW - 24, cardY + 5, 38);

    ctx.fillStyle = '#b45309';
    ctx.font = `800 11px ${FONT_FAMILY}`;
    ctx.fillText('加倍答谢 (200%)', dblBoxX + cardW / 2 - 6, cardY + 18, cardW - 16);
    ctx.fillStyle = '#92400e';
    ctx.font = `900 14px ${FONT_FAMILY}`;
    ctx.fillText('+40~70 电量', dblBoxX + cardW / 2, cardY + 40, cardW - 12);
    ctx.fillStyle = '#0369a1';
    ctx.font = `900 13px ${FONT_FAMILY}`;
    ctx.fillText('+4 齿轮碎片', dblBoxX + cardW / 2, cardY + 59, cardW - 12);

    // Double CTA Button (Primary)
    const bw = 240;
    const dblY = my + 176;
    const dblH = 54;
    const dblX = mx + (mw - bw) / 2;
    this.fillRoundRect(ctx, dblX, dblY + 4, bw, dblH, 14, '#065f46');
    this.fillRoundRect(ctx, dblX, dblY, bw, dblH, 14, '#059669', '#6ee7b7', 2);
    drawUiIcon(ctx, 'play', dblX + 24, dblY + dblH / 2, 18);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.font = `900 14px ${FONT_FAMILY}`;
    ctx.fillText(core.t('dailyRewardDoubleBtn'), dblX + bw / 2 + 10, dblY + 22, bw - 50);
    ctx.fillStyle = '#fef08a';
    ctx.font = `800 11px ${FONT_FAMILY}`;
    ctx.fillText('全城答谢电量与碎片双倍全收！', dblX + bw / 2 + 10, dblY + 40, bw - 50);
    core.addRegion({
      id: 'daily-reward-double-btn',
      x: dblX,
      y: dblY,
      w: bw,
      h: dblH + 4,
      onTap: () => { void core.confirmDailyRewardDouble(); },
    });

    // Normal CTA Button (Secondary)
    const normY = dblY + 66;
    const normH = 40;
    this.fillRoundRect(ctx, dblX, normY, bw, normH, 12, '#fffbeb', '#eab308', 1.5);
    ctx.fillStyle = '#854d0e';
    ctx.font = `800 12px ${FONT_FAMILY}`;
    ctx.fillText(core.t('dailyRewardNormalBtn') + ' (+20~35 电量 · 2 碎片)', dblX + bw / 2, normY + normH / 2 + 1, bw - 20);
    core.addRegion({
      id: 'daily-reward-normal-btn',
      x: dblX,
      y: normY,
      w: bw,
      h: normH,
      onTap: () => core.confirmDailyRewardNormal(),
    });

    // Close button
    this.drawModalCloseButton(ctx, core, 'daily-reward-close', mx + mw / 2, my + mh - 56, 160, 40);
  }

  private drawDoubleBurstAnimation(ctx: CanvasRenderingContext2D, core: GameCore, timeMs: number): void {
    const ttl = core.doubleBurstTtl;
    const dur = core.doubleBurstDuration;
    const elapsed = Math.max(0, dur - ttl);
    const alpha = Math.min(1, ttl / 0.3);

    // Register full-screen tap-to-dismiss region
    core.addRegion({
      id: 'double-burst-dismiss',
      x: 0,
      y: 0,
      w: this.vw,
      h: this.vh,
      cursor: 'pointer',
      onTap: () => core.dismissDoubleBurst(),
    });

    ctx.save();

    // Dark backdrop overlay
    const bgAlpha = Math.min(0.82, (elapsed / 0.25) * 0.82) * alpha;
    ctx.fillStyle = `rgba(8, 20, 38, ${bgAlpha})`;
    ctx.fillRect(0, 0, this.vw, this.vh);

    const cx = this.vw / 2;
    const cy = this.vh / 2 - 35;

    // 1. Rotating Golden Light Rays
    const rayCount = 12;
    const rayAngleStep = (Math.PI * 2) / rayCount;
    const rayBaseRot = (timeMs * 0.0008) % (Math.PI * 2);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rayBaseRot);
    for (let i = 0; i < rayCount; i++) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      const a1 = i * rayAngleStep - 0.12;
      const a2 = i * rayAngleStep + 0.12;
      ctx.arc(0, 0, 220, a1, a2);
      ctx.closePath();
      ctx.fillStyle = i % 2 === 0 ? `rgba(253, 224, 71, ${0.12 * alpha})` : `rgba(245, 158, 11, ${0.07 * alpha})`;
      ctx.fill();
    }
    ctx.restore();

    // 2. High-speed Spinning Clock Dial (Time Warp / Acceleration feedback)
    const clockR = 48;
    ctx.save();
    ctx.translate(cx, cy);

    // Glowing outer halo
    const glowGrad = ctx.createRadialGradient(0, 0, clockR * 0.7, 0, 0, clockR * 1.5);
    glowGrad.addColorStop(0, `rgba(56, 189, 248, ${0.35 * alpha})`);
    glowGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = glowGrad;
    ctx.beginPath();
    ctx.arc(0, 0, clockR * 1.5, 0, Math.PI * 2);
    ctx.fill();

    // Clock Face plate
    ctx.fillStyle = '#0f2b48';
    ctx.beginPath();
    ctx.arc(0, 0, clockR, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3.5;
    ctx.stroke();

    // Subtle inner rim
    ctx.strokeStyle = 'rgba(254, 240, 138, 0.5)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, clockR - 6, 0, Math.PI * 2);
    ctx.stroke();

    // 12 Clock ticks
    for (let i = 0; i < 12; i++) {
      const ta = (i * Math.PI) / 6;
      const inner = i % 3 === 0 ? clockR - 12 : clockR - 8;
      const outer = clockR - 4;
      ctx.beginPath();
      ctx.moveTo(Math.sin(ta) * inner, -Math.cos(ta) * inner);
      ctx.lineTo(Math.sin(ta) * outer, -Math.cos(ta) * outer);
      ctx.strokeStyle = i % 3 === 0 ? '#fde047' : '#93c5fd';
      ctx.lineWidth = i % 3 === 0 ? 2.5 : 1.5;
      ctx.stroke();
    }

    // Sweeping time-warp speed trail
    const trailRot = (timeMs * 0.035) % (Math.PI * 2);
    ctx.beginPath();
    ctx.arc(0, 0, clockR - 10, trailRot - 1.2, trailRot);
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.45)';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.stroke();

    // Rapidly spinning Minute Hand
    const rotMin = (timeMs * 0.035) % (Math.PI * 2);
    ctx.save();
    ctx.rotate(rotMin);
    ctx.beginPath();
    ctx.moveTo(0, 6);
    ctx.lineTo(0, -(clockR - 12));
    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();

    // Rapidly spinning Hour Hand
    const rotHour = (timeMs * 0.01) % (Math.PI * 2);
    ctx.save();
    ctx.rotate(rotHour);
    ctx.beginPath();
    ctx.moveTo(0, 4);
    ctx.lineTo(0, -(clockR - 20));
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();

    // Center jewel pin
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(0, 0, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.restore();

    // 3. Multiplier Badge (Pulsing bounce: ⏱ 挂机时间加倍 ×2 / ⚡ 每日任务答谢加倍 ×2)
    const isAttic = core.doubleBurstKind === 'attic';
    const badgeText = isAttic ? core.t('timeDoubleAtticBadge') : core.t('timeDoubleDailyBadge');
    const badgeScale = Math.min(1.15, 0.8 + Math.sin(Math.min(Math.PI * 0.5, elapsed * 6)) * 0.35);
    ctx.save();
    ctx.translate(cx, cy - 80);
    ctx.scale(badgeScale, badgeScale);
    const badgeW = 200;
    const badgeH = 34;
    this.fillRoundRect(ctx, -badgeW / 2, -badgeH / 2 + 2, badgeW, badgeH, 17, '#b45309');
    this.fillRoundRect(ctx, -badgeW / 2, -badgeH / 2, badgeW, badgeH, 17, '#f59e0b', '#fef08a', 2);
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 14px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText(badgeText, 0, 5, badgeW - 16);
    ctx.restore();

    // 4. Header & Subtitle
    ctx.textAlign = 'center';
    ctx.font = `900 22px ${FONT_FAMILY}`;
    this.drawOutlinedText(ctx, core.t('timeDoubleTitle'), cx, cy + 76, '#1e3a5f', '#ffffff', 3);

    ctx.fillStyle = '#bae6fd';
    ctx.font = `800 12px ${FONT_FAMILY}`;
    const descText = isAttic ? core.t('timeDoubleAtticDesc') : core.t('timeDoubleDailyDesc');
    ctx.fillText(descText, cx, cy + 100, this.vw - 40);

    // 5. Doubled Reward Bubbles
    const coins = core.doubleBurstValues.coins;
    const shards = core.doubleBurstValues.shards;
    const hasShards = shards > 0;
    const bubbleY = cy + 120;

    if (hasShards) {
      const bW = 128;
      const bH = 38;
      // Coins Bubble (Left)
      const b1X = cx - bW - 8;
      this.fillRoundRect(ctx, b1X, bubbleY, bW, bH, 14, 'rgba(15, 43, 72, 0.92)', '#eab308', 2);
      drawUiIcon(ctx, 'bolt', b1X + 22, bubbleY + bH / 2, 16);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#fef08a';
      ctx.font = `900 14px ${FONT_FAMILY}`;
      ctx.fillText(`+${coins}`, b1X + 42, bubbleY + bH / 2 + 4.5, bW - 48);

      // Shards Bubble (Right)
      const b2X = cx + 8;
      this.fillRoundRect(ctx, b2X, bubbleY, bW, bH, 14, 'rgba(15, 43, 72, 0.92)', '#38bdf8', 2);
      this.drawShardBadgeIcon(ctx, b2X + 22, bubbleY + bH / 2, 18);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#7dd3fc';
      ctx.font = `900 14px ${FONT_FAMILY}`;
      ctx.fillText(`+${shards}`, b2X + 42, bubbleY + bH / 2 + 4.5, bW - 48);
    } else {
      const bW = 150;
      const bH = 40;
      const bX = cx - bW / 2;
      this.fillRoundRect(ctx, bX, bubbleY, bW, bH, 14, 'rgba(15, 43, 72, 0.92)', '#eab308', 2);
      drawUiIcon(ctx, 'bolt', bX + 28, bubbleY + bH / 2, 18);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#fef08a';
      ctx.font = `900 16px ${FONT_FAMILY}`;
      ctx.fillText(`+${coins}`, bX + 54, bubbleY + bH / 2 + 5.5, bW - 60);
    }

    // 6. Burst Particles (coins, shards, sparks, clocks)
    for (const p of core.doubleBurstParticles) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.globalAlpha = p.alpha * alpha;

      if (p.kind === 'coin') {
        ctx.fillStyle = '#fbbf24';
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#b45309';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.fillStyle = '#fff7ed';
        ctx.font = `900 8px ${FONT_FAMILY}`;
        ctx.textAlign = 'center';
        ctx.fillText('¢', 0, 3);
      } else if (p.kind === 'shard') {
        ctx.fillStyle = '#38bdf8';
        ctx.strokeStyle = '#0284c7';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        const s = p.size * 0.6;
        ctx.moveTo(-s, -s);
        ctx.lineTo(s, -s * 0.5);
        ctx.lineTo(s * 0.7, s);
        ctx.lineTo(-s * 0.7, s * 0.8);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (p.kind === 'spark') {
        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        const s = p.size * 0.7;
        ctx.moveTo(0, -s);
        ctx.lineTo(s * 0.3, -s * 0.3);
        ctx.lineTo(s, 0);
        ctx.lineTo(s * 0.3, s * 0.3);
        ctx.lineTo(0, s);
        ctx.lineTo(-s * 0.3, s * 0.3);
        ctx.lineTo(-s, 0);
        ctx.lineTo(-s * 0.3, -s * 0.3);
        ctx.closePath();
        ctx.fill();
      } else if (p.kind === 'clock') {
        ctx.fillStyle = '#0284c7';
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#bae6fd';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -p.size * 0.35);
        ctx.moveTo(0, 0);
        ctx.lineTo(p.size * 0.25, 0);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 7. Tap to continue footer
    const pulsePrompt = 0.65 + 0.35 * Math.sin(timeMs * 0.007);
    ctx.fillStyle = `rgba(255, 255, 255, ${pulsePrompt * alpha})`;
    ctx.textAlign = 'center';
    ctx.font = `800 12px ${FONT_FAMILY}`;
    ctx.fillText(core.t('tapToContinue'), cx, this.vh - 60);

    ctx.restore();
  }

  private drawUpgradeModal(ctx: CanvasRenderingContext2D, core: GameCore): void {
    const canReroll = core.canRerollRunUpgrade();
    const mx = 20;
    const my = canReroll ? 102 : 120;
    const mw = 335;
    const mh = canReroll ? 468 : 430;
    this.fillRoundRect(ctx, mx, my + 6, mw, mh, 18, '#284a6b');
    this.fillRoundRect(ctx, mx, my, mw, mh, 18, '#f4f9ff', '#fbbf24', 2.6);

    ctx.textAlign = 'center';
    ctx.font = `900 21px ${FONT_FAMILY}`;
    this.drawOutlinedText(ctx, core.t('upgradeTitle'), mx + mw / 2, my + 36, '#1e4e78', '#ffffff', 3);
    ctx.fillStyle = '#6b88a1';
    ctx.font = `700 11px ${FONT_FAMILY}`;
    ctx.fillText(core.t('upgradeSubtitle'), mx + mw / 2, my + 58, mw - 36);

    const choices = core.getRunUpgradeChoices();
    choices.forEach((choice, index) => {
      const cy = my + 78 + index * 108;
      this.fillRoundRect(ctx, mx + 18, cy, mw - 36, 94, 14, '#eaf4ff', '#9cc3e6', 1.5);
      this.fillRoundRect(ctx, mx + 30, cy + 14, 52, 52, 14, '#fff7d6', '#eab308', 1.6);
      drawUiIcon(ctx, choice.icon as UiIconName, mx + 56, cy + 40, 27);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#1e3a5f';
      ctx.font = `900 15px ${FONT_FAMILY}`;
      ctx.fillText(choice.title, mx + 94, cy + 34, mw - 130);
      ctx.fillStyle = '#5a7891';
      ctx.font = `700 11.5px ${FONT_FAMILY}`;
      ctx.fillText(choice.desc, mx + 94, cy + 56, mw - 130);
      this.fillRoundRect(ctx, mx + 94, cy + 66, mw - 130, 22, 11, '#2563eb', '#1e40af', 1.2);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.font = `900 10px ${FONT_FAMILY}`;
      ctx.fillText(core.t('upgradeChoose'), mx + 94 + (mw - 130) / 2, cy + 81, mw - 138);
      core.addRegion({
        id: `upgrade-${choice.id}`,
        x: mx + 18,
        y: cy,
        w: mw - 36,
        h: 94,
        onTap: () => core.chooseRunUpgrade(choice.id),
      });
    });

    if (canReroll) {
      const rw = 216;
      const rh = 38;
      const rx = mx + (mw - rw) / 2;
      const ry = my + mh - 52;
      this.fillRoundRect(ctx, rx, ry + 2, rw, rh, 12, '#1f5b8f');
      this.fillRoundRect(ctx, rx, ry, rw, rh, 12, '#2d80c7', '#1a5284', 1.6);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.font = `800 12.5px ${FONT_FAMILY}`;
      ctx.fillText(core.t('upgradeRerollAdBtn'), rx + rw / 2, ry + rh / 2 + 1, rw - 16);
      core.addRegion({
        id: 'upgrade-reroll',
        x: rx,
        y: ry,
        w: rw,
        h: rh,
        onTap: () => { void core.rerollRunUpgrades(); },
      });
    }
  }

  private drawDailyOrderModal(ctx: CanvasRenderingContext2D, core: GameCore, timeMs: number): void {
    const mw = Math.min(this.vw - 12, 460);
    const mx = Math.round((this.vw - mw) / 2);
    const my = this.vt;
    const mh = this.vh - my;
    const dailyCleared = core.getDailyClearedCount();
    const dailyAllDone = dailyCleared >= 3;
    const canOpenBox = dailyCleared >= 1 && core.session.canOpenDailyBox;
    const weekly = core.getWeeklyAttendanceState();
    const logView = core.getTownOrderLogView();

    // Full-screen top bar with breathing room
    const hdrH = 56;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, my, this.vw, hdrH);
    ctx.fillStyle = '#dbeafe';
    ctx.fillRect(0, my + hdrH - 1.5, this.vw, 1.5);

    ctx.textAlign = 'left';
    ctx.font = `900 20px ${FONT_FAMILY}`;
    this.drawOutlinedText(ctx, core.t('townOrdersTitle'), mx + 12, my + 21, '#1e4e78', '#ffffff', 3);
    ctx.fillStyle = '#5a7891';
    ctx.font = `700 10.5px ${FONT_FAMILY}`;
    ctx.fillText(core.t('townOrdersSubtitle'), mx + 12, my + 41);

    this.fillRoundRect(ctx, mx + mw - 132, my + 16, 120, 24, 12, '#fff7ed', '#f59e0b', 1.3);
    const streakTgTex = this.activeRes?.get('icon-telegram');
    if (streakTgTex) {
      this.drawAspectImage(ctx, streakTgTex, mx + mw - 118, my + 28, 15, 15, 128, 123);
    }
    ctx.textAlign = 'center';
    ctx.fillStyle = '#b45309';
    ctx.font = `800 10.5px ${FONT_FAMILY}`;
    ctx.fillText(core.t('weeklyStreakPill', { days: weekly.weeklyStreak }), mx + mw - 65, my + 28.5, 92);

    // Spacious full-screen 3-Tab Bar (Today + Weekly Attendance, Order Log, 60s Arena)
    const tabY = my + hdrH + 10;
    const tabH = 34;
    const tabContainerW = mw - 16;
    this.fillRoundRect(ctx, mx + 8, tabY, tabContainerW, tabH, 11, '#dcebf9', '#b6d2ee', 1.0);
    const ordersAttention = core.hasTownOrdersAttention();
    const dailyTabs: { id: 'today' | 'log' | 'arena'; label: string; badge?: boolean }[] = [
      { id: 'today', label: core.t('dailyTabToday'), badge: ordersAttention.todayIncomplete || ordersAttention.weekIncomplete },
      { id: 'log', label: core.t('dailyTabLog', { count: logView.summary.totalOrders }) },
      { id: 'arena', label: core.t('dailyTabArena') },
    ];
    const tabWidth = (tabContainerW - 14) / 3;
    dailyTabs.forEach((tab, idx) => {
      const tx = mx + 11 + idx * (tabWidth + 4);
      const active = core.dailySection === tab.id || (tab.id === 'today' && core.dailySection === 'week');
      if (active) {
        this.fillRoundRect(ctx, tx, tabY + 3, tabWidth, tabH - 6, 8.5, '#ffffff', '#60a5fa', 1.3);
      }
      ctx.textAlign = 'center';
      ctx.fillStyle = active ? '#1e4e78' : '#577796';
      ctx.font = `${active ? '900' : '700'} 11px ${FONT_FAMILY}`;
      ctx.fillText(tab.label, tx + tabWidth / 2, tabY + tabH / 2 + 0.5, tabWidth - 8);
      if (tab.badge) {
        ctx.fillStyle = '#ef4444';
        ctx.beginPath();
        ctx.arc(tx + tabWidth - 9, tabY + 9, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
      core.addRegion({
        id: `daily-tab-${tab.id}`,
        x: tx,
        y: tabY,
        w: tabWidth,
        h: tabH,
        cursor: 'pointer',
        onTap: () => core.setDailySection(tab.id),
      });
    });

    const bodyY = tabY + tabH + 10;
    const footerY = my + mh - 58;
    const footerTop = footerY - 10;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, footerTop, this.vw, this.vh - footerTop);
    ctx.fillStyle = '#dbeafe';
    ctx.fillRect(0, footerTop, this.vw, 1);

    if (core.dailySection === 'arena') {
      this.drawDailyArenaSection(ctx, core, mx, mw, bodyY, footerY, timeMs);
      this.drawDailyModalFooter(ctx, core, mx, mw, footerY);
      return;
    }

    if (core.dailySection === 'log') {
      this.drawDailyOrderLogBody(ctx, core, mx, bodyY, mw, footerY - 14 - bodyY, logView, timeMs);
      this.drawDailyModalFooter(ctx, core, mx, mw, footerY);
      return;
    }

    // Merged View: Section 1 (Today's 3 Telegrams + Supply Box / Tomorrow Forecast) + Section 2 (Weekly Attendance & Rewards)
    const availH = Math.max(220, footerTop - 6 - bodyY);
    const compact = availH < 515;
    const wkH = compact ? 174 : 192;
    const secGap = compact ? 8 : 10;
    const s1Budget = availH - wkH - secGap;
    const s1PadTop = compact ? 8 : 12;
    const s1PadBot = compact ? 8 : 10;
    const rowGap = compact ? 6 : 10;
    const boxGap = compact ? 7 : 10;
    const boxH = compact ? 58 : 68;
    const rowH = Math.max(
      46,
      Math.min(compact ? 56 : 68, Math.floor((s1Budget - s1PadTop - s1PadBot - 2 * rowGap - boxGap - boxH) / 3)),
    );
    const s1H = s1PadTop + 3 * rowH + 2 * rowGap + boxGap + boxH + s1PadBot;
    const totalContentH = s1H + secGap + wkH;
    core.dailyTodayMaxScrollY = Math.max(0, totalContentH - availH);
    core.dailyTodayScrollY = Math.max(0, Math.min(core.dailyTodayMaxScrollY, core.dailyTodayScrollY));

    const clipTop = bodyY - 2;
    const clipBot = footerTop - 2;
    const registerClippedRegion = (region: {
      id: string;
      x: number;
      y: number;
      w: number;
      h: number;
      onTap: () => void;
    }) => {
      const clampedTop = Math.max(clipTop, region.y);
      const clampedBot = Math.min(clipBot, region.y + region.h);
      if (clampedBot - clampedTop < 10) return;
      core.addRegion({
        ...region,
        y: clampedTop,
        h: clampedBot - clampedTop,
        cursor: 'pointer',
      });
    };

    ctx.save();
    ctx.beginPath();
    ctx.rect(mx, clipTop, mw, Math.max(40, clipBot - clipTop));
    ctx.clip();

    const s1Y = bodyY - core.dailyTodayScrollY;
    this.fillRoundRect(ctx, mx + 8, s1Y, mw - 16, s1H, 14, '#e8f3fe', '#9cc3e6', 1.4);

    const townRequests = core.getDailyTownRequests();
    for (let i = 0; i < 3; i++) {
      const req = townRequests[i];
      const ry = s1Y + s1PadTop + i * (rowH + rowGap);
      const done = i < dailyCleared;
      const isNext = i === dailyCleared && !dailyAllDone;
      this.fillRoundRect(
        ctx,
        mx + 16,
        ry,
        mw - 32,
        rowH,
        11,
        done ? '#ecfdf5' : isNext ? '#fffbeb' : '#ffffff',
        done ? '#34d399' : isNext ? '#f59e0b' : '#cbd5e1',
        done || isNext ? 1.5 : 1.1,
      );

      const avR = compact ? 13 : 14;
      ctx.fillStyle = done ? '#10b981' : isNext ? '#fef3c7' : '#e2e8f0';
      ctx.beginPath();
      ctx.arc(mx + 38, ry + rowH / 2, avR, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = done ? '#ffffff' : '#1e3a5f';
      ctx.textAlign = 'center';
      ctx.font = `900 ${done ? 12 : 13}px ${FONT_FAMILY}`;
      if (done) drawUiIcon(ctx, 'check', mx + 38, ry + rowH / 2, compact ? 13 : 14);
      else drawUiIcon(ctx, req.catEmoji as UiIconName, mx + 38, ry + rowH / 2, compact ? 15 : 16);

      ctx.textAlign = 'left';
      ctx.fillStyle = done ? '#065f46' : '#1e3a5f';
      ctx.font = `900 ${compact ? 11.5 : 12}px ${FONT_FAMILY}`;
      ctx.fillText(`[${core.districtName(req.district)}] ${req.resident} · ${req.title}`, mx + 58, ry + rowH * 0.35, mw - 148);
      ctx.fillStyle = '#5a7891';
      ctx.font = `700 ${compact ? 9.5 : 10}px ${FONT_FAMILY}`;
      ctx.fillText(req.telegram, mx + 58, ry + rowH * 0.69, mw - 148);

      const stReward = calculateDailyStageReward(i, 0);
      ctx.textAlign = 'right';
      ctx.fillStyle = done ? '#059669' : isNext ? '#d97706' : '#64748b';
      ctx.font = `800 10px ${FONT_FAMILY}`;
      ctx.fillText(core.t(done ? 'dailyStageDoneTag' : 'dailyStageTodoTag'), mx + mw - 26, ry + rowH * 0.35);
      ctx.fillStyle = done ? '#10b981' : '#b45309';
      ctx.font = `800 9.5px ${FONT_FAMILY}`;
      ctx.fillText(`+${stReward}${i === 2 ? ' +1' : ''}`, mx + mw - 26, ry + rowH * 0.69);
    }

    // Daily supply box + Start/Claim CTA row (or Tomorrow Forecast + Streak Hook when all 3 cleared & claimed)
    const boxRowY = s1Y + s1PadTop + 3 * rowH + 2 * rowGap + boxGap;
    if (!dailyAllDone || canOpenBox) {
      this.fillRoundRect(ctx, mx + 16, boxRowY, mw - 32, boxH, 12, '#fff7ed', '#f59e0b', 1.4);
      this.drawSupplyChestIcon(ctx, mx + 42, boxRowY + boxH / 2, canOpenBox, timeMs, 32);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#78350f';
      ctx.font = `900 ${compact ? 12 : 12.5}px ${FONT_FAMILY}`;
      ctx.fillText(core.t('dailySupplyBoxTitle'), mx + 68, boxRowY + Math.round(boxH * 0.35), mw - 196);
      ctx.fillStyle = '#92400e';
      ctx.font = `700 ${compact ? 9.5 : 10}px ${FONT_FAMILY}`;
      ctx.fillText(core.t('dailySupplyBoxDesc'), mx + 68, boxRowY + Math.round(boxH * 0.68), mw - 196);

      const ctaX = mx + mw - 134;
      const ctaW = 108;
      const ctaH = Math.min(40, boxH - 16);
      const ctaY = boxRowY + (boxH - ctaH) / 2;
      const ctaBg = canOpenBox ? '#eab308' : '#f59e0b';
      const ctaBorder = canOpenBox ? '#854d0e' : '#b45309';
      this.fillRoundRect(ctx, ctaX, ctaY, ctaW, ctaH, 11, ctaBg, ctaBorder, 1.6);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.font = `900 11px ${FONT_FAMILY}`;
      const ctaLabel = canOpenBox
        ? `${core.t('claimSupplyBox')}`
        : core.t('dailyStartBtn', { done: dailyCleared });
      ctx.fillText(ctaLabel, ctaX + ctaW / 2, ctaY + ctaH / 2 + 0.5, ctaW - 10);
      registerClippedRegion({
        id: 'daily-start-or-claim',
        x: ctaX,
        y: ctaY,
        w: ctaW,
        h: ctaH,
        onTap: canOpenBox ? () => core.requestDailyBoxReward() : () => core.startDailyPatrol(),
      });
    } else {
      const hook = core.getTomorrowRetentionHook();
      this.fillRoundRect(ctx, mx + 16, boxRowY, mw - 32, boxH, 12, '#ecfdf5', '#34d399', 1.4);
      const textX = mx + 28;
      const textMaxW = mw - 98;
      ctx.textAlign = 'left';
      ctx.fillStyle = '#059669';
      ctx.font = `800 9.5px ${FONT_FAMILY}`;
      ctx.fillText(core.t('tomorrowForecastTitle'), textX, boxRowY + Math.round(boxH * 0.23), textMaxW);
      ctx.fillStyle = '#1e3a5f';
      ctx.font = `900 ${compact ? 10.5 : 11}px ${FONT_FAMILY}`;
      ctx.fillText(hook.forecastLine, textX, boxRowY + Math.round(boxH * 0.52), textMaxW);
      ctx.fillStyle = '#b45309';
      ctx.font = `800 9.5px ${FONT_FAMILY}`;
      ctx.fillText(hook.milestoneText, textX, boxRowY + Math.round(boxH * 0.79), textMaxW);

      const checkX = mx + mw - 42;
      const checkCircleY = boxRowY + boxH / 2;
      const checkY = checkCircleY - 3;
      const checkR = compact ? 13 : 15;
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#10b981';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(checkX, checkCircleY, checkR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      drawUiIcon(ctx, 'check', checkX, checkY + 4.5, compact ? 14 : 16, { fill: '#10b981' });

      registerClippedRegion({
        id: 'daily-tomorrow-hook',
        x: mx + 16,
        y: boxRowY,
        w: mw - 32,
        h: boxH,
        onTap: () => {
          if (weekly.canClaim) {
            core.claimWeeklyAttendance();
          } else {
            core.play('select');
            core.showToast(hook.forecastLine);
          }
        },
      });
    }

    // Section 2: Weekly Attendance & Rewards Card directly below Today's telegrams
    const wkY = s1Y + s1H + secGap;
    this.drawDailyWeekSection(ctx, core, mx, mw, wkY, wkH, timeMs, registerClippedRegion);

    if (core.dailyTodayMaxScrollY > 0) {
      const sbX = mx + mw - 6;
      const trackH = clipBot - clipTop - 8;
      const sbH = Math.max(24, (trackH * availH) / totalContentH);
      const sbY = clipTop + 4 + (trackH - sbH) * (core.dailyTodayScrollY / core.dailyTodayMaxScrollY);
      this.fillRoundRect(ctx, sbX, sbY, 3, sbH, 1.5, 'rgba(100, 116, 139, 0.45)');
    }

    ctx.restore();

    this.drawDailyModalFooter(ctx, core, mx, mw, footerY);
    if (core.weeklyParticles.length > 0) {
      ctx.save();
      for (const wp of core.weeklyParticles) {
        const alpha = Math.max(0, Math.min(1, (wp.ttl / wp.maxTtl) * 1.4));
        ctx.globalAlpha = alpha;
        ctx.fillStyle = wp.color;
        ctx.beginPath();
        ctx.arc(wp.x, wp.y, wp.size * 0.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private drawDailyWeekSection(
    ctx: CanvasRenderingContext2D,
    core: GameCore,
    mx: number,
    mw: number,
    wkY: number,
    wkH: number,
    timeMs: number,
    registerRegion: (region: { id: string; x: number; y: number; w: number; h: number; onTap: () => void }) => void,
  ): void {
    const p = core.session.progress;
    const weekly = core.getWeeklyAttendanceState();
    const isCompact = wkH < 185;
    ctx.save();
    const sevenDayReady = weekly.weeklyStreak >= weekly.target;
    const burst = weekly.goldenBurstRatio;
    const goldPulse = p.reducedMotion ? 0.6 : 0.5 + 0.5 * Math.sin(timeMs * 0.006);

    if (sevenDayReady || burst > 0) {
      const auraAlpha = Math.min(0.65, (sevenDayReady ? 0.22 + 0.16 * goldPulse : 0) + burst * 0.45);
      const auraPad = 3 + burst * 5;
      this.fillRoundRect(
        ctx,
        mx + 12 - auraPad,
        wkY - auraPad,
        mw - 24 + auraPad * 2,
        wkH + auraPad * 2,
        14 + auraPad,
        `rgba(251, 191, 36, ${auraAlpha.toFixed(3)})`,
      );
    }

    this.fillRoundRect(
      ctx,
      mx + 12,
      wkY,
      mw - 24,
      wkH,
      12,
      sevenDayReady ? '#fffbeb' : '#fffdf5',
      sevenDayReady || burst > 0 ? '#fbbf24' : '#f59e0b',
      sevenDayReady || burst > 0 ? 2.4 : 2,
    );
    const hdrStripH = isCompact ? 25 : 28;
    this.fillRoundRect(ctx, mx + 14, wkY + 2, mw - 28, hdrStripH, 10, sevenDayReady ? '#fde68a' : '#fef3c7');

    // Diagonal golden sheen sweep across the card on 7-day unlock
    if ((sevenDayReady || burst > 0) && !p.reducedMotion) {
      ctx.save();
      this.roundRectPath(ctx, mx + 12, wkY, mw - 24, wkH, 12);
      ctx.clip();
      const sweepPos = ((timeMs * 0.00085) % 1.8) - 0.4;
      const sx = mx + 12 + sweepPos * (mw - 24);
      const sheen = ctx.createLinearGradient(sx - 44, wkY, sx + 44, wkY + wkH);
      const peak = (0.14 + burst * 0.28).toFixed(3);
      sheen.addColorStop(0, 'rgba(255, 255, 255, 0)');
      sheen.addColorStop(0.5, `rgba(254, 240, 138, ${peak})`);
      sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = sheen;
      ctx.fillRect(mx + 12, wkY, mw - 24, wkH);
      ctx.restore();
    }

    ctx.textAlign = 'left';
    ctx.fillStyle = '#92400e';
    ctx.font = `900 ${isCompact ? 12 : 12.5}px ${FONT_FAMILY}`;
    ctx.fillText(`${core.t('weeklyTitle')}`, mx + 22, wkY + (isCompact ? 14.5 : 16.5));

    this.fillRoundRect(
      ctx,
      mx + mw - 92,
      wkY + (isCompact ? 5 : 6),
      70,
      isCompact ? 18 : 20,
      9,
      sevenDayReady ? '#ea580c' : '#d97706',
      '#ffffff',
      1.2,
    );
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.font = `900 10px ${FONT_FAMILY}`;
    ctx.fillText(
      core.t('weeklyProgressCount', { done: weekly.weeklyStreak, max: weekly.target }),
      mx + mw - 57,
      wkY + (isCompact ? 14.5 : 16.5),
    );

    // Rare Cat Engineer Outfit Showcase Row
    const prevX = mx + 22;
    const prevY = wkY + (isCompact ? 31 : 35);
    const prevSize = isCompact ? 52 : 60;
    this.fillRoundRect(
      ctx,
      prevX,
      prevY,
      prevSize,
      prevSize,
      10,
      sevenDayReady ? '#172554' : '#0f2942',
      sevenDayReady || burst > 0 ? '#fde047' : '#fbbf24',
      sevenDayReady || burst > 0 ? 2.2 : 1.6,
    );
    if (sevenDayReady || burst > 0) {
      ctx.save();
      this.roundRectPath(ctx, prevX + 2, prevY + 2, prevSize - 4, prevSize - 4, 8);
      ctx.clip();
      const sCx = prevX + prevSize / 2;
      const sCy = prevY + prevSize / 2;
      const rot = p.reducedMotion ? 0 : timeMs * 0.0012;
      for (let r = 0; r < 8; r++) {
        const a = rot + (Math.PI * 2 * r) / 8;
        ctx.fillStyle = `rgba(253, 224, 71, ${(0.12 + 0.1 * goldPulse + burst * 0.16).toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(sCx, sCy);
        ctx.lineTo(sCx + Math.cos(a - 0.14) * 48, sCy + Math.sin(a - 0.14) * 48);
        ctx.lineTo(sCx + Math.cos(a + 0.14) * 48, sCy + Math.sin(a + 0.14) * 48);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
    this.drawCatSprite(ctx, 'celebrate', p.catAccessory, 'engineer', prevX, prevY - 1, prevSize, timeMs);
    if ((sevenDayReady || burst > 0) && !p.reducedMotion) {
      this.drawStarShape(ctx, prevX + 8, prevY + 10, 4 + burst * 1.8, 1.6, '#fef08a', '#d97706');
      this.drawStarShape(ctx, prevX + prevSize - 8, prevY + 12, 3.5 + burst * 1.8, 1.4, '#ffffff', '#f59e0b');
    }

    const wInfoX = prevX + prevSize + 10;
    const wInfoW = mw - (wInfoX - mx) - 20;
    this.fillRoundRect(ctx, wInfoX, prevY, 88, isCompact ? 15 : 16, 7.5, '#0284c7', '#bae6fd', 1);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.font = `800 8.5px ${FONT_FAMILY}`;
    ctx.fillText(`${core.t('weeklyExclusiveBadge', { days: weekly.target })}`, wInfoX + 44, prevY + (isCompact ? 8 : 8.5));

    ctx.textAlign = 'left';
    ctx.fillStyle = '#1e3a5f';
    ctx.font = `900 ${isCompact ? 11 : 11.5}px ${FONT_FAMILY}`;
    ctx.fillText(
      core.t('weeklyGrandLabel', { days: weekly.target, item: core.outfitName('engineer') }),
      wInfoX,
      prevY + (isCompact ? 22.5 : 27),
      wInfoW,
    );

    ctx.fillStyle = weekly.midClaimed ? '#059669' : '#b45309';
    ctx.font = `800 9.5px ${FONT_FAMILY}`;
    const midPrefix = weekly.midClaimed ? '已领 · ' : '';
    ctx.fillText(
      `${midPrefix}${core.t('weeklyMidMilestone', {
        power: ECONOMY_CONFIG.weights.coins.weeklyMidMilestonePower,
        shards: ECONOMY_CONFIG.weights.coins.weeklyMidMilestoneShards,
      })}`,
      wInfoX,
      prevY + (isCompact ? 35.5 : 42),
      wInfoW,
    );
    ctx.fillStyle = '#5a7891';
    ctx.font = `700 9.5px ${FONT_FAMILY}`;
    ctx.fillText(
      core.t('weeklyGrandGift', {
        days: weekly.target,
        power: ECONOMY_CONFIG.weights.coins.weeklyGrandPower,
        shards: ECONOMY_CONFIG.weights.coins.weeklyGrandShards,
      }),
      wInfoX,
      prevY + (isCompact ? 48 : 56),
      wInfoW,
    );

    // Segmented Gradient Progress Bar (with smooth growth animation)
    const barX = mx + 24;
    const barY = wkY + (isCompact ? 90 : 102);
    const barW = mw - 48;
    const barH = isCompact ? 14 : 16;
    const barRatio = weekly.displayRatio;
    const shownDays = weekly.isAnimating
      ? Math.min(weekly.target, Math.max(0, Math.round(barRatio * weekly.target)))
      : weekly.weeklyStreak;
    this.drawSmelterProgressBar(
      ctx,
      barX,
      barY,
      barW,
      barH,
      barRatio,
      `${shownDays}/${weekly.target}`,
      isCompact ? 8.5 : 9,
      timeMs,
      p.reducedMotion,
    );

    // Glowing surge tip while the progress bar smoothly grows
    if (weekly.isAnimating && barRatio > 0.02 && !p.reducedMotion) {
      const tipX = Math.min(barX + barW - 4, barX + barW * barRatio);
      const tipY = barY + barH / 2;
      const tipGlow = ctx.createRadialGradient(tipX, tipY, 2, tipX, tipY, 16);
      tipGlow.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
      tipGlow.addColorStop(0.45, 'rgba(253, 224, 71, 0.85)');
      tipGlow.addColorStop(1, 'rgba(245, 158, 11, 0)');
      ctx.fillStyle = tipGlow;
      ctx.beginPath();
      ctx.arc(tipX, tipY, 16, 0, Math.PI * 2);
      ctx.fill();
      this.drawStarShape(ctx, tipX, tipY - 11, 5, 2, '#fef08a', '#d97706');
    }

    // Day Checkpoints below/along bar (read-only status nodes, NEVER enter levels)
    for (let day = 1; day <= weekly.target; day++) {
      const ratio = (day - 0.5) / weekly.target;
      const nx = barX + barW * ratio;
      const ny = barY + barH + (isCompact ? 12.5 : 14);
      const barPassed = !weekly.isAnimating || barRatio >= (day - 0.18) / weekly.target;
      const reached = day <= weekly.weeklyStreak && barPassed;
      const isGrand = day === weekly.target;
      const isMid = day === weekly.midTarget;

      if (reached && day === weekly.weeklyStreak && (weekly.isAnimating || burst > 0 || sevenDayReady)) {
        const ringR = (isGrand ? 11.5 : 10) + (p.reducedMotion ? 1 : 2 * goldPulse);
        ctx.fillStyle = `rgba(251, 191, 36, ${(0.28 + burst * 0.35).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(nx, ny, ringR, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = reached ? (isGrand ? '#f59e0b' : '#10b981') : isGrand ? '#fef3c7' : isMid ? '#e0f2fe' : '#e2e8f0';
      ctx.strokeStyle = reached ? (isGrand ? '#b45309' : '#047857') : isGrand ? '#d97706' : isMid ? '#0284c7' : '#94a3b8';
      ctx.lineWidth = isGrand || isMid ? 1.8 : 1.2;
      ctx.beginPath();
      ctx.arc(nx, ny, isGrand ? 9.5 : 8.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = reached ? '#ffffff' : isGrand ? '#92400e' : '#334155';
      ctx.textAlign = 'center';
      if (reached) {
        drawUiIcon(ctx, 'check', nx, ny, 10);
      } else if (isGrand) {
        drawUiIcon(ctx, 'shirt', nx, ny, 11);
      } else if (isMid) {
        drawUiIcon(ctx, 'gift', nx, ny, 10);
      } else {
        ctx.font = `900 8.5px ${FONT_FAMILY}`;
        ctx.fillText(String(day), nx, ny + 0.5);
      }

      registerRegion({ id: `daily-week-day-${day}`, x: nx - 14, y: ny - 13, w: 28, h: 26, onTap: () => core.inspectWeeklyDay(day) });
    }

    // Weekly Claim Button / Guidance
    const wBtnX = mx + 24;
    const wBtnY = wkY + (isCompact ? 135 : 150);
    const wBtnW = mw - 48;
    const wBtnH = isCompact ? 32 : 34;
    if (weekly.canClaim) {
      this.drawSmelterForgeButton(
        ctx,
        wBtnX,
        wBtnY,
        wBtnW,
        wBtnH,
        16,
        true,
        `${core.t(weekly.outfitUnlocked ? 'weeklyClaimRepeatBtn' : 'weeklyClaimBtn')}`,
        11.5,
        timeMs,
        p.reducedMotion,
      );
      registerRegion({ id: 'daily-claim-weekly', x: wBtnX, y: wBtnY, w: wBtnW, h: wBtnH, onTap: () => core.claimWeeklyAttendance() });
    } else if (weekly.canMakeup) {
      const useAd = core.hasRewardedAds;
      const hasBlueFelt = this.drawFeltPillBg(ctx, 'btn-secondary-blue', wBtnX, wBtnY, wBtnW, wBtnH);
      if (!hasBlueFelt) {
        this.fillRoundRect(
          ctx,
          wBtnX,
          wBtnY,
          wBtnW,
          wBtnH,
          16,
          useAd ? '#0284c7' : '#e0f2fe',
          useAd ? '#0369a1' : '#0284c7',
          1.8,
        );
      }
      if (useAd) {
        drawUiIcon(ctx, 'play', wBtnX + 22, wBtnY + wBtnH / 2, 13);
      }
      ctx.fillStyle = hasBlueFelt ? '#133b5c' : useAd ? '#ffffff' : '#075985';
      ctx.textAlign = 'center';
      ctx.font = `900 11px ${FONT_FAMILY}`;
      ctx.fillText(
        `${core.t(useAd ? 'weeklyMakeupAdBtn' : 'weeklyMakeupBtn')}`,
        wBtnX + wBtnW / 2 + (useAd ? 6 : 0),
        wBtnY + wBtnH / 2 + 0.5,
        wBtnW - (useAd ? 38 : 16),
      );
      registerRegion({ id: 'daily-makeup', x: wBtnX, y: wBtnY, w: wBtnW, h: wBtnH, onTap: () => { void core.requestWeeklyMakeup(); } });
    } else if (weekly.rewardClaimed) {
      this.fillRoundRect(ctx, wBtnX, wBtnY, wBtnW, wBtnH, 16, '#d1fae5', '#10b981', 1.6);
      ctx.fillStyle = '#065f46';
      ctx.textAlign = 'center';
      ctx.font = `800 10.5px ${FONT_FAMILY}`;
      ctx.fillText(`${core.t('weeklyClaimedDone')}`, wBtnX + wBtnW / 2, wBtnY + wBtnH / 2 + 0.5, wBtnW - 16);
    } else {
      const hasGreyFelt = this.drawFeltPillBg(ctx, 'btn-disabled-grey', wBtnX, wBtnY, wBtnW, wBtnH);
      if (!hasGreyFelt) {
        this.fillRoundRect(ctx, wBtnX, wBtnY, wBtnW, wBtnH, 12, '#f1f5f9', '#cbd5e1', 1.2);
      }
      ctx.fillStyle = hasGreyFelt ? '#3f4752' : '#475569';
      ctx.textAlign = 'center';
      ctx.font = `700 9.5px ${FONT_FAMILY}`;
      ctx.fillText(core.t('weeklyStartHint'), wBtnX + wBtnW / 2, wBtnY + wBtnH / 2 + 0.5, wBtnW - 14);
    }

    ctx.restore();
  }

  private drawDailyArenaSection(
    ctx: CanvasRenderingContext2D,
    core: GameCore,
    mx: number,
    mw: number,
    y: number,
    footerY: number,
    timeMs: number,
  ): void {
    const info = core.getArenaDailyInfo();
    const cardX = mx + 12;
    const cardW = mw - 24;
    const entryH = 166;
    this.fillRoundRect(ctx, cardX, y, cardW, entryH, 14, '#eff6ff', '#3b82f6', 1.6);
    drawUiIcon(ctx, 'clock', cardX + 26, y + 28, 22);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#1e3a8a';
    ctx.font = `900 15.5px ${FONT_FAMILY}`;
    ctx.fillText(core.t('arenaEntryTitle'), cardX + 46, y + 24, cardW - 68);
    ctx.fillStyle = '#3b82f6';
    ctx.font = `700 10.5px ${FONT_FAMILY}`;
    ctx.fillText(core.t('arenaEntryOpen'), cardX + 46, y + 42, cardW - 68);

    this.fillRoundRect(ctx, cardX + 14, y + 56, cardW - 28, 46, 10, '#ffffff', '#bfdbfe', 1.2);
    ctx.textAlign = 'center';
    ctx.fillStyle = info.hasOfficialToday && info.bestSeconds !== null ? '#92400e' : '#64748b';
    ctx.font = `900 12.5px ${FONT_FAMILY}`;
    ctx.fillText(
      info.hasOfficialToday && info.bestSeconds !== null
        ? core.t('arenaEntryBest', {
            sec: info.bestSeconds.toFixed(1),
            moves: info.bestMoves ?? 0,
            par: info.bestPar ?? 1,
          })
        : core.t('leaderboardArenaEmpty'),
      cardX + cardW / 2,
      y + 70,
      cardW - 44,
    );
    const rewardLeft = Math.max(0, info.recordRewardsCap - info.recordRewardsUsed);
    const arenaRewardHint = !info.hasOfficialToday
      ? core.t('arenaEntryRewardsFirst', { first: info.firstWinPower, rec: info.recordBreakPower })
      : rewardLeft > 0
        ? core.t('arenaEntryRewardsPractice', { rec: info.recordBreakPower, left: rewardLeft, cap: info.recordRewardsCap })
        : core.t('arenaEntryRewardsMaxed');
    ctx.fillStyle = !info.hasOfficialToday || rewardLeft > 0 ? '#b45309' : '#64748b';
    ctx.font = `800 9.5px ${FONT_FAMILY}`;
    ctx.fillText(arenaRewardHint, cardX + cardW / 2, y + 90, cardW - 40);

    const hasArenaBlue = this.drawFeltPillBg(ctx, 'btn-secondary-blue', cardX + 14, y + 114, cardW - 28, 40);
    if (!hasArenaBlue) {
      this.fillRoundRect(ctx, cardX + 14, y + 114, cardW - 28, 40, 20, '#2563eb', '#1d4ed8', 1.4);
    }
    ctx.textAlign = 'center';
    ctx.font = `900 13px ${FONT_FAMILY}`;
    if (hasArenaBlue) {
      this.drawOutlinedText(
        ctx,
        core.t(info.hasOfficialToday ? 'arenaPracticeBtn' : 'arenaStartBtn'),
        cardX + cardW / 2,
        y + 134,
        '#133b5c',
        '#eef7fd',
        2.2,
      );
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.fillText(
        core.t(info.hasOfficialToday ? 'arenaPracticeBtn' : 'arenaStartBtn'),
        cardX + cardW / 2,
        y + 134,
      );
    }
    core.addRegion({
      id: 'daily-arena-start',
      x: cardX + 14,
      y: y + 112,
      w: cardW - 28,
      h: 44,
      cursor: 'pointer',
      onTap: () => core.startDailyArena(),
    });

    // Lower Panel: Current Challenge Top 3 Best Records & Side-by-Side Comparison
    const topPanelY = y + entryH + 10;
    const topPanelH = Math.max(206, footerY - 14 - topPanelY);
    this.fillRoundRect(ctx, cardX, topPanelY, cardW, topPanelH, 14, '#f8fafc', '#cbd5e1', 1.3);

    drawUiIcon(ctx, 'trophy', cardX + 22, topPanelY + 18, 16);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#1e3a5f';
    ctx.font = `900 12.5px ${FONT_FAMILY}`;
    ctx.fillText(core.t('arenaTop3Title'), cardX + 36, topPanelY + 18.5, cardW - 156);

    const seedLabel = core.t('arenaTop3SeedPar', { seed: info.seed, par: info.arenaPar });
    ctx.font = `800 9.5px ${FONT_FAMILY}`;
    const seedPillW = Math.min(134, ctx.measureText(seedLabel).width + 18);
    this.fillRoundRect(ctx, cardX + cardW - seedPillW - 10, topPanelY + 8, seedPillW, 20, 10, '#fff7ed', '#f59e0b', 1.0);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#b45309';
    ctx.fillText(seedLabel, cardX + cardW - seedPillW / 2 - 10, topPanelY + 18.5, seedPillW - 10);

    // Comparison Banner (Best #1 vs Official / Par)
    const bannerY = topPanelY + 34;
    const bannerH = 26;
    const top1 = info.topRecords[0] ?? null;
    this.fillRoundRect(
      ctx,
      cardX + 10,
      bannerY,
      cardW - 20,
      bannerH,
      8,
      top1 ? '#eef6ff' : '#f1f5f9',
      top1 ? '#93c5fd' : '#e2e8f0',
      1.0,
    );
    if (top1) {
      const leftSummary = `#1 ${top1.seconds.toFixed(1)}秒 · ${core.t('arenaTimeLeftUnit', { sec: Math.max(0, 60 - top1.seconds).toFixed(1) })}`;
      ctx.textAlign = 'left';
      ctx.fillStyle = '#1e40af';
      ctx.font = `800 10px ${FONT_FAMILY}`;
      ctx.fillText(leftSummary, cardX + 18, bannerY + 13.5, (cardW - 36) * 0.48);

      let rightComp = core.t('arenaBestTag');
      let rightColor = '#0369a1';
      if (info.hasOfficialToday && info.bestSeconds !== null) {
        const officialDelta = Math.round((info.bestSeconds - top1.seconds) * 10) / 10;
        if (officialDelta > 0.05) {
          rightComp = core.t('arenaVsOfficialFaster', { sec: officialDelta.toFixed(1) });
          rightColor = '#059669';
        } else {
          rightComp = core.t('arenaVsOfficialSame');
          rightColor = '#b45309';
        }
      }
      ctx.textAlign = 'right';
      ctx.fillStyle = rightColor;
      ctx.font = `800 10px ${FONT_FAMILY}`;
      ctx.fillText(rightComp, cardX + cardW - 18, bannerY + 13.5, (cardW - 36) * 0.5);
    } else {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#64748b';
      ctx.font = `700 10px ${FONT_FAMILY}`;
      ctx.fillText(core.t('arenaTop3Empty'), cardX + cardW / 2, bannerY + 13.5, cardW - 32);
    }

    // 3 Top Record Slots (#1 / #2 / #3)
    const rowsY = bannerY + bannerH + 8;
    const rowGap = 6;
    const rowH = Math.max(42, Math.min(62, Math.floor((topPanelY + topPanelH - 10 - rowsY - rowGap * 2) / 3)));
    const rankPalette = [
      { bg: '#fffbeb', border: '#fbbf24', badgeBg: '#f59e0b', badgeText: '#ffffff' },
      { bg: '#f8fafc', border: '#94a3b8', badgeBg: '#64748b', badgeText: '#ffffff' },
      { bg: '#fff7ed', border: '#fb923c', badgeBg: '#ea580c', badgeText: '#ffffff' },
    ];

    for (let i = 0; i < 3; i++) {
      const ry = rowsY + i * (rowH + rowGap);
      const rec = info.topRecords[i] ?? null;
      const pal = rankPalette[i]!;
      this.fillRoundRect(
        ctx,
        cardX + 10,
        ry,
        cardW - 20,
        rowH,
        10,
        rec ? pal.bg : '#f1f5f9',
        rec ? pal.border : '#cbd5e1',
        rec ? 1.4 : 1.0,
      );

      // Rank Medal Badge
      const badgeX = cardX + 28;
      const badgeY = ry + rowH / 2;
      ctx.fillStyle = rec ? pal.badgeBg : '#cbd5e1';
      ctx.beginPath();
      ctx.arc(badgeX, badgeY, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.fillStyle = rec ? pal.badgeText : '#475569';
      ctx.font = `900 11px ${FONT_FAMILY}`;
      ctx.fillText(String(i + 1), badgeX, badgeY + 0.5);

      if (rec) {
        // Time + Official/Practice tag
        ctx.textAlign = 'left';
        ctx.fillStyle = '#0f172a';
        ctx.font = `900 13px ${FONT_FAMILY}`;
        const secStr = `${rec.seconds.toFixed(1)} 秒`;
        ctx.fillText(secStr, cardX + 48, ry + rowH * 0.35);

        const tagX = cardX + 48 + Math.min(62, ctx.measureText(secStr).width + 8);
        const tagLabel = core.t(rec.official ? 'arenaTagOfficial' : 'arenaTagPractice');
        this.fillRoundRect(
          ctx,
          tagX,
          ry + rowH * 0.35 - 8,
          30,
          15,
          7.5,
          rec.official ? '#fef3c7' : '#dbeafe',
          rec.official ? '#f59e0b' : '#60a5fa',
          0.9,
        );
        ctx.textAlign = 'center';
        ctx.fillStyle = rec.official ? '#92400e' : '#1d4ed8';
        ctx.font = `800 8.5px ${FONT_FAMILY}`;
        ctx.fillText(tagLabel, tagX + 15, ry + rowH * 0.35);

        // Sub-line: Moves / Par + Time remaining
        ctx.textAlign = 'left';
        ctx.fillStyle = '#475569';
        ctx.font = `700 9.5px ${FONT_FAMILY}`;
        ctx.fillText(
          `${core.t('moves')} ${rec.moves}/${rec.par} · ${core.t('arenaTimeLeftUnit', { sec: Math.max(0, 60 - rec.seconds).toFixed(1) })}`,
          cardX + 48,
          ry + rowH * 0.72,
          (cardW - 76) * 0.54,
        );

        // Right comparison column
        let compTop = '';
        let compTopColor = '#059669';
        let compBot = '';
        let compBotColor = '#475569';
        if (i === 0 || !top1) {
          compTop = core.t('arenaBestTag');
          compTopColor = '#b45309';
          const parDiff = rec.moves - rec.par;
          if (parDiff === 0) {
            compBot = core.t('arenaMovesExact');
            compBotColor = '#059669';
          } else if (parDiff < 0) {
            compBot = core.t('arenaMovesUnder', { n: Math.abs(parDiff) });
            compBotColor = '#059669';
          } else {
            compBot = core.t('arenaMovesOver', { n: parDiff });
            compBotColor = '#64748b';
          }
        } else {
          const timeDelta = Math.round((rec.seconds - top1.seconds) * 10) / 10;
          if (timeDelta <= 0.05) {
            compTop = core.t('arenaVsRank1Tie');
            compTopColor = '#0284c7';
          } else {
            compTop = core.t('arenaVsRank1Slower', { sec: timeDelta.toFixed(1) });
            compTopColor = '#d97706';
          }
          const moveDelta = rec.moves - top1.moves;
          if (moveDelta === 0) {
            compBot = core.t('arenaMovesVs1Same');
            compBotColor = '#475569';
          } else if (moveDelta > 0) {
            compBot = core.t('arenaMovesVs1More', { n: moveDelta });
            compBotColor = '#64748b';
          } else {
            compBot = core.t('arenaMovesVs1Less', { n: Math.abs(moveDelta) });
            compBotColor = '#059669';
          }
        }

        ctx.textAlign = 'right';
        ctx.fillStyle = compTopColor;
        ctx.font = `900 10px ${FONT_FAMILY}`;
        ctx.fillText(compTop, cardX + cardW - 20, ry + rowH * 0.35, (cardW - 76) * 0.44);
        ctx.fillStyle = compBotColor;
        ctx.font = `800 9.5px ${FONT_FAMILY}`;
        ctx.fillText(compBot, cardX + cardW - 20, ry + rowH * 0.72, (cardW - 76) * 0.44);
      } else {
        ctx.textAlign = 'left';
        ctx.fillStyle = '#94a3b8';
        ctx.font = `800 11.5px ${FONT_FAMILY}`;
        ctx.fillText(core.t('arenaTop3SlotEmpty'), cardX + 48, ry + rowH / 2 + 0.5);

        ctx.textAlign = 'right';
        ctx.fillStyle = '#94a3b8';
        ctx.font = `700 9.5px ${FONT_FAMILY}`;
        ctx.fillText(core.t('arenaTop3SlotHint'), cardX + cardW - 20, ry + rowH / 2 + 0.5);
      }
    }
    void timeMs;
  }

  private drawDailyOrderLogBody(
    ctx: CanvasRenderingContext2D,
    core: GameCore,
    mx: number,
    bodyY: number,
    mw: number,
    bodyH: number,
    logView: ReturnType<GameCore['getTownOrderLogView']>,
    timeMs: number,
  ): void {
    const { summary, entries } = logView;
    const cardX = mx + 12;
    const cardW = mw - 24;

    // 1. Resident Power Archive Summary Card + 9-Resident Stamp Strip
    const sumH = 88;
    this.fillRoundRect(ctx, cardX, bodyY, cardW, sumH, 12, '#ffffff', '#93c5fd', 1.4);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#1e4e78';
    ctx.font = `900 12.5px ${FONT_FAMILY}`;
    ctx.fillText(`${core.t('dailyLogSummaryTitle')}`, cardX + 12, bodyY + 17);

    this.fillRoundRect(ctx, cardX + cardW - 102, bodyY + 7, 90, 20, 10, '#fef3c7', '#f59e0b', 1.1);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#b45309';
    ctx.font = `900 9.5px ${FONT_FAMILY}`;
    ctx.fillText(core.t('dailyLogOrdersTotal', { count: summary.totalOrders }), cardX + cardW - 57, bodyY + 17.5, 84);

    // Resident helper progress bar
    ctx.textAlign = 'left';
    ctx.fillStyle = '#475569';
    ctx.font = `700 9.5px ${FONT_FAMILY}`;
    ctx.fillText(
      core.t('dailyLogHelpedCount', { done: summary.uniqueResidents, total: summary.totalResidents }),
      cardX + 12,
      bodyY + 35,
    );
    const barW = 112;
    const barX = cardX + cardW - barW - 12;
    const ratio = summary.totalResidents > 0 ? summary.uniqueResidents / summary.totalResidents : 0;
    this.fillRoundRect(ctx, barX, bodyY + 32, barW, 6, 3, '#e2e8f0');
    if (ratio > 0) {
      this.fillRoundRect(ctx, barX, bodyY + 32, Math.max(6, barW * ratio), 6, 3, '#10b981');
    }

    // 9 Neighbor Resident Stamp Badges (tapping jumps directly to their Postcard Album card)
    const chipGap = 4;
    const chipW = (cardW - 24 - chipGap * (TOWN_REQUEST_POOL.length - 1)) / TOWN_REQUEST_POOL.length;
    const chipY = bodyY + 46;
    TOWN_REQUEST_POOL.forEach((req, idx) => {
      const cx = cardX + 12 + idx * (chipW + chipGap);
      const count = summary.countsByRequestId[req.id] ?? 0;
      const helped = count > 0;
      const isSelected = core.dailyLogSubTab === 'album' && core.selectedResidentId === req.id;
      ctx.save();
      if (!helped && !isSelected) ctx.globalAlpha = 0.55;
      this.fillRoundRect(
        ctx,
        cx,
        chipY,
        chipW,
        32,
        7,
        isSelected ? '#fef3c7' : helped ? '#ecfdf5' : '#f8fafc',
        isSelected ? '#f59e0b' : helped ? '#10b981' : '#cbd5e1',
        isSelected ? 1.8 : helped ? 1.3 : 1.0,
      );
      ctx.textAlign = 'center';
      ctx.font = `900 12px ${FONT_FAMILY}`;
      ctx.fillStyle = isSelected ? '#b45309' : helped ? '#065f46' : '#64748b';
      drawUiIcon(ctx, req.catEmoji as UiIconName, cx + chipW / 2, chipY + 12, 14);
      ctx.font = `800 8px ${FONT_FAMILY}`;
      ctx.fillStyle = isSelected ? '#b45309' : helped ? '#059669' : '#94a3b8';
      ctx.fillText(helped ? `×${count}` : '', cx + chipW / 2, chipY + 25);
      ctx.restore();

      core.addRegion({
        id: `daily-resident-stamp-${req.id}`,
        x: cx,
        y: chipY,
        w: chipW,
        h: 32,
        cursor: 'pointer',
        onTap: () => core.selectResidentPostcard(req.id),
      });
    });

    // Sub-tab switcher: 接单流水 vs 镇民图鉴
    const subY = bodyY + sumH + 6;
    const subH = 28;
    const subPillW = (cardW - 8) / 2;
    this.fillRoundRect(ctx, cardX, subY, cardW, subH, 10, '#dbeafe', '#93c5fd', 1.0);
    const subTabs: { id: 'history' | 'album'; label: string }[] = [
      { id: 'history', label: core.t('dailyLogSubHistory') },
      { id: 'album', label: `${core.t('dailyLogSubAlbum')} (${summary.uniqueResidents}/${summary.totalResidents})` },
    ];
    subTabs.forEach((st, idx) => {
      const sx = cardX + 3 + idx * (subPillW + 2);
      const active = core.dailyLogSubTab === st.id;
      if (active) {
        this.fillRoundRect(ctx, sx, subY + 2.5, subPillW, subH - 5, 8, '#ffffff', '#38bdf8', 1.3);
      }
      ctx.textAlign = 'center';
      ctx.fillStyle = active ? '#0369a1' : '#475569';
      ctx.font = `${active ? '900' : '700'} 10.5px ${FONT_FAMILY}`;
      ctx.fillText(st.label, sx + subPillW / 2, subY + subH / 2 + 0.5, subPillW - 10);
      core.addRegion({
        id: `daily-log-sub-${st.id}`,
        x: sx,
        y: subY,
        w: subPillW,
        h: subH,
        cursor: 'pointer',
        onTap: () => core.setDailyLogSubTab(st.id),
      });
    });

    // 2. Scrollable Panel (Order History or Resident Postcard Album)
    const listY = subY + subH + 6;
    const listH = Math.max(80, bodyY + bodyH - listY);
    this.fillRoundRect(ctx, cardX, listY, cardW, listH, 12, '#e8f3fe', '#9cc3e6', 1.4);

    if (core.dailyLogSubTab === 'album') {
      const reduced = core.session.progress.reducedMotion;
      ctx.save();
      ctx.beginPath();
      ctx.rect(cardX + 4, listY + 4, cardW - 8, listH - 8);
      ctx.clip();

      const rowW = cardW - 16;
      const banH = 26;
      const cardH = 126;
      const rowGap = 9;
      let cy = listY + 8 - core.dailyLogScrollY;

      this.fillRoundRect(ctx, cardX + 8, cy, rowW, banH, 8, '#fffbeb', '#fcd34d', 1.1);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#92400e';
      ctx.font = `800 9.5px ${FONT_FAMILY}`;
      ctx.fillText(
        core.t('residentAlbumBanner', { done: summary.uniqueResidents, total: summary.totalResidents }),
        cardX + cardW / 2,
        cy + banH / 2 + 0.5,
        rowW - 16,
      );
      cy += banH + 8;

      const sortedPool = core.selectedResidentId
        ? [
            ...TOWN_REQUEST_POOL.filter((entry) => entry.id === core.selectedResidentId),
            ...TOWN_REQUEST_POOL.filter((entry) => entry.id !== core.selectedResidentId),
          ]
        : TOWN_REQUEST_POOL;

      for (const req of sortedPool) {
        const count = summary.countsByRequestId[req.id] ?? 0;
        const helped = count > 0;
        const focused = core.selectedResidentId === req.id;
        const rx = cardX + 8;
        const bg = focused ? '#fffbeb' : helped ? '#ffffff' : '#f8fafc';
        const border = focused ? '#f59e0b' : helped ? '#60a5fa' : '#cbd5e1';
        this.fillRoundRect(ctx, rx, cy, rowW, cardH, 12, bg, border, focused ? 1.8 : 1.2);

        // Chibi Resident Portrait Box
        const avX = rx + 8;
        const avY = cy + 10;
        const avW = 54;
        const avH = 62;
        this.fillRoundRect(
          ctx,
          avX,
          avY,
          avW,
          avH,
          10,
          helped ? '#ecfdf5' : '#e2e8f0',
          helped ? '#34d399' : '#cbd5e1',
          1.1,
        );
        ctx.save();
        if (!helped) ctx.globalAlpha = 0.42;
        this.drawResidentCatSprite(ctx, avX + avW / 2, avY + avH - 8, 34, req.id, timeMs, helped, reduced);
        ctx.restore();
        if (!helped) {
          this.drawLockBadgeIcon(ctx, avX + avW - 11, avY + 11, 12);
        }

        // Resident District + Name + Help Count Badge
        const textX = avX + avW + 10;
        const badgeW = 72;
        const textMaxW = rx + rowW - badgeW - 14 - textX;

        this.fillRoundRect(
          ctx,
          rx + rowW - badgeW - 8,
          cy + 10,
          badgeW,
          19,
          9.5,
          helped ? '#dcfce7' : '#e2e8f0',
          helped ? '#22c55e' : '#94a3b8',
          1.0,
        );
        ctx.textAlign = 'center';
        ctx.fillStyle = helped ? '#166534' : '#475569';
        ctx.font = `900 8.5px ${FONT_FAMILY}`;
        ctx.fillText(
          helped ? core.t('residentAlbumHelpedCount', { count }) : core.t('residentAlbumLockedTag'),
          rx + rowW - badgeW / 2 - 8,
          cy + 20,
          badgeW - 8,
        );

        ctx.textAlign = 'left';
        ctx.fillStyle = '#1e3a5f';
        ctx.font = `900 11.5px ${FONT_FAMILY}`;
        ctx.fillText(`[${core.districtName(req.district)}] ${req.resident}`, textX, cy + 19, textMaxW);

        ctx.fillStyle = '#475569';
        ctx.font = `700 9.5px ${FONT_FAMILY}`;
        ctx.fillText(req.title, textX, cy + 34, textMaxW + 40);

        // Emergency Telegram Quote
        ctx.fillStyle = '#64748b';
        ctx.font = `700 8.5px ${FONT_FAMILY}`;
        this.drawWrappedText(
          ctx,
          core.t('residentAlbumTelegram', { text: req.telegram }),
          textX,
          cy + 49,
          rx + rowW - 12 - textX,
          12,
          2,
        );

        // Postcard Thank-You Box
        const repY = cy + 78;
        const repH = 40;
        this.fillRoundRect(
          ctx,
          rx + 8,
          repY,
          rowW - 16,
          repH,
          8,
          helped ? '#ecfdf5' : '#f1f5f9',
          helped ? '#6ee7b7' : '#cbd5e1',
          1.0,
        );
        ctx.textAlign = 'left';
        ctx.fillStyle = helped ? '#065f46' : '#64748b';
        ctx.font = `700 8.8px ${FONT_FAMILY}`;
        const replyLine = helped
          ? core.t('residentAlbumReply', { text: req.thankYou })
          : core.t('residentAlbumLockedReply');
        this.drawWrappedText(ctx, replyLine, rx + 14, repY + 13, rowW - 28, 12.5, 2);

        core.addRegion({
          id: `resident-album-card-${req.id}`,
          x: rx,
          y: cy,
          w: rowW,
          h: cardH,
          clipY: listY + 4,
          clipH: listH - 8,
          cursor: 'pointer',
          onTap: () => {
            core.selectResidentPostcard(req.id);
            core.showToast(helped ? `${req.resident}：${req.thankYou}` : core.t('residentAlbumLockedReply'));
          },
        });

        cy += cardH + rowGap;
      }

      // Campaign Milestone Commemorative Stamps section
      const unlockedList = core.getUnlockedCampaignMilestones();
      const msHeaderH = 26;
      const msCardH = 74;
      this.fillRoundRect(ctx, cardX + 8, cy, rowW, msHeaderH, 8, '#eff6ff', '#93c5fd', 1.1);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#1d4ed8';
      ctx.font = `900 9.5px ${FONT_FAMILY}`;
      ctx.fillText(
        `战役里程碑明信片 (${unlockedList.length}/${CAMPAIGN_MILESTONES.length}) · 通关指定关卡自动收集`,
        cardX + cardW / 2,
        cy + msHeaderH / 2 + 0.5,
        rowW - 14,
      );
      cy += msHeaderH + 8;

      const clearedCampaign = core.session.progress.stars.filter((s) => s > 0).length;
      for (const ms of CAMPAIGN_MILESTONES) {
        const unlockedMs = clearedCampaign >= ms.targetLevels;
        const rx = cardX + 8;
        this.fillRoundRect(
          ctx,
          rx,
          cy,
          rowW,
          msCardH,
          10,
          unlockedMs ? '#fffbeb' : '#f8fafc',
          unlockedMs ? '#f59e0b' : '#cbd5e1',
          unlockedMs ? 1.4 : 1.0,
        );
        const avX = rx + 8;
        const avY = cy + 9;
        this.fillRoundRect(
          ctx,
          avX,
          avY,
          46,
          56,
          8,
          unlockedMs ? '#fef3c7' : '#e2e8f0',
          unlockedMs ? '#fbbf24' : '#cbd5e1',
          1.0,
        );
        ctx.save();
        if (!unlockedMs) ctx.globalAlpha = 0.4;
        this.drawResidentCatSprite(ctx, avX + 23, avY + 48, 30, ms.residentId, timeMs, unlockedMs, reduced);
        ctx.restore();
        if (!unlockedMs) {
          this.drawLockBadgeIcon(ctx, avX + 36, avY + 11, 11);
        }

        const tx = avX + 56;
        const pillW = 62;
        this.fillRoundRect(
          ctx,
          rx + rowW - pillW - 8,
          cy + 9,
          pillW,
          18,
          9,
          unlockedMs ? '#dcfce7' : '#e2e8f0',
          unlockedMs ? '#22c55e' : '#94a3b8',
          1.0,
        );
        ctx.textAlign = 'center';
        ctx.fillStyle = unlockedMs ? '#166534' : '#475569';
        ctx.font = `900 8.5px ${FONT_FAMILY}`;
        ctx.fillText(unlockedMs ? '已收藏' : `L${ms.targetLevels}解锁`, rx + rowW - pillW / 2 - 8, cy + 18, pillW - 8);

        ctx.textAlign = 'left';
        ctx.fillStyle = unlockedMs ? '#78350f' : '#475569';
        ctx.font = `900 11px ${FONT_FAMILY}`;
        ctx.fillText(`L${ms.targetLevels} · ${ms.cardTitle}`, tx, cy + 18, rowW - 140);

        ctx.fillStyle = unlockedMs ? '#92400e' : '#64748b';
        ctx.font = `700 8.8px ${FONT_FAMILY}`;
        this.drawWrappedText(
          ctx,
          unlockedMs ? `${ms.residentName}：${ms.quote}` : `通关第 ${ms.targetLevels} 关「${ms.title}」即可收到 ${ms.residentName} 寄来的纪念明信片！`,
          tx,
          cy + 36,
          rowW - 74,
          12,
          2,
        );

        core.addRegion({
          id: `milestone-album-card-${ms.id}`,
          x: rx,
          y: cy,
          w: rowW,
          h: msCardH,
          clipY: listY + 4,
          clipH: listH - 8,
          cursor: 'pointer',
          onTap: () => {
            if (unlockedMs) {
              core.openSpecificMilestoneModal(ms);
            } else {
              core.showToast(`通关第 ${ms.targetLevels} 关即可解锁「${ms.cardTitle}」喵！`);
            }
          },
        });

        cy += msCardH + 8;
      }

      const totalAlbumH = 8 + banH + 8 + sortedPool.length * (cardH + rowGap) + msHeaderH + 8 + CAMPAIGN_MILESTONES.length * (msCardH + 8);
      core.dailyLogMaxScrollY = Math.max(0, totalAlbumH - listH + 4);
      ctx.restore();

      if (core.dailyLogMaxScrollY > 0) {
        const sbX = cardX + cardW - 6;
        const sbH = Math.max(20, (listH * listH) / (listH + core.dailyLogMaxScrollY));
        const sbY = listY + 4 + (listH - 8 - sbH) * (core.dailyLogScrollY / core.dailyLogMaxScrollY);
        this.fillRoundRect(ctx, sbX, sbY, 3, sbH, 1.5, 'rgba(100, 116, 139, 0.45)');
      }
      return;
    }

    if (entries.length === 0) {
      core.dailyLogMaxScrollY = 0;
      const emptyCardH = 166;
      const ey = listY + Math.max(10, (listH - emptyCardH) / 2);
      this.fillRoundRect(ctx, cardX + 10, ey, cardW - 20, emptyCardH, 14, '#ffffff', '#bfdbfe', 1.3);
      ctx.textAlign = 'center';
      ctx.font = `900 28px ${FONT_FAMILY}`;
      drawUiIcon(ctx, 'book', cardX + cardW / 2, ey + 26, 20);

      ctx.fillStyle = '#1e3a5f';
      ctx.font = `900 13px ${FONT_FAMILY}`;
      ctx.fillText(core.t('dailyLogEmptyTitle'), cardX + cardW / 2, ey + 50);

      // Narrative explanation
      ctx.fillStyle = '#64748b';
      ctx.font = `700 10px ${FONT_FAMILY}`;
      this.drawWrappedText(ctx, core.t('dailyLogEmptyDesc'), cardX + cardW / 2, ey + 68, cardW - 48, 15, 2);

      // Progress bar preview
      const pvwW = Math.min(200, cardW - 60);
      const pvwX = cardX + (cardW - pvwW) / 2;
      const pvwY = ey + 94;
      this.fillRoundRect(ctx, pvwX, pvwY, pvwW, 12, 6, '#e2e8f0');
      ctx.fillStyle = '#94a3b8';
      ctx.font = `800 7.5px ${FONT_FAMILY}`;
      ctx.fillText('0/3 今日电报待接单', pvwX + pvwW / 2, pvwY + 6);

      // Reward preview
      ctx.fillStyle = '#b45309';
      ctx.font = `800 9px ${FONT_FAMILY}`;
      ctx.fillText('奖励预告： +50~150 电量 ·  零件碎片', cardX + cardW / 2, ey + 118);

      const goW = 144;
      const goH = 30;
      const goX = cardX + (cardW - goW) / 2;
      const goY = ey + emptyCardH - 36;
      this.fillRoundRect(ctx, goX, goY, goW, goH, 15, '#f59e0b', '#b45309', 1.3);
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 11px ${FONT_FAMILY}`;
      ctx.fillText(core.t('dailyLogGoToday'), goX + goW / 2, goY + goH / 2 + 0.5);
      core.addRegion({
        id: 'daily-log-go-today',
        x: goX,
        y: goY,
        w: goW,
        h: goH,
        cursor: 'pointer',
        onTap: () => core.setDailyOrderTab('today'),
      });
      return;
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(cardX + 4, listY + 4, cardW - 8, listH - 8);
    ctx.clip();

    const rowW = cardW - 16;
    const rowH = 92;
    const rowGap = 8;
    let cy = listY + 8 - core.dailyLogScrollY;

    const weatherIcon = (weather: string) => {
      if (weather === 'rain') return '️';
      if (weather === 'snow') return '️';
      if (weather === 'night') return '';
      return '️';
    };

    for (const item of entries) {
      const { entry, request } = item;
      const rx = cardX + 8;

      // 1. Elevated Card Base with subtle left accent strip
      this.fillRoundRect(ctx, rx, cy, rowW, rowH, 12, '#ffffff', '#bfdbfe', 1.3);
      this.fillRoundRect(ctx, rx, cy + 4, 3.5, rowH - 8, 1.75, '#3b82f6');

      // 2. Top Header Row: Resident Avatar + Title + Weather/Date + Rewards
      const avX = rx + 18;
      const avY = cy + 18;
      ctx.fillStyle = '#ecfdf5';
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(avX, avY, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.font = `900 13px ${FONT_FAMILY}`;
      ctx.fillStyle = '#065f46';
      if (request) drawUiIcon(ctx, request.catEmoji as UiIconName, avX, avY + 4.5, 20);

      // Reward badges on top right (Power + optional Shards)
      let rCursor = rx + rowW - 8;
      if (entry.shards > 0) {
        const sW = 46;
        rCursor -= sW;
        this.fillRoundRect(ctx, rCursor, cy + 8, sW, 18, 9, '#e0f2fe', '#38bdf8', 1.0);
        ctx.textAlign = 'center';
        ctx.fillStyle = '#0369a1';
        ctx.font = `900 8.5px ${FONT_FAMILY}`;
        ctx.fillText(`+${entry.shards}`, rCursor + sW / 2, cy + 17.5);
        rCursor -= 4;
      }
      const pW = 54;
      rCursor -= pW;
      this.fillRoundRect(ctx, rCursor, cy + 8, pW, 18, 9, '#fffbeb', '#f59e0b', 1.0);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#b45309';
      ctx.font = `900 8.5px ${FONT_FAMILY}`;
      ctx.fillText(`+${entry.power}`, rCursor + pW / 2, cy + 17.5);

      // Resident Name & Order Title (clipped so never overlaps reward chips)
      const textMaxW = rCursor - (rx + 36) - 6;
      ctx.textAlign = 'left';
      ctx.fillStyle = '#1e3a5f';
      ctx.font = `900 11px ${FONT_FAMILY}`;
      const titleStr = request
        ? `[${core.districtName(request.district)}] ${request.resident} · ${request.title}`
        : entry.requestId;
      ctx.fillText(titleStr, rx + 36, cy + 14, textMaxW);

      // Date + Weather Tag
      ctx.fillStyle = '#64748b';
      ctx.font = `700 8.5px ${FONT_FAMILY}`;
      ctx.fillText(
        `${weatherIcon(entry.weather)} ${core.t('dailyLogStageBadge', { day: entry.day, stage: entry.stage + 1 })}`,
        rx + 36,
        cy + 26,
        textMaxW,
      );

      // 3. Middle Narrative Story Box (speech bubble container)
      const narrY = cy + 34;
      const narrH = 24;
      this.fillRoundRect(ctx, rx + 8, narrY, rowW - 16, narrH, 6, '#f8fafc', '#e2e8f0', 0.9);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#0f766e';
      ctx.font = `700 9px ${FONT_FAMILY}`;
      const narrativeQuote = request?.thankYou || request?.telegram || '“感谢橘师傅，供电恢复啦！”';
      ctx.fillText(`${narrativeQuote}`, rx + 14, narrY + 12.5, rowW - 28);

      // 4. Bottom Row: Dedicated Electrification Progress Bar + Done Badge
      const botY = cy + 64;
      const statW = 74;
      const statX = rx + rowW - statW - 8;
      const barX = rx + 8;
      const barW = statX - barX - 8;
      const barH = 12;

      // Progress bar track & full electrification green fill
      this.fillRoundRect(ctx, barX, botY + 2, barW, barH, barH / 2, '#e2e8f0');
      this.fillRoundRect(ctx, barX, botY + 2, barW, barH, barH / 2, '#10b981');
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffffff';
      ctx.font = `850 7.5px ${FONT_FAMILY}`;
      ctx.fillText(' 供电恢复 100% · 线路贯通', barX + barW / 2, botY + 8);

      // Completion status badge
      this.fillRoundRect(ctx, statX, botY, statW, 17, 8.5, '#ecfdf5', '#10b981', 1.0);
      ctx.fillStyle = '#065f46';
      ctx.font = `900 8.5px ${FONT_FAMILY}`;
      ctx.fillText(' 已竣工', statX + statW / 2, botY + 9);

      cy += rowH + rowGap;
    }

    const totalListH = 8 + entries.length * (rowH + rowGap);
    core.dailyLogMaxScrollY = Math.max(0, totalListH - listH + 4);
    ctx.restore();

    if (core.dailyLogMaxScrollY > 0) {
      const sbX = cardX + cardW - 6;
      const sbH = Math.max(20, (listH * listH) / (listH + core.dailyLogMaxScrollY));
      const sbY = listY + 4 + (listH - 8 - sbH) * (core.dailyLogScrollY / core.dailyLogMaxScrollY);
      this.fillRoundRect(ctx, sbX, sbY, 3, sbH, 1.5, 'rgba(100, 116, 139, 0.45)');
    }
  }

  private drawDailyModalFooter(
    ctx: CanvasRenderingContext2D,
    core: GameCore,
    mx: number,
    mw: number,
    footerY: number,
  ): void {
    this.drawModalCloseButton(ctx, core, 'daily-ok', mx + mw / 2, footerY, 184, 46);
  }



  private drawWorkshopModal(ctx: CanvasRenderingContext2D, core: GameCore, res: ResourceManager, timeMs: number): void {
    const mw = Math.min(this.vw - 12, 460);
    const mx = Math.round((this.vw - mw) / 2);
    const my = this.vt;
    const mh = this.vh - my;

    // 1. Full-screen Top Bar + Currency Pills
    const topHdrH = 52;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, my, this.vw, topHdrH);
    ctx.fillStyle = '#dbeafe';
    ctx.fillRect(0, my + topHdrH - 1.5, this.vw, 1.5);

    ctx.textAlign = 'left';
    ctx.font = `900 18.5px ${FONT_FAMILY}`;
    this.drawOutlinedText(ctx, `${core.t('workshop')}`, mx + 12, my + 26, '#1e4e78', '#ffffff', 2.8);

    const meta = core.getMetaSummary();
    const badges: { icon: UiIconName; label: string; bg: string; border: string; fg: string }[] = [
      { icon: 'star', label: `${meta.stars}`, bg: '#fef9c3', border: '#eab308', fg: '#854d0e' },
      { icon: 'bolt', label: `${meta.coins}`, bg: '#fffbeb', border: '#f59e0b', fg: '#b45309' },
      { icon: 'shard', label: `${meta.gearShards}`, bg: '#e0f2fe', border: '#38bdf8', fg: '#0369a1' },
    ];
    let bxCursor = mx + mw - 10;
    ctx.font = `800 10px ${FONT_FAMILY}`;
    for (let i = badges.length - 1; i >= 0; i--) {
      const b = badges[i];
      const bw = Math.max(56, Math.ceil(ctx.measureText(b.label).width) + 32);
      bxCursor -= bw;
      this.fillRoundRect(ctx, bxCursor, my + 14, bw, 23, 11.5, b.bg, b.border, 1.1);
      if (b.icon === 'shard') {
        this.drawShardBadgeIcon(ctx, bxCursor + 12, my + 25.5, 12);
      } else {
        drawUiIcon(ctx, b.icon, bxCursor + 12, my + 25.5, 12);
      }
      ctx.textAlign = 'left';
      ctx.fillStyle = b.fg;
      ctx.fillText(b.label, bxCursor + 21, my + 25.5);
      bxCursor -= 5;
    }

    // 2. Primary 5-Tab Bar with comfortable vertical spacing
    const tabs: { id: 'house' | 'gear' | 'poses' | 'bulbs' | 'tools'; label: string }[] = [
      { id: 'house', label: core.t('tabHouse') },
      { id: 'gear', label: core.t('tabCatGear') },
      { id: 'poses', label: core.t('tabCatPoses') },
      { id: 'bulbs', label: core.t('tabBulbs') },
      { id: 'tools', label: core.t('tabTools') },
    ];
    const gap = 5;
    const tw = (mw - 20 - gap * (tabs.length - 1)) / tabs.length;
    tabs.forEach((tab, i) => {
      const tx = mx + 10 + i * (tw + gap);
      const ty = my + topHdrH + 8;
      const active = core.workshopTab === tab.id;
      const isCatTab = tab.id === 'house' || tab.id === 'gear' || tab.id === 'poses';
      this.fillRoundRect(
        ctx, tx, ty, tw, 32, 9.5,
        active ? (isCatTab ? '#ffd564' : '#7dd3fc') : '#e6f0fa',
        active ? (isCatTab ? '#c59429' : '#0284c7') : '#bfd7ee',
        active ? 1.6 : 1.1,
      );
      ctx.fillStyle = active ? (isCatTab ? '#6e4810' : '#0c4a6e') : '#38628a';
      ctx.font = `800 11.5px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(tab.label, tx + tw / 2, ty + 16.5);
      core.addRegion({
        id: `ws-tab-${tab.id}`,
        x: tx,
        y: ty,
        w: tw,
        h: 32,
        cursor: 'pointer',
        onTap: () => {
          core.play('select');
          core.workshopTab = tab.id;
          core.workshopScrollY = 0;
        },
      });
    });

    const closeBtnH = 42;
    const closeBtnW = 176;
    const closeBtnY = my + mh - 54;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, closeBtnY - 10, this.vw, this.vh - (closeBtnY - 10));
    ctx.fillStyle = '#dbeafe';
    ctx.fillRect(0, closeBtnY - 10, this.vw, 1);

    const p = core.session.progress;
    let bodyY = my + topHdrH + 48;

    // 3. Pinned Status Strip + 3-Sub-Tab Switcher for House ("发电") Tab
    if (core.workshopTab === 'house') {
      const attic = core.getAtticSummary();
      const cityPct = core.getCityElectrificationPct();
      const hasCollectible = attic.vaultCoins > 0 || attic.vaultShards > 0;

      const stripY = bodyY;
      const subY = stripY + 48;

      this.fillRoundRect(ctx, mx + 10, stripY, mw - 20, 42, 10, '#ffffff', '#dbeafe', 1.2);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#b45309';
      ctx.font = `900 10.5px ${FONT_FAMILY}`;
      ctx.fillText(`${core.t('cityElectrification', { pct: cityPct })}`, mx + 18, stripY + 14.5);

      const pbW = 86;
      const pbH = 6;
      const pbX = mx + 18;
      const pbY = stripY + 25;
      this.fillRoundRect(ctx, pbX, pbY, pbW, pbH, 3, '#e2e8f0');
      this.fillRoundRect(ctx, pbX, pbY, Math.max(pbH, pbW * (cityPct / 100)), pbH, 3, '#f59e0b');

      const canDoubleModal = hasCollectible && core.canWatchAtticDouble();
      ctx.fillStyle = '#475569';
      ctx.font = `700 9px ${FONT_FAMILY}`;
      ctx.fillText(
        `+${attic.rates.coinsPerHour}/时${attic.rates.shardsPerHour > 0 ? ` · +${attic.rates.shardsPerHour}/时` : ''}`,
        pbX + pbW + 8,
        stripY + 28.5,
        mw - (canDoubleModal ? 250 : 216),
      );

      if (canDoubleModal) {
        const bx1 = mx + mw - 134;
        const bx2 = mx + mw - 82;
        const by = stripY + 7;
        this.fillRoundRect(ctx, bx1, by, 48, 28, 14, '#f59e0b', '#b45309', 1.3);
        ctx.textAlign = 'center';
        ctx.fillStyle = '#ffffff';
        ctx.font = `900 10px ${FONT_FAMILY}`;
        ctx.fillText(core.t('atticCollectShortBtn'), bx1 + 24, by + 14.5, 42);
        core.addRegion({ id: 'house-collect-modal', x: bx1 - 1, y: by - 2, w: 50, h: 32, cursor: 'pointer', onTap: () => core.collectHouseOutput() });

        this.fillRoundRect(ctx, bx2, by, 66, 28, 14, '#059669', '#065f46', 1.3);
        drawUiIcon(ctx, 'play', bx2 + 13, by + 14, 10);
        ctx.textAlign = 'left';
        ctx.fillStyle = '#ffffff';
        ctx.font = `900 9.5px ${FONT_FAMILY}`;
        ctx.fillText(core.t('atticDoubleBadge'), bx2 + 22, by + 14.5, 40);
        core.addRegion({ id: 'house-collect-double', x: bx2 - 1, y: by - 2, w: 68, h: 32, cursor: 'pointer', onTap: () => { void core.collectHouseOutputDouble(); } });
      } else if (hasCollectible) {
        const bx = mx + mw - 104;
        const by = stripY + 7;
        this.fillRoundRect(ctx, bx, by, 86, 28, 14, '#f59e0b', '#b45309', 1.3);
        ctx.textAlign = 'center';
        ctx.fillStyle = '#ffffff';
        ctx.font = `900 10px ${FONT_FAMILY}`;
        const lbl = attic.vaultShards > 0
          ? `+${attic.vaultCoins} +${attic.vaultShards}`
          : core.t('atticCollect', { coins: attic.vaultCoins });
        ctx.fillText(lbl, bx + 43, by + 14.5, 78);
        core.addRegion({ id: 'house-collect-modal', x: bx - 2, y: by - 2, w: 90, h: 32, cursor: 'pointer', onTap: () => core.collectHouseOutput() });
      } else {
        ctx.textAlign = 'right';
        ctx.fillStyle = '#64748b';
        ctx.font = `700 9px ${FONT_FAMILY}`;
        ctx.fillText(`${attic.dailyCoins}/${attic.coinsCap}`, mx + mw - 18, stripY + 21.5);
      }

      const subTabs: { id: 'station' | 'tech' | 'upgrade'; icon: UiIconName; label: string }[] = [
        { id: 'station', icon: 'home', label: core.t('wsSubStation') },
        { id: 'tech', icon: 'sparkle', label: core.t('wsSubTech') },
        { id: 'upgrade', icon: 'bolt', label: core.t('wsSubUpgrade') },
      ];
      const subW = (mw - 20 - 10) / 3;
      this.fillRoundRect(ctx, mx + 10, subY, mw - 20, 30, 10, '#e2eef8');
      subTabs.forEach((st, idx) => {
        const sx = mx + 12 + idx * (subW + 3);
        const active = core.houseSubTab === st.id;
        if (active) {
          this.fillRoundRect(ctx, sx, subY + 2, subW, 26, 8, '#ffffff', '#93c5fd', 1.1);
        }
        ctx.textAlign = 'center';
        ctx.fillStyle = active ? '#1e4e78' : '#577796';
        ctx.font = `${active ? '900' : '700'} 10.5px ${FONT_FAMILY}`;
        drawUiIcon(ctx, st.icon, sx + 16, subY + 15, 12);
        ctx.textAlign = 'left';
        ctx.fillText(st.label, sx + 25, subY + 15.5, subW - 30);
        core.addRegion({
          id: `ws-sub-${st.id}`,
          x: sx,
          y: subY,
          w: subW,
          h: 30,
          cursor: 'pointer',
          onTap: () => core.setHouseSubTab(st.id),
        });
      });

      bodyY = subY + 38;
    }

    const bodyH = closeBtnY - 14 - bodyY;
    ctx.save();
    ctx.beginPath();
    ctx.rect(mx + 6, bodyY, mw - 12, bodyH);
    ctx.clip();

    let totalH = 0;

    if (core.workshopTab === 'house') {
      const attic = core.getAtticSummary();
      const icons: Record<string, UiIconName> = {
        post: 'yarn', lamp: 'lamp', feeder: 'bowl', cushion: 'bed', pinwheel: 'pinwheel', shelf: 'fish',
      };
      const nameKeys: Record<string, Parameters<typeof core.t>[0]> = {
        post: 'housePost', lamp: 'houseLamp', feeder: 'houseFeeder',
        cushion: 'houseCushion', pinwheel: 'housePinwheel', shelf: 'houseShelf',
      };

      if (core.houseSubTab === 'station') {
        const cardW = 156;
        const cardH = 112;
        const gapX = 11;
        const gapY = 10;
        const startX = mx + (mw - (cardW * 2 + gapX)) / 2;
        const startY = bodyY + 4 - core.workshopScrollY;

        HOUSE_ITEMS.forEach((item, index) => {
          const col = index % 2;
          const row = Math.floor(index / 2);
          const x = startX + col * (cardW + gapX);
          const y = startY + row * (cardH + gapY);
          const owned = p.house.includes(item.id);
          const isCore = item.coreOrder !== undefined;
          const isNextCore = !isCore || attic.nextItem?.id === item.id;
          const lockedOrder = isCore && !owned && !isNextCore;
          const affordable = meta.coins >= item.cost;

          const cardGlow = core.getHouseNodeGlowAlpha(item.id);
          if (cardGlow > 0) {
            ctx.save();
            ctx.globalAlpha = cardGlow * 0.72;
            this.fillRoundRect(ctx, x - 3, y - 3, cardW + 6, cardH + 6, 15, 'rgba(253, 224, 71, 0.22)', '#fbbf24', 2.4);
            ctx.restore();
          }

          this.fillRoundRect(
            ctx, x, y, cardW, cardH, 12,
            owned ? '#fffbeb' : isNextCore && isCore ? '#ffffff' : '#f8fafc',
            cardGlow > 0 ? '#f59e0b' : owned ? '#f59e0b' : isNextCore && isCore ? '#fbbf24' : '#cbd5e1',
            owned || (isNextCore && isCore) || cardGlow > 0 ? 1.6 : 1.1,
          );

          if (item.coreOrder !== undefined) {
            this.fillRoundRect(ctx, x + 7, y + 7, 22, 16, 8, owned ? '#eab308' : isNextCore ? '#2563eb' : '#94a3b8');
            ctx.textAlign = 'center';
            ctx.fillStyle = '#ffffff';
            ctx.font = `900 9px ${FONT_FAMILY}`;
            ctx.fillText(`#${item.coreOrder}`, x + 18, y + 15.5);
          }

          ctx.textAlign = 'center';
          ctx.font = `900 18px ${FONT_FAMILY}`;
          ctx.fillStyle = '#24435f';
          drawUiIcon(ctx, icons[item.id] ?? 'chair', x + cardW / 2, y + 18, 20);

          ctx.font = `800 11.5px ${FONT_FAMILY}`;
          ctx.fillStyle = '#1e3a5f';
          ctx.fillText(core.t(nameKeys[item.id]), x + cardW / 2, y + 36, cardW - 14);

          const yieldText = item.shardsPerHour > 0
            ? core.t('houseYieldBoth', { coins: item.coinsPerHour, shards: item.shardsPerHour })
            : core.t('houseYieldCoins', { coins: item.coinsPerHour });
          ctx.font = `700 8.8px ${FONT_FAMILY}`;
          ctx.fillStyle = '#5c7c99';
          ctx.fillText(yieldText, x + cardW / 2, y + 50, cardW - 12);

          // Concise Tech Perk Badge
          this.fillRoundRect(
            ctx, x + 10, y + 58, cardW - 20, 17, 6,
            owned ? '#d1fae5' : '#f1f5f9',
            owned ? '#10b981' : '#e2e8f0',
            0.9,
          );
          ctx.font = `800 8.5px ${FONT_FAMILY}`;
          ctx.fillStyle = owned ? '#065f46' : '#475569';
          ctx.fillText(`${core.t(core.getTownBlessingKey(item.id))}`, x + cardW / 2, y + 67, cardW - 26);

          if (owned) {
            this.fillRoundRect(ctx, x + 14, y + 81, cardW - 28, 23, 11.5, '#fef08a', '#d97706', 1.2);
            ctx.font = `900 10px ${FONT_FAMILY}`;
            ctx.fillStyle = '#92400e';
            ctx.fillText(core.t('houseOwnedInteractive', { owned: core.t('houseOwned') }), x + cardW / 2, y + 92.5);
          } else if (lockedOrder) {
            const hasGreyOrder = this.drawFeltPillBg(ctx, 'btn-disabled-grey', x + 12, y + 81, cardW - 24, 23);
            if (!hasGreyOrder) {
              this.fillRoundRect(ctx, x + 12, y + 81, cardW - 24, 23, 11.5, '#e2e8f0', '#cbd5e1', 1.1);
            }
            ctx.font = `800 9.5px ${FONT_FAMILY}`;
            ctx.fillStyle = hasGreyOrder ? '#454c57' : '#64748b';
            ctx.fillText(core.t('houseLightFirst', { n: (item.coreOrder ?? 2) - 1, cost: item.cost }), x + cardW / 2, y + 92.5);
          } else {
            const hasGreyCost = !affordable && this.drawFeltPillBg(ctx, 'btn-disabled-grey', x + 12, y + 81, cardW - 24, 23);
            if (!hasGreyCost) {
              this.fillRoundRect(ctx, x + 12, y + 81, cardW - 24, 23, 11.5, affordable ? '#f7b32b' : '#dbe6ef', affordable ? '#b26a06' : '#a9bed0', 1.2);
            }
            ctx.font = `900 10.5px ${FONT_FAMILY}`;
            ctx.fillStyle = affordable ? '#5c3200' : hasGreyCost ? '#454c57' : '#7e93a6';
            ctx.fillText(`${item.cost} 电量 · ${core.t('houseBuy')}`, x + cardW / 2, y + 92.5);
          }
          core.addRegion({ id: `house-buy-${item.id}`, x, y, w: cardW, h: cardH, clipY: bodyY, clipH: bodyH, cursor: 'pointer', onTap: () => core.buyHouseItem(item.id, { x: x + cardW / 2, y: y + cardH / 2 }) });
        });

        totalH = 4 + Math.ceil(HOUSE_ITEMS.length / 2) * (cardH + gapY) + 4;
      } else if (core.houseSubTab === 'tech') {
        totalH = this.drawCatTechTreeDiagram(
          ctx,
          core,
          timeMs,
          mx + 14,
          bodyY + 4 - core.workshopScrollY,
          mw - 28,
          bodyY,
          bodyH,
        );
      } else {
        // Sub-Tab 3: Grid Upgrade (House Expansion & Cat House Prestige)
        let cy = bodyY + 6 - core.workshopScrollY;
        const cardX = mx + 14;
        const cardW = mw - 28;

        // Card 1: House Expansion
        const exLevel = core.session.houseExpansionLevel;
        const exMax = HOUSE_EXPANSION.maxLevel;
        const exCost = core.session.houseExpansionCost;
        const exH = 108;
        const exGlow = core.getHouseNodeGlowAlpha('expansion');
        if (exGlow > 0) {
          ctx.save();
          ctx.globalAlpha = exGlow * 0.72;
          this.fillRoundRect(ctx, cardX - 3, cy - 3, cardW + 6, exH + 6, 16, 'rgba(56, 189, 248, 0.2)', '#38bdf8', 2.4);
          ctx.restore();
        }
        this.fillRoundRect(ctx, cardX, cy, cardW, exH, 14, '#ffffff', exGlow > 0 ? '#0284c7' : '#93c5fd', 1.5);
        ctx.textAlign = 'left';
        ctx.fillStyle = '#1e4e78';
        ctx.font = `900 14px ${FONT_FAMILY}`;
        ctx.fillText(`${core.t('houseExpansionTitle')}`, cardX + 14, cy + 22);
        ctx.textAlign = 'right';
        ctx.fillStyle = '#0284c7';
        ctx.font = `800 11.5px ${FONT_FAMILY}`;
        ctx.fillText(core.t('houseExpansionLevel', { level: exLevel, max: exMax }), cardX + cardW - 14, cy + 22);

        // 6 Level Pips
        const pipGap = 5;
        const pipW = (cardW - 28 - pipGap * (exMax - 1)) / exMax;
        for (let i = 0; i < exMax; i++) {
          this.fillRoundRect(ctx, cardX + 14 + i * (pipW + pipGap), cy + 36, pipW, 8, 4, i < exLevel ? '#38bdf8' : '#e2e8f0');
        }

        ctx.textAlign = 'left';
        ctx.fillStyle = '#475569';
        ctx.font = `700 10.5px ${FONT_FAMILY}`;
        ctx.fillText(`${core.t('houseExpansionDesc')} · 当前 +${exLevel * 10}%`, cardX + 14, cy + 63, cardW - 140);

        const exBtnW = 108;
        const exBtnX = cardX + cardW - exBtnW - 14;
        const exBtnY = cy + 66;
        if (exCost === null) {
          this.fillRoundRect(ctx, exBtnX, exBtnY, exBtnW, 30, 15, '#d1fae5', '#10b981', 1.3);
          ctx.textAlign = 'center';
          ctx.fillStyle = '#047857';
          ctx.font = `900 11px ${FONT_FAMILY}`;
          ctx.fillText(core.t('houseExpansionMax'), exBtnX + exBtnW / 2, exBtnY + 15.5);
        } else {
          const affordable = core.session.progress.coins >= exCost;
          const hasGreyEx = !affordable && this.drawFeltPillBg(ctx, 'btn-disabled-grey', exBtnX, exBtnY, exBtnW, 30);
          if (!hasGreyEx) {
            this.fillRoundRect(ctx, exBtnX, exBtnY, exBtnW, 30, 15, affordable ? '#f7b32b' : '#dbe6ef', affordable ? '#b26a06' : '#a9bed0', 1.3);
          }
          ctx.textAlign = 'center';
          ctx.fillStyle = affordable ? '#5c3200' : hasGreyEx ? '#454c57' : '#7e93a6';
          ctx.font = `900 10.5px ${FONT_FAMILY}`;
          ctx.fillText(core.t('houseExpansionBuy', { cost: exCost }), exBtnX + exBtnW / 2, exBtnY + 15.5, exBtnW - 10);
          core.addRegion({ id: 'house-expansion', x: exBtnX - 2, y: exBtnY - 2, w: exBtnW + 4, h: 34, clipY: bodyY, clipH: bodyH, cursor: 'pointer', onTap: () => core.buyHouseExpansion({ x: exBtnX + exBtnW / 2, y: exBtnY + 15 }) });
        }

        cy += exH + 12;

        // Card 2: Cat House Prestige
        const prLevel = core.session.prestigeLevel;
        const prMax = PRESTIGE.maxLevel;
        const prCost = core.session.prestigeCost;
        const prH = 108;
        const prGlow = core.getHouseNodeGlowAlpha('prestige');
        if (prGlow > 0) {
          ctx.save();
          ctx.globalAlpha = prGlow * 0.72;
          this.fillRoundRect(ctx, cardX - 3, cy - 3, cardW + 6, prH + 6, 16, 'rgba(167, 139, 250, 0.24)', '#a78bfa', 2.4);
          ctx.restore();
        }
        this.fillRoundRect(ctx, cardX, cy, cardW, prH, 14, '#faf5ff', prGlow > 0 ? '#7c3aed' : '#c4b5fd', 1.5);
        ctx.textAlign = 'left';
        ctx.fillStyle = '#4c1d95';
        ctx.font = `900 14px ${FONT_FAMILY}`;
        ctx.fillText(`${core.t('prestigeTitle')}`, cardX + 14, cy + 22);
        ctx.textAlign = 'right';
        ctx.fillStyle = '#7c3aed';
        ctx.font = `800 11.5px ${FONT_FAMILY}`;
        ctx.fillText(core.t('prestigeLevel', { level: prLevel, max: prMax }), cardX + cardW - 14, cy + 22);

        const prPipW = (cardW - 28 - pipGap * (prMax - 1)) / prMax;
        for (let i = 0; i < prMax; i++) {
          this.fillRoundRect(ctx, cardX + 14 + i * (prPipW + pipGap), cy + 36, prPipW, 8, 4, i < prLevel ? '#a78bfa' : '#e2e8f0');
        }

        ctx.textAlign = 'left';
        ctx.fillStyle = '#5b21b6';
        ctx.font = `700 10px ${FONT_FAMILY}`;
        ctx.fillText(core.t('prestigeDesc', {
          power: prLevel * PRESTIGE.powerPctPerLevel,
          house: prLevel * PRESTIGE.housePctPerLevel,
        }), cardX + 14, cy + 63, cardW - 140);

        const prBtnW = 108;
        const prBtnX = cardX + cardW - prBtnW - 14;
        const prBtnY = cy + 66;
        if (prCost === null) {
          this.fillRoundRect(ctx, prBtnX, prBtnY, prBtnW, 30, 15, '#ede9fe', '#8b5cf6', 1.3);
          ctx.textAlign = 'center';
          ctx.fillStyle = '#5b21b6';
          ctx.font = `900 11px ${FONT_FAMILY}`;
          ctx.fillText(core.t('prestigeMax'), prBtnX + prBtnW / 2, prBtnY + 15.5);
        } else {
          const affordable = core.session.progress.coins >= prCost;
          const hasGreyPr = !affordable && this.drawFeltPillBg(ctx, 'btn-disabled-grey', prBtnX, prBtnY, prBtnW, 30);
          if (!hasGreyPr) {
            this.fillRoundRect(ctx, prBtnX, prBtnY, prBtnW, 30, 15, affordable ? '#8b5cf6' : '#e2e8f0', affordable ? '#5b21b6' : '#cbd5e1', 1.3);
          }
          ctx.textAlign = 'center';
          ctx.fillStyle = affordable ? '#ffffff' : hasGreyPr ? '#454c57' : '#7e93a6';
          ctx.font = `900 10.5px ${FONT_FAMILY}`;
          ctx.fillText(core.t('prestigeBuy', { cost: prCost }), prBtnX + prBtnW / 2, prBtnY + 15.5, prBtnW - 10);
          core.addRegion({ id: 'house-prestige', x: prBtnX - 2, y: prBtnY - 2, w: prBtnW + 4, h: 34, clipY: bodyY, clipH: bodyH, cursor: 'pointer', onTap: () => core.buyPrestige({ x: prBtnX + prBtnW / 2, y: prBtnY + 15 }) });
        }

        cy += prH + 14;
        this.fillRoundRect(ctx, cardX, cy, cardW, 34, 10, '#fffdf2', '#fde68a', 1.1);
        ctx.textAlign = 'center';
        ctx.font = `800 11px ${FONT_FAMILY}`;
        ctx.fillStyle = '#92400e';
        ctx.fillText(`${core.t('houseBonus', { count: core.session.housePowerBonus })}`, mx + mw / 2, cy + 17.5);
        totalH = 6 + exH + 12 + prH + 14 + 38;
      }
    } else if (core.workshopTab === 'bulbs') {
      const cw = 154;
      const ch = 148;
      const gapX = 11;
      const startX = mx + (mw - (cw * 2 + gapX)) / 2;
      meta.skins.forEach((skin, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const cx = startX + col * (cw + gapX);
        const cy = bodyY + 4 + row * (ch + 10) - core.workshopScrollY;
        const unlocked = core.hasUnlockedSkin(skin.id);
        const selected = p.skin === skin.id;
        const canBuy = unlocked || meta.coins >= skin.costCoins;

        this.fillRoundRect(ctx, cx, cy, cw, ch, 14, selected ? '#fff9e6' : '#ffffff', selected ? '#f59e0b' : '#cbd5e1', selected ? 2.4 : 1.4);
        this.fillRoundRect(ctx, cx + 16, cy + 12, cw - 32, 76, 12, '#132a42', selected ? '#f59e0b' : '#3b6488', 1.4);
        this.drawDesignerBulb(ctx, cx + cw / 2, cy + 54, 72, skin.id, true, timeMs);

        ctx.fillStyle = '#1e3a5f';
        ctx.font = `900 13.5px ${FONT_FAMILY}`;
        ctx.textAlign = 'center';
        ctx.fillText(`${core.skinName(skin.id)}`, cx + cw / 2, cy + 106);

        ctx.fillStyle = selected ? '#d97706' : unlocked ? '#2563eb' : canBuy ? '#8c5c19' : '#64748b';
        ctx.font = `800 10.5px ${FONT_FAMILY}`;
        ctx.fillText(
          unlocked
            ? (selected ? `${core.t('selected')}` : core.t('equip'))
            : core.t('skinUnlockTag', { count: skin.unlockLevel, coins: skin.costCoins }),
          cx + cw / 2, cy + 129, cw - 12,
        );
        core.addRegion({
          id: `ws-skin-${skin.id}`,
          x: cx,
          y: cy,
          w: cw,
          h: ch,
          clipY: bodyY,
          clipH: bodyH,
          cursor: 'pointer',
          onTap: () => {
            if (!canBuy) {
              core.play('select');
              core.showToast(core.t('skinLockedToast', { count: skin.unlockLevel, coins: skin.costCoins }));
              return;
            }
            core.play('select');
            core.session.buyOrEquipSkin(skin.id);
          },
        });
      });
      totalH = 2 * (ch + 10);
    } else if (core.workshopTab === 'gear') {
      const cw = 154;
      const ch = 122;
      const gapX = 11;
      const startX = mx + (mw - (cw * 2 + gapX)) / 2;
      let cursorY = bodyY + 4 - core.workshopScrollY;

      // Subtle shortcut pill pointing to Tools tab where Shard Smelter lives
      const hintH = 30;
      this.fillRoundRect(ctx, mx + 14, cursorY, mw - 28, hintH, 10, '#fff7ed', '#fdba74', 1.2);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#9a3412';
      ctx.font = `800 10.5px ${FONT_FAMILY}`;
      ctx.fillText(core.t('gearSmelterHint', { shards: meta.gearShards }), mx + mw / 2, cursorY + 15.5, mw - 40);
      core.addRegion({
        id: 'ws-goto-tools',
        x: mx + 14,
        y: cursorY,
        w: mw - 28,
        h: hintH,
        clipY: bodyY,
        clipH: bodyH,
        cursor: 'pointer',
        onTap: () => {
          core.play('select');
          core.workshopTab = 'tools';
          core.workshopScrollY = 0;
        },
      });
      cursorY += hintH + 10;

      // Section 1: Cat Outfits
      ctx.textAlign = 'left';
      ctx.fillStyle = '#1e4e78';
      ctx.font = `900 12.5px ${FONT_FAMILY}`;
      ctx.fillText(`${core.t('sectionOutfits')}`, mx + 16, cursorY + 6);
      cursorY += 20;

      meta.outfits.forEach((outfit, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const cx = startX + col * (cw + gapX);
        const cy = cursorY + row * (ch + 10);
        const unlocked = core.hasUnlockedOutfit(outfit.id, outfit.costCoins, outfit.exclusive);
        const selected = p.catOutfit === outfit.id;
        const canBuy = unlocked || (!outfit.exclusive && meta.coins >= outfit.costCoins);
        const shardCost = core.getRecipeShardCost(`outfit:${outfit.id}`);
        this.fillRoundRect(
          ctx, cx, cy, cw, ch, 12,
          selected ? '#fffbeb' : outfit.exclusive && !unlocked ? '#eef2ff' : '#ffffff',
          selected ? '#f59e0b' : outfit.exclusive ? '#6366f1' : '#cbd5e1',
          selected ? 2 : 1.3,
        );
        this.drawCatSprite(ctx, 'idle', p.catAccessory, outfit.id, cx + cw / 2 - 34, cy + 6, 68, timeMs);
        ctx.fillStyle = '#1e3a5f';
        ctx.font = `800 12px ${FONT_FAMILY}`;
        ctx.textAlign = 'center';
        ctx.fillText(core.outfitName(outfit.id), cx + cw / 2, cy + 86);
        ctx.fillStyle = selected ? '#d97706' : unlocked ? '#2563eb' : outfit.exclusive ? '#4f46e5' : canBuy ? '#8c5c19' : '#94a3b8';
        ctx.font = `700 10.5px ${FONT_FAMILY}`;
        const priceLabel = unlocked
          ? (selected ? `${core.t('selected')}` : core.t('equip'))
          : outfit.exclusive
            ? `${core.t('weeklyExclusiveBadge', { days: WEEKLY_ATTENDANCE_TARGET })}`
            : (shardCost ? `${outfit.costCoins} ·  ${shardCost}` : `${outfit.costCoins}`);
        ctx.fillText(priceLabel, cx + cw / 2, cy + 106, cw - 12);
        if (canBuy) {
          core.addRegion({ id: `ws-outfit-${outfit.id}`, x: cx, y: cy, w: cw, h: ch, clipY: bodyY, clipH: bodyH, cursor: 'pointer', onTap: () => { core.play('select'); core.session.buyOrEquipOutfit(outfit.id); } });
        }
      });

      const outfitsHeight = Math.ceil(meta.outfits.length / 2) * (ch + 10);
      cursorY += outfitsHeight + 8;

      // Section 2: Head & Cape Accessories
      ctx.textAlign = 'left';
      ctx.fillStyle = '#1e4e78';
      ctx.font = `900 12.5px ${FONT_FAMILY}`;
      ctx.fillText(`${core.t('sectionAccessories')}`, mx + 16, cursorY + 6);
      cursorY += 20;

      meta.accessories.forEach((acc, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const cx = startX + col * (cw + gapX);
        const cy = cursorY + row * (ch + 10);
        const unlocked = core.hasUnlockedAccessory(acc.id, acc.costCoins);
        const selected = p.catAccessory === acc.id;
        const canBuy = unlocked || meta.coins >= acc.costCoins;
        const shardCost = core.getRecipeShardCost(`acc:${acc.id}`);
        this.fillRoundRect(ctx, cx, cy, cw, ch, 12, selected ? '#fffbeb' : '#ffffff', selected ? '#f59e0b' : '#cbd5e1', selected ? 2 : 1.3);
        this.drawCatSprite(ctx, 'idle', acc.id, p.catOutfit, cx + cw / 2 - 34, cy + 6, 68, timeMs);
        ctx.fillStyle = '#1e3a5f';
        ctx.font = `800 12px ${FONT_FAMILY}`;
        ctx.textAlign = 'center';
        ctx.fillText(core.accessoryName(acc.id), cx + cw / 2, cy + 86);
        ctx.fillStyle = selected ? '#d97706' : unlocked ? '#2563eb' : canBuy ? '#8c5c19' : '#94a3b8';
        ctx.font = `700 10.5px ${FONT_FAMILY}`;
        const priceLabel = unlocked
          ? (selected ? `${core.t('selected')}` : core.t('equip'))
          : (shardCost ? `${acc.costCoins} ·  ${shardCost}` : `${acc.costCoins}`);
        ctx.fillText(priceLabel, cx + cw / 2, cy + 106, cw - 12);
        if (canBuy) {
          core.addRegion({ id: `ws-acc-${acc.id}`, x: cx, y: cy, w: cw, h: ch, clipY: bodyY, clipH: bodyH, cursor: 'pointer', onTap: () => { core.play('select'); core.session.buyOrEquipAccessory(acc.id); } });
        }
      });

      const accHeight = Math.ceil(meta.accessories.length / 2) * (ch + 10);
      totalH = hintH + 10 + 20 + outfitsHeight + 8 + 20 + accHeight;
    } else if (core.workshopTab === 'poses') {
      const cw = 154;
      const ch = 148;
      const gapX = 11;
      const startX = mx + (mw - (cw * 2 + gapX)) / 2;
      meta.poses.forEach((pose, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const cx = startX + col * (cw + gapX);
        const cy = bodyY + 4 + row * (ch + 10) - core.workshopScrollY;
        const unlocked = core.hasUnlockedPose(pose.id, pose.costCoins);
        const isWin = p.catVictoryPose === pose.id;
        const isFail = p.catFailPose === pose.id;
        const canBuy = unlocked || meta.coins >= pose.costCoins;
        this.fillRoundRect(ctx, cx, cy, cw, ch, 12, isWin || isFail ? '#fffbeb' : '#ffffff', isWin || isFail ? '#f59e0b' : '#cbd5e1', isWin || isFail ? 1.8 : 1.3);
        this.drawCatSprite(ctx, pose.id, p.catAccessory, p.catOutfit, cx + cw / 2 - 34, cy + 8, 68, timeMs, undefined, undefined, undefined, true);
        ctx.fillStyle = '#1e3a5f';
        ctx.font = `800 12px ${FONT_FAMILY}`;
        ctx.textAlign = 'center';
        ctx.fillText(core.poseName(pose.id), cx + cw / 2, cy + 84);
        ctx.fillStyle = '#64748b';
        ctx.font = `700 10px ${FONT_FAMILY}`;
        ctx.fillText(unlocked ? core.t('unlocked') : `${pose.costCoins}`, cx + cw / 2, cy + 100);

        const b1x = cx + 8;
        const b2x = cx + cw / 2 + 3;
        const bw = cw / 2 - 11;
        this.fillRoundRect(ctx, b1x, cy + 112, bw, 26, 7, isWin ? '#f2be42' : '#f8fafc', isWin ? '#b78519' : '#cbd5e1', 1.2);
        ctx.fillStyle = isWin ? '#5f3c0c' : '#275b88';
        ctx.font = `800 10px ${FONT_FAMILY}`;
        ctx.fillText(isWin ? `${core.t('victoryPose')}` : core.t('setVictory'), b1x + bw / 2, cy + 125.5);

        this.fillRoundRect(ctx, b2x, cy + 112, bw, 26, 7, isFail ? '#5a9ed4' : '#f8fafc', isFail ? '#2c6ea3' : '#cbd5e1', 1.2);
        ctx.fillStyle = isFail ? '#ffffff' : '#275b88';
        ctx.fillText(isFail ? `${core.t('failPose')}` : core.t('setFail'), b2x + bw / 2, cy + 125.5);

        if (canBuy) {
          core.addRegion({ id: `ws-pose-w-${pose.id}`, x: b1x, y: cy + 110, w: bw, h: 30, clipY: bodyY, clipH: bodyH, cursor: 'pointer', onTap: () => { core.play('select'); core.session.buyOrEquipPose('victory', pose.id); } });
          core.addRegion({ id: `ws-pose-f-${pose.id}`, x: b2x, y: cy + 110, w: bw, h: 30, clipY: bodyY, clipH: bodyH, cursor: 'pointer', onTap: () => { core.play('select'); core.session.buyOrEquipPose('fail', pose.id); } });
        }
      });
      totalH = Math.ceil(meta.poses.length / 2) * (ch + 10);
    } else {
      // Tools Tab: Shard Smelter (碎片熔炼炉) + Tactical Tool Cards
      let cursorY = bodyY + 4 - core.workshopScrollY;

      // Section 0: Shard Smelter Module (placed in Tools tab alongside tool supplies)
      const smelter = core.getSmelterState();
      const panelH = 148;
      const panelFlash = core.smelterFlashTtl > 0;
      this.fillRoundRect(
        ctx, mx + 14, cursorY, mw - 28, panelH, 12,
        panelFlash ? '#fef3c7' : smelter.canForge ? '#fffbeb' : '#fff7ed',
        panelFlash || smelter.canForge ? '#ea580c' : '#f59e0b',
        panelFlash || smelter.canForge ? 2.2 : 1.5,
      );

      ctx.textAlign = 'left';
      ctx.fillStyle = '#9a3412';
      ctx.font = `900 13px ${FONT_FAMILY}`;
      ctx.fillText(`${core.t('smelterTitle')}`, mx + 24, cursorY + 19);

      if (smelter.totalLocked > 1) {
        const prevX = mx + mw - 104;
        const nextX = mx + mw - 44;
        const navY = cursorY + 7;
        this.fillRoundRect(ctx, prevX, navY, 24, 22, 6, '#ffedd5', '#f59e0b', 1.1);
        this.fillRoundRect(ctx, nextX, navY, 24, 22, 6, '#ffedd5', '#f59e0b', 1.1);
        ctx.textAlign = 'center';
        ctx.fillStyle = '#9a3412';
        ctx.font = `900 10.5px ${FONT_FAMILY}`;
        ctx.fillText('◀', prevX + 12, navY + 11.5);
        ctx.fillText(`${smelter.recipeIndex + 1}/${smelter.totalLocked}`, prevX + 42, navY + 11.5);
        ctx.fillText('▶', nextX + 12, navY + 11.5);
        core.addRegion({ id: 'ws-smelter-prev', x: prevX - 2, y: navY - 2, w: 28, h: 26, clipY: bodyY, clipH: bodyH, cursor: 'pointer', onTap: () => core.cycleSmelterRecipe(-1) });
        core.addRegion({ id: 'ws-smelter-next', x: nextX - 2, y: navY - 2, w: 28, h: 26, clipY: bodyY, clipH: bodyH, cursor: 'pointer', onTap: () => core.cycleSmelterRecipe(1) });
      }

      const prevBoxX = mx + 24;
      const prevBoxY = cursorY + 35;
      this.fillRoundRect(ctx, prevBoxX, prevBoxY, 64, 64, 10, '#132a42', '#f59e0b', 1.5);
      if (smelter.activeRecipe) {
        const previewAcc = smelter.activeRecipe.kind === 'accessory' ? smelter.activeRecipe.itemId : p.catAccessory;
        const previewOutfit = smelter.activeRecipe.kind === 'outfit' ? smelter.activeRecipe.itemId : p.catOutfit;
        this.drawCatSprite(ctx, 'celebrate', previewAcc, previewOutfit, prevBoxX, prevBoxY - 1, 64, timeMs);
      } else {
        ctx.textAlign = 'center';
        ctx.font = `900 26px ${FONT_FAMILY}`;
        ctx.fillStyle = '#fde047';
        drawUiIcon(ctx, 'gift', prevBoxX + 32, prevBoxY + 26, 26);
        ctx.font = `800 9.5px ${FONT_FAMILY}`;
        ctx.fillStyle = '#fde68a';
        ctx.fillText(`+${ECONOMY_CONFIG.weights.coins.smelterFallbackCoins} · +1`, prevBoxX + 32, prevBoxY + 50);
      }

      const infoX = mx + 98;
      const infoW = mw - 122;
      const tagKey = smelter.activeRecipe
        ? (smelter.activeRecipe.kind === 'outfit' ? 'smelterTagOutfit' : 'smelterTagAcc')
        : 'smelterTagSupply';
      const targetName = smelter.activeRecipe
        ? (smelter.activeRecipe.kind === 'outfit' ? core.outfitName(smelter.activeRecipe.itemId) : core.accessoryName(smelter.activeRecipe.itemId))
        : core.t('smelterSupplyName');

      ctx.textAlign = 'left';
      ctx.fillStyle = '#1e3a5f';
      ctx.font = `900 12.5px ${FONT_FAMILY}`;
      ctx.fillText(`[${core.t(tagKey)}] ${targetName}`, infoX, cursorY + 46, infoW);

      ctx.fillStyle = '#7c2d12';
      ctx.font = `800 10.5px ${FONT_FAMILY}`;
      ctx.fillText(core.t('smelterProgressLabel', { have: smelter.shards, need: smelter.required }), infoX, cursorY + 64, infoW - 54);
      ctx.textAlign = 'right';
      ctx.fillStyle = smelter.canForge ? '#15803d' : '#b45309';
      ctx.font = `900 10px ${FONT_FAMILY}`;
      ctx.fillText(
        smelter.canForge ? `${core.t('smelterReadyBadge')}` : `${Math.floor(smelter.progressRatio * 100)}%`,
        infoX + infoW, cursorY + 64,
      );

      const barY = cursorY + 75;
      const barH = 20;
      const barLabel = `${smelter.shards} / ${smelter.required}`;
      this.drawSmelterProgressBar(
        ctx,
        infoX,
        barY,
        infoW,
        barH,
        smelter.progressRatio,
        barLabel,
        10.5,
        timeMs,
        p.reducedMotion,
      );

      const forgeX = mx + 24;
      const forgeY = cursorY + 108;
      const forgeW = mw - 48;
      const forgeLabel = smelter.canForge
        ? `${core.t(smelter.isSupplyMode ? 'smelterForgeSupplyBtn' : 'smelterForgeBtn')}`
        : core.t('smelterHintNeed', { need: Math.max(1, smelter.required - smelter.shards) });
      this.drawSmelterForgeButton(
        ctx,
        forgeX,
        forgeY,
        forgeW,
        30,
        15,
        smelter.canForge,
        forgeLabel,
        11.5,
        timeMs,
        p.reducedMotion,
      );
      core.addRegion({ id: 'ws-smelter-forge', x: forgeX, y: forgeY, w: forgeW, h: 30, clipY: bodyY, clipH: bodyH, cursor: 'pointer', onTap: () => core.forgeSmelter() });

      cursorY += panelH + 12;

      // Section 1: Tool Shop
      ctx.textAlign = 'left';
      ctx.fillStyle = '#1e4e78';
      ctx.font = `900 12px ${FONT_FAMILY}`;
      ctx.fillText(`${core.t('toolsSectionShop')}`, mx + 16, cursorY + 6);
      cursorY += 20;

      const ch = 100;
      meta.toolsCatalog.forEach((item, idx) => {
        const cx = mx + 14;
        const cy = cursorY + idx * (ch + 10);
        const cw = mw - 28;
        const owned = p.tools[item.id];
        const canBuy = meta.coins >= item.costCoins;
        const glyph = TOOL_ICONS[item.id];
        const titleKey = item.id === 'drill' ? 'toolDrill' : item.id === 'patch' ? 'toolPatch' : 'toolWrench';
        const tipKey = item.id === 'drill' ? 'toolDrillTip' : item.id === 'patch' ? 'toolPatchTip' : 'toolWrenchTip';

        this.fillRoundRect(ctx, cx, cy, cw, ch, 12, '#ffffff', '#cbd5e1', 1.3);
        this.fillRoundRect(ctx, cx + 12, cy + 12, 44, 44, 10, TOOL_COLORS[item.id]);
        ctx.textAlign = 'center';
        this.drawToolBadgeIcon(ctx, item.id, glyph, cx + 34, cy + 34, 34, 24);

        ctx.textAlign = 'left';
        ctx.fillStyle = '#1e3a5f';
        ctx.font = `900 15px ${FONT_FAMILY}`;
        ctx.fillText(core.t(titleKey), cx + 68, cy + 23, cw - 150);
        ctx.textAlign = 'right';
        ctx.fillStyle = '#2d6899';
        ctx.font = `800 11.5px ${FONT_FAMILY}`;
        ctx.fillText(core.t('toolOwned', { count: owned }), cx + cw - 14, cy + 23);
        ctx.textAlign = 'left';
        ctx.fillStyle = '#5a7891';
        ctx.font = `600 11px ${FONT_FAMILY}`;
        this.drawWrappedText(ctx, core.t(tipKey), cx + 68, cy + 45, cw - 82, 14, 2);

        const adRefill = core.canWatchToolRefill();
        const buyW = adRefill ? (cw - 32) * 0.54 : cw - 24;
        const adBtnW = cw - 32 - buyW;
        const hasGreyBuy = !canBuy && this.drawFeltPillBg(ctx, 'btn-disabled-grey', cx + 12, cy + 64, buyW, 28);
        if (!hasGreyBuy) {
          this.fillRoundRect(ctx, cx + 12, cy + 64, buyW, 28, 10, canBuy ? '#ffd866' : '#e2e8f0', canBuy ? '#c58f23' : '#cbd5e1', 1.3);
        }
        ctx.fillStyle = canBuy ? '#6c430d' : hasGreyBuy ? '#454c57' : '#7b92a6';
        ctx.font = `800 ${adRefill ? 9.5 : 12}px ${FONT_FAMILY}`;
        ctx.textAlign = 'center';
        ctx.fillText(`${item.costCoins} 电量`, cx + 12 + buyW / 2, cy + 78.5, buyW - 8);
        if (canBuy) {
          core.addRegion({ id: `ws-buy-${item.id}`, x: cx + 12, y: cy + 62, w: buyW, h: 32, clipY: bodyY, clipH: bodyH, cursor: 'pointer', onTap: () => { if (core.session.buyTool(item.id)) core.play('wrench'); } });
        }
        if (adRefill) {
          const adX = cx + 12 + buyW + 8;
          const hasBlueAd = this.drawFeltPillBg(ctx, 'btn-secondary-blue', adX, cy + 64, adBtnW, 28);
          if (!hasBlueAd) {
            this.fillRoundRect(ctx, adX, cy + 64, adBtnW, 28, 10, '#e0f2fe', '#0284c7', 1.3);
          }
          ctx.fillStyle = hasBlueAd ? '#133b5c' : '#075985';
          ctx.font = `800 9px ${FONT_FAMILY}`;
          ctx.fillText(`看视频借1个`, adX + adBtnW / 2, cy + 76, adBtnW - 6);
          ctx.font = `700 7.5px ${FONT_FAMILY}`;
          ctx.fillStyle = hasBlueAd ? '#1d4f79' : '#0284c7';
          ctx.fillText('橘师傅帮你去借', adX + adBtnW / 2, cy + 85, adBtnW - 6);
          core.addRegion({ id: `ws-refill-${item.id}`, x: adX, y: cy + 62, w: adBtnW, h: 32, clipY: bodyY, clipH: bodyH, cursor: 'pointer', onTap: () => { void core.watchToolRefill(item.id); } });
        }
      });
      totalH = panelH + 12 + 20 + meta.toolsCatalog.length * (ch + 10);
    }

    core.workshopMaxScrollY = Math.max(0, totalH - bodyH + 10);
    ctx.restore();

    if (core.workshopMaxScrollY > 0) {
      const sbX = mx + mw - 9;
      const sbH = Math.max(22, (bodyH * bodyH) / (bodyH + core.workshopMaxScrollY));
      const sbY = bodyY + (bodyH - sbH) * (core.workshopScrollY / core.workshopMaxScrollY);
      this.fillRoundRect(ctx, sbX, sbY, 3.5, sbH, 1.75, 'rgba(148, 163, 184, 0.45)');
    }

    this.drawModalCloseButton(ctx, core, 'ws-close', mx + mw / 2, closeBtnY, closeBtnW, closeBtnH);
    this.drawHouseParticleLayer(ctx, core);
  }

  private drawTechTreeModal(ctx: CanvasRenderingContext2D, core: GameCore, timeMs: number): void {
    const mw = Math.min(this.vw - 12, 460);
    const mx = Math.round((this.vw - mw) / 2);
    const my = this.vt;
    const mh = this.vh - my;

    // Full-screen blueprint header banner
    const hdrH = 58;
    const hdrGrad = ctx.createLinearGradient(0, my, this.vw, my + hdrH);
    hdrGrad.addColorStop(0, '#0f2a47');
    hdrGrad.addColorStop(1, '#1e4976');
    ctx.fillStyle = hdrGrad;
    ctx.fillRect(0, my, this.vw, hdrH);
    ctx.fillStyle = '#34d399';
    ctx.fillRect(0, my + hdrH - 2, this.vw, 2);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 18px ${FONT_FAMILY}`;
    ctx.fillText(`${core.t('techTreeTitle')}`, mx + 12, my + 24);
    ctx.fillStyle = '#bae6fd';
    ctx.font = `700 10.5px ${FONT_FAMILY}`;
    ctx.fillText(core.t('techTreeSubtitle'), mx + 12, my + 43, mw - 170);

    const tech = core.getTechTreeState();
    const activeCount = tech.nodes.filter((n) => n.unlocked).length;
    const coins = core.session.progress.coins;
    this.fillRoundRect(ctx, mx + mw - 146, my + 16, 66, 22, 11, 'rgba(16, 185, 129, 0.28)', '#34d399', 1.1);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#a7f3d0';
    ctx.font = `900 10.5px ${FONT_FAMILY}`;
    ctx.fillText(`${activeCount}/${tech.nodes.length} 激活`, mx + mw - 113, my + 27.5);

    this.fillRoundRect(ctx, mx + mw - 74, my + 16, 66, 22, 11, 'rgba(245, 158, 11, 0.28)', '#fbbf24', 1.1);
    ctx.fillStyle = '#fde68a';
    ctx.fillText(`${coins}`, mx + mw - 41, my + 27.5);

    const bodyY = my + hdrH + 10;
    const footerY = my + mh - 54;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, footerY - 10, this.vw, this.vh - (footerY - 10));
    ctx.fillStyle = '#d1fae5';
    ctx.fillRect(0, footerY - 10, this.vw, 1);

    const bodyH = footerY - 14 - bodyY;

    ctx.save();
    ctx.beginPath();
    ctx.rect(mx + 4, bodyY, mw - 8, bodyH);
    ctx.clip();

    const totalH = this.drawCatTechTreeDiagram(
      ctx,
      core,
      timeMs,
      mx + 10,
      bodyY + 4 - core.techScrollY,
      mw - 20,
      bodyY,
      bodyH,
    );
    core.techMaxScrollY = Math.max(0, totalH - bodyH + 10);
    ctx.restore();

    if (core.techMaxScrollY > 0) {
      const sbX = mx + mw - 6;
      const sbH = Math.max(22, (bodyH * bodyH) / (bodyH + core.techMaxScrollY));
      const sbY = bodyY + (bodyH - sbH) * (core.techScrollY / core.techMaxScrollY);
      this.fillRoundRect(ctx, sbX, sbY, 3.5, sbH, 1.75, 'rgba(148, 163, 184, 0.45)');
    }

    // Sticky Footer buttons: Go to Workshop + Close
    const wsBtnW = 148;
    const closeBtnW = 148;
    const btnGap = 14;
    const leftBtnX = mx + (mw - (wsBtnW + closeBtnW + btnGap)) / 2;
    const rightBtnX = leftBtnX + wsBtnW + btnGap;
    const workshopUnlocked = core.isWorkshopUnlocked();
    if (workshopUnlocked) {
      const mintTex = this.activeRes?.get('btn-secondary-mint');
      if (mintTex) {
        this.drawNineSlice(ctx, mintTex, 320, 131, leftBtnX - 1, footerY - 2, wsBtnW + 2, 46, 64, 34, 64, 36);
        ctx.textAlign = 'center';
        ctx.fillStyle = '#1b4d38';
      } else {
        this.fillRoundRect(ctx, leftBtnX, footerY, wsBtnW, 42, 21, '#fef3c7', '#f59e0b', 1.6);
        ctx.textAlign = 'center';
        ctx.fillStyle = '#92400e';
      }
      ctx.font = `900 13px ${FONT_FAMILY}`;
      ctx.fillText(`${core.t('techGotoWorkshop')}`, leftBtnX + wsBtnW / 2, footerY + 21.5);
    } else {
      ctx.save();
      ctx.globalAlpha = 0.84;
      const hasGreyFelt = this.drawFeltPillBg(ctx, 'btn-disabled-grey', leftBtnX, footerY, wsBtnW, 42);
      if (!hasGreyFelt) {
        this.fillRoundRect(ctx, leftBtnX, footerY, wsBtnW, 42, 21, '#e2e8f0', '#94a3b8', 1.6);
      }
      this.drawLockBadgeIcon(ctx, leftBtnX + 22, footerY + 21, 13);
      ctx.textAlign = 'center';
      ctx.fillStyle = hasGreyFelt ? '#454c57' : '#475569';
      ctx.font = `900 12.5px ${FONT_FAMILY}`;
      ctx.fillText(`${core.t('techGotoWorkshop')}`, leftBtnX + wsBtnW / 2 + 8, footerY + 21.5, wsBtnW - 34);
      ctx.restore();
    }
    core.addRegion({ id: 'tech-open-workshop', x: leftBtnX, y: footerY, w: wsBtnW, h: 42, cursor: 'pointer', onTap: () => core.openWorkshop('house') });

    this.drawModalCloseButton(ctx, core, 'tech-close', rightBtnX + closeBtnW / 2, footerY, closeBtnW, 42);
    this.drawHouseParticleLayer(ctx, core);
  }

  private drawCatTechTreeDiagram(
    ctx: CanvasRenderingContext2D,
    core: GameCore,
    timeMs: number,
    startX: number,
    startY: number,
    totalW: number,
    clipY: number,
    clipH: number,
  ): number {
    const tech = core.getTechTreeState();
    const coins = core.session.progress.coins;
    const nameKeys: Record<string, Parameters<typeof core.t>[0]> = {
      post: 'housePost', lamp: 'houseLamp', feeder: 'houseFeeder',
      cushion: 'houseCushion', pinwheel: 'housePinwheel', shelf: 'houseShelf',
      flywheel: 'houseFlywheel', collector: 'houseCollector',
    };

    let cy = startY;

    // 2. Two-Branch PCB Circuit Tech Tree Graph
    const gapX = 18;
    const colW = (totalW - gapX) / 2;
    const leftX = startX;
    const rightX = startX + colW + gapX;
    const busX = leftX + colW + gapX / 2;

    ctx.textAlign = 'left';
    ctx.fillStyle = '#1e4e78';
    ctx.font = `900 11px ${FONT_FAMILY}`;
    ctx.fillText(`${core.t('techPanelBranchCore')}`, leftX + 2, cy + 12, colW);
    ctx.fillText(`${core.t('techPanelBranchGrid')}`, rightX + 2, cy + 12, colW);
    cy += 22;

    const coreNodes = tech.nodes.filter((n) => n.node.branch === 'core');
    const gridNodes = tech.nodes.filter((n) => n.node.branch === 'grid');

    const cardH = 132;
    const coreH = cardH;
    const coreGap = 18;
    const feederMidY = cy + coreH / 2;
    const gridH = cardH;
    const gridYs = gridNodes.map((_, gi) => cy + gi * (gridH + coreGap));

    // Central PCB bus linking Trunk #1 -> Right Branch Nodes
    if (gridNodes.length > 0) {
      const firstGridTargetY = gridYs[0] + gridH / 2;
      const lastGridTargetY = gridYs[gridNodes.length - 1] + gridH / 2;
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(leftX + colW, feederMidY);
      ctx.lineTo(busX, feederMidY);
      ctx.lineTo(busX, lastGridTargetY);
      ctx.stroke();

      gridNodes.forEach((gNode, gi) => {
        const ty = gridYs[gi] + gridH / 2;
        ctx.strokeStyle = gNode.unlocked ? '#10b981' : '#cbd5e1';
        ctx.lineWidth = gNode.unlocked ? 2.6 : 2.0;
        ctx.beginPath();
        ctx.moveTo(busX, gi === 0 ? feederMidY : ty);
        if (gi === 0 && Math.abs(firstGridTargetY - feederMidY) > 1) {
          ctx.lineTo(busX, firstGridTargetY);
        }
        ctx.lineTo(rightX, ty);
        ctx.stroke();
      });
    }

    const drawTreeNodeCard = (
      entry: typeof tech.nodes[number],
      nx: number,
      ny: number,
      nw: number,
      nh: number,
    ) => {
      const meta = core.getTechNodeMeta(entry.item.id);
      const unlocked = entry.unlocked;
      const isCore = entry.node.branch === 'core';
      const isRule = Boolean(entry.node.ruleChanging);
      const canBuy = !unlocked && entry.prereqMet && coins >= entry.item.cost;

      const nodeGlow = core.getHouseNodeGlowAlpha(entry.item.id);
      if (nodeGlow > 0) {
        const pulse = 0.8 + 0.2 * Math.sin(timeMs / 95);
        const haloColor = entry.item.id === 'pinwheel' || entry.item.id === 'collector'
          ? 'rgba(56, 189, 248,'
          : entry.item.id === 'lamp' || entry.item.id === 'feeder'
            ? 'rgba(251, 191, 36,'
            : 'rgba(16, 185, 129,';
        ctx.save();
        ctx.globalAlpha = nodeGlow * 0.8 * pulse;
        this.fillRoundRect(ctx, nx - 3.5, ny - 3.5, nw + 7, nh + 7, 15, `${haloColor} 0.24)`, `${haloColor} 0.95)`, 2.2);
        ctx.restore();
      }

      // Professional Game Skill Tree Node Card Styling
      this.fillRoundRect(
        ctx, nx, ny, nw, nh, 14,
        unlocked ? '#064e3b' : entry.available ? '#10233f' : '#0f1f35',
        nodeGlow > 0 ? '#fde047' : unlocked ? '#34d399' : entry.available ? (isRule ? '#38bdf8' : '#f59e0b') : '#334155',
        unlocked || entry.available || nodeGlow > 0 ? 2.2 : 1.2,
      );

      // Skill node top badge / tier ribbon
      const badgeBg = unlocked ? 'rgba(52, 211, 153, 0.28)' : entry.available ? 'rgba(245, 158, 11, 0.28)' : 'rgba(51, 65, 85, 0.4)';
      const badgeBorder = unlocked ? '#34d399' : entry.available ? '#fbbf24' : '#475569';
      this.fillRoundRect(ctx, nx + 10, ny + 10, 32, 32, 10, badgeBg, badgeBorder, 1.3);
      ctx.textAlign = 'center';
      ctx.font = `900 15px ${FONT_FAMILY}`;
      ctx.fillStyle = unlocked ? '#34d399' : entry.available ? '#fde047' : '#94a3b8';
      drawUiIcon(ctx, meta.icon as UiIconName, nx + 26, ny + 26, 18);

      // Title & Tier / Rule Badge
      ctx.textAlign = 'left';
      ctx.font = `900 12.5px ${FONT_FAMILY}`;
      ctx.fillStyle = unlocked ? '#ecfdf5' : '#ffffff';
      const tierText = isCore
        ? `Lv.${entry.node.tier}`
        : isRule
          ? core.t('techRuleBadge')
          : '核心被动';
      ctx.fillText(core.t(nameKeys[entry.item.id] ?? 'houseFeeder'), nx + 50, ny + 18, nw - 60);
      ctx.fillStyle = unlocked ? '#34d399' : isRule ? '#fde047' : '#93c5fd';
      ctx.font = `850 9.5px ${FONT_FAMILY}`;
      ctx.fillText(tierText, nx + 50, ny + 34, nw - 60);

      // Skill bonus description box
      const descY = ny + 50;
      const descH = 26;
      this.fillRoundRect(
        ctx, nx + 10, descY, nw - 20, descH, 8,
        unlocked ? 'rgba(6, 78, 59, 0.65)' : 'rgba(15, 32, 54, 0.85)',
        unlocked ? '#059669' : '#1e3a5f',
        1.0,
      );
      ctx.textAlign = 'center';
      ctx.fillStyle = unlocked ? '#a7f3d0' : '#fef08a';
      ctx.font = `900 10px ${FONT_FAMILY}`;
      ctx.fillText(`${core.t(meta.bonusKey)}`, nx + nw / 2, descY + descH / 2 + 0.5, nw - 24);

      // Action CTA skill button (guaranteed 18px clear separation from desc box)
      const btnH = 26;
      const btnY = ny + nh - btnH - 12;
      if (unlocked) {
        this.fillRoundRect(ctx, nx + 10, btnY, nw - 20, btnH, 12, '#065f46', '#34d399', 1.3);
        ctx.textAlign = 'center';
        ctx.fillStyle = '#ecfdf5';
        ctx.font = `900 10px ${FONT_FAMILY}`;
        ctx.fillText(`${core.t('techActiveBadge')}`, nx + nw / 2, btnY + 13.5);
      } else if (!entry.prereqMet) {
        this.fillRoundRect(ctx, nx + 10, btnY, nw - 20, btnH, 12, '#1e293b', '#475569', 1.0);
        ctx.textAlign = 'center';
        ctx.fillStyle = '#94a3b8';
        ctx.font = `800 9px ${FONT_FAMILY}`;
        ctx.fillText(`${core.t('techPrereqLocked', { n: Math.max(1, entry.node.tier - 1) })}`, nx + nw / 2, btnY + 13.5, nw - 18);
      } else {
        this.fillRoundRect(ctx, nx + 10, btnY, nw - 20, btnH, 12, canBuy ? '#f59e0b' : '#1e293b', canBuy ? '#fde047' : '#475569', canBuy ? 1.6 : 1.0);
        ctx.textAlign = 'center';
        ctx.fillStyle = canBuy ? '#ffffff' : '#94a3b8';
        ctx.font = `900 10px ${FONT_FAMILY}`;
        ctx.fillText(`${entry.item.cost} 电量解锁`, nx + nw / 2, btnY + 13.5, nw - 18);
      }

      core.addRegion({
        id: `tech-buy-${entry.item.id}`,
        x: nx,
        y: ny,
        w: nw,
        h: nh,
        clipY,
        clipH,
        cursor: 'pointer',
        onTap: () => core.buyHouseItem(entry.item.id, { x: nx + nw / 2, y: ny + nh / 2 }),
      });
    };

    // Draw Left Core Trunk + Energized Vertical Connectors
    coreNodes.forEach((entry, idx) => {
      const ny = cy + idx * (coreH + coreGap);
      if (idx < coreNodes.length - 1) {
        const wireX = leftX + colW / 2;
        const y1 = ny + coreH;
        const y2 = ny + coreH + coreGap;
        ctx.strokeStyle = entry.unlocked ? '#10b981' : '#cbd5e1';
        ctx.lineWidth = entry.unlocked ? 2.8 : 2.2;
        ctx.beginPath();
        ctx.moveTo(wireX, y1);
        ctx.lineTo(wireX, y2);
        ctx.stroke();

        // Directional flow arrowhead
        ctx.fillStyle = entry.unlocked ? '#10b981' : '#94a3b8';
        ctx.beginPath();
        ctx.moveTo(wireX - 4, y2 - 5);
        ctx.lineTo(wireX + 4, y2 - 5);
        ctx.lineTo(wireX, y2);
        ctx.closePath();
        ctx.fill();

        if (entry.unlocked && !core.session.progress.reducedMotion) {
          const t = (timeMs / 900) % 1;
          ctx.fillStyle = '#fde047';
          ctx.beginPath();
          ctx.arc(wireX, y1 + t * coreGap, 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      drawTreeNodeCard(entry, leftX, ny, colW, coreH);
    });

    // Draw Right Grid Branch
    gridNodes.forEach((entry, idx) => {
      drawTreeNodeCard(entry, rightX, gridYs[idx], colW, gridH);
    });

    // Full-width City Electrification Summary Card safely below both 4-node columns
    const maxRows = Math.max(coreNodes.length, gridNodes.length);
    const summaryY = cy + maxRows * (cardH + coreGap);
    const summaryH = 88;
    {
      const attic = core.getAtticSummary();
      const cityPct = core.getCityElectrificationPct();
      this.fillRoundRect(ctx, startX, summaryY, totalW, summaryH, 12, '#fffdf2', '#fde68a', 1.3);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#b45309';
      ctx.font = `900 11px ${FONT_FAMILY}`;
      ctx.fillText(`${core.t('cityElectrification', { pct: cityPct })}`, startX + totalW / 2, summaryY + 19, totalW - 24);
      const pbW = totalW - 32;
      this.fillRoundRect(ctx, startX + 16, summaryY + 32, pbW, 8, 4, '#e2e8f0');
      this.fillRoundRect(ctx, startX + 16, summaryY + 32, Math.max(8, pbW * (cityPct / 100)), 8, 4, '#f59e0b');
      ctx.fillStyle = '#475569';
      ctx.font = `700 10px ${FONT_FAMILY}`;
      ctx.fillText(
        `+${attic.rates.coinsPerHour}/时 · +${attic.rates.shardsPerHour}/时 · ${core.t('houseBonus', { count: core.session.housePowerBonus })}`,
        startX + totalW / 2,
        summaryY + 62,
        totalW - 24,
      );
    }

    const treeBottom = summaryY + summaryH + 10;
    return treeBottom - startY;
  }

  private drawSmelterProgressBar(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    progressRatio: number,
    label: string,
    fontSize: number,
    timeMs: number,
    reducedMotion: boolean,
  ): void {
    const ratio = Math.max(0, Math.min(1, progressRatio));
    const full = ratio >= 1;
    const radius = h / 2;

    this.fillRoundRect(ctx, x, y, w, h, radius, '#fef3c7', full ? '#16a34a' : '#d97706', full ? 1.5 : 1.15);

    if (ratio > 0) {
      const fillW = Math.min(w, Math.max(Math.min(w, h * 0.75), Math.round(w * ratio)));
      ctx.save();
      this.roundRectPath(ctx, x + 1, y + 1, w - 2, h - 2, Math.max(2, radius - 1));
      ctx.clip();

      // Dynamic ratio-driven linear gradient: shifts from warm ember -> golden flame -> radiant emerald-gold at 100%
      const barGrad = ctx.createLinearGradient(x, y, x + fillW, y);
      if (full) {
        barGrad.addColorStop(0, '#f59e0b');
        barGrad.addColorStop(0.45, '#fbbf24');
        barGrad.addColorStop(0.78, '#22c55e');
        barGrad.addColorStop(1, '#4ade80');
      } else {
        const hueShift = Math.round(20 + ratio * 24);
        const tipLight = Math.round(52 + ratio * 16);
        barGrad.addColorStop(0, '#ea580c');
        barGrad.addColorStop(Math.max(0.25, Math.min(0.78, ratio)), `hsl(${hueShift}, 92%, 52%)`);
        barGrad.addColorStop(1, `hsl(${Math.min(48, hueShift + 14)}, 96%, ${tipLight}%)`);
      }

      this.fillRoundRect(ctx, x, y, fillW, h, radius, barGrad);

      // Glossy top sheen across filled portion
      this.fillRoundRect(ctx, x + 2, y + 1.5, Math.max(0, fillW - 4), Math.max(3, h * 0.34), radius, 'rgba(255, 255, 255, 0.32)');

      // Traveling shimmer sweep proportional to charge
      if (!reducedMotion && fillW > 14) {
        const sweep = ((timeMs * (full ? 0.0014 : 0.0009)) % 1.4) - 0.2;
        const sx = x + sweep * fillW;
        const shimmer = ctx.createLinearGradient(sx - 18, y, sx + 18, y);
        shimmer.addColorStop(0, 'rgba(255, 255, 255, 0)');
        shimmer.addColorStop(0.5, full ? 'rgba(255, 255, 255, 0.52)' : 'rgba(255, 251, 235, 0.34)');
        shimmer.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = shimmer;
        ctx.fillRect(x, y, fillW, h);
      }

      ctx.restore();
    }

    ctx.textAlign = 'center';
    ctx.font = `900 ${fontSize}px ${FONT_FAMILY}`;
    ctx.strokeStyle = 'rgba(69, 26, 3, 0.78)';
    ctx.lineWidth = 2.5;
    ctx.strokeText(label, x + w / 2, y + h * 0.53, w - 10);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(label, x + w / 2, y + h * 0.53, w - 10);
  }

  private drawSmelterForgeButton(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    radius: number,
    ready: boolean,
    label: string,
    fontSize: number,
    timeMs: number,
    reducedMotion: boolean,
  ): void {
    if (ready) {
      const breath = reducedMotion ? 0.75 : 0.5 + 0.5 * Math.sin(timeMs * 0.0055);
      const outerSpread = 2.5 + 3.5 * breath;
      const innerSpread = 1.1 + 1.5 * breath;

      // Outer breathing aura rings
      this.fillRoundRect(
        ctx,
        x - outerSpread,
        y - outerSpread,
        w + outerSpread * 2,
        h + outerSpread * 2,
        radius + outerSpread,
        `rgba(251, 191, 36, ${(0.14 + 0.24 * breath).toFixed(3)})`,
      );
      this.fillRoundRect(
        ctx,
        x - innerSpread,
        y - innerSpread,
        w + innerSpread * 2,
        h + innerSpread * 2,
        radius + innerSpread,
        `rgba(249, 115, 22, ${(0.18 + 0.28 * breath).toFixed(3)})`,
      );

      ctx.save();
      ctx.shadowColor = `rgba(245, 158, 11, ${(0.45 + 0.42 * breath).toFixed(3)})`;
      ctx.shadowBlur = 7 + 9 * breath;

      const btnGrad = ctx.createLinearGradient(x, y, x, y + h);
      const topMix = Math.round(188 + 42 * breath);
      btnGrad.addColorStop(0, `rgb(253, ${topMix}, 60)`);
      btnGrad.addColorStop(0.5, '#f59e0b');
      btnGrad.addColorStop(1, '#ea580c');

      this.fillRoundRect(ctx, x, y, w, h, radius, btnGrad, '#fef3c7', 1.6 + 0.9 * breath);
      ctx.restore();

      // Specular inner breathing highlight
      this.fillRoundRect(
        ctx,
        x + 6,
        y + 2.5,
        w - 12,
        Math.max(4, h * 0.34),
        radius,
        `rgba(255, 255, 255, ${(0.18 + 0.24 * breath).toFixed(3)})`,
      );

      ctx.textAlign = 'center';
      ctx.font = `900 ${fontSize}px ${FONT_FAMILY}`;
      ctx.strokeStyle = 'rgba(124, 45, 18, 0.72)';
      ctx.lineWidth = 2.2;
      ctx.strokeText(label, x + w / 2, y + h * 0.52, w - 14);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(label, x + w / 2, y + h * 0.52, w - 14);
      return;
    }

    if (!this.drawFeltPillBg(ctx, 'btn-disabled-grey', x, y, w, h)) {
      this.fillRoundRect(ctx, x, y, w, h, radius, '#ffedd5', '#fdba74', 1.5);
    }
    ctx.textAlign = 'center';
    ctx.fillStyle = this.activeRes?.get('btn-disabled-grey') ? '#454c57' : '#9a3412';
    ctx.font = `900 ${fontSize}px ${FONT_FAMILY}`;
    ctx.fillText(label, x + w / 2, y + h * 0.52, w - 14);
  }

  private drawResultModal(ctx: CanvasRenderingContext2D, core: GameCore, res: ResourceManager, timeMs: number, isFail: boolean): void {
    const mw = Math.min(344, this.vw - 28);
    const mh = Math.min(436, this.vh - this.vt - 34);
    const mx = Math.round((this.vw - mw) / 2);
    const my = Math.max(this.vt + 18, Math.round((this.vh + this.vt - mh) / 2));
    this.fillRoundRect(ctx, mx, my + 6, mw, mh, 16, '#3a6287');
    this.fillRoundRect(ctx, mx, my, mw, mh, 16, '#f4f9ff', '#80b1db', 2);

    const p = core.session.progress;
    const isCustom = Boolean(core.session.running && core.session.run?.kind === 'custom');
    if (isCustom) {
      this.drawCustomResultModal(ctx, core, res, mx, my, mw, mh, timeMs, isFail);
      return;
    }
    const isArena = Boolean(core.session.running && core.session.run?.kind === 'arena');
    if (isArena) {
      this.drawArenaResultModal(ctx, core, mx, my, mw, mh, timeMs, isFail);
      return;
    }

    const title = isFail
      ? core.t('runOver')
      : core.session.running && core.session.run
        ? core.t(
            core.session.run.kind === 'daily' && core.session.run.stage + 1 >= core.session.run.total
              ? 'dailyDone'
              : 'stageClear',
          )
        : core.t(core.session.level.id === LEVELS.length ? 'townComplete' : 'repairComplete');

    this.fillRoundRect(ctx, mx + 44, my - 14, mw - 88, 30, 15, isFail ? '#fee2e2' : '#ffe494', isFail ? '#dc2626' : '#c99228', 2);
    ctx.fillStyle = isFail ? '#991b1b' : '#74480f';
    ctx.font = `900 15.5px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText(title, mx + mw / 2, my + 1.5, mw - 104);

    // Symmetrical corner navigation (Home top-left in Campaign, Share top-right on Win)
    const cornerW = 56;
    const cornerH = 24;
    if (!isFail && !core.session.running) {
      this.fillRoundRect(ctx, mx + 14, my + 24, cornerW, cornerH, 12, '#e0f2fe', '#7dd3fc', 1.3);
      ctx.fillStyle = '#075985';
      ctx.font = `800 10px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(core.t('home'), mx + 14 + cornerW / 2, my + 24 + cornerH / 2 + 0.5, cornerW - 10);
      core.addRegion({ id: 'res-home', x: mx + 12, y: my + 22, w: cornerW + 4, h: cornerH + 4, onTap: () => core.openHome() });
    }
    if (!isFail) {
      const shareX = mx + mw - 14 - cornerW;
      this.fillRoundRect(ctx, shareX, my + 24, cornerW, cornerH, 12, '#e0f2fe', '#7dd3fc', 1.3);
      ctx.fillStyle = '#075985';
      ctx.font = `800 10px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(core.t('share'), shareX + cornerW / 2, my + 24 + cornerH / 2 + 0.5, cornerW - 10);
      core.addRegion({ id: 'res-share', x: shareX - 2, y: my + 22, w: cornerW + 4, h: cornerH + 4, onTap: () => { void core.shareResult(); } });
    }

    // Zone 1: Cat Sprite (76px) + Clear Separation for Stars/Alert + Title
    const pose = isFail ? p.catFailPose : p.catVictoryPose;
    this.drawCatSprite(ctx, pose, p.catAccessory, p.catOutfit, mx + mw / 2 - 38, my + 22, 76, timeMs, undefined, undefined, undefined, !isFail);

    if (!isFail) {
      const earned = core.session.earned || core.getAttemptStars();
      const starOn = res.get('star-earned');
      const starOff = res.get('star-empty');
      for (let i = 0; i < 3; i++) {
        const sSize = i === 1 ? 36 : 30;
        const sx = mx + mw / 2 + (i - 1) * 38 - sSize / 2;
        const sy = my + (i === 1 ? 102 : 106);
        const tex = i < earned ? starOn : starOff;
        if (tex) ctx.drawImage(tex, sx, sy, sSize, sSize);
      }
    } else {
      drawUiIcon(ctx, 'alert', mx + mw / 2, my + 118, 28);
    }

    ctx.fillStyle = '#244f77';
    ctx.font = `900 18px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText(core.localizedLevel(), mx + mw / 2, my + 154, mw - 32);

    ctx.fillStyle = '#68849d';
    ctx.font = `700 11px ${FONT_FAMILY}`;
    const modalWeather = core.getWeatherState();
    const sub = isFail
      ? core.session.mode === 'daily'
        ? `${core.weatherIcon(modalWeather)} ${core.weatherLabel(modalWeather)} · ${core.t(core.session.lostReason === 'time' ? 'lostTime' : 'lostSteps')}`
        : `${core.t(core.session.lostReason === 'time' ? 'lostTime' : 'lostSteps')} · ${core.t('streak')} ${core.session.run?.streak ?? 0}`
      : core.session.running && core.session.run
        ? core.session.run.kind === 'daily'
          ? `${core.weatherIcon(modalWeather)} ${core.session.run.stage === 0 ? `${core.weatherLabel(modalWeather)} · 暖心首单` : core.weatherBackdropDesc(modalWeather)}`
          : `${core.t(core.session.run.kind === 'endless' ? 'endless' : 'arena')} · ${core.t('streak')} ${core.session.run.streak}`
        : `${core.regionName(core.session.level.region)} · ${core.t('levelNumber', { level: String(core.session.level.id).padStart(2, '0') })}`;
    ctx.fillText(sub, mx + mw / 2, my + 174, mw - 32);

    // Zone 2: Structured 3-Column Metrics Card with Subtle Vertical Dividers
    const stats = isFail
      ? [
          { k: core.t('thisMoves'), v: String(core.session.moves) },
          { k: core.t('bestStreak'), v: String(p.bestEndless) },
          { k: core.t('coins'), v: String(p.coins) },
        ]
      : core.session.running && core.session.run
        ? [
            { k: core.t('thisMoves'), v: String(core.session.moves) },
            { k: core.t('streak'), v: String(core.session.run.streak) },
            { k: core.t('coins'), v: `+${core.runCoinsEarned}` },
          ]
        : [
            { k: core.t('thisMoves'), v: String(core.session.moves) },
            { k: core.t('targetGoal'), v: `≤ ${core.session.threeStarTarget}` },
            { k: core.t('best'), v: `${p.stars[core.session.levelIndex]}` },
          ];
    const statsX = mx + 16;
    const statsW = mw - 32;
    const statsY = my + 190;
    const statsH = 54;
    this.fillRoundRect(ctx, statsX, statsY, statsW, statsH, 11, '#e8f3fe', '#bcd7ef', 1.2);
    const colW = statsW / 3;
    stats.forEach((st, i) => {
      if (i > 0) {
        const divX = statsX + colW * i;
        ctx.strokeStyle = 'rgba(32, 77, 115, 0.14)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(divX, statsY + 10);
        ctx.lineTo(divX, statsY + statsH - 10);
        ctx.stroke();
      }
      const cx = statsX + colW * i + colW / 2;
      ctx.fillStyle = '#6b88a1';
      ctx.font = `700 10px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(st.k, cx, statsY + 16, colW - 8);
      ctx.fillStyle = '#204d73';
      ctx.font = `900 18.5px ${FONT_FAMILY}`;
      ctx.fillText(st.v, cx, statsY + 38, colW - 8);
    });

    // Zone 3 geometry reserved at bottom so middle section can center/stack cleanly
    const bh = 46;
    const btnY = my + mh - 14 - bh;
    const midTop = statsY + statsH + 8;
    const midBottom = btnY - 8;
    const midH = Math.max(54, midBottom - midTop);
    const midCenterY = midTop + midH / 2;

    const isDoneDaily = !isFail && core.session.running && core.session.run?.kind === 'daily' && core.session.run.stage + 1 >= core.session.run.total;
    if (!isFail && core.session.running && core.session.run?.kind === 'daily') {
      if (isDoneDaily) {
        const cardH = Math.min(midH, 80);
        const cardY = Math.round(midCenterY - cardH / 2);
        this.fillRoundRect(ctx, statsX, cardY, statsW, cardH, 10, '#ecfdf5', '#86efac', 1.2);
        const lines: { text: string; color: string; bold: boolean }[] = [
          { text: core.weatherSettlementDesc(modalWeather), color: '#1e4e78', bold: true },
        ];
        if (core.runShardsEarned > 0) {
          const extraNote = core.session.techBuffs.dailyThirdOrderShard > 0
            ? `（含回收盒 +${core.session.techBuffs.dailyThirdOrderShard}）`
            : '';
          lines.push({ text: `第 3 单竣工碎片 +${core.runShardsEarned} 齿轮碎片${extraNote}`, color: '#0369a1', bold: true });
        }
        if (core.dailyBoxClaimReward) {
          lines.push({ text: core.t('boxReward', { power: core.dailyBoxClaimReward.power, frag: core.dailyBoxClaimReward.fragments }), color: '#047857', bold: true });
        } else if (core.session.canOpenDailyBox) {
          lines.push({ text: core.t('dailyBoxReadyNotice'), color: '#b45309', bold: true });
        } else {
          lines.push({ text: `${core.t('boxClaimed')} · ${core.getTomorrowRetentionHook().compactLabel}`, color: '#047857', bold: false });
        }
        const stepY = cardH / (lines.length + 0.4);
        lines.forEach((ln, idx) => {
          ctx.fillStyle = ln.color;
          ctx.font = `${ln.bold ? 800 : 700} 11px ${FONT_FAMILY}`;
          ctx.textAlign = 'center';
          ctx.fillText(ln.text, mx + mw / 2, cardY + stepY * (idx + 0.7), statsW - 18);
        });
      } else {
        const cardH = 44;
        const cardY = Math.round(midCenterY - cardH / 2);
        this.fillRoundRect(ctx, statsX, cardY, statsW, cardH, 10, '#f0f9ff', '#bae6fd', 1.2);
        ctx.fillStyle = '#1e4e78';
        ctx.font = `800 11.5px ${FONT_FAMILY}`;
        ctx.textAlign = 'center';
        ctx.fillText(core.weatherSettlementDesc(modalWeather), mx + mw / 2, cardY + cardH / 2 + 0.5, statsW - 20);
      }
    } else if (isFail && core.session.mode === 'daily') {
      const cardH = 44;
      const cardY = Math.round(midCenterY - cardH / 2);
      this.fillRoundRect(ctx, statsX, cardY, statsW, cardH, 10, '#fef2f2', '#fca5a5', 1.2);
      ctx.fillStyle = '#991b1b';
      ctx.font = `700 11.5px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(`${core.weatherIcon(modalWeather)} ${core.weatherBackdropDesc(modalWeather)}`, mx + mw / 2, cardY + cardH / 2 + 0.5, statsW - 20);
    } else if (!isFail && core.session.running && core.session.run?.kind === 'endless') {
      const earned = core.session.earned || core.getAttemptStars();
      const bonusSeconds = earned >= 3 ? 15 : earned === 2 ? 10 : 6;
      const hasSecond = Boolean(core.runToolEarned || core.runNewRecord);
      const cardH = hasSecond ? 54 : 40;
      const cardY = Math.round(midCenterY - cardH / 2);
      this.fillRoundRect(ctx, statsX, cardY, statsW, cardH, 10, '#fffbeb', '#fde68a', 1.2);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#b45309';
      ctx.font = `800 12px ${FONT_FAMILY}`;
      ctx.fillText(
        `⏱ ${core.t(earned >= 3 ? 'endlessFastClear' : 'endlessClearBonus', { sec: bonusSeconds })}`,
        mx + mw / 2,
        hasSecond ? cardY + 18 : cardY + cardH / 2 + 0.5,
        statsW - 20,
      );
      if (core.runToolEarned) {
        const toolName = core.t(core.runToolEarned === 'drill' ? 'toolDrill' : core.runToolEarned === 'patch' ? 'toolPatch' : 'toolWrench');
        ctx.fillStyle = '#047857';
        ctx.font = `800 11px ${FONT_FAMILY}`;
        ctx.fillText(core.t('toolSupplyBonus', { count: 1, tool: toolName }), mx + mw / 2, cardY + 38, statsW - 20);
      } else if (core.runNewRecord) {
        ctx.fillStyle = '#d97706';
        ctx.font = `900 11px ${FONT_FAMILY}`;
        ctx.fillText(core.t('newBestRecord'), mx + mw / 2, cardY + 38, statsW - 20);
      }
    } else if (isFail) {
      const cardH = 42;
      const cardY = Math.round(midCenterY - cardH / 2);
      this.fillRoundRect(ctx, statsX, cardY, statsW, cardH, 10, core.runNewRecord ? '#fffbeb' : '#fef2f2', core.runNewRecord ? '#fbbf24' : '#fca5a5', 1.2);
      ctx.fillStyle = core.runNewRecord ? '#b45309' : '#991b1b';
      ctx.font = `800 11.5px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(
        core.runNewRecord ? core.t('newBestRecord') : core.t(core.session.lostReason === 'time' ? 'lostTime' : 'lostSteps'),
        mx + mw / 2,
        cardY + cardH / 2 + 0.5,
        statsW - 20,
      );
    } else if (!isFail && !core.session.running) {
      // Campaign Win: Compact Reward Card + Optional Tip + Live Milestone Progress / Postcard Bar
      const showDoubleBtn = core.canWatchDoubleCoins();
      const earned = core.session.earned || core.getAttemptStars();
      const stepsDelta = Math.max(0, core.session.moves - core.session.threeStarTarget);
      const showGap = earned < 3 && stepsDelta > 0;
      let note: { text: string; color: string; bold: boolean } | null = null;
      if (core.pendingStarterPowerBubble) {
        note = {
          text: '✨ 已解锁小镇来电与猫屋科技！启动资金 +30 电量',
          color: '#047857',
          bold: true,
        };
      } else if (showGap) {
        note = {
          text: core.session.usedHint
            ? `${core.t('stepsToThreeStars', { count: stepsDelta })} · ${core.t('hintUsed')}`
            : core.t('stepsToThreeStars', { count: stepsDelta }),
          color: '#b45309',
          bold: true,
        };
      } else if (core.session.usedHint) {
        note = { text: core.t('hintUsed'), color: '#7691a6', bold: false };
      }

      const rewardH = 34;
      const rewardY = midTop;
      const shardText = core.runShardsEarned > 0 ? ` · +${core.runShardsEarned} 碎片` : '';
      const rewardText = `${core.t('coinsEarned', { count: core.runCoinsEarned })}${shardText}`;
      this.fillRoundRect(ctx, statsX, rewardY, statsW, rewardH, 10, '#fffbeb', '#f59e0b', 1.2);
      if (showDoubleBtn) {
        const dblW = 114;
        const dblH = 24;
        const dblX = statsX + statsW - 6 - dblW;
        const dblY = rewardY + (rewardH - dblH) / 2;
        ctx.textAlign = 'left';
        ctx.fillStyle = '#8c5c19';
        ctx.font = `900 11.5px ${FONT_FAMILY}`;
        ctx.fillText(rewardText, statsX + 10, rewardY + rewardH / 2 + 0.5, statsW - dblW - 24);
        this.fillRoundRect(ctx, dblX, dblY, dblW, dblH, 12, '#ffd65c', '#d49425', 1.4);
        ctx.fillStyle = '#71450f';
        ctx.font = `800 9.8px ${FONT_FAMILY}`;
        ctx.textAlign = 'center';
        ctx.fillText(core.doubleClaimLabel(), dblX + dblW / 2, dblY + dblH / 2 + 0.5, dblW - 10);
        core.addRegion({ id: 'res-dbl', x: dblX - 2, y: dblY - 2, w: dblW + 4, h: dblH + 4, onTap: () => { void core.claimDoubleCoins(); } });
      } else {
        ctx.textAlign = 'center';
        ctx.fillStyle = '#8c5c19';
        ctx.font = `900 11.5px ${FONT_FAMILY}`;
        ctx.fillText(rewardText, mx + mw / 2, rewardY + rewardH / 2 + 0.5, statsW - 20);
      }

      if (note) {
        ctx.fillStyle = note.color;
        ctx.font = `${note.bold ? 800 : 700} 10px ${FONT_FAMILY}`;
        ctx.textAlign = 'center';
        ctx.fillText(note.text, mx + mw / 2, rewardY + rewardH + 11, statsW - 8);
      }

      const msTop = rewardY + rewardH + (note ? 20 : 8);
      const msH = Math.max(44, midBottom - msTop);
      const ms = core.unlockedMilestoneCard;
      const reduced = core.session.progress.reducedMotion;
      if (ms) {
        this.fillRoundRect(ctx, statsX, msTop, statsW, msH, 10, '#fef3c7', '#f59e0b', 1.6);
        const avSize = Math.min(36, msH - 10);
        const avX = statsX + 7;
        const avY = msTop + Math.round((msH - avSize) / 2);
        this.fillRoundRect(ctx, avX, avY, avSize, avSize, 8, '#fffbeb', '#fbbf24', 1.1);
        this.drawResidentCatSprite(ctx, avX + avSize / 2, avY + avSize - 5, Math.max(20, avSize - 10), ms.residentId, timeMs, true, reduced);

        const textX = avX + avSize + 9;
        const textMaxW = statsW - (avSize + 72);
        ctx.textAlign = 'left';
        ctx.fillStyle = '#92400e';
        ctx.font = `900 11px ${FONT_FAMILY}`;
        ctx.fillText(`🎉 L${ms.targetLevels} 里程碑 · ${ms.cardTitle}`, textX, msTop + 14, textMaxW);

        ctx.fillStyle = '#b45309';
        ctx.font = `700 9.5px ${FONT_FAMILY}`;
        ctx.fillText(`${ms.residentName} 寄来纪念明信片`, textX, msTop + 28, textMaxW);

        const ctaW = 54;
        const ctaX = statsX + statsW - ctaW - 7;
        const ctaY = msTop + 7;
        this.fillRoundRect(ctx, ctaX, ctaY, ctaW, 20, 10, '#f59e0b', '#b45309', 1.2);
        ctx.fillStyle = '#ffffff';
        ctx.font = `900 9.5px ${FONT_FAMILY}`;
        ctx.textAlign = 'center';
        ctx.fillText('查收 ›', ctaX + ctaW / 2, ctaY + 10.5, ctaW - 8);

        const barY = msTop + msH - 11;
        const barW = statsW - avSize - 24;
        this.fillRoundRect(ctx, textX, barY, barW, 5, 2.5, '#fde68a');
        this.fillRoundRect(ctx, textX, barY, barW, 5, 2.5, '#10b981');
        core.addRegion({
          id: 'res-milestone',
          x: statsX,
          y: msTop,
          w: statsW,
          h: msH,
          cursor: 'pointer',
          onTap: () => core.openMilestonePostcardModal(),
        });
      } else {
        const mp = core.getCampaignMilestoneProgress();
        this.fillRoundRect(ctx, statsX, msTop, statsW, msH, 10, '#eef6ff', '#93c5fd', 1.2);
        const topRowY = msTop + Math.round(msH * 0.34);
        const barY = msTop + Math.round(msH * 0.68);
        const titleLabel = mp.isComplete
          ? '🏆 80 关全城光辉已全部点亮！'
          : `🚩 下一里程碑 · ${mp.nextMilestone!.title} (L${mp.nextTarget})`;
        const remainPill = mp.isComplete ? '全通' : `还差 ${mp.remaining} 关`;
        const pillW = 60;
        ctx.textAlign = 'left';
        ctx.fillStyle = '#1e3a5f';
        ctx.font = `900 10.5px ${FONT_FAMILY}`;
        ctx.fillText(titleLabel, statsX + 10, topRowY, statsW - pillW - 24);

        this.fillRoundRect(ctx, statsX + statsW - pillW - 8, topRowY - 9, pillW, 18, 9, '#dbeafe', '#60a5fa', 1.0);
        ctx.fillStyle = '#0369a1';
        ctx.font = `900 9px ${FONT_FAMILY}`;
        ctx.textAlign = 'center';
        ctx.fillText(remainPill, statsX + statsW - pillW / 2 - 8, topRowY + 0.5, pillW - 8);

        const barW = statsW - 70;
        const barH = 7;
        this.fillRoundRect(ctx, statsX + 10, barY - barH / 2, barW, barH, 3.5, '#dbeafe');
        if (mp.ratio > 0) {
          const fillW = Math.max(8, barW * mp.ratio);
          const grad = ctx.createLinearGradient(statsX + 10, barY, statsX + 10 + barW, barY);
          grad.addColorStop(0, '#38bdf8');
          grad.addColorStop(1, '#10b981');
          ctx.fillStyle = grad;
          this.roundRectPath(ctx, statsX + 10, barY - barH / 2, fillW, barH, 3.5);
          ctx.fill();
        }
        ctx.fillStyle = '#0369a1';
        ctx.font = `800 9.5px ${FONT_FAMILY}`;
        ctx.textAlign = 'right';
        ctx.fillText(`${mp.currentCleared}/${mp.nextTarget}`, statsX + statsW - 10, barY + 0.5);

        core.addRegion({
          id: 'res-milestone',
          x: statsX,
          y: msTop,
          w: statsW,
          h: msH,
          cursor: 'pointer',
          onTap: () => {
            if (mp.nextMilestone) {
              core.showToast(`再通关 ${mp.remaining} 关即可解锁「${mp.nextMilestone.cardTitle}」纪念明信片！`);
            } else {
              core.openAlbumFromMilestone();
            }
          },
        });
      }
    }

    // Live Floating Postcard Unlock Pop-Out Banner above Result Modal when a milestone or new resident card unlocks!
    if (!isFail && !core.milestoneCardModal && (core.unlockedMilestoneCard || core.unlockedDailyResidentCard)) {
      const popH = 42;
      const popY = my - popH - 20;
      if (popY >= this.vt + 4) {
        const popW = Math.min(mw - 8, 336);
        const popX = Math.round((this.vw - popW) / 2);
        const bounceY = core.session.progress.reducedMotion ? 0 : Math.sin(timeMs / 240) * 1.6;
        const ms = core.unlockedMilestoneCard;
        const req = core.unlockedDailyResidentCard;
        const cardTitle = ms ? `📬 解锁里程碑明信片：${ms.cardTitle}` : `📬 新邻里明信片：${req!.resident}`;
        const cardSub = ms ? `${ms.residentName} · ${ms.unlockLabel}` : `${req!.title} · 点击拆信查看感谢卡`;
        const residentId = ms ? ms.residentId : req!.id;
        this.fillRoundRect(ctx, popX, popY + bounceY, popW, popH, 12, '#fffbeb', '#f59e0b', 1.8);
        this.fillRoundRect(ctx, popX + 7, popY + bounceY + 5, 32, 32, 7, '#fef3c7', '#fbbf24', 1.1);
        this.drawResidentCatSprite(
          ctx,
          popX + 23,
          popY + bounceY + 34,
          20,
          residentId,
          timeMs,
          true,
          core.session.progress.reducedMotion,
        );
        ctx.textAlign = 'left';
        ctx.fillStyle = '#92400e';
        ctx.font = `900 10.5px ${FONT_FAMILY}`;
        ctx.fillText(cardTitle, popX + 46, popY + bounceY + 15, popW - 114);
        ctx.fillStyle = '#b45309';
        ctx.font = `700 9px ${FONT_FAMILY}`;
        ctx.fillText(cardSub, popX + 46, popY + bounceY + 29, popW - 114);

        this.fillRoundRect(ctx, popX + popW - 62, popY + bounceY + 10, 54, 22, 11, '#f59e0b', '#b45309', 1.2);
        ctx.fillStyle = '#ffffff';
        ctx.font = `900 9.5px ${FONT_FAMILY}`;
        ctx.textAlign = 'center';
        ctx.fillText('拆信 ›', popX + popW - 35, popY + bounceY + 21.5, 48);

        core.addRegion({
          id: 'res-postcard-pop',
          x: popX,
          y: popY,
          w: popW,
          h: popH,
          cursor: 'pointer',
          onTap: () => core.openMilestonePostcardModal(),
        });
      }
    }

    // Zone 3: Responsive 2-Button Bottom Footer
    const btnMargin = 18;
    const btnGap = 12;
    const bw = Math.floor((mw - btnMargin * 2 - btnGap) / 2);
    const leftX = mx + btnMargin;
    const rightX = mx + mw - btnMargin - bw;

    const showStarterWorkshopBtn = core.pendingStarterPowerBubble && !isFail && !core.session.running;
    const leftAction = isFail || core.session.running
      ? { label: core.t('endRun'), onTap: () => core.openHome() }
      : showStarterWorkshopBtn
        ? { label: core.t('workshopGoBtn'), onTap: () => { core.pendingStarterPowerBubble = false; core.openWorkshop('house'); } }
        : { label: core.t('tryAgain'), onTap: () => { core.play('select'); core.session.restart(); } };
    const rightAction = isFail
      ? (() => {
          if (core.session.lostReason === 'steps') {
            return { label: core.reviveLabel('steps'), onTap: () => { void core.reviveSteps(); } };
          }
          return { label: core.reviveLabel('run'), onTap: () => { void core.reviveRun(); } };
        })()
      : core.session.running && core.session.run
        ? (() => {
            if (isDoneDaily) {
              return core.session.canOpenDailyBox
                ? { label: core.t('claimSupplyBox'), onTap: () => core.requestDailyBoxReward() }
                : { label: core.t('supplyBoxClaimed'), onTap: () => core.showToast(core.t('boxClaimed')) };
            }
            return { label: core.t('nextStage'), onTap: () => core.advanceRunStage() };
          })()
        : core.session.level.id === LEVELS.length
          ? { label: core.t('backLevels'), onTap: () => core.openLevels() }
          : { label: core.t('next'), onTap: () => core.loadLevel(core.session.levelIndex + 1) };

    this.drawStitchedButton(ctx, leftX, btnY, bw, bh, 12, 'secondary');
    ctx.fillStyle = '#6f460d';
    ctx.font = `800 13.5px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText(leftAction.label, leftX + bw / 2, btnY + bh / 2 + 0.5, bw - 12);
    core.addRegion({ id: 'res-left', x: leftX, y: btnY, w: bw, h: bh, onTap: leftAction.onTap });

    const rightClaimed = isDoneDaily && !core.session.canOpenDailyBox;
    this.drawStitchedButton(ctx, rightX, btnY, bw, bh, 12, rightClaimed ? 'mint' : 'primary');
    ctx.fillStyle = rightClaimed ? '#065f46' : '#5c3309';
    ctx.font = `900 13.5px ${FONT_FAMILY}`;
    ctx.fillText(rightAction.label, rightX + bw / 2, btnY + bh / 2 + 0.5, bw - 12);
    core.addRegion({ id: 'res-right', x: rightX, y: btnY, w: bw, h: bh, onTap: rightAction.onTap });
  }

  private drawStitchedButton(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    radius: number,
    variant: 'primary' | 'secondary' | 'mint',
  ): void {
    this.fillRoundRect(ctx, x, y + 2.5, w, h, radius, 'rgba(92, 58, 25, 0.22)');
    if (variant === 'primary') {
      const grad = ctx.createLinearGradient(x, y, x, y + h);
      grad.addColorStop(0, '#ffe27a');
      grad.addColorStop(1, '#f59e0b');
      this.fillRoundRect(ctx, x, y, w, h, radius, grad, '#b45309', 1.8);
    } else if (variant === 'mint') {
      this.fillRoundRect(ctx, x, y, w, h, radius, '#dcfce7', '#059669', 1.6);
    } else {
      this.fillRoundRect(ctx, x, y, w, h, radius, '#fbf5e6', '#c7b093', 1.5);
    }
    ctx.save();
    ctx.strokeStyle = variant === 'primary'
      ? 'rgba(255, 251, 235, 0.60)'
      : variant === 'mint'
        ? 'rgba(5, 150, 105, 0.32)'
        : 'rgba(146, 64, 14, 0.28)';
    ctx.lineWidth = 1.0;
    ctx.setLineDash([4, 3]);
    this.roundRectPath(ctx, x + 4, y + 4, w - 8, h - 8, Math.max(4, radius - 3));
    ctx.stroke();
    ctx.restore();
  }

  private drawMilestonePostcardModal(ctx: CanvasRenderingContext2D, core: GameCore, timeMs: number): void {
    const card = core.milestoneCardModal;
    if (!card) return;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.fillRect(0, 0, this.vw, this.vh);
    core.addRegion({ id: 'milestone-backdrop', x: 0, y: 0, w: this.vw, h: this.vh, onTap: () => core.closeMilestoneModal() });

    const mw = Math.min(340, this.vw - 28);
    const mh = Math.min(340, this.vh - this.vt - 40);
    const mx = Math.round((this.vw - mw) / 2);
    const my = Math.max(this.vt + 20, Math.round((this.vh + this.vt - mh) / 2));

    this.fillRoundRect(ctx, mx, my + 6, mw, mh, 16, '#92400e');
    this.fillRoundRect(ctx, mx, my, mw, mh, 16, '#fffdf4', '#f59e0b', 2.2);

    // Classic airmail diagonal trim accent along top bar
    ctx.save();
    for (let sx = mx + 16; sx < mx + mw - 20; sx += 22) {
      ctx.fillStyle = ((sx - mx) / 22) % 2 === 0 ? '#ef4444' : '#3b82f6';
      ctx.fillRect(sx, my + 6, 12, 4);
    }
    ctx.restore();

    // Badge header pill
    const badgeW = Math.min(mw - 48, 232);
    this.fillRoundRect(ctx, mx + (mw - badgeW) / 2, my + 18, badgeW, 24, 12, '#fef3c7', '#d97706', 1.3);
    ctx.fillStyle = '#92400e';
    ctx.font = `900 10.5px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText(card.badge, mx + mw / 2, my + 30.5, badgeW - 14);

    // Resident stamp portrait + circular postmark
    const avW = 74;
    const avH = 82;
    const avX = mx + 20;
    const avY = my + 54;
    this.fillRoundRect(ctx, avX, avY, avW, avH, 12, '#ecfdf5', '#34d399', 1.6);
    this.drawResidentCatSprite(
      ctx,
      avX + avW / 2,
      avY + avH - 10,
      46,
      card.residentId,
      timeMs,
      true,
      core.session.progress.reducedMotion,
    );

    ctx.save();
    ctx.strokeStyle = 'rgba(220, 38, 38, 0.45)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(avX + avW - 4, avY + 12, 16, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(220, 38, 38, 0.78)';
    ctx.font = `900 7.5px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText('猫镇邮戳', avX + avW - 4, avY + 12.5);
    ctx.restore();

    // Title & Resident Sender
    const textX = avX + avW + 14;
    const textW = mx + mw - 18 - textX;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#78350f';
    ctx.font = `900 15px ${FONT_FAMILY}`;
    ctx.fillText(card.title, textX, avY + 24, textW);

    ctx.fillStyle = '#0369a1';
    ctx.font = `800 11px ${FONT_FAMILY}`;
    ctx.fillText(`来自：${core.districtName(card.district)} · ${card.residentName}`, textX, avY + 46, textW);

    this.fillRoundRect(ctx, textX, avY + 58, Math.min(textW, 180), 22, 11, '#ecfdf5', '#10b981', 1.1);
    ctx.fillStyle = '#047857';
    ctx.font = `800 9.5px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText(card.footer, textX + Math.min(textW, 180) / 2, avY + 69.5, Math.min(textW, 180) - 12);

    // Heartfelt Message Box
    const qY = avY + avH + 16;
    const qH = 92;
    this.fillRoundRect(ctx, mx + 18, qY, mw - 36, qH, 12, '#fefce8', '#fde68a', 1.3);
    ctx.fillStyle = '#5b421f';
    ctx.font = `700 12px ${FONT_FAMILY}`;
    ctx.textAlign = 'left';
    this.drawWrappedText(ctx, card.quote, mx + 30, qY + 26, mw - 60, 19, 3);

    // Bottom Actions
    const bh = 44;
    const btnY = my + mh - 16 - bh;
    const bw = Math.floor((mw - 48) / 2);
    const leftX = mx + 18;
    const rightX = mx + mw - 18 - bw;

    this.drawStitchedButton(ctx, leftX, btnY, bw, bh, 12, 'secondary');
    ctx.fillStyle = '#6f460d';
    ctx.font = `800 13px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText('去镇民图鉴', leftX + bw / 2, btnY + bh / 2 + 0.5, bw - 12);
    core.addRegion({ id: 'milestone-album', x: leftX, y: btnY, w: bw, h: bh, onTap: () => core.openAlbumFromMilestone() });

    this.drawStitchedButton(ctx, rightX, btnY, bw, bh, 12, 'primary');
    ctx.fillStyle = '#5c3309';
    ctx.font = `900 13px ${FONT_FAMILY}`;
    ctx.fillText('收下明信片', rightX + bw / 2, btnY + bh / 2 + 0.5, bw - 12);
    core.addRegion({ id: 'milestone-close', x: rightX, y: btnY, w: bw, h: bh, onTap: () => core.closeMilestoneModal() });
  }

  private drawArenaResultModal(
    ctx: CanvasRenderingContext2D,
    core: GameCore,
    mx: number,
    my: number,
    mw: number,
    mh: number,
    timeMs: number,
    isFail: boolean,
  ): void {
    const p = core.session.progress;
    const isFriend = core.isFriendChallenge();
    const title = isFail
      ? core.t('arenaFailTitle')
      : core.t(isFriend ? 'friendWinTitle' : 'arenaWinTitle');

    this.fillRoundRect(ctx, mx + 44, my - 14, mw - 88, 30, 15, isFail ? '#fee2e2' : '#ffe494', isFail ? '#dc2626' : '#c99228', 2);
    ctx.fillStyle = isFail ? '#991b1b' : '#74480f';
    ctx.font = `900 15.5px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText(title, mx + mw / 2, my + 1.5, mw - 104);

    const cornerW = 56;
    const cornerH = 24;
    this.fillRoundRect(ctx, mx + 14, my + 24, cornerW, cornerH, 12, '#e0f2fe', '#7dd3fc', 1.3);
    ctx.fillStyle = '#075985';
    ctx.font = `800 10px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText(core.t('home'), mx + 14 + cornerW / 2, my + 24 + cornerH / 2 + 0.5, cornerW - 10);
    core.addRegion({ id: 'res-home', x: mx + 12, y: my + 22, w: cornerW + 4, h: cornerH + 4, onTap: () => core.openHome() });

    if (!isFail) {
      const shareX = mx + mw - 14 - cornerW;
      this.fillRoundRect(ctx, shareX, my + 24, cornerW, cornerH, 12, '#e0f2fe', '#7dd3fc', 1.3);
      ctx.fillStyle = '#075985';
      ctx.font = `800 10px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(core.t('share'), shareX + cornerW / 2, my + 24 + cornerH / 2 + 0.5, cornerW - 10);
      core.addRegion({ id: 'res-share', x: shareX - 2, y: my + 22, w: cornerW + 4, h: cornerH + 4, onTap: () => { void core.shareResult(); } });
    }

    const pose = isFail ? p.catFailPose : p.catVictoryPose;
    this.drawCatSprite(ctx, pose, p.catAccessory, p.catOutfit, mx + mw / 2 - 38, my + 22, 76, timeMs);

    const moves = core.session.moves;
    const par = core.session.level.par;
    const seed = core.arenaChallengeSeed ?? 0;
    const statsX = mx + 16;
    const statsW = mw - 32;
    const statsY = my + 190;
    const statsH = 54;
    const bh = 46;
    const btnY = my + mh - 16 - bh;
    const btnMargin = 18;
    const btnGap = 12;
    const bw = Math.floor((mw - btnMargin * 2 - btnGap) / 2);
    const leftX = mx + btnMargin;
    const rightX = mx + mw - btnMargin - bw;
    const midTop = statsY + statsH + 12;
    const midBottom = btnY - 12;
    const midH = Math.max(54, midBottom - midTop);
    const midCenterY = midTop + midH / 2;

    if (isFail) {
      drawUiIcon(ctx, 'alert', mx + mw / 2, my + 118, 28);
      ctx.fillStyle = '#244f77';
      ctx.font = `900 18px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(core.localizedLevel(), mx + mw / 2, my + 154, mw - 32);

      ctx.fillStyle = '#991b1b';
      ctx.font = `700 11px ${FONT_FAMILY}`;
      const failSeedLine = isFriend && core.arenaChallengeRound > 1
        ? `${core.t('friendRoundBadge', { round: core.arenaChallengeRound })} · ${core.t('arenaShareSeed', { seed })}`
        : core.t('arenaShareSeed', { seed });
      ctx.fillText(failSeedLine, mx + mw / 2, my + 174, mw - 32);

      const failStats = [
        { k: '已点亮', v: `${core.session.circuit.lit.size}/${core.session.level.goals.length}` },
        { k: core.t('arenaMovesParLabel'), v: `${moves}/${par}` },
        { k: '限时', v: '60.0 秒' },
      ];
      this.fillRoundRect(ctx, statsX, statsY, statsW, statsH, 11, '#fee2e2', '#fca5a5', 1.2);
      const colW = statsW / 3;
      failStats.forEach((st, i) => {
        if (i > 0) {
          const divX = statsX + colW * i;
          ctx.strokeStyle = 'rgba(153, 27, 27, 0.16)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(divX, statsY + 10);
          ctx.lineTo(divX, statsY + statsH - 10);
          ctx.stroke();
        }
        const cx = statsX + colW * i + colW / 2;
        ctx.fillStyle = '#991b1b';
        ctx.font = `700 10px ${FONT_FAMILY}`;
        ctx.textAlign = 'center';
        ctx.fillText(st.k, cx, statsY + 16, colW - 8);
        ctx.fillStyle = '#7f1d1d';
        ctx.font = `900 18px ${FONT_FAMILY}`;
        ctx.fillText(st.v, cx, statsY + 38, colW - 8);
      });

      const failBannerH = 44;
      const failBannerY = Math.round(midCenterY - failBannerH / 2);
      this.fillRoundRect(ctx, statsX, failBannerY, statsW, failBannerH, 10, '#fef2f2', '#fca5a5', 1.2);
      ctx.fillStyle = '#991b1b';
      ctx.font = `800 11.5px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      const failBannerText = isFriend && core.arenaFriendTarget?.seconds != null
        ? core.t('friendFailTargetHint', { sec: core.arenaFriendTarget.seconds.toFixed(1) })
        : core.t('arenaFailSub');
      ctx.fillText(failBannerText, mx + mw / 2, failBannerY + failBannerH / 2 + 0.5, statsW - 20);

      this.fillRoundRect(ctx, leftX, btnY, bw, bh, 11, '#2d80c7', '#1a5284', 1.6);
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 13.5px ${FONT_FAMILY}`;
      ctx.fillText(core.t('endRun'), leftX + bw / 2, btnY + bh / 2 + 0.5, bw - 12);
      core.addRegion({ id: 'res-left', x: leftX, y: btnY, w: bw, h: bh, onTap: () => core.openHome() });

      this.fillRoundRect(ctx, rightX, btnY, bw, bh, 11, '#ffd452', '#bd8619', 1.8);
      ctx.fillStyle = '#6f460d';
      ctx.fillText(core.t(isFriend ? 'friendChallengeRematchBtn' : 'arenaRetryBtn'), rightX + bw / 2, btnY + bh / 2 + 0.5, bw - 12);
      core.addRegion({ id: 'res-right', x: rightX, y: btnY, w: bw, h: bh, onTap: () => core.retryArena() });
      return;
    }

    const sec = core.arenaElapsedSeconds > 0
      ? core.arenaElapsedSeconds
      : Math.max(0.1, Math.min(60, Math.round((60 - (core.session.timeLeft ?? 0)) * 10) / 10));
    const secStr = sec.toFixed(1);
    const speedTier = core.getArenaSpeedTier(sec);
    const arenaInfo = core.getArenaDailyInfo();
    const comp = core.getFriendComparison();

    const secLabel = core.t('arenaSecondsUnit', { sec: secStr });
    ctx.font = `900 24px ${FONT_FAMILY}`;
    const secTextW = Math.min(156, Math.max(60, ctx.measureText(secLabel).width));
    const tierW = 72;
    const heroStartX = mx + mw / 2 - (secTextW + 8 + tierW) / 2;
    ctx.fillStyle = '#1e4e78';
    ctx.textAlign = 'left';
    ctx.fillText(secLabel, heroStartX, my + 120, 156);
    this.fillRoundRect(ctx, heroStartX + secTextW + 8, my + 109, tierW, 22, 11, '#fef3c7', '#f59e0b', 1.3);
    ctx.fillStyle = '#b45309';
    ctx.font = `900 10.5px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText(speedTier, heroStartX + secTextW + 8 + tierW / 2, my + 120.5, tierW - 10);

    ctx.fillStyle = '#244f77';
    ctx.font = `900 17px ${FONT_FAMILY}`;
    ctx.fillText(core.localizedLevel(), mx + mw / 2, my + 154, mw - 32);

    ctx.fillStyle = '#68849d';
    ctx.font = `700 11px ${FONT_FAMILY}`;
    const winSeedLine = isFriend && core.arenaChallengeRound > 1
      ? `${core.t('friendRoundBadge', { round: core.arenaChallengeRound })} · ${core.t('arenaShareSeed', { seed })}`
      : core.t('arenaShareSeed', { seed });
    ctx.fillText(winSeedLine, mx + mw / 2, my + 174, mw - 32);

    const thirdStat = isFriend && core.arenaFriendTarget?.seconds != null
      ? { k: '好友用时', v: `${core.arenaFriendTarget.seconds.toFixed(1)}s` }
      : arenaInfo.hasOfficialToday && arenaInfo.bestSeconds !== null
        ? { k: '今日最佳', v: `${arenaInfo.bestSeconds.toFixed(1)}s` }
        : { k: '赛程状态', v: '正式' };

    const winStats = [
      { k: core.t('arenaElapsedLabel'), v: `${secStr}s` },
      { k: core.t('arenaMovesParLabel'), v: `${moves} / ${par}` },
      thirdStat,
    ];
    this.fillRoundRect(ctx, statsX, statsY, statsW, statsH, 11, '#e8f3fe', '#bcd7ef', 1.2);
    const colW = statsW / 3;
    winStats.forEach((st, i) => {
      if (i > 0) {
        const divX = statsX + colW * i;
        ctx.strokeStyle = 'rgba(32, 77, 115, 0.14)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(divX, statsY + 10);
        ctx.lineTo(divX, statsY + statsH - 10);
        ctx.stroke();
      }
      const cx = statsX + colW * i + colW / 2;
      ctx.fillStyle = '#6b88a1';
      ctx.font = `700 10px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(st.k, cx, statsY + 16, colW - 8);
      ctx.fillStyle = '#204d73';
      ctx.font = `900 17.5px ${FONT_FAMILY}`;
      ctx.fillText(st.v, cx, statsY + 38, colW - 8);
    });

    const noteH = 38;
    const rewardH = 42;
    const pairGap = 8;
    const pairTop = Math.round(midCenterY - (noteH + pairGap + rewardH) / 2);
    const noteY = pairTop;
    const noteBg = comp
      ? comp.deltaSeconds <= 0 ? '#ecfdf5' : '#fffbeb'
      : core.arenaIsPracticeClear ? '#f1f5f9' : '#ecfdf5';
    const noteBorder = comp
      ? comp.deltaSeconds <= 0 ? '#34d399' : '#f59e0b'
      : core.arenaIsPracticeClear ? '#94a3b8' : '#34d399';
    const noteColor = comp
      ? comp.deltaSeconds <= 0 ? '#065f46' : '#92400e'
      : core.arenaIsPracticeClear ? '#475569' : '#065f46';
    const noteText = comp
      ? `${comp.text}${comp.moveDeltaText ? ` · ${comp.moveDeltaText}` : ''}`
      : isFriend
        ? core.t('friendChallengeHint')
        : core.arenaIsPracticeClear && arenaInfo.bestSeconds !== null
          ? core.t('arenaPracticeNotice', { sec: arenaInfo.bestSeconds.toFixed(1) })
          : core.t('arenaOfficialSaved');
    this.fillRoundRect(ctx, statsX, noteY, statsW, noteH, 10, noteBg, noteBorder, 1.2);
    ctx.fillStyle = noteColor;
    ctx.font = `800 11px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText(noteText, mx + mw / 2, noteY + noteH / 2 + 0.5, statsW - 20);

    // Arena Power Reward & Rewarded-Video x2 Bar
    const rewardY = noteY + noteH + pairGap;
    const hasReward = core.runCoinsEarned > 0;
    const showDoubleBtn = hasReward && core.canWatchDoubleCoins();
    const repliedState = !hasReward && isFriend && core.arenaChallengeReplied;
    this.fillRoundRect(
      ctx, statsX, rewardY, statsW, rewardH, 10,
      hasReward ? '#fffbeb' : repliedState ? '#ecfdf5' : '#f8fafc',
      hasReward ? '#f59e0b' : repliedState ? '#34d399' : '#cbd5e1',
      1.2,
    );
    if (hasReward) {
      const tag = core.arenaRewardKind === 'first'
        ? core.t('arenaFirstWinTag')
        : core.t('arenaRecordBreakTag', { sec: core.arenaRecordDeltaSeconds.toFixed(1) });
      const rewardLabel = core.doubleClaimed
        ? `${core.t('coinsEarned', { count: core.runCoinsEarned })} · ${core.t('arenaRewardDoubledTag')}`
        : `${core.t('coinsEarned', { count: core.runCoinsEarned })}（${tag}）`;
      ctx.fillStyle = '#92400e';
      ctx.font = `900 11.5px ${FONT_FAMILY}`;
      if (showDoubleBtn) {
        const dblW = 114;
        const dblH = 26;
        const dblX = statsX + statsW - 8 - dblW;
        const dblY = rewardY + (rewardH - dblH) / 2;
        ctx.textAlign = 'left';
        ctx.fillText(rewardLabel, statsX + 12, rewardY + rewardH / 2 + 0.5, statsW - dblW - 28);
        this.fillRoundRect(ctx, dblX, dblY, dblW, dblH, 13, '#ffd65c', '#d49425', 1.4);
        ctx.fillStyle = '#71450f';
        ctx.font = `800 10px ${FONT_FAMILY}`;
        ctx.textAlign = 'center';
        ctx.fillText(core.doubleClaimLabel(), dblX + dblW / 2, dblY + dblH / 2 + 0.5, dblW - 10);
        core.addRegion({ id: 'res-dbl', x: dblX - 2, y: dblY - 2, w: dblW + 4, h: dblH + 4, onTap: () => { void core.claimDoubleCoins(); } });
      } else {
        ctx.textAlign = 'center';
        ctx.fillText(rewardLabel, mx + mw / 2, rewardY + rewardH / 2 + 0.5, statsW - 20);
      }
    } else {
      ctx.textAlign = 'center';
      ctx.fillStyle = repliedState ? '#065f46' : core.arenaRewardKind === 'cap' ? '#b45309' : '#64748b';
      ctx.font = `${repliedState ? '800' : '700'} 10.5px ${FONT_FAMILY}`;
      const emptyRewardText = isFriend
        ? (core.arenaChallengeReplied
            ? core.t('friendChallengeRepliedTag', { round: Math.min(99, core.arenaChallengeRound + 1) })
            : core.t('arenaFriendNoRewardHint'))
        : core.arenaRewardKind === 'cap'
          ? core.t('arenaRewardCapReached', { used: arenaInfo.recordRewardsUsed, cap: arenaInfo.recordRewardsCap })
          : arenaInfo.fastestSeconds !== null
            ? core.t('arenaPracticeTargetHint', { sec: arenaInfo.fastestSeconds.toFixed(1), coins: arenaInfo.recordBreakPower })
            : core.t('arenaEntryRewardsFirst', { first: arenaInfo.firstWinPower, rec: arenaInfo.recordBreakPower });
      ctx.fillText(emptyRewardText, mx + mw / 2, rewardY + rewardH / 2 + 0.5, statsW - 20);
    }

    this.fillRoundRect(ctx, leftX, btnY, bw, bh, 11, '#2d80c7', '#1a5284', 1.6);
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 13.5px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText(core.t('arenaPracticeBtn'), leftX + bw / 2, btnY + bh / 2 + 0.5, bw - 12);
    core.addRegion({ id: 'res-left', x: leftX, y: btnY, w: bw, h: bh, onTap: () => core.retryArena() });

    this.fillRoundRect(ctx, rightX, btnY, bw, bh, 11, '#ffd452', '#bd8619', 1.8);
    ctx.fillStyle = '#6f460d';
    const rightActionKey = isFriend
      ? (core.arenaChallengeReplied ? 'friendChallengeReplyAgainBtn' : 'friendReplyAction')
      : 'arenaShareAction';
    ctx.fillText(core.t(rightActionKey), rightX + bw / 2, btnY + bh / 2 + 0.5, bw - 12);
    core.addRegion({ id: 'res-right', x: rightX, y: btnY, w: bw, h: bh, onTap: () => { void core.shareArenaChallenge(); } });
  }

  private drawCustomEditorModal(
    ctx: CanvasRenderingContext2D,
    core: GameCore,
    res: ResourceManager,
    timeMs: number,
  ): void {
    const contentTop = this.vt + 4;
    const availH = this.vh - contentTop - 8;
    const sidePad = 12;
    const contentW = Math.min(390, this.vw - sidePad * 2);
    const leftX = (this.vw - contentW) / 2;

    // 1. Minimal Header Bar: [Back]  [Vault #N ▾]  [Segmented 4×4 | 5×5 | 6×6]
    const headY = contentTop;
    const backW = 56;
    this.fillRoundRect(ctx, leftX, headY + 2, backW, 28, 9, '#fef3c7', '#d9a42e', 1.3);
    const editorBackTex = res.get('icon-back');
    ctx.fillStyle = '#92400e';
    ctx.font = `800 12px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    if (editorBackTex) {
      this.drawAspectImage(ctx, editorBackTex, leftX + 13, headY + 16, 18, 18, 112, 112);
      ctx.fillText('返回', leftX + 37, headY + 16.5);
    } else {
      ctx.fillText('‹ 返回', leftX + backW / 2, headY + 16.5);
    }
    core.addRegion({ id: 'editor-close', x: leftX, y: headY, w: backW + 2, h: 32, onTap: () => core.closeEditor() });

    const segItemW = 38;
    const segW = segItemW * CUSTOM_GRID_SIZES.length;
    const segX = leftX + contentW - segW;
    const segY = headY + 2;
    const segH = 28;
    this.fillRoundRect(ctx, segX, segY, segW, segH, 9, '#f5ebd6', '#d6b88d', 1.2);
    CUSTOM_GRID_SIZES.forEach((sz, idx) => {
      const sx = segX + idx * segItemW;
      const active = core.editorDraft.size === sz;
      if (active) {
        this.fillRoundRect(ctx, sx + 2, segY + 2, segItemW - 4, segH - 4, 7, '#f59e0b', '#b45309', 1.1);
      } else if (idx > 0 && core.editorDraft.size !== CUSTOM_GRID_SIZES[idx - 1]) {
        ctx.strokeStyle = 'rgba(180, 132, 68, 0.28)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(sx, segY + 6);
        ctx.lineTo(sx, segY + segH - 6);
        ctx.stroke();
      }
      ctx.fillStyle = active ? '#ffffff' : '#78350f';
      ctx.font = `900 11px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(`${sz}×${sz}`, sx + segItemW / 2, headY + 16.5);
      core.addRegion({ id: `editor-size-${sz}`, x: sx, y: headY, w: segItemW, h: 32, onTap: () => core.setEditorSize(sz) });
    });

    const activeSlotNum = core.editorVault.activeSlot + 1;
    const vaultW = 82;
    const middleSpace = Math.max(vaultW + 4, segX - (leftX + backW));
    const vaultX = leftX + backW + (middleSpace - vaultW) / 2;
    this.fillRoundRect(ctx, vaultX, headY + 2, vaultW, 28, 9, '#f5f3ff', '#c4b5fd', 1.2);
    ctx.fillStyle = '#5b21b6';
    ctx.font = `800 11px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText(`${core.t('editorVaultSlotLabel', { slot: activeSlotNum })} ▾`, vaultX + vaultW / 2, headY + 16.5, vaultW - 8);
    core.addRegion({ id: 'editor-vault', x: vaultX, y: headY, w: vaultW, h: 32, onTap: () => core.openEditorVaultModal() });

    // 2. Quiet Single-Line Status (Zero boxed pills)
    const preview = core.editorPreview;
    const statusY = headY + 34;
    const statusH = 20;
    const sizeRole = core.t(
      core.editorDraft.size === 4
        ? 'editorSizeRole4'
        : core.editorDraft.size === 5
          ? 'editorSizeRole5'
          : 'editorSizeRole6',
    );
    const hasPower = preview.powerCount > 0;
    const hasBulb = preview.bulbCount > 0;
    const leakCount = preview.circuit.pitLeaks?.size ?? 0;
    const statusInfo = !hasPower
      ? { dot: '#ef4444', fg: '#991b1b', label: core.t('editorStatusLineNeedPower', { role: sizeRole }) }
      : !hasBulb
        ? { dot: '#ef4444', fg: '#991b1b', label: core.t('editorStatusLineNeedBulb', { role: sizeRole }) }
        : leakCount > 0
          ? { dot: '#ef4444', fg: '#991b1b', label: core.t('editorStatusLinePitLeak', { role: sizeRole }) }
          : preview.allLit
            ? { dot: '#10b981', fg: '#065f46', label: core.t('editorStatusLineSolved', { role: sizeRole }) }
            : preview.circuit.lit.size > 0
              ? {
                dot: '#f59e0b',
                fg: '#92400e',
                label: core.t('editorStatusLineLit', {
                  role: sizeRole,
                  lit: preview.circuit.lit.size,
                  total: preview.bulbCount,
                }),
              }
              : {
                dot: '#d97706',
                fg: '#78350f',
                label: core.t('editorStatusLineWait', { role: sizeRole, bulbs: preview.bulbCount }),
              };
    ctx.font = `700 11px ${FONT_FAMILY}`;
    const statusTextMaxW = contentW - 22;
    const statusTextW = Math.min(statusTextMaxW, ctx.measureText(statusInfo.label).width);
    const statusCenterY = statusY + statusH / 2 + 0.5;
    const dotX = leftX + (contentW - statusTextW) / 2 - 7;
    ctx.fillStyle = statusInfo.dot;
    ctx.beginPath();
    ctx.arc(dotX, statusCenterY - 0.5, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = statusInfo.fg;
    ctx.textAlign = 'center';
    ctx.fillText(statusInfo.label, leftX + contentW / 2 + 4, statusCenterY, statusTextMaxW);

    // 3. Spacious Interactive Blueprint Board (Warm Wooden Tray)
    const stripH = 28;
    const gridH = 82;
    const actH = 40;
    const fixedBelowH = 8 + stripH + 8 + gridH + 10 + actH + 4;
    const boardTopMin = statusY + statusH + 6;
    const maxBoardH = availH - (boardTopMin - contentTop) - fixedBelowH;
    const boardSide = Math.max(210, Math.min(contentW - 6, maxBoardH, 368));
    const extraVert = Math.max(0, maxBoardH - boardSide);
    const boardY = boardTopMin + Math.floor(extraVert * 0.42);
    const boardX = (this.vw - boardSide) / 2;

    this.fillRoundRect(ctx, boardX, boardY + 3, boardSide, boardSide, 12, 'rgba(120, 53, 15, 0.28)');
    this.fillRoundRect(ctx, boardX, boardY, boardSide, boardSide, 12, '#fffdf5', '#d9a42e', 2.2);
    this.drawEditorBoard(ctx, core, res, boardX + 8, boardY + 8, boardSide - 16, timeMs);

    // 4. Compact Tool Strip: Segmented [Base | Adv] + Utility Actions [Rotate] [Inspire] [Clear]
    const stripY = boardY + boardSide + 8;
    const advCount = core.editorDraft.cells.filter((c) => tileHasAdvancedMechanic(c)).length;
    const segTabW = 114;
    const segItemTabW = segTabW / 2;
    this.fillRoundRect(ctx, leftX, stripY, segTabW, stripH, 9, '#f5ebd6', '#d6b88d', 1.2);
    const palTabs: { id: string; tab: 'base' | 'adv'; label: string }[] = [
      { id: 'editor-pal-tab-base', tab: 'base', label: core.t('editorPalTabBase') },
      {
        id: 'editor-pal-tab-adv',
        tab: 'adv',
        label: advCount > 0 ? `${core.t('editorPalTabAdv')}·${advCount}` : core.t('editorPalTabAdv'),
      },
    ];
    palTabs.forEach((pt, idx) => {
      const tx = leftX + idx * segItemTabW;
      const active = core.editorPaletteTab === pt.tab;
      const isAdvTab = pt.tab === 'adv';
      if (active) {
        this.fillRoundRect(
          ctx, tx + 2, stripY + 2, segItemTabW - 4, stripH - 4, 7,
          isAdvTab ? '#7c3aed' : '#d97706',
          isAdvTab ? '#5b21b6' : '#92400e',
          1.1,
        );
      }
      ctx.fillStyle = active ? '#ffffff' : isAdvTab ? '#6d28d9' : '#78350f';
      ctx.font = `900 10.5px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(pt.label, tx + segItemTabW / 2, stripY + stripH / 2 + 0.5, segItemTabW - 6);
      core.addRegion({ id: pt.id, x: tx, y: stripY, w: segItemTabW, h: stripH, onTap: () => core.setEditorPaletteTab(pt.tab) });
    });

    const utilGap = 5;
    const clearUtilW = 46;
    const inspUtilW = 58;
    const rotUtilW = 58;
    const utilStartX = leftX + contentW - (rotUtilW + inspUtilW + clearUtilW + utilGap * 2);
    const isAdv = core.editorPaletteTab === 'adv';
    const rotSelected = core.editorTool === 'rotate';
    const utilButtons: {
      id: string;
      x: number;
      w: number;
      label: string;
      bg: string;
      border: string;
      fg: string;
      bw: number;
      onTap: () => void;
    }[] = [
      {
        id: 'editor-tool-rotate',
        x: utilStartX,
        w: rotUtilW,
        label: `↻ ${core.t('editorToolRotate')}`,
        bg: rotSelected ? '#fef3c7' : '#fffdf7',
        border: rotSelected ? '#d97706' : '#dcc7a1',
        fg: rotSelected ? '#92400e' : '#5b3a1a',
        bw: rotSelected ? 1.8 : 1.1,
        onTap: () => core.setEditorTool('rotate'),
      },
      {
        id: isAdv ? 'editor-random-adv' : 'editor-random',
        x: utilStartX + rotUtilW + utilGap,
        w: inspUtilW,
        label: `✦ ${core.t('editorToolRandom')}`,
        bg: isAdv ? '#f5f3ff' : '#ecfdf5',
        border: isAdv ? '#8b5cf6' : '#10b981',
        fg: isAdv ? '#5b21b6' : '#065f46',
        bw: 1.2,
        onTap: () => core.randomizeEditor(isAdv),
      },
      {
        id: 'editor-clear',
        x: utilStartX + rotUtilW + inspUtilW + utilGap * 2,
        w: clearUtilW,
        label: core.t('editorClearBtn'),
        bg: '#f5f0e6',
        border: '#c4b59d',
        fg: '#5b421f',
        bw: 1.1,
        onTap: () => core.clearEditor(),
      },
    ];
    utilButtons.forEach((ub) => {
      this.fillRoundRect(ctx, ub.x, stripY, ub.w, stripH, 8, ub.bg, ub.border, ub.bw);
      ctx.fillStyle = ub.fg;
      ctx.font = `800 10.5px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(ub.label, ub.x + ub.w / 2, stripY + stripH / 2 + 0.5, ub.w - 6);
      core.addRegion({ id: ub.id, x: ub.x, y: stripY, w: ub.w, h: stripH, onTap: ub.onTap });
    });

    // 5. Clean Palette Grid (2x6 Base Components OR 1x5 Smart Cycling Mechanics + Helper Line)
    const palY = stripY + stripH + 8;

    if (!isAdv) {
      const palCols = 6;
      const palGap = 5;
      const palW = (contentW - palGap * (palCols - 1)) / palCols;
      const baseEntries: { id: string; kind: EditorTool; label: string }[] = [
        { id: 'editor-tool-power', kind: 'power', label: core.t('editorToolPower') },
        { id: 'editor-tool-bulb', kind: 'bulb', label: core.t('editorToolBulb') },
        { id: 'editor-tool-straight', kind: 'straight', label: core.t('editorToolStraight') },
        { id: 'editor-tool-elbow', kind: 'elbow', label: core.t('editorToolElbow') },
        { id: 'editor-tool-tee', kind: 'tee', label: core.t('editorToolTee') },
        { id: 'editor-tool-cross', kind: 'cross', label: core.t('editorToolCross') },
        { id: 'editor-tool-bridge', kind: 'bridge', label: core.t('editorToolBridge') },
        { id: 'editor-tool-oneWay', kind: 'oneWay', label: core.t('editorToolOneWay') },
        { id: 'editor-tool-rock', kind: 'rock', label: core.t('editorToolRock') },
        { id: 'editor-tool-pit', kind: 'pit', label: core.t('editorToolPit') },
        { id: 'editor-tool-empty', kind: 'empty', label: core.t('editorToolEmpty') },
      ];
      const palH = 38;
      baseEntries.forEach((item, idx) => {
        const col = idx % palCols;
        const row = Math.floor(idx / palCols);
        const px = leftX + col * (palW + palGap);
        const py = palY + row * (palH + 6);
        const selected = core.editorTool === item.kind;
        if (selected) {
          this.fillRoundRect(ctx, px, py + 2, palW, palH, 9, 'rgba(217, 119, 6, 0.18)');
        }
        this.fillRoundRect(
          ctx, px, py, palW, palH, 9,
          selected ? '#fef3c7' : '#fffdf7',
          selected ? '#d97706' : '#e2d1b5',
          selected ? 2.1 : 1.1,
        );
        this.drawEditorPaletteGlyph(ctx, item.kind, px + palW / 2, py + 14, 15);
        ctx.fillStyle = selected ? '#92400e' : '#5b3a1a';
        ctx.font = `800 9.5px ${FONT_FAMILY}`;
        ctx.textAlign = 'center';
        ctx.fillText(item.label, px + palW / 2, py + 30.5, palW - 6);
        core.addRegion({
          id: item.id,
          x: px,
          y: py,
          w: palW,
          h: palH,
          onTap: () => core.setEditorTool(item.kind),
        });
      });
    } else {
      const palCols = 5;
      const palGap = 6;
      const palW = (contentW - palGap * (palCols - 1)) / palCols;
      const advEntries: { id: string; kind: EditorTool; label: string }[] = [
        { id: 'editor-tool-lock', kind: 'lock', label: core.t('editorToolLock') },
        { id: 'editor-tool-link', kind: 'link', label: core.t('editorToolLink') },
        { id: 'editor-tool-switch', kind: 'switch', label: core.t('editorToolSwitch') },
        { id: 'editor-tool-gate', kind: 'gate', label: core.t('editorToolGate') },
        { id: 'editor-tool-clearMod', kind: 'clearMod', label: core.t('editorToolClearMod') },
      ];
      const palH = 52;
      advEntries.forEach((item, col) => {
        const px = leftX + col * (palW + palGap);
        const py = palY;
        const selected =
          core.editorTool === item.kind
          || (item.kind === 'link' && (core.editorTool === 'link1' || core.editorTool === 'link2'))
          || (item.kind === 'switch' && (core.editorTool === 'switch1' || core.editorTool === 'switch2'))
          || (item.kind === 'gate' && (core.editorTool === 'gate1' || core.editorTool === 'gate2'));
        if (selected) {
          this.fillRoundRect(ctx, px, py + 2, palW, palH, 10, 'rgba(124, 58, 237, 0.18)');
        }
        this.fillRoundRect(
          ctx, px, py, palW, palH, 10,
          selected ? '#f5f3ff' : '#fffdf7',
          selected ? '#7c3aed' : '#e2d1b5',
          selected ? 2.1 : 1.1,
        );
        this.drawEditorPaletteGlyph(ctx, item.kind, px + palW / 2, py + 19, 18);
        ctx.fillStyle = selected ? '#5b21b6' : '#5b3a1a';
        ctx.font = `800 10.5px ${FONT_FAMILY}`;
        ctx.textAlign = 'center';
        ctx.fillText(item.label, px + palW / 2, py + 40, palW - 6);
        core.addRegion({
          id: item.id,
          x: px,
          y: py,
          w: palW,
          h: palH,
          onTap: () => core.setEditorTool(item.kind),
        });
      });

      const helperKey =
        core.editorTool === 'rotate'
          ? 'editorRotateHint'
          : core.editorTool === 'link' || core.editorTool === 'link1' || core.editorTool === 'link2'
            ? 'editorAdvHintLink'
            : core.editorTool === 'switch' || core.editorTool === 'switch1' || core.editorTool === 'switch2'
              ? 'editorAdvHintSwitch'
              : core.editorTool === 'gate' || core.editorTool === 'gate1' || core.editorTool === 'gate2'
                ? 'editorAdvHintGate'
                : core.editorTool === 'clearMod'
                  ? 'editorAdvHintClear'
                  : 'editorAdvHintLock';
      ctx.fillStyle = core.editorTool === 'rotate' ? '#92400e' : '#5b21b6';
      ctx.font = `700 10.5px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(core.t(helperKey), leftX + contentW / 2, palY + palH + 17, contentW - 8);
    }

    // 6. Clean 3-Button Primary Dock (Test / 60s Blitz / Share & Import Hub)
    const actY = palY + gridH + 10;
    const actGap = 8;
    const usableW = contentW - actGap * 2;
    const testW = Math.round(usableW * 0.30);
    const blitzW = Math.round(usableW * 0.33);
    const hubW = usableW - testW - blitzW;
    const hasCode = Boolean(core.editorShareCode);
    const dockButtons: {
      id: string;
      w: number;
      label: string;
      bg: string;
      border: string;
      fg: string;
      borderWidth?: number;
      onTap: () => void;
    }[] = [
      {
        id: 'editor-test',
        w: testW,
        label: core.t('editorTestBtn'),
        bg: '#fffbeb',
        border: '#d9a42e',
        fg: '#78350f',
        onTap: () => core.testPlayCustomLevel(),
      },
      {
        id: 'editor-blitz',
        w: blitzW,
        label: `⚡ ${core.t('editorBlitzTestBtn')}`,
        bg: core.editorDraft.size === 4 ? '#fde68a' : '#fef3c7',
        border: '#f59e0b',
        fg: '#92400e',
        borderWidth: core.editorDraft.size === 4 ? 1.9 : 1.4,
        onTap: () => core.testPlayCustomBlitzLevel(),
      },
      {
        id: 'editor-code-hub',
        w: hubW,
        label: core.t(hasCode ? 'editorHubReadyBtn' : 'editorHubBtn'),
        bg: hasCode ? '#ffd452' : '#fef3c7',
        border: hasCode ? '#bd8619' : '#d97706',
        fg: hasCode ? '#6f460d' : '#78350f',
        borderWidth: hasCode ? 1.8 : 1.4,
        onTap: () => core.openEditorCodeHub(),
      },
    ];
    let curX = leftX;
    dockButtons.forEach((btn) => {
      this.fillRoundRect(ctx, curX, actY + 2, btn.w, actH, 10, 'rgba(120, 53, 15, 0.14)');
      this.fillRoundRect(ctx, curX, actY, btn.w, actH, 10, btn.bg, btn.border, btn.borderWidth ?? 1.4);
      ctx.fillStyle = btn.fg;
      ctx.font = `900 11.5px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(btn.label, curX + btn.w / 2, actY + actH / 2 + 0.5, btn.w - 8);
      core.addRegion({ id: btn.id, x: curX, y: actY, w: btn.w, h: actH, onTap: btn.onTap });
      curX += btn.w + actGap;
    });

    // 7. Unified Zero-DOM Editor Guide / Rules / Share & Import / Vault Sub-Modals
    if (core.editorRulesModalOpen) {
      this.drawEditorRulesSubModal(ctx, core);
    } else if (core.editorGuideModalOpen) {
      this.drawEditorGuideSubModal(ctx, core);
    } else if (core.editorCodeModalOpen) {
      this.drawEditorCodeSubModal(ctx, core);
    } else if (core.editorVaultModalOpen) {
      this.drawEditorVaultSubModal(ctx, core);
    }
  }

  private drawEditorBoard(
    ctx: CanvasRenderingContext2D,
    core: GameCore,
    res: ResourceManager,
    bx: number,
    by: number,
    boardSide: number,
    timeMs: number,
  ): void {
    const preview = core.editorPreview;
    const level = preview.level;
    const size = level.size;
    const gap = Math.max(3, Math.min(6, boardSide * 0.016));
    const cellSize = (boardSide - gap * (size - 1)) / size;
    const stride = cellSize + gap;
    const positions = level.tiles.map((_t, index) => ({
      x: bx + (index % size) * stride + cellSize / 2,
      y: by + Math.floor(index / size) * stride + cellSize / 2,
    }));
    const unit = (cellSize * geometry.displayScale) / geometry.textureSize;
    const face = (geometry.center - geometry.faceInset - 1) * unit;
    const faceGlow = (geometry.center - geometry.faceInset) * unit;

    const connectedNeighbor = (idx: number, dirIdx: number): number | null => {
      const next = neighbor(idx, dirIdx, size);
      const d = DIRECTIONS[dirIdx];
      return next !== null
        && (preview.circuit.masks[idx] & d.bit)
        && (preview.circuit.masks[next] & d.opposite)
        ? next
        : null;
    };

    // Copper joins
    positions.forEach((at, idx) => {
      DIRECTIONS.forEach((d, dirIdx) => {
        const next = connectedNeighbor(idx, dirIdx);
        if (next === null || next < idx) return;
        const other = positions[next];
        const ax = at.x + d.dx * face;
        const ay = at.y + d.dy * face;
        const obx = other.x - d.dx * face;
        const oby = other.y - d.dy * face;
        ctx.lineCap = 'butt';
        ctx.strokeStyle = '#5b3a1a';
        ctx.lineWidth = geometry.collarWidth * unit;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(obx, oby);
        ctx.stroke();
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = (geometry.collarWidth - 4) * unit;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(obx, oby);
        ctx.stroke();
      });
    });

    // Tiles
    level.tiles.forEach((tile, idx) => {
      const at = positions[idx];
      let texKey = `tile-${tile.kind}`;
      if (tile.kind === 'bulb' || tile.kind === 'bridge' || tile.kind === 'rock' || tile.kind === 'pit') {
        texKey = 'tile-empty';
      } else if (tile.kind === 'oneWay') {
        texKey = 'tile-straight';
      }
      const tex = res.get(texKey);
      const drawDim = cellSize * geometry.displayScale;
      const angleDeg = tile.initial * 90;

      ctx.save();
      ctx.translate(at.x, at.y);
      if (tile.kind === 'empty') ctx.globalAlpha = 0.48;
      else if (tile.kind === 'bulb') ctx.globalAlpha = 0.92;
      else if (tile.kind === 'bridge') ctx.globalAlpha = 0.75;
      else if (tile.kind === 'rock') ctx.globalAlpha = 0.88;
      else if (tile.kind === 'pit') ctx.globalAlpha = 0.72;
      ctx.rotate((angleDeg * Math.PI) / 180);
      if (tex) ctx.drawImage(tex, -drawDim / 2, -drawDim / 2, drawDim, drawDim);
      ctx.restore();

      if (tile.kind === 'empty') {
        ctx.save();
        ctx.strokeStyle = 'rgba(180, 83, 9, 0.28)';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([4, 3]);
        this.roundRectPath(ctx, at.x - cellSize * 0.44, at.y - cellSize * 0.44, cellSize * 0.88, cellSize * 0.88, 6);
        ctx.stroke();
        ctx.restore();
      } else if (tile.kind === 'bulb') {
        const isLit = preview.circuit.lit.has(idx);
        ctx.save();
        ctx.translate(at.x, at.y);
        const portBottom = (geometry.center - geometry.faceInset) * unit;
        const collarTop = cellSize * 0.14;
        ctx.lineCap = 'butt';
        ctx.strokeStyle = '#5b3a1a';
        ctx.lineWidth = geometry.collarWidth * unit;
        ctx.beginPath();
        ctx.moveTo(0, portBottom);
        ctx.lineTo(0, collarTop);
        ctx.stroke();
        ctx.strokeStyle = isLit ? '#f6b952' : '#f59e0b';
        ctx.lineWidth = (geometry.collarWidth - 5) * unit;
        ctx.beginPath();
        ctx.moveTo(0, portBottom);
        ctx.lineTo(0, collarTop);
        ctx.stroke();
        ctx.restore();
        this.drawDesignerBulb(ctx, at.x, at.y, cellSize, core.session.progress.skin, isLit, timeMs);
      } else if (tile.kind === 'bridge') {
        this.drawBridgeLower(ctx, at.x, at.y, cellSize);
      } else if (tile.kind === 'rock') {
        this.drawRockTile(ctx, at.x, at.y, cellSize, false);
      } else if (tile.kind === 'pit') {
        const leaking = preview.circuit.pitLeaks?.has(idx) ?? false;
        this.drawPitTile(ctx, at.x, at.y, cellSize, false, timeMs, leaking, core.t('pitLeakWarning'));
      }

      if (core.editorTool === 'rotate' && (tile.kind === 'straight' || tile.kind === 'elbow' || tile.kind === 'tee' || tile.kind === 'bridge' || tile.kind === 'oneWay')) {
        ctx.save();
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.72)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([4, 3]);
        this.roundRectPath(ctx, at.x - cellSize * 0.46, at.y - cellSize * 0.46, cellSize * 0.92, cellSize * 0.92, 6);
        ctx.stroke();
        ctx.restore();
      }

      core.addRegion({
        id: `editor-cell-${idx}`,
        x: at.x - cellSize / 2,
        y: at.y - cellSize / 2,
        w: cellSize,
        h: cellSize,
        onTap: () => core.tapEditorCell(idx),
      });
    });

    // Live powered wire glow
    for (const idx of preview.circuit.powered) {
      const tile = level.tiles[idx];
      const at = positions[idx];
      const mask = preview.circuit.masks[idx];
      if (!at || tile.kind === 'bulb' || tile.kind === 'power') continue;
      const extent = (ord: number) => (connectedNeighbor(idx, ord) === null ? faceGlow : stride / 2);
      if (tile.kind === 'bridge') {
        const ch = preview.circuit.poweredChannels.get(idx);
        if (ch?.h) {
          this.drawGlowLine(ctx, at, [{ x: -extent(3), y: 0 }, { x: extent(1), y: 0 }], cellSize, idx * 0.163 + 0.11, timeMs, 'gold');
        }
        continue;
      }
      if (tile.kind === 'elbow') {
        const radius = geometry.elbowRadius * unit;
        const rot = tile.initial;
        const pts: { x: number; y: number }[] = [{ x: extent((1 + rot) % 4), y: 0 }, { x: radius, y: 0 }];
        for (let step = 1; step <= 14; step++) {
          const t = step / 14;
          pts.push({ x: (1 - t) ** 2 * radius, y: t ** 2 * radius });
        }
        pts.push({ x: 0, y: extent((2 + rot) % 4) });
        const rad = (rot * Math.PI) / 2;
        const rotPts = pts.map((pt) => ({
          x: pt.x * Math.cos(rad) - pt.y * Math.sin(rad),
          y: pt.x * Math.sin(rad) + pt.y * Math.cos(rad),
        }));
        this.drawGlowLine(ctx, at, rotPts, cellSize, idx * 0.163, timeMs, 'gold');
      } else {
        DIRECTIONS.forEach((d, ord) => {
          if (mask & d.bit) {
            this.drawGlowLine(ctx, at, [{ x: 0, y: 0 }, { x: d.dx * extent(ord), y: d.dy * extent(ord) }], cellSize, idx * 0.163 + ord * 0.29, timeMs, 'gold');
          }
        });
      }
    }

    // Live pit ground-fault leakage arcs on editor preview board
    if (preview.circuit.leakEdges?.length) {
      const leakPulse = 0.55 + 0.45 * Math.sin(timeMs / 95);
      for (const [wireIdx, pitIdx] of preview.circuit.leakEdges) {
        const pa = positions[wireIdx];
        const pb = positions[pitIdx];
        if (!pa || !pb) continue;
        const dx = pb.x - pa.x;
        const dy = pb.y - pa.y;
        const len = Math.max(1, Math.hypot(dx, dy));
        const nx = -dy / len;
        const ny = dx / len;
        const startX = pa.x + dx * 0.36;
        const startY = pa.y + dy * 0.36;
        const endX = pa.x + dx * 0.72;
        const endY = pa.y + dy * 0.72;
        const jitter = Math.sin(timeMs / 48 + wireIdx * 1.7) * Math.max(2.5, cellSize * 0.08);
        const midX = (startX + endX) / 2 + nx * jitter;
        const midY = (startY + endY) / 2 + ny * jitter;

        ctx.save();
        ctx.lineCap = 'round';
        ctx.strokeStyle = `rgba(239, 68, 68, ${0.42 + 0.42 * leakPulse})`;
        ctx.lineWidth = Math.max(4.5, cellSize * 0.11);
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.lineTo(midX, midY);
        ctx.lineTo(endX, endY);
        ctx.stroke();

        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = Math.max(1.8, cellSize * 0.042);
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.lineTo(midX, midY);
        ctx.lineTo(endX, endY);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Bridge upper + oneWay gates + port arrows + v2 mechanic badges
    level.tiles.forEach((tile, idx) => {
      const at = positions[idx];
      if (tile.kind === 'bridge') {
        this.drawBridgeUpper(ctx, at.x, at.y, cellSize);
        const ch = preview.circuit.poweredChannels.get(idx);
        if (ch?.v && preview.circuit.powered.has(idx)) {
          const extent = (ord: number) => (connectedNeighbor(idx, ord) === null ? faceGlow : stride / 2);
          this.drawGlowLine(ctx, at, [{ x: 0, y: -extent(0) }, { x: 0, y: extent(2) }], cellSize, idx * 0.163 + 0.53, timeMs, 'gold');
        }
      } else if (tile.kind === 'oneWay') {
        this.drawOneWayGate(ctx, at.x, at.y, cellSize, tile.initial * 90, preview.circuit.powered.has(idx), timeMs);
      } else if (tile.kind === 'power' || tile.kind === 'bulb') {
        this.drawPortArrow(ctx, at.x, at.y, cellSize, tile.kind);
      }
      if (tile.switchId !== undefined) {
        const lit = preview.circuit.litSwitches?.has(tile.switchId) ?? false;
        this.drawSwitchTriggerBadge(ctx, at.x, at.y, cellSize, tile.switchId, lit, timeMs);
      }
      if (tile.gateId !== undefined) {
        const open = preview.circuit.openGates?.has(tile.gateId) ?? false;
        this.drawRelayGateBadge(ctx, at.x, at.y, cellSize, tile.gateId, open, timeMs);
      }
      if (tile.locked) {
        this.drawLockedBadge(ctx, at.x, at.y, cellSize, false);
      }
      if (tile.linkGroup) {
        this.drawLinkBadge(ctx, at.x, at.y, cellSize, tile.linkGroup, tile.linkDir === -1);
      }
    });

    // Link-group co-rings & dashed arcs on editor preview board
    const linkGroups = new Map<number, number[]>();
    level.tiles.forEach((tile, idx) => {
      if (tile.linkGroup && tile.linkGroup > 0) {
        const list = linkGroups.get(tile.linkGroup) ?? [];
        list.push(idx);
        linkGroups.set(tile.linkGroup, list);
      }
    });
    for (const [group, groupCells] of linkGroups) {
      const color = LINK_COLORS[(group - 1) % LINK_COLORS.length];
      ctx.save();
      for (const cIdx of groupCells) {
        const at = positions[cIdx];
        if (!at) continue;
        const isReverse = level.tiles[cIdx]?.linkDir === -1;
        ctx.strokeStyle = isReverse ? '#f472b6' : color;
        ctx.lineWidth = groupCells.length === 1 ? 1.8 : 2.1;
        ctx.globalAlpha = groupCells.length === 1 ? 0.6 : 0.78;
        if (groupCells.length === 1) ctx.setLineDash([4, 3]);
        else ctx.setLineDash([]);
        this.roundRectPath(ctx, at.x - cellSize * 0.48, at.y - cellSize * 0.48, cellSize * 0.96, cellSize * 0.96, 7);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      if (groupCells.length >= 2) {
        for (let i = 0; i + 1 < groupCells.length; i++) {
          const pa = positions[groupCells[i]];
          const pb = positions[groupCells[i + 1]];
          if (!pa || !pb) continue;
          const mx0 = (pa.x + pb.x) / 2;
          const my0 = (pa.y + pb.y) / 2;
          const dx0 = pb.x - pa.x;
          const dy0 = pb.y - pa.y;
          const len = Math.max(1, Math.hypot(dx0, dy0));
          const arcLift = Math.min(22, len * 0.18);
          const cx0 = mx0 + (-dy0 / len) * arcLift;
          const cy0 = my0 + (dx0 / len) * arcLift;
          ctx.lineCap = 'round';
          ctx.strokeStyle = color;
          ctx.globalAlpha = 0.76;
          ctx.lineWidth = 2;
          ctx.setLineDash([5, 4]);
          ctx.lineDashOffset = -(timeMs / 32);
          ctx.beginPath();
          ctx.moveTo(pa.x, pa.y);
          ctx.quadraticCurveTo(cx0, cy0, pb.x, pb.y);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }
      ctx.restore();
    }

    // Switch S <-> Gate G pairing arcs on editor preview board
    for (const pairId of [1, 2]) {
      const switchCells: number[] = [];
      const gateCells: number[] = [];
      level.tiles.forEach((tile, idx) => {
        if (tile.switchId === pairId) switchCells.push(idx);
        if (tile.gateId === pairId) gateCells.push(idx);
      });
      if (switchCells.length === 0 || gateCells.length === 0) continue;
      const isLit = preview.circuit.litSwitches?.has(pairId) ?? false;
      const strokeColor = isLit ? '#10b981' : pairId === 1 ? '#f59e0b' : '#06b6d4';
      ctx.save();
      for (const sIdx of switchCells) {
        const pa = positions[sIdx];
        if (!pa) continue;
        for (const gIdx of gateCells) {
          const pb = positions[gIdx];
          if (!pb) continue;
          const mx0 = (pa.x + pb.x) / 2;
          const my0 = (pa.y + pb.y) / 2;
          const dx0 = pb.x - pa.x;
          const dy0 = pb.y - pa.y;
          const len = Math.max(1, Math.hypot(dx0, dy0));
          const arcLift = Math.min(26, len * 0.2);
          const cx0 = mx0 + (-dy0 / len) * arcLift;
          const cy0 = my0 + (dx0 / len) * arcLift;

          ctx.lineCap = 'round';
          ctx.strokeStyle = strokeColor;
          ctx.globalAlpha = 0.24;
          ctx.lineWidth = Math.max(5, cellSize * 0.12);
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.moveTo(pa.x, pa.y);
          ctx.quadraticCurveTo(cx0, cy0, pb.x, pb.y);
          ctx.stroke();

          ctx.globalAlpha = 0.88;
          ctx.lineWidth = 2.1;
          ctx.setLineDash([6, 4]);
          ctx.lineDashOffset = -(timeMs / 28);
          ctx.beginPath();
          ctx.moveTo(pa.x, pa.y);
          ctx.quadraticCurveTo(cx0, cy0, pb.x, pb.y);
          ctx.stroke();
          ctx.setLineDash([]);

          const bt = ((timeMs / 1000) * 1.05) % 1;
          const inv = 1 - bt;
          const bxDot = inv * inv * pa.x + 2 * inv * bt * cx0 + bt * bt * pb.x;
          const byDot = inv * inv * pa.y + 2 * inv * bt * cy0 + bt * bt * pb.y;
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(bxDot, byDot, Math.max(2.6, cellSize * 0.055), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }
  }

  private drawEditorPaletteGlyph(
    ctx: CanvasRenderingContext2D,
    kind: EditorTool | 'random' | 'randomAdv',
    cx: number,
    cy: number,
    size: number,
  ): void {
    const r = size * 0.45;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (kind === 'power') {
      drawUiIcon(ctx, 'bolt', 0, 0, size);
    } else if (kind === 'bulb') {
      drawUiIcon(ctx, 'hint', 0, 0, size);
    } else if (kind === 'lock') {
      this.drawLockBadgeIcon(ctx, 0, 0, size, { fill: '#fde047', stroke: '#92400e', accent: '#451a03' });
    } else if (kind === 'link') {
      ctx.fillStyle = LINK_COLORS[1];
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(r * 0.42, -r * 0.12, r * 0.72, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = LINK_COLORS[0];
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(-r * 0.28, r * 0.08, r * 0.85, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = `900 ${Math.round(size * 0.46)}px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(LINK_LABELS[0], -r * 0.28, r * 0.08 + 0.5);
    } else if (kind === 'link1' || kind === 'link2') {
      const idx = kind === 'link1' ? 0 : 1;
      const color = LINK_COLORS[idx];
      const label = LINK_LABELS[idx];
      ctx.fillStyle = color;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.05, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 ${Math.round(size * 0.56)}px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(label, 0, 0.5);
    } else if (kind === 'switch' || kind === 'switch1' || kind === 'switch2') {
      const id = kind === 'switch2' ? 2 : 1;
      const fill = id === 1 ? '#f59e0b' : '#06b6d4';
      const dr = r * 1.1;
      ctx.fillStyle = '#1e293b';
      ctx.strokeStyle = fill;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(0, -dr);
      ctx.lineTo(dr, 0);
      ctx.lineTo(0, dr);
      ctx.lineTo(-dr, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fef08a';
      ctx.font = `900 ${Math.round(size * 0.46)}px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(kind === 'switch' ? 'S' : `S${id}`, 0, 0.6);
    } else if (kind === 'gate' || kind === 'gate1' || kind === 'gate2') {
      const id = kind === 'gate2' ? 2 : 1;
      const border = id === 1 ? '#f59e0b' : '#06b6d4';
      this.fillRoundRect(ctx, -r * 1.1, -r * 0.78, r * 2.2, r * 1.56, 3.5, '#7c2d12', border, 1.6);
      ctx.fillStyle = '#fef08a';
      ctx.font = `900 ${Math.round(size * 0.48)}px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(kind === 'gate' ? 'G' : `G${id}`, 0, 0.6);
    } else if (kind === 'clearMod') {
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.9, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-r * 0.72, r * 0.72);
      ctx.lineTo(r * 0.72, -r * 0.72);
      ctx.stroke();
    } else if (kind === 'randomAdv') {
      drawUiIcon(ctx, 'sparkle', -2, 0.5, size * 0.88, { fill: '#c084fc', stroke: '#6b21a8', accent: '#fffbeb' });
      drawUiIcon(ctx, 'sparkle', 4.5, -4, size * 0.48, { fill: '#fde047', stroke: '#b45309', accent: '#ffffff' });
    } else if (kind === 'rock') {
      ctx.fillStyle = '#64748b';
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-r, r * 0.6);
      ctx.lineTo(-r * 0.4, -r * 0.75);
      ctx.lineTo(r * 0.45, -r * 0.8);
      ctx.lineTo(r, r * 0.45);
      ctx.lineTo(0, r * 0.85);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (kind === 'pit') {
      this.fillRoundRect(ctx, -r * 0.95, -r * 0.95, r * 1.9, r * 1.9, 3, '#0c1b29', '#38bdf8', 1.4);
      ctx.strokeStyle = '#7dd3fc';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-r * 0.42, -r * 0.25);
      ctx.lineTo(r * 0.42, -r * 0.25);
      ctx.moveTo(-r * 0.36, r * 0.28);
      ctx.lineTo(r * 0.36, r * 0.28);
      ctx.stroke();
    } else if (kind === 'empty') {
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([2.5, 2]);
      this.roundRectPath(ctx, -r * 0.85, -r * 0.85, r * 1.7, r * 1.7, 3);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(-r * 0.4, -r * 0.4);
      ctx.lineTo(r * 0.4, r * 0.4);
      ctx.moveTo(r * 0.4, -r * 0.4);
      ctx.lineTo(-r * 0.4, r * 0.4);
      ctx.stroke();
    } else if (kind === 'rotate') {
      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = 2.1;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.82, -Math.PI * 0.75, Math.PI * 0.7);
      ctx.stroke();
      ctx.fillStyle = '#d97706';
      ctx.beginPath();
      ctx.moveTo(r * 0.78, -r * 0.15);
      ctx.lineTo(r * 0.25, -r * 0.45);
      ctx.lineTo(r * 0.85, -r * 0.75);
      ctx.closePath();
      ctx.fill();
    } else if (kind === 'random') {
      drawUiIcon(ctx, 'sparkle', 0, 0, size);
    } else if (kind === 'bridge') {
      drawUiIcon(ctx, 'bridge', 0, 0, size);
    } else if (kind === 'oneWay') {
      drawUiIcon(ctx, 'arrow', 0, 0, size);
    } else {
      ctx.strokeStyle = '#1e4e78';
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      if (kind === 'straight') {
        ctx.moveTo(0, -r); ctx.lineTo(0, r);
      } else if (kind === 'elbow') {
        ctx.moveTo(r, 0); ctx.lineTo(0, 0); ctx.lineTo(0, r);
      } else if (kind === 'tee') {
        ctx.moveTo(-r, 0); ctx.lineTo(r, 0);
        ctx.moveTo(0, 0); ctx.lineTo(0, r);
      } else if (kind === 'cross') {
        ctx.moveTo(-r, 0); ctx.lineTo(r, 0);
        ctx.moveTo(0, -r); ctx.lineTo(0, r);
      }
      ctx.stroke();
      ctx.strokeStyle = '#e0a25c';
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawEditorCodeSubModal(ctx: CanvasRenderingContext2D, core: GameCore): void {
    ctx.fillStyle = 'rgba(91, 66, 31, 0.72)';
    ctx.fillRect(0, 0, this.vw, this.vh);
    core.addRegion({ id: 'editor-code-backdrop', x: 0, y: 0, w: this.vw, h: this.vh, cursor: 'default', onTap: () => {} });

    const mw = Math.min(352, this.vw - 20);
    const mh = Math.min(424, this.vh - this.vt - 20);
    const mx = (this.vw - mw) / 2;
    const my = Math.max(this.vt + 10, (this.vh + this.vt - mh) / 2);

    this.fillRoundRect(ctx, mx, my + 5, mw, mh, 16, 'rgba(120, 53, 15, 0.3)');
    this.fillRoundRect(ctx, mx, my, mw, mh, 16, '#fefae0', '#d9a42e', 2.2);

    // Header
    const rulesW = 42;
    const rulesX = mx + 12;
    this.fillRoundRect(ctx, rulesX, my + 10, rulesW, 24, 8, '#fffbeb', '#d97706', 1.2);
    ctx.fillStyle = '#92400e';
    ctx.font = `800 10.5px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText(core.t('editorRulesEntryBtn'), rulesX + rulesW / 2, my + 22.5);
    core.addRegion({ id: 'editor-code-rules', x: rulesX - 2, y: my + 6, w: rulesW + 4, h: 32, onTap: () => core.openEditorRulesModal() });

    ctx.textAlign = 'center';
    ctx.fillStyle = '#5b3a1a';
    ctx.font = `900 16.5px ${FONT_FAMILY}`;
    ctx.fillText(core.t('editorHubModalTitle'), mx + mw / 2, my + 22, mw - 120);

    this.drawFeltCloseCornerIcon(ctx, mx + mw - 25, my + 22, 24);
    core.addRegion({ id: 'editor-code-close-top', x: mx + mw - 42, y: my + 5, w: 34, h: 34, onTap: () => core.closeEditorCodeModal() });

    const boxX = mx + 14;
    const boxW = mw - 28;

    // Unified 2-Tab Switcher: Share My Blueprint | Challenge Friend Code
    const tabY = my + 42;
    const tabH = 30;
    const tabGap = 6;
    const tabW = (boxW - tabGap) / 2;
    const tabs: { id: string; tab: 'share' | 'import'; label: string }[] = [
      { id: 'editor-code-tab-share', tab: 'share', label: core.t('editorTabShare') },
      { id: 'editor-code-tab-import', tab: 'import', label: core.t('editorTabImport') },
    ];
    tabs.forEach((item, idx) => {
      const tx = boxX + idx * (tabW + tabGap);
      const active = core.editorCodeModalTab === item.tab;
      this.fillRoundRect(
        ctx, tx, tabY, tabW, tabH, 9,
        active ? '#f59e0b' : '#fffdf5',
        active ? '#b45309' : '#e2d1b5',
        active ? 1.8 : 1.2,
      );
      ctx.fillStyle = active ? '#ffffff' : '#78350f';
      ctx.font = `900 11.5px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(item.label, tx + tabW / 2, tabY + tabH / 2 + 0.5, tabW - 10);
      core.addRegion({
        id: item.id,
        x: tx,
        y: tabY,
        w: tabW,
        h: tabH,
        onTap: () => core.setEditorCodeModalTab(item.tab),
      });
    });

    const footY = my + mh - 56;
    const footH = 42;

    if (core.editorCodeModalTab === 'share') {
      const preview = core.editorPreview;
      const roleKey = core.editorDraft.size === 4
        ? 'editorSizeRole4'
        : core.editorDraft.size === 5
          ? 'editorSizeRole5'
          : 'editorSizeRole6';
      const wireCount = core.editorDraft.cells.filter((c) => c.kind !== 'empty' && c.kind !== 'power' && c.kind !== 'bulb' && c.kind !== 'rock').length;
      const code = core.editorShareCode;
      const issue = code ? null : core.getEditorCompileIssue();

      // Blueprint summary card
      const sumY = my + 82;
      const sumH = 74;
      this.fillRoundRect(ctx, boxX, sumY, boxW, sumH, 10, '#fffdf5', '#e2d1b5', 1.3);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#5b3a1a';
      ctx.font = `900 12px ${FONT_FAMILY}`;
      ctx.fillText(
        core.t('editorShareSummaryMeta', { role: core.t(roleKey), bulbs: preview.bulbCount, wires: wireCount }),
        mx + mw / 2,
        sumY + 21,
        boxW - 16,
      );

      if (code) {
        ctx.fillStyle = '#059669';
        ctx.font = `800 11px ${FONT_FAMILY}`;
        const metaLine = core.editorShareBestMoves !== null
          ? core.t('editorShareCodeWithBest', { par: core.editorSharePar ?? 1, best: core.editorShareBestMoves })
          : core.t('editorShareCodeLabel', { par: core.editorSharePar ?? 1 });
        ctx.fillText(metaLine, mx + mw / 2, sumY + 42, boxW - 16);
      } else {
        ctx.fillStyle = '#b45309';
        ctx.font = `800 10.5px ${FONT_FAMILY}`;
        ctx.fillText(issue ?? core.t('editorShareEmptyCode'), mx + mw / 2, sumY + 42, boxW - 16);
      }

      ctx.fillStyle = '#92400e';
      ctx.font = `700 9.5px ${FONT_FAMILY}`;
      ctx.fillText(core.t('editorShareNeedPlayHint'), mx + mw / 2, sumY + 60, boxW - 14);

      // Share code showcase box (or local-only degradation notice when security check fails/offline)
      const degraded = core.ugcShareDegradedReason;
      if (degraded !== null) {
        const degY = my + 164;
        const degH = 128;
        this.fillRoundRect(ctx, boxX, degY, boxW, degH, 12, '#fef2f2', '#f87171', 1.6);
        ctx.fillStyle = '#991b1b';
        ctx.font = `900 13px ${FONT_FAMILY}`;
        ctx.textAlign = 'center';
        ctx.fillText(core.t('ugcSecDegradedCardTitle'), mx + mw / 2, degY + 26, boxW - 20);
        ctx.fillStyle = '#7f1d1d';
        ctx.font = `700 10.5px ${FONT_FAMILY}`;
        this.drawWrappedText(
          ctx,
          core.t(degraded === 'rejected' ? 'ugcSecRejectedCardDesc' : 'ugcSecDegradedCardDesc'),
          mx + mw / 2,
          degY + 76,
          boxW - 24,
          16,
          4,
        );

        const localY = my + 302;
        const localH = 42;
        this.fillRoundRect(ctx, boxX, localY, boxW, localH, 10, '#ecfdf5', '#10b981', 1.6);
        ctx.fillStyle = '#065f46';
        ctx.font = `900 13px ${FONT_FAMILY}`;
        ctx.fillText(core.t('ugcLocalPlayBtn'), mx + mw / 2, localY + localH / 2 + 0.5, boxW - 16);
        core.addRegion({ id: 'editor-share-local-play', x: boxX, y: localY, w: boxW, h: localH, onTap: () => core.testPlayCustomLevel() });
      } else {
        const codeBoxY = my + 164;
        const codeBoxH = 84;
        this.fillRoundRect(
          ctx, boxX, codeBoxY, boxW, codeBoxH, 11,
          code ? '#fffbeb' : '#fef9e7',
          code ? '#f59e0b' : '#e2d1b5',
          1.6,
        );
        if (code) {
          ctx.fillStyle = '#92400e';
          ctx.font = `800 10px ${FONT_FAMILY}`;
          ctx.fillText(code.startsWith('CC2') ? '专属高阶 CC2 挑战码' : '专属 CC1 挑战码', mx + mw / 2, codeBoxY + 21, boxW - 16);
          ctx.fillStyle = '#5b3a1a';
          ctx.font = `900 13.5px ${FONT_FAMILY}`;
          this.drawWrappedText(ctx, formatCustomShareCode(code), mx + mw / 2, codeBoxY + 48, boxW - 20, 17, 3);
        } else {
          ctx.fillStyle = '#78350f';
          ctx.font = `900 12px ${FONT_FAMILY}`;
          ctx.fillText(core.t('editorShareEmptyCode'), mx + mw / 2, codeBoxY + 26, boxW - 18);
          ctx.fillStyle = '#92400e';
          ctx.font = `700 10px ${FONT_FAMILY}`;
          this.drawWrappedText(ctx, core.t('editorShareNeedBuildHint'), mx + mw / 2, codeBoxY + 50, boxW - 24, 14, 2);
        }

        // Generate / Refresh button (runs security gate before exposing share code)
        const genY = my + 256;
        const genH = 38;
        this.fillRoundRect(ctx, boxX, genY, boxW, genH, 10, '#fef3c7', '#d97706', 1.5);
        ctx.fillStyle = '#78350f';
        ctx.font = `900 12.5px ${FONT_FAMILY}`;
        ctx.fillText(core.t(code ? 'editorRegenerateBtn' : 'editorGenerateBtn'), mx + mw / 2, genY + genH / 2 + 0.5, boxW - 16);
        core.addRegion({ id: 'editor-generate', x: boxX, y: genY, w: boxW, h: genH, onTap: () => { void core.requestEditorShareCode(); } });

        // Copy + WeChat Share row
        const shareRowY = my + 302;
        const shareRowH = 42;
        const halfW = (boxW - 10) / 2;
        this.fillRoundRect(ctx, boxX, shareRowY, halfW, shareRowH, 10, '#fffbeb', '#d9a42e', 1.5);
        ctx.fillStyle = '#78350f';
        ctx.font = `900 12px ${FONT_FAMILY}`;
        ctx.fillText(core.t('editorCopyBtn'), boxX + halfW / 2, shareRowY + shareRowH / 2 + 0.5, halfW - 10);
        core.addRegion({ id: 'editor-copy', x: boxX, y: shareRowY, w: halfW, h: shareRowH, onTap: () => { void core.copyEditorShareCode(); } });

        const shareBtnX = boxX + halfW + 10;
        this.fillRoundRect(ctx, shareBtnX, shareRowY, halfW, shareRowH, 10, '#ffd452', '#bd8619', 1.8);
        ctx.fillStyle = '#6f460d';
        ctx.fillText(core.t('editorShareBtn'), shareBtnX + halfW / 2, shareRowY + shareRowH / 2 + 0.5, halfW - 10);
        core.addRegion({ id: 'editor-share', x: shareBtnX, y: shareRowY, w: halfW, h: shareRowH, onTap: () => { void core.shareCustomLevel(); } });
      }

      // Footer Close
      this.fillRoundRect(ctx, boxX, footY, boxW, footH, 10, '#f5f0e6', '#c4b59d', 1.4);
      ctx.fillStyle = '#5b421f';
      ctx.font = `900 13px ${FONT_FAMILY}`;
      ctx.fillText(core.t('editorBackEditBtn'), mx + mw / 2, footY + footH / 2 + 0.5, boxW - 16);
      core.addRegion({ id: 'editor-code-close', x: boxX, y: footY, w: boxW, h: footH, onTap: () => core.closeEditorCodeModal() });
      return;
    }

    // Import Tab: Formatted code preview box
    const boxY = my + 82;
    const boxH = 48;
    this.fillRoundRect(ctx, boxX, boxY, boxW, boxH, 10, '#fffdf5', '#d9a42e', 1.5);
    const raw = core.editorCodeInput;
    ctx.textAlign = 'center';
    if (raw) {
      ctx.fillStyle = '#78350f';
      ctx.font = `900 13px ${FONT_FAMILY}`;
      this.drawWrappedText(ctx, formatCustomShareCode(raw), mx + mw / 2, boxY + boxH / 2 + 1, boxW - 16, 16, 2);
    } else {
      ctx.fillStyle = '#a89f91';
      ctx.font = `700 11px ${FONT_FAMILY}`;
      ctx.fillText(core.t('editorCodePlaceholder'), mx + mw / 2, boxY + boxH / 2 + 1, boxW - 16);
    }

    // Status or error hint
    const statY = boxY + boxH + 13;
    const decoded = raw.length >= 6 ? decodeCustomLevel(raw) : null;
    ctx.font = `800 10.5px ${FONT_FAMILY}`;
    if (core.editorCodeError) {
      ctx.fillStyle = '#dc2626';
      ctx.fillText(core.editorCodeError, mx + mw / 2, statY, boxW);
    } else if (decoded && decoded.ok) {
      ctx.fillStyle = '#059669';
      const friendNote = decoded.creatorBestMoves !== null ? ` · 好友 ${decoded.creatorBestMoves} 步` : '';
      ctx.fillText(
        `✓ 已识别 ${decoded.level.size}×${decoded.level.size} · 参考 ≤ ${decoded.par} 步${friendNote}`,
        mx + mw / 2,
        statY,
        boxW,
      );
    } else {
      ctx.fillStyle = '#78350f';
      ctx.fillText(core.t('editorCodeModalSub'), mx + mw / 2, statY, boxW);
    }

    // Utility buttons: Paste / Backspace / Clear
    const utilY = statY + 12;
    const utilGap = 8;
    const utilW = (boxW - utilGap * 2) / 3;
    const utilH = 31;
    const utilBtns: { id: string; label: string; bg: string; border: string; fg: string; onTap: () => void }[] = [
      { id: 'editor-code-paste', label: core.t('editorCodePasteBtn'), bg: '#fef3c7', border: '#d97706', fg: '#78350f', onTap: () => { void core.pasteEditorCode(); } },
      { id: 'editor-code-backspace', label: core.t('editorCodeBackBtn'), bg: '#fff7ed', border: '#f59e0b', fg: '#9a3412', onTap: () => core.backspaceEditorCode() },
      { id: 'editor-code-clear', label: core.t('editorCodeClearBtn'), bg: '#f5f0e6', border: '#c4b59d', fg: '#5b421f', onTap: () => core.clearEditorCodeInput() },
    ];
    utilBtns.forEach((btn, idx) => {
      const ux = boxX + idx * (utilW + utilGap);
      this.fillRoundRect(ctx, ux, utilY, utilW, utilH, 8, btn.bg, btn.border, 1.3);
      ctx.fillStyle = btn.fg;
      ctx.font = `900 11px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(btn.label, ux + utilW / 2, utilY + utilH / 2 + 0.5, utilW - 8);
      core.addRegion({ id: btn.id, x: ux, y: utilY, w: utilW, h: utilH, onTap: btn.onTap });
    });

    // 32-key Base32 keypad (4 rows × 8 cols)
    const keys = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const keyCols = 8;
    const keyGap = 4;
    const keyW = (boxW - keyGap * (keyCols - 1)) / keyCols;
    const keyH = 35;
    const padY = utilY + utilH + 9;
    for (let i = 0; i < keys.length; i++) {
      const ch = keys[i];
      const col = i % keyCols;
      const row = Math.floor(i / keyCols);
      const kx = boxX + col * (keyW + keyGap);
      const ky = padY + row * (keyH + keyGap);
      this.fillRoundRect(ctx, kx, ky, keyW, keyH, 7, '#fffdf7', '#e2d1b5', 1.2);
      ctx.fillStyle = '#5b3a1a';
      ctx.font = `900 13px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(ch, kx + keyW / 2, ky + keyH / 2 + 0.5);
      core.addRegion({ id: `editor-key-${ch}`, x: kx, y: ky, w: keyW, h: keyH, onTap: () => core.appendEditorCodeChar(ch) });
    }

    // Bottom Cancel + Submit buttons
    const cancelW = 96;
    const submitW = boxW - cancelW - 10;
    this.fillRoundRect(ctx, boxX, footY, cancelW, footH, 10, '#f5f0e6', '#c4b59d', 1.4);
    ctx.fillStyle = '#5b421f';
    ctx.font = `900 13px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText(core.t('toolCancel'), boxX + cancelW / 2, footY + footH / 2 + 0.5);
    core.addRegion({ id: 'editor-code-close', x: boxX, y: footY, w: cancelW, h: footH, onTap: () => core.closeEditorCodeModal() });

    const subX = boxX + cancelW + 10;
    this.fillRoundRect(ctx, subX, footY, submitW, footH, 10, '#ffd452', '#bd8619', 1.8);
    ctx.fillStyle = '#6f460d';
    ctx.fillText(core.t('editorCodeSubmitBtn'), subX + submitW / 2, footY + footH / 2 + 0.5, submitW - 12);
    core.addRegion({ id: 'editor-code-submit', x: subX, y: footY, w: submitW, h: footH, onTap: () => core.submitEditorCode() });
  }

  private drawEditorVaultSubModal(ctx: CanvasRenderingContext2D, core: GameCore): void {
    ctx.fillStyle = 'rgba(91, 66, 31, 0.72)';
    ctx.fillRect(0, 0, this.vw, this.vh);
    core.addRegion({ id: 'editor-vault-backdrop', x: 0, y: 0, w: this.vw, h: this.vh, cursor: 'default', onTap: () => {} });

    const mw = Math.min(354, this.vw - 20);
    const mh = Math.min(448, this.vh - this.vt - 20);
    const mx = (this.vw - mw) / 2;
    const my = Math.max(this.vt + 10, (this.vh + this.vt - mh) / 2);

    this.fillRoundRect(ctx, mx, my + 5, mw, mh, 16, 'rgba(120, 53, 15, 0.3)');
    this.fillRoundRect(ctx, mx, my, mw, mh, 16, '#fefae0', '#d9a42e', 2.2);

    // Header
    ctx.textAlign = 'center';
    ctx.fillStyle = '#5b3a1a';
    ctx.font = `900 16px ${FONT_FAMILY}`;
    ctx.fillText(core.t('editorVaultTitle'), mx + mw / 2, my + 21);

    ctx.fillStyle = '#78350f';
    ctx.font = `700 10px ${FONT_FAMILY}`;
    ctx.fillText(core.t('editorVaultSub', { count: CUSTOM_DRAFT_SLOT_COUNT }), mx + mw / 2, my + 39, mw - 72);

    this.drawFeltCloseCornerIcon(ctx, mx + mw - 25, my + 22, 24);
    core.addRegion({ id: 'editor-vault-close-top', x: mx + mw - 42, y: my + 5, w: 34, h: 34, onTap: () => core.closeEditorVaultModal() });

    // 4 Blueprint Slot Cards
    const boxX = mx + 14;
    const boxW = mw - 28;
    const listTop = my + 54;
    const footH = 40;
    const footY = my + mh - footH - 12;
    const cardGap = 7;
    const cardH = Math.floor((footY - 10 - listTop - cardGap * (CUSTOM_DRAFT_SLOT_COUNT - 1)) / CUSTOM_DRAFT_SLOT_COUNT);

    core.editorVault.slots.slice(0, CUSTOM_DRAFT_SLOT_COUNT).forEach((slot, idx) => {
      const cy = listTop + idx * (cardH + cardGap);
      const isActive = idx === core.editorVault.activeSlot;
      const draft = slot.draft;
      const bulbCount = draft.cells.filter((c) => c.kind === 'bulb').length;
      const wireCount = draft.cells.filter(
        (c) => c.kind !== 'empty' && c.kind !== 'power' && c.kind !== 'bulb' && c.kind !== 'rock',
      ).length;
      const advCount = draft.cells.filter((c) => tileHasAdvancedMechanic(c)).length;
      const isBlank = wireCount === 0;
      const compiles = Boolean(slot.code);
      const roleKey = draft.size === 4
        ? 'editorSizeRole4'
        : draft.size === 5
          ? 'editorSizeRole5'
          : 'editorSizeRole6';

      this.fillRoundRect(
        ctx, boxX, cy, boxW, cardH, 11,
        isActive ? '#fffbeb' : '#fffdf6',
        isActive ? '#d97706' : '#e2d1b5',
        isActive ? 2 : 1.2,
      );

      // Right action column (strictly non-overlapping with left select area)
      const btnColW = 90;
      const btnAreaX = boxX + boxW - btnColW - 8;
      const selectW = btnAreaX - boxX - 4;
      core.addRegion({
        id: `editor-vault-select-${idx}`,
        x: boxX,
        y: cy,
        w: selectW,
        h: cardH,
        onTap: () => core.selectEditorVaultSlot(idx),
      });

      const badgeX = boxX + 10;
      const badgeY = cy + 9;
      this.fillRoundRect(
        ctx, badgeX, badgeY, 54, 20, 7,
        isActive ? '#f59e0b' : '#ede9fe',
        isActive ? '#b45309' : '#8b5cf6',
        1.2,
      );
      ctx.fillStyle = isActive ? '#ffffff' : '#5b21b6';
      ctx.font = `900 10px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(core.t('editorVaultSlotLabel', { slot: idx + 1 }), badgeX + 27, badgeY + 10.5);

      const pillX = badgeX + 59;
      this.fillRoundRect(ctx, pillX, badgeY, 68, 20, 7, '#fef3c7', '#f59e0b', 1);
      ctx.fillStyle = '#92400e';
      ctx.font = `800 9.5px ${FONT_FAMILY}`;
      ctx.fillText(core.t(roleKey), pillX + 34, badgeY + 10.5, 62);

      const tagX = pillX + 73;
      const tagText = isActive
        ? core.t('editorVaultActiveTag')
        : advCount > 0
          ? 'CC2机关'
          : compiles
            ? 'CC1经典'
            : core.t('editorVaultSwitchTag');
      const tagColors = isActive
        ? { bg: '#ecfdf5', border: '#10b981', fg: '#065f46' }
        : advCount > 0
          ? { bg: '#f5f3ff', border: '#8b5cf6', fg: '#5b21b6' }
          : { bg: '#f5f0e6', border: '#c4b59d', fg: '#5b421f' };
      const tagW = Math.max(36, btnAreaX - tagX - 6);
      if (tagW >= 34) {
        this.fillRoundRect(ctx, tagX, badgeY, tagW, 20, 7, tagColors.bg, tagColors.border, 1);
        ctx.fillStyle = tagColors.fg;
        ctx.font = `800 9px ${FONT_FAMILY}`;
        ctx.fillText(tagText, tagX + tagW / 2, badgeY + 10.5, tagW - 6);
      }

      ctx.textAlign = 'left';
      if (isBlank) {
        ctx.fillStyle = '#9ca3af';
        ctx.font = `700 10px ${FONT_FAMILY}`;
        ctx.fillText(core.t('editorVaultEmptyDesc'), badgeX, cy + cardH - 18, selectW - 14);
      } else {
        const parts = [
          core.t('editorVaultMetaLine', {
            role: `${draft.size}×${draft.size}`,
            bulbs: bulbCount,
            wires: wireCount,
          }),
        ];
        if (slot.par !== null) {
          parts.push(core.t('editorVaultParTag', { par: slot.par }));
        }
        if (draft.creatorBestMoves !== null && draft.creatorBestMoves !== undefined) {
          parts.push(core.t('editorVaultBestTag', { best: draft.creatorBestMoves }));
        }
        ctx.fillStyle = '#5b3a1a';
        ctx.font = `800 10px ${FONT_FAMILY}`;
        ctx.fillText(parts.join(' · '), badgeX, cy + cardH - 18, selectW - 14);
      }

      const actBtnH = Math.max(22, Math.floor((cardH - 20) / 2));
      const topBtnY = cy + 8;
      const botBtnY = topBtnY + actBtnH + 4;
      if (compiles) {
        this.fillRoundRect(ctx, btnAreaX, topBtnY, btnColW, actBtnH, 7, '#ffd452', '#bd8619', 1.3);
        ctx.fillStyle = '#6f460d';
        ctx.font = `900 10px ${FONT_FAMILY}`;
        ctx.textAlign = 'center';
        ctx.fillText(core.t('editorVaultCopyBtn'), btnAreaX + btnColW / 2, topBtnY + actBtnH / 2 + 0.5, btnColW - 8);
        core.addRegion({
          id: `editor-vault-copy-${idx}`,
          x: btnAreaX,
          y: topBtnY,
          w: btnColW,
          h: actBtnH,
          onTap: () => { void core.copyEditorVaultSlotCode(idx); },
        });
      } else {
        this.fillRoundRect(ctx, btnAreaX, topBtnY, btnColW, actBtnH, 7, '#ecfdf5', '#10b981', 1.2);
        ctx.fillStyle = '#065f46';
        ctx.font = `900 10px ${FONT_FAMILY}`;
        ctx.textAlign = 'center';
        ctx.fillText(core.t('editorVaultSeedBtn'), btnAreaX + btnColW / 2, topBtnY + actBtnH / 2 + 0.5, btnColW - 8);
        core.addRegion({
          id: `editor-vault-seed-${idx}`,
          x: btnAreaX,
          y: topBtnY,
          w: btnColW,
          h: actBtnH,
          onTap: () => core.seedEditorVaultSlot(idx),
        });
      }

      this.fillRoundRect(ctx, btnAreaX, botBtnY, btnColW, actBtnH, 7, '#f5f0e6', '#c4b59d', 1.1);
      ctx.fillStyle = '#78350f';
      ctx.font = `800 9.5px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(core.t('editorVaultResetBtn'), btnAreaX + btnColW / 2, botBtnY + actBtnH / 2 + 0.5, btnColW - 8);
      core.addRegion({
        id: `editor-vault-reset-${idx}`,
        x: btnAreaX,
        y: botBtnY,
        w: btnColW,
        h: actBtnH,
        onTap: () => core.resetEditorVaultSlot(idx),
      });
    });

    // Footer Close
    this.fillRoundRect(ctx, boxX, footY, boxW, footH, 10, '#f5f0e6', '#c4b59d', 1.4);
    ctx.fillStyle = '#5b421f';
    ctx.font = `900 13px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText(core.t('editorVaultCloseBtn'), mx + mw / 2, footY + footH / 2 + 0.5, boxW - 16);
    core.addRegion({ id: 'editor-vault-close', x: boxX, y: footY, w: boxW, h: footH, onTap: () => core.closeEditorVaultModal() });
  }

  private drawEditorGuideSubModal(ctx: CanvasRenderingContext2D, core: GameCore): void {
    ctx.fillStyle = 'rgba(91, 66, 31, 0.72)';
    ctx.fillRect(0, 0, this.vw, this.vh);
    core.addRegion({ id: 'editor-guide-backdrop', x: 0, y: 0, w: this.vw, h: this.vh, cursor: 'default', onTap: () => {} });

    const mw = Math.min(348, this.vw - 24);
    const mh = Math.min(338, this.vh - this.vt - 24);
    const mx = (this.vw - mw) / 2;
    const my = Math.max(this.vt + 12, (this.vh + this.vt - mh) / 2);

    this.fillRoundRect(ctx, mx, my + 5, mw, mh, 16, 'rgba(120, 53, 15, 0.3)');
    this.fillRoundRect(ctx, mx, my, mw, mh, 16, '#fefae0', '#d9a42e', 2.2);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#5b3a1a';
    ctx.font = `900 16.5px ${FONT_FAMILY}`;
    ctx.fillText(core.t('editorGuideTitle'), mx + mw / 2, my + 24, mw - 60);

    const boxX = mx + 14;
    const boxW = mw - 28;
    const footH = 40;
    const footY = my + mh - footH - 14;
    const bodyTop = my + 48;
    const bodyGap = 8;
    const cardH = Math.floor((footY - 12 - bodyTop - bodyGap * 2) / 3);
    const items: { key: 'editorGuideWhat' | 'editorGuideCode' | 'editorGuideRuleSummary'; bg: string; border: string }[] = [
      { key: 'editorGuideWhat', bg: '#fffdf5', border: '#e2d1b5' },
      { key: 'editorGuideCode', bg: '#fffbeb', border: '#f59e0b' },
      { key: 'editorGuideRuleSummary', bg: '#f0fdf4', border: '#34d399' },
    ];
    items.forEach((item, idx) => {
      const cy = bodyTop + idx * (cardH + bodyGap);
      this.fillRoundRect(ctx, boxX, cy, boxW, cardH, 10, item.bg, item.border, 1.3);
      ctx.fillStyle = '#5b3a1a';
      ctx.font = `700 11px ${FONT_FAMILY}`;
      ctx.textAlign = 'left';
      this.drawWrappedText(ctx, core.t(item.key), boxX + 12, cy + cardH / 2, boxW - 24, 15, 3);
    });

    const btnGap = 10;
    const rulesW = Math.floor((boxW - btnGap) * 0.42);
    const startW = boxW - btnGap - rulesW;
    this.fillRoundRect(ctx, boxX, footY, rulesW, footH, 10, '#fffbeb', '#d97706', 1.5);
    ctx.fillStyle = '#92400e';
    ctx.font = `900 12.5px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText(core.t('editorGuideRulesBtn'), boxX + rulesW / 2, footY + footH / 2 + 0.5, rulesW - 10);
    core.addRegion({ id: 'editor-guide-rules', x: boxX, y: footY, w: rulesW, h: footH, onTap: () => core.openEditorRulesModal() });

    const startX = boxX + rulesW + btnGap;
    this.fillRoundRect(ctx, startX, footY, startW, footH, 10, '#f59e0b', '#b45309', 1.8);
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 13px ${FONT_FAMILY}`;
    ctx.fillText(core.t('editorGuideStartBtn'), startX + startW / 2, footY + footH / 2 + 0.5, startW - 10);
    core.addRegion({ id: 'editor-guide-start', x: startX, y: footY, w: startW, h: footH, onTap: () => core.dismissEditorGuide() });
  }

  private drawEditorRulesSubModal(ctx: CanvasRenderingContext2D, core: GameCore): void {
    ctx.fillStyle = 'rgba(91, 66, 31, 0.76)';
    ctx.fillRect(0, 0, this.vw, this.vh);
    core.addRegion({ id: 'editor-rules-backdrop', x: 0, y: 0, w: this.vw, h: this.vh, cursor: 'default', onTap: () => {} });

    const mw = Math.min(348, this.vw - 24);
    const mh = Math.min(334, this.vh - this.vt - 24);
    const mx = (this.vw - mw) / 2;
    const my = Math.max(this.vt + 12, (this.vh + this.vt - mh) / 2);

    this.fillRoundRect(ctx, mx, my + 5, mw, mh, 16, 'rgba(120, 53, 15, 0.3)');
    this.fillRoundRect(ctx, mx, my, mw, mh, 16, '#fefae0', '#d9a42e', 2.2);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#5b3a1a';
    ctx.font = `900 16px ${FONT_FAMILY}`;
    ctx.fillText(core.t('editorRulesTitle'), mx + mw / 2, my + 24, mw - 64);

    this.drawFeltCloseCornerIcon(ctx, mx + mw - 25, my + 22, 24);
    core.addRegion({ id: 'editor-rules-close-top', x: mx + mw - 42, y: my + 5, w: 34, h: 34, onTap: () => core.closeEditorRulesModal() });

    const boxX = mx + 14;
    const boxW = mw - 28;
    const footH = 40;
    const footY = my + mh - footH - 14;
    const bodyTop = my + 48;
    const bodyH = footY - 12 - bodyTop;
    this.fillRoundRect(ctx, boxX, bodyTop, boxW, bodyH, 12, '#fffdf6', '#e2d1b5', 1.3);

    const rowH = Math.floor((bodyH - 16) / 3);
    const lines: ('editorRulesBody1' | 'editorRulesBody2' | 'editorRulesBody3')[] = [
      'editorRulesBody1',
      'editorRulesBody2',
      'editorRulesBody3',
    ];
    lines.forEach((key, idx) => {
      const cy = bodyTop + 8 + idx * rowH + rowH / 2;
      ctx.fillStyle = '#5b3a1a';
      ctx.font = `700 11px ${FONT_FAMILY}`;
      ctx.textAlign = 'left';
      this.drawWrappedText(ctx, core.t(key), boxX + 12, cy, boxW - 24, 15, 3);
    });

    const btnGap = 10;
    const fbW = Math.floor((boxW - btnGap) * 0.42);
    const okW = boxW - btnGap - fbW;
    this.fillRoundRect(ctx, boxX, footY, fbW, footH, 10, '#fffbeb', '#d97706', 1.5);
    ctx.fillStyle = '#92400e';
    ctx.font = `900 12px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText(core.t('editorRulesFeedbackBtn'), boxX + fbW / 2, footY + footH / 2 + 0.5, fbW - 10);
    core.addRegion({ id: 'editor-rules-feedback', x: boxX, y: footY, w: fbW, h: footH, onTap: () => { void core.submitFeedback('editor-rules'); } });

    const okX = boxX + fbW + btnGap;
    this.fillRoundRect(ctx, okX, footY, okW, footH, 10, '#f59e0b', '#b45309', 1.6);
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 13px ${FONT_FAMILY}`;
    ctx.fillText(core.t('editorRulesCloseBtn'), okX + okW / 2, footY + footH / 2 + 0.5, okW - 10);
    core.addRegion({ id: 'editor-rules-close', x: okX, y: footY, w: okW, h: footH, onTap: () => core.closeEditorRulesModal() });
  }

  private drawCustomResultModal(
    ctx: CanvasRenderingContext2D,
    core: GameCore,
    res: ResourceManager,
    mx: number,
    my: number,
    mw: number,
    mh: number,
    timeMs: number,
    isFail = false,
  ): void {
    const p = core.session.progress;
    const isAuthor = core.customPlayIsAuthor;
    const title = isFail
      ? core.t('customBlitzFailTitle')
      : core.t(isAuthor ? 'customAuthorWinTitle' : 'customWinTitle');

    this.fillRoundRect(
      ctx, mx + 44, my - 14, mw - 88, 30, 15,
      isFail ? '#fee2e2' : '#ffe494',
      isFail ? '#dc2626' : '#c99228',
      2,
    );
    ctx.fillStyle = isFail ? '#991b1b' : '#74480f';
    ctx.font = `900 15.5px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText(title, mx + mw / 2, my + 1.5, mw - 104);

    const cornerW = 56;
    const cornerH = 24;
    this.fillRoundRect(ctx, mx + 14, my + 24, cornerW, cornerH, 12, '#e0f2fe', '#7dd3fc', 1.3);
    ctx.fillStyle = '#075985';
    ctx.font = `800 9.5px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText(isAuthor ? core.t('customBackEditorBtn') : core.t('home'), mx + 14 + cornerW / 2, my + 24 + cornerH / 2 + 0.5, cornerW - 8);
    core.addRegion({
      id: 'res-home',
      x: mx + 12,
      y: my + 22,
      w: cornerW + 4,
      h: cornerH + 4,
      onTap: () => (isAuthor ? core.returnToEditorFromCustom() : core.openHome()),
    });

    if (!isFail) {
      const shareX = mx + mw - 14 - cornerW;
      this.fillRoundRect(ctx, shareX, my + 24, cornerW, cornerH, 12, '#e0f2fe', '#7dd3fc', 1.3);
      ctx.fillStyle = '#075985';
      ctx.font = `800 10px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(core.t('customShareReportBtn'), shareX + cornerW / 2, my + 24 + cornerH / 2 + 0.5, cornerW - 8);
      core.addRegion({ id: 'res-share', x: shareX - 2, y: my + 22, w: cornerW + 4, h: cornerH + 4, onTap: () => { void core.shareResult(); } });
    }

    // Zone 1: Cat Sprite (76px) + Clear Stars/Alert + Title & Subtitle
    this.drawCatSprite(ctx, isFail ? p.catFailPose : p.catVictoryPose, p.catAccessory, p.catOutfit, mx + mw / 2 - 38, my + 22, 76, timeMs, undefined, undefined, undefined, !isFail);

    if (isFail) {
      drawUiIcon(ctx, 'alert', mx + mw / 2, my + 118, 28);
    } else {
      const earned = core.session.earned || core.getAttemptStars();
      const starOn = res.get('star-earned');
      const starOff = res.get('star-empty');
      for (let i = 0; i < 3; i++) {
        const sSize = i === 1 ? 36 : 30;
        const sx = mx + mw / 2 + (i - 1) * 38 - sSize / 2;
        const sy = my + (i === 1 ? 102 : 106);
        const tex = i < earned ? starOn : starOff;
        if (tex) ctx.drawImage(tex, sx, sy, sSize, sSize);
      }
    }

    ctx.fillStyle = '#244f77';
    ctx.font = `900 18px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText(core.localizedLevel(), mx + mw / 2, my + 154, mw - 32);

    ctx.fillStyle = '#68849d';
    ctx.font = `700 11px ${FONT_FAMILY}`;
    const customSubLine = !isAuthor && core.customChallengeRound > 1
      ? `${core.session.level.size}×${core.session.level.size} · ${core.t('customRoundSubtitle', { round: core.customChallengeRound, par: core.session.level.par })}`
      : `${core.session.level.size}×${core.session.level.size} · ${core.getLevelSubtitle()}`;
    ctx.fillText(customSubLine, mx + mw / 2, my + 174, mw - 32);

    // Zone 2: Structured 3-Column Metrics Card with Dividers
    const bestVal = isAuthor
      ? `${core.editorDraft.creatorBestMoves ?? core.session.moves} 步`
      : core.customFriendBestMoves !== null
        ? `${core.customFriendBestMoves} 步`
        : '首次';
    const stats = isFail
      ? [
          { k: core.t('thisMoves'), v: `${core.session.moves}` },
          { k: core.t('targetGoal'), v: `≤ ${core.session.threeStarTarget}` },
          { k: core.t('customLitLabel'), v: `${core.session.circuit.lit.size}/${core.session.level.goals.length}` },
        ]
      : [
          { k: core.t('thisMoves'), v: `${core.session.moves}` },
          { k: core.t('targetGoal'), v: `≤ ${core.session.threeStarTarget}` },
          { k: core.t(isAuthor ? 'customAuthorBestLabel' : 'customFriendMovesLabel'), v: bestVal },
        ];
    const statsX = mx + 16;
    const statsW = mw - 32;
    const statsY = my + 190;
    const statsH = 54;
    this.fillRoundRect(ctx, statsX, statsY, statsW, statsH, 11, '#e8f3fe', '#bcd7ef', 1.2);
    const colW = statsW / 3;
    stats.forEach((st, i) => {
      if (i > 0) {
        const divX = statsX + colW * i;
        ctx.strokeStyle = 'rgba(32, 77, 115, 0.14)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(divX, statsY + 10);
        ctx.lineTo(divX, statsY + statsH - 10);
        ctx.stroke();
      }
      const cx = statsX + colW * i + colW / 2;
      ctx.fillStyle = '#6b88a1';
      ctx.font = `700 10px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(st.k, cx, statsY + 16, colW - 8);
      ctx.fillStyle = '#204d73';
      ctx.font = `900 18px ${FONT_FAMILY}`;
      ctx.fillText(st.v, cx, statsY + 38, colW - 8);
    });

    // Middle Zone: Banner + Share Code Copy Chip cleanly centered
    const bh = 46;
    const btnY = my + mh - 16 - bh;
    const midTop = statsY + statsH + 12;
    const midBottom = btnY - 12;
    const midH = Math.max(54, midBottom - midTop);
    const midCenterY = midTop + midH / 2;

    const compText = isFail ? null : core.getCustomFriendComparisonText();
    const bannerInfo = isFail
      ? { bg: '#fef2f2', border: '#fca5a5', fg: '#991b1b', text: core.t('customBlitzFailDesc') }
      : compText
        ? { bg: '#ecfdf5', border: '#34d399', fg: '#065f46', text: compText }
        : isAuthor
          ? { bg: '#fffbeb', border: '#fbbf24', fg: '#92400e', text: core.t('customWinAuthorBestToast', { moves: core.editorDraft.creatorBestMoves ?? core.session.moves }) }
          : null;
    const code = core.customPlayCode ?? core.editorShareCode;
    const bannerH = bannerInfo ? 34 : 0;
    const chipH = code ? 34 : 0;
    const gap = bannerInfo && code ? 8 : 0;
    let curMidY = Math.round(midCenterY - (bannerH + gap + chipH) / 2);

    if (bannerInfo) {
      this.fillRoundRect(ctx, statsX, curMidY, statsW, bannerH, 9, bannerInfo.bg, bannerInfo.border, 1.2);
      ctx.fillStyle = bannerInfo.fg;
      ctx.font = `800 11px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(bannerInfo.text, mx + mw / 2, curMidY + bannerH / 2 + 0.5, statsW - 18);
      curMidY += bannerH + gap;
    }

    if (code) {
      this.fillRoundRect(ctx, statsX, curMidY, statsW, chipH, 9, '#ffffff', '#93c5fd', 1.3);
      ctx.fillStyle = '#1e3a8a';
      ctx.font = `800 10.5px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(`${formatCustomShareCode(code)} · ${core.t('editorCopyBtn')}`, mx + mw / 2, curMidY + chipH / 2 + 0.5, statsW - 18);
      core.addRegion({ id: 'res-custom-copy', x: statsX, y: curMidY, w: statsW, h: chipH, onTap: () => { void core.copyEditorShareCode(); } });
    }

    // Zone 3: Responsive 2-Button Bottom Footer
    const btnMargin = 18;
    const btnGap = 12;
    const bw = Math.floor((mw - btnMargin * 2 - btnGap) / 2);
    const leftX = mx + btnMargin;
    const rightX = mx + mw - btnMargin - bw;

    if (isFail) {
      this.fillRoundRect(ctx, leftX, btnY, bw, bh, 11, '#ffd452', '#bd8619', 1.8);
      ctx.fillStyle = '#6f460d';
      ctx.font = `800 13.5px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(core.t(core.customPlayTimeLimit ? 'customRetryBlitzBtn' : 'restart'), leftX + bw / 2, btnY + bh / 2 + 0.5, bw - 12);
      core.addRegion({ id: 'res-left', x: leftX, y: btnY, w: bw, h: bh, onTap: () => core.retryCustomLevel() });

      const hasFailRightBlue = this.drawFeltPillBg(ctx, 'btn-secondary-blue', rightX, btnY, bw, bh);
      if (!hasFailRightBlue) {
        this.fillRoundRect(ctx, rightX, btnY, bw, bh, 11, '#2d80c7', '#1a5284', 1.6);
      }
      if (hasFailRightBlue) {
        this.drawOutlinedText(ctx, core.t(isAuthor ? 'customBackEditorBtn' : 'home'), rightX + bw / 2, btnY + bh / 2 + 0.5, '#133b5c', '#eef7fd', 2.2, bw - 12);
      } else {
        ctx.fillStyle = '#ffffff';
        ctx.fillText(core.t(isAuthor ? 'customBackEditorBtn' : 'home'), rightX + bw / 2, btnY + bh / 2 + 0.5, bw - 12);
      }
      core.addRegion({
        id: 'res-right',
        x: rightX,
        y: btnY,
        w: bw,
        h: bh,
        onTap: () => (isAuthor ? core.returnToEditorFromCustom() : core.openHome()),
      });
    } else {
      const hasWinLeftBlue = this.drawFeltPillBg(ctx, 'btn-secondary-blue', leftX, btnY, bw, bh);
      if (!hasWinLeftBlue) {
        this.fillRoundRect(ctx, leftX, btnY, bw, bh, 11, '#2d80c7', '#1a5284', 1.6);
      }
      ctx.font = `800 13.5px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      if (hasWinLeftBlue) {
        this.drawOutlinedText(ctx, core.t(isAuthor ? 'customBackEditorBtn' : 'customRetryChallengeBtn'), leftX + bw / 2, btnY + bh / 2 + 0.5, '#133b5c', '#eef7fd', 2.2, bw - 12);
      } else {
        ctx.fillStyle = '#ffffff';
        ctx.fillText(core.t(isAuthor ? 'customBackEditorBtn' : 'customRetryChallengeBtn'), leftX + bw / 2, btnY + bh / 2 + 0.5, bw - 12);
      }
      core.addRegion({
        id: 'res-left',
        x: leftX,
        y: btnY,
        w: bw,
        h: bh,
        onTap: () => (isAuthor ? core.returnToEditorFromCustom() : core.retryCustomLevel()),
      });

      this.fillRoundRect(ctx, rightX, btnY, bw, bh, 11, '#ffd452', '#bd8619', 1.8);
      ctx.fillStyle = '#6f460d';
      const customShareBtnKey = !isAuthor && core.customFriendBestMoves !== null
        ? (core.customChallengeReplied ? 'friendChallengeReplyAgainBtn' : 'friendReplyAction')
        : 'customShareChallengeBtn';
      ctx.fillText(core.t(customShareBtnKey), rightX + bw / 2, btnY + bh / 2 + 0.5, bw - 12);
      core.addRegion({ id: 'res-right', x: rightX, y: btnY, w: bw, h: bh, onTap: () => { void core.shareCustomLevel(); } });
    }
  }

  private drawToast(ctx: CanvasRenderingContext2D, core: GameCore, message: string): void {
    ctx.save();
    ctx.font = `800 12px ${FONT_FAMILY}`;
    const maxW = Math.min(330, this.vw - 32);
    const lines = this.wrapTextLines(ctx, message, maxW - 24, 3);
    const lineH = 16;
    const tw = Math.min(maxW, Math.max(140, Math.max(...lines.map((line) => ctx.measureText(line).width)) + 28));
    const th = lines.length === 1 ? 32 : 16 + lines.length * lineH;
    const tx = (this.vw - tw) / 2;
    const ty = core.session.screen === 'game' ? this.vh - 146 - (th - 32) : this.vh - 206 - (th - 32);
    this.fillRoundRect(ctx, tx, ty, tw, th, 16, 'rgba(20, 44, 68, 0.95)', '#90bce2', 1.4);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    const firstY = ty + th / 2 - ((lines.length - 1) * lineH) / 2 + 1;
    lines.forEach((line, index) => ctx.fillText(line, this.vw / 2, firstY + index * lineH));
    ctx.restore();
  }

  private wrapTextLines(
    ctx: CanvasRenderingContext2D,
    message: string,
    maxWidth: number,
    maxLines: number,
  ): string[] {
    const lines: string[] = [];
    for (const paragraph of message.split('\n')) {
      let current = '';
      for (const ch of Array.from(paragraph)) {
        const test = current + ch;
        if (current && ctx.measureText(test).width > maxWidth && lines.length < maxLines - 1) {
          lines.push(current);
          current = ch;
        } else {
          current = test;
        }
      }
      if (current) lines.push(current);
      if (lines.length >= maxLines) break;
    }
    return lines.slice(0, maxLines);
  }
}

export { isRotatable, score, turnsToMask, rotateMask, BASE_MASK };
