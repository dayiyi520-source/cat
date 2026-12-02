import { view } from 'cc';

export interface Insets {
  top: number;
  bottom: number;
}

type MiniWindow = {
  windowWidth: number;
  windowHeight: number;
  safeArea?: { top: number; bottom: number; left: number; right: number };
};

type MiniApi = {
  getWindowInfo?(): MiniWindow;
  getMenuButtonBoundingClientRect?(): { top: number; bottom: number; left: number; right: number; width: number; height: number };
};

function mini(): MiniApi | undefined {
  const scope = globalThis as unknown as { wx?: MiniApi; tt?: MiniApi };
  return scope.wx ?? scope.tt;
}

// Safe-area insets in design units. On WeChat the capsule button sits at the top
// right, so the header must start below it instead of underneath it.
export function readInsets(): Insets {
  const api = mini();
  const visible = view.getVisibleSize();
  const win = api?.getWindowInfo?.();
  const pxHeight = win?.windowHeight || (globalThis as unknown as { innerHeight?: number }).innerHeight || visible.height;
  const scale = pxHeight ? visible.height / pxHeight : 1;
  const safeTop = (win?.safeArea?.top ?? 0) * scale;
  const capsule = api?.getMenuButtonBoundingClientRect?.();
  const capsuleBottom = capsule ? capsule.bottom * scale : 0;
  const top = Math.max(safeTop, capsuleBottom, 0);
  const bottom = win?.safeArea ? (win.windowHeight - win.safeArea.bottom) * scale : 0;
  return { top, bottom: Math.max(bottom, 0) };
}
