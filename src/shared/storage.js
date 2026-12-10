/**
 * @fileoverview Persistence repository wrapping `chrome.storage.local` for
 * meeting transcript sessions, extension settings, and active tab tracking.
 *
 * All exported functions accept an optional trailing `storageArea` parameter
 * (defaulting to `globalThis.chrome?.storage?.local`) so unit tests can inject
 * an in-memory mock without mutating global state.
 */

import { STORAGE_KEYS, DEFAULT_SETTINGS, SESSION_STATUS } from './types.js';

/**
 * @typedef {import('./types.js').ExtensionSettings} ExtensionSettings
 * @typedef {import('./types.js').MeetingSession} MeetingSession
 */

/**
 * @typedef {Object} StorageArea
 * @property {(keys?: string | string[] | Record<string, unknown> | null) => Promise<Record<string, unknown>>} get
 * @property {(items: Record<string, unknown>) => Promise<void>} set
 * @property {(keys: string | string[]) => Promise<void>} [remove]
 */

/**
 * Resolves the storage area to use for an operation.
 *
 * @param {StorageArea} [storageArea] - Optional injected storage area.
 * @returns {StorageArea} Resolved storage area instance.
 */
function resolveStorageArea(storageArea) {
  const area = storageArea ?? globalThis.chrome?.storage?.local;
  if (!area) {
    throw new Error('chrome.storage.local is unavailable');
  }
  return area;
}

/**
 * Reads extension settings from storage, merged with `DEFAULT_SETTINGS`.
 *
 * @param {StorageArea} [storageArea] - Optional storage area override for testing.
 * @returns {Promise<ExtensionSettings>} Resolved extension settings object.
 */
export async function getSettings(storageArea) {
  const area = resolveStorageArea(storageArea);
  const result = await area.get(STORAGE_KEYS.SETTINGS);
  const stored = /** @type {Partial<ExtensionSettings> | undefined} */ (
    result[STORAGE_KEYS.SETTINGS]
  );
  return {
    ...DEFAULT_SETTINGS,
    ...(stored ?? {}),
  };
}

/**
 * Merges partial settings into the currently stored settings and persists them.
 *
 * @param {Partial<ExtensionSettings>} partialSettings - Settings fields to update.
 * @param {StorageArea} [storageArea] - Optional storage area override for testing.
 * @returns {Promise<ExtensionSettings>} The updated full settings object.
 */
export async function saveSettings(partialSettings, storageArea) {
  const area = resolveStorageArea(storageArea);
  const current = await getSettings(area);
  const next = {
    ...current,
    ...(partialSettings ?? {}),
  };
  await area.set({ [STORAGE_KEYS.SETTINGS]: next });
  return next;
}

/**
 * Lists all saved meeting sessions sorted descending by `startedAt` (newest first).
 *
 * @param {StorageArea} [storageArea] - Optional storage area override for testing.
 * @returns {Promise<MeetingSession[]>} Array of meeting sessions ordered newest-first.
 */
export async function listMeetings(storageArea) {
  const area = resolveStorageArea(storageArea);
  const result = await area.get(STORAGE_KEYS.MEETINGS);
  const meetings = /** @type {Record<string, MeetingSession> | undefined} */ (
    result[STORAGE_KEYS.MEETINGS]
  );
  if (!meetings) {
    return [];
  }
  return Object.values(meetings).sort((a, b) => {
    const timeA = Date.parse(a.startedAt) || 0;
    const timeB = Date.parse(b.startedAt) || 0;
    return timeB - timeA;
  });
}

/**
 * Retrieves a single meeting session by its session ID.
 *
 * @param {string} sessionId - Unique meeting session identifier.
 * @param {StorageArea} [storageArea] - Optional storage area override for testing.
 * @returns {Promise<MeetingSession|null>} The matching session, or `null` if not found.
 */
