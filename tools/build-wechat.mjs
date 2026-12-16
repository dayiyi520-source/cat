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
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { PNG } = require('pngjs');

const run = promisify(execFile);
const root = fileURLToPath(new URL('../', import.meta.url));
const out = path.join(root, 'dist-wechat');
const artSrc = path.join(root, 'public/art/circuit-craftsman');

const APPID = process.env.WX_APPID ?? 'wx6ac3f5090a6b99c5';

// Cap each asset to roughly the size it is drawn at on a 375pt canvas.
function capFor(raw) {
  const file = `/${raw}`;
  if (file.includes('/runtime/')) return { jpeg: true, size: 720, quality: 64 };
  if (file.includes('/thumbnails/')) return { jpeg: true, size: 128, quality: 75 };
  if (file.includes('/characters/')) return { jpeg: false, size: 184 };
  if (file.includes('/tiles/')) return { jpeg: false, size: 160 };
  if (file.includes('/buttons/')) return { jpeg: false, size: 260 };
  if (file.includes('/ui/')) {
    if (file.includes('logo-main')) return { jpeg: false, size: 360 };
    if (file.includes('/btn-')) return { jpeg: false, size: 260 };
    if (file.includes('panel')) return { jpeg: false, size: 420 };
    return { jpeg: false, size: 128 };
  }
  if (file.includes('/effects/')) return { jpeg: false, size: 144 };
  if (file.includes('/props/')) return { jpeg: false, size: 180 };
  if (file.includes('/branding/')) return { jpeg: false, size: 360 };
  return { jpeg: false, size: 180 };
}

async function optimizePng(target, source) {
  const buf = await readFile(target);
  const png = PNG.sync.read(buf);
  const data = png.data;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) {
      data[i] = 0;
      data[i + 1] = 0;
      data[i + 2] = 0;
    }
  }
  const recompressed = PNG.sync.write(png, { colorType: 6, deflateLevel: 9 });
  let best = recompressed.length < buf.length ? recompressed : buf;
  if (source.endsWith('.png')) {
    const srcBuf = await readFile(source);
    const srcPng = PNG.sync.read(srcBuf);
    if (srcPng.width <= png.width && srcPng.height <= png.height && srcBuf.length < best.length) {
      best = srcBuf;
    }
  }
  if (best.length < buf.length) {
    await writeFile(target, best);
  }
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
  if (!cap.jpeg) {
    await optimizePng(target, source);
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

// 2. Artwork (split main package vs WeChat subpackages)
const subpackages = JSON.parse(await readFile(path.join(root, 'apps/web/src/subpackages.json'), 'utf8'));
const assetToSubpkg = new Map();
for (const [pkg, ids] of Object.entries(subpackages)) {
  for (const id of ids) assetToSubpkg.set(id, pkg);
}

const manifest = JSON.parse(await readFile(path.join(artSrc, 'manifest.json'), 'utf8'));
const assets = manifest.assets ?? manifest;
for (const asset of assets) {
  const cap = capFor(asset.file);
  const ext = cap.jpeg ? '.jpg' : '.png';
  const pkg = assetToSubpkg.get(asset.id);
  const baseDir = pkg ? path.join(out, 'subpackages', pkg) : out;
  const target = path.join(baseDir, 'art/circuit-craftsman', asset.file.replace(/\.[^.]+$/, ext));
  await convert(path.join(artSrc, asset.file), target, cap);
}

for (const pkg of Object.keys(subpackages)) {
  await writeFile(path.join(out, 'subpackages', pkg, 'game.js'), '// WeChat subpackage asset bundle\n');
}

// 3. Mini-game manifests
await writeFile(path.join(out, 'game.json'), JSON.stringify({
  deviceOrientation: 'portrait',
  showStatusBar: false,
  networkTimeout: { request: 5000, connectSocket: 5000, uploadFile: 5000, downloadFile: 50000 },
  subpackages: Object.keys(subpackages).map((name) => ({ name, root: `subpackages/${name}/` })),
}, null, 2));
await writeFile(path.join(out, 'project.config.json'), JSON.stringify({
  description: '猫咪小电工',
  miniprogramRoot: './',
  compileType: 'game',
  setting: { urlCheck: false, es6: false, enhance: false, minified: false },
  libVersion: 'widelyUsed',
  appid: APPID,
  projectname: 'cat-electrician',
}, null, 2));

// 4. Report (main package excludes subpackages/)
const jsSize = (await stat(path.join(out, 'game.js'))).size;
const totalAll = await dirSize(out);
let subTotal = 0;
for (const pkg of Object.keys(subpackages)) {
  subTotal += await dirSize(path.join(out, 'subpackages', pkg));
}
const mainTotal = totalAll - subTotal;
const mb = (n) => `${(n / 1024 / 1024).toFixed(2)} MB`;
const warnLimit = 3.5 * 1024 * 1024;
const hardLimit = 4 * 1024 * 1024;
console.log(`game.js   ${mb(jsSize)}`);
console.log(`assets    ${mb(mainTotal - jsSize)} (main)`);
console.log(`subpkgs   ${mb(subTotal)}`);
console.log(
  `main      ${mb(mainTotal)}${
    mainTotal > hardLimit
      ? '  ⚠ over 4 MB main package'
      : mainTotal > warnLimit
        ? '  ⚠ approaching 4 MB limit (> 3.50 MB)'
        : '  ok (<= 3.50 MB)'
  }`,
);
console.log(`output    ${path.relative(root, out)}/`);
if (mainTotal > hardLimit) process.exitCode = 1;
