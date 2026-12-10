/**
 * @fileoverview Unit test suite for `src/content/enable-captions.js` covering
 * synthetic click dispatch, already-enabled short-circuiting, happy-path
 * caption enabling with popover closure, and missing-element/timeout failures.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  enableCaptions,
  fireSyntheticClick,
} from '../src/content/enable-captions.js';
import { getMeetingProvider } from '../src/providers/index.js';

/**
 * Creates a lightweight mock button element tracking attributes and dispatched events.
 *
 * @param {Object} [config] - Mock button configuration.
 * @param {Record<string, string>} [config.attrs] - Initial attribute map.
 * @param {string} [config.textContent] - Button text content.
 * @param {(event: Event) => void} [config.onClick] - Callback invoked on `'click'` event.
 * @returns {Object} Mock button object.
 */
function createMockButton({ attrs = {}, textContent = '', onClick } = {}) {
  const attributes = new Map(Object.entries(attrs));
  const dispatchedEvents = [];

  return {
    textContent,
    dispatchedEvents,
    getAttribute(name) {
      return attributes.has(name) ? attributes.get(name) : null;
    },
    setAttribute(name, value) {
      attributes.set(name, String(value));
    },
    dispatchEvent(event) {
      dispatchedEvents.push(event);
      if (event.type === 'click' && typeof onClick === 'function') {
        onClick(event);
      }
      return true;
    },
  };
}

/**
 * Creates an incrementing mock clock so polling timeouts resolve immediately in tests.
 *
 * @param {number} [stepMs=5] - Milliseconds advanced per `now()` call.
 * @returns {() => number} Clock function.
 */
function createMockClock(stepMs = 5) {
  let time = 0;
  return () => {
    const current = time;
    time += stepMs;
    return current;
  };
}

describe('fireSyntheticClick', () => {
  it('dispatches pointerdown, mousedown, pointerup, mouseup, and click in order', () => {
    const button = createMockButton();
    fireSyntheticClick(button);

    assert.deepEqual(
      button.dispatchedEvents.map((e) => e.type),
      ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']
    );
    for (const event of button.dispatchedEvents) {
      assert.equal(event.bubbles, true);
      assert.equal(event.cancelable, true);
    }
  });
});

