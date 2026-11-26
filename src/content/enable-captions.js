/**
 * @fileoverview Class-agnostic automation to enable Google Meet live captions
 * and close the captions menu popover afterward.
 *
 * All DOM lookups use semantic attributes (`aria-label`, `aria-expanded`,
 * `aria-pressed`) and `<button>` text content so the flow remains resilient
 * across Meet CSS/class obfuscation updates. Timing and event-view dependencies
 * are injectable for deterministic Node unit testing.
 */

import { isCaptionsEnabled } from '../shared/meet-state.js';

const CLICK_EVENT_TYPES = [
  'pointerdown',
  'mousedown',
  'pointerup',
  'mouseup',
  'click',
];

/**
 * Dispatches a full synthetic pointer/mouse click sequence on a DOM element.
 *
 * Google Meet `jsaction` handlers may listen for pointer or mouse down/up
 * events in addition to `click`. Uses `MouseEvent` when available and falls
 * back to `Event` when `MouseEvent` is unavailable (e.g. in Node tests),
 * omitting `view` if not provided.
 *
 * @param {EventTarget | null | undefined} el - Target element to click.
 * @param {Window | null | undefined} [view] - Window view to attach to dispatched events.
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
 * Polls a predicate until it returns a truthy value or the timeout expires.
 *
 * @template T
 * @param {() => T} fn - Predicate or lookup function to evaluate.
 * @param {number} timeoutMs - Maximum time to wait in milliseconds.
 * @param {number} pollMs - Delay between poll attempts in milliseconds.
 * @param {(ms: number) => Promise<void>} sleep - Async delay function.
 * @param {() => number} now - Clock function returning current time in milliseconds.
 * @returns {Promise<T | null>} First truthy value returned by `fn`, or `null` on timeout.
 */
async function waitFor(fn, timeoutMs, pollMs, sleep, now) {
  const start = now();
  while (true) {
    const value = fn();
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
 * Finds the "Turn on captions" toggle inside the opened Meet captions popover.
 *
 * @param {Pick<Document, 'querySelector' | 'querySelectorAll'>} doc - Document or DOM root to search.
 * @returns {Element | null} Matching toggle element, or `null` if not yet rendered.
 */
function findTurnOnToggle(doc) {
  const byAria = doc.querySelector('[aria-label="Turn on captions" i]');
  if (byAria) {
    return byAria;
  }

  const buttons = doc.querySelectorAll('button');
  for (const btn of buttons) {
    const text = (btn.textContent ?? btn.innerText ?? '').trim();
    if (/turn on captions/i.test(text)) {
      return btn;
    }
  }

  return null;
}

/**
 * Automatically enables live captions in an active Google Meet call and closes
 * the captions menu popover if it remains expanded.
 *
 * @param {Pick<Document, 'querySelector' | 'querySelectorAll'>} [doc] - Document or DOM root to operate on (defaults to global `document`).
 * @param {Object} [options] - Optional timing and environment overrides.
 * @param {number} [options.outerTimeoutMs=5000] - Max wait for the outer "Captions and translation" button.
 * @param {number} [options.toggleTimeoutMs=5000] - Max wait for the "Turn on captions" toggle after opening the menu.
 * @param {number} [options.confirmTimeoutMs=15000] - Max wait for captions to report as enabled after clicking the toggle.
 * @param {number} [options.pollMs=50] - Polling interval in milliseconds.
 * @param {number} [options.settleMs=150] - Delay after the toggle renders before clicking it.
 * @param {(ms: number) => Promise<void>} [options.sleep] - Async sleep implementation.
 * @param {() => number} [options.now] - Monotonic/wall clock returning milliseconds.
 * @param {Window | null} [options.view] - Window reference passed to synthetic mouse events.
 * @returns {Promise<{ ok: boolean, alreadyOn?: boolean, reason?: string }>} Result describing whether captions are enabled or why automation failed.
 */
export async function enableCaptions(
  doc = typeof document !== 'undefined' ? document : undefined,
  options = {}
) {
  const {
    outerTimeoutMs = 5000,
    toggleTimeoutMs = 5000,
    confirmTimeoutMs = 15000,
    pollMs = 50,
    settleMs = 150,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now = () => Date.now(),
    view = typeof window !== 'undefined' ? window : null,
  } = options;

  if (isCaptionsEnabled(doc)) {
    return { ok: true, alreadyOn: true };
  }

  if (!doc) {
    return { ok: false, reason: 'outer_button_not_found' };
  }

  const outer = await waitFor(
    () => doc.querySelector('button[aria-label*="Captions and translation" i]'),
    outerTimeoutMs,
    pollMs,
    sleep,
    now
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
    now
  );
  if (!toggle) {
    return { ok: false, reason: 'toggle_not_found' };
  }

  if (settleMs > 0) {
    await sleep(settleMs);
  }

  fireSyntheticClick(toggle, view);

  const confirmed = await waitFor(
    () => isCaptionsEnabled(doc),
    confirmTimeoutMs,
    pollMs,
    sleep,
    now
  );
  if (!confirmed) {
    return { ok: false, reason: 'confirm_timeout' };
  }

  if (outer.getAttribute('aria-expanded') === 'true') {
    fireSyntheticClick(outer, view);
  }

  return { ok: true };
}
