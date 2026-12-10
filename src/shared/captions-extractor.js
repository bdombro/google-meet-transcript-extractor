/**
 * @fileoverview Class-agnostic Google Meet caption DOM extractor and incremental
 * WeakMap-backed tracker.
 *
 * Parses Meet's live captions region strictly via semantic attributes (`role`,
 * `aria-label`) and structural element hierarchy, with zero dependency on
 * obfuscated/hashed CSS classes or `jsname`/`jscontroller` attributes.
 * Accepts DOM elements as inputs without referencing browser-only globals so it
 * runs identically in Chrome content scripts and Node.js unit tests.
 */

/**
 * @typedef {Object} ExtractedCaptionBlock
 * @property {string} speaker
 * @property {string} text
 * @property {string|null} avatarUrl
 */

/**
 * @typedef {Object} CaptionEntry
 * @property {string} id
 * @property {string} speaker
 * @property {string} text
 * @property {string|null} avatarUrl
 * @property {string} timestamp
 * @property {string} updatedAt
 */

/**
 * @typedef {Object} CaptionSyncResult
 * @property {CaptionEntry[]} entries
 * @property {boolean} changed
 */

/**
 * @typedef {Object} CaptionTrackerOptions
 * @property {() => string} [now] Clock function returning an ISO-8601 timestamp.
 * @property {string} [idPrefix] Prefix used when generating sequential entry IDs.
 */

/**
 * Checks whether an element is the Google Meet Captions region.
 *
 * @param {Element|null|undefined} el Candidate DOM element.
 * @returns {boolean} True when `el` has `role="region"` and `aria-label="Captions"` (case-insensitive).
 */
function isCaptionsRegion(el) {
  if (!el || typeof el.getAttribute !== 'function') {
    return false;
  }
  const role = (el.getAttribute('role') || '').trim().toLowerCase();
  const label = (el.getAttribute('aria-label') || '').trim().toLowerCase();
  return role === 'region' && label === 'captions';
}

/**
 * Checks whether an element is explicitly hidden via attributes or inline style.
 *
 * @param {Element} el Candidate DOM element.
 * @returns {boolean} True if the element is hidden.
 */
function isHiddenElement(el) {
  if (typeof el.hasAttribute === 'function' && el.hasAttribute('hidden')) {
    return true;
  }
  if (typeof el.getAttribute !== 'function') {
    return false;
  }
  if ((el.getAttribute('aria-hidden') || '').trim().toLowerCase() === 'true') {
    return true;
  }
  const style = el.getAttribute('style') || '';
  return /display\s*:\s*none/i.test(style);
}

/**
 * Finds the Google Meet captions region (`[role="region"][aria-label="Captions" i]`)
 * within the provided root element or document.
 *
 * @param {Document|Element|null|undefined} root Root document or container element to search.
 * @returns {Element|null} The captions region element, or `null` if not found.
 */
export function findCaptionsRegion(root) {
  if (!root) {
    return null;
  }
  if (isCaptionsRegion(/** @type {Element} */ (root))) {
    return /** @type {Element} */ (root);
  }
  if (typeof root.querySelectorAll === 'function') {
    const regions = root.querySelectorAll('[role="region"]');
    for (const region of regions) {
      if (isCaptionsRegion(region)) {
        return region;
      }
    }
  }
  return null;
}

/**
 * Extracts speaker name, utterance text, and optional avatar URL from a single
 * direct-child caption block `<div>` inside the captions region.
 *
 * Expected structure:
 * - First child `<div>`: contains `<span>` with speaker name and optional `<img>` avatar.
 * - Second child `<div>`: contains utterance text.
 *
 * Ignores UI controls (`<button>`), hidden elements, or blocks with empty speaker/text.
 *
 * @param {Element|null|undefined} blockEl Direct child element of the captions region.
 * @returns {ExtractedCaptionBlock|null} Extracted caption data, or `null` if not a valid caption block.
 */
