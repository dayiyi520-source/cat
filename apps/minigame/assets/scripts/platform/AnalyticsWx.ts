import { DEBUG } from 'cc/env';
import { Tracker } from '../core/analytics';
import type { AnalyticsSink, AnalyticsValue } from '../core/analytics';

type WechatAnalytics = {
  reportEvent?(eventId: string, data?: Record<string, string | number>): void;
};

// wx.reportEvent only accepts short string/number values; booleans are folded to
// 1/0 and long text is trimmed so an event never throws inside the game loop.
function sanitize(data: Record<string, AnalyticsValue>): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(data)) {
    if (typeof value === 'number') out[key] = Number.isFinite(value) ? Math.round(value * 100) / 100 : 0;
    else if (typeof value === 'boolean') out[key] = value ? 1 : 0;
    else out[key] = String(value).slice(0, 60);
  }
  return out;
}

const sink: AnalyticsSink = {
  send(event, data) {
    if (DEBUG) console.log('[analytics]', event, JSON.stringify(data));
    const api = (globalThis as unknown as { wx?: WechatAnalytics }).wx;
    if (!api?.reportEvent) return;
    try {
      api.reportEvent(event, sanitize(data));
    } catch { /* analytics must never break gameplay */ }
  },
};

export function createTracker(): Tracker {
  return new Tracker(sink);
}
