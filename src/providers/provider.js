/**
 * Shared provider contract and class-agnostic caption automation helpers.
 */

import {
  extractAllCaptions,
  findCaptionsRegion,
} from '../shared/captions-extractor.js';
import { CALL_STATE } from '../shared/types.js';

const CLICK_EVENT_TYPES = [
  'pointerdown',
  'mousedown',
  'pointerup',
  'mouseup',
  'click',
];
const EXCLUDED_HEADING_RE =
  /^(?:ready to join\??|you left the meeting\.?|google meet)$/i;
const GENERIC_TITLE_RE = /^(?:google meet|meet(?: live stream)?)$/i;

/**
 * @typedef {Object} CaptionEnableOptions
 * @property {number} [outerTimeoutMs=5000] Maximum wait for the primary captions control.
 * @property {number} [toggleTimeoutMs=5000] Maximum wait for a secondary captions toggle.
 * @property {number} [confirmTimeoutMs=15000] Maximum wait for captions to become enabled.
 * @property {number} [pollMs=50] Polling interval in milliseconds.
 * @property {number} [settleMs=150] Delay before clicking a newly rendered toggle.
 * @property {(ms: number) => Promise<void>} [sleep] Async delay implementation.
 * @property {() => number} [now] Clock returning current time in milliseconds.
 * @property {Window | null} [view] Window reference for synthetic mouse events.
 * @property {string} [pathname] Route used when selecting a provider.
 */

/**
 * Normalizes a Meet pathname before provider-specific route matching.
 *
 * @param {unknown} pathname URL pathname that may include query/hash data.
 * @returns {string} Path without edge slashes, query string, or hash.
 */
