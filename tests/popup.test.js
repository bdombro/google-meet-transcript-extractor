/**
 * @fileoverview Unit tests for `src/popup/popup.js` covering primary meeting
 * selection priority and Markdown `.md` download generation.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { SESSION_STATUS } from '../src/shared/types.js';
import {
  formatCaptureStatus,
  pickPrimaryMeeting,
  triggerYamlDownload,
} from '../src/popup/popup.js';
import { formatMeetingFilename, formatTimestamp } from '../src/shared/yaml.js';

/**
 * Creates a minimal `MeetingSession` fixture for popup tests.
 *
 * @param {Partial<import('../src/shared/types.js').MeetingSession>} [overrides]
 * @returns {import('../src/shared/types.js').MeetingSession}
 */
function makeMeeting(overrides = {}) {
  return {
    id: 'abc-defg-hij_1700000000000',
    meetingCode: 'abc-defg-hij',
    title: 'Weekly Sync',
    url: 'https://meet.google.com/abc-defg-hij',
    startedAt: '2026-01-15T10:00:00.000Z',
    endedAt: '2026-01-15T10:30:00.000Z',
    status: SESSION_STATUS.ENDED,
    entries: [
      {
        id: 'e1',
        speaker: 'Alice',
        text: 'Hello everyone.',
        avatarUrl: null,
        timestamp: '2026-01-15T10:01:00.000Z',
        updatedAt: '2026-01-15T10:01:00.000Z',
      },
    ],
    ...overrides,
  };
}

test('pickPrimaryMeeting handles empty or invalid meeting lists', () => {
  assert.equal(pickPrimaryMeeting([], 'abc_1'), null);
  assert.equal(pickPrimaryMeeting(null, 'abc_1'), null);
  assert.equal(pickPrimaryMeeting(undefined), null);
});

test('pickPrimaryMeeting prioritizes activeSessionId over recording and newest meetings', () => {
  const newestEnded = makeMeeting({
    id: 'newest-ended',
    startedAt: '2026-01-15T12:00:00.000Z',
    status: SESSION_STATUS.ENDED,
  });
  const recordingOther = makeMeeting({
    id: 'recording-other',
    startedAt: '2026-01-15T11:00:00.000Z',
    status: SESSION_STATUS.RECORDING,
    endedAt: null,
  });
  const activeTabEnded = makeMeeting({
    id: 'active-tab-session',
    startedAt: '2026-01-15T09:00:00.000Z',
    status: SESSION_STATUS.ENDED,
  });

  const result = pickPrimaryMeeting(
    [newestEnded, recordingOther, activeTabEnded],
    'active-tab-session',
  );
  assert.equal(result?.id, 'active-tab-session');
});

test('pickPrimaryMeeting falls back to recording session when activeSessionId is absent or unmatched', () => {
  const newestEnded = makeMeeting({
    id: 'newest-ended',
    startedAt: '2026-01-15T12:00:00.000Z',
    status: SESSION_STATUS.ENDED,
  });
  const recording = makeMeeting({
    id: 'recording-session',
    startedAt: '2026-01-15T11:00:00.000Z',
    status: SESSION_STATUS.RECORDING,
    endedAt: null,
  });

  assert.equal(pickPrimaryMeeting([newestEnded, recording], null)?.id, 'recording-session');
  assert.equal(
    pickPrimaryMeeting([newestEnded, recording], 'non-existent-id')?.id,
    'recording-session',
  );
});

test('pickPrimaryMeeting falls back to newest meeting when no active or recording session exists', () => {
  const newest = makeMeeting({ id: 'newest', startedAt: '2026-01-15T12:00:00.000Z' });
  const older = makeMeeting({ id: 'older', startedAt: '2026-01-15T08:00:00.000Z' });

  assert.equal(pickPrimaryMeeting([newest, older], null)?.id, 'newest');
});

test('formatCaptureStatus distinguishes waiting from active capture', () => {
  const waiting = makeMeeting({
    status: SESSION_STATUS.RECORDING,
    endedAt: null,
    entries: [],
  });
  const recording = makeMeeting({
    status: SESSION_STATUS.RECORDING,
    endedAt: null,
  });

  assert.equal(formatCaptureStatus(null), 'Idle');
  assert.equal(formatCaptureStatus(waiting), 'Waiting for captions');
  assert.equal(formatCaptureStatus(recording), 'Recording');
  assert.equal(formatCaptureStatus(makeMeeting()), 'Ended');
});

test('triggerYamlDownload generates filename, renders YAML, and triggers anchor download', () => {
  const meeting = makeMeeting({
    title: 'Design Review',
    meetingCode: 'xyz-abcd-efg',
    startedAt: '2026-02-01T14:00:00.000Z',
    entries: [
      {
        id: 'c1',
        speaker: 'Alice',
        text: 'First point.',
        avatarUrl: null,
        timestamp: '2026-02-01T14:01:00.000Z',
        updatedAt: '2026-02-01T14:01:00.000Z',
      },
      {
        id: 'c2',
        speaker: 'Alice',
        text: 'Second point.',
        avatarUrl: null,
        timestamp: '2026-02-01T14:01:10.000Z',
        updatedAt: '2026-02-01T14:01:10.000Z',
      },
    ],
  });

  /** @type {string[]} */
  const events = [];
  /** @type {Array<{ parts: unknown[], options: unknown }>} */
  const createdBlobs = [];
  /** @type {string[]} */
  const revokedUrls = [];

  class MockBlob {
    constructor(parts, options) {
      this.parts = parts;
      this.options = options;
      createdBlobs.push({ parts, options });
    }
  }

  const anchor = {
    href: '',
    download: '',
    click() {
      events.push('click');
    },
    remove() {
      events.push('remove');
    },
  };

  const mockDoc = {
    createElement(tag) {
      assert.equal(tag, 'a');
      return anchor;
    },
    body: {
      appendChild(el) {
        assert.equal(el, anchor);
        events.push('append');
      },
    },
  };

  const mockUrlApi = {
    createObjectURL(blob) {
      assert.ok(blob instanceof MockBlob);
      return 'blob:mock-url-1';
    },
    revokeObjectURL(url) {
      revokedUrls.push(url);
    },
  };

  const result = triggerYamlDownload(
    meeting,
    { mergeSameSpeaker: true },
    {
      doc: /** @type {Document} */ (/** @type {unknown} */ (mockDoc)),
      BlobImpl: /** @type {typeof Blob} */ (/** @type {unknown} */ (MockBlob)),
      urlApi: mockUrlApi,
    },
  );

  const expectedFilename = formatMeetingFilename(meeting);
  const expectedTime = formatTimestamp('2026-02-01T14:01:00.000Z');
  assert.equal(result.filename, expectedFilename);
  assert.match(result.yaml, /^title: Design Review\n/);
  assert.match(
    result.yaml,
    new RegExp(`- timestamp: "${expectedTime}"\\n    speaker: Alice\\n    text: \\|-\\n      First point\\. Second point\\.`),
  );

  assert.equal(createdBlobs.length, 1);
  assert.equal(createdBlobs[0].parts[0], result.yaml);
  assert.deepEqual(createdBlobs[0].options, { type: 'application/yaml;charset=utf-8' });

  assert.equal(anchor.href, 'blob:mock-url-1');
  assert.equal(anchor.download, result.filename);
  assert.deepEqual(events, ['append', 'click', 'remove']);
  assert.deepEqual(revokedUrls, ['blob:mock-url-1']);
});
