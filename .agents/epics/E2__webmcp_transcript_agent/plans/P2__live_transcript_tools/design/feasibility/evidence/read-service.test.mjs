import assert from 'node:assert/strict';
import test from 'node:test';

import { createReadService } from './read-service.mjs';

const meetings = [
  {
    id: 'older',
    title: 'Older Sync',
    startedAt: '2026-03-01T10:00:00.000Z',
    status: 'ended',
    entries: [
      { id: 'o1', speaker: 'A', text: 'Retry setup was completed.', timestamp: '2026-03-01T10:01:00.000Z' },
      { id: 'o2', speaker: 'B', text: 'We will follow up tomorrow.', timestamp: '2026-03-01T10:02:00.000Z' },
    ],
  },
  {
    id: 'active',
    title: 'Active Sync',
    startedAt: '2026-03-10T10:00:00.000Z',
    status: 'recording',
    entries: [
      { id: 'a1', speaker: 'Maya', text: 'The retry decision is stable.', timestamp: '2026-03-10T10:01:00.000Z' },
      { id: 'a2', speaker: 'Leo', text: 'We should review the rollout.', timestamp: '2026-03-10T10:02:00.000Z' },
    ],
  },
];

function serviceFactory(snapshot = meetings) {
  let data = structuredClone(snapshot);
  return {
    service: createReadService({
      readMeetings: async () => structuredClone(data),
      pollIntervalMs: 2,
    }),
    set(next) {
      data = structuredClone(next);
    },
  };
}

test('lists, searches, outlines, and reads stable context/ranges', async () => {
  const { service } = serviceFactory();
  const page = await service.listTranscripts({ limit: 1 });
  assert.equal(page.meetings[0].meetingId, 'active');
  assert.equal(page.hasMore, true);

  const search = await service.searchTranscripts({ query: 'retry decision' });
  assert.equal(search[0].meetingId, undefined);
  assert.equal(search[0].matches[0].meetingId, 'active');
  assert.equal(search[0].matches[0].turnId, 'a1');

  const outline = await service.getTranscriptOutline({ meetingId: 'active', limit: 1 });
  assert.equal(outline.turns[0].preview, 'The retry decision is stable.');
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
});

test('watches only new live turns, advances cursor, and avoids duplicates', async () => {
  const fixture = serviceFactory();
  const context = await fixture.service.getMeetingContext();
  assert.equal(context.meeting.meetingId, 'active');
  assert.equal(context.cursor, 'a2');

  const pending = fixture.service.watchTranscript({
    meetingId: 'current',
    afterTurnId: 'a2',
    maxWaitMs: 100,
  });
  setTimeout(() => {
    fixture.set(meetings.map((meeting) =>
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

  const timeout = await fixture.service.watchTranscript({
    meetingId: 'current',
    afterTurnId: 'a3',
    maxWaitMs: 5,
  });
  assert.equal(timeout.timedOut, true);
  assert.deepEqual(timeout.turns, []);
});

test('reports no active meeting and ended meetings distinctly', async () => {
  const ended = structuredClone(meetings);
  ended.find((meeting) => meeting.id === 'active').status = 'ended';
  const fixture = serviceFactory(ended);
  const none = await fixture.service.watchTranscript({
    meetingId: 'current',
    maxWaitMs: 1,
  });
  assert.equal(none.meetingStatus, 'none');

  const complete = await fixture.service.watchTranscript({
    meetingId: 'active',
    afterTurnId: 'a2',
    maxWaitMs: 10,
  });
  assert.equal(complete.ended, true);
  assert.equal(complete.meetingStatus, 'ended');
});
