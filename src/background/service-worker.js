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
const PREVIEW_PORT_NAME = 'preview-storage';

function recordingBadgeText(entryCount) {
  const count =
    typeof entryCount === 'number' && Number.isFinite(entryCount)
      ? Math.max(0, Math.floor(entryCount))
      : 0;
  return count > 999 ? '999+' : String(count);
}

/**
 * Verifies that an external message or port originates from a local preview page.
 *
 * @param {{ origin?: string, url?: string }} [sender]
 * @returns {boolean}
 */
export function isLocalhostSender(sender) {
  const rawOrigin = sender?.origin || sender?.url;
  if (typeof rawOrigin !== 'string' || !rawOrigin) {
    return false;
  }
  try {
    const parsed = new URL(rawOrigin);
    return (
      parsed.protocol === 'http:' &&
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')
    );
  } catch {
    return false;
  }
}

/**
 * Handles external messages from the local preview server (`http://127.0.0.1/*`
 * or `http://localhost/*`) to proxy `chrome.storage.local` without reloading
 * the running extension.
 *
 * @param {{ type?: string, keys?: unknown, items?: Record<string, unknown> }} message
 * @param {{ origin?: string, url?: string }} [sender]
 * @param {ServiceWorkerDeps} [deps={}]
 * @returns {Promise<{ ok: boolean, data?: Record<string, unknown>, error?: string }>}
 */
export async function handleExternalMessage(message, sender, deps = {}) {
  if (!isLocalhostSender(sender)) {
    return { ok: false, error: 'unauthorized_origin' };
  }

  const area = deps.storageArea ?? globalThis.chrome?.storage?.local;
  if (!area) {
    return { ok: false, error: 'storage_unavailable' };
  }

  switch (message?.type) {
    case MESSAGE_TYPES.PREVIEW_STORAGE_GET: {
      const keys = message.keys === undefined ? null : message.keys;
      const data = await area.get(/** @type {any} */ (keys));
      return { ok: true, data };
    }

    case MESSAGE_TYPES.PREVIEW_STORAGE_SET: {
      if (!message.items || typeof message.items !== 'object' || Array.isArray(message.items)) {
        return { ok: false, error: 'invalid_items' };
      }
      await area.set(message.items);
      return { ok: true };
    }

    case MESSAGE_TYPES.PREVIEW_STORAGE_REMOVE: {
      const keys = message.keys;
      if (typeof keys !== 'string' && !Array.isArray(keys)) {
        return { ok: false, error: 'invalid_keys' };
      }
      await area.remove?.(/** @type {any} */ (keys));
      return { ok: true };
    }

    default:
      return { ok: false, error: 'unknown_message_type' };
  }
}

/**
 * Handles runtime messages sent from content scripts or extension UI pages.
 *
 * Supports:
 * - `SESSION_ACTIVE`: Records `sender.tab.id -> message.sessionId` and updates the tab badge.
 * - `SESSION_PROGRESS`: Updates the tab badge after caption data is persisted.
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
        recordingBadgeText(message.entryCount);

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

    case MESSAGE_TYPES.SESSION_PROGRESS: {
      if (tabId === undefined || tabId === null || !message.sessionId) {
        return { ok: false, error: 'missing_tab_or_session' };
      }
      const activeSessionId = await getTabSession(tabId, storageArea);
      if (activeSessionId !== message.sessionId) {
        return { ok: false, error: 'stale_session' };
      }
      await actionApi?.setBadgeText?.({
        text: recordingBadgeText(message.entryCount),
        tabId,
      });
      return { ok: true };
    }

    case MESSAGE_TYPES.SESSION_ENDED: {
      if (tabId !== undefined && tabId !== null) {
        const activeSessionId = await getTabSession(tabId, storageArea);
        if (message.sessionId && activeSessionId && activeSessionId !== message.sessionId) {
          return { ok: false, error: 'stale_session' };
        }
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
 * Re-injects the Meet content script into already-open Meet tabs. Chrome does
 * not automatically inject a newly reloaded extension into existing tabs.
 *
 * @param {typeof globalThis.chrome} [chromeApi=globalThis.chrome] Chrome extension API object.
 * @returns {Promise<number[]>} Tab IDs successfully reinjected.
 */
export async function reinjectMeetTabs(chromeApi = globalThis.chrome) {
  if (!chromeApi?.tabs?.query || !chromeApi?.scripting?.executeScript) {
    return [];
  }

  const tabs = await chromeApi.tabs.query({ url: 'https://meet.google.com/*' });
  const injected = [];
  for (const tab of tabs) {
    if (tab.id === undefined || tab.id === null) {
      continue;
    }
    try {
      await chromeApi.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['src/content/content.js'],
      });
      await chromeApi.scripting.insertCSS?.({
        target: { tabId: tab.id },
        files: ['src/content/hide-captions.css'],
      });
      injected.push(tab.id);
    } catch (error) {
      console.warn(`[meet-transcript] Failed to reinject tab ${tab.id}:`, error);
    }
  }
  return injected;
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

  chromeApi.runtime.onInstalled?.addListener(() => {
    void reinjectMeetTabs(chromeApi);
  });

  /** @type {Set<{ postMessage: (msg: unknown) => void }>} */
  const externalPorts = new Set();

  chromeApi.runtime.onMessageExternal?.addListener((message, sender, sendResponse) => {
    handleExternalMessage(message, sender)
      .then((response) => sendResponse(response))
      .catch((error) =>
        sendResponse({
          ok: false,
          error: error instanceof Error ? error.message : 'internal_error',
        }),
      );
    return true;
  });

  chromeApi.runtime.onConnectExternal?.addListener((port) => {
    if (port?.name !== PREVIEW_PORT_NAME || !isLocalhostSender(port.sender)) {
      port?.disconnect?.();
      return;
    }
    externalPorts.add(port);
    port.onDisconnect?.addListener(() => {
      externalPorts.delete(port);
    });
  });

  chromeApi.storage?.onChanged?.addListener((changes, areaName) => {
    if (areaName && areaName !== 'local') {
      return;
    }
    if (externalPorts.size === 0) {
      return;
    }
    for (const port of externalPorts) {
      try {
        port.postMessage({ type: 'STORAGE_CHANGED', changes, areaName: 'local' });
      } catch {
        externalPorts.delete(port);
      }
    }
  });

  return true;
}

if (typeof chrome !== 'undefined' && chrome.runtime) {
  registerServiceWorkerListeners(chrome);
}
