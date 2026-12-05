import type { TextKey } from './i18n';

// Events rotate every 3 calendar days from the player's first launch. There is
// no fixed seasonal calendar: every player starts with the winter event and
// cycles through the list, so every theme is reachable within 12 days.
export const EVENT_CYCLE_DAYS = 3;

export interface SeasonalEvent {
  readonly id: string;
  readonly nameKey: TextKey;
  readonly descKey: TextKey;
  readonly badgeId: string;
  readonly badgeKey: TextKey;
}

export const SEASONAL_EVENTS: readonly SeasonalEvent[] = [
  {
    id: 'winter_2026',
    nameKey: 'eventWinterName',
    descKey: 'eventWinterDesc',
    badgeId: 'badge:winter_lantern',
    badgeKey: 'eventWinterBadge',
  },
  {
    id: 'spring_2027',
    nameKey: 'eventSpringName',
    descKey: 'eventSpringDesc',
    badgeId: 'badge:spring_lantern',
    badgeKey: 'eventSpringBadge',
  },
  {
    id: 'summer_2027',
    nameKey: 'eventSummerName',
    descKey: 'eventSummerDesc',
    badgeId: 'badge:summer_lantern',
    badgeKey: 'eventSummerBadge',
  },
  {
    id: 'autumn_2027',
    nameKey: 'eventAutumnName',
    descKey: 'eventAutumnDesc',
    badgeId: 'badge:autumn_lantern',
    badgeKey: 'eventAutumnBadge',
  },
] as const;

export interface EventWindow {
  event: SeasonalEvent;
  startDay: string;
  endDay: string;
  /** 0 = last day of the current 3-day cycle. */
  daysLeft: number;
  round: number;
}

function dayNumber(dayKey: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dayKey)) return null;
  const utc = Date.parse(`${dayKey}T00:00:00Z`);
  if (!Number.isFinite(utc)) return null;
  return Math.floor(utc / 86_400_000);
}

function formatDay(dayIndex: number): string {
  const date = new Date(dayIndex * 86_400_000);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

export function eventWindow(dayKey: string, anchorDay = dayKey): EventWindow | null {
  const anchor = dayNumber(anchorDay);
  const day = dayNumber(dayKey);
  if (anchor === null || day === null) return null;
  const offset = day - anchor;
  if (offset < 0) return null;
  const cycle = Math.floor(offset / EVENT_CYCLE_DAYS);
  const event = SEASONAL_EVENTS[cycle % SEASONAL_EVENTS.length];
  if (!event) return null;
  const start = anchor + cycle * EVENT_CYCLE_DAYS;
  return {
    event,
    startDay: formatDay(start),
    endDay: formatDay(start + EVENT_CYCLE_DAYS - 1),
    daysLeft: EVENT_CYCLE_DAYS - 1 - (offset % EVENT_CYCLE_DAYS),
    round: cycle + 1,
  };
}

export function activeEvent(dayKey: string, anchorDay = dayKey): SeasonalEvent | null {
  return eventWindow(dayKey, anchorDay)?.event ?? null;
}

export function nextEvent(dayKey: string, anchorDay = dayKey): SeasonalEvent | null {
  const current = eventWindow(dayKey, anchorDay);
  if (!current) return SEASONAL_EVENTS[0] ?? null;
  const index = SEASONAL_EVENTS.indexOf(current.event);
  return SEASONAL_EVENTS[(index + 1) % SEASONAL_EVENTS.length] ?? null;
}

export function nextEventWindow(dayKey: string, anchorDay = dayKey): EventWindow | null {
  const current = eventWindow(dayKey, anchorDay);
  const day = dayNumber(dayKey);
  if (!current || day === null) return null;
  return eventWindow(formatDay(day + current.daysLeft + 1), anchorDay);
}

export function upcomingEvents(dayKey: string, anchorDay = dayKey, count = 3): SeasonalEvent[] {
  const current = eventWindow(dayKey, anchorDay);
  if (!current) return SEASONAL_EVENTS.slice(0, count);
  const index = SEASONAL_EVENTS.indexOf(current.event);
  return Array.from({ length: Math.min(count, SEASONAL_EVENTS.length - 1) }, (_unused, offset) =>
    SEASONAL_EVENTS[(index + offset + 1) % SEASONAL_EVENTS.length]!,
  );
}

export function isEventDay(event: SeasonalEvent, dayKey: string, anchorDay = dayKey): boolean {
  return activeEvent(dayKey, anchorDay)?.id === event.id;
}
