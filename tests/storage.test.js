/**
 * @fileoverview Unit test suite for `src/shared/storage.js` using an in-memory
 * `createMockStorage` backend.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { createMockStorage } from './helpers/mock-storage.js';
import {
  getSettings,
  saveSettings,
  listMeetings,
  getMeeting,
  upsertMeeting,
  upsertMeetings,
  deleteMeeting,
  deleteMeetings,
  clearAllMeetings,
  setTabSession,
  getTabSession,
  finalizeMeeting,
  resumeRecordingMeeting,
} from '../src/shared/storage.js';
import {
  DEFAULT_SETTINGS,
  SESSION_STATUS,
  STORAGE_KEYS,
} from '../src/shared/types.js';

/**
 * Builds a sample `MeetingSession` fixture for tests.
 *
 * @param {string} id
 * @param {string} startedAt
 * @param {Partial<import('../src/shared/types.js').MeetingSession>} [overrides]
 * @returns {import('../src/shared/types.js').MeetingSession}
 */
function makeSession(id, startedAt, overrides = {}) {
  return {
    id,
    meetingCode: 'abc-defg-hij',
    title: 'Weekly Sync',
    url: 'https://meet.google.com/abc-defg-hij',
    startedAt,
    endedAt: null,
    status: SESSION_STATUS.RECORDING,
    entries: [],
    ...overrides,
  };
}