export async function getMeeting(sessionId, storageArea) {
  const area = resolveStorageArea(storageArea);
  const result = await area.get(STORAGE_KEYS.MEETINGS);
  const meetings = /** @type {Record<string, MeetingSession> | undefined} */ (
    result[STORAGE_KEYS.MEETINGS]
  );
  return meetings?.[sessionId] ?? null;
}

/**
 * Recovers the live meeting session for a tab and folds stale, unreferenced
 * reload sessions with overlapping captions into it.
 *
 * @param {string} meetingCode Meeting code or live-stream ID currently open in the tab.
 * @param {string|null} [preferredSessionId] Session ID from the tab mapping.
 * @param {StorageArea} [storageArea] Optional storage area override for testing.
 * @returns {Promise<MeetingSession|null>} Resumable session, or `null` if none exists.
 */
export async function resumeRecordingMeeting(
  meetingCode,
  preferredSessionId = null,
  storageArea
) {
  const area = resolveStorageArea(storageArea);
  const result = await area.get([STORAGE_KEYS.MEETINGS, STORAGE_KEYS.ACTIVE_TABS]);
  const meetings = {
    ...(/** @type {Record<string, MeetingSession> | undefined} */ (
      result[STORAGE_KEYS.MEETINGS]
    ) ?? {}),
  };
  const activeTabs = /** @type {Record<string, string> | undefined} */ (
    result[STORAGE_KEYS.ACTIVE_TABS]
  ) ?? {};
  const candidates = Object.values(meetings)
    .filter(
      (meeting) =>
        meeting?.status === SESSION_STATUS.RECORDING &&
        meeting.meetingCode === meetingCode
    )
    .sort((a, b) => (Date.parse(b.startedAt) || 0) - (Date.parse(a.startedAt) || 0));

  const preferred = preferredSessionId
    ? candidates.find((meeting) => meeting.id === preferredSessionId)
    : undefined;
  const target = preferred ?? candidates[0];
  if (!target) {
    return null;
  }

  const referencedIds = new Set(Object.values(activeTabs));
  const duplicateIds = candidates
    .filter(
      (meeting) =>
        meeting.id !== target.id &&
        !referencedIds.has(meeting.id) &&
        sessionsOverlap(target, meeting)
    )
    .map((meeting) => meeting.id);
  if (duplicateIds.length === 0) {
    return target;
  }

  const resumed = {
    ...target,
    entries: mergeCaptionEntries(
      [target, ...duplicateIds.map((id) => meetings[id])].flatMap(
        (meeting) => meeting.entries ?? []
      )
    ),
    startedAt: [target, ...duplicateIds.map((id) => meetings[id])]
      .map((meeting) => meeting.startedAt)
      .sort((a, b) => (Date.parse(a) || 0) - (Date.parse(b) || 0))[0],
  };
  meetings[target.id] = resumed;
  for (const id of duplicateIds) {
    delete meetings[id];
  }
  await area.set({ [STORAGE_KEYS.MEETINGS]: meetings });
  return resumed;
}

/**
 * Checks whether two live sessions appear to be reload copies of the same
 * capture by comparing their visible caption blocks.
 *
 * @param {MeetingSession} left
 * @param {MeetingSession} right
 * @returns {boolean}
 */
function sessionsOverlap(left, right) {
  return (left.entries ?? []).some((a) =>
    (right.entries ?? []).some(
      (b) =>
        a.id === b.id &&
        a.speaker === b.speaker &&
        (
          a.text === b.text ||
          a.text.startsWith(b.text) ||
          b.text.startsWith(a.text)
        )
    )
  );
}

/**
 * Merges caption entries from reload copies, keeping the earliest timestamp,
 * the newest update, and the longest matching utterance.
 *
 * @param {import('./types.js').CaptionEntry[]} entries
 * @returns {import('./types.js').CaptionEntry[]}
 */
