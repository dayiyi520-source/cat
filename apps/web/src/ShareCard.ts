// Zero-DOM score card used by the WeChat share sheet.
// Everything is drawn into an offscreen 2D canvas so the same code runs in the
// browser, WeChat and automated previews.
import { drawVectorCat } from './CatVectorRenderer';
import { formatCustomShareCode } from '@circuit/core/custom';
import { DIRECTIONS, tilePorts } from '@circuit/core/rules';
import type { Tile } from '@circuit/core/rules';
import type { CatPoseId } from '@circuit/core/save';

export interface ShareCardData {
  brand: string;
  headline: string;
  level: string;
  stars: number;
  totalStars: number;
  streak: number;
  cleared: number;
  total: number;
  coins: number;
  accessory: string;
  outfit: string;
  pose: CatPoseId;
}

const FONT = "PingFang SC, Hiragino Sans GB, Microsoft YaHei, system-ui, sans-serif";

function rounded(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function star(ctx: CanvasRenderingContext2D, cx: number, cy: number, outer: number, inner: number, fill: string, stroke: string): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = -Math.PI / 2 + (Math.PI * i) / 5;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 2;
  ctx.stroke();
}

function circuitBackdrop(ctx: CanvasRenderingContext2D, w: number, h: number, accent: string): void {
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#0d213d');
  grad.addColorStop(0.55, '#142b42');
  grad.addColorStop(1, '#091827');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  ctx.globalAlpha = 0.28;
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2;
  const paths: [number, number][][] = [
    [[24, 92], [24, 40], [128, 40], [128, 8]],
    [[w - 24, 120], [w - 24, 56], [w - 150, 56], [w - 150, 16]],
    [[12, h - 90], [70, h - 90], [70, h - 32]],
    [[w - 8, h - 120], [w - 96, h - 120], [w - 96, h - 16]],
  ];
  for (const path of paths) {
    ctx.beginPath();
    path.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.stroke();
    for (const [x, y] of path) {
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fillStyle = accent;
      ctx.fill();
    }
  }
  ctx.restore();

  const glow = ctx.createRadialGradient(w * 0.26, h * 0.58, 10, w * 0.26, h * 0.58, w * 0.42);
  glow.addColorStop(0, 'rgba(255, 214, 92, 0.24)');
  glow.addColorStop(1, 'rgba(255, 214, 92, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);
}

export function drawShareCard(
  ctx: CanvasRenderingContext2D,
  data: ShareCardData,
  width = 640,
  height = 512,
): void {
  const accent = '#fbbf24';
  circuitBackdrop(ctx, width, height, '#38bdf8');

  const pad = 26;
  const pw = width - pad * 2;
  const ph = height - pad * 2;
  rounded(ctx, pad, pad, pw, ph, 28);
  ctx.fillStyle = 'rgba(9, 24, 40, 0.78)';
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 3;
  ctx.stroke();

  // Cat hero (vector, no external image needed).
  const catSize = 268;
  drawVectorCat(ctx, {
    pose: data.pose,
    accessory: data.accessory,
    outfit: data.outfit,
    x: 44,
    y: 150,
    size: catSize,
    timeMs: 0,
  });

  const textX = 336;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#fde68a';
  ctx.font = `800 20px ${FONT}`;
  ctx.fillText(data.brand, textX, 104);

  ctx.fillStyle = '#93c5fd';
  ctx.font = `700 15px ${FONT}`;
  ctx.fillText(data.level, textX, 136);

  ctx.fillStyle = '#ffffff';
  ctx.font = `900 38px ${FONT}`;
  ctx.fillText(data.headline, textX, 188, pw - (textX - pad) - 28);

  // Stars
  const starY = 238;
  for (let i = 0; i < 3; i++) {
    const cx = textX + 26 + i * 62;
    const earned = i < data.stars;
    star(ctx, cx, starY, 25, 11, earned ? '#ffd447' : 'rgba(148, 163, 184, 0.35)', earned ? '#b45309' : 'rgba(148, 163, 184, 0.5)');
  }

  ctx.fillStyle = '#e2e8f0';
  ctx.font = `700 16px ${FONT}`;
  const lines = [
    ` ${data.totalStars} 星 ·  ${data.cleared}/${data.total}`,
    ` 连胜 ${data.streak} · 电量 ${data.coins} 电量`,
  ];
  lines.forEach((line, i) => ctx.fillText(line, textX, 294 + i * 30));

  rounded(ctx, textX, 362, pw - (textX - pad) - 28, 54, 16);
  ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(125, 211, 252, 0.52)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#bae6fd';
  ctx.font = `700 15px ${FONT}`;
  ctx.fillText('来挑战我的电路手速！', textX + 18, 395, 210);

  // Foxing footer
  ctx.fillStyle = 'rgba(226, 232, 240, 0.55)';
  ctx.font = `600 12px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('猫咪小电工 · 来电了喵', width / 2, height - 18);
}

export interface ArenaShareCardData {
  brand: string;
  headline: string;
  seconds: number;
  moves: number;
  par: number;
  seed: number;
  copyLine: string;
  seedLabel: string;
  speedTierLabel?: string;
  compareLine?: string;
  isFriendChallenge?: boolean;
  friendDeltaLine?: string;
  accessory: string;
  outfit: string;
  pose: CatPoseId;
}

export function drawArenaShareCard(
  ctx: CanvasRenderingContext2D,
  data: ArenaShareCardData,
  width = 640,
  height = 512,
): void {
  const accent = data.isFriendChallenge ? '#38bdf8' : '#fbbf24';
  circuitBackdrop(ctx, width, height, accent);

  const pad = 26;
  const pw = width - pad * 2;
  const ph = height - pad * 2;
  rounded(ctx, pad, pad, pw, ph, 28);
  ctx.fillStyle = 'rgba(9, 24, 40, 0.82)';
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 3;
  ctx.stroke();

  // Vector cat hero (reuses existing renderer, zero image assets)
  drawVectorCat(ctx, {
    pose: data.pose,
    accessory: data.accessory,
    outfit: data.outfit,
    x: 42,
    y: 146,
    size: 266,
    timeMs: 0,
  });

  const textX = 332;
  const maxTextW = pw - (textX - pad) - 24;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#fde68a';
  ctx.font = `800 19px ${FONT}`;
  ctx.fillText(data.brand, textX, 96, maxTextW);

  ctx.fillStyle = '#7dd3fc';
  ctx.font = `700 15px ${FONT}`;
  ctx.fillText(data.headline, textX, 128, maxTextW);

  const secText = `${(Math.round(data.seconds * 10) / 10).toFixed(1)} 秒`;
  ctx.fillStyle = '#ffffff';
  ctx.font = `900 44px ${FONT}`;
  ctx.fillText(secText, textX, 188, maxTextW - (data.speedTierLabel ? 96 : 0));

  if (data.speedTierLabel) {
    rounded(ctx, textX + maxTextW - 88, 152, 88, 30, 15);
    ctx.fillStyle = 'rgba(251, 191, 36, 0.22)';
    ctx.fill();
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = '#fef08a';
    ctx.font = `900 13px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(data.speedTierLabel, textX + maxTextW - 44, 172, 76);
    ctx.textAlign = 'left';
  }

  const leftSec = Math.max(0, 60 - data.seconds).toFixed(1);
  ctx.fillStyle = '#cbd5e1';
  ctx.font = `700 15px ${FONT}`;
  ctx.fillText(`步数 ${data.moves} / 目标 ${data.par} · 余 ${leftSec} 秒`, textX, 226, maxTextW);

  ctx.fillStyle = '#93c5fd';
  ctx.font = `700 14px ${FONT}`;
  ctx.fillText(data.seedLabel, textX, 254, maxTextW);

  const deltaText = data.friendDeltaLine ?? data.compareLine;
  if (deltaText) {
    rounded(ctx, textX, 276, maxTextW, 38, 12);
    ctx.fillStyle = data.friendDeltaLine ? 'rgba(16, 185, 129, 0.2)' : 'rgba(56, 189, 248, 0.16)';
    ctx.fill();
    ctx.strokeStyle = data.friendDeltaLine ? 'rgba(52, 211, 153, 0.6)' : 'rgba(125, 211, 252, 0.5)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = data.friendDeltaLine ? '#a7f3d0' : '#bae6fd';
    ctx.font = `800 13.5px ${FONT}`;
    ctx.fillText(deltaText, textX + 14, 300, maxTextW - 28);
  }

  const bannerY = deltaText ? 330 : 298;
  rounded(ctx, textX, bannerY, maxTextW, 74, 16);
  ctx.fillStyle = 'rgba(251, 191, 36, 0.15)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.55)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#fef3c7';
  ctx.font = `800 15px ${FONT}`;
  ctx.fillText(data.copyLine, textX + 16, bannerY + 42, maxTextW - 32);

  ctx.fillStyle = 'rgba(226, 232, 240, 0.55)';
  ctx.font = `600 12px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('猫咪小电工 · 60 秒电路擂台', width / 2, height - 18);
}

export interface CustomShareCardData {
  brand: string;
  title: string;
  headline: string;
  moves: number;
  par: number;
  size: number;
  tiles: readonly Tile[];
  rotations: readonly number[];
  code: string;
  isAuthor: boolean;
  recordLine: string;
  compareLine: string;
  copyHint: string;
  accessory: string;
  outfit: string;
  pose: CatPoseId;
}

function drawMiniCircuitBoard(
  ctx: CanvasRenderingContext2D,
  bx: number,
  by: number,
  boardPx: number,
  size: number,
  tiles: readonly Tile[],
  rotations: readonly number[],
): void {
  rounded(ctx, bx, by, boardPx, boardPx, 18);
  ctx.fillStyle = '#0b1d35';
  ctx.fill();
  ctx.strokeStyle = 'rgba(125, 211, 252, 0.55)';
  ctx.lineWidth = 2;
  ctx.stroke();

  const pad = 14;
  const gap = 4;
  const cell = (boardPx - pad * 2 - gap * (size - 1)) / size;
  for (let i = 0; i < tiles.length && i < size * size; i++) {
    const tile = tiles[i];
    const rot = rotations[i] ?? tile.solution;
    const col = i % size;
    const row = Math.floor(i / size);
    const x = bx + pad + col * (cell + gap);
    const y = by + pad + row * (cell + gap);
    const cx = x + cell / 2;
    const cy = y + cell / 2;

    const isEmpty = tile.kind === 'empty';
    const isRock = tile.kind === 'rock' || tile.kind === 'obstacle' || tile.kind === 'pit';
    rounded(ctx, x, y, cell, cell, 6);
    ctx.fillStyle = isEmpty
      ? 'rgba(15, 39, 68, 0.55)'
      : isRock
        ? '#334155'
        : tile.kind === 'power'
          ? '#1e3a8a'
          : tile.kind === 'bulb'
            ? '#78350f'
            : '#132d4c';
    ctx.fill();
    ctx.strokeStyle = isEmpty ? 'rgba(71, 85, 105, 0.3)' : 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = 1;
    ctx.stroke();

    if (isEmpty || isRock) continue;

    const { inMask, outMask } = tilePorts(tile, rot);
    const mask = inMask | outMask;
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = Math.max(3, cell * 0.14);
    ctx.lineCap = 'round';
    for (const dir of DIRECTIONS) {
      if ((mask & dir.bit) === 0) continue;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + dir.dx * (cell * 0.44), cy + dir.dy * (cell * 0.44));
      ctx.stroke();
    }

    if (tile.kind === 'power') {
      ctx.beginPath();
      ctx.arc(cx, cy, cell * 0.24, 0, Math.PI * 2);
      ctx.fillStyle = '#38bdf8';
      ctx.fill();
    } else if (tile.kind === 'bulb') {
      ctx.beginPath();
      ctx.arc(cx, cy, cell * 0.24, 0, Math.PI * 2);
      ctx.fillStyle = '#fde047';
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(cx, cy, cell * 0.1, 0, Math.PI * 2);
      ctx.fillStyle = '#fef08a';
      ctx.fill();
    }
  }
}

export function drawCustomShareCard(
  ctx: CanvasRenderingContext2D,
  data: CustomShareCardData,
  width = 640,
  height = 512,
): void {
  const accent = data.isAuthor ? '#fbbf24' : '#38bdf8';
  circuitBackdrop(ctx, width, height, accent);

  const pad = 26;
  const pw = width - pad * 2;
  const ph = height - pad * 2;
  rounded(ctx, pad, pad, pw, ph, 28);
  ctx.fillStyle = 'rgba(9, 24, 40, 0.84)';
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 3;
  ctx.stroke();

  // Left: Miniature circuit board snapshot + corner vector cat mascot
  drawMiniCircuitBoard(ctx, 48, 66, 248, data.size, data.tiles, data.rotations);
  drawVectorCat(ctx, {
    pose: data.pose,
    accessory: data.accessory,
    outfit: data.outfit,
    x: 42,
    y: 332,
    size: 132,
    timeMs: 0,
  });

  // Left-bottom author/challenger badge beside mini cat
  rounded(ctx, 180, 354, 118, 66, 14);
  ctx.fillStyle = data.isAuthor ? 'rgba(251, 191, 36, 0.16)' : 'rgba(56, 189, 248, 0.16)';
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fde68a';
  ctx.font = `900 15px ${FONT}`;
  ctx.fillText(`${data.size}×${data.size} 谜题`, 239, 381);
  ctx.fillStyle = '#cbd5e1';
  ctx.font = `700 12px ${FONT}`;
  ctx.fillText(`理论最优 ${data.par} 步`, 239, 404);

  const textX = 326;
  const maxTextW = pw - (textX - pad) - 24;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#fde68a';
  ctx.font = `800 18px ${FONT}`;
  ctx.fillText(data.brand, textX, 88, maxTextW);

  ctx.fillStyle = '#93c5fd';
  ctx.font = `700 14.5px ${FONT}`;
  ctx.fillText(data.title, textX, 118, maxTextW);

  ctx.fillStyle = '#ffffff';
  ctx.font = `900 34px ${FONT}`;
  ctx.fillText(data.headline, textX, 168, maxTextW);

  ctx.fillStyle = '#e2e8f0';
  ctx.font = `700 15px ${FONT}`;
  ctx.fillText(data.recordLine, textX, 206, maxTextW);

  // Comparison highlight strip
  rounded(ctx, textX, 232, maxTextW, 48, 12);
  ctx.fillStyle = 'rgba(16, 185, 129, 0.2)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(52, 211, 153, 0.6)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.fillStyle = '#a7f3d0';
  ctx.font = `800 14px ${FONT}`;
  ctx.fillText(data.compareLine, textX + 14, 261, maxTextW - 28);

  // Formatted share code box
  const formattedCode = formatCustomShareCode(data.code);
  rounded(ctx, textX, 298, maxTextW, 92, 16);
  ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(125, 211, 252, 0.55)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#7dd3fc';
  ctx.font = `700 12.5px ${FONT}`;
  ctx.fillText('专属挑战分享码', textX + 16, 324, maxTextW - 32);

  ctx.fillStyle = '#ffffff';
  ctx.font = `900 16px ${FONT}`;
  ctx.fillText(formattedCode, textX + 16, 352, maxTextW - 32);

  ctx.fillStyle = '#fef3c7';
  ctx.font = `700 12.5px ${FONT}`;
  ctx.fillText(data.copyHint, textX + 16, 376, maxTextW - 32);

  ctx.fillStyle = 'rgba(226, 232, 240, 0.55)';
  ctx.font = `600 12px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('猫咪小电工 · 自制电路工坊', width / 2, height - 18);
}