export function normalizeMeetingPath(pathname) {
  if (typeof pathname !== 'string') {
    return '';
  }
  return pathname.split(/[?#]/, 1)[0].replace(/^\/+|\/+$/g, '');
}

/**
 * Dispatches the pointer and mouse event sequence Meet controls expect.
 *
 * @param {EventTarget | null | undefined} el Target element to click.
 * @param {Window | null | undefined} [view] Window attached to mouse events.
 * @returns {void}
 */
export function fireSyntheticClick(el, view) {
  if (!el || typeof el.dispatchEvent !== 'function') {
    return;
  }

  const eventInit = view
    ? { bubbles: true, cancelable: true, view }
    : { bubbles: true, cancelable: true };
  const EventCtor = typeof MouseEvent === 'function' ? MouseEvent : Event;

  for (const type of CLICK_EVENT_TYPES) {
    el.dispatchEvent(new EventCtor(type, eventInit));
  }
}

/**
 * Polls a lookup until it returns a value or the timeout expires.
 *
 * @template T
 * @param {() => T} lookup Lookup function to evaluate.
 * @param {number} timeoutMs Maximum wait in milliseconds.
 * @param {number} pollMs Polling interval in milliseconds.
 * @param {(ms: number) => Promise<void>} sleep Async delay function.
 * @param {() => number} now Clock returning current time in milliseconds.
 * @returns {Promise<T | null>} First truthy lookup value, otherwise `null`.
 */
export async function waitFor(lookup, timeoutMs, pollMs, sleep, now) {
  const start = now();
  while (true) {
    const value = lookup();
    if (value) {
      return value;
    }
    if (now() - start >= timeoutMs) {
      return null;
    }
    await sleep(pollMs);
  }
}

/**
 * Finds the captions-on control in either a direct toolbar or open menu.
 *
 * @param {Pick<Document, 'querySelector' | 'querySelectorAll'>} doc DOM root to inspect.
 * @returns {Element | null} Captions-on control, if rendered.
 */
export function findTurnOnToggle(doc) {
  const byAria = doc.querySelector('[aria-label="Turn on captions" i]');
  if (byAria) {
    return byAria;
  }

  const buttons = doc.querySelectorAll('button');
  for (const button of buttons) {
    const text = (button.textContent ?? button.innerText ?? '').trim();
    if (/turn on captions/i.test(text)) {
      return button;
    }
  }

  return null;
}

/**
 * Resolves caption automation defaults shared by all providers.
 *
 * @param {CaptionEnableOptions} [options] Caller overrides.
 * @returns {Required<Omit<CaptionEnableOptions, 'pathname'>> & { pathname?: string }} Resolved options.
 */
export function resolveCaptionEnableOptions(options = {}) {
  return {
    outerTimeoutMs: options.outerTimeoutMs ?? 5000,
    toggleTimeoutMs: options.toggleTimeoutMs ?? 5000,
    confirmTimeoutMs: options.confirmTimeoutMs ?? 15000,
    pollMs: options.pollMs ?? 50,
    settleMs: options.settleMs ?? 150,
    sleep:
      options.sleep ??
      ((ms) => new Promise((resolve) => setTimeout(resolve, ms))),
    now: options.now ?? (() => Date.now()),
    view: options.view ?? (typeof window !== 'undefined' ? window : null),
    pathname: options.pathname,
  };
}

/**
 * Base contract for meeting transcript providers.
 */
export class Provider {
  /**
   * @param {unknown} pathname URL pathname to inspect.
   * @returns {boolean} Whether this provider owns the route.
   */
  matches(pathname) {
    return false;
  }

  /**
   * @param {unknown} pathname URL pathname to inspect.
   * @returns {string|null} Stable session identifier, if supported.
   */
  parseMeetingId(pathname) {
    return null;
  }

  /**
   * @param {Document | null | undefined} doc DOM root to inspect.
   * @returns {boolean} Whether the current DOM identifies this provider.
   */
  matchesDocument(doc) {
    return false;
  }

  /**
   * @param {Document | null | undefined} doc DOM root to inspect.
   * @returns {'in_call' | 'ended' | 'lobby' | 'unknown'} Current call state.
   */
  detectCallState(doc) {
    return CALL_STATE.UNKNOWN;
  }

  /**
   * Extracts a display title shared by regular calls and live streams.
   *
   * @param {(Pick<Document, 'querySelector' | 'querySelectorAll'> & { title?: string }) | null | undefined} doc DOM root to inspect.
   * @param {string | null | undefined} meetingId Route identifier used as fallback.
   * @param {string | null | undefined} [joinedAt] Session join timestamp for provider fallback titles.
   * @returns {string} Resolved meeting title.
   */
  extractMeetingTitle(doc, meetingId, joinedAt) {
    if (doc) {
      const detailsButton = doc.querySelector(
        'button[aria-label="Meeting details" i]',
      );
      const nearbyContainers = [
        detailsButton?.parentElement,
        detailsButton?.parentElement?.parentElement,
      ];

      for (const container of nearbyContainers) {
        const nearbyText = (
          container?.querySelector?.('h1')?.textContent || ''
        ).trim();
        if (nearbyText && !EXCLUDED_HEADING_RE.test(nearbyText)) {
          return nearbyText;
        }
      }

      for (const heading of doc.querySelectorAll('h1')) {
        const text = (heading.textContent || '').trim();
        if (text && !EXCLUDED_HEADING_RE.test(text)) {
          return text;
        }
      }

      if (typeof doc.title === 'string') {
        const strippedTitle = doc.title
          .trim()
          .replace(/^Meet(?:\s+Live\s+Stream)?\s*-\s*/i, '')
          .trim();
        if (strippedTitle && !GENERIC_TITLE_RE.test(strippedTitle)) {
          return strippedTitle;
        }
      }
    }

    return meetingId || 'Untitled Meeting';
  }

  /**
   * Finds the shared Meet captions region.
   *
   * @param {Document | Element | null | undefined} doc DOM root to inspect.
   * @returns {Element|null} Caption region, if visible.
   */
  findCaptionsRegion(doc) {
    return findCaptionsRegion(doc);
  }

  /**
   * Reads the currently rendered caption blocks.
   *
   * @param {Document | Element | null | undefined} doc DOM root to inspect.
   * @returns {Array<{ speaker: string, text: string, avatarUrl: string|null }>} Rendered captions.
   */
  readCaptions(doc) {
    return extractAllCaptions(this.findCaptionsRegion(doc));
  }

  /**
   * Checks shared caption-region state. Concrete providers add control state.
   *
   * @param {Document | null | undefined} doc DOM root to inspect.
   * @returns {boolean} Whether captions are currently visible.
   */
  isCaptionsEnabled(doc) {
    return Boolean(this.findCaptionsRegion(doc));
  }

  /**
   * Enables captions for the provider-specific UI.
   *
   * @param {Document | null | undefined} doc DOM root to operate on.
   * @param {CaptionEnableOptions} [options] Automation options.
   * @returns {Promise<{ ok: boolean, alreadyOn?: boolean, reason?: string }>}
   */
  async enableCaptions(doc, options = {}) {
    throw new Error(`${this.constructor.name} must implement enableCaptions`);
  }
}
