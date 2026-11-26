import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildDisplayTurns,
  parseQuery,
  searchMeetings,
} from './search-query-engine.mjs';

const meetings = [
  {
    id: 'newer',
    title: 'Product Team Sync',
    meetingCode: 'prd-sync-room',
    url: 'https://meet.google.com/prd-sync-room',
    startedAt: '2026-03-10T15:00:00Z',
    entries: [
      { id: 'n1', speaker: 'Maya Chen', text: 'The staging retry is stable.', timestamp: '2026-03-10T15:01:00Z' },
      { id: 'n2', speaker: 'Maya Chen', text: 'Failure injection found no open issue.', timestamp: '2026-03-10T15:02:00Z' },
      { id: 'n3', speaker: 'Leo Martin', text: 'Unicode café retries remain visible.', timestamp: '2026-03-10T15:03:00Z' },
      { id: 'n4', speaker: 'Maya Chen', text: 'The literal string <script>alert(1)</script> remains text.', timestamp: '2026-03-10T15:04:00Z' },
    ],
  },
  {
    id: 'metadata',
    title: 'API Retry Design Review',
    meetingCode: 'api-retry-room',
    url: 'https://meet.google.com/api-retry-room',
    startedAt: '2026-03-08T13:00:00Z',
    entries: [
      { id: 'm1', speaker: 'Alex Kim', text: 'Backoff should remain configurable.', timestamp: '2026-03-08T13:01:00Z' },
    ],
  },
  {
    id: 'older',
    title: 'Operations Review',
    meetingCode: 'ops-review-room',
    url: 'https://meet.google.com/ops-review-room',
    startedAt: '2026-03-01T10:00:00Z',
    entries: [
      { id: 'o1', speaker: 'Sam Ortiz', text: 'Retry the import after staging stabilizes.', timestamp: '2026-03-01T10:01:00Z' },
    ],
  },
];

test('parses tokens, phrases, speaker names, and incomplete syntax', () => {
  assert.deepEqual(parseQuery('api retry speaker:"Maya Chen" "failure injection"'), [
    { kind: 'text', value: 'api', phrase: false },
    { kind: 'text', value: 'retry', phrase: false },
    { kind: 'speaker', value: 'Maya Chen', phrase: true },
    { kind: 'text', value: 'failure injection', phrase: true },
  ]);
  assert.deepEqual(parseQuery('"open phrase'), [
    { kind: 'text', value: 'open phrase', phrase: true },
  ]);
  assert.deepEqual(parseQuery('speaker:'), []);
});

test('matches case-insensitively with AND semantics', () => {
  const results = searchMeetings(meetings, 'STAGING retry');
  assert.deepEqual(results.map((result) => result.meeting.id), ['newer', 'older']);
  assert.equal(results[0].turns.length, 1);
});

test('matches exact phrases and speaker filters', () => {
  assert.deepEqual(
    searchMeetings(meetings, '"failure injection"').map((result) => result.meeting.id),
    ['newer'],
  );
  assert.equal(searchMeetings(meetings, 'speaker:"Maya Chen" retry')[0].turns[0].key, 'n1');
  assert.equal(searchMeetings(meetings, 'speaker:Leo "failure injection"').length, 0);
});

test('matches terms across turn and parent meeting fields', () => {
  const results = searchMeetings(meetings, 'api backoff');
  assert.equal(results.length, 1);
  assert.equal(results[0].meeting.id, 'metadata');
  assert.equal(results[0].turns[0].key, 'm1');
});

test('separates metadata-only meetings from normal turn results', () => {
  const [result] = searchMeetings(meetings, '"api retry"');
  assert.equal(result.meeting.id, 'metadata');
  assert.equal(result.metadataMatch, true);
  assert.equal(result.turns.length, 0);
  assert.equal(searchMeetings(meetings, '"api retry" speaker:Alex').length, 0);
});

test('reflects merged and unmerged turn boundaries', () => {
  assert.equal(buildDisplayTurns(meetings[0].entries, true).length, 3);
  assert.equal(buildDisplayTurns(meetings[0].entries, false).length, 4);
  assert.equal(searchMeetings(meetings, 'failure stable', { mergeSameSpeaker: true })[0].turns.length, 1);
  assert.equal(searchMeetings(meetings, 'failure stable', { mergeSameSpeaker: false }).length, 0);
});

test('applies scope, newest-first ordering, and Unicode literals', () => {
  const all = searchMeetings(meetings, 'retry');
  assert.deepEqual(all.map((result) => result.meeting.id), ['newer', 'metadata', 'older']);
  assert.deepEqual(
    searchMeetings(meetings, 'retry', { scope: new Set(['older']) }).map((result) => result.meeting.id),
    ['older'],
  );
  assert.equal(searchMeetings(meetings, 'café').length, 1);
});

test('empty and no-match queries are explicit and safe', () => {
  assert.equal(searchMeetings(meetings, '').length, 0);
  assert.equal(searchMeetings(meetings, 'definitely absent').length, 0);
});
