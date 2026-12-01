import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activePhase, defaultConfig, eventPollDelay } from '../lib/event/config.ts';

const liveAt = Date.parse(defaultConfig.liveAt);
const afterAt = Date.parse(defaultConfig.afterAt);
const scheduled = { ...defaultConfig, scheduleEnabled: true };

test('manual phases use 30 seconds before the event, 5 live, and 60 after', () => {
  assert.equal(eventPollDelay(defaultConfig, 'before', liveAt - 1000), 30_000);
  assert.equal(eventPollDelay(defaultConfig, 'live', liveAt), 5000);
  assert.equal(eventPollDelay(defaultConfig, 'after', afterAt), 60_000);
});

test('scheduled polling enters the fast window and follows both phase boundaries', () => {
  assert.equal(eventPollDelay(scheduled, 'before', liveAt - 3_600_000), 30_000);
  assert.equal(eventPollDelay(scheduled, 'before', liveAt - 125_000), 5000);
  assert.equal(eventPollDelay(scheduled, 'before', liveAt - 120_000), 5000);
  assert.equal(eventPollDelay(scheduled, 'before', liveAt - 1600), 1600);
  assert.equal(eventPollDelay(scheduled, activePhase(scheduled, liveAt), liveAt), 5000);
  assert.equal(eventPollDelay(scheduled, 'live', afterAt - 950), 950);
  assert.equal(eventPollDelay(scheduled, activePhase(scheduled, afterAt), afterAt), 60_000);
});

test('small boundary gaps stay bounded and invalid timing uses the phase default', () => {
  assert.equal(eventPollDelay(scheduled, 'before', liveAt - 30), 250);
  assert.equal(eventPollDelay(scheduled, 'live', Number.NaN), 5000);
  assert.equal(eventPollDelay({ ...scheduled, liveAt: '' }, 'before', liveAt), 30_000);
});
