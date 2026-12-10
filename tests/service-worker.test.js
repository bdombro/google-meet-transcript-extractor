/**
 * @fileoverview Unit test suite for `src/background/service-worker.js`.
 *
 * Verifies runtime message handling (`SESSION_ACTIVE`, `SESSION_ENDED`,
 * `GET_ACTIVE_TAB_SESSION`, and unknown message types), badge updates,
 * `handleTabRemoved` finalization, and safe listener registration.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { createMockStorage } from './helpers/mock-storage.js';
import { MESSAGE_TYPES, SESSION_STATUS } from '../src/shared/types.js';
import {
  upsertMeeting,
  getMeeting,
  getTabSession,
  setTabSession,
} from '../src/shared/storage.js';
import {
  handleExternalMessage,
  handleRuntimeMessage,
  handleTabRemoved,
  isLocalhostSender,
  reinjectMeetTabs,
  registerServiceWorkerListeners,
} from '../src/background/service-worker.js';

/**
 * Creates a mock `chrome.action` API that records badge updates.
 *
 * @returns {{
 *   badgeTexts: Array<{ text: string, tabId?: number }>,
 *   badgeColors: Array<{ color: string | number[], tabId?: number }>,
 *   setBadgeText: (details: { text: string, tabId?: number }) => Promise<void>,
 *   setBadgeBackgroundColor: (details: { color: string | number[], tabId?: number }) => Promise<void>
 * }}
 */
function createMockActionApi() {
  const badgeTexts = [];
  const badgeColors = [];
  return {
    badgeTexts,
    badgeColors,
    async setBadgeText(details) {
      badgeTexts.push(details);
    },
    async setBadgeBackgroundColor(details) {
      badgeColors.push(details);
    },
  };
}