function mergeCaptionEntries(entries) {
  /** @type {import('./types.js').CaptionEntry[]} */
  const merged = [];
  for (const source of entries) {
    const existing = merged.find(
      (entry) =>
        entry.id === source.id &&
        entry.speaker === source.speaker &&
        (
          entry.text === source.text ||
          entry.text.startsWith(source.text) ||
          source.text.startsWith(entry.text)
        )
    );
    if (!existing) {
      let id = source.id;
      let suffix = 1;
      while (merged.some((entry) => entry.id === id)) {
        id = `${source.id}_merged_${suffix++}`;
      }
      merged.push({ ...source, id });
      continue;
    }
    const sourceIsNewer =
      (Date.parse(source.updatedAt) || 0) > (Date.parse(existing.updatedAt) || 0);
    existing.text =
      source.text.length > existing.text.length ? source.text : existing.text;
    existing.avatarUrl = sourceIsNewer ? source.avatarUrl : existing.avatarUrl;
    existing.timestamp =
      (Date.parse(source.timestamp) || Infinity) < (Date.parse(existing.timestamp) || Infinity)
        ? source.timestamp
        : existing.timestamp;
    existing.updatedAt = sourceIsNewer ? source.updatedAt : existing.updatedAt;
  }
  return merged.sort(
    (a, b) => (Date.parse(a.timestamp) || 0) - (Date.parse(b.timestamp) || 0)
  );
}

/**
 * Inserts or updates a meeting session under `STORAGE_KEYS.MEETINGS`.
 *
 * @param {MeetingSession} session - Meeting session object to store.
 * @param {StorageArea} [storageArea] - Optional storage area override for testing.
 * @returns {Promise<MeetingSession>} The persisted meeting session.
 */
export async function upsertMeeting(session, storageArea) {
  const area = resolveStorageArea(storageArea);
  const result = await area.get(STORAGE_KEYS.MEETINGS);
  const meetings = {
    ...(/** @type {Record<string, MeetingSession> | undefined} */ (
      result[STORAGE_KEYS.MEETINGS]
    ) ?? {}),
  };
  meetings[session.id] = session;
  await area.set({ [STORAGE_KEYS.MEETINGS]: meetings });
  return session;
}

/**
 * Inserts or updates multiple meeting sessions in a single storage write.
 *
 * @param {MeetingSession[]} sessions - Meeting session objects to store.
 * @param {StorageArea} [storageArea] - Optional storage area override for testing.
 * @returns {Promise<MeetingSession[]>} The persisted meeting sessions.
 */
export async function upsertMeetings(sessions, storageArea) {
  if (!Array.isArray(sessions) || sessions.length === 0) {
    return [];
  }
  const area = resolveStorageArea(storageArea);
  const result = await area.get(STORAGE_KEYS.MEETINGS);
  const meetings = {
    ...(/** @type {Record<string, MeetingSession> | undefined} */ (
      result[STORAGE_KEYS.MEETINGS]
    ) ?? {}),
  };
  for (const session of sessions) {
    if (session?.id) {
      meetings[session.id] = session;
    }
  }
  await area.set({ [STORAGE_KEYS.MEETINGS]: meetings });
  return sessions;
}

/**
 * Deletes a single meeting session by ID from `STORAGE_KEYS.MEETINGS`.
 *
 * @param {string} sessionId - Unique identifier of the session to remove.
 * @param {StorageArea} [storageArea] - Optional storage area override for testing.
 * @returns {Promise<void>}
 */
export async function deleteMeeting(sessionId, storageArea) {
  const area = resolveStorageArea(storageArea);
  const result = await area.get(STORAGE_KEYS.MEETINGS);
  const meetings = {
    ...(/** @type {Record<string, MeetingSession> | undefined} */ (
      result[STORAGE_KEYS.MEETINGS]
    ) ?? {}),
  };
  if (Object.hasOwn(meetings, sessionId)) {
    delete meetings[sessionId];
    await area.set({ [STORAGE_KEYS.MEETINGS]: meetings });
  }
}

/**
 * Deletes multiple meeting sessions by ID in a single storage write.
 *
 * @param {string[]} sessionIds - Session IDs to remove.
 * @param {StorageArea} [storageArea] - Optional storage area override for testing.
 * @returns {Promise<void>}
 */
