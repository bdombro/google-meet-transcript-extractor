import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildDisplayTurns,
  parseSearchQuery,
  searchMeetings,
  splitHighlightedText,
} from '../src/viewer/search.js';

const meetings = [
  {
    id: 'newer',
    title: 'Product Team Sync',
    meetingCode: 'prd-sync-room',
    url: 'https://meet.google.com/prd-sync-room',
    startedAt: '2026-03-10T15:00:00Z',
    entries: [
      {
        id: 'n1',
        speaker: 'Maya Chen',
        text: 'The staging retry is stable.',
        timestamp: '2026-03-10T15:01:00Z',
      },
      {
        id: 'n2',
        speaker: 'Maya Chen',
        text: 'Failure injection found no open issue.',
        timestamp: '2026-03-10T15:02:00Z',
      },
      {
        id: 'n3',
        speaker: 'Leo Martin',
        text: 'Unicode café retries remain visible.',
        timestamp: '2026-03-10T15:03:00Z',
      },
    ],
  },
  {
    id: 'metadata',
    title: 'API Retry Design Review',
    meetingCode: 'api-retry-room',
    url: 'https://meet.google.com/api-retry-room',
    startedAt: '2026-03-08T13:00:00Z',
    entries: [
      {
        id: 'm1',
        speaker: 'Alex Kim',
        text: 'Backoff should remain configurable.',
        timestamp: '2026-03-08T13:01:00Z',
      },
    ],
  },
  {
    id: 'older',
    title: 'Operations Review',
    meetingCode: 'ops-review-room',
    url: 'https://meet.google.com/ops-review-room',
    startedAt: '2026-03-01T10:00:00Z',
    entries: [
      {
        id: 'o1',
        speaker: 'Sam Ortiz',
        text: 'Retry the import after staging stabilizes.',
        timestamp: '2026-03-01T10:01:00Z',
      },
    ],
  },
];

test('parses words, phrases, speaker filters, and incomplete syntax', () => {
  assert.deepEqual(parseSearchQuery('api retry speaker:"Maya Chen" "failure injection"'), [
    { kind: 'text', value: 'api', phrase: false },
    { kind: 'text', value: 'retry', phrase: false },
    { kind: 'speaker', value: 'Maya Chen', phrase: true },
    { kind: 'text', value: 'failure injection', phrase: true },
  ]);
  assert.deepEqual(parseSearchQuery('"open phrase'), [
    { kind: 'text', value: 'open phrase', phrase: true },
  ]);
  assert.deepEqual(parseSearchQuery('speaker:'), []);
});

test('matches case-insensitive terms with AND semantics', () => {
  const results = searchMeetings(meetings, 'STAGING retry');
  assert.deepEqual(results.map((result) => result.meeting.id), ['newer', 'older']);
  assert.equal(results[0].turns.length, 1);
});

test('matches phrases and speaker filters', () => {
  assert.deepEqual(
    searchMeetings(meetings, '"failure injection"').map((result) => result.meeting.id),
    ['newer'],
  );
  const result = searchMeetings(meetings, 'speaker:"Maya Chen" retry')[0];
  assert.equal(result.turns[0].key, 'n1');
  assert.equal(searchMeetings(meetings, 'speaker:Leo "failure injection"').length, 0);
});

test('supports cross-field matches and metadata-only meetings', () => {
  const crossField = searchMeetings(meetings, 'product retry')[0];
  assert.equal(crossField.meeting.id, 'newer');
  assert.equal(crossField.turns[0].key, 'n1');

  const [metadataOnly] = searchMeetings(meetings, '"api retry"');
  assert.equal(metadataOnly.meeting.id, 'metadata');
  assert.equal(metadataOnly.metadataMatch, true);
  assert.equal(metadataOnly.matchCount, 0);
  assert.equal(metadataOnly.turns.length, 0);
  assert.equal(searchMeetings(meetings, '"api retry" speaker:Alex').length, 0);
});

test('reflects merge mode in turn identity and timestamps', () => {
  const merged = buildDisplayTurns(meetings[0].entries, true);
  const unmerged = buildDisplayTurns(meetings[0].entries, false);
  assert.equal(merged.length, 2);
  assert.equal(unmerged.length, 3);
  assert.deepEqual(merged[0].sourceEntryIds, ['n1', 'n2']);
  assert.equal(merged[0].timestamp, meetings[0].entries[0].timestamp);
  assert.equal(searchMeetings(meetings, 'failure stable', {
    mergeSameSpeaker: true,
  })[0].turns.length, 1);
  assert.equal(searchMeetings(meetings, 'failure stable', {
    mergeSameSpeaker: false,
  }).length, 0);
});

test('sorts newest-first and projects scope after matching', () => {
  const all = searchMeetings(meetings, 'retry');
  assert.deepEqual(all.map((result) => result.meeting.id), ['newer', 'metadata', 'older']);
  assert.deepEqual(
    searchMeetings(meetings, 'retry', {
      scopedMeetingIds: new Set(['older']),
    }).map((result) => result.meeting.id),
    ['older'],
  );
});

test('splits safe non-overlapping highlight ranges without mutating text', () => {
  const source = '<img src=x onerror=alert(1)> Maya said Café retry.';
  const parts = splitHighlightedText(source, ['maya', 'café', 'retry', 'Maya said Café']);
  assert.equal(parts.map((part) => part.value).join(''), source);
  assert.deepEqual(parts.filter((part) => part.type === 'mark').map((part) => part.value), [
    'Maya said Café',
    'retry',
  ]);
  assert.equal(parts.some((part) => part.type !== 'text' && part.type !== 'mark'), false);
});

test('handles empty, malformed, Unicode, and no-match input', () => {
  assert.equal(searchMeetings(meetings, '').length, 0);
  assert.equal(searchMeetings(meetings, 'speaker:').length, 0);
  assert.equal(searchMeetings(meetings, 'definitely absent').length, 0);
  assert.equal(searchMeetings(null, 'retry').length, 0);
  assert.equal(searchMeetings([{ id: 'bad', entries: null, title: 'Broken' }], 'missing').length, 0);
  assert.equal(searchMeetings(meetings, 'café')[0].meeting.id, 'newer');
  assert.deepEqual(splitHighlightedText('', ['x']), []);
  assert.deepEqual(splitHighlightedText('plain', []), [{ type: 'text', value: 'plain' }]);
});