describe('service-worker.js', () => {
  it('SESSION_ACTIVE stores tab mapping and shows zero captured captions', async () => {
    const storage = createMockStorage();
    const actionApi = createMockActionApi();

    const response = await handleRuntimeMessage(
      { type: MESSAGE_TYPES.SESSION_ACTIVE, sessionId: 'abc-defg-hij_1000' },
      { tab: { id: 42 } },
      { storageArea: storage, actionApi },
    );

    assert.deepEqual(response, { ok: true });
    assert.equal(await getTabSession(42, storage), 'abc-defg-hij_1000');
    assert.deepEqual(actionApi.badgeTexts, [{ text: '0', tabId: 42 }]);
    assert.equal(actionApi.badgeColors.length, 1);
    assert.equal(actionApi.badgeColors[0].tabId, 42);
  });

  it('SESSION_ACTIVE uses entryCount for badge text when greater than zero', async () => {
    const storage = createMockStorage();
    const actionApi = createMockActionApi();

    const response = await handleRuntimeMessage(
      {
        type: MESSAGE_TYPES.SESSION_ACTIVE,
        sessionId: 'abc-defg-hij_1000',
        entryCount: 12,
      },
      { tab: { id: 7 } },
      { storageArea: storage, actionApi },
    );

    assert.deepEqual(response, { ok: true });
    assert.deepEqual(actionApi.badgeTexts, [{ text: '12', tabId: 7 }]);
  });

  it('SESSION_PROGRESS updates the badge without remapping the tab', async () => {
    const storage = createMockStorage();
    const actionApi = createMockActionApi();
    await setTabSession(7, 'abc-defg-hij_1000', storage);

    const response = await handleRuntimeMessage(
      {
        type: MESSAGE_TYPES.SESSION_PROGRESS,
        sessionId: 'abc-defg-hij_1000',
        entryCount: 3,
      },
      { tab: { id: 7 } },
      { storageArea: storage, actionApi },
    );

    assert.deepEqual(response, { ok: true });
    assert.equal(await getTabSession(7, storage), 'abc-defg-hij_1000');
    assert.deepEqual(actionApi.badgeTexts, [{ text: '3', tabId: 7 }]);
  });

  it('ignores progress and end messages from a stale session', async () => {
    const storage = createMockStorage();
    const actionApi = createMockActionApi();
    await setTabSession(7, 'new-session', storage);

    const progress = await handleRuntimeMessage(
      {
        type: MESSAGE_TYPES.SESSION_PROGRESS,
        sessionId: 'old-session',
        entryCount: 4,
      },
      { tab: { id: 7 } },
      { storageArea: storage, actionApi },
    );
    const ended = await handleRuntimeMessage(
      { type: MESSAGE_TYPES.SESSION_ENDED, sessionId: 'old-session', entryCount: 4 },
      { tab: { id: 7 } },
      { storageArea: storage, actionApi },
    );

    assert.deepEqual(progress, { ok: false, error: 'stale_session' });
    assert.deepEqual(ended, { ok: false, error: 'stale_session' });
    assert.equal(await getTabSession(7, storage), 'new-session');
    assert.deepEqual(actionApi.badgeTexts, []);
  });

  it('SESSION_ENDED clears tab mapping and badge text', async () => {
    const storage = createMockStorage();
    const actionApi = createMockActionApi();

    await setTabSession(42, 'abc-defg-hij_1000', storage);

    const response = await handleRuntimeMessage(
      { type: MESSAGE_TYPES.SESSION_ENDED, sessionId: 'abc-defg-hij_1000' },
      { tab: { id: 42 } },
      { storageArea: storage, actionApi },
    );

    assert.deepEqual(response, { ok: true });
    assert.equal(await getTabSession(42, storage), null);
    assert.deepEqual(actionApi.badgeTexts, [{ text: '', tabId: 42 }]);
  });

  it('GET_ACTIVE_TAB_SESSION returns active sessionId or null', async () => {
    const storage = createMockStorage();
    await setTabSession(9, 'xyz-1234-uvw_2000', storage);

    const active = await handleRuntimeMessage(
      { type: MESSAGE_TYPES.GET_ACTIVE_TAB_SESSION },
      { tab: { id: 9 } },
      { storageArea: storage },
    );
    assert.deepEqual(active, { ok: true, sessionId: 'xyz-1234-uvw_2000' });

    const missing = await handleRuntimeMessage(
      { type: MESSAGE_TYPES.GET_ACTIVE_TAB_SESSION },
      { tab: { id: 999 } },
      { storageArea: storage },
    );
    assert.deepEqual(missing, { ok: true, sessionId: null });
  });

  it('returns unknown_message_type for unrecognized messages', async () => {
    const storage = createMockStorage();
    const response = await handleRuntimeMessage(
      { type: 'UNSUPPORTED_TYPE' },
      { tab: { id: 1 } },
      { storageArea: storage },
    );

    assert.deepEqual(response, { ok: false, error: 'unknown_message_type' });
  });

  it('handleTabRemoved finalizes active recording meeting and clears tab mapping', async () => {
    const storage = createMockStorage();
    const sessionId = 'abc-defg-hij_1000';
    const endedAt = '2026-11-25T18:00:00.000Z';

    await upsertMeeting(
      {
        id: sessionId,
        meetingCode: 'abc-defg-hij',
        title: 'Design Review',
        url: 'https://meet.google.com/abc-defg-hij',
        startedAt: '2026-11-25T17:00:00.000Z',
        endedAt: null,
        status: SESSION_STATUS.RECORDING,
        entries: [],
      },
      storage,
    );
    await setTabSession(42, sessionId, storage);

    const finalizedId = await handleTabRemoved(42, {
      storageArea: storage,
      now: () => endedAt,
    });

    assert.equal(finalizedId, sessionId);
    assert.equal(await getTabSession(42, storage), null);

    const updated = await getMeeting(sessionId, storage);
    assert.equal(updated?.status, SESSION_STATUS.ENDED);
    assert.equal(updated?.endedAt, endedAt);
  });

  it('handleTabRemoved safely no-ops for non-Meet tabs', async () => {
    const storage = createMockStorage();

    const finalizedId = await handleTabRemoved(101, {
      storageArea: storage,
      now: () => '2026-11-25T18:00:00.000Z',
    });

    assert.equal(finalizedId, null);
    assert.deepEqual(storage.snapshot(), {});
  });

  it('registerServiceWorkerListeners wires runtime and tab listeners without throwing when APIs are absent', () => {
    assert.equal(registerServiceWorkerListeners(undefined), false);

    let onMessageFn = null;
    let onRemovedFn = null;
    const fakeChrome = {
      runtime: {
        onMessage: {
          addListener(fn) {
            onMessageFn = fn;
          },
        },
      },
      tabs: {
        onRemoved: {
          addListener(fn) {
            onRemovedFn = fn;
          },
        },
      },
    };

    assert.equal(registerServiceWorkerListeners(fakeChrome), true);
    assert.equal(typeof onMessageFn, 'function');
    assert.equal(typeof onRemovedFn, 'function');
  });

  it('reinjectMeetTabs injects the content script only into open Meet tabs', async () => {
    const calls = [];
    const chromeApi = {
      tabs: {
        async query(queryInfo) {
          assert.deepEqual(queryInfo, { url: 'https://meet.google.com/*' });
          return [{ id: 11 }, { id: 22 }, { url: 'https://meet.google.com/aaa-bbbb-ccc' }];
        },
      },
      scripting: {
        async executeScript(details) {
          calls.push(details);
        },
        async insertCSS(details) {
          calls.push(details);
        },
      },
    };

    assert.deepEqual(await reinjectMeetTabs(chromeApi), [11, 22]);
    assert.deepEqual(calls, [
      { target: { tabId: 11 }, files: ['src/content/content.js'] },
      { target: { tabId: 11 }, files: ['src/content/hide-captions.css'] },
      { target: { tabId: 22 }, files: ['src/content/content.js'] },
      { target: { tabId: 22 }, files: ['src/content/hide-captions.css'] },
    ]);
  });

  it('proxies chrome.storage.local for authorized localhost preview callers only', async () => {
    const storage = createMockStorage();

    assert.equal(isLocalhostSender({ origin: 'http://127.0.0.1:4173' }), true);
    assert.equal(isLocalhostSender({ origin: 'http://localhost:4173' }), true);
    assert.equal(isLocalhostSender({ origin: 'https://evil.example' }), false);

    const denied = await handleExternalMessage(
      { type: MESSAGE_TYPES.PREVIEW_STORAGE_GET },
      { origin: 'https://evil.example' },
      { storageArea: storage },
    );
    assert.deepEqual(denied, { ok: false, error: 'unauthorized_origin' });

    const setRes = await handleExternalMessage(
      {
        type: MESSAGE_TYPES.PREVIEW_STORAGE_SET,
        items: { settings: { mergeSameSpeaker: false } },
      },
      { origin: 'http://127.0.0.1:4173' },
      { storageArea: storage },
    );
    assert.deepEqual(setRes, { ok: true });

    const getRes = await handleExternalMessage(
      { type: MESSAGE_TYPES.PREVIEW_STORAGE_GET, keys: 'settings' },
      { origin: 'http://localhost:4173' },
      { storageArea: storage },
    );
    assert.deepEqual(getRes, {
      ok: true,
      data: { settings: { mergeSameSpeaker: false } },
    });

    const removeRes = await handleExternalMessage(
      { type: MESSAGE_TYPES.PREVIEW_STORAGE_REMOVE, keys: 'settings' },
      { origin: 'http://127.0.0.1:4173' },
      { storageArea: storage },
    );
    assert.deepEqual(removeRes, { ok: true });
    assert.deepEqual(storage.snapshot(), {});
  });
});
