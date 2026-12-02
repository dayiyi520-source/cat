import { createProgressStore } from './Storage';
import { loadProgress, saveProgress } from '../core/save';
import type { Progress, ProgressStore } from '../core/save';

export type { Progress };

export function createSave(): {
  store: ProgressStore;
  progress: Progress;
  persist: (progress: Progress) => void;
} {
  const store = createProgressStore();
  const progress = loadProgress(store);
  let pending: Progress | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const flush = (): void => {
    if (!pending) return;
    saveProgress(pending, store);
    pending = null;
    if (timer !== null) { clearTimeout(timer); timer = null; }
  };

  // setStorageSync blocks the main thread; batch writes and flush on hide/quit.
  const persist = (next: Progress): void => {
    pending = next;
    if (timer === null) timer = setTimeout(flush, 400);
  };

  return { store, progress, persist };
}
