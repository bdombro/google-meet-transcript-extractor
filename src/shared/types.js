/**
 * Shared constants, chrome.storage.local keys, meeting/session lifecycle enums,
 * runtime message types, and JSDoc type contracts used across the extension.
 */

/**
 * Keys used in `chrome.storage.local`.
 * @type {Readonly<{ MEETINGS: 'meetings', SETTINGS: 'settings', ACTIVE_TABS: 'activeTabs' }>}
 */
export const STORAGE_KEYS = Object.freeze({
  MEETINGS: 'meetings',
  SETTINGS: 'settings',
  ACTIVE_TABS: 'activeTabs',
});

/**
 * Detected Google Meet page/call lifecycle states.
 * @type {Readonly<{ LOBBY: 'lobby', IN_CALL: 'in_call', ENDED: 'ended', UNKNOWN: 'unknown' }>}
 */
export const CALL_STATE = Object.freeze({
  LOBBY: 'lobby',
  IN_CALL: 'in_call',
  ENDED: 'ended',
  UNKNOWN: 'unknown',
});

/**
 * Persisted recording status values for a `MeetingSession`.
 * @type {Readonly<{ RECORDING: 'recording', ENDED: 'ended' }>}
 */
export const SESSION_STATUS = Object.freeze({
  RECORDING: 'recording',
  ENDED: 'ended',
});

/**
 * Default user-configurable extension settings.
 * @type {Readonly<ExtensionSettings>}
 */
export const DEFAULT_SETTINGS = Object.freeze({
  autoEnableCaptions: true,
  mergeSameSpeaker: true,
});

/**
 * Message types exchanged between content scripts, popup/viewer, and the background service worker.
 * @type {Readonly<{
 *   SESSION_ACTIVE: 'SESSION_ACTIVE',
 *   SESSION_PROGRESS: 'SESSION_PROGRESS',
 *   SESSION_ENDED: 'SESSION_ENDED',
 *   GET_ACTIVE_TAB_SESSION: 'GET_ACTIVE_TAB_SESSION',
 *   PREVIEW_STORAGE_GET: 'PREVIEW_STORAGE_GET',
 *   PREVIEW_STORAGE_SET: 'PREVIEW_STORAGE_SET',
 *   PREVIEW_STORAGE_REMOVE: 'PREVIEW_STORAGE_REMOVE'
 * }>}
 */
export const MESSAGE_TYPES = Object.freeze({
  SESSION_ACTIVE: 'SESSION_ACTIVE',
  SESSION_PROGRESS: 'SESSION_PROGRESS',
  SESSION_ENDED: 'SESSION_ENDED',
  GET_ACTIVE_TAB_SESSION: 'GET_ACTIVE_TAB_SESSION',
  PREVIEW_STORAGE_GET: 'PREVIEW_STORAGE_GET',
  PREVIEW_STORAGE_SET: 'PREVIEW_STORAGE_SET',
  PREVIEW_STORAGE_REMOVE: 'PREVIEW_STORAGE_REMOVE',
});

/**
 * A tracked caption utterance recorded during a meeting session.
 * @typedef {Object} CaptionEntry
 * @property {string} id Stable identifier assigned to the caption block DOM element.
 * @property {string} speaker Display name of the speaker.
 * @property {string} text Utterance text content.
 * @property {string|null} avatarUrl Optional speaker avatar image URL, if present in the DOM.
 * @property {string} timestamp ISO-8601 timestamp when the caption entry was first observed.
 * @property {string} updatedAt ISO-8601 timestamp of the most recent update to this entry.
 */

/**
 * A recorded Google Meet session stored in `chrome.storage.local`.
 * @typedef {Object} MeetingSession
 * @property {string} id Unique session identifier (`${meetingCode}_${startedAtMs}`).
 * @property {string} meetingCode Normalized Meet route identifier (meeting code or live-stream UUID).
 * @property {string} title Meeting title or fallback identifier.
 * @property {string} url Full Google Meet URL for the session.
 * @property {string} startedAt ISO-8601 timestamp when the session began recording.
 * @property {string|null} endedAt ISO-8601 timestamp when the call ended, or `null` while active.
 * @property {'recording'|'ended'} status Current session lifecycle status.
 * @property {CaptionEntry[]} entries Ordered list of captured caption entries.
 * @property {string} [extensionVersion] Version of the extension that created the session.
 */

/**
 * User-configurable extension settings persisted in `chrome.storage.local`.
 * @typedef {Object} ExtensionSettings
 * @property {boolean} autoEnableCaptions Whether to automatically turn on captions upon joining a call.
 * @property {boolean} mergeSameSpeaker Whether consecutive entries from the same speaker are merged in YAML output.
 */

/**
 * Raw caption block data extracted directly from the Google Meet captions region DOM.
 * @typedef {Object} ExtractedCaptionBlock
 * @property {string} speaker Display name of the speaker.
 * @property {string} text Utterance text content.
 * @property {string|null} avatarUrl Optional speaker avatar image URL, or `null` if unavailable.
 */

/**
 * Message payload sent via `chrome.runtime.sendMessage`.
 * @typedef {Object} RuntimeMessage
 * @property {string} type One of `MESSAGE_TYPES`.
 * @property {string} [sessionId] Session ID associated with the message, when applicable.
 * @property {number} [entryCount] Current captured caption count, when applicable.
 */
