/**
 * @fileoverview Unit test suite for src/shared/yaml.js covering timezone-aware
 * timestamp formatting, consecutive speaker turn merging, filename sanitization,
 * pure YAML transcript rendering, and YAML round-trip parsing.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  formatTimestamp,
  mergeConsecutiveEntries,
  formatMeetingFilename,
  renderMeetingYaml,
  parseMeetingYaml,
  shouldRejectImportVersion,
} from '../src/shared/yaml.js';

describe('formatTimestamp', () => {
  it('formats valid ISO-8601 timestamps into HH:MM:SS in the requested timezone', () => {
    assert.equal(
      formatTimestamp('2026-11-25T17:20:05.000Z', { timeZone: 'America/New_York' }),
      '12:20:05',
    );
    assert.equal(formatTimestamp('2026-11-25T23:59:59Z', { timeZone: 'UTC' }), '23:59:59');
  });

  it('normalizes timezone-offset ISO strings into target timezone HH:MM:SS', () => {
    assert.equal(
      formatTimestamp('2026-11-25T10:30:15-02:00', { timeZone: 'UTC' }),
      '12:30:15',
    );
  });

  it('returns --:--:-- for invalid, empty, or nullish values', () => {
    assert.equal(formatTimestamp('not-a-date'), '--:--:--');
    assert.equal(formatTimestamp(''), '--:--:--');
    assert.equal(formatTimestamp('   '), '--:--:--');
    assert.equal(formatTimestamp(null), '--:--:--');
    assert.equal(formatTimestamp(undefined), '--:--:--');
  });
});

describe('mergeConsecutiveEntries', () => {
  it('merges adjacent entries from the same speaker without mutating input', () => {
    const input = [
      {
        id: '1',
        speaker: 'Alice ',
        text: '  Hello everyone. ',
        avatarUrl: null,
        timestamp: '2026-11-25T10:00:00.000Z',
        updatedAt: '2026-11-25T10:00:00.000Z',
      },
      {
        id: '2',
        speaker: 'Alice',
        text: 'Let us get started.',
        avatarUrl: null,
        timestamp: '2026-11-25T10:00:05.000Z',
        updatedAt: '2026-11-25T10:00:05.000Z',
      },
      {
        id: '3',
        speaker: 'Bob',
        text: 'Sounds good!',
        avatarUrl: null,
        timestamp: '2026-11-25T10:00:10.000Z',
        updatedAt: '2026-11-25T10:00:10.000Z',
      },
      {
        id: '4',
        speaker: 'Alice',
        text: 'First item on the agenda.',
        avatarUrl: null,
        timestamp: '2026-11-25T10:00:15.000Z',
        updatedAt: '2026-11-25T10:00:15.000Z',
      },
    ];

    const snapshot = structuredClone(input);
    const merged = mergeConsecutiveEntries(input);

    assert.deepEqual(input, snapshot);
    assert.deepEqual(merged, [
      {
        speaker: 'Alice',
        text: 'Hello everyone. Let us get started.',
        timestamp: '2026-11-25T10:00:00.000Z',
      },
      {
        speaker: 'Bob',
        text: 'Sounds good!',
        timestamp: '2026-11-25T10:00:10.000Z',
      },
      {
        speaker: 'Alice',
        text: 'First item on the agenda.',
        timestamp: '2026-11-25T10:00:15.000Z',
      },
    ]);
  });

  it('returns an empty array for empty or invalid input', () => {
    assert.deepEqual(mergeConsecutiveEntries([]), []);
    assert.deepEqual(mergeConsecutiveEntries(null), []);
  });
});

describe('shouldRejectImportVersion', () => {
  it('rejects imports from newer versions and major versions behind', () => {
    assert.equal(shouldRejectImportVersion('1.1.0', '1.0.0'), true);
    assert.equal(shouldRejectImportVersion('2.0.0', '1.9.0'), true);
    assert.equal(shouldRejectImportVersion('0.9.0', '1.0.0'), true);
  });

  it('accepts older minor/patch versions within the same major', () => {
    assert.equal(shouldRejectImportVersion('1.0.9', '1.1.0'), false);
    assert.equal(shouldRejectImportVersion('1.1.0', '1.1.3'), false);
  });

  it('accepts unknown or invalid versions', () => {
    assert.equal(shouldRejectImportVersion(null, '1.0.0'), false);
    assert.equal(shouldRejectImportVersion('unknown', '1.0.0'), false);
  });
});

describe('formatMeetingFilename', () => {
  it('formats YYYYMMDD_HHMM__title.yaml in target timezone and replaces spaces/hyphens with underscores', () => {
    const filename = formatMeetingFilename(
      {
        meetingCode: 'abc-defg-hij',
        title: 'Q4 / Architecture: 1-on-1 Review & Sync?',
        startedAt: '2026-11-25T17:20:53.530Z',
      },
      { timeZone: 'America/New_York' },
    );

    assert.equal(filename, '20261125_1220__Q4_Architecture_1_on_1_Review_&_Sync.yaml');
  });

  it('uses meetingCode when title is empty and handles invalid startedAt gracefully', () => {
    const filename = formatMeetingFilename({
      meetingCode: 'xyz-1234-uvw',
      title: '',
      startedAt: 'invalid',
    });

    assert.equal(filename, 'unknown-date__xyz-1234-uvw.yaml');
  });
});

describe('renderMeetingYaml', () => {
  const baseSession = {
    id: 'abc-defg-hij_1795627200000',
    meetingCode: 'abc-defg-hij',
    title: 'Weekly Engineering Sync',
    url: 'https://meet.google.com/abc-defg-hij',
    startedAt: '2026-11-25T17:20:00.000Z',
    endedAt: '2026-11-25T17:45:00.000Z',
    status: 'ended',
    entries: [
      {
        id: 'e1',
        speaker: 'Alice',
        text: 'Welcome.',
        avatarUrl: null,
        timestamp: '2026-11-25T17:20:05.000Z',
        updatedAt: '2026-11-25T17:20:05.000Z',
      },
      {
        id: 'e2',
        speaker: 'Alice',
        text: 'Any blockers?',
        avatarUrl: null,
        timestamp: '2026-11-25T17:20:10.000Z',
        updatedAt: '2026-11-25T17:20:10.000Z',
      },
      {
        id: 'e3',
        speaker: 'Bob',
        text: 'None from me.',
        avatarUrl: null,
        timestamp: '2026-11-25T17:20:15.000Z',
        updatedAt: '2026-11-25T17:20:15.000Z',
      },
    ],
  };

  it('renders pure YAML with timezone, speakers, and merged transcript entries', () => {
    const yaml = renderMeetingYaml(baseSession, {
      mergeSameSpeaker: true,
      timeZone: 'America/New_York',
    });

    assert.match(yaml, /^title: Weekly Engineering Sync\n/);
    assert.match(yaml, /exportSchemaVersion: "1"\n/);
    assert.match(yaml, /url: https:\/\/meet\.google\.com\/abc-defg-hij\n/);
    assert.match(yaml, /timezone: America\/New_York\n/);
    assert.match(yaml, /joinedAt: 2026-11-25T17:20:00\.000Z\n/);
    assert.match(yaml, /leftAt: 2026-11-25T17:45:00\.000Z\n/);
    assert.match(yaml, /speakers:\n  - Alice\n  - Bob\n/);
    assert.match(yaml, /text: \|-/);
    assert.match(yaml, /      Welcome\. Any blockers\?/);
    assert.match(yaml, /      None from me\./);
    assert.ok(!yaml.includes('---'));
    assert.ok(!yaml.includes('# Weekly Engineering Sync'));
  });

  it('keeps consecutive speaker turns separate when mergeSameSpeaker is false', () => {
    const yaml = renderMeetingYaml(baseSession, {
      mergeSameSpeaker: false,
      timeZone: 'UTC',
    });

    assert.match(yaml, /- timestamp: "17:20:05"\n    speaker: Alice\n    text: \|-\n      Welcome\./);
    assert.match(yaml, /- timestamp: "17:20:10"\n    speaker: Alice\n    text: \|-\n      Any blockers\?/);
    assert.match(yaml, /- timestamp: "17:20:15"\n    speaker: Bob\n    text: \|-\n      None from me\./);
  });

  it('renders empty speakers and transcript arrays when entries array is empty', () => {
    const yaml = renderMeetingYaml(
      {
        ...baseSession,
        endedAt: null,
        status: 'recording',
        entries: [],
      },
      { timeZone: 'UTC' },
    );

    assert.match(yaml, /leftAt: null\n/);
    assert.match(yaml, /speakers: \[\]\n/);
    assert.match(yaml, /transcript: \[\]\n/);
  });

  it('wraps transcript text at 120 characters by YAML block line', () => {
    const longText = 'word '.repeat(30).trim();
    const yaml = renderMeetingYaml(
      {
        ...baseSession,
        entries: [
          {
            id: 'e-long',
            speaker: 'Alice',
            text: longText,
            avatarUrl: null,
            timestamp: '2026-11-25T17:20:05.000Z',
            updatedAt: '2026-11-25T17:20:05.000Z',
          },
        ],
      },
      { timeZone: 'UTC' },
    );

    const textBlock = yaml.match(/text: \|-\n((?:      .*\n?)*)/)?.[1] || '';
    const blockLines = textBlock
      .split('\n')
      .filter((line) => line.length > 0)
      .map((line) => line.slice(6));
    assert.ok(blockLines.length > 1);
    assert.ok(blockLines.every((line) => line.length <= 120));
  });
});

describe('parseMeetingYaml', () => {
  it('rejects imports from newer or major-incompatible extension versions', () => {
    const source = {
      id: 'meeting_1',
      meetingCode: '',
      title: 'Compatibility',
      url: '',
      startedAt: '2026-11-25T15:45:00.000Z',
      endedAt: null,
      status: 'recording',
      extensionVersion: '1.1.0',
      entries: [],
    };
    const yaml = renderMeetingYaml(source);

    assert.throws(
      () => parseMeetingYaml(yaml, { currentExtensionVersion: '1.0.0' }),
      /Incompatible extension version/,
    );
  });

  it('round-trips pure YAML transcripts including timezone conversion and midnight rollover', () => {
    const source = {
      id: 'abc-defg-hij_1795650900000',
      meetingCode: 'abc-defg-hij',
      title: 'Late Night: Sync',
      url: 'https://meet.google.com/abc-defg-hij',
      startedAt: '2026-11-26T04:55:00.000Z',
      endedAt: '2026-11-26T05:05:00.000Z',
      status: 'ended',
      entries: [
        {
          id: 'e1',
          speaker: 'Alice',
          text: 'Before midnight local.',
          avatarUrl: null,
          timestamp: '2026-11-26T04:59:30.000Z',
          updatedAt: '2026-11-26T04:59:30.000Z',
        },
        {
          id: 'e2',
          speaker: 'Bob',
          text: 'After midnight local.',
          avatarUrl: null,
          timestamp: '2026-11-26T05:01:10.000Z',
          updatedAt: '2026-11-26T05:01:10.000Z',
        },
      ],
    };

    const yaml = renderMeetingYaml(source, { timeZone: 'America/New_York' });
    const parsed = parseMeetingYaml(yaml);

    assert.equal(parsed.title, 'Late Night: Sync');
    assert.equal(parsed.meetingCode, 'abc-defg-hij');
    assert.equal(parsed.url, 'https://meet.google.com/abc-defg-hij');
    assert.equal(parsed.startedAt, '2026-11-26T04:55:00.000Z');
    assert.equal(parsed.endedAt, '2026-11-26T05:05:00.000Z');
    assert.equal(parsed.status, 'ended');
    assert.equal(parsed.entries.length, 2);
    assert.equal(parsed.entries[0].speaker, 'Alice');
    assert.equal(parsed.entries[0].timestamp, '2026-11-26T04:59:30.000Z');
    assert.equal(parsed.entries[1].speaker, 'Bob');
    assert.equal(parsed.entries[1].timestamp, '2026-11-26T05:01:10.000Z');
  });

  it('preserves view-only live-stream identifiers when re-importing exports', () => {
    const streamId = '330344a2-b84e-4127-aef7-3b3d34449e5f';
    const yaml = renderMeetingYaml(
      {
        id: `${streamId}_1795650900000`,
        meetingCode: streamId,
        title: 'Live event',
        url: `https://meet.google.com/stream/${streamId}`,
        startedAt: '2026-11-26T04:55:00.000Z',
        endedAt: '2026-11-26T05:05:00.000Z',
        status: 'ended',
        entries: [],
      },
      { timeZone: 'UTC' },
    );

    const parsed = parseMeetingYaml(yaml);

    assert.equal(parsed.meetingCode, streamId);
    assert.equal(
      parsed.id,
      `${streamId}_${Date.parse('2026-11-26T04:55:00.000Z')}`,
    );
    assert.equal(parsed.url, `https://meet.google.com/stream/${streamId}`);
  });
});
