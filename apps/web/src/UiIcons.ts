// Programmatic UI icons. All game icons are drawn as canvas vectors so the
// browser and WeChat builds look the same and never depend on emoji fonts.

export type UiIconName =
  | 'bolt' | 'shard' | 'star' | 'trophy' | 'gift' | 'lock' | 'check' | 'clock' | 'close'
  | 'hint' | 'drill' | 'brick' | 'wrench' | 'toolbox' | 'shield' | 'foot' | 'fire'
  | 'book' | 'home' | 'calendar' | 'medal' | 'lantern' | 'tv' | 'cat'
  | 'sun' | 'moon' | 'rain' | 'snow'
  | 'bed' | 'lamp' | 'bowl' | 'pinwheel' | 'fish' | 'yarn' | 'chair'
  | 'shirt' | 'hat' | 'sparkle' | 'hand' | 'alert' | 'battery' | 'bridge' | 'arrow' | 'play' | 'restart';

export interface UiIconColors {
  fill?: string;
  stroke?: string;
  accent?: string;
}

const DEFAULT_COLORS: Record<UiIconName, Required<UiIconColors>> = {
  bolt: { fill: '#fbbf24', stroke: '#b45309', accent: '#fff7ed' },
  shard: { fill: '#7dd3fc', stroke: '#0369a1', accent: '#e0f2fe' },
  star: { fill: '#fbbf24', stroke: '#b45309', accent: '#fff7ed' },
  trophy: { fill: '#fbbf24', stroke: '#92400e', accent: '#fff7ed' },
  gift: { fill: '#f59e0b', stroke: '#92400e', accent: '#fef3c7' },
  lock: { fill: '#94a3b8', stroke: '#475569', accent: '#e2e8f0' },
  check: { fill: '#34d399', stroke: '#047857', accent: '#ecfdf5' },
  clock: { fill: '#e0f2fe', stroke: '#0369a1', accent: '#7dd3fc' },
  close: { fill: '#f87171', stroke: '#991b1b', accent: '#fee2e2' },
  hint: { fill: '#fde047', stroke: '#92400e', accent: '#fff7d6' },
  drill: { fill: '#fb923c', stroke: '#7c2d12', accent: '#ffedd5' },
  brick: { fill: '#c2410c', stroke: '#7c2d12', accent: '#ffedd5' },
  wrench: { fill: '#7dd3fc', stroke: '#075985', accent: '#e0f2fe' },
  toolbox: { fill: '#f59e0b', stroke: '#92400e', accent: '#fef3c7' },
  shield: { fill: '#60a5fa', stroke: '#1e3a8a', accent: '#dbeafe' },
  foot: { fill: '#a78bfa', stroke: '#4c1d95', accent: '#ede9fe' },
  fire: { fill: '#fb923c', stroke: '#9a3412', accent: '#ffedd5' },
  book: { fill: '#93c5fd', stroke: '#1e3a8a', accent: '#dbeafe' },
  home: { fill: '#fde68a', stroke: '#92400e', accent: '#fffbeb' },
  calendar: { fill: '#bae6fd', stroke: '#0369a1', accent: '#f0f9ff' },
  medal: { fill: '#fde047', stroke: '#92400e', accent: '#fff7ed' },
  lantern: { fill: '#ef4444', stroke: '#7f1d1d', accent: '#fde047' },
  tv: { fill: '#38bdf8', stroke: '#075985', accent: '#e0f2fe' },
  cat: { fill: '#ffd966', stroke: '#244765', accent: '#f3a3a8' },
  sun: { fill: '#fde047', stroke: '#b45309', accent: '#fff7ed' },
  moon: { fill: '#c4b5fd', stroke: '#4c1d95', accent: '#ede9fe' },
  rain: { fill: '#7dd3fc', stroke: '#0369a1', accent: '#e0f2fe' },
  snow: { fill: '#e0f2fe', stroke: '#0369a1', accent: '#ffffff' },
  bed: { fill: '#f9a8d4', stroke: '#9d174d', accent: '#fdf2f8' },
  lamp: { fill: '#fde047', stroke: '#92400e', accent: '#fffbeb' },
  bowl: { fill: '#d6b18a', stroke: '#78350f', accent: '#fef3c7' },
  pinwheel: { fill: '#f472b6', stroke: '#9d174d', accent: '#fdf2f8' },
  fish: { fill: '#7dd3fc', stroke: '#0369a1', accent: '#e0f2fe' },
  yarn: { fill: '#f9a8d4', stroke: '#9d174d', accent: '#fdf2f8' },
  chair: { fill: '#fbbf24', stroke: '#92400e', accent: '#fff7ed' },
  shirt: { fill: '#60a5fa', stroke: '#1e3a8a', accent: '#dbeafe' },
  hat: { fill: '#f59e0b', stroke: '#92400e', accent: '#fef3c7' },
  sparkle: { fill: '#fef08a', stroke: '#b45309', accent: '#ffffff' },
  hand: { fill: '#fbbf24', stroke: '#92400e', accent: '#fff7ed' },
  alert: { fill: '#fbbf24', stroke: '#92400e', accent: '#fff7ed' },
  battery: { fill: '#34d399', stroke: '#047857', accent: '#ecfdf5' },
  bridge: { fill: '#93c5fd', stroke: '#1e3a8a', accent: '#dbeafe' },
  arrow: { fill: '#38bdf8', stroke: '#075985', accent: '#e0f2fe' },
  play: { fill: '#34d399', stroke: '#047857', accent: '#ecfdf5' },
  restart: { fill: '#93c5fd', stroke: '#1d4ed8', accent: '#eff6ff' },
};

