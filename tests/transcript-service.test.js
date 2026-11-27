import assert from 'node:assert/strict';
import test from 'node:test';

import {
  TranscriptServiceError,
  createTranscriptService,
} from '../src/viewer/transcript-service.js';

const MEETINGS = [
  {
    id: 'older',
    title: 'Older Sync',
    status: 'ended',
    startedAt: '2026-03-01T10:00:00.000Z',
    endedAt: '2026-03-01T10:30:00.000Z',
    entries: [
      { id: 'o1', speaker: 'A', text: 'Retry setup was completed.', timestamp: '2026-03-01T10:01:00.000Z' },
      { id: 'o2', speaker: 'B', text: 'We will follow up tomorrow.', timestamp: '2026-03-01T10:02:00.000Z' },
    ],
  },
  {
    id: 'active',
    title: 'Active Sync',
    status: 'recording',
    startedAt: '2026-03-10T10:00:00.000Z',
    endedAt: null,
    entries: [
      { id: 'a1', speaker: 'Maya', text: 'The retry decision is stable.', timestamp: '2026-03-10T10:01:00.000Z' },
      { id: 'a2', speaker: 'Leo', text: 'We should review the rollout.', timestamp: '2026-03-10T10:02:00.000Z' },
    ],
  },
];

function fixture(initial = MEETINGS) {
  let meetings = structuredClone(initial);
  const service = createTranscriptService({
    readMeetings: async () => structuredClone(meetings),
    pollIntervalMs: 2,
  });
  return {
    service,
    set(next) {
      meetings = structuredClone(next);
    },
  };
}

test('lists and searches newest stored meetings with stable references', async () => {
  const { service } = fixture();
  const page = await service.listTranscripts({ limit: 1 });
  assert.equal(page.meetings[0].meetingId, 'active');
  assert.equal(page.hasMore, true);

  const search = await service.searchTranscripts({ query: 'retry decision' });
  assert.equal(search.results[0].matches[0].meetingId, 'active');
  assert.equal(search.results[0].matches[0].turnId, 'a1');
  service.destroy();
});

test('outlines, expands context, and reads ranges in source order', async () => {
  const { service } = fixture();
  const outline = await service.getTranscriptOutline({ meetingId: 'active', limit: 1 });
  assert.equal(outline.turns[0].preview, 'The retry decision is stable.');
  assert.equal(outline.turns[0].text, undefined);
  assert.equal(outline.hasMore, true);

  const context = await service.getTranscriptContext({
    meetingId: 'active',
    turnId: 'a2',
    before: 1,
    after: 1,
  });
  assert.deepEqual(context.turns.map((turn) => turn.turnId), ['a1', 'a2']);

  const range = await service.getTurnRange({
    meetingId: 'active',
    startTurnId: 'a1',
    limit: 1,
  });
  assert.deepEqual(range.turns.map((turn) => turn.turnId), ['a1']);
  assert.equal(range.hasMore, true);
  service.destroy();
});

test('returns compact selected/current meeting context', async () => {
  const { service } = fixture();
  const current = await service.getMeetingContext();
  assert.equal(current.meeting.meetingId, 'active');
  assert.equal(current.cursor, 'a2');
  assert.equal(current.recentTurns.length, 2);
  service.destroy();
});

test('watches only new turns and avoids duplicate cursors', async () => {
  const state = fixture();
  const pending = state.service.watchTranscript({
    meetingId: 'current',
    afterTurnId: 'a2',
    maxWaitMs: 100,
  });
  setTimeout(() => {
    state.set(MEETINGS.map((meeting) =>
      meeting.id === 'active'
        ? {
            ...meeting,
            entries: [
              ...meeting.entries,
              { id: 'a3', speaker: 'Maya', text: 'Action item recorded.', timestamp: '2026-03-10T10:03:00.000Z' },
            ],
          }
        : meeting,
    ));
  }, 10);
  const watched = await pending;
  assert.equal(watched.cursor, 'a3');
  assert.deepEqual(watched.turns.map((turn) => turn.turnId), ['a3']);

  const timeout = await state.service.watchTranscript({
    meetingId: 'current',
    afterTurnId: 'a3',
    maxWaitMs: 5,
  });
  assert.equal(timeout.timedOut, true);
  assert.deepEqual(timeout.turns, []);
  state.service.destroy();
});

test('distinguishes no active meeting, ended meeting, and abort', async () => {
  const ended = structuredClone(MEETINGS);
  ended.find((meeting) => meeting.id === 'active').status = 'ended';
  const state = fixture(ended);
  const none = await state.service.watchTranscript({ meetingId: 'current', maxWaitMs: 1 });
  assert.equal(none.meetingStatus, 'none');

  const complete = await state.service.watchTranscript({
    meetingId: 'active',
    afterTurnId: 'a2',
    maxWaitMs: 10,
  });
  assert.equal(complete.ended, true);

  const controller = new AbortController();
  controller.abort();
  const aborted = await state.service.watchTranscript({
    meetingId: 'active',
    afterTurnId: 'a2',
    signal: controller.signal,
  });
  assert.equal(aborted.meetingStatus, 'aborted');
  state.service.destroy();
});

test('throws structured errors for missing references and bad ranges', async () => {
  const { service } = fixture();
  await assert.rejects(
    () => service.getTranscriptContext({ meetingId: 'missing', turnId: 'x' }),
    (error) => error instanceof TranscriptServiceError && error.code === 'meeting_not_found',
  );
  await assert.rejects(
    () => service.getTurnRange({ meetingId: 'active', endTimestamp: 'invalid' }),
    (error) => error instanceof TranscriptServiceError && error.code === 'invalid_timestamp',
  );
  service.destroy();
});
