/**
 * @fileoverview Google Meet tab lifecycle controller that detects call join,
 * end, and SPA meeting switches, triggers one-time caption auto-enable per
 * joined call, tracks live captions incrementally via `CaptionTracker`, and
 * debounces session upserts to `chrome.storage.local`.
 */

import { CALL_STATE, SESSION_STATUS, MESSAGE_TYPES } from '../shared/types.js';
import { createCaptionTracker } from '../shared/captions-extractor.js';
import { getMeetingProvider } from '../providers/index.js';
import {
  getSettings,
  resumeRecordingMeeting,
  upsertMeeting,
  finalizeMeeting,
} from '../shared/storage.js';
import { createCaptionVisibilityController } from './caption-visibility.js';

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
 * @property {number} [autoEnableRetryMs] Delay before retrying a failed captions auto-enable.
 */

/**
 * @typedef {Object} MeetSessionController
 * @property {() => Promise<void>} tick Evaluates current URL and DOM state and updates session lifecycle.
 * @property {() => Promise<boolean>} flush Immediately persists pending changes and reports whether storage succeeded.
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
  const enableCaptionsFn = deps.enableCaptionsFn;
  const now = typeof deps.now === 'function' ? deps.now : () => Date.now();
  const debounceMs = typeof deps.debounceMs === 'number' ? deps.debounceMs : 100;
  const autoEnableRetryMs =
    typeof deps.autoEnableRetryMs === 'number' ? deps.autoEnableRetryMs : 5000;
  const captionVisibility = createCaptionVisibilityController({ doc, win });

  const tracker = createCaptionTracker({
    now: () => new Date(now()).toISOString(),
  });

  /** @type {MeetingSession | null} */
  let activeSession = null;
  let autoEnableAttemptedForSession = false;
  let autoEnableInFlight = false;
  let nextAutoEnableAttemptAt = 0;
  let dirty = false;
  let dirtyVersion = 0;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let debounceTimer = null;
  let stopped = false;
  /** @type {Promise<void> | null} */
  let tickInFlight = null;
  let tickPending = false;
  /** @type {Promise<boolean> | null} */
  let flushInFlight = null;
  let flushAgain = false;

  /**
   * Sends a runtime message via the configured `sendMessage` transport without throwing.
   *
   * @param {RuntimeMessage} message Message payload to send.
   * @returns {Promise<unknown|null>}
   */
  async function safeSendMessage(message) {
    try {
      return await sendMessage(message);
    } catch {
      // Transport errors should not break caption tracking.
      return null;
    }
  }

  /**
   * Immediately persists any pending session changes and clears the debounce timer.
   *
   * @returns {Promise<boolean>} Whether all pending data was persisted.
   */
  async function persistDirty() {
    if (!activeSession || !dirty) {
      return true;
    }

    const session = activeSession;
    const entries = tracker.getEntries();
    const version = dirtyVersion;
    try {
      await upsertMeeting(
        {
          ...session,
          entries: entries.map((entry) => ({ ...entry })),
        },
        storageArea
      );
    } catch (error) {
      dirty = true;
      console.error('[meet-transcript] Failed to persist captions:', error);
      if (!stopped && debounceTimer === null) {
        debounceTimer = setTimeout(() => {
          debounceTimer = null;
          void flush();
        }, debounceMs);
      }
      return false;
    }

    if (activeSession?.id !== session.id) {
      return true;
    }
    activeSession.entries = entries;
    if (dirtyVersion === version) {
      dirty = false;
    }
    await safeSendMessage({
      type: MESSAGE_TYPES.SESSION_PROGRESS,
      sessionId: session.id,
      entryCount: entries.length,
    });
    return true;
  }

  async function flush() {
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (flushInFlight) {
      flushAgain = true;
      return flushInFlight;
    }

    flushInFlight = (async () => {
      let persisted = true;
      do {
        flushAgain = false;
        persisted = (await persistDirty()) && persisted;
      } while (flushAgain && dirty && persisted);
      return persisted;
    })();

    try {
      return await flushInFlight;
    } finally {
      flushInFlight = null;
    }
  }

  /**
   * Schedules a debounced storage upsert for the active session.
   *
   * @returns {void}
   */
  function scheduleDebouncedUpsert() {
    dirty = true;
    dirtyVersion += 1;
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
    const flushed = await flush();
    if (!flushed) {
      return;
    }

    const sessionToClose = activeSession;
    const endedAt = new Date(now()).toISOString();

    try {
      const finalized = await finalizeMeeting(sessionToClose.id, endedAt, storageArea);
      if (!finalized) {
        console.error(
          `[meet-transcript] Cannot finalize missing session ${sessionToClose.id}`,
        );
        return;
      }
    } catch (error) {
      console.error('[meet-transcript] Failed to finalize recording:', error);
      return;
    }

    activeSession = null;
    tracker.reset();
    autoEnableAttemptedForSession = false;
    autoEnableInFlight = false;
    nextAutoEnableAttemptAt = 0;
    dirty = false;
    captionVisibility.reset();

    await safeSendMessage({
      type: MESSAGE_TYPES.SESSION_ENDED,
      sessionId: sessionToClose.id,
      entryCount: sessionToClose.entries.length,
    });
  }

  /**
   * Finalizes a session mapped to this tab when the runner restarts after Meet
   * has already replaced the active call UI.
   *
   * @returns {Promise<void>}
   */
  async function recoverEndedTabSession() {
    const activeTabResponse = await safeSendMessage({
      type: MESSAGE_TYPES.GET_ACTIVE_TAB_SESSION,
    });
    const sessionId =
      typeof activeTabResponse?.sessionId === 'string'
        ? activeTabResponse.sessionId
        : null;
    if (!sessionId) {
      return;
    }

    let finalized;
    try {
      finalized = await finalizeMeeting(
        sessionId,
        new Date(now()).toISOString(),
        storageArea,
      );
    } catch (error) {
      console.error('[meet-transcript] Failed to recover ended recording:', error);
      return;
    }
    if (!finalized) {
      console.error(
        `[meet-transcript] Cannot finalize missing mapped session ${sessionId}`,
      );
    }
    await safeSendMessage({
      type: MESSAGE_TYPES.SESSION_ENDED,
      sessionId,
      entryCount: finalized?.entries.length ?? 0,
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
    const provider = getMeetingProvider(pathname);
    const meetingCode = provider?.parseMeetingId(pathname) ?? null;
    const callState = provider?.detectCallState(doc) ?? CALL_STATE.UNKNOWN;
    let closedCurrentSession = false;

    if (
      activeSession &&
      (meetingCode !== activeSession.meetingCode ||
        callState === CALL_STATE.ENDED ||
        callState === CALL_STATE.LOBBY)
    ) {
      await closeActiveSession();
      closedCurrentSession = true;
    }

    if (
      !activeSession &&
      !closedCurrentSession &&
      callState === CALL_STATE.ENDED
    ) {
      await recoverEndedTabSession();
      return;
    }

    if (!provider || !meetingCode || callState !== CALL_STATE.IN_CALL) {
      return;
    }

    if (!activeSession) {
      const activeTabResponse = await safeSendMessage({
        type: MESSAGE_TYPES.GET_ACTIVE_TAB_SESSION,
      });
      const activeTabSessionId =
        typeof activeTabResponse?.sessionId === 'string'
          ? activeTabResponse.sessionId
          : null;
      const resumable = await resumeRecordingMeeting(
        meetingCode,
        activeTabSessionId,
        storageArea
      );

      if (
        resumable?.status === SESSION_STATUS.RECORDING &&
        resumable.meetingCode === meetingCode
      ) {
        activeSession = {
          ...resumable,
          entries: resumable.entries.map((entry) => ({ ...entry })),
        };
        tracker.restore(activeSession.entries);
        autoEnableAttemptedForSession = provider.isCaptionsEnabled(doc);
        await safeSendMessage({
          type: MESSAGE_TYPES.SESSION_ACTIVE,
          sessionId: activeSession.id,
          entryCount: activeSession.entries.length,
        });
      }
    }

    if (!activeSession) {
      const startedAtMs = now();
      const startedAt = new Date(startedAtMs).toISOString();
      const title = provider.extractMeetingTitle(doc, meetingCode, startedAt);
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

    if (
      !autoEnableAttemptedForSession &&
      !autoEnableInFlight &&
      now() >= nextAutoEnableAttemptAt
    ) {
      autoEnableInFlight = true;
      try {
        if (provider.isCaptionsEnabled(doc)) {
          autoEnableAttemptedForSession = true;
        } else {
          try {
            const settings = await getSettings(storageArea);
            if (stopped || !activeSession) {
              return;
            }
            if (!settings.autoEnableCaptions) {
              autoEnableAttemptedForSession = true;
            } else {
              const result = enableCaptionsFn
                ? await enableCaptionsFn(doc)
                : await provider.enableCaptions(doc);
              if (result?.ok) {
                autoEnableAttemptedForSession = true;
              } else {
                nextAutoEnableAttemptAt = now() + autoEnableRetryMs;
              }
            }
          } catch (error) {
            nextAutoEnableAttemptAt = now() + autoEnableRetryMs;
            console.error('[meet-transcript] Failed to enable captions:', error);
          }
        }
      } finally {
        autoEnableInFlight = false;
      }
    }

    if (!activeSession || stopped) {
      return;
    }

    const latestTitle = provider.extractMeetingTitle(
      doc,
      meetingCode,
      activeSession.startedAt,
    );
    let titleChanged = false;
    if (
      latestTitle &&
      latestTitle !== meetingCode &&
      latestTitle !== activeSession.title
    ) {
      activeSession.title = latestTitle;
      titleChanged = true;
    }

    const region = provider.findCaptionsRegion(doc);
    captionVisibility.sync(region);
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
    captionVisibility.stop();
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
    return controller.stop();
  };
}
