import test from 'node:test';
import assert from 'node:assert/strict';
import { activeEvent, eventWindow, nextEvent, nextEventWindow, upcomingEvents } from '../packages/core/src/events';
import { GameSession } from '../packages/core/src/session';
import { defaultProgress, parseProgress } from '../packages/core/src/save';

test('events rotate every three days from the player anchor without calendar dates', () => {
  const anchor = '2026-12-01';
  const start = eventWindow(anchor, anchor);
  assert(start);
  assert.equal(start.event.id, 'winter_2026');
  assert.equal(start.daysLeft, 2);
  assert.equal(start.round, 1);
  assert.equal(start.startDay, anchor);

  assert.equal(activeEvent('2026-12-03', anchor)?.id, 'winter_2026');
  assert.equal(activeEvent('2026-12-04', anchor)?.id, 'spring_2027');
  assert.equal(activeEvent('2026-11-30', anchor), null);

  const next = nextEventWindow('2026-12-03', anchor);
  assert(next);
  assert.equal(next.event.id, 'spring_2027');
  assert.equal(next.startDay, '2026-12-04');
  assert.equal(nextEvent('2026-12-03', anchor)?.id, 'spring_2027');
  assert.equal(upcomingEvents('2026-12-03', anchor, 3).length, 3);

  // Four events x three days = 12-day full cycle.
  assert.equal(activeEvent('2026-12-13', anchor)?.id, 'winter_2026');
});

test('event stages reset daily, pay daily rewards and keep the badge forever', () => {
  const session = new GameSession(defaultProgress(), () => {});
  const event = activeEvent('2026-12-03')!;
  session.refreshEvent('2026-12-03');
  assert.equal(session.markEventClear(0, '2026-12-03'), 1);
  assert.equal(session.markEventClear(1, '2026-12-03'), 2);
  assert.equal(session.markEventClear(2, '2026-12-03'), 3);

  const first = session.completeEvent(event.badgeId, '2026-12-03');
  assert.deepEqual(first, { power: 160, shards: 7, badgeNew: true });
  assert(session.progress.eventBadges.includes(event.badgeId));
  assert.deepEqual(session.completeEvent(event.badgeId, '2026-12-03'), { power: 0, shards: 0, badgeNew: false });

  session.refreshEvent('2026-12-04');
  assert.equal(session.progress.eventCleared, 0);
  const nextDay = session.completeEvent(event.badgeId, '2026-12-04');
  assert.deepEqual(nextDay, { power: 60, shards: 2, badgeNew: false }, 'daily reward repeats without the badge');

  const restored = parseProgress(JSON.stringify(session.progress));
  assert.equal(restored.eventCleared, 0);
  assert(restored.eventBadges.includes(event.badgeId));
});
