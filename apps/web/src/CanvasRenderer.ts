import { LEVELS } from '@circuit/core/campaign';
import {
  BASE_MASK, canRotateTile, DIRECTIONS, isRotatable, neighbor, rotateMask, score, turnsToMask,
} from '@circuit/core/rules';
import type { ToolKind } from '@circuit/core/rules';
import type { CatPoseId } from '@circuit/core/save';
import geometry from '@circuit/core/geometry';
import { HOUSE_ITEMS } from '@circuit/core/house';
import type { GameCore } from './GameCore';
import { LOGICAL_HEIGHT, LOGICAL_WIDTH, SAFE_TOP } from './PlatformAdapter';
import type { ResourceManager } from './ResourceManager';

const FONT_FAMILY = "-apple-system, BlinkMacSystemFont, 'PingFang SC', 'Noto Sans SC', 'Microsoft YaHei', sans-serif";
const LINK_COLORS = ['#3b82f6', '#ec4899', '#10b981', '#a855f7', '#f97316'];
const LINK_LABELS = ['甲', '乙', '丙', '丁', '戊'];
const TOOL_COLORS: Record<ToolKind, string> = {
  drill: '#fb923c',
  patch: '#34d399',
  wrench: '#38bdf8',
};

export class CanvasRenderer {
  private vw = LOGICAL_WIDTH;
  private vh = LOGICAL_HEIGHT;
  private vt = SAFE_TOP;

  render(ctx: CanvasRenderingContext2D, core: GameCore, res: ResourceManager, timeMs: number, viewport?: { width: number; height: number; safeTop?: number }): void {
    this.vw = viewport?.width ?? this.vw;
    this.vh = viewport?.height ?? this.vh;
    this.vt = viewport?.safeTop ?? this.vt;
    core.clearRegions();
    ctx.save();
    ctx.textBaseline = 'middle';
    if (core.shakeTtl > 0 && !core.session.progress.reducedMotion) {
      const power = (core.shakeTtl / 0.18) * 2.6;
      ctx.translate(Math.sin(core.clockMs / 24) * power, Math.cos(core.clockMs / 21) * power * 0.7);
    }

    if (!res.loaded) {
      this.drawLoading(ctx, core, res);
      ctx.restore();
      return;
    }

    // 1. Background sky/district art
    this.drawBackdrop(ctx, core, res, timeMs);

    // 2. Safe top status clearance (protects against phone bezel / WeChat capsule)
    this.drawSafeTopBar(ctx);

    // 3. Persistent Header on Game / Levels screens (Home uses floating cartoon buttons)
    if (core.session.screen !== 'home') {
      this.drawHeader(ctx, core, res);
    }

    // 4. Active Screen
    if (core.session.screen === 'home') {
      this.drawHomeScreen(ctx, core, res, timeMs);
    } else if (core.session.screen === 'game') {
      this.drawGameScreen(ctx, core, res, timeMs);
    } else if (core.session.screen === 'levels') {
      this.drawLevelsScreen(ctx, core, res);
    }

    // 5. Overlay Modal
    if (core.session.overlay) {
      this.drawOverlay(ctx, core, res, timeMs);
    }

    // 6. Floating Toast
    if (core.toastText && core.toastTtl > 0) {
      this.drawToast(ctx, core.toastText);
    }

    ctx.restore();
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
    glyph: string,
  ): void {
    this.fillRoundRect(ctx, x, y + 3, size, size, 11, lipColor);
    const grad = ctx.createLinearGradient(x, y, x, y + size);
    grad.addColorStop(0, topColor);
    grad.addColorStop(1, botColor);
    this.fillRoundRect(ctx, x, y, size, size, 11, grad, '#ffffff', 2.2);
    // Subtle top gloss
    this.fillRoundRect(ctx, x + 5, y + 3, size - 10, size * 0.28, 5, 'rgba(255,255,255,0.28)');
    ctx.font = `900 ${Math.round(size * 0.48)}px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    this.drawOutlinedText(ctx, glyph, x + size / 2, y + size / 2 + 1, '#ffffff', 'rgba(18, 40, 62, 0.72)', 3);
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

  private drawCatSprite(
    ctx: CanvasRenderingContext2D,
    res: ResourceManager,
    pose: CatPoseId,
    accId: string,
    x: number,
    y: number,
    size: number,
    timeMs: number,
  ): void {
    const tex = res.get(`cat-${pose}`) ?? res.get('cat-idle');
    ctx.save();
    const bob = pose === 'celebrate' ? Math.sin(timeMs / 140) * 3 : pose === 'wave' ? Math.sin(timeMs / 240) * 1.5 : 0;
    ctx.translate(x + size / 2, y + size / 2 + bob);

    // Cape behind cat
    if (accId === 'cape') {
      const s = size / 200;
      ctx.save();
      ctx.scale(s, s);
      ctx.translate(-100, -100);
      ctx.fillStyle = '#dc5747';
      ctx.strokeStyle = '#85261b';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(63, 92);
      ctx.quadraticCurveTo(36, 128, 32, 174);
      ctx.quadraticCurveTo(68, 182, 100, 174);
      ctx.quadraticCurveTo(132, 182, 168, 174);
      ctx.quadraticCurveTo(164, 128, 137, 92);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    if (tex) {
      ctx.drawImage(tex, -size / 2, -size / 2, size, size);
    }

    // Accessories over cat
    const s = size / 200;
    ctx.save();
    ctx.scale(s, s);
    ctx.translate(-100, -100);
    if (accId === 'goggles') {
      ctx.strokeStyle = '#5b3b1e';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(54, 55);
      ctx.quadraticCurveTo(100, 45, 146, 55);
      ctx.stroke();
      for (const cx of [80, 120]) {
        ctx.fillStyle = 'rgba(106, 213, 239, 0.72)';
        ctx.strokeStyle = '#c9892b';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(cx, 54, 14, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.fillStyle = '#c9892b';
      ctx.fillRect(93, 51, 14, 5);
    } else if (accId === 'scarf') {
      ctx.fillStyle = '#2d7fc7';
      ctx.strokeStyle = '#164673';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(62, 92);
      ctx.quadraticCurveTo(100, 112, 138, 92);
      ctx.lineTo(134, 106);
      ctx.quadraticCurveTo(100, 123, 66, 106);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(108, 106);
      ctx.lineTo(124, 134);
      ctx.lineTo(106, 131);
      ctx.lineTo(98, 111);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (accId === 'crown') {
      ctx.fillStyle = '#ffd447';
      ctx.strokeStyle = '#9e6a11';
      ctx.lineWidth = 3;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(74, 34);
      ctx.lineTo(79, 14);
      ctx.lineTo(92, 25);
      ctx.lineTo(100, 10);
      ctx.lineTo(108, 25);
      ctx.lineTo(121, 14);
      ctx.lineTo(126, 34);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ef5350';
      ctx.beginPath();
      ctx.arc(100, 24, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    ctx.restore();
  }

  private drawLoading(ctx: CanvasRenderingContext2D, core: GameCore, res: ResourceManager): void {
    ctx.fillStyle = '#edf7ff';
    ctx.fillRect(0, 0, this.vw, this.vh);
    this.drawCatEmblem(ctx, this.vw / 2, 265, 42);
    ctx.fillStyle = '#1c4b75';
    ctx.font = `900 24px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText(core.t('gameTitle'), this.vw / 2, 330);

    const barW = 190;
    const barX = (this.vw - barW) / 2;
    this.fillRoundRect(ctx, barX, 368, barW, 10, 5, '#c9dff1');
    this.fillRoundRect(ctx, barX, 368, Math.max(10, barW * res.progress), 10, 5, '#e5b544');

    ctx.fillStyle = '#60829e';
    ctx.font = `700 13px ${FONT_FAMILY}`;
    ctx.fillText(core.loadError ? core.t('loadError') : core.t('loading'), this.vw / 2, 398);
  }

  private drawBackdrop(ctx: CanvasRenderingContext2D, core: GameCore, res: ResourceManager, timeMs: number): void {
    const theme = core.currentTheme();
    const order = ['street', 'campus', 'station', 'square'];
    const regIdx = Math.max(0, order.indexOf(theme));
    const bg = res.get(`background-${theme}`);
    if (bg) {
      const sized = bg as { width?: number; height?: number };
      const imgW = sized.width || 1536;
      const imgH = sized.height || 1024;
      const scale = Math.max(this.vw / imgW, this.vh / imgH);
      const dw = imgW * scale;
      const dh = imgH * scale;
      ctx.drawImage(bg, (this.vw - dw) / 2, (this.vh - dh) / 2, dw, dh);
    } else {
      ctx.fillStyle = '#b7d7ed';
      ctx.fillRect(0, 0, this.vw, this.vh);
    }
    void regIdx;

    // Theme grade: one tint per district so the same art reads differently.
    const tints: Record<string, string> = {
      street: 'rgba(255, 176, 92, 0.18)',
      campus: 'rgba(150, 214, 255, 0.10)',
      station: 'rgba(24, 38, 82, 0.34)',
      square: 'rgba(74, 42, 124, 0.22)',
      storm: 'rgba(10, 18, 44, 0.44)',
      dawn: 'rgba(255, 200, 138, 0.16)',
    };
    ctx.fillStyle = tints[theme] ?? tints.street;
    ctx.fillRect(0, 0, this.vw, this.vh);
    this.drawWeather(ctx, theme, timeMs);
  }

