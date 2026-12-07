// WeChat Mini Game entry: same GameCore + CanvasRenderer as the web build.
import { CanvasRenderer } from './CanvasRenderer';
import { GameCore } from './GameCore';
import { ResourceManager } from './ResourceManager';
import { WeChatAdapter } from './platform/WeChatAdapter';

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
  const dt = lastTime === 0 ? 0.016 : Math.min(0.05, Math.max(0.001, (timeMs - lastTime) / 1000));
  lastTime = timeMs;
  core.update(dt);
  const { ctx } = adapter.getCanvas();
  renderer.render(ctx, core, resources, timeMs, adapter.getCanvas());
  adapter.requestFrame(frame);
};

adapter.requestFrame(frame);
