/**
 * Hides Google Meet's caption overlay while leaving its DOM active for capture.
 * Adds an extension-owned footer button so Meet's native captions control keeps
 * its normal behavior.
 */

const CAPTIONS_BUTTON_SELECTOR =
  'button[aria-label*="Captions and translation" i]';
const ROOT_HIDDEN_ATTRIBUTE = 'data-meet-transcript-captions-hidden';
const WRAPPER_HIDDEN_ATTRIBUTE = 'data-meet-transcript-caption-wrapper-hidden';
const STAGE_BOTTOM_PROPERTY = '--meet-transcript-caption-stage-bottom';
const CORNER_BOTTOM_PROPERTY = '--meet-transcript-caption-corner-bottom';
const TOGGLE_BUTTON_CLASS = 'meet-transcript-caption-visibility-button';

let nextOwnerId = 1;

/**
 * @typedef {Object} CaptionVisibilityController
 * @property {(region: Element|null|undefined) => void} sync Reapplies the visual state to the current caption wrapper.
 * @property {() => void} reset Restores the default hidden state for a new meeting.
 * @property {() => void} stop Removes listeners and restores Meet's normal styles.
 * @property {() => boolean} isHidden Returns whether the current meeting captions are visually hidden.
 */

/**
 * Finds the Meet-managed bottom overlay wrapper that owns the captions region.
 *
 * @param {Element|null|undefined} region Captions region.
 * @returns {Element|null} Layout wrapper, or `null` when Meet's structure is unavailable.
 */
function findCaptionWrapper(region) {
  let current = region?.parentElement ?? null;
  while (current) {
    if (
      current.getAttribute?.('data-side') === '3' &&
      current.getAttribute?.('data-priority') === '999'
    ) {
      return current;
    }
    current = current.parentElement ?? null;
  }
  return null;
}

/**
 * Reads the wrapper's bottom offset from inline or computed styles.
 *
 * @param {Element} wrapper Caption layout wrapper.
 * @param {Window & typeof globalThis} [win] Window-like object.
 * @returns {number|null} Bottom offset in pixels.
 */
function readBottomOffset(wrapper, win) {
  const inline = Number.parseFloat(wrapper.style?.bottom ?? '');
  if (Number.isFinite(inline)) {
    return inline;
  }
  const computed = win?.getComputedStyle?.(wrapper)?.bottom;
  const value = Number.parseFloat(computed ?? '');
  return Number.isFinite(value) ? value : null;
}

/**
 * Creates a controller that visually hides Meet captions without removing the
 * live caption DOM.
 *
 * @param {{ doc?: Document, win?: Window & typeof globalThis }} [deps]
 * @returns {CaptionVisibilityController}
 */
export function createCaptionVisibilityController(deps = {}) {
  const doc = deps.doc ?? (typeof document !== 'undefined' ? document : undefined);
  const win = deps.win ?? (typeof window !== 'undefined' ? window : undefined);
  const root = doc.documentElement;
  const owner = `caption-visibility-${nextOwnerId++}`;
  let hidden = true;
  /** @type {Element|null} */
  let wrapper = null;
  /** @type {HTMLElement|null} */
  let toggleButton = null;
  /** @type {HTMLElement|null} */
  let toggleMount = null;

  function clearWrapper(target) {
    if (target?.getAttribute?.(WRAPPER_HIDDEN_ATTRIBUTE) === owner) {
      target.removeAttribute(WRAPPER_HIDDEN_ATTRIBUTE);
    }
  }

  function apply() {
    if (!root) {
      return;
    }
    updateToggleButton();
    clearWrapper(wrapper);
    if (!wrapper || !hidden) {
      if (root.getAttribute(ROOT_HIDDEN_ATTRIBUTE) === owner) {
        root.removeAttribute(ROOT_HIDDEN_ATTRIBUTE);
      }
      return;
    }

    const bottom = readBottomOffset(wrapper, win);
    if (bottom === null) {
      return;
    }
    root.style?.setProperty?.(STAGE_BOTTOM_PROPERTY, `${bottom + 8}px`);
    root.style?.setProperty?.(CORNER_BOTTOM_PROPERTY, `${bottom}px`);
    wrapper.setAttribute?.(WRAPPER_HIDDEN_ATTRIBUTE, owner);
    root.setAttribute(ROOT_HIDDEN_ATTRIBUTE, owner);
  }

  function updateToggleButton() {
    if (!toggleButton) {
      return;
    }
    const pressed = String(hidden);
    const label = hidden ? 'Show captions' : 'Hide captions';
    if (toggleButton.getAttribute('aria-pressed') !== pressed) {
      toggleButton.setAttribute('aria-pressed', pressed);
    }
    if (toggleButton.getAttribute('aria-label') !== label) {
      toggleButton.setAttribute('aria-label', label);
    }
    if (toggleButton.title !== label) {
      toggleButton.title = label;
    }
  }

  function onToggleClick(event) {
    event.preventDefault();
    event.stopPropagation();
    hidden = !hidden;
    apply();
  }

  function ensureToggleButton() {
    const nativeButton = doc?.querySelector?.(CAPTIONS_BUTTON_SELECTOR);
    const nativeMount = nativeButton?.parentElement;
    const controls = nativeMount?.parentElement;
    if (!nativeButton || !nativeMount || !controls || !doc?.createElement) {
      return;
    }
    if (toggleMount?.isConnected && toggleMount.parentElement === controls) {
      updateToggleButton();
      return;
    }

    toggleMount?.remove?.();
    toggleMount = doc.createElement('span');
    toggleMount.className = 'meet-transcript-caption-visibility-mount';
    toggleButton = doc.createElement('button');
    toggleButton.type = 'button';
    toggleButton.className = TOGGLE_BUTTON_CLASS;
    toggleButton.setAttribute('role', 'button');
    const label = doc.createElement('span');
    label.textContent = 'captions';
    const caret = doc.createElement('span');
    caret.className = 'meet-transcript-caption-visibility-caret';
    caret.setAttribute('aria-hidden', 'true');
    toggleButton.appendChild(label);
    toggleButton.appendChild(caret);
    toggleButton.addEventListener('click', onToggleClick);
    toggleMount.appendChild(toggleButton);
    controls.insertBefore(toggleMount, nativeMount.nextSibling);
    updateToggleButton();
  }

  /**
   * @param {Element|null|undefined} region
   * @returns {void}
   */
  function sync(region) {
    const nextWrapper = findCaptionWrapper(region);
    if (nextWrapper !== wrapper) {
      clearWrapper(wrapper);
      wrapper = nextWrapper;
    }
    apply();
    if (wrapper) {
      ensureToggleButton();
    } else {
      toggleMount?.remove?.();
      toggleMount = null;
      toggleButton = null;
    }
  }
  apply();

  return {
    sync,
    reset() {
      hidden = true;
      apply();
    },
    stop() {
      clearWrapper(wrapper);
      toggleButton?.removeEventListener?.('click', onToggleClick);
      toggleMount?.remove?.();
      toggleButton = null;
      toggleMount = null;
      if (root?.getAttribute(ROOT_HIDDEN_ATTRIBUTE) === owner) {
        root.removeAttribute(ROOT_HIDDEN_ATTRIBUTE);
      }
    },
    isHidden() {
      return hidden;
    },
  };
}