export function drawUiIcon(
  ctx: CanvasRenderingContext2D,
  name: UiIconName,
  x: number,
  y: number,
  size: number,
  colors: UiIconColors = {},
): void {
  const c = { ...DEFAULT_COLORS[name], ...colors };
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 24, size / 24);
  ctx.lineWidth = 1.8;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = c.stroke;
  ctx.fillStyle = c.fill;

  switch (name) {
    case 'bolt':
      ctx.beginPath();
      ctx.moveTo(3, -11);
      ctx.lineTo(-7, 1);
      ctx.lineTo(-1, 1);
      ctx.lineTo(-4, 11);
      ctx.lineTo(7, -2);
      ctx.lineTo(1, -2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    case 'shard':
      // A small gear reads as "gear shard" and never looks like a random pentagon.
      for (let i = 0; i < 8; i++) {
        ctx.save();
        ctx.rotate((Math.PI / 4) * i);
        ctx.fillRect(-2.2, -10.5, 4.4, 4);
        ctx.strokeRect(-2.2, -10.5, 4.4, 4);
        ctx.restore();
      }
      ctx.beginPath();
      ctx.arc(0, 0, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = c.accent;
      ctx.beginPath();
      ctx.arc(0, 0, 3, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'star':
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (Math.PI / 5) * i;
        const r = i % 2 === 0 ? 10 : 4.4;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    case 'trophy':
      ctx.beginPath();
      ctx.moveTo(-7, -9);
      ctx.lineTo(7, -9);
      ctx.lineTo(6, 1);
      ctx.quadraticCurveTo(0, 8, -6, 1);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-7, -6);
      ctx.quadraticCurveTo(-12, -5, -11, 0);
      ctx.quadraticCurveTo(-10, 3, -5, 2);
      ctx.moveTo(7, -6);
      ctx.quadraticCurveTo(12, -5, 11, 0);
      ctx.quadraticCurveTo(10, 3, 5, 2);
      ctx.stroke();
      ctx.fillStyle = c.accent;
      ctx.fillRect(-7, 8, 14, 3);
      ctx.strokeRect(-7, 8, 14, 3);
      break;
    case 'gift':
      ctx.fillRect(-9, -2, 18, 12);
      ctx.strokeRect(-9, -2, 18, 12);
      ctx.fillStyle = c.accent;
      ctx.fillRect(-9, -6, 18, 5);
      ctx.strokeRect(-9, -6, 18, 5);
      ctx.fillRect(-2, -8, 4, 18);
      ctx.strokeRect(-2, -8, 4, 18);
      ctx.beginPath();
      ctx.moveTo(-2, -6);
      ctx.quadraticCurveTo(-9, -11, -10, -6);
      ctx.quadraticCurveTo(-8, -4, -2, -5);
      ctx.moveTo(2, -6);
      ctx.quadraticCurveTo(9, -11, 10, -6);
      ctx.quadraticCurveTo(8, -4, 2, -5);
      ctx.stroke();
      break;
    case 'lock':
      ctx.fillRect(-8, -1, 16, 12);
      ctx.strokeRect(-8, -1, 16, 12);
      ctx.beginPath();
      ctx.arc(0, -2, 5, Math.PI, 0);
      ctx.stroke();
      ctx.fillStyle = c.accent;
      ctx.beginPath();
      ctx.arc(0, 4, 2.2, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'check':
      ctx.strokeStyle = c.fill;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(-8, 0);
      ctx.lineTo(-2, 6);
      ctx.lineTo(9, -7);
      ctx.stroke();
      break;
    case 'clock':
      ctx.beginPath();
      ctx.arc(0, 0, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, -5);
      ctx.lineTo(0, 1);
      ctx.lineTo(4, 3);
      ctx.stroke();
      break;
    case 'close':
      ctx.strokeStyle = c.fill;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(-7, -7);
      ctx.lineTo(7, 7);
      ctx.moveTo(7, -7);
      ctx.lineTo(-7, 7);
      ctx.stroke();
      break;
    case 'hint':
      ctx.beginPath();
      ctx.arc(0, -2, 7, Math.PI * 0.85, Math.PI * 2.15);
      ctx.quadraticCurveTo(4, 5, 3, 6);
      ctx.lineTo(-3, 6);
      ctx.quadraticCurveTo(-4, 5, -4.5, 3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = c.accent;
      ctx.fillRect(-3, 7, 6, 4);
      ctx.strokeRect(-3, 7, 6, 4);
      break;
    case 'drill':
      // Corded power drill: motor body, pistol grip, chuck and bit.
      ctx.fillStyle = c.fill;
      ctx.fillRect(-10, -7, 14, 10);
      ctx.strokeRect(-10, -7, 14, 10);
      ctx.beginPath();
      ctx.moveTo(-5, 3);
      ctx.lineTo(-8, 11);
      ctx.lineTo(-2.5, 11);
      ctx.lineTo(0.5, 3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = c.accent;
      ctx.fillRect(3, -6, 5, 8);
      ctx.strokeRect(3, -6, 5, 8);
      ctx.fillStyle = c.stroke;
      ctx.fillRect(8, -3.5, 8, 3);
      ctx.beginPath();
      ctx.moveTo(16, -5);
      ctx.lineTo(19, -2);
      ctx.lineTo(16, 1);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = c.accent;
      ctx.fillRect(-7, -8, 5, 2.5);
      break;
    case 'brick':
      ctx.fillStyle = c.fill;
      ctx.fillRect(-10, -7, 20, 14);
      ctx.strokeRect(-10, -7, 20, 14);
      ctx.strokeStyle = c.accent;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-10, -2.5);
      ctx.lineTo(10, -2.5);
      ctx.moveTo(-10, 2.5);
      ctx.lineTo(10, 2.5);
      ctx.moveTo(-4, -7);
      ctx.lineTo(-4, -2.5);
      ctx.moveTo(4, -2.5);
      ctx.lineTo(4, 2.5);
      ctx.moveTo(-4, 2.5);
      ctx.lineTo(-4, 7);
      ctx.stroke();
      break;
    case 'wrench':
      // Open-end spanner with a long handle and a clear U-shaped jaw.
      ctx.save();
      ctx.rotate(-0.55);
      ctx.beginPath();
      ctx.moveTo(-6, -4);
      ctx.lineTo(-8, -11);
      ctx.lineTo(-3.5, -11);
      ctx.lineTo(-1.8, -6.5);
      ctx.lineTo(1.8, -6.5);
      ctx.lineTo(3.5, -11);
      ctx.lineTo(8, -11);
      ctx.lineTo(6, -4);
      ctx.lineTo(3, -1);
      ctx.lineTo(3, 10);
      ctx.lineTo(-3, 10);
      ctx.lineTo(-3, -1);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = c.accent;
      ctx.fillRect(-3, 4, 6, 2);
      ctx.restore();
      break;
    case 'toolbox':
      ctx.fillRect(-9, -3, 18, 11);
      ctx.strokeRect(-9, -3, 18, 11);
      ctx.beginPath();
      ctx.arc(0, -3, 4, Math.PI, 0);
      ctx.stroke();
      ctx.fillStyle = c.accent;
      ctx.fillRect(-2, -1, 4, 4);
      ctx.strokeRect(-2, -1, 4, 4);
      break;
    case 'shield':
      ctx.beginPath();
      ctx.moveTo(0, -10);
      ctx.lineTo(9, -6);
      ctx.lineTo(7, 4);
      ctx.quadraticCurveTo(0, 11, 0, 11);
      ctx.quadraticCurveTo(0, 11, -7, 4);
      ctx.lineTo(-9, -6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = c.accent;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -5);
      ctx.lineTo(0, 5);
      ctx.stroke();
      break;
    case 'foot':
      ctx.beginPath();
      ctx.ellipse(0, 3, 5, 7, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.arc(-6 + i * 4, -7, 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      break;
    case 'fire':
      ctx.beginPath();
      ctx.moveTo(0, -11);
      ctx.quadraticCurveTo(9, -2, 6, 4);
      ctx.quadraticCurveTo(4, 9, 0, 10);
      ctx.quadraticCurveTo(-6, 8, -7, 2);
      ctx.quadraticCurveTo(-9, -3, 0, -11);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = c.accent;
      ctx.beginPath();
      ctx.moveTo(0, -2);
      ctx.quadraticCurveTo(4, 3, 2, 6);
      ctx.quadraticCurveTo(0, 8, -2, 5);
      ctx.quadraticCurveTo(-3, 2, 0, -2);
      ctx.fill();
      break;
    case 'book':
      ctx.beginPath();
      ctx.moveTo(-10, -7);
      ctx.quadraticCurveTo(-5, -10, 0, -7);
      ctx.quadraticCurveTo(5, -10, 10, -7);
      ctx.lineTo(10, 7);
      ctx.quadraticCurveTo(5, 4, 0, 7);
      ctx.quadraticCurveTo(-5, 4, -10, 7);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, -7);
      ctx.lineTo(0, 7);
      ctx.stroke();
      break;
    case 'home':
      ctx.beginPath();
      ctx.moveTo(-10, -1);
      ctx.lineTo(0, -10);
      ctx.lineTo(10, -1);
      ctx.lineTo(8, 9);
      ctx.lineTo(-8, 9);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = c.accent;
      ctx.fillRect(-2, 1, 4, 8);
      ctx.strokeRect(-2, 1, 4, 8);
      break;
    case 'calendar':
      ctx.fillStyle = c.accent;
      ctx.fillRect(-9, -7, 18, 15);
      ctx.strokeRect(-9, -7, 18, 15);
      ctx.fillStyle = c.fill;
      ctx.fillRect(-9, -7, 18, 5);
      ctx.strokeRect(-9, -7, 18, 5);
      ctx.beginPath();
      ctx.moveTo(-4, -10);
      ctx.lineTo(-4, -5);
      ctx.moveTo(4, -10);
      ctx.lineTo(4, -5);
      ctx.stroke();
      ctx.fillStyle = c.stroke;
      for (let row = 0; row < 2; row++) {
        for (let col = 0; col < 3; col++) {
          ctx.fillRect(-6 + col * 5, 1 + row * 4, 2, 2);
        }
      }
      break;
    case 'medal':
      ctx.fillStyle = c.fill;
      ctx.beginPath();
      ctx.arc(0, -1, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = c.stroke;
      ctx.beginPath();
      ctx.moveTo(-5, 5);
      ctx.lineTo(-8, 11);
      ctx.lineTo(-2, 9);
      ctx.lineTo(0, 12);
      ctx.lineTo(2, 9);
      ctx.lineTo(8, 11);
      ctx.lineTo(5, 5);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = c.accent;
      ctx.beginPath();
      ctx.arc(0, -1, 3, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'lantern':
      ctx.fillStyle = c.fill;
      ctx.beginPath();
      ctx.ellipse(0, 0, 8, 7, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = c.accent;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-6.5, -3);
      ctx.quadraticCurveTo(0, 0, 6.5, -3);
      ctx.moveTo(-6.5, 2);
      ctx.quadraticCurveTo(0, 5, 6.5, 2);
      ctx.stroke();
      ctx.fillStyle = c.accent;
      ctx.fillRect(-4.5, -10, 9, 2.4);
      ctx.fillRect(-4.5, 7.2, 9, 2.4);
      ctx.fillRect(-1, 9.4, 2, 4);
      break;
    case 'tv':
      ctx.fillStyle = c.accent;
      ctx.fillRect(-10, -7, 20, 13);
      ctx.strokeRect(-10, -7, 20, 13);
      ctx.fillStyle = c.fill;
      ctx.beginPath();
      ctx.moveTo(-2, -3);
      ctx.lineTo(5, 0);
      ctx.lineTo(-2, 3);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-5, 9);
      ctx.lineTo(5, 9);
      ctx.stroke();
      break;
    case 'cat':
      ctx.fillStyle = c.accent;
      ctx.beginPath();
      ctx.moveTo(-8, -2);
      ctx.lineTo(-6, -10);
      ctx.lineTo(-1, -6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(8, -2);
      ctx.lineTo(6, -10);
      ctx.lineTo(1, -6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = c.fill;
      ctx.beginPath();
      ctx.arc(0, 1, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = c.stroke;
      ctx.beginPath();
      ctx.arc(-2.6, 0, 0.9, 0, Math.PI * 2);
      ctx.arc(2.6, 0, 0.9, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'sun':
      ctx.beginPath();
      ctx.arc(0, 0, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      for (let i = 0; i < 8; i++) {
        ctx.save();
        ctx.rotate((Math.PI / 4) * i);
        ctx.beginPath();
        ctx.moveTo(0, -9);
        ctx.lineTo(0, -12);
        ctx.stroke();
        ctx.restore();
      }
      break;
    case 'moon':
      ctx.beginPath();
      ctx.arc(0, 0, 8, 0.6, Math.PI * 2 - 0.6);
      ctx.quadraticCurveTo(3, 0, 0, 0);
      ctx.fill();
      ctx.stroke();
      break;
    case 'rain':
      ctx.beginPath();
      ctx.arc(-4, -3, 5, 0, Math.PI * 2);
      ctx.arc(3, -4, 6, 0, Math.PI * 2);
      ctx.arc(6, 0, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.moveTo(-7 + i * 6, 6);
        ctx.lineTo(-9 + i * 6, 11);
        ctx.stroke();
      }
      break;
    case 'snow':
      for (let i = 0; i < 3; i++) {
        ctx.save();
        ctx.rotate((Math.PI / 3) * i);
        ctx.beginPath();
        ctx.moveTo(0, -9);
        ctx.lineTo(0, 9);
        ctx.stroke();
        ctx.restore();
      }
      ctx.beginPath();
      ctx.arc(0, 0, 2, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'bed':
      ctx.fillRect(-10, -1, 20, 7);
      ctx.strokeRect(-10, -1, 20, 7);
      ctx.fillStyle = c.accent;
      ctx.fillRect(-7, -4, 6, 3);
      ctx.strokeRect(-7, -4, 6, 3);
      ctx.fillStyle = c.fill;
      ctx.fillRect(-10, 6, 3, 5);
      ctx.fillRect(7, 6, 3, 5);
      break;
    case 'lamp':
      // Desk/floor lamp: narrow top, wide shade, stem and base.
      ctx.beginPath();
      ctx.moveTo(-4, -7);
      ctx.lineTo(4, -7);
      ctx.lineTo(8, 0);
      ctx.lineTo(-8, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = c.stroke;
      ctx.fillRect(-1.2, 0, 2.4, 8);
      ctx.fillRect(-5, 8, 10, 2.4);
      ctx.fillStyle = c.accent;
      ctx.beginPath();
      ctx.arc(0, -3, 2.6, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'bowl':
      ctx.beginPath();
      ctx.moveTo(-9, -3);
      ctx.quadraticCurveTo(0, 11, 9, -3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = c.accent;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-6, -3);
      ctx.quadraticCurveTo(0, 2, 6, -3);
      ctx.stroke();
      break;
    case 'pinwheel':
      for (let i = 0; i < 4; i++) {
        ctx.save();
        ctx.rotate((Math.PI / 2) * i);
        ctx.fillStyle = i % 2 === 0 ? c.fill : c.accent;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -9);
        ctx.lineTo(7, -3);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      break;
    case 'fish':
      ctx.beginPath();
      ctx.ellipse(-1, 0, 7, 4.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(5, 0);
      ctx.lineTo(10, -5);
      ctx.lineTo(10, 5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = c.stroke;
      ctx.beginPath();
      ctx.arc(-4, -1, 1, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'yarn':
      ctx.beginPath();
      ctx.arc(0, 0, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = c.accent;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(-2, 0, 5, -1, 2);
      ctx.arc(2, 1, 5, 2, 5);
      ctx.stroke();
      ctx.strokeStyle = c.stroke;
      ctx.beginPath();
      ctx.moveTo(6, 5);
      ctx.quadraticCurveTo(11, 8, 8, 11);
      ctx.stroke();
      break;
    case 'chair':
      ctx.fillStyle = c.fill;
      ctx.fillRect(-7, -8, 14, 8);
      ctx.strokeRect(-7, -8, 14, 8);
      ctx.fillRect(-7, 0, 14, 6);
      ctx.strokeRect(-7, 0, 14, 6);
      ctx.fillStyle = c.stroke;
      ctx.fillRect(-6, 6, 2, 5);
      ctx.fillRect(4, 6, 2, 5);
      break;
    case 'shirt':
      ctx.beginPath();
      ctx.moveTo(-5, -8);
      ctx.lineTo(-10, -4);
      ctx.lineTo(-7, 0);
      ctx.lineTo(-4, -2);
      ctx.lineTo(-4, 9);
      ctx.lineTo(4, 9);
      ctx.lineTo(4, -2);
      ctx.lineTo(7, 0);
      ctx.lineTo(10, -4);
      ctx.lineTo(5, -8);
      ctx.quadraticCurveTo(0, -4, -5, -8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    case 'hat':
      ctx.beginPath();
      ctx.ellipse(0, 4, 11, 4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, -1, 6, Math.PI, 0);
      ctx.lineTo(6, 3);
      ctx.lineTo(-6, 3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    case 'hand':
      ctx.beginPath();
      ctx.moveTo(-4, 10);
      ctx.lineTo(-7, 2);
      ctx.quadraticCurveTo(-8, -1, -5.5, -1);
      ctx.quadraticCurveTo(-3, -1, -3, 2);
      ctx.lineTo(-3, -7);
      ctx.quadraticCurveTo(-3, -10, 0, -10);
      ctx.quadraticCurveTo(3, -10, 3, -7);
      ctx.lineTo(3, 0);
      ctx.lineTo(5, -2);
      ctx.quadraticCurveTo(8, -2, 8, 1);
      ctx.lineTo(8, 5);
      ctx.quadraticCurveTo(5, 10, 0, 10);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    case 'alert':
      ctx.beginPath();
      ctx.moveTo(0, -10);
      ctx.lineTo(10, 8);
      ctx.lineTo(-10, 8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = c.stroke;
      ctx.fillRect(-1, -4, 2, 7);
      ctx.beginPath();
      ctx.arc(0, 5.5, 1.4, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'battery':
      ctx.strokeRect(-8, -5, 14, 10);
      ctx.fillRect(-8, -5, 4, 10);
      ctx.fillRect(6, -2, 3, 4);
      ctx.beginPath();
      ctx.moveTo(-2, -8);
      ctx.lineTo(-5, 0);
      ctx.lineTo(-1, 0);
      ctx.lineTo(-3, 8);
      ctx.lineTo(4, -1);
      ctx.lineTo(0, -1);
      ctx.closePath();
      ctx.fill();
      break;
    case 'bridge':
      ctx.fillRect(-10, -2, 20, 5);
      ctx.strokeRect(-10, -2, 20, 5);
      ctx.beginPath();
      ctx.moveTo(-8, 3);
      ctx.quadraticCurveTo(0, 10, 8, 3);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-7, -2);
      ctx.lineTo(-7, -9);
      ctx.moveTo(7, -2);
      ctx.lineTo(7, -9);
      ctx.stroke();
      break;
    case 'arrow':
      ctx.beginPath();
      ctx.moveTo(-9, 0);
      ctx.lineTo(7, 0);
      ctx.moveTo(2, -5);
      ctx.lineTo(7, 0);
      ctx.lineTo(2, 5);
      ctx.stroke();
      break;
    case 'sparkle':
      ctx.beginPath();
      ctx.moveTo(0, -10);
      ctx.lineTo(2.5, -2.5);
      ctx.lineTo(10, 0);
      ctx.lineTo(2.5, 2.5);
      ctx.lineTo(0, 10);
      ctx.lineTo(-2.5, 2.5);
      ctx.lineTo(-10, 0);
      ctx.lineTo(-2.5, -2.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    case 'play':
      ctx.beginPath();
      ctx.moveTo(-5, -7);
      ctx.lineTo(7, 0);
      ctx.lineTo(-5, 7);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    case 'restart':
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0.5, 7.6, -Math.PI * 0.25, Math.PI * 1.48);
      ctx.stroke();
      ctx.fillStyle = c.stroke;
      ctx.beginPath();
      ctx.moveTo(6.5, -9.5);
      ctx.lineTo(8.5, -2.5);
      ctx.lineTo(1.5, -4);
      ctx.closePath();
      ctx.fill();
      break;
  }

  ctx.restore();
}
