import { evaluate } from './rules';
import type { Level } from './rules';
import { solveOptimal } from './solver';

export const DEFAULT_PAR_TIMEOUT_MS = 5000;

export function isDevOrTestEnv(): boolean {
  try {
    const metaEnv = (import.meta as unknown as { env?: { DEV?: boolean; MODE?: string } }).env;
    if (metaEnv) {
      if (metaEnv.DEV === true || metaEnv.MODE === 'test' || metaEnv.MODE === 'development') return true;
      if (metaEnv.DEV === false) return false;
    }
  } catch {
    // ignore
  }
  try {
    if (typeof process !== 'undefined' && process.env) {
      if (process.env.NODE_ENV === 'production') return false;
      if (
        process.env.NODE_ENV === 'test'
        || process.env.NODE_ENV === 'development'
        || Boolean(process.env.npm_lifecycle_event)
        || Boolean(process.versions?.node)
      ) {
        return true;
      }
    }
  } catch {
    // ignore
  }
  return false;
}

export function resolveOptimalPar(level: Level, timeoutMs = DEFAULT_PAR_TIMEOUT_MS): { par: number; exact: boolean } {
  try {
    const optimal = solveOptimal(level, undefined, { timeoutMs });
    if (!evaluate(level, optimal.rotations).solved) {
      throw new Error(`Optimal solution failed evaluation for level ${level.id}`);
    }
    return { par: optimal.moves, exact: true };
  } catch (err) {
    if (isDevOrTestEnv()) {
      throw err;
    }
    console.warn(`[Circuit] Failed to solve optimal par for level ${level.id}, falling back to reference=${level.reference}:`, err);
    return { par: level.reference, exact: false };
  }
}