describe('storage.js', () => {
  it('getSettings returns DEFAULT_SETTINGS when storage is empty', async () => {
    const storage = createMockStorage();
    const settings = await getSettings(storage);
    assert.deepEqual(settings, DEFAULT_SETTINGS);
  });

  it('saveSettings merges partial updates with existing settings and defaults', async () => {
    const storage = createMockStorage();
    const updated = await saveSettings({ autoEnableCaptions: false }, storage);

    assert.deepEqual(updated, {
      autoEnableCaptions: false,
      mergeSameSpeaker: true,
    });

    const reloaded = await getSettings(storage);
    assert.deepEqual(reloaded, updated);

    const updatedAgain = await saveSettings({ mergeSameSpeaker: false }, storage);
    assert.deepEqual(updatedAgain, {
      autoEnableCaptions: false,
      mergeSameSpeaker: false,
    });
  });

  it('upsertMeeting creates and updates sessions without losing other sessions', async () => {
    const storage = createMockStorage();
    const first = makeSession('abc-defg-hij_1000', '2026-01-01T10:00:00.000Z', {
      title: 'First Meeting',
    });
    const second = makeSession('xyz-1234-uvw_2000', '2026-01-01T12:00:00.000Z', {
      title: 'Second Meeting',
    });

    await upsertMeeting(first, storage);
    await upsertMeeting(second, storage);

    const updatedFirst = {
      ...first,
      title: 'First Meeting (Updated)',
      entries: [
        {
          id: 'e1',
          speaker: 'Alice',
          text: 'Hello',
          avatarUrl: null,
          timestamp: '2026-01-01T10:00:05.000Z',
          updatedAt: '2026-01-01T10:00:05.000Z',
        },
      ],
    };
    await upsertMeeting(updatedFirst, storage);

    const fetchedFirst = await getMeeting(first.id, storage);
    const fetchedSecond = await getMeeting(second.id, storage);
    assert.deepEqual(fetchedFirst, updatedFirst);
    assert.deepEqual(fetchedSecond, second);
    assert.equal(await getMeeting('nonexistent', storage), null);
  });

  it('listMeetings returns sessions sorted newest-first by startedAt', async () => {
    const storage = createMockStorage();
    const oldest = makeSession('m1', '2026-01-01T08:00:00.000Z');
    const middle = makeSession('m2', '2026-01-02T09:00:00.000Z');
    const newest = makeSession('m3', '2026-01-03T10:00:00.000Z');

    await upsertMeeting(oldest, storage);
    await upsertMeeting(newest, storage);
    await upsertMeeting(middle, storage);

    const list = await listMeetings(storage);
    assert.deepEqual(
      list.map((m) => m.id),
      ['m3', 'm2', 'm1'],
    );
  });

  it('deleteMeeting removes only the specified session and clearAllMeetings empties all', async () => {
    const storage = createMockStorage();
    const m1 = makeSession('m1', '2026-01-01T08:00:00.000Z');
    const m2 = makeSession('m2', '2026-01-02T09:00:00.000Z');

    await upsertMeeting(m1, storage);
    await upsertMeeting(m2, storage);

    await deleteMeeting('m1', storage);
    assert.equal(await getMeeting('m1', storage), null);
    assert.deepEqual(await getMeeting('m2', storage), m2);

    await deleteMeeting('does-not-exist', storage);
    assert.equal((await listMeetings(storage)).length, 1);

    await clearAllMeetings(storage);
    assert.deepEqual(await listMeetings(storage), []);
    assert.deepEqual(storage.snapshot()[STORAGE_KEYS.MEETINGS], {});
  });

  it('setTabSession and getTabSession manage active tab mappings', async () => {
    const storage = createMockStorage();

    assert.equal(await getTabSession(42, storage), null);

    await setTabSession(42, 'abc_1000', storage);
    await setTabSession(99, 'xyz_2000', storage);
    assert.equal(await getTabSession(42, storage), 'abc_1000');
    assert.equal(await getTabSession(99, storage), 'xyz_2000');

    await setTabSession(42, null, storage);
    assert.equal(await getTabSession(42, storage), null);
    assert.equal(await getTabSession(99, storage), 'xyz_2000');
  });

  it('finalizeMeeting transitions recording to ended idempotently', async () => {
    const storage = createMockStorage();

    assert.equal(
      await finalizeMeeting('missing', '2026-01-01T11:00:00.000Z', storage),
      null,
    );

    const session = makeSession('m1', '2026-01-01T10:00:00.000Z');
    await upsertMeeting(session, storage);

    const finalized = await finalizeMeeting(
      'm1',
      '2026-01-01T11:00:00.000Z',
      storage,
    );
    assert.equal(finalized?.status, SESSION_STATUS.ENDED);
    assert.equal(finalized?.endedAt, '2026-01-01T11:00:00.000Z');

    const secondFinalize = await finalizeMeeting(
      'm1',
      '2026-01-01T12:00:00.000Z',
      storage,
    );
    assert.equal(secondFinalize?.status, SESSION_STATUS.ENDED);
    assert.equal(secondFinalize?.endedAt, '2026-01-01T11:00:00.000Z');
  });

  it('upsertMeetings and deleteMeetings update multiple sessions atomically', async () => {
    const storage = createMockStorage();
    const m1 = makeSession('m1', '2026-01-01T08:00:00.000Z', { title: 'One' });
    const m2 = makeSession('m2', '2026-01-02T09:00:00.000Z', { title: 'Two' });
    const m3 = makeSession('m3', '2026-01-03T10:00:00.000Z', { title: 'Three' });

    await upsertMeetings([m1, m2, m3], storage);
    assert.equal((await listMeetings(storage)).length, 3);

    await deleteMeetings(['m1', 'm3'], storage);
    const remaining = await listMeetings(storage);
    assert.deepEqual(
      remaining.map((m) => m.id),
      ['m2'],
    );
  });

  it('consolidates overlapping live reload sessions into the preferred recording', async () => {
    const storage = createMockStorage();
    const first = makeSession('m1', '2026-01-01T10:00:00.000Z', {
      entries: [
        {
          id: 'cap_1',
          speaker: 'Alice',
          text: 'Hello',
          avatarUrl: null,
          timestamp: '2026-01-01T10:00:01.000Z',
          updatedAt: '2026-01-01T10:00:01.000Z',
        },
      ],
    });
    const second = makeSession('m2', '2026-01-01T10:01:00.000Z', {
      entries: [
        {
          ...first.entries[0],
          text: 'Hello team',
          updatedAt: '2026-01-01T10:01:01.000Z',
        },
        {
          id: 'cap_2',
          speaker: 'Bob',
          text: 'Quick update',
          avatarUrl: null,
          timestamp: '2026-01-01T10:01:02.000Z',
          updatedAt: '2026-01-01T10:01:02.000Z',
        },
      ],
    });
    const third = makeSession('m3', '2026-01-01T10:02:00.000Z', {
      entries: [
        {
          ...first.entries[0],
          text: 'Hello team,',
          updatedAt: '2026-01-01T10:02:01.000Z',
        },
        second.entries[1],
      ],
    });

    await upsertMeetings([first, second, third], storage);
    const resumed = await resumeRecordingMeeting('abc-defg-hij', 'm3', storage);

    assert.equal(resumed?.id, 'm3');
    assert.equal(resumed?.startedAt, first.startedAt);
    assert.equal(resumed?.entries.length, 2);
    assert.equal(resumed?.entries[0].text, 'Hello team,');
    assert.equal(resumed?.entries[1].text, 'Quick update');
    assert.deepEqual(
      (await listMeetings(storage)).map((meeting) => meeting.id),
      ['m3'],
    );
  });

  it('preserves overlapping reload sessions owned by another tab', async () => {
    const storage = createMockStorage();
    const entry = {
      id: 'cap_1',
      speaker: 'Alice',
      text: 'Hello',
      avatarUrl: null,
      timestamp: '2026-01-01T10:00:01.000Z',
      updatedAt: '2026-01-01T10:00:01.000Z',
    };
    await upsertMeetings(
      [
        makeSession('m1', '2026-01-01T10:00:00.000Z', { entries: [entry] }),
        makeSession('m2', '2026-01-01T10:01:00.000Z', { entries: [entry] }),
      ],
      storage,
    );
    await setTabSession(1, 'm1', storage);
    await setTabSession(2, 'm2', storage);

    const resumed = await resumeRecordingMeeting('abc-defg-hij', 'm2', storage);

    assert.equal(resumed?.id, 'm2');
    assert.deepEqual(
      (await listMeetings(storage)).map((meeting) => meeting.id),
      ['m2', 'm1'],
    );
  });
});
