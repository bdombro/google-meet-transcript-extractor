/**
 * Standard Google Meet route, lifecycle, and captions-menu provider.
 */

import { CALL_STATE } from '../shared/types.js';
import {
  Provider,
  findTurnOnToggle,
  fireSyntheticClick,
  normalizeMeetingPath,
  resolveCaptionEnableOptions,
  waitFor,
} from './provider.js';

const MEETING_CODE_RE = /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/i;

/**
 * Provider for participant meeting URLs such as `/abc-defg-hij`.
 */
export class GoogleMeetProvider extends Provider {
  matches(pathname) {
    return this.parseMeetingId(pathname) !== null;
  }

  parseMeetingId(pathname) {
    const normalized = normalizeMeetingPath(pathname);
    return MEETING_CODE_RE.test(normalized) ? normalized.toLowerCase() : null;
  }

  matchesDocument(doc) {
    return Boolean(
      doc?.querySelector(
        'button[aria-label*="Captions and translation" i]',
      ),
    );
  }

  detectCallState(doc) {
    if (!doc) {
      return CALL_STATE.UNKNOWN;
    }

    const headings = doc.querySelectorAll('h1');
    const buttons = doc.querySelectorAll('button');

    for (const heading of headings) {
      if (/you left the meeting/i.test((heading.textContent || '').trim())) {
        return CALL_STATE.ENDED;
      }
    }

    for (const button of buttons) {
      if (/^rejoin$/i.test((button.textContent || '').trim())) {
        return CALL_STATE.ENDED;
      }
    }

    if (
      doc.querySelector('button[aria-label="Leave call" i]') ||
      doc.querySelector('[role="region"][aria-label="Call controls" i]')
    ) {
      return CALL_STATE.IN_CALL;
    }

    for (const heading of headings) {
      if (/ready to join/i.test((heading.textContent || '').trim())) {
        return CALL_STATE.LOBBY;
      }
    }

    for (const button of buttons) {
      if (/join now|ask to join/i.test((button.textContent || '').trim())) {
        return CALL_STATE.LOBBY;
      }
    }

    return CALL_STATE.UNKNOWN;
  }

  isCaptionsEnabled(doc) {
    return Boolean(
      super.isCaptionsEnabled(doc) ||
        doc?.querySelector(
          'button[aria-label*="Captions and translation" i][aria-pressed="true"]',
        ),
    );
  }

  async enableCaptions(doc, options = {}) {
    const {
      outerTimeoutMs,
      toggleTimeoutMs,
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

    const outer = await waitFor(
      () =>
        doc.querySelector(
          'button[aria-label*="Captions and translation" i]',
        ),
      outerTimeoutMs,
      pollMs,
      sleep,
      now,
    );
    if (!outer) {
      return { ok: false, reason: 'outer_button_not_found' };
    }

    if (outer.getAttribute('aria-expanded') !== 'true') {
      fireSyntheticClick(outer, view);
    }

    const toggle = await waitFor(
      () => findTurnOnToggle(doc),
      toggleTimeoutMs,
      pollMs,
      sleep,
      now,
    );
    if (!toggle) {
      return { ok: false, reason: 'toggle_not_found' };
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
    if (!confirmed) {
      return { ok: false, reason: 'confirm_timeout' };
    }

    if (outer.getAttribute('aria-expanded') === 'true') {
      fireSyntheticClick(outer, view);
    }

    return { ok: true };
  }
}
