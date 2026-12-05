import test from 'node:test';
import assert from 'node:assert/strict';
import { MemorySink, Tracker } from '../packages/core/src/analytics';

test('tracker stamps events with session seconds', () => {
  let clock = 1000;
  const sink = new MemorySink();
  const tracker = new Tracker(sink, () => clock);
  tracker.track('app_open', { mode: 'campaign' });
  clock += 7500;
  tracker.track('level_win', { level: 3, stars: 2 });
  assert.deepEqual(sink.events[0].data, { mode: 'campaign', t: 0 });
  assert.deepEqual(sink.events[1].data, { level: 3, stars: 2, t: 8 });
  assert.equal(tracker.elapsedSeconds, 8);
});
