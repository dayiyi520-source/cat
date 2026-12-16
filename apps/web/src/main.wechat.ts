// WeChat Mini Game entry: same GameCore + CanvasRenderer as the web build.
import { CanvasRenderer } from './CanvasRenderer';
import { GameCore } from './GameCore';
import { ResourceManager } from './ResourceManager';
import { WeChatAdapter } from './platform/WeChatAdapter';

declare const wx: any;

function showBootError(err: unknown): void {
  console.error('[cat-electrician] boot/render error:', err);
  try {
    const canvas = wx?.createCanvas?.();
    const ctx = canvas?.getContext?.('2d');
    if (ctx && canvas) {
      ctx.setTransform?.(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#450a0a';
      ctx.fillRect(0, 0, canvas.width || 375, canvas.height || 667);
      ctx.fillStyle = '#fef2f2';
      ctx.font = '14px sans-serif';
      const msg = err instanceof Error ? `${err.name}: ${err.message}\n${err.stack ?? ''}` : String(err);
      msg.split('\n').slice(0, 12).forEach((line, i) => {
        ctx.fillText(line.slice(0, 48), 16, 48 + i * 20);
      });
    }
  } catch { /* ignore fallback error */ }
}

try {
  const adapter = new WeChatAdapter();
  const resources = new ResourceManager(adapter);
  const core = new GameCore(adapter);
  const renderer = new CanvasRenderer();

  core.beginBootSplash();

  adapter.onShow(() => core.handleAppShow());
  adapter.onTouchStart((pt) => core.handleTouchStart(pt));
  adapter.onTouchMove((pt) => core.handleTouchMove(pt));
  adapter.onTouchEnd((pt) => core.handleTouchEnd(pt));
  adapter.onScroll((deltaY) => core.handleScroll(deltaY));
  adapter.onKeyDown((key) => core.handleKeyDown(key));

  void resources.preload().catch(() => {
    core.loadError = true;
  }).finally(() => {
    if (!core.splashActive) {
      core.ready = true;
    }
  });

  let lastTime = 0;
  const frame = (timeMs: number) => {
    try {
      const safeTime = Number.isFinite(timeMs) && timeMs > 0 ? timeMs : adapter.now();
      const dt = lastTime === 0 ? 0.016 : Math.min(0.05, Math.max(0.001, (safeTime - lastTime) / 1000));
      lastTime = safeTime;
      core.update(dt);
      const { ctx } = adapter.getCanvas();
      renderer.render(ctx, core, resources, safeTime, adapter.getCanvas());
      adapter.requestFrame(frame);
    } catch (err) {
      showBootError(err);
    }
  };

  adapter.requestFrame(frame);
} catch (err) {
  showBootError(err);
}
