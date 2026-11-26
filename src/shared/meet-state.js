/**
 * @fileoverview Class-agnostic Google Meet URL parsing, call lifecycle state
 * detection, meeting title extraction, and captions-enabled checks.
 *
 * All DOM queries rely strictly on semantic attributes (`role`, `aria-label`,
 * `aria-pressed`) and heading/button elements, avoiding obfuscated CSS classes
 * or `jsname`/`jscontroller` attributes. Accepts a document-like root so it runs
 * identically in Chrome content scripts and Node unit tests.
 */

import { CALL_STATE } from './types.js';

const MEETING_CODE_RE = /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/i;
const EXCLUDED_HEADING_RE = /^(?:ready to join\??|you left the meeting\.?|google meet)$/i;
const GENERIC_TITLE_RE = /^(?:google meet|meet)$/i;

/**
 * Extracts a standard Google Meet meeting code (`xxx-yyyy-xxx`) from a URL pathname.
 *
 * Ignores query strings, hashes, leading/trailing slashes, and non-meeting routes
 * such as `/`, `/home`, or `/landing`.
 *
 * @param {string} pathname - URL pathname (e.g. `"/vts-twnm-dqw"` or `"/VTS-TWNM-DQW/"`).
 * @returns {string|null} Lowercase meeting code if valid, otherwise `null`.
 */
export function parseMeetingCode(pathname) {
  if (typeof pathname !== 'string') {
    return null;
  }

  const withoutQueryOrHash = pathname.split(/[?#]/, 1)[0];
  const trimmed = withoutQueryOrHash.replace(/^\/+|\/+$/g, '');

  if (!trimmed || !MEETING_CODE_RE.test(trimmed)) {
    return null;
  }

  return trimmed.toLowerCase();
}

/**
 * Detects the current Google Meet call lifecycle state from semantic DOM elements.
 *
 * Checks for active call controls first, then call-ended indicators, then pre-join
 * lobby indicators, and falls back to `CALL_STATE.UNKNOWN`.
 *
 * @param {Pick<Document, 'querySelector' | 'querySelectorAll'> | null | undefined} doc - Document or DOM root to inspect.
 * @returns {'in_call' | 'ended' | 'lobby' | 'unknown'} Detected call state.
 */
export function detectCallState(doc) {
  if (!doc) {
    return CALL_STATE.UNKNOWN;
  }

  if (
    doc.querySelector('button[aria-label="Leave call" i]') ||
    doc.querySelector('[role="region"][aria-label="Call controls" i]')
  ) {
    return CALL_STATE.IN_CALL;
  }

  const headings = doc.querySelectorAll('h1');
  const buttons = doc.querySelectorAll('button');

  for (const h1 of headings) {
    if (/you left the meeting/i.test((h1.textContent || '').trim())) {
      return CALL_STATE.ENDED;
    }
  }

  for (const btn of buttons) {
    if (/^rejoin$/i.test((btn.textContent || '').trim())) {
      return CALL_STATE.ENDED;
    }
  }

  for (const h1 of headings) {
    if (/ready to join/i.test((h1.textContent || '').trim())) {
      return CALL_STATE.LOBBY;
    }
  }

  for (const btn of buttons) {
    if (/join now|ask to join/i.test((btn.textContent || '').trim())) {
      return CALL_STATE.LOBBY;
    }
  }

  return CALL_STATE.UNKNOWN;
}

/**
 * Extracts a human-readable meeting title from the Meet DOM or document title.
 *
 * Prefers an active-call `<h1>` near `button[aria-label="Meeting details" i]` or any
 * non-boilerplate `<h1>` (excluding `"Ready to join?"`, `"You left the meeting"`, and
 * `"Google Meet"`). Falls back to `doc.title` without its leading `"Meet - "` prefix,
 * then `meetingCode`, and finally `"Untitled Meeting"`.
 *
 * @param {(Pick<Document, 'querySelector' | 'querySelectorAll'> & { title?: string }) | null | undefined} doc - Document or DOM root to inspect.
 * @param {string | null | undefined} [meetingCode] - Parsed meeting code used as fallback.
 * @returns {string} Resolved meeting title.
 */
export function extractMeetingTitle(doc, meetingCode) {
  if (doc) {
    const detailsBtn = doc.querySelector('button[aria-label="Meeting details" i]');
    const nearbyContainers = [
      detailsBtn?.parentElement,
      detailsBtn?.parentElement?.parentElement,
    ];

    for (const container of nearbyContainers) {
      const nearbyH1 = container?.querySelector?.('h1');
      const nearbyText = (nearbyH1?.textContent || '').trim();
      if (nearbyText && !EXCLUDED_HEADING_RE.test(nearbyText)) {
        return nearbyText;
      }
    }

    for (const h1 of doc.querySelectorAll('h1')) {
      const text = (h1.textContent || '').trim();
      if (text && !EXCLUDED_HEADING_RE.test(text)) {
        return text;
      }
    }

    if (typeof doc.title === 'string') {
      const strippedTitle = doc.title.trim().replace(/^Meet\s*-\s*/i, '').trim();
      if (strippedTitle && !GENERIC_TITLE_RE.test(strippedTitle)) {
        return strippedTitle;
      }
    }
  }

  return meetingCode || 'Untitled Meeting';
}

/**
 * Checks whether live captions are currently enabled in Google Meet.
 *
 * Uses semantic button state (`aria-pressed="true"`) or the presence of the
 * live captions region. Never inspects `document.body.innerText`.
 *
 * @param {Pick<Document, 'querySelector'> | null | undefined} doc - Document or DOM root to inspect.
 * @returns {boolean} `true` if captions are enabled, otherwise `false`.
 */
export function isCaptionsEnabled(doc) {
  if (!doc) {
    return false;
  }

  return Boolean(
    doc.querySelector('button[aria-label*="Captions and translation" i][aria-pressed="true"]') ||
      doc.querySelector('[role="region"][aria-label="Captions" i]')
  );
}
