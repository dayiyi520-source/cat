import test from 'node:test';
import assert from 'node:assert/strict';
import { drawShareCard } from '../apps/web/src/ShareCard';

test('share card renders to an arbitrary 2D context without DOM access', () => {
  const gradient = () => ({ addColorStop() {} });
  const ctx = new Proxy({}, {
    get: (_target, key) => {
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return gradient;
      if (key === 'measureText') return () => ({ width: 24 });
      return () => undefined;
    },
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;

  assert.doesNotThrow(() => drawShareCard(ctx, {
    brand: '猫咪小电工',
    headline: '第一束光',
    level: '街角 · 第 01 关',
    stars: 3,
    totalStars: 12,
    streak: 4,
    cleared: 8,
    total: 120,
    coins: 88,
    accessory: 'goggles',
    outfit: 'overalls',
    pose: 'celebrate',
  }, 640, 512));
});
