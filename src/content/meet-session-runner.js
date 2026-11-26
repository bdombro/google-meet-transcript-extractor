/**
 * @fileoverview Google Meet tab lifecycle controller that detects call join,
 * end, and SPA meeting switches, triggers one-time caption auto-enable per
 * joined call, tracks live captions incrementally via `CaptionTracker`, and
 * debounces session upserts to `chrome.storage.local`.
 */

import { CALL_STATE, SESSION_STATUS, MESSAGE_TYPES } from '../shared/types.js';
import { findCaptionsRegion, createCaptionTracker } from '../shared/captions-extractor.js';
import {
  parseMeetingCode,
  detectCallState,
  extractMeetingTitle,
  isCaptionsEnabled,
} from '../shared/meet-state.js';
import { getSettings, upsertMeeting, finalizeMeeting } from '../shared/storage.js';
import { enableCaptions } from './enable-captions.js';

/**
 * @typedef {import('../shared/types.js').MeetingSession} MeetingSession
 * @typedef {import('../shared/types.js').RuntimeMessage} RuntimeMessage
 * @typedef {import('../shared/storage.js').StorageArea} StorageArea
 */

/**
 * @typedef {Object} MeetSessionControllerDeps
 * @property {Document} [doc] Document-like root to inspect for Meet DOM state.
 * @property {Window & typeof globalThis} [win] Window-like object providing `location` and event listeners.
 * @property {StorageArea} [storageArea] Storage area override (defaults to `chrome.storage.local`).
 * @property {(message: RuntimeMessage) => Promise<unknown> | void} [sendMessage] Runtime message sender.
 * @property {(doc: Document) => Promise<{ ok: boolean, alreadyOn?: boolean, reason?: string }>} [enableCaptionsFn] Caption auto-enabler function.
 * @property {() => number} [now] Clock function returning epoch milliseconds.
 * @property {number} [debounceMs] Debounce delay in milliseconds for storage upserts.
 */

/**
 * @typedef {Object} MeetSessionController
 * @property {() => Promise<void>} tick Evaluates current URL and DOM state and updates session lifecycle.
 * @property {() => Promise<void>} flush Immediately persists any pending session changes and clears the debounce timer.
 * @property {() => Promise<void>} stop Stops the controller and flushes pending changes.
 * @property {() => MeetingSession | null} getCurrentSession Returns a snapshot of the active meeting session, or `null`.
 */

/**
 * @typedef {MeetSessionControllerDeps & { pollMs?: number }} MeetSessionRunnerOptions
 */

/**
 * Default runtime message sender wrapping `chrome.runtime.sendMessage`.
 *
 * @param {RuntimeMessage} message Message payload to send to the background service worker.
 * @returns {Promise<void>} Resolves once the message is dispatched or safely ignored if unavailable.
 */
async function defaultSendMessage(message) {
  try {
    await globalThis.chrome?.runtime?.sendMessage?.(message);
  } catch {
    // Ignore errors when no listener/service worker is active.
  }
}

/**
 * Creates an injectable Google Meet session lifecycle controller.
 *
 * Detects transitions between lobby, active call, ended call, and SPA URL
 * switches; creates and finalizes `MeetingSession` records; attempts caption
 * auto-enable at most once per joined call; and debounces caption upserts.
 *
 * @param {MeetSessionControllerDeps} [deps={}] Optional dependency overrides for testing.
 * @returns {MeetSessionController} Controller API with `tick`, `flush`, `stop`, and `getCurrentSession`.
 */
