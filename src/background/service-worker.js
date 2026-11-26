/**
 * @fileoverview MV3 background service worker for Google Meet Transcript Extractor.
 *
 * Tracks active Google Meet tab sessions in `chrome.storage.local`, updates the
 * extension action badge (`REC` or live caption entry count) per tab, and
 * finalizes orphaned `recording` sessions if a Meet tab is closed mid-call.
 */

import { MESSAGE_TYPES } from '../shared/types.js';
import { setTabSession, getTabSession, finalizeMeeting } from '../shared/storage.js';

/**
 * @typedef {import('../shared/types.js').RuntimeMessage} RuntimeMessage
 * @typedef {import('../shared/storage.js').StorageArea} StorageArea
 */

/**
 * @typedef {Object} ActionBadgeApi
 * @property {(details: { text: string, tabId?: number }) => Promise<void> | void} [setBadgeText]
 * @property {(details: { color: string | number[], tabId?: number }) => Promise<void> | void} [setBadgeBackgroundColor]
 */

/**
 * @typedef {Object} ServiceWorkerDeps
 * @property {StorageArea} [storageArea] - Optional storage area override for testing.
 * @property {ActionBadgeApi} [actionApi] - Optional `chrome.action` override for testing.
 * @property {() => string} [now] - Optional clock function returning an ISO-8601 timestamp.
 */

const RECORDING_BADGE_COLOR = '#d93025';

/**
 * Handles runtime messages sent from content scripts or extension UI pages.
 *
 * Supports:
 * - `SESSION_ACTIVE`: Records `sender.tab.id -> message.sessionId` and updates the tab badge.
 * - `SESSION_ENDED`: Clears the tab session mapping and removes the tab badge.
 * - `GET_ACTIVE_TAB_SESSION`: Returns the active `sessionId` for the tab, if any.
 *
 * @param {RuntimeMessage} message - Incoming runtime message payload.
 * @param {{ tab?: { id?: number } }} [sender] - Chrome message sender metadata.
 * @param {ServiceWorkerDeps} [deps={}] - Optional injectable dependencies for testing.
 * @returns {Promise<{ ok: boolean, sessionId?: string | null, error?: string }>} Message response payload.
 */
export async function handleRuntimeMessage(message, sender, deps = {}) {
  const storageArea = deps.storageArea;
  const actionApi = deps.actionApi ?? globalThis.chrome?.action;
  const tabId = sender?.tab?.id ?? message?.tabId;

  switch (message?.type) {
    case MESSAGE_TYPES.SESSION_ACTIVE: {
      if (tabId === undefined || tabId === null || !message.sessionId) {
        return { ok: false, error: 'missing_tab_or_session' };
      }
      await setTabSession(tabId, message.sessionId, storageArea);

      const badgeText =
        typeof message.entryCount === 'number' && message.entryCount > 0
          ? String(message.entryCount)
          : 'REC';

      await actionApi?.setBadgeBackgroundColor?.({
        color: RECORDING_BADGE_COLOR,
        tabId,
      });
      await actionApi?.setBadgeText?.({
        text: badgeText,
        tabId,
      });
      return { ok: true };
    }

    case MESSAGE_TYPES.SESSION_ENDED: {
      if (tabId !== undefined && tabId !== null) {
        await setTabSession(tabId, null, storageArea);
        await actionApi?.setBadgeText?.({ text: '', tabId });
      }
      return { ok: true };
    }

    case MESSAGE_TYPES.GET_ACTIVE_TAB_SESSION: {
      const sessionId =
        tabId !== undefined && tabId !== null
          ? await getTabSession(tabId, storageArea)
          : null;
      return { ok: true, sessionId };
    }

    default:
      return { ok: false, error: 'unknown_message_type' };
  }
}

/**
 * Handles `chrome.tabs.onRemoved` events by finalizing any active recording
 * session associated with the closed tab and clearing its tab mapping.
 *
 * @param {number} tabId - ID of the browser tab that was closed.
 * @param {ServiceWorkerDeps} [deps={}] - Optional injectable dependencies for testing.
 * @returns {Promise<string | null>} Finalized `sessionId` if the tab had an active session, otherwise `null`.
 */
export async function handleTabRemoved(tabId, deps = {}) {
  const storageArea = deps.storageArea;
  const now = deps.now ?? (() => new Date().toISOString());

  const sessionId = await getTabSession(tabId, storageArea);
  if (!sessionId) {
    return null;
  }

  await finalizeMeeting(sessionId, now(), storageArea);
  await setTabSession(tabId, null, storageArea);
  return sessionId;
}

/**
 * Registers `chrome.runtime.onMessage` and `chrome.tabs.onRemoved` listeners
 * when running in an environment with Chrome extension APIs available.
 *
 * @param {typeof globalThis.chrome} [chromeApi=globalThis.chrome] - Chrome extension API object.
 * @returns {boolean} `true` if listeners were registered, `false` otherwise.
 */
export function registerServiceWorkerListeners(chromeApi = globalThis.chrome) {
  if (!chromeApi?.runtime?.onMessage || !chromeApi?.tabs?.onRemoved) {
    return false;
  }

  chromeApi.runtime.onMessage.addListener((message, sender, sendResponse) => {
    handleRuntimeMessage(message, sender)
      .then((response) => sendResponse(response))
      .catch((error) =>
        sendResponse({
          ok: false,
          error: error instanceof Error ? error.message : 'internal_error',
        }),
      );
    return true;
  });

  chromeApi.tabs.onRemoved.addListener((tabId) => {
    void handleTabRemoved(tabId);
  });

  return true;
}

if (typeof chrome !== 'undefined' && chrome.runtime) {
  registerServiceWorkerListeners(chrome);
}
