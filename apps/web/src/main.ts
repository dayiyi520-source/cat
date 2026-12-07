import { CanvasRenderer } from './CanvasRenderer';
import { GameCore } from './GameCore';
import { WebPlatformAdapter } from './PlatformAdapter';
import { ResourceManager } from './ResourceManager';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
if (!canvas) {
  throw new Error('Missing #game-canvas element');
}

const adapter = new WebPlatformAdapter(canvas);
const resources = new ResourceManager(adapter);
const core = new GameCore(adapter);
const renderer = new CanvasRenderer();
if (import.meta.env.DEV) {
  (globalThis as Record<string, unknown>).__CORE__ = core;
}

// Support dev playtest query hook without exposing DOM UI
const query = new URLSearchParams(location.search);
if (import.meta.env.DEV && query.get('dashboard') === '1') {
  core.toggleDashboard();
}
if (import.meta.env.DEV && query.get('playtest') === '1') {
  const levelNum = Number(query.get('level') || 1);
  if (Number.isFinite(levelNum) && levelNum >= 1) {
    core.loadLevel(levelNum - 1);
  }
  (globalThis as Record<string, unknown>).__OHMYGAME_PLAYTEST__ = {
    snapshot: () => ({
      screen: core.session.screen,
      overlay: core.session.overlay,
      level: core.session.level.id,
      moves: core.session.moves,
      lit: core.session.circuit.lit.size,
      goals: core.session.level.goals.length,
      solved: core.evaluateSolvedSnapshot(),
      canvas: adapter.getCanvas(),
    }),
    reset: () => core.session.restart(),
  };
}

const isPlaytest = import.meta.env.DEV && query.get('playtest') === '1';
if (!isPlaytest) {
  core.beginBootSplash();
}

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
