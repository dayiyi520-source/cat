import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { ART_FILES } from './src/art-files';

const publicDir = new URL('../../public/', import.meta.url);
const outDir = new URL('../../dist/', import.meta.url);
const readPublic = (file: string) => readFile(new URL(file, publicDir));
const readRoot = (file: string) => readFile(new URL(`../../${file}`, import.meta.url));

export default defineConfig(({ command }) => ({
  base: './',
  publicDir: command === 'serve' ? fileURLToPath(publicDir) : false,
  optimizeDeps: { include: ['logic-solver'] },
  plugins: [{
    name: 'circuit-runtime-art',
    apply: 'build',
    async generateBundle() {
      for (const file of new Set(Object.values(ART_FILES))) {
        this.emitFile({ type: 'asset', fileName: `art/circuit-craftsman/${file}`, source: await readPublic(`art/circuit-craftsman/${file}`) });
      }
      for (const catFile of ['cat-idle.png', 'cat-wave.png', 'cat-salute.png', 'cat-celebrate.png']) {
        this.emitFile({ type: 'asset', fileName: `assets/cat/${catFile}`, source: await readPublic(`assets/cat/${catFile}`) });
      }
      for (const family of ['noto-sans-sc', 'nunito']) {
        this.emitFile({ type: 'asset', fileName: `licenses/${family}.txt`, source: await readFile(new URL(`src/fonts/${family}-LICENSE.txt`, import.meta.url)) });
      }
      for (const [name, file] of [['phaser', 'node_modules/phaser/LICENSE.md'], ['lucide', 'node_modules/lucide/LICENSE'], ['logic-solver', 'node_modules/logic-solver/LICENSE']]) {
        this.emitFile({ type: 'asset', fileName: `licenses/${name}.txt`, source: await readRoot(file) });
      }
    },
  }],
  build: {
    outDir: fileURLToPath(outDir),
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/phaser')) return 'phaser';
          if (id.includes('node_modules/lucide')) return 'icons';
        },
      },
    },
  },
  worker: { format: 'es' },
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true,
    hmr: process.env.DISABLE_HMR !== 'true',
    watch: process.env.DISABLE_HMR === 'true' ? null : {},
  },
}));