export function createMeetSessionController(deps = {}) {
  const doc = deps.doc ?? (typeof document !== 'undefined' ? document : undefined);
  const win = deps.win ?? (typeof window !== 'undefined' ? window : undefined);
  const storageArea = deps.storageArea;
  const sendMessage = deps.sendMessage ?? defaultSendMessage;
  const enableCaptionsFn = deps.enableCaptionsFn ?? enableCaptions;
  const now = typeof deps.now === 'function' ? deps.now : () => Date.now();
  const debounceMs = typeof deps.debounceMs === 'number' ? deps.debounceMs : 500;

  const tracker = createCaptionTracker({
    now: () => new Date(now()).toISOString(),
  });

  /** @type {MeetingSession | null} */
  let activeSession = null;
  let autoEnableAttemptedForSession = false;
  let autoEnableInFlight = false;
  let dirty = false;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let debounceTimer = null;
  let stopped = false;
  /** @type {Promise<void> | null} */
  let tickInFlight = null;
  let tickPending = false;

  /**
   * Sends a runtime message via the configured `sendMessage` transport without throwing.
   *
   * @param {RuntimeMessage} message Message payload to send.
   * @returns {Promise<void>}
   */
  async function safeSendMessage(message) {
    try {
      await sendMessage(message);
    } catch {
      // Transport errors should not break caption tracking.
    }
  }

  /**
   * Immediately persists any pending session changes and clears the debounce timer.
   *
   * @returns {Promise<void>}
   */
  async function flush() {
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (!activeSession || !dirty) {
      return;
    }
    dirty = false;
    activeSession.entries = tracker.getEntries();
    await upsertMeeting(
      {
        ...activeSession,
        entries: activeSession.entries.map((entry) => ({ ...entry })),
      },
      storageArea
    );
  }

  /**
   * Schedules a debounced storage upsert for the active session.
   *
   * @returns {void}
   */
  function scheduleDebouncedUpsert() {
    dirty = true;
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
    }
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      void flush();
    }, debounceMs);
  }

  /**
   * Finalizes and clears the currently active meeting session.
   *
   * @returns {Promise<void>}
   */
  async function closeActiveSession() {
    if (!activeSession) {
      return;
    }
    await flush();

    const sessionToClose = activeSession;
    const endedAt = new Date(now()).toISOString();

    activeSession = null;
    tracker.reset();
    autoEnableAttemptedForSession = false;
    autoEnableInFlight = false;
    dirty = false;

    await finalizeMeeting(sessionToClose.id, endedAt, storageArea);
    await safeSendMessage({
      type: MESSAGE_TYPES.SESSION_ENDED,
      sessionId: sessionToClose.id,
      entryCount: sessionToClose.entries.length,
    });
  }

  /**
   * Executes a single lifecycle evaluation pass.
   *
   * @returns {Promise<void>}
   */
  async function runTick() {
    if (stopped || !doc || !win) {
      return;
    }

    const pathname = win.location?.pathname ?? '';
    const meetingCode = parseMeetingCode(pathname);
    const callState = detectCallState(doc);

    if (
      activeSession &&
      (meetingCode !== activeSession.meetingCode ||
        callState === CALL_STATE.ENDED ||
        callState === CALL_STATE.LOBBY)
    ) {
      await closeActiveSession();
    }

    if (!meetingCode || callState !== CALL_STATE.IN_CALL) {
      return;
    }

    if (!activeSession) {
      const startedAtMs = now();
      const startedAt = new Date(startedAtMs).toISOString();
      const title = extractMeetingTitle(doc, meetingCode);
      const url = win.location?.href ?? `https://meet.google.com/${meetingCode}`;

      activeSession = {
        id: `${meetingCode}_${startedAtMs}`,
        meetingCode,
        title,
        url,
        startedAt,
        endedAt: null,
        status: SESSION_STATUS.RECORDING,
        entries: [],
        extensionVersion:
          typeof globalThis.chrome?.runtime?.getManifest === 'function'
            ? globalThis.chrome.runtime.getManifest().version
            : undefined,
      };
      tracker.reset();
      autoEnableAttemptedForSession = false;
      autoEnableInFlight = false;
      dirty = false;

      await upsertMeeting(
        { ...activeSession, entries: [] },
        storageArea
      );
      await safeSendMessage({
        type: MESSAGE_TYPES.SESSION_ACTIVE,
        sessionId: activeSession.id,
        entryCount: 0,
      });
    }

    if (!autoEnableAttemptedForSession && !autoEnableInFlight) {
      autoEnableInFlight = true;
      try {
        const settings = await getSettings(storageArea);
        if (stopped || !activeSession) {
          return;
        }
        if (isCaptionsEnabled(doc)) {
          autoEnableAttemptedForSession = true;
        } else if (settings.autoEnableCaptions) {
          autoEnableAttemptedForSession = true;
          await enableCaptionsFn(doc);
        }
      } finally {
        autoEnableInFlight = false;
      }
    }

    if (!activeSession || stopped) {
      return;
    }

    const latestTitle = extractMeetingTitle(doc, meetingCode);
    let titleChanged = false;
    if (
      latestTitle &&
      latestTitle !== meetingCode &&
      latestTitle !== activeSession.title
    ) {
      activeSession.title = latestTitle;
      titleChanged = true;
    }

    const region = findCaptionsRegion(doc);
    const syncResult = tracker.sync(region);
    if (syncResult.changed || titleChanged) {
      activeSession.entries = syncResult.entries;
      scheduleDebouncedUpsert();
    }
  }

  /**
   * Evaluates current Meet URL and DOM state, coalescing concurrent invocations.
   *
   * @returns {Promise<void>}
   */
  async function tick() {
    if (stopped) {
      return;
    }
    if (tickInFlight) {
      tickPending = true;
      return tickInFlight;
    }
    tickInFlight = (async () => {
      try {
        do {
          tickPending = false;
          await runTick();
        } while (tickPending && !stopped);
      } finally {
        tickInFlight = null;
      }
    })();
    return tickInFlight;
  }

  /**
   * Stops the controller and flushes any pending session updates to storage.
   *
   * @returns {Promise<void>}
   */
  async function stop() {
    stopped = true;
    await flush();
  }

  /**
   * Returns a shallow-cloned snapshot of the currently active `MeetingSession`,
   * or `null` if no call is currently being recorded.
   *
   * @returns {MeetingSession | null}
   */
  function getCurrentSession() {
    if (!activeSession) {
      return null;
    }
    return {
      ...activeSession,
      entries: activeSession.entries.map((entry) => ({ ...entry })),
    };
  }

  return {
    tick,
    flush,
    stop,
    getCurrentSession,
  };
}

