/**
 * View-only Google Meet live-stream route, lifecycle, and caption provider.
 */

import { CALL_STATE } from '../shared/types.js';
import { GoogleMeetProvider } from './google-meet.js';
import {
  findTurnOnToggle,
  fireSyntheticClick,
  normalizeMeetingPath,
  resolveCaptionEnableOptions,
  waitFor,
} from './provider.js';

const LIVE_STREAM_ID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STREAM_EXIT_HEADING_RE =
  /^(?:your event is still in progress|you left the live stream)/i;

/**
 * Formats the local join time used as the untitled-stream display fallback.
 *
 * @param {string | null | undefined} joinedAt Session join timestamp.
 * @returns {string} `stream-` title with local time when available.
 */
function formatStreamFallbackTitle(joinedAt) {
  const date = new Date(joinedAt || '');
  if (Number.isNaN(date.getTime())) {
    return 'stream';
  }
  return `stream-${date.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  })}`;
}

/**
 * Provider for view-only `/stream/<uuid>` pages.
 */
export class GoogleMeetStreamProvider extends GoogleMeetProvider {
  matches(pathname) {
    return this.parseMeetingId(pathname) !== null;
  }

  parseMeetingId(pathname) {
    const match = normalizeMeetingPath(pathname).match(/^stream\/(.+)$/i);
    return match && LIVE_STREAM_ID_RE.test(match[1])
      ? match[1].toLowerCase()
      : null;
  }

  matchesDocument(doc) {
    if (!doc) {
      return false;
    }
    if (
      doc.querySelector('button[aria-label="Leave the live stream" i]') ||
      doc.querySelector('button[aria-label="Turn on captions" i]') ||
      doc.querySelector('button[aria-label="Turn off captions" i]')
    ) {
      return true;
    }
    for (const status of doc.querySelectorAll('[role="status"]')) {
      const label = (status.getAttribute?.('aria-label') || '').toLowerCase();
      if (label.includes('live stream')) {
        return true;
      }
    }
    return false;
  }

  detectCallState(doc) {
    if (!doc) {
      return CALL_STATE.UNKNOWN;
    }

    for (const heading of doc.querySelectorAll('h1')) {
      if (STREAM_EXIT_HEADING_RE.test((heading.textContent || '').trim())) {
        return CALL_STATE.ENDED;
      }
    }

    for (const status of doc.querySelectorAll('[role="status"]')) {
      const text = [
        status.getAttribute?.('aria-label') || '',
        status.textContent || '',
      ].join(' ');
      if (/live stream (?:has )?(?:ended|stopped)/i.test(text)) {
        return CALL_STATE.ENDED;
      }
    }

    if (
      doc.querySelector('button[aria-label="Leave the live stream" i]')
    ) {
      return CALL_STATE.IN_CALL;
    }

    return super.detectCallState(doc);
  }

  extractMeetingTitle(doc, meetingId, joinedAt) {
    const detected = super.extractMeetingTitle(doc, null, joinedAt);
    if (
      detected &&
      detected !== 'Untitled Meeting' &&
      detected.toLowerCase() !== String(meetingId || '').toLowerCase() &&
      !STREAM_EXIT_HEADING_RE.test(detected)
    ) {
      return detected;
    }
    return formatStreamFallbackTitle(joinedAt);
  }

  isCaptionsEnabled(doc) {
    return Boolean(
      super.isCaptionsEnabled(doc) ||
        doc?.querySelector('button[aria-label="Turn off captions" i]'),
    );
  }

  async enableCaptions(doc, options = {}) {
    const {
      outerTimeoutMs,
      confirmTimeoutMs,
      pollMs,
      settleMs,
      sleep,
      now,
      view,
    } = resolveCaptionEnableOptions(options);

    if (this.isCaptionsEnabled(doc)) {
      return { ok: true, alreadyOn: true };
    }
    if (!doc) {
      return { ok: false, reason: 'outer_button_not_found' };
    }

    const toggle = await waitFor(
      () => findTurnOnToggle(doc),
      outerTimeoutMs,
      pollMs,
      sleep,
      now,
    );
    if (!toggle) {
      return { ok: false, reason: 'outer_button_not_found' };
    }

    if (settleMs > 0) {
      await sleep(settleMs);
    }
    fireSyntheticClick(toggle, view);

    const confirmed = await waitFor(
      () => this.isCaptionsEnabled(doc),
      confirmTimeoutMs,
      pollMs,
      sleep,
      now,
    );
    return confirmed
      ? { ok: true }
      : { ok: false, reason: 'confirm_timeout' };
  }
}