export function extractCaptionBlock(blockEl) {
  if (!blockEl || typeof blockEl.tagName !== 'string') {
    return null;
  }
  if (blockEl.tagName.toUpperCase() !== 'DIV') {
    return null;
  }
  if (isHiddenElement(blockEl)) {
    return null;
  }
  if (typeof blockEl.querySelector === 'function' && blockEl.querySelector('button')) {
    return null;
  }

  const childDivs = [];
  const children = blockEl.children || [];
  for (const child of children) {
    if (child && typeof child.tagName === 'string' && child.tagName.toUpperCase() === 'DIV') {
      childDivs.push(child);
    }
  }
  if (childDivs.length < 2) {
    return null;
  }

  const headerDiv = childDivs[0];
  const textDiv = childDivs[1];

  if (isHiddenElement(headerDiv) || isHiddenElement(textDiv)) {
    return null;
  }

  const speakerEl = typeof headerDiv.querySelector === 'function' ? headerDiv.querySelector('span') : null;
  const speaker = speakerEl && typeof speakerEl.textContent === 'string'
    ? speakerEl.textContent.trim()
    : '';
  if (!speaker) {
    return null;
  }

  const text = typeof textDiv.textContent === 'string' ? textDiv.textContent.trim() : '';
  if (!text) {
    return null;
  }

  const imgEl = typeof headerDiv.querySelector === 'function' ? headerDiv.querySelector('img') : null;
  const rawSrc = imgEl && typeof imgEl.getAttribute === 'function' ? imgEl.getAttribute('src') : null;
  const avatarUrl = rawSrc && rawSrc.trim() ? rawSrc.trim() : null;

  return { speaker, text, avatarUrl };
}

/**
 * Extracts all valid caption blocks from a Google Meet captions region element.
 *
 * @param {Element|null|undefined} regionEl The captions region element (`[role="region"][aria-label="Captions" i]`).
 * @returns {ExtractedCaptionBlock[]} Ordered list of extracted caption blocks.
 */
export function extractAllCaptions(regionEl) {
  if (!regionEl || !regionEl.children) {
    return [];
  }
  const results = [];
  for (const child of regionEl.children) {
    const extracted = extractCaptionBlock(child);
    if (extracted) {
      results.push(extracted);
    }
  }
  return results;
}

/**
 * Tracks live Google Meet caption DOM elements incrementally using a `WeakMap`
 * so in-place word-by-word updates modify existing entries and DOM-pruned
 * historical entries are preserved.
 */
export class CaptionTracker {
  /**
   * Creates a new `CaptionTracker`.
   *
   * @param {CaptionTrackerOptions} [options] Optional configuration.
   */
  constructor(options = {}) {
    this._now = typeof options.now === 'function' ? options.now : () => new Date().toISOString();
    this._idPrefix = typeof options.idPrefix === 'string' && options.idPrefix.length > 0
      ? options.idPrefix
      : 'cap';
    /** @type {WeakMap<Element, string>} */
    this._elementIds = new WeakMap();
    /** @type {CaptionEntry[]} */
    this._entries = [];
    /** @type {Map<string, CaptionEntry>} */
    this._entriesById = new Map();
    /** @type {string[]} */
    this._restoredUnboundIds = [];
    this._nextSeq = 1;
  }

