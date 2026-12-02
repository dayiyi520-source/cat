import { SAVE_KEY } from '../core/save';
import type { ProgressStore } from '../core/save';

type MiniApi = {
  getStorageSync(key: string): unknown;
  setStorageSync(key: string, value: string): void;
};

function miniApi(): MiniApi | undefined {
  const scope = globalThis as unknown as { wx?: MiniApi; tt?: MiniApi };
  return scope.wx ?? scope.tt;
}

export function createProgressStore(): ProgressStore {
  const api = miniApi();
  if (api) {
    return {
      read: () => {
        try {
          const value = api.getStorageSync(SAVE_KEY);
          return typeof value === 'string' ? value : null;
        } catch { return null; }
      },
      write: (value) => {
        try { api.setStorageSync(SAVE_KEY, value); return true; } catch { return false; }
      },
    };
  }
  return {
    read: () => {
      try { return globalThis.localStorage?.getItem(SAVE_KEY) ?? null; } catch { return null; }
    },
    write: (value) => {
      try { globalThis.localStorage?.setItem(SAVE_KEY, value); return true; } catch { return false; }
    },
  };
}
