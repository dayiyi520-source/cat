// Platform-neutral event tracking. The sink decides where events go:
// wx.reportEvent in the mini-game, console in preview, memory in tests.
export type AnalyticsValue = string | number | boolean;

export const ANALYTICS_EVENTS = [
  'app_open',
  'level_start',
  'level_win',
  'level_lose',
  'level_quit',
  'hint_use',
  'shuffle_use',
  'ad_request',
  'ad_result',
  'coin_gain',
  'coin_spend',
  'daily_clear',
  'endless_end',
  'share',
  'upgrade_pick',
  'upgrade_reroll',
  'quest_claim',
  'achievement_claim',
  'event_start',
  'event_clear',
  'arena_start',
  'arena_clear',
  'share_challenge',
  'revive',
  'settings_change',
] as const;

export type AnalyticsEvent = (typeof ANALYTICS_EVENTS)[number];

export interface AnalyticsSink {
  send(event: AnalyticsEvent, data: Record<string, AnalyticsValue>): void;
}

export class MemorySink implements AnalyticsSink {
  readonly events: { event: AnalyticsEvent; data: Record<string, AnalyticsValue> }[] = [];
  send(event: AnalyticsEvent, data: Record<string, AnalyticsValue>): void {
    this.events.push({ event, data });
  }
}

export class Tracker {
  private readonly start: number;

  constructor(private readonly sink: AnalyticsSink, private readonly now: () => number = Date.now) {
    this.start = now();
  }

  track(event: AnalyticsEvent, data: Record<string, AnalyticsValue> = {}): void {
    const elapsed = Math.max(0, Math.round((this.now() - this.start) / 1000));
    this.sink.send(event, { ...data, t: elapsed });
  }

  get elapsedSeconds(): number {
    return Math.max(0, Math.round((this.now() - this.start) / 1000));
  }
}