  /**
   * Synchronizes tracked entries with the current children of `regionEl`.
   *
   * - Existing DOM elements whose `speaker`, `text`, or `avatarUrl` changed are
   *   updated in place with a refreshed `updatedAt` timestamp.
   * - New DOM elements are assigned a stable ID and appended with `timestamp` and `updatedAt`.
   * - Entries whose DOM elements were removed/pruned by Meet remain in memory.
   *
   * @param {Element|null|undefined} regionEl The captions region element.
   * @returns {CaptionSyncResult} Snapshot of all tracked entries and whether anything changed.
   */
  sync(regionEl) {
    if (!regionEl || !regionEl.children) {
      return { entries: this.getEntries(), changed: false };
    }

    let changed = false;

    for (const child of regionEl.children) {
      const extracted = extractCaptionBlock(child);
      if (!extracted) {
        continue;
      }

      const existingId = this._elementIds.get(child);
      const existingEntry = existingId ? this._entriesById.get(existingId) : undefined;

      if (existingEntry) {
        if (
          existingEntry.speaker !== extracted.speaker ||
          existingEntry.text !== extracted.text ||
          existingEntry.avatarUrl !== extracted.avatarUrl
        ) {
          existingEntry.speaker = extracted.speaker;
          existingEntry.text = extracted.text;
          existingEntry.avatarUrl = extracted.avatarUrl;
          existingEntry.updatedAt = this._now();
          changed = true;
        }
      } else {
        const restoredId = this._findRestoredEntryId(extracted);
        if (restoredId) {
          const restoredEntry = this._entriesById.get(restoredId);
          this._elementIds.set(child, restoredId);
          this._restoredUnboundIds = this._restoredUnboundIds.filter((id) => id !== restoredId);
          if (
            restoredEntry &&
            (
              restoredEntry.speaker !== extracted.speaker ||
              restoredEntry.text !== extracted.text ||
              restoredEntry.avatarUrl !== extracted.avatarUrl
            )
          ) {
            restoredEntry.speaker = extracted.speaker;
            restoredEntry.text = extracted.text;
            restoredEntry.avatarUrl = extracted.avatarUrl;
            restoredEntry.updatedAt = this._now();
            changed = true;
          }
        } else {
          const id = `${this._idPrefix}_${this._nextSeq++}`;
          const ts = this._now();
          /** @type {CaptionEntry} */
          const entry = {
            id,
            speaker: extracted.speaker,
            text: extracted.text,
            avatarUrl: extracted.avatarUrl,
            timestamp: ts,
            updatedAt: ts,
          };
          this._elementIds.set(child, id);
          this._entries.push(entry);
          this._entriesById.set(id, entry);
          changed = true;
        }
      }
    }

    return { entries: this.getEntries(), changed };
  }

  /**
   * Returns a shallow-copied snapshot of all captured caption entries.
   *
   * @returns {CaptionEntry[]} Captured caption entries in chronological order.
   */
  getEntries() {
    return this._entries.map((entry) => ({ ...entry }));
  }

  /**
   * Restores previously persisted entries so a newly injected runner can resume
   * tracking the same meeting without duplicating caption blocks still in the DOM.
   *
   * @param {CaptionEntry[]} entries Existing persisted caption entries.
   * @returns {void}
   */
  restore(entries) {
    this.reset();
    for (const source of Array.isArray(entries) ? entries : []) {
      if (!source?.id || !source.speaker || !source.text) {
        continue;
      }
      const entry = { ...source };
      this._entries.push(entry);
      this._entriesById.set(entry.id, entry);
      this._restoredUnboundIds.push(entry.id);
      const sequence = Number.parseInt(entry.id.match(/_(\d+)$/)?.[1] ?? '', 10);
      if (Number.isFinite(sequence)) {
        this._nextSeq = Math.max(this._nextSeq, sequence + 1);
      }
    }
  }

  /**
   * Finds the newest restored caption block that corresponds to the same DOM
   * utterance, including an utterance that gained words since it was persisted.
   *
   * @param {ExtractedCaptionBlock} extracted Caption data from the DOM.
   * @returns {string|null} Restored entry ID, or `null` when this is a new caption.
   */
  _findRestoredEntryId(extracted) {
    for (let index = this._restoredUnboundIds.length - 1; index >= 0; index -= 1) {
      const id = this._restoredUnboundIds[index];
      const entry = this._entriesById.get(id);
      if (
        entry &&
        entry.speaker === extracted.speaker &&
        entry.avatarUrl === extracted.avatarUrl &&
        (
          entry.text === extracted.text ||
          extracted.text.startsWith(entry.text)
        )
      ) {
        return id;
      }
    }
    return null;
  }

  /**
   * Clears all tracked entries and resets the internal `WeakMap` and ID counter.
   *
   * @returns {void}
   */
  reset() {
    this._elementIds = new WeakMap();
    this._entries = [];
    this._entriesById.clear();
    this._restoredUnboundIds = [];
    this._nextSeq = 1;
  }
}

/**
 * Factory function creating a new {@link CaptionTracker} instance.
 *
 * @param {CaptionTrackerOptions} [options] Optional tracker configuration.
 * @returns {CaptionTracker} A new caption tracker instance.
 */
export function createCaptionTracker(options = {}) {
  return new CaptionTracker(options);
}
