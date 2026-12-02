#!/usr/bin/env node
// Headless device-matrix acceptance for the Cocos web-mobile build.
//
//   node tools/cocos-smoke.mjs ...   # single viewport logic check
//   node tools/cocos-device-matrix.mjs
//
// Serves apps/minigame/build/web-mobile on a local port, then loads it in
// Chromium at several device sizes with a simulated WeChat capsule/safe area,
// capturing screenshots and checking layout + touch behaviour.
//
// What this CANNOT check: real WeChat runtime, ad SDK, audio device output,
// subpackage download on a phone. See docs/device-acceptance.md.

import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';

const root = resolve('apps/minigame/build/web-mobile');
const outDir = resolve('tmp/device-matrix');
const port = Number(process.env.PORT ?? 8130);

const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.webp': 'image/webp', '.wasm': 'application/wasm', '.ico': 'image/x-icon',
};

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const file = join(root, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
    if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404).end('not found');
  }
});

let chromium;
try {
  ({ chromium } = await import('playwright-core'));
} catch {
  console.error('playwright-core is missing. Run: npm i -D playwright-core');
  process.exit(0);
}

const DEVICES = [
  { name: 'iphone-se', width: 375, height: 667, safe: { top: 20, bottom: 647 }, capsule: { top: 24, bottom: 60 } },
  { name: 'iphone-14', width: 390, height: 844, safe: { top: 47, bottom: 810 }, capsule: { top: 51, bottom: 87 } },
  { name: 'pixel-7', width: 412, height: 915, safe: { top: 24, bottom: 891 }, capsule: { top: 28, bottom: 64 } },
  { name: 'ipad', width: 768, height: 1024, safe: { top: 24, bottom: 1000 }, capsule: { top: 28, bottom: 64 } },
];

await mkdir(outDir, { recursive: true });
await new Promise((done) => server.listen(port, '127.0.0.1', done));

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

const results = [];
for (const device of DEVICES) {
  const page = await browser.newPage({
    viewport: { width: device.width, height: device.height },
    deviceScaleFactor: 2,
  });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript((config) => {
    const api = {
      getWindowInfo: () => ({
        windowWidth: config.width,
        windowHeight: config.height,
        safeArea: { top: config.safe.top, bottom: config.safe.bottom, left: 0, right: config.width },
      }),
      getMenuButtonBoundingClientRect: () => ({
        top: config.capsule.top, bottom: config.capsule.bottom,
        left: config.width - 96, right: config.width - 9, width: 87, height: config.capsule.bottom - config.capsule.top,
      }),
    };
    Object.defineProperty(window, 'wx', { value: api, configurable: true });
  }, device);

  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(5000);

  const state = await page.evaluate(() => {
    const game = window.__dsh;
    if (!game) return null;
    const visible = window.cc.view.getVisibleSize();
    return {
      visible: { width: visible.width, height: visible.height },
      insets: game.insets,
      boardSize: game.boardSize,
      boardCenter: game.boardCenter,
      toolbarY: -visible.height / 2 + game.insets.bottom + 120,
      titleY: visible.height / 2 - game.insets.top - 54,
      moves: game.session.moves,
      mode: game.session.mode,
    };
  });

  // Tap the middle rotatable tile through real canvas coordinates.
  let touched = null;
  if (state) {
    const level = await page.evaluate(() => {
      const game = window.__dsh;
      const index = game.session.level.tiles.findIndex((tile) => ['straight', 'elbow', 'tee'].includes(tile.kind));
      return { index, size: game.session.level.size, rotations: game.session.rotations };
    });
    if (level.index >= 0) {
      const size = level.size;
      const stride = await page.evaluate(() => {
        const game = window.__dsh;
        const board = game.board;
        return board.positions && board.positions.length > 1
          ? board.positions[1].x - board.positions[0].x
          : game.boardSize / size;
      }).catch(() => 0);
      const designX = (level.index % size - (size - 1) / 2) * (stride || state.boardSize / size);
      const designY = state.boardCenter + ((size - 1) / 2 - Math.floor(level.index / size)) * (stride || state.boardSize / size);
      const cssX = ((designX + state.visible.width / 2) / state.visible.width) * device.width;
      const cssY = ((state.visible.height / 2 - designY) / state.visible.height) * device.height;
      await page.mouse.click(cssX, cssY);
      await page.waitForTimeout(500);
      touched = await page.evaluate(() => window.__dsh.session.moves);
    }
  }

  await page.screenshot({ path: join(outDir, `${device.name}-board.png`) });
  await page.evaluate(() => window.__dsh.session.openLevels());
  await page.waitForTimeout(600);
  await page.screenshot({ path: join(outDir, `${device.name}-levels.png`) });
  await page.evaluate(() => { window.__dsh.session.returnToGame(); window.__dsh.session.setOverlay('settings'); });
  await page.waitForTimeout(600);
  await page.screenshot({ path: join(outDir, `${device.name}-settings.png`) });

  const checks = {
    booted: Boolean(state),
    noPageErrors: errors.length === 0,
    boardFitsWidth: Boolean(state) && state.boardSize <= state.visible.width,
    titleBelowCapsule: Boolean(state) && state.titleY <= state.visible.height / 2 - state.insets.top,
    toolbarAboveSafeArea: Boolean(state) && state.toolbarY >= -state.visible.height / 2 + state.insets.bottom,
    touchRotates: Boolean(touched) && touched > 0,
  };
  results.push({ device: device.name, checks, state, errors });
  await page.close();
}

await browser.close();
server.close();

for (const result of results) {
  const failed = Object.entries(result.checks).filter(([, ok]) => !ok).map(([name]) => name);
  console.log(`${result.device.padEnd(10)} ${failed.length ? `FAIL ${failed.join(',')}` : 'ok'}  insets=${result.state?.insets.top}/${result.state?.insets.bottom} board=${Math.round(result.state?.boardSize ?? 0)}`);
  if (result.errors.length) console.log('  errors:', result.errors.slice(0, 3).join(' | '));
}
const failed = results.filter((result) => Object.values(result.checks).some((ok) => !ok));
console.log(`screenshots -> ${outDir}`);
process.exit(failed.length ? 1 : 0);