  private drawWeather(ctx: CanvasRenderingContext2D, theme: string, timeMs: number): void {
    const t = timeMs / 1000;
    ctx.save();
    if (theme === 'station' || theme === 'storm') {
      // Rain streaks + occasional lightning.
      ctx.strokeStyle = 'rgba(196, 224, 255, 0.35)';
      ctx.lineWidth = 1;
      for (let i = 0; i < 46; i++) {
        const x = ((i * 97 + t * 130) % (this.vw + 40)) - 20;
        const y = ((i * 151 + t * 620) % (this.vh + 80)) - 40;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x - 5, y + 14);
        ctx.stroke();
      }
      const flash = Math.sin(t * (theme === 'storm' ? 2.6 : 1.7));
      if (flash > (theme === 'storm' ? 0.985 : 0.992)) {
        ctx.fillStyle = `rgba(214, 235, 255, ${(flash - 0.992) * 40})`;
        ctx.fillRect(0, 0, this.vw, this.vh);
      }
    } else if (theme === 'dawn' || theme === 'street') {
      // Warm dust motes drifting with the dusk.
      for (let i = 0; i < 16; i++) {
        const x = (i * 71 + Math.sin(t * 0.6 + i) * 22) % this.vw;
        const y = ((i * 113 - t * 18) % this.vh + this.vh) % this.vh;
        ctx.fillStyle = 'rgba(255, 214, 140, 0.35)';
        ctx.beginPath();
        ctx.arc(x, y, 2.2 + (i % 3) * 0.6, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (theme === 'campus') {
      for (let i = 0; i < 18; i++) {
        const x = (i * 63 + t * 9) % this.vw;
        const y = (i * 89 + Math.sin(t * 0.9 + i * 0.7) * 14) % this.vh;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.30)';
        ctx.beginPath();
        ctx.arc(x, y, 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // Festival bokeh lights.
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

  private drawSafeTopBar(ctx: CanvasRenderingContext2D): void {
    // Reserves this.vt (34px) at top of 375x667 so no header text/button ever hits mobile chrome or WeChat capsule
    ctx.fillStyle = 'rgba(19, 44, 70, 0.28)';
    ctx.fillRect(0, 0, this.vw, this.vt);
    // Subtle decorative safe-area status line
    ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
    this.fillRoundRect(ctx, 16, 12, 36, 10, 5, 'rgba(255,255,255,0.22)');
    // WeChat right capsule outline hint (subtle, non-intrusive)
    this.fillRoundRect(ctx, this.vw - 84, 7, 72, 22, 11, 'rgba(15, 34, 54, 0.24)', 'rgba(255,255,255,0.28)', 1);
  }

  private drawHeader(ctx: CanvasRenderingContext2D, core: GameCore, res: ResourceManager): void {
    const y = this.vt;
    const h = 44;
    ctx.fillStyle = 'rgba(244, 249, 255, 0.96)';
    ctx.fillRect(0, y, this.vw, h);
    ctx.fillStyle = '#8eb8dc';
    ctx.fillRect(0, y + h - 2, this.vw, 2);

    const meta = core.getMetaSummary();

    // Left: Coins pill + Stars pill only
    this.fillRoundRect(ctx, 14, y + 9, 72, 26, 13, '#eaf7ff', '#7db4dd', 1.4);
    ctx.fillStyle = '#f0a021';
    ctx.beginPath();
    ctx.moveTo(28.5, y + 14.5);
    ctx.lineTo(23.5, y + 23.5);
    ctx.lineTo(26.6, y + 23.5);
    ctx.lineTo(24.8, y + 30);
    ctx.lineTo(31.2, y + 20.6);
    ctx.lineTo(27.8, y + 20.6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#1d4f79';
    ctx.font = `800 12.5px ${FONT_FAMILY}`;
    ctx.textAlign = 'left';
    ctx.fillText(String(meta.coins), 37, y + 22.5);

    this.fillRoundRect(ctx, 94, y + 9, 68, 26, 13, '#eaf4fd', '#9ec5e6', 1.4);
    const starTex = res.get('star-earned');
    if (starTex) ctx.drawImage(starTex, 100, y + 14, 15, 15);
    ctx.fillStyle = '#23527a';
    ctx.fillText(String(meta.stars), 119, y + 22.5);

    // Right: Home icon button only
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

  private drawHomeScreen(ctx: CanvasRenderingContext2D, core: GameCore, res: ResourceManager, timeMs: number): void {
    const meta = core.getMetaSummary();
    const p = core.session.progress;
    const currentLvl = Math.min(meta.total, p.lastLevel + 1);

    // Subtle warm cartoon atmospheric wash so sky stays airy while foreground pops
    const wash = ctx.createLinearGradient(0, this.vt, 0, this.vh);
    wash.addColorStop(0, 'rgba(14, 34, 56, 0.18)');
    wash.addColorStop(0.55, 'rgba(14, 34, 56, 0.08)');
    wash.addColorStop(1, 'rgba(14, 34, 56, 0.42)');
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, this.vw, this.vh);

    // 1. Clean Floating Top Utility Buttons (well below this.vt)
    const topY = this.vt + 10;
    this.drawCartoonIconButton(ctx, 18, topY, 40, '#ffbe3d', '#f27c14', '#a84705', '?');
    core.addRegion({ id: 'home-help', x: 14, y: topY - 4, w: 48, h: 48, onTap: () => core.openHelp() });

    const chestX = 80;
    const chestReady = core.session.canOpenDailyBox;
    this.drawCartoonIconButton(ctx, chestX, topY, 40, chestReady ? '#fbbf24' : '#cbd5e1', chestReady ? '#d97706' : '#94a3b8', '#7c4a03', '🎁');
    if (chestReady) {
      const pulse = 0.6 + Math.abs(Math.sin(Date.now() / 380)) * 0.4;
      ctx.fillStyle = `rgba(239, 68, 68, ${pulse})`;
      ctx.beginPath();
      ctx.arc(chestX + 34, topY + 6, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
    core.addRegion({ id: 'home-chest', x: chestX - 4, y: topY - 4, w: 48, h: 48, onTap: () => core.openDailyBox() });

    const houseX = 142;
    this.drawCartoonIconButton(ctx, houseX, topY, 40, '#c084fc', '#7c3aed', '#5b21b6', '🏠');
    core.addRegion({ id: 'home-house', x: houseX - 4, y: topY - 4, w: 48, h: 48, onTap: () => core.openHouse() });

    this.drawCartoonIconButton(ctx, 254, topY, 40, '#38bdf8', '#0284c7', '#0369a1', '🎨');
    core.addRegion({ id: 'home-workshop-top', x: 250, y: topY - 4, w: 48, h: 48, onTap: () => core.openWorkshop('bulbs') });

    this.drawCartoonIconButton(
      ctx, 307, topY, 40,
      p.muted ? '#d1d5db' : '#fbbf24',
      p.muted ? '#9ca3af' : '#f59e0b',
      p.muted ? '#4b5563' : '#b45309',
      p.muted ? '🔇' : '🔊',
    );
    core.addRegion({
      id: 'top-sound', x: 303, y: topY - 4, w: 48, h: 48,
      onTap: () => { core.play('select'); core.session.setMuted(!core.session.progress.muted); },
    });

    // 2. Hero Cartoon Title Plaque (upper airy zone, modeled after clean casual mini-game card)
    const cardX = 34;
    const cardY = Math.max(112, this.vt + 78);
    const cardW = 307;
    const cardH = 120;
    this.fillRoundRect(ctx, cardX, cardY + 4, cardW, cardH, 18, 'rgba(11, 26, 44, 0.42)');
    this.fillRoundRect(ctx, cardX, cardY, cardW, cardH, 18, 'rgba(20, 44, 70, 0.80)', '#f4c14b', 2.4);
    this.fillRoundRect(ctx, cardX + 6, cardY + 6, cardW - 12, cardH - 12, 13, 'rgba(255,255,255,0)', 'rgba(255, 224, 130, 0.45)', 1.2);

    // Perched Star Medallion centered on top frame edge
    ctx.fillStyle = '#a85305';
    ctx.beginPath();
    ctx.arc(this.vw / 2, cardY + 3, 19, 0, Math.PI * 2);
    ctx.fill();
    const starGrad = ctx.createLinearGradient(0, cardY - 18, 0, cardY + 18);
    starGrad.addColorStop(0, '#ffd447');
    starGrad.addColorStop(1, '#f58c16');
    ctx.fillStyle = starGrad;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(this.vw / 2, cardY, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    this.drawStarShape(ctx, this.vw / 2, cardY + 0.5, 10, 4.5, '#fffdf0', '#8c4b06');

    // Bold Cartoon Title
    ctx.textAlign = 'center';
    ctx.font = `900 33px ${FONT_FAMILY}`;
    this.drawOutlinedText(ctx, core.t('gameTitle'), this.vw / 2, cardY + 48, '#ffffff', '#163859', 5.5);

    // Sleek Inner Progress Pill
    const pillGrad = ctx.createLinearGradient(80, cardY + 77, 295, cardY + 104);
    pillGrad.addColorStop(0, '#e58717');
    pillGrad.addColorStop(1, '#bd5f0a');
    this.fillRoundRect(ctx, 76, cardY + 77, 223, 27, 13.5, pillGrad, '#ffe494', 1.4);
    ctx.font = `800 12px ${FONT_FAMILY}`;
    this.drawOutlinedText(
      ctx,
      `⭐ ${meta.stars}   ·   ⚡ ${meta.coins}   ·   ${core.t('clearedCount', { done: meta.cleared, total: meta.total })}`,
      this.vw / 2,
      cardY + 91,
      '#fffdf5',
      'rgba(92, 41, 4, 0.7)',
      2.2,
      210,
    );

    // 3. Center Mascot Spotlight Stage (open, breathable, playful)
    const stageCx = this.vw / 2;
    const stageCy = 446 + Math.max(0, this.vh - 667) * 0.32;

    // Warm radial floor aura
    const floorGlow = ctx.createRadialGradient(stageCx, stageCy, 8, stageCx, stageCy, 118);
    floorGlow.addColorStop(0, 'rgba(255, 212, 92, 0.55)');
    floorGlow.addColorStop(0.6, 'rgba(255, 190, 64, 0.18)');
    floorGlow.addColorStop(1, 'rgba(255, 190, 64, 0)');
    ctx.fillStyle = floorGlow;
    ctx.beginPath();
    ctx.ellipse(stageCx, stageCy, 118, 44, 0, 0, Math.PI * 2);
    ctx.fill();

    // Golden Cartoon Stage Pedestal
    ctx.fillStyle = '#9e5c0a';
    ctx.beginPath();
    ctx.ellipse(stageCx, stageCy + 6, 76, 20, 0, 0, Math.PI * 2);
    ctx.fill();
    const pedGrad = ctx.createLinearGradient(stageCx - 76, stageCy - 20, stageCx + 76, stageCy + 20);
    pedGrad.addColorStop(0, '#ffe885');
    pedGrad.addColorStop(0.5, '#ffbe3b');
    pedGrad.addColorStop(1, '#e88b12');
    ctx.fillStyle = pedGrad;
    ctx.strokeStyle = '#fff5cf';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(stageCx, stageCy, 76, 19, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 252, 232, 0.65)';
    ctx.beginPath();
    ctx.ellipse(stageCx, stageCy - 2, 48, 9, 0, 0, Math.PI * 2);
    ctx.fill();

    // Floating twinkling cartoon sparks flanking the cat
    const sparkOffsets = [
      { dx: -92, dy: -74, r: 5, phase: 0 },
      { dx: 96, dy: -64, r: 4.5, phase: 1.8 },
      { dx: -76, dy: -16, r: 3.5, phase: 3.1 },
      { dx: 82, dy: -12, r: 4, phase: 4.4 },
    ];
    for (const sp of sparkOffsets) {
      const bob = Math.sin(timeMs / 460 + sp.phase) * 5;
      const alpha = 0.55 + 0.45 * Math.sin(timeMs / 340 + sp.phase);
      ctx.save();
      ctx.globalAlpha = alpha;
      this.drawStarShape(ctx, stageCx + sp.dx, stageCy + sp.dy + bob, sp.r * 1.6, sp.r * 0.65, '#ffe573', '#d97706');
      ctx.restore();
    }

    // Expressive Cat Electrician Character
    const floatY = Math.sin(timeMs / 480) * 3;
    const catSize = 158;
    const catTop = stageCy - 156 + floatY;
    this.drawCatSprite(ctx, res, core.currentHomePose(), p.catAccessory, stageCx - catSize / 2, catTop, catSize, timeMs);
    core.addRegion({ id: 'home-cat', x: stageCx - 82, y: catTop - 8, w: 164, h: 184, onTap: () => core.petHomeCat() });

    // Compact Floating Speech Bubble ONLY when user taps cat (or brief initial greeting)
    if (core.catBubbleText && core.catBubbleTtl > 0) {
      this.fillRoundRect(ctx, 48, stageCy - 196, 279, 36, 18, 'rgba(255, 253, 242, 0.96)', '#e5a432', 2);
      ctx.fillStyle = '#5c3f14';
      ctx.font = `700 11.5px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(`🐱 ${core.catBubbleText}`, this.vw / 2, stageCy - 177.5, 260);
    }

    // 4. Primary Cartoon CTA Button (y: 492..548)
    const ctaX = 54;
    const ctaY = this.vh - 175;
    const ctaW = 267;
    const ctaH = 54;
    this.fillRoundRect(ctx, ctaX, ctaY + 5, ctaW, ctaH, 27, '#a33905');
    const ctaGrad = ctx.createLinearGradient(ctaX, ctaY, ctaX, ctaY + ctaH);
    ctaGrad.addColorStop(0, '#ffa933');
    ctaGrad.addColorStop(0.55, '#f57c16');
    ctaGrad.addColorStop(1, '#e35a0c');
    this.fillRoundRect(ctx, ctaX, ctaY, ctaW, ctaH, 27, ctaGrad, '#fff6e3', 2.8);
    // Glossy top sheen
    this.fillRoundRect(ctx, ctaX + 18, ctaY + 5, ctaW - 36, 14, 7, 'rgba(255,255,255,0.28)');

    const ctaText = currentLvl === 1 && meta.cleared === 0
      ? `▶  ${core.t('campaign')}`
      : `▶  ${core.t('continueLevel', { level: currentLvl })}`;
    ctx.textAlign = 'center';
    ctx.font = `900 19px ${FONT_FAMILY}`;
    this.drawOutlinedText(ctx, ctaText, this.vw / 2, ctaY + ctaH / 2 + 1, '#ffffff', '#7d2902', 3.6, ctaW - 28);
    core.addRegion({ id: 'home-campaign', x: ctaX, y: ctaY, w: ctaW, h: ctaH + 6, onTap: () => core.playCampaign() });

    // 5. Four Compact Cartoon Bottom Dock Buttons (y: 568..620)
    const dockItems = [
      { id: 'home-levels', icon: '🗺', label: core.t('levels'), onTap: () => core.openLevels() },
      { id: 'home-endless', icon: '∞', label: core.t('endless'), onTap: () => core.startRun('endless') },
      { id: 'home-daily', icon: '📅', label: core.t('daily'), onTap: () => core.startRun('daily') },
      { id: 'home-leaderboard', icon: '🏆', label: core.t('leaderboard'), onTap: () => core.openLeaderboard() },
    ];
    const dockW = 78;
    const dockH = 52;
    const dockGap = 9;
    const dockStartX = (this.vw - (dockW * 4 + dockGap * 3)) / 2;
    const dockY = this.vh - 99;

    dockItems.forEach((d, idx) => {
      const dx = dockStartX + idx * (dockW + dockGap);
      this.fillRoundRect(ctx, dx, dockY + 3, dockW, dockH, 12, '#7d4b0a');
      this.fillRoundRect(ctx, dx, dockY, dockW, dockH, 12, 'rgba(20, 44, 70, 0.90)', '#ebb143', 1.8);
      this.fillRoundRect(ctx, dx + 5, dockY + 3, dockW - 10, 12, 6, 'rgba(255,255,255,0.08)');
      ctx.textAlign = 'center';
      ctx.font = `900 15px ${FONT_FAMILY}`;
      ctx.fillStyle = '#ffd966';
      ctx.fillText(d.icon, dx + dockW / 2, dockY + 17);
      ctx.font = `800 12.5px ${FONT_FAMILY}`;
      this.drawOutlinedText(ctx, d.label, dx + dockW / 2, dockY + 37, '#fff4cf', 'rgba(12, 26, 42, 0.85)', 2.4);
      core.addRegion({ id: d.id, x: dx, y: dockY, w: dockW, h: dockH + 4, onTap: d.onTap });
    });
  }

  private drawGameScreen(ctx: CanvasRenderingContext2D, core: GameCore, res: ResourceManager, timeMs: number): void {
    const level = core.session.level;
    const p = core.session.progress;
    const headTop = this.vt + 48;
    const statusTop = headTop + 48;

    // 1. Level Header (y: 82..126)
    this.fillRoundRect(ctx, 12, headTop, 351, 44, 10, 'rgba(22, 54, 84, 0.56)', 'rgba(255,255,255,0.22)', 1);
    this.fillRoundRect(ctx, 17, headTop + 4, 36, 36, 8, 'rgba(244, 249, 255, 0.9)');
    this.drawCatSprite(ctx, res, core.catPose, p.catAccessory, 18, headTop + 5, 34, timeMs);
    core.addRegion({ id: 'game-cat', x: 15, y: headTop + 2, w: 42, h: 42, onTap: () => core.petGameCat() });

    ctx.textAlign = 'left';
    const levelTitle = core.localizedLevel();
    const levelSub = core.getLevelSubtitle();
    const slotInDistrict = level.id - level.region * 30;
    const isDuplicateTitle = !core.session.running
      && (slotInDistrict > 10 || levelSub.replace(/\s*\/\s*/g, ' ') === levelTitle);
    if (isDuplicateTitle) {
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 18px ${FONT_FAMILY}`;
      ctx.fillText(levelTitle, 62, headTop + 22.5, 210);
    } else {
      ctx.fillStyle = '#dceeff';
      ctx.font = `700 10.5px ${FONT_FAMILY}`;
      ctx.fillText(levelSub, 60, headTop + 14);

      ctx.fillStyle = '#ffffff';
      ctx.font = `900 16px ${FONT_FAMILY}`;
      ctx.fillText(levelTitle, 60, headTop + 31, 210);
    }

    // 3-star goal on right
    const starTex = res.get('star-earned');
    if (starTex) ctx.drawImage(starTex, 286, headTop + 7, 14, 14);
    ctx.fillStyle = '#f8f2cf';
    ctx.font = `700 10px ${FONT_FAMILY}`;
    ctx.fillText(core.t('target'), 303, headTop + 14);
    ctx.fillStyle = '#ffe58d';
    ctx.font = `900 13px ${FONT_FAMILY}`;
    ctx.fillText(`≤ ${level.reference}${p.language === 'zh' ? ' 步' : ''}`, 286, headTop + 32);

    // 2. Status Bar (y: 130..164)
    this.fillRoundRect(ctx, 12, statusTop, 351, 34, 8, '#edf7ff', '#80acd1', 1.8);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#678298';
    ctx.font = `700 11px ${FONT_FAMILY}`;
    ctx.fillText(core.t('moves'), 22, statusTop + 17);
    ctx.fillStyle = '#244d72';
    ctx.font = `900 20px ${FONT_FAMILY}`;
    const moveText = String(core.session.moves).padStart(2, '0');
    ctx.fillText(moveText, 54, statusTop + 17.5);
    if (core.session.stepLimit !== null) {
      ctx.fillStyle = '#67839b';
      ctx.font = `800 11.5px ${FONT_FAMILY}`;
      ctx.fillText(`/${core.session.stepLimit}`, 82, statusTop + 19);
    }

    ctx.textAlign = 'center';
    ctx.fillStyle = core.session.phase === 'won' ? '#d97706' : '#26618e';
    ctx.font = `800 14px ${FONT_FAMILY}`;
    ctx.fillText(`💡 ${core.session.circuit.lit.size} / ${level.goals.length}`, 182, statusTop + 17.5);

    if (core.session.running && core.session.timeLeft !== null) {
      const urgent = core.session.timeLeft <= 10;
      ctx.textAlign = 'right';
      ctx.fillStyle = urgent ? '#dc2626' : '#26618e';
      ctx.font = `900 14px ${FONT_FAMILY}`;
      ctx.fillText(`⏱ ${Math.ceil(core.session.timeLeft)}${p.language === 'zh' ? '秒' : 's'}`, 352, statusTop + 17.5);
    } else {
      const earned = core.getAttemptStars();
      const emptyStarTex = res.get('star-empty');
      for (let s = 0; s < 3; s++) {
        const tex = s < earned ? starTex : emptyStarTex;
        if (tex) ctx.drawImage(tex, 294 + s * 20, statusTop + 7, 19, 19);
      }
    }

    // 3. Circuit Board Frame (y: 170..508 -> 338x338 centered!)
    const frameSize = 338;
    const frameX = (this.vw - frameSize) / 2;
    const frameY = statusTop + 40 + Math.max(0, this.vh - 667) * 0.42;
    this.fillRoundRect(ctx, frameX, frameY + 5, frameSize, frameSize, 10, '#355d83');
    this.fillRoundRect(ctx, frameX, frameY, frameSize, frameSize, 10, '#d8e6f1', '#507ea6', 2);

    this.drawBoard(ctx, core, res, frameX + 10, frameY + 10, frameSize - 20, timeMs);

    // Theme tag floating on the board frame edge
    const themeKey: Record<string, 'themeDusk' | 'themeMorning' | 'themeRain' | 'themeFestival' | 'themeStorm' | 'themeDawn'> = {
      street: 'themeDusk', campus: 'themeMorning', station: 'themeRain',
      square: 'themeFestival', storm: 'themeStorm', dawn: 'themeDawn',
    };
    const themeText = core.t(themeKey[core.currentTheme()] ?? 'themeDusk');
    ctx.font = `800 10px ${FONT_FAMILY}`;
    const chipW = ctx.measureText(themeText).width + 26;
    const chipY = frameY + frameSize - 9;
    this.fillRoundRect(ctx, frameX + 8, chipY, chipW, 18, 9, 'rgba(16, 38, 60, 0.92)', '#f2c14e', 1.2);
    ctx.fillStyle = '#ffe9a8';
    ctx.textAlign = 'left';
    ctx.fillText(`⚡ ${themeText}`, frameX + 16, chipY + 9.5);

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
      this.drawOutlinedText(ctx, `⚡ 超导连击 ×${core.comboCount}`, 0, 0, '#fff7c2', '#a34a05', 6);
      ctx.restore();
    }

    // 4. Cat speech toast over bottom of frame if active
    if (core.catBubbleText && core.catBubbleTtl > 0) {
      this.fillRoundRect(ctx, 28, frameY + 6, 319, 32, 9, 'rgba(255, 253, 242, 0.95)', '#dfb457', 1.5);
      ctx.fillStyle = '#5b421f';
      ctx.font = `700 11px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(`🐱 ${core.catBubbleText}`, this.vw / 2, frameY + 22, 304);
    }



    // 6. Bottom Action Toolbar: Hint, Wrench (x), Drill (x), Patch (x)
    const actions: { id: string; label: string; icon: string; kind: string; count?: number; onTap: () => void }[] = [
      {
        id: 'act-hint', label: core.t(core.session.hintBusy ? 'computing' : 'hint'), icon: '💡', kind: 'hint',
        onTap: () => core.requestHint(),
      },
      {
        id: 'tool-wrench', label: core.t('toolWrench'), icon: '🔧', kind: 'wrench', count: p.tools.wrench,
        onTap: () => core.toggleTool('wrench'),
      },
      {
        id: 'tool-drill', label: core.t('toolDrill'), icon: '⚡', kind: 'drill', count: p.tools.drill,
        onTap: () => core.toggleTool('drill'),
      },
      {
        id: 'tool-patch', label: core.t('toolPatch'), icon: '🧱', kind: 'patch', count: p.tools.patch,
        onTap: () => core.toggleTool('patch'),
      },
    ];

    const btnW = 78;
    const gap = 11;
    const startX = (this.vw - (btnW * 4 + gap * 3)) / 2;
    actions.forEach((act, idx) => {
      const bx = startX + idx * (btnW + gap);
      const by = this.vh - 109;
      const bh = 84;
      const isArmedTool = core.armedTool === act.kind;
      const isLockedForMode = act.kind !== 'hint' && !core.session.running;
      ctx.save();
      this.fillRoundRect(ctx, bx, by + 3, btnW, bh, 12, '#2d5780');
      const bg = isArmedTool ? '#f59e0b' : act.kind === 'hint' ? '#fff7d6' : isLockedForMode ? '#e9f1f8' : '#f1f8ff';
      this.fillRoundRect(ctx, bx, by, btnW, bh, 12, bg, isArmedTool ? '#b45309' : act.kind === 'hint' ? '#d9a42e' : isLockedForMode ? '#b4c9dc' : '#7eb0da', 1.8);
      ctx.fillStyle = isArmedTool ? '#ffffff' : act.kind === 'hint' ? '#8c5a12' : isLockedForMode ? '#7590a8' : '#1f4e77';
      ctx.font = `900 20px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(act.icon, bx + btnW / 2, by + 25);
      ctx.font = `800 11.5px ${FONT_FAMILY}`;
      ctx.fillText(isArmedTool ? `${act.label}✓` : act.label, bx + btnW / 2, by + 48);

      if (act.count !== undefined) {
        ctx.fillStyle = isLockedForMode ? '#8aa2b8' : act.count > 0 ? '#1e40af' : '#94a3b8';
        ctx.font = `800 11px ${FONT_FAMILY}`;
        ctx.fillText(isLockedForMode ? '速通专享' : `×${act.count}`, bx + btnW / 2, by + 68);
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
        ctx.strokeStyle = '#193047';
        ctx.lineWidth = geometry.collarWidth * unit;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(obx, oby);
        ctx.stroke();

        ctx.strokeStyle = '#e0a25c';
        ctx.lineWidth = (geometry.collarWidth - 4) * unit;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(obx, oby);
        ctx.stroke();
      });
    });

    // 2. Tile sprites + base mechanics (rock, pit, bridge lower)
    level.tiles.forEach((tile, idx) => {
      const at = positions[idx];
      let texKey = `tile-${tile.kind}`;
      if (tile.kind === 'bulb') {
        if (!core.session.circuit.lit.has(idx)) texKey = 'tile-bulb-off';
        else texKey = core.session.progress.skin === 'sunlight' ? 'tile-bulb-on' : `bulb-${core.session.progress.skin}`;
      } else if (tile.kind === 'bridge' || tile.kind === 'rock' || tile.kind === 'pit') {
        texKey = 'tile-empty';
      }

      const tex = res.get(texKey);
      const drawDim = cellSize * geometry.displayScale;
      const angleDeg = canRotateTile(tile) ? (core.visualAngles[idx] ?? core.session.rotations[idx] * 90) : tile.initial * 90;

      const litAge = tile.kind === 'bulb' && core.litAt[idx] !== undefined
        ? core.clockMs - core.litAt[idx]
        : 99999;
      const pop = litAge < 520
        ? 1 + 0.22 * Math.exp(-litAge / 150) * Math.sin(litAge / 34)
        : 1;
      ctx.save();
      ctx.translate(at.x, at.y);
      if (pop !== 1) ctx.scale(pop, pop);
      if (tile.kind === 'empty') ctx.globalAlpha = 0.42;
      else if (tile.kind === 'bridge') ctx.globalAlpha = 0.75;
      else if (tile.kind === 'rock') ctx.globalAlpha = 0.88;
      else if (tile.kind === 'pit') ctx.globalAlpha = 0.72;
      else if (tile.kind === 'obstacle') ctx.globalAlpha = 0.84;
      ctx.rotate((angleDeg * Math.PI) / 180);
      if (tex) ctx.drawImage(tex, -drawDim / 2, -drawDim / 2, drawDim, drawDim);
      ctx.restore();

      if (tile.kind === 'bulb' && litAge < 360) {
        const ratio = litAge / 360;
        ctx.save();
        ctx.globalAlpha = 1 - ratio;
        ctx.strokeStyle = '#fff6c9';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(at.x, at.y, cellSize * (0.5 + ratio * 0.45), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      if (tile.kind === 'bridge') this.drawBridgeLower(ctx, at.x, at.y, cellSize);
      if (tile.kind === 'rock') this.drawRockTile(ctx, at.x, at.y, cellSize);
      if (tile.kind === 'pit') this.drawPitTile(ctx, at.x, at.y, cellSize);

      core.addRegion({
        id: `tile-${idx}`,
        x: at.x - cellSize / 2,
        y: at.y - cellSize / 2,
        w: cellSize,
        h: cellSize,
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
          this.drawGlowLine(ctx, at, [{ x: -extent(3), y: 0 }, { x: extent(1), y: 0 }], cellSize, idx * 0.163 + 0.11, timeMs);
        }
        continue;
      }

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
        this.drawGlowLine(ctx, at, rotPts, cellSize, idx * 0.163, timeMs);
      } else {
        DIRECTIONS.forEach((d, ord) => {
          if (mask & d.bit) {
            this.drawGlowLine(ctx, at, [{ x: 0, y: 0 }, { x: d.dx * extent(ord), y: d.dy * extent(ord) }], cellSize, idx * 0.163 + ord * 0.29, timeMs);
          }
        });
      }
    }

    // 3.5 Current surge: a bright wavefront advancing from the source
    const surgeAge = core.clockMs - core.flowStartedAt;
    if (surgeAge >= 0 && surgeAge < 1000) {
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
      const progress = Math.min(1, surgeAge / 700);
      const front = progress * (maxDepth + 1.5);
      for (const [a, b] of core.session.circuit.edges) {
        const d = Math.max(depth.get(a) ?? 0, depth.get(b) ?? 0);
        if (d > front + 0.05 || d < front - 1.6) continue;
        const pa = positions[a];
        const pb = positions[b];
        if (!pa || !pb) continue;
        const dx = pb.x - pa.x;
        const dy = pb.y - pa.y;
        this.drawGlowLine(ctx, pa, [{ x: 0, y: 0 }, { x: dx, y: dy }], cellSize, d * 0.1, timeMs);
      }
    }

    // 4. Bridge overpass + upper vertical glow
    level.tiles.forEach((tile, idx) => {
      if (tile.kind !== 'bridge') return;
      const at = positions[idx];
      this.drawBridgeUpper(ctx, at.x, at.y, cellSize);
      const ch = core.session.circuit.poweredChannels.get(idx);
      if (ch?.v && core.session.circuit.powered.has(idx)) {
        const extent = (ord: number) => (connectedNeighbor(idx, ord) === null ? faceGlow : stride / 2);
        this.drawGlowLine(ctx, at, [{ x: 0, y: -extent(0) }, { x: 0, y: extent(2) }], cellSize, idx * 0.163 + 0.53, timeMs);
      }
    });

    // 5. Mechanic overlays: locks, link badges, port arrows
    level.tiles.forEach((tile, idx) => {
      const at = positions[idx];
      if (tile.locked) this.drawLockedBadge(ctx, at.x, at.y, cellSize);
      if (tile.linkGroup) this.drawLinkBadge(ctx, at.x, at.y, cellSize, tile.linkGroup);
      if (tile.kind === 'power' || tile.kind === 'bulb') this.drawPortArrow(ctx, at.x, at.y, cellSize, tile.kind);
    });

    // 6. Flash pulses, Hint ring & Armed-tool targets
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
        const pulse = 0.6 + Math.sin(timeMs / 240) * 0.35;
        for (const hIdx of [hintCell, core.session.hint.bulb]) {
          const at = positions[hIdx];
          if (!at) continue;
          ctx.save();
          ctx.strokeStyle = '#38e8d8';
          ctx.globalAlpha = pulse;
          ctx.lineWidth = 3;
          this.roundRectPath(ctx, at.x - cellSize / 2, at.y - cellSize / 2, cellSize, cellSize, 7);
          ctx.stroke();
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
    }
  }

  private drawGlowLine(
    ctx: CanvasRenderingContext2D,
    at: { x: number; y: number },
    points: { x: number; y: number }[],
    scale: number,
    seed: number,
    timeMs: number,
  ): void {
    if (points.length < 2) return;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const passes: [number, string, number][] = [
      [scale * 0.16, '#ffd663', 0.16],
      [scale * 0.065, '#ffd663', 0.65],
      [scale * 0.022, '#fff5b7', 0.92],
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
      const t = (timeMs / 1000 + seed) % 1;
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
      ctx.fillStyle = '#fffbe0';
      ctx.globalAlpha = 0.9;
      ctx.beginPath();
      ctx.arc(sx, sy, Math.max(2, scale * 0.045), 0, Math.PI * 2);
      ctx.fill();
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

  private drawRockTile(ctx: CanvasRenderingContext2D, cx: number, cy: number, cellSize: number): void {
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
    ctx.fillStyle = '#697a8c';
    ctx.strokeStyle = '#2b3b4c';
    ctx.lineWidth = Math.max(1.5, cellSize * 0.035);
    ctx.beginPath();
    pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = 'rgba(156, 176, 196, 0.72)';
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.45, cy - r * 0.8);
    ctx.lineTo(cx + r * 0.34, cy - r * 0.84);
    ctx.lineTo(cx - r * 0.1, cy - r * 0.15);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = '#f6a947';
    ctx.lineWidth = Math.max(1.5, cellSize * 0.035);
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.25, cy - r * 0.55);
    ctx.lineTo(cx + r * 0.08, cy - r * 0.05);
    ctx.lineTo(cx - r * 0.12, cy + r * 0.22);
    ctx.lineTo(cx + r * 0.28, cy + r * 0.52);
    ctx.stroke();
    ctx.restore();
  }

  private drawPitTile(ctx: CanvasRenderingContext2D, cx: number, cy: number, cellSize: number): void {
    const half = cellSize * 0.36;
    ctx.save();
    this.fillRoundRect(ctx, cx - half, cy - half, half * 2, half * 2, 6, 'rgba(12, 27, 41, 0.95)', '#3b6384', Math.max(1.8, cellSize * 0.045));
    const dashW = half * 0.44;
    ctx.strokeStyle = '#38b28b';
    ctx.lineWidth = Math.max(2, cellSize * 0.055);
    ctx.beginPath();
    ctx.moveTo(cx - dashW, cy - half * 0.55);
    ctx.lineTo(cx + dashW, cy - half * 0.55);
    ctx.moveTo(cx - dashW, cy + half * 0.55);
    ctx.lineTo(cx + dashW, cy + half * 0.55);
    ctx.stroke();

    const edge = cellSize * 0.48;
    const stub = cellSize * 0.31;
    ctx.strokeStyle = '#d89b52';
    ctx.lineWidth = Math.max(2.2, cellSize * 0.075);
    ctx.beginPath();
    ctx.moveTo(cx - edge, cy); ctx.lineTo(cx - stub, cy);
    ctx.moveTo(cx + edge, cy); ctx.lineTo(cx + stub, cy);
    ctx.moveTo(cx, cy - edge); ctx.lineTo(cx, cy - stub);
    ctx.moveTo(cx, cy + edge); ctx.lineTo(cx, cy + stub);
    ctx.stroke();
    ctx.restore();
  }

  private drawLockedBadge(ctx: CanvasRenderingContext2D, cx: number, cy: number, cellSize: number): void {
    const half = cellSize / 2;
    const inset = Math.max(2, cellSize * 0.04);
    ctx.save();
    ctx.strokeStyle = 'rgba(212, 164, 72, 0.85)';
    ctx.lineWidth = Math.max(1.5, cellSize * 0.035);
    this.roundRectPath(ctx, cx - half + inset, cy - half + inset, cellSize - inset * 2, cellSize - inset * 2, 5);
    ctx.stroke();

    const bx = cx + half - cellSize * 0.19;
    const by = cy - half + cellSize * 0.19;
    const r = Math.max(6, cellSize * 0.13);
    ctx.fillStyle = 'rgba(31, 60, 88, 0.94)';
    ctx.strokeStyle = '#f4c356';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(bx, by, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#f8d777';
    ctx.font = `800 ${Math.max(8, Math.round(r * 1.15))}px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText('🔒', bx, by + 0.5);
    ctx.restore();
  }

  private drawLinkBadge(ctx: CanvasRenderingContext2D, cx: number, cy: number, cellSize: number, group: number): void {
    const color = LINK_COLORS[(group - 1) % LINK_COLORS.length];
    const label = LINK_LABELS[(group - 1) % LINK_LABELS.length];
    const half = cellSize / 2;
    const bx = cx - half + cellSize * 0.19;
    const by = cy - half + cellSize * 0.19;
    const r = Math.max(6.5, cellSize * 0.135);
    ctx.save();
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

  private drawLevelsScreen(ctx: CanvasRenderingContext2D, core: GameCore, res: ResourceManager): void {
    const startY = this.vt + 46;
    ctx.fillStyle = 'rgba(240, 248, 255, 0.97)';
    ctx.fillRect(0, startY - 2, this.vw, this.vh - startY + 2);

    // Subheader with Back button calling origin-aware goBack()
    this.fillRoundRect(ctx, 12, startY + 6, 68, 32, 8, '#e3f1fe', '#80b0db', 1.5);
    ctx.fillStyle = '#225988';
    ctx.font = `800 13px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText(core.session.progress.language === 'zh' ? '‹ 返回' : '‹ Back', 46, startY + 22.5);
    core.addRegion({ id: 'lvl-back', x: 10, y: startY + 4, w: 74, h: 36, onTap: () => core.goBackFromLevels() });

    ctx.textAlign = 'left';
    ctx.fillStyle = '#1d4b73';
    ctx.font = `900 19px ${FONT_FAMILY}`;
    ctx.fillText(`${core.t('levels')} · 120`, 92, startY + 22.5);

    const clipY = startY + 44;
    const clipH = this.vh - clipY;

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, clipY, this.vw, clipH);
    ctx.clip();

    const meta = core.getMetaSummary();
    const starTex = res.get('star-earned');
    const emptyStarTex = res.get('star-empty');
    let curY = clipY + 8 - core.levelScrollY;

    meta.regions.forEach((reg, regionIdx) => {
      const ruleKeys = ['ruleStreet', 'ruleCampus', 'ruleStation', 'ruleSquare'] as const;
      const thumb = res.get(`thumbnail-${reg.key}`);

      // District header
      if (thumb) ctx.drawImage(thumb, 14, curY, 44, 44);
      ctx.textAlign = 'left';
      ctx.fillStyle = regionIdx === core.session.level.region ? '#227cc2' : '#1f496e';
      ctx.font = `900 16px ${FONT_FAMILY}`;
      ctx.fillText(core.regionName(regionIdx), 66, curY + 14);
      ctx.fillStyle = '#607d96';
      ctx.font = `600 11px ${FONT_FAMILY}`;
      ctx.fillText(core.t(ruleKeys[regionIdx]), 66, curY + 32, 294);
      curY += 52;

      // 6x5 grid = 30 levels per region
      const cols = 6;
      const cellW = 54;
      const cellH = 48;
      const gap = 5;
      const leftX = (this.vw - (cols * cellW + (cols - 1) * gap)) / 2;
      const regionLevels = LEVELS.filter((l) => l.region === regionIdx);
      regionLevels.forEach((lvl, slotIdx) => {
        const col = slotIdx % cols;
        const row = Math.floor(slotIdx / cols);
        const cx = leftX + col * (cellW + gap);
        const cy = curY + row * (cellH + gap);
        const locked = lvl.id > core.session.progress.unlocked;
        const count = core.session.progress.stars[lvl.id - 1];
        const isCurrent = lvl.id === core.session.level.id;

        if (cy + cellH >= clipY && cy <= this.vh) {
          this.fillRoundRect(
            ctx, cx, cy, cellW, cellH, 8,
            locked ? '#e1ecf6' : isCurrent ? '#fff4d1' : '#ffffff',
            isCurrent ? '#e0a934' : locked ? '#b8cde0' : '#85b3da',
            isCurrent ? 2 : 1.3,
          );
          ctx.fillStyle = locked ? '#7993aa' : '#25537b';
          ctx.font = `900 14px ${FONT_FAMILY}`;
          ctx.textAlign = 'center';
          ctx.fillText(String(lvl.id).padStart(2, '0'), cx + cellW / 2, cy + 18);
          if (!locked) {
            for (let s = 0; s < 3; s++) {
              const t = s < count ? starTex : emptyStarTex;
              if (t) ctx.drawImage(t, cx + 8 + s * 13, cy + 28, 12, 12);
            }
            core.addRegion({
              id: `lvl-${lvl.id}`, x: cx, y: cy, w: cellW, h: cellH, clipY, clipH,
              onTap: () => core.loadLevel(lvl.id - 1),
            });
          } else {
            ctx.fillStyle = '#7f99b0';
            ctx.font = `700 10px ${FONT_FAMILY}`;
            ctx.fillText('🔒', cx + cellW / 2, cy + 35);
          }
        }
      });

      curY += 5 * (cellH + gap) + 18;
    });

    const totalContentH = curY + core.levelScrollY - clipY;
    core.levelMaxScrollY = Math.max(0, totalContentH - clipH + 20);
    ctx.restore();
  }

  private drawOverlay(ctx: CanvasRenderingContext2D, core: GameCore, res: ResourceManager, timeMs: number): void {
    ctx.fillStyle = 'rgba(14, 32, 52, 0.65)';
    ctx.fillRect(0, 0, this.vw, this.vh);

    const ov = core.session.overlay;
    if (ov === 'skins') {
      this.drawWorkshopModal(ctx, core, res, timeMs);
    } else if (ov === 'help') {
      this.drawHelpModal(ctx, core);
    } else if (ov === 'leaderboard' as any) {
      this.drawLeaderboardModal(ctx, core);
    } else if (ov === 'result' || ov === 'fail') {
      this.drawResultModal(ctx, core, res, timeMs, ov === 'fail');
    } else if (ov === 'house') {
      this.drawHouseModal(ctx, core);
    }
  }

  private drawHouseModal(ctx: CanvasRenderingContext2D, core: GameCore): void {
    const mx = 16;
    const my = 96;
    const mw = 343;
    const mh = 486;
    this.fillRoundRect(ctx, mx, my + 6, mw, mh, 18, '#2b4460');
    this.fillRoundRect(ctx, mx, my, mw, mh, 18, '#f6fbff', '#8fb6d8', 2);

    ctx.textAlign = 'center';
    ctx.font = `900 22px ${FONT_FAMILY}`;
    this.drawOutlinedText(ctx, `🏠 ${core.t('houseTitle')}`, mx + mw / 2, my + 32, '#1e4e78', '#ffffff', 3);
    ctx.font = `700 11px ${FONT_FAMILY}`;
    ctx.fillStyle = '#5e7d99';
    ctx.fillText(core.t('houseDesc'), mx + mw / 2, my + 54);

    // close
    this.fillRoundRect(ctx, mx + mw - 40, my + 12, 28, 28, 14, '#218de4', '#ffffff', 1.8);
    ctx.fillStyle = '#fff';
    ctx.font = `900 14px ${FONT_FAMILY}`;
    ctx.fillText('✕', mx + mw - 26, my + 26.5);
    core.addRegion({ id: 'house-close', x: mx + mw - 44, y: my + 8, w: 36, h: 36, onTap: () => core.closeOverlay() });

    const icons: Record<string, string> = {
      post: '🧶', lamp: '💡', feeder: '🍚', cushion: '🛏', pinwheel: '🎡', shelf: '🐟',
    };
    const nameKeys: Record<string, Parameters<typeof core.t>[0]> = {
      post: 'housePost', lamp: 'houseLamp', feeder: 'houseFeeder',
      cushion: 'houseCushion', pinwheel: 'housePinwheel', shelf: 'houseShelf',
    };

    const cardW = 154;
    const cardH = 108;
    const gapX = 11;
    const gapY = 12;
    const startX = mx + (mw - (cardW * 2 + gapX)) / 2;
    const startY = my + 74;
    HOUSE_ITEMS.forEach((item, index) => {
      const col = index % 2;
      const row = Math.floor(index / 2);
      const x = startX + col * (cardW + gapX);
      const y = startY + row * (cardH + gapY);
      const owned = core.session.progress.house.includes(item.id);
      const affordable = core.session.progress.coins >= item.cost;
      this.fillRoundRect(ctx, x, y, cardW, cardH, 12, owned ? '#fff6d9' : '#ffffff', owned ? '#e0a93b' : '#b9d3e8', 1.6);
      ctx.font = `900 26px ${FONT_FAMILY}`;
      ctx.fillStyle = '#24435f';
      ctx.fillText(icons[item.id] ?? '🪑', x + cardW / 2, y + 32);
      ctx.font = `800 12px ${FONT_FAMILY}`;
      ctx.fillStyle = '#22415c';
      ctx.fillText(core.t(nameKeys[item.id]), x + cardW / 2, y + 56);
      if (owned) {
        ctx.font = `900 11px ${FONT_FAMILY}`;
        ctx.fillStyle = '#c47a11';
        ctx.fillText(`✓ ${core.t('houseOwned')}`, x + cardW / 2, y + 80);
      } else {
        this.fillRoundRect(ctx, x + 14, y + 68, cardW - 28, 26, 13, affordable ? '#f7b32b' : '#dbe6ef', affordable ? '#b26a06' : '#a9bed0', 1.2);
        ctx.font = `900 12px ${FONT_FAMILY}`;
        ctx.fillStyle = affordable ? '#5c3200' : '#7e93a6';
        ctx.fillText(`⚡ ${item.cost} · ${core.t('houseBuy')}`, x + cardW / 2, y + 81.5);
        core.addRegion({ id: `house-buy-${item.id}`, x, y, w: cardW, h: cardH, onTap: () => core.buyHouseItem(item.id) });
      }
    });

    const bonus = core.session.housePowerBonus;
    ctx.font = `800 12px ${FONT_FAMILY}`;
    ctx.fillStyle = '#3c6185';
    ctx.fillText(core.t('houseBonus', { count: bonus }), mx + mw / 2, my + mh - 22);
  }

  private drawLeaderboardModal(ctx: CanvasRenderingContext2D, core: GameCore): void {
    const mx = 20;
    const my = 126;
    const mw = 335;
    const mh = 412;
    this.fillRoundRect(ctx, mx, my + 6, mw, mh, 16, '#284a6b');
    this.fillRoundRect(ctx, mx, my, mw, mh, 16, '#f4f9ff', '#80b1db', 2);

    ctx.textAlign = 'center';
    ctx.font = `900 20px ${FONT_FAMILY}`;
    this.drawOutlinedText(ctx, `🏆 ${core.t('leaderboardTitle')}`, mx + mw / 2, my + 32, '#1e4e78', '#ffffff', 3);

    this.fillRoundRect(ctx, mx + mw - 40, my + 14, 28, 28, 14, '#218de4', '#ffffff', 1.8);
    ctx.fillStyle = '#fff';
    ctx.font = `900 14px ${FONT_FAMILY}`;
    ctx.fillText('✕', mx + mw - 26, my + 28.5);
    core.addRegion({ id: 'lb-close', x: mx + mw - 44, y: my + 10, w: 36, h: 36, onTap: () => core.closeOverlay() });

    const p = core.session.progress;
    const entries = [
      { rank: '🥇', name: '首席电工 · 橘师傅', val: `${p.bestEndless} 连胜` },
      { rank: '🥈', name: '电路先锋 · 小花', val: `${Math.max(1, p.bestEndless - 2)} 连胜` },
      { rank: '🥉', name: '速通达人 · 三花', val: `${Math.max(1, p.bestEndless - 4)} 连胜` },
      { rank: '4', name: '极速学徒 · 狸花', val: '2 连胜' },
    ];

    entries.forEach((e, idx) => {
      const ry = my + 70 + idx * 64;
      this.fillRoundRect(ctx, mx + 16, ry, mw - 32, 52, 10, idx === 0 ? '#fff9e6' : '#e8f3fe', idx === 0 ? '#f59e0b' : '#bcd7ef', 1.4);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#1e4b72';
      ctx.font = `900 15px ${FONT_FAMILY}`;
      ctx.fillText(`${e.rank}  ${e.name}`, mx + 30, ry + 26);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#d97706';
      ctx.font = `800 14px ${FONT_FAMILY}`;
      ctx.fillText(e.val, mx + mw - 30, ry + 26);
    });

    this.fillRoundRect(ctx, mx + 78, my + 342, 179, 46, 23, '#a33905');
    const okGrad = ctx.createLinearGradient(0, my + 338, 0, my + 392);
    okGrad.addColorStop(0, '#ffa933');
    okGrad.addColorStop(1, '#e86610');
    this.fillRoundRect(ctx, mx + 78, my + 338, 179, 46, 23, okGrad, '#ffffff', 2.2);
    ctx.textAlign = 'center';
    ctx.font = `900 16px ${FONT_FAMILY}`;
    this.drawOutlinedText(ctx, core.t('close'), mx + mw / 2, my + 361.5, '#ffffff', '#7d2902', 3);
    core.addRegion({ id: 'lb-ok', x: mx + 76, y: my + 336, w: 183, h: 50, onTap: () => core.closeOverlay() });
  }

  private drawHelpModal(ctx: CanvasRenderingContext2D, core: GameCore): void {
    const mx = 22;
    const my = 128;
    const mw = 331;
    const mh = 420;
    this.fillRoundRect(ctx, mx, my + 6, mw, mh, 18, '#284a6b');
    this.fillRoundRect(ctx, mx, my, mw, mh, 18, '#f4f9ff', '#ffd564', 2.8);

    ctx.textAlign = 'center';
    ctx.font = `900 21px ${FONT_FAMILY}`;
    this.drawOutlinedText(ctx, `📖 ${core.t('helpTitle')}`, mx + mw / 2, my + 30, '#1e4e78', '#ffffff', 3);

    this.fillRoundRect(ctx, mx + mw - 40, my + 14, 28, 28, 14, '#218de4', '#ffffff', 1.8);
    ctx.fillStyle = '#fff';
    ctx.font = `900 14px ${FONT_FAMILY}`;
    ctx.fillText('✕', mx + mw - 26, my + 28.5);
    core.addRegion({ id: 'help-close', x: mx + mw - 44, y: my + 10, w: 36, h: 36, onTap: () => core.closeOverlay() });

    const rules = [
      { icon: '⚡', bg: '#fff5d6', border: '#eab308', text: core.t('helpRule1') },
      { icon: '🌉', bg: '#e6f4ff', border: '#60a5fa', text: core.t('helpRule2') },
      { icon: '🔧', bg: '#eafaf1', border: '#34d399', text: core.t('helpRule3') },
      { icon: '🐱', bg: '#fff0f5', border: '#f472b6', text: core.t('helpRule4') },
    ];

    rules.forEach((r, idx) => {
      const ry = my + 64 + idx * 70;
      this.fillRoundRect(ctx, mx + 18, ry, mw - 36, 60, 12, r.bg, r.border, 1.5);
      this.fillRoundRect(ctx, mx + 26, ry + 11, 38, 38, 10, r.border);
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 19px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(r.icon, mx + 45, ry + 31);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#234a6d';
      ctx.font = `700 12px ${FONT_FAMILY}`;
      this.drawWrappedText(ctx, r.text, mx + 74, ry + 30, mw - 102, 16, 3);
    });

    this.fillRoundRect(ctx, mx + 78, my + 356, 175, 46, 23, '#a33905');
    const okGrad = ctx.createLinearGradient(0, my + 352, 0, my + 398);
    okGrad.addColorStop(0, '#ffa933');
    okGrad.addColorStop(1, '#e86610');
    this.fillRoundRect(ctx, mx + 78, my + 352, 175, 46, 23, okGrad, '#ffffff', 2.2);
    ctx.textAlign = 'center';
    ctx.font = `900 16px ${FONT_FAMILY}`;
    this.drawOutlinedText(ctx, core.t('close'), mx + mw / 2, my + 375.5, '#ffffff', '#7d2902', 3);
    core.addRegion({ id: 'help-ok', x: mx + 76, y: my + 350, w: 179, h: 52, onTap: () => core.closeOverlay() });
  }



  private drawWorkshopModal(ctx: CanvasRenderingContext2D, core: GameCore, res: ResourceManager, timeMs: number): void {
    const mx = 14;
    const my = this.vt + 22;
    const mw = 347;
    const mh = this.vh - my - 20;
    this.fillRoundRect(ctx, mx, my + 5, mw, mh, 14, '#3a6287');
    this.fillRoundRect(ctx, mx, my, mw, mh, 14, '#f0f8ff', '#80b1db', 2);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#1e4e78';
    ctx.font = `900 18px ${FONT_FAMILY}`;
    ctx.fillText(`🎨 ${core.t('workshop')}`, mx + 16, my + 26);

    const meta = core.getMetaSummary();
    ctx.fillStyle = '#8c5c19';
    ctx.font = `800 12px ${FONT_FAMILY}`;
    ctx.fillText(`⭐ ${meta.stars}/${meta.maxStars}   🪙 ${meta.coins}`, mx + 16, my + 48);

    this.fillRoundRect(ctx, mx + mw - 38, my + 12, 26, 26, 13, '#e1f0fc', '#82b4de', 1.4);
    ctx.fillStyle = '#245885';
    ctx.font = `900 13px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText('✕', mx + mw - 25, my + 25.5);
    core.addRegion({ id: 'ws-close', x: mx + mw - 42, y: my + 8, w: 34, h: 34, onTap: () => core.closeOverlay() });

    // 4 Tabs
    const tabs: { id: 'bulbs' | 'gear' | 'poses' | 'tools'; label: string }[] = [
      { id: 'bulbs', label: core.t('tabBulbs') },
      { id: 'gear', label: core.t('tabCatGear') },
      { id: 'poses', label: core.t('tabCatPoses') },
      { id: 'tools', label: core.t('tabTools') },
    ];
    const tw = (mw - 32 - 15) / 4;
    tabs.forEach((tab, i) => {
      const tx = mx + 16 + i * (tw + 5);
      const ty = my + 64;
      const active = core.workshopTab === tab.id;
      this.fillRoundRect(ctx, tx, ty, tw, 32, 8, active ? '#ffd564' : '#e1f0fc', active ? '#c59429' : '#9bc2e4', 1.4);
      ctx.fillStyle = active ? '#6e4810' : '#2d628f';
      ctx.font = `800 10.5px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(tab.label, tx + tw / 2, ty + 16.5);
      core.addRegion({ id: `ws-tab-${tab.id}`, x: tx, y: ty, w: tw, h: 32, onTap: () => { core.play('select'); core.workshopTab = tab.id; core.workshopScrollY = 0; } });
    });

    const bodyY = my + 106;
    const bodyH = mh - 118;
    ctx.save();
    ctx.beginPath();
    ctx.rect(mx + 10, bodyY, mw - 20, bodyH);
    ctx.clip();

    const p = core.session.progress;
    let totalH = 0;

    if (core.workshopTab === 'bulbs') {
      const cw = 152;
      const ch = 128;
      meta.skins.forEach((skin, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const cx = mx + 16 + col * (cw + 11);
        const cy = bodyY + 4 + row * (ch + 10) - core.workshopScrollY;
        const locked = meta.stars < skin.cost;
        const selected = p.skin === skin.id;
        // Cartoon rounded card with glowing bulb and cute cat ears badge
        this.fillRoundRect(ctx, cx, cy, cw, ch, 14, selected ? '#fff9e6' : '#ffffff', selected ? '#f59e0b' : '#cbd5e1', selected ? 2.6 : 1.6);
        // Soft aura behind bulb
        ctx.fillStyle = skin.color;
        ctx.beginPath();
        ctx.arc(cx + cw / 2, cy + 46, 32, 0, Math.PI * 2);
        ctx.fill();

        const tex = res.get(skin.id === 'sunlight' ? 'tile-bulb-on' : `bulb-${skin.id}`) ?? res.get('tile-bulb-on');
        if (tex) ctx.drawImage(tex, cx + cw / 2 - 32, cy + 14, 64, 64);

        ctx.fillStyle = '#1e3a5f';
        ctx.font = `900 14px ${FONT_FAMILY}`;
        ctx.textAlign = 'center';
        ctx.fillText(`💡 ${core.skinName(skin.id)}`, cx + cw / 2, cy + 92);

        ctx.fillStyle = locked ? '#94a3b8' : selected ? '#d97706' : '#2563eb';
        ctx.font = `800 12px ${FONT_FAMILY}`;
        ctx.fillText(locked ? `🔒 ${core.t('starPrice', { count: skin.cost })}` : selected ? `✓ ${core.t('selected')}` : core.t('equip'), cx + cw / 2, cy + 114);
        if (!locked) {
          core.addRegion({ id: `ws-skin-${skin.id}`, x: cx, y: cy, w: cw, h: ch, clipY: bodyY, clipH: bodyH, onTap: () => { core.play('select'); core.session.setSkin(skin.id); } });
        }
      });
      totalH = 2 * (ch + 10);
    } else if (core.workshopTab === 'gear') {
      const cw = 152;
      const ch = 124;
      meta.accessories.forEach((acc, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const cx = mx + 16 + col * (cw + 11);
        const cy = bodyY + 4 + row * (ch + 10) - core.workshopScrollY;
        const unlocked = core.hasUnlockedAccessory(acc.id, acc.costCoins);
        const selected = p.catAccessory === acc.id;
        const canBuy = unlocked || meta.coins >= acc.costCoins;
        this.fillRoundRect(ctx, cx, cy, cw, ch, 10, selected ? '#fff3cf' : '#e8f4ff', selected ? '#e6ae39' : '#b2d2ec', 1.8);
        this.drawCatSprite(ctx, res, 'idle', acc.id, cx + cw / 2 - 34, cy + 8, 68, timeMs);
        ctx.fillStyle = '#20496c';
        ctx.font = `800 12.5px ${FONT_FAMILY}`;
        ctx.textAlign = 'center';
        ctx.fillText(core.accessoryName(acc.id), cx + cw / 2, cy + 88);
        ctx.fillStyle = selected ? '#b7791f' : unlocked ? '#2563eb' : canBuy ? '#8c5c19' : '#859bb0';
        ctx.font = `700 11px ${FONT_FAMILY}`;
        ctx.fillText(unlocked ? (selected ? `✓ ${core.t('selected')}` : core.t('equip')) : `🪙 ${acc.costCoins}`, cx + cw / 2, cy + 108);
        if (canBuy) {
          core.addRegion({ id: `ws-acc-${acc.id}`, x: cx, y: cy, w: cw, h: ch, clipY: bodyY, clipH: bodyH, onTap: () => { core.play('select'); core.session.buyOrEquipAccessory(acc.id); } });
        }
      });
      totalH = Math.ceil(meta.accessories.length / 2) * (ch + 10);
    } else if (core.workshopTab === 'poses') {
      const cw = 152;
      const ch = 148;
      meta.poses.forEach((pose, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const cx = mx + 16 + col * (cw + 11);
        const cy = bodyY + 4 + row * (ch + 10) - core.workshopScrollY;
        const unlocked = core.hasUnlockedPose(pose.id, pose.costCoins);
        const isWin = p.catVictoryPose === pose.id;
        const isFail = p.catFailPose === pose.id;
        const canBuy = unlocked || meta.coins >= pose.costCoins;
        this.fillRoundRect(ctx, cx, cy, cw, ch, 10, isWin || isFail ? '#fff7df' : '#e8f4ff', isWin || isFail ? '#e6ae39' : '#b2d2ec', 1.8);
        this.drawCatSprite(ctx, res, pose.id, p.catAccessory, cx + cw / 2 - 34, cy + 8, 68, timeMs);
        ctx.fillStyle = '#20496c';
        ctx.font = `800 12px ${FONT_FAMILY}`;
        ctx.textAlign = 'center';
        ctx.fillText(core.poseName(pose.id), cx + cw / 2, cy + 84);
        ctx.fillStyle = '#6c849b';
        ctx.font = `700 10px ${FONT_FAMILY}`;
        ctx.fillText(unlocked ? core.t('unlocked') : `🪙 ${pose.costCoins}`, cx + cw / 2, cy + 100);

        const b1x = cx + 8;
        const b2x = cx + cw / 2 + 3;
        const bw = cw / 2 - 11;
        this.fillRoundRect(ctx, b1x, cy + 112, bw, 26, 6, isWin ? '#f2be42' : '#f5faff', isWin ? '#b78519' : '#8bb9df', 1.2);
        ctx.fillStyle = isWin ? '#5f3c0c' : '#275b88';
        ctx.font = `800 10px ${FONT_FAMILY}`;
        ctx.fillText(isWin ? `✓ ${core.t('victoryPose')}` : core.t('setVictory'), b1x + bw / 2, cy + 125.5);

        this.fillRoundRect(ctx, b2x, cy + 112, bw, 26, 6, isFail ? '#5a9ed4' : '#f5faff', isFail ? '#2c6ea3' : '#8bb9df', 1.2);
        ctx.fillStyle = isFail ? '#ffffff' : '#275b88';
        ctx.fillText(isFail ? `✓ ${core.t('failPose')}` : core.t('setFail'), b2x + bw / 2, cy + 125.5);

        if (canBuy) {
          core.addRegion({ id: `ws-pose-w-${pose.id}`, x: b1x, y: cy + 110, w: bw, h: 30, clipY: bodyY, clipH: bodyH, onTap: () => { core.play('select'); core.session.buyOrEquipPose('victory', pose.id); } });
          core.addRegion({ id: `ws-pose-f-${pose.id}`, x: b2x, y: cy + 110, w: bw, h: 30, clipY: bodyY, clipH: bodyH, onTap: () => { core.play('select'); core.session.buyOrEquipPose('fail', pose.id); } });
        }
      });
      totalH = Math.ceil(meta.poses.length / 2) * (ch + 10);
    } else {
      const ch = 104;
      meta.toolsCatalog.forEach((item, idx) => {
        const cx = mx + 16;
        const cy = bodyY + 6 + idx * (ch + 10) - core.workshopScrollY;
        const cw = mw - 32;
        const owned = p.tools[item.id];
        const canBuy = meta.coins >= item.costCoins;
        const glyph = item.id === 'drill' ? '⚡' : item.id === 'patch' ? '🧱' : '🔧';
        const titleKey = item.id === 'drill' ? 'toolDrill' : item.id === 'patch' ? 'toolPatch' : 'toolWrench';
        const tipKey = item.id === 'drill' ? 'toolDrillTip' : item.id === 'patch' ? 'toolPatchTip' : 'toolWrenchTip';

        this.fillRoundRect(ctx, cx, cy, cw, ch, 11, '#e9f4ff', '#9ec5e6', 1.6);
        this.fillRoundRect(ctx, cx + 12, cy + 14, 44, 44, 10, TOOL_COLORS[item.id]);
        ctx.fillStyle = '#fff';
        ctx.font = `900 22px ${FONT_FAMILY}`;
        ctx.textAlign = 'center';
        ctx.fillText(glyph, cx + 34, cy + 37);

        ctx.textAlign = 'left';
        ctx.fillStyle = '#1e4b72';
        ctx.font = `900 15px ${FONT_FAMILY}`;
        ctx.fillText(core.t(titleKey), cx + 68, cy + 25, cw - 150);
        ctx.textAlign = 'right';
        ctx.fillStyle = '#2d6899';
        ctx.font = `800 11.5px ${FONT_FAMILY}`;
        ctx.fillText(core.t('toolOwned', { count: owned }), cx + cw - 14, cy + 25);
        ctx.textAlign = 'left';
        ctx.fillStyle = '#5a7891';
        ctx.font = `600 11px ${FONT_FAMILY}`;
        this.drawWrappedText(ctx, core.t(tipKey), cx + 68, cy + 48, cw - 82, 14, 2);

        this.fillRoundRect(ctx, cx + 12, cy + 68, cw - 24, 28, 8, canBuy ? '#ffd866' : '#dbe7f2', canBuy ? '#c58f23' : '#a9c0d4', 1.4);
        ctx.fillStyle = canBuy ? '#6c430d' : '#7b92a6';
        ctx.font = `800 12px ${FONT_FAMILY}`;
        ctx.textAlign = 'center';
        ctx.fillText(`🪙 ${item.costCoins} · ${core.t('buyTool')}`, cx + cw / 2, cy + 82.5);
        if (canBuy) {
          core.addRegion({ id: `ws-buy-${item.id}`, x: cx + 12, y: cy + 66, w: cw - 24, h: 32, clipY: bodyY, clipH: bodyH, onTap: () => { if (core.session.buyTool(item.id)) core.play('wrench'); } });
        }
      });
      totalH = meta.toolsCatalog.length * (ch + 10);
    }

    core.workshopMaxScrollY = Math.max(0, totalH - bodyH + 12);
    ctx.restore();
  }

  private drawResultModal(ctx: CanvasRenderingContext2D, core: GameCore, res: ResourceManager, timeMs: number, isFail: boolean): void {
    const mx = 20;
    const my = 126;
    const mw = 335;
    const mh = 412;
    this.fillRoundRect(ctx, mx, my + 6, mw, mh, 16, '#3a6287');
    this.fillRoundRect(ctx, mx, my, mw, mh, 16, '#f4f9ff', '#80b1db', 2);

    const p = core.session.progress;
    const title = isFail
      ? core.t('runOver')
      : core.session.running && core.session.run
        ? core.t(core.session.run.kind === 'daily' && core.session.run.stage + 1 >= core.session.run.total ? 'dailyDone' : 'stageClear')
        : core.t(core.session.level.id === LEVELS.length ? 'townComplete' : 'repairComplete');

    this.fillRoundRect(ctx, mx + 40, my - 14, mw - 80, 32, 16, isFail ? '#fee2e2' : '#ffe494', isFail ? '#dc2626' : '#c99228', 2);
    ctx.fillStyle = isFail ? '#991b1b' : '#74480f';
    ctx.font = `900 16px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText(title, mx + mw / 2, my + 2.5);

    // Cat Portrait celebrating / failing
    const pose = isFail ? p.catFailPose : p.catVictoryPose;
    this.drawCatSprite(ctx, res, pose, p.catAccessory, mx + mw / 2 - 44, my + 28, 88, timeMs);

    // Stars or Fail Icon
    if (!isFail) {
      const earned = core.session.running ? 3 : core.session.earned;
      const starOn = res.get('star-earned');
      const starOff = res.get('star-empty');
      for (let i = 0; i < 3; i++) {
        const sSize = i === 1 ? 44 : 36;
        const sx = mx + mw / 2 + (i - 1) * 44 - sSize / 2;
        const sy = my + (i === 1 ? 116 : 122);
        const tex = i < earned ? starOn : starOff;
        if (tex) ctx.drawImage(tex, sx, sy, sSize, sSize);
      }
    } else {
      ctx.fillStyle = '#d15b4b';
      ctx.font = `900 28px ${FONT_FAMILY}`;
      ctx.fillText('⚡✕', mx + mw / 2, my + 140);
    }

    ctx.fillStyle = '#244f77';
    ctx.font = `900 20px ${FONT_FAMILY}`;
    ctx.fillText(core.localizedLevel(), mx + mw / 2, my + 182);

    ctx.fillStyle = '#68849d';
    ctx.font = `700 11.5px ${FONT_FAMILY}`;
    const sub = isFail
      ? `${core.t(core.session.lostReason === 'time' ? 'lostTime' : 'lostSteps')} · ${core.t('streak')} ${core.session.run?.streak ?? 0}`
      : core.session.running && core.session.run
        ? `${core.t(core.session.run.kind)} · ${core.t('streak')} ${core.session.run.streak}`
        : `${core.regionName(core.session.level.region)} · ${core.t('levelNumber', { level: String(core.session.level.id).padStart(2, '0') })}`;
    ctx.fillText(sub, mx + mw / 2, my + 204);

    // 3-Column Stats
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
            { k: core.t('targetGoal'), v: `≤ ${core.session.level.reference}` },
            { k: core.t('best'), v: `${p.stars[core.session.levelIndex]}★` },
          ];
    this.fillRoundRect(ctx, mx + 18, my + 222, mw - 36, 56, 10, '#e8f3fe', '#bcd7ef', 1.2);
    stats.forEach((st, i) => {
      const colW = (mw - 36) / 3;
      const cx = mx + 18 + colW * i + colW / 2;
      ctx.fillStyle = '#6b88a1';
      ctx.font = `700 10.5px ${FONT_FAMILY}`;
      ctx.fillText(st.k, cx, my + 237);
      ctx.fillStyle = '#204d73';
      ctx.font = `900 19px ${FONT_FAMILY}`;
      ctx.fillText(st.v, cx, my + 260);
    });

    // Coins + Double bonus row or Speed Run bonus notice
    if (!isFail && core.session.running && core.session.run?.kind === 'endless') {
      const earned = core.getAttemptStars();
      const bonusSeconds = earned >= 3 ? 15 : 8;
      ctx.fillStyle = '#b45309';
      ctx.font = `800 12.5px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(`⏱ ${earned >= 3 ? '三星极速大捷' : '通关奖励'}！下关时间 +${bonusSeconds} 秒`, mx + mw / 2, my + 304);
    } else if (!isFail && !core.session.running) {
      ctx.fillStyle = '#8c5c19';
      ctx.font = `800 12px ${FONT_FAMILY}`;
      ctx.fillText(`🪙 ${core.t('coinsEarned', { count: core.runCoinsEarned })}`, mx + (core.doubleClaimed ? mw / 2 : 110), my + 300);
      if (!core.doubleClaimed) {
        this.fillRoundRect(ctx, mx + 190, my + 286, 114, 26, 13, '#ffd65c', '#d49425', 1.4);
        ctx.fillStyle = '#71450f';
        ctx.font = `800 11px ${FONT_FAMILY}`;
        ctx.fillText(core.t('doubleCoins'), mx + 247, my + 299.5);
        core.addRegion({ id: 'res-dbl', x: mx + 188, y: my + 284, w: 118, h: 30, onTap: () => core.claimDoubleCoins() });
      }
      if (core.session.usedHint) {
        ctx.fillStyle = '#7691a6';
        ctx.font = `700 10.5px ${FONT_FAMILY}`;
        ctx.fillText(core.t('hintUsed'), mx + mw / 2, my + 324);
      }
    }

    // Action buttons
    const btnY = my + 344;
    const bw = 138;
    const bh = 46;
    const leftAction = isFail || core.session.running
      ? { label: core.t('endRun'), onTap: () => core.openHome() }
      : { label: core.t('tryAgain'), onTap: () => { core.play('select'); core.session.restart(); } };
    const rightAction = isFail
      ? (() => {
          const cost = core.runFreeReviveUsed ? 15 : 0;
          const canRevive = cost === 0 || p.coins >= cost;
          return canRevive
            ? { label: cost === 0 ? core.t('reviveFree') : core.t('reviveCost', { count: cost }), onTap: () => core.reviveRun() }
            : { label: core.t('tryAgain'), onTap: () => { core.play('select'); core.session.restart(); } };
        })()
      : core.session.running && core.session.run
        ? (() => {
            const doneDaily = core.session.run.kind === 'daily' && core.session.run.stage + 1 >= core.session.run.total;
            return doneDaily
              ? { label: core.t('home'), onTap: () => core.openHome() }
              : { label: core.t('nextStage'), onTap: () => core.advanceRunStage() };
          })()
        : core.session.level.id === LEVELS.length
          ? { label: core.t('backLevels'), onTap: () => core.openLevels() }
          : { label: core.t('next'), onTap: () => core.loadLevel(core.session.levelIndex + 1) };

    this.fillRoundRect(ctx, mx + 22, btnY, bw, bh, 11, '#2d80c7', '#1a5284', 1.6);
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 13.5px ${FONT_FAMILY}`;
    ctx.fillText(leftAction.label, mx + 22 + bw / 2, btnY + bh / 2);
    core.addRegion({ id: 'res-left', x: mx + 22, y: btnY, w: bw, h: bh, onTap: leftAction.onTap });

    this.fillRoundRect(ctx, mx + mw - 22 - bw, btnY, bw, bh, 11, '#ffd452', '#bd8619', 1.8);
    ctx.fillStyle = '#6f460d';
    ctx.fillText(rightAction.label, mx + mw - 22 - bw / 2, btnY + bh / 2);
    core.addRegion({ id: 'res-right', x: mx + mw - 22 - bw, y: btnY, w: bw, h: bh, onTap: rightAction.onTap });
  }

  private drawToast(ctx: CanvasRenderingContext2D, message: string): void {
    ctx.save();
    ctx.font = `800 12px ${FONT_FAMILY}`;
    const tw = Math.min(340, Math.max(140, ctx.measureText(message).width + 28));
    const tx = (this.vw - tw) / 2;
    this.fillRoundRect(ctx, tx, this.vh - 54, tw, 32, 16, 'rgba(20, 44, 68, 0.92)', '#90bce2', 1.4);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.fillText(message, this.vw / 2, this.vh - 38, tw - 16);
    ctx.restore();
  }
}

export { isRotatable, score, turnsToMask, rotateMask, BASE_MASK };
