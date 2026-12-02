import type { Level } from './rules';

export interface Hint {
  cell: number;
  bulb: number;
  turns: number;
  solution: number[];
  path?: number[];
}

export type HintFinder = (level: Level, rotations: readonly number[]) => Promise<Hint | null>;
