// Zero-DOM score card used by the WeChat share sheet.
// Everything is drawn into an offscreen 2D canvas so the same code runs in the
// browser, WeChat and automated previews.
import { drawVectorCat } from './CatVectorRenderer';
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
  ctx.font = `900 46px ${FONT}`;
  ctx.fillText(secText, textX, 192, maxTextW);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = `700 16px ${FONT}`;
  ctx.fillText(`步数 ${data.moves} / 目标 ${data.par}`, textX, 232, maxTextW);

  ctx.fillStyle = '#93c5fd';
  ctx.font = `700 14px ${FONT}`;
  ctx.fillText(data.seedLabel, textX, 260, maxTextW);

  if (data.friendDeltaLine) {
    rounded(ctx, textX, 282, maxTextW, 38, 12);
    ctx.fillStyle = 'rgba(16, 185, 129, 0.18)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.58)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = '#a7f3d0';
    ctx.font = `800 14px ${FONT}`;
    ctx.fillText(data.friendDeltaLine, textX + 14, 306, maxTextW - 28);
  }

  const bannerY = data.friendDeltaLine ? 336 : 302;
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

