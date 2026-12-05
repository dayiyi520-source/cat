#!/usr/bin/env node
// Builds the zero-DOM canvas client for WeChat Mini Game.
//
//   node tools/build-wechat.mjs
//
// Output: dist-wechat/ (game.js, game.json, project.config.json, art/)
// WeChat rejects .webp inside packages, so artwork is re-encoded to PNG/JPEG.

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const run = promisify(execFile);
const root = fileURLToPath(new URL('../', import.meta.url));
const out = path.join(root, 'dist-wechat');
const artSrc = path.join(root, 'public/art/circuit-craftsman');
const catSrc = path.join(root, 'public/assets/cat');

const APPID = process.env.WX_APPID ?? 'wx6ac3f5090a6b99c5';

// Cap each asset to roughly the size it is drawn at on a 375pt canvas.
function capFor(raw) {
  const file = `/${raw}`;
  if (file.includes('/runtime/')) return { jpeg: true, size: 900, quality: 70 };
  if (file.includes('/thumbnails/')) return { jpeg: true, size: 140, quality: 78 };
  if (file.includes('/characters/')) return { jpeg: false, size: 320 };
  if (file.includes('/tiles/')) return { jpeg: false, size: 192 };
  if (file.includes('/buttons/')) return { jpeg: false, size: 104 };
  if (file.includes('/ui/')) return { jpeg: false, size: file.includes('panel') ? 480 : 200 };
  if (file.includes('/effects/')) return { jpeg: false, size: 160 };
  if (file.includes('/props/')) return { jpeg: false, size: 160 };
  if (file.includes('/branding/')) return { jpeg: false, size: 260 };
  return { jpeg: false, size: 256 };
}

async function convert(source, target, cap) {
  await mkdir(path.dirname(target), { recursive: true });
  try {
    if (cap.jpeg) {
      await run('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', String(cap.quality ?? 82), '-Z', String(cap.size), source, '--out', target]);
    } else {
      await run('sips', ['-s', 'format', 'png', '-Z', String(cap.size), source, '--out', target]);
    }
  } catch {
    if (cap.jpeg) {
      await run('convert', [source, '-quality', String(cap.quality ?? 82), '-resize', `${cap.size}x${cap.size}>`, target]);
    } else {
      await run('convert', [source, '-resize', `${cap.size}x${cap.size}>`, target]);
    }
  }
}

async function dirSize(dir) {
  let total = 0;
  const walk = async (current) => {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) await walk(full);
      else total += (await stat(full)).size;
    }
  };
  await walk(dir);
  return total;
}

// 1. JS bundle
await rm(out, { recursive: true, force: true });
await run(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'build', '--config', 'apps/web/vite.wechat.config.ts'], { cwd: root });

// 2. Artwork
const manifest = JSON.parse(await readFile(path.join(artSrc, 'manifest.json'), 'utf8'));
const assets = manifest.assets ?? manifest;
for (const asset of assets) {
  const cap = capFor(asset.file);
  const ext = cap.jpeg ? '.jpg' : '.png';
  const target = path.join(out, 'art/circuit-craftsman', asset.file.replace(/\.[^.]+$/, ext));
  await convert(path.join(artSrc, asset.file), target, cap);
}
for (const pose of ['idle', 'wave', 'salute', 'celebrate']) {
  await convert(path.join(catSrc, `cat-${pose}.png`), path.join(out, `assets/cat/cat-${pose}.png`), { jpeg: false, size: 360 });
}

// 3. Mini-game manifests
await writeFile(path.join(out, 'game.json'), JSON.stringify({
  deviceOrientation: 'portrait',
  showStatusBar: false,
  networkTimeout: { request: 5000, connectSocket: 5000, uploadFile: 5000, downloadFile: 50000 },
}, null, 2));
await writeFile(path.join(out, 'project.config.json'), JSON.stringify({
  description: '猫咪小电工',
  miniprogramRoot: './',
  compileType: 'game',
  setting: { urlCheck: false, es6: true, minified: true },
  libVersion: 'widelyUsed',
  appid: APPID,
  projectname: 'cat-electrician',
}, null, 2));

// 4. Report
const jsSize = (await stat(path.join(out, 'game.js'))).size;
const total = await dirSize(out);
const mb = (n) => `${(n / 1024 / 1024).toFixed(2)} MB`;
console.log(`game.js   ${mb(jsSize)}`);
console.log(`assets    ${mb(total - jsSize)}`);
console.log(`total     ${mb(total)}${total > 4 * 1024 * 1024 ? '  ⚠ over 4 MB main package' : '  ok (<= 4 MB)'}`);
console.log(`output    ${path.relative(root, out)}/`);
if (total > 4 * 1024 * 1024) process.exitCode = 1;