describe('enableCaptions', () => {
  it('short-circuits with alreadyOn when captions are already enabled', async () => {
    let outerClicks = 0;
    const outer = createMockButton({
      attrs: {
        'aria-label': 'Captions and translation',
        'aria-pressed': 'true',
        'aria-expanded': 'false',
      },
      onClick: () => {
        outerClicks += 1;
      },
    });

    const doc = {
      querySelector(selector) {
        if (/aria-pressed="true"/.test(selector)) {
          return outer;
        }
        if (/Captions and translation/.test(selector)) {
          return outer;
        }
        return null;
      },
      querySelectorAll() {
        return [outer];
      },
    };

    const result = await enableCaptions(doc, {
      pathname: '/aaa-bbbb-ccc',
      pollMs: 1,
      settleMs: 0,
      sleep: async () => {},
    });

    assert.deepEqual(result, { ok: true, alreadyOn: true });
    assert.equal(outerClicks, 0);
  });

  it('clicks the direct captions toggle on a view-only live stream', async () => {
    let captionsOn = false;
    let toggleClicks = 0;
    const toggle = createMockButton({
      attrs: { 'aria-label': 'Turn on captions' },
      textContent: 'Turn on captions',
      onClick: () => {
        toggleClicks += 1;
        captionsOn = true;
        toggle.setAttribute('aria-label', 'Turn off captions');
      },
    });
    const doc = {
      querySelector(selector) {
        if (/Turn on captions/.test(selector)) {
          return captionsOn ? null : toggle;
        }
        if (/Turn off captions/.test(selector)) {
          return captionsOn ? toggle : null;
        }
        return null;
      },
      querySelectorAll(selector) {
        return selector === 'button' ? [toggle] : [];
      },
    };

    const provider = getMeetingProvider(
      '/stream/330344a2-b84e-4127-aef7-3b3d34449e5f',
    );
    assert.ok(provider);
    const result = await provider.enableCaptions(doc, {
      pollMs: 1,
      settleMs: 0,
      sleep: async () => {},
      now: createMockClock(1),
    });

    assert.deepEqual(result, { ok: true });
    assert.equal(toggleClicks, 1);
    assert.equal(toggle.dispatchedEvents.length, 5);
  });

  it('opens menu, clicks Turn on captions toggle, confirms enabled, and closes popover', async () => {
    let outerClicks = 0;
    let toggleClicks = 0;
    let captionsOn = false;
    let toggleRendered = false;

    const toggle = createMockButton({
      attrs: { 'aria-label': 'Turn on captions' },
      textContent: 'Turn on captions',
      onClick: () => {
        toggleClicks += 1;
        captionsOn = true;
        outer.setAttribute('aria-pressed', 'true');
      },
    });

    const outer = createMockButton({
      attrs: {
        'aria-label': 'Captions and translation',
        'aria-pressed': 'false',
        'aria-expanded': 'false',
      },
      onClick: () => {
        outerClicks += 1;
        const isExpanded = outer.getAttribute('aria-expanded') === 'true';
        outer.setAttribute('aria-expanded', isExpanded ? 'false' : 'true');
        if (!isExpanded) {
          toggleRendered = true;
        }
      },
    });

    const doc = {
      querySelector(selector) {
        if (/aria-pressed="true"/.test(selector)) {
          return captionsOn ? outer : null;
        }
        if (/role="region"/.test(selector)) {
          return null;
        }
        if (/Captions and translation/.test(selector)) {
          return outer;
        }
        if (/Turn on captions/.test(selector)) {
          return toggleRendered ? toggle : null;
        }
        return null;
      },
      querySelectorAll(selector) {
        if (selector === 'button') {
          return toggleRendered ? [outer, toggle] : [outer];
        }
        return [];
      },
    };

    const result = await enableCaptions(doc, {
      pollMs: 1,
      settleMs: 0,
      sleep: async () => {},
      now: createMockClock(1),
    });

    assert.deepEqual(result, { ok: true });
    assert.equal(outerClicks, 2);
    assert.equal(toggleClicks, 1);
    assert.equal(outer.getAttribute('aria-expanded'), 'false');
    assert.equal(outer.getAttribute('aria-pressed'), 'true');
  });

  it('returns outer_button_not_found when the outer captions button is missing', async () => {
    const doc = {
      querySelector() {
        return null;
      },
      querySelectorAll() {
        return [];
      },
    };

    const result = await enableCaptions(doc, {
      outerTimeoutMs: 10,
      pollMs: 1,
      settleMs: 0,
      sleep: async () => {},
      now: createMockClock(5),
    });

    assert.deepEqual(result, { ok: false, reason: 'outer_button_not_found' });
  });

  it('returns toggle_not_found when the Turn on captions toggle never appears', async () => {
    const outer = createMockButton({
      attrs: {
        'aria-label': 'Captions and translation',
        'aria-pressed': 'false',
        'aria-expanded': 'false',
      },
      onClick: () => {
        outer.setAttribute('aria-expanded', 'true');
      },
    });

    const doc = {
      querySelector(selector) {
        if (/aria-pressed="true"/.test(selector) || /role="region"/.test(selector)) {
          return null;
        }
        if (/Captions and translation/.test(selector)) {
          return outer;
        }
        return null;
      },
      querySelectorAll() {
        return [outer];
      },
    };

    const result = await enableCaptions(doc, {
      toggleTimeoutMs: 10,
      pollMs: 1,
      settleMs: 0,
      sleep: async () => {},
      now: createMockClock(5),
    });

    assert.deepEqual(result, { ok: false, reason: 'toggle_not_found' });
  });

  it('returns confirm_timeout when captions do not become enabled after clicking toggle', async () => {
    const toggle = createMockButton({
      textContent: 'Turn on captions',
    });

    const outer = createMockButton({
      attrs: {
        'aria-label': 'Captions and translation',
        'aria-pressed': 'false',
        'aria-expanded': 'true',
      },
    });

    const doc = {
      querySelector(selector) {
        if (/aria-pressed="true"/.test(selector) || /role="region"/.test(selector)) {
          return null;
        }
        if (/Captions and translation/.test(selector)) {
          return outer;
        }
        return null;
      },
      querySelectorAll(selector) {
        if (selector === 'button') {
          return [outer, toggle];
        }
        return [];
      },
    };

    const result = await enableCaptions(doc, {
      confirmTimeoutMs: 10,
      pollMs: 1,
      settleMs: 0,
      sleep: async () => {},
      now: createMockClock(5),
    });

    assert.deepEqual(result, { ok: false, reason: 'confirm_timeout' });
    assert.equal(toggle.dispatchedEvents.filter((e) => e.type === 'click').length, 1);
  });
});
