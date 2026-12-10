/**
 * Compatibility facade for callers that use the pre-provider Meet state API.
 */

import { CALL_STATE } from './types.js';
import {
  MEETING_PROVIDERS,
  getMeetingProvider,
  getMeetingProviderForDocument,
  googleMeetProvider,
} from '../providers/index.js';

/**
 * @param {unknown} pathname URL pathname to inspect.
 * @returns {string|null} Stable meeting or stream identifier.
 */
export function parseMeetingCode(pathname) {
  return getMeetingProvider(pathname)?.parseMeetingId(pathname) ?? null;
}

/**
 * @param {Document | null | undefined} doc DOM root to inspect.
 * @param {string} [pathname=''] Route to use for provider selection.
 * @returns {'in_call' | 'ended' | 'lobby' | 'unknown'} Detected call state.
 */
export function detectCallState(doc, pathname = '') {
  const provider = getMeetingProvider(pathname);
  if (provider) {
    return provider.detectCallState(doc);
  }

  const states = MEETING_PROVIDERS.map((candidate) =>
    candidate.detectCallState(doc),
  );
  for (const state of [
    CALL_STATE.ENDED,
    CALL_STATE.IN_CALL,
    CALL_STATE.LOBBY,
  ]) {
    if (states.includes(state)) {
      return state;
    }
  }
  return CALL_STATE.UNKNOWN;
}

/**
 * @param {Document | null | undefined} doc DOM root to inspect.
 * @param {string | null | undefined} meetingCode Route identifier used as fallback.
 * @param {string} [pathname=''] Route to use for provider selection.
 * @returns {string} Resolved meeting title.
 */
export function extractMeetingTitle(doc, meetingCode, pathname = '') {
  const provider =
    getMeetingProvider(pathname) ??
    getMeetingProviderForDocument(doc) ??
    googleMeetProvider;
  return provider.extractMeetingTitle(doc, meetingCode);
}

/**
 * @param {Document | null | undefined} doc DOM root to inspect.
 * @returns {boolean} Whether any supported provider reports captions enabled.
 */
export function isCaptionsEnabled(doc) {
  return MEETING_PROVIDERS.some((provider) =>
    provider.isCaptionsEnabled(doc),
  );
}