export async function deleteMeetings(sessionIds, storageArea) {
  if (!Array.isArray(sessionIds) || sessionIds.length === 0) {
    return;
  }
  const area = resolveStorageArea(storageArea);
  const result = await area.get(STORAGE_KEYS.MEETINGS);
  const meetings = {
    ...(/** @type {Record<string, MeetingSession> | undefined} */ (
      result[STORAGE_KEYS.MEETINGS]
    ) ?? {}),
  };
  let changed = false;
  for (const id of sessionIds) {
    if (Object.hasOwn(meetings, id)) {
      delete meetings[id];
      changed = true;
    }
  }
  if (changed) {
    await area.set({ [STORAGE_KEYS.MEETINGS]: meetings });
  }
}

/**
 * Removes all saved meeting sessions by resetting `STORAGE_KEYS.MEETINGS` to `{}`.
 *
 * @param {StorageArea} [storageArea] - Optional storage area override for testing.
 * @returns {Promise<void>}
 */
export async function clearAllMeetings(storageArea) {
  const area = resolveStorageArea(storageArea);
  await area.set({ [STORAGE_KEYS.MEETINGS]: {} });
}

/**
 * Associates a browser tab ID with an active meeting session ID, or removes
 * the mapping when `sessionId` is `null`.
 *
 * @param {number} tabId - Chrome tab ID.
 * @param {string|null} sessionId - Active session ID, or `null` to clear the tab mapping.
 * @param {StorageArea} [storageArea] - Optional storage area override for testing.
 * @returns {Promise<void>}
 */
export async function setTabSession(tabId, sessionId, storageArea) {
  const area = resolveStorageArea(storageArea);
  const result = await area.get(STORAGE_KEYS.ACTIVE_TABS);
  const activeTabs = {
    ...(/** @type {Record<string, string> | undefined} */ (
      result[STORAGE_KEYS.ACTIVE_TABS]
    ) ?? {}),
  };
  const key = String(tabId);
  if (sessionId === null) {
    delete activeTabs[key];
  } else {
    activeTabs[key] = sessionId;
  }
  await area.set({ [STORAGE_KEYS.ACTIVE_TABS]: activeTabs });
}

/**
 * Retrieves the active meeting session ID associated with a browser tab.
 *
 * @param {number} tabId - Chrome tab ID.
 * @param {StorageArea} [storageArea] - Optional storage area override for testing.
 * @returns {Promise<string|null>} Active session ID for the tab, or `null` if none.
 */
export async function getTabSession(tabId, storageArea) {
  const area = resolveStorageArea(storageArea);
  const result = await area.get(STORAGE_KEYS.ACTIVE_TABS);
  const activeTabs = /** @type {Record<string, string> | undefined} */ (
    result[STORAGE_KEYS.ACTIVE_TABS]
  );
  return activeTabs?.[String(tabId)] ?? null;
}

/**
 * Marks an existing meeting session as ended (`SESSION_STATUS.ENDED`) with the
 * provided `endedAt` timestamp if it is not already ended.
 *
 * @param {string} sessionId - Unique identifier of the session to finalize.
 * @param {string} [endedAt] - ISO 8601 timestamp when the meeting ended. Defaults to current time.
 * @param {StorageArea} [storageArea] - Optional storage area override for testing.
 * @returns {Promise<MeetingSession|null>} Updated (or already-ended) session, or `null` if not found.
 */
export async function finalizeMeeting(sessionId, endedAt, storageArea) {
  const area = resolveStorageArea(storageArea);
  const existing = await getMeeting(sessionId, area);
  if (!existing) {
    return null;
  }
  if (existing.status === SESSION_STATUS.ENDED) {
    return existing;
  }
  const updated = {
    ...existing,
    status: SESSION_STATUS.ENDED,
    endedAt: endedAt ?? new Date().toISOString(),
  };
  return upsertMeeting(updated, area);
}
