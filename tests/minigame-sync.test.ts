import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (path: string): string => readFileSync(`${root}${path}`, 'utf8');

// The Cocos project must open and compile without running the sync script, so
// the generated core copies are committed. This test keeps them honest.
test('committed Cocos core copies match packages/core', () => {
  const tool = read('tools/sync-minigame.mjs');
  const match = tool.match(/const CORE_MODULES = \[([^\]]+)\]/);
  assert(match, 'CORE_MODULES is declared');
  const files = [...match[1].matchAll(/'([^']+)'/g)].map((entry) => entry[1]);
  assert(files.includes('analytics.ts'), 'analytics is synced');
  for (const file of files) {
    assert.equal(
      read(`apps/minigame/assets/scripts/core/${file}`),
      read(`packages/core/src/${file}`),
      `${file} is in sync`,
    );
  }
  assert(read('apps/minigame/assets/scripts/core/geometry.ts').includes('"revision"'));
  assert(read('apps/minigame/assets/scripts/generated/art-map.ts').includes("'tile-elbow'"));
});