/**
 * Starts the Google Meet session runner by attaching a `MutationObserver`,
 * fallback polling interval, `popstate`, and `pagehide` listeners to drive
 * `controller.tick()` and `controller.flush()`.
 *
 * @param {MeetSessionRunnerOptions} [deps={}] Optional dependency and timing overrides.
 * @returns {() => void} Cleanup function that disconnects observers, clears timers, and stops the controller.
 */
export function startMeetSessionRunner(deps = {}) {
  const doc = deps.doc ?? (typeof document !== 'undefined' ? document : undefined);
  const win = deps.win ?? (typeof window !== 'undefined' ? window : undefined);
  const pollMs = typeof deps.pollMs === 'number' ? deps.pollMs : 1000;

  const controller = createMeetSessionController({ ...deps, doc, win });

  /** @type {MutationObserver | null} */
  let observer = null;
  const observeTarget = doc?.body ?? doc?.documentElement ?? null;
  if (typeof MutationObserver !== 'undefined' && observeTarget) {
    observer = new MutationObserver(() => {
      void controller.tick();
    });
    observer.observe(observeTarget, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['aria-label', 'aria-pressed'],
    });
  }

  const intervalId = setInterval(() => {
    void controller.tick();
  }, pollMs);

  const onPopState = () => {
    void controller.tick();
  };
  const onPageHide = () => {
    void controller.flush();
  };

  win?.addEventListener?.('popstate', onPopState);
  win?.addEventListener?.('pagehide', onPageHide);

  void controller.tick();

  return () => {
    observer?.disconnect();
    clearInterval(intervalId);
    win?.removeEventListener?.('popstate', onPopState);
    win?.removeEventListener?.('pagehide', onPageHide);
    void controller.stop();
  };
}

if (
  typeof window !== 'undefined' &&
  typeof document !== 'undefined' &&
  window.location?.hostname === 'meet.google.com'
) {
  startMeetSessionRunner();
}
