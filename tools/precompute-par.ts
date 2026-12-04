import { writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { evaluate } from '../packages/core/src/rules';
import { solveOptimal } from '../packages/core/src/solver';

process.env.CIRCUIT_ALLOW_MISSING_PAR = '1';

const { LEVELS } = await import('../packages/core/src/campaign');

const result: Record<string, number> = {};
const timings: { id: number; par: number; reference: number; ms: number }[] = [];

for (const level of LEVELS) {
  const start = performance.now();
  const optimal = solveOptimal(level);
  const elapsed = performance.now() - start;

  if (!evaluate(level, optimal.rotations).solved) {
    throw new Error(`Verification failed for level ${level.id}`);
  }
  if (optimal.moves < 1 || optimal.moves > level.reference) {
    throw new Error(`Unexpected par=${optimal.moves} (reference=${level.reference}) for level ${level.id}`);
  }

  result[String(level.id)] = optimal.moves;
  timings.push({ id: level.id, par: optimal.moves, reference: level.reference, ms: elapsed });
}

const outPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '../packages/core/src/par.json');
writeFileSync(outPath, `${JSON.stringify(result, null, 2)}\n`, 'utf8');

const totalMs = timings.reduce((sum, item) => sum + item.ms, 0);
const maxEntry = timings.reduce((best, cur) => (cur.ms > best.ms ? cur : best), timings[0]);
const minEntry = timings.reduce((best, cur) => (cur.ms < best.ms ? cur : best), timings[0]);
const improved = timings.filter((item) => item.par < item.reference);

console.log(`Precomputed par for ${timings.length} levels -> ${path.relative(process.cwd(), outPath)}`);
console.log(`Timing: total=${totalMs.toFixed(1)}ms avg=${(totalMs / timings.length).toFixed(2)}ms min=${minEntry.ms.toFixed(2)}ms (L${minEntry.id}) max=${maxEntry.ms.toFixed(2)}ms (L${maxEntry.id})`);
console.log(`Levels with par < reference: ${improved.length}/${timings.length}`);
for (const item of improved.slice(0, 15)) {
  console.log(`  L${item.id}: par=${item.par} < reference=${item.reference}`);
}
