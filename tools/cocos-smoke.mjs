#!/usr/bin/env node
// Headless smoke test for the Cocos mini-game build.
//
//   node tools/cocos-smoke.mjs            # builds nothing, expects http://127.0.0.1:8124
//   node tools/cocos-smoke.mjs http://127.0.0.1:9000 /tmp/shots
//
// Requires a WebGL-capable Chrome plus `playwright-core` (dev-only, not committed
// as a dependency because it drags a browser requirement). If the module is
// missing the script explains what to install and exits cleanly.

import { mkdir } from 'node:fs/promises';

const url = process.argv[2] ?? 'http://127.0.0.1:8124/';
const outDir = process.argv[3] ?? 'tmp/cocos-smoke';

let chromium;
try {
  ({ chromium } = await import('playwright-core'));
} catch {
  console.error('playwright-core is not installed. Run: npm i -D playwright-core');
  process.exit(0);
}

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2 });
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));

await mkdir(outDir, { recursive: true });
await page.goto(url, { waitUntil: 'load', timeout: 30000 });
await page.waitForTimeout(4500);
await page.screenshot({ path: `${outDir}/board.png` });

const component = `window.cc.director.getScene().getChildByName('Canvas').getChildByName('GameRoot').getComponent('GameRoot')`;
const state = await page.evaluate(`(() => {
  const game = ${component};
  const rotatable = ['straight', 'elbow', 'tee'];
  game.session.progress.unlocked = 40;
  for (const level of [0, 19, 39]) {
    game.session.load(level);
    game.session.level.tiles.forEach((tile, index) => {
      if (!tile.required || !rotatable.includes(tile.kind)) return;
      let guard = 0;
      while (game.session.rotations[index] !== tile.solution && guard++ < 4) game.session.rotate(index);
    });
    if (game.session.phase !== 'won') throw new Error('level ' + (level + 1) + ' did not solve');
  }
  return { solved: true, size: game.session.level.size, stars: game.session.progress.stars.filter(Boolean).length };
})()`);

await page.waitForTimeout(600);
await page.screenshot({ path: `${outDir}/result.png` });
await browser.close();

console.log(JSON.stringify({ ...state, errors }, null, 1));
if (errors.length) process.exit(1);
