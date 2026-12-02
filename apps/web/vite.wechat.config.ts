import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// WeChat mini-game build: one IIFE file (game.js) plus converted artwork.
// Assets are emitted by tools/build-wechat.mjs, not Vite.
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  base: './',
  publicDir: false,
  build: {
    outDir: '../../dist-wechat',
    emptyOutDir: true,
    target: 'es2017',
    minify: 'esbuild',
    lib: {
      entry: 'src/main.wechat.ts',
      formats: ['iife'],
      name: 'GameBundle',
      fileName: () => 'game.js',
    },
  },
});
