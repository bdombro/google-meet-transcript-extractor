/**
 * @fileoverview In-memory `chrome.storage.local` mock for unit tests.
 *
 * Implements Chrome's Promise-based `get`, `set`, `remove`, and `onChanged`
 * semantics along with a `snapshot()` helper to inspect raw stored state.
 */

/**
 * @typedef {Object} StorageChange
 * @property {unknown} [oldValue]
 * @property {unknown} [newValue]
 */

/**
 * @typedef {Object} MockStorageArea
 * @property {(keys?: string | string[] | Record<string, unknown> | null) => Promise<Record<string, unknown>>} get
 * @property {(items: Record<string, unknown>) => Promise<void>} set
 * @property {(keys: string | string[]) => Promise<void>} remove
 * @property {() => Record<string, unknown>} snapshot
 * @property {{
 *   addListener: (fn: (changes: Record<string, StorageChange>, areaName: string) => void) => void,
 *   removeListener: (fn: (changes: Record<string, StorageChange>, areaName: string) => void) => void,
 *   hasListener: (fn: (changes: Record<string, StorageChange>, areaName: string) => void) => boolean
 * }} onChanged
 */

/**
 * Creates an isolated in-memory `chrome.storage.local` mock.
 *
 * @param {Record<string, unknown>} [initialData={}] - Optional initial key/value store contents.
 * @returns {MockStorageArea} Mock storage area with `get`, `set`, `remove`, `snapshot`, and `onChanged`.
 */
export function createMockStorage(initialData = {}) {
  /** @type {Record<string, unknown>} */
  const store = structuredClone(initialData);
  /** @type {Set<(changes: Record<string, StorageChange>, areaName: string) => void>} */
  const listeners = new Set();

  /**
   * Notifies registered `onChanged` listeners if any keys changed.
   *
   * @param {Record<string, StorageChange>} changes
   */
  function emitChanges(changes) {
    if (Object.keys(changes).length === 0) {
      return;
    }
    for (const listener of listeners) {
      listener(structuredClone(changes), 'local');
    }
  }

  return {
    /**
     * Reads one or more keys from the mock store.
     *
     * @param {string | string[] | Record<string, unknown> | null} [keys]
     * @returns {Promise<Record<string, unknown>>}
     */
    async get(keys) {
      if (keys === null || keys === undefined) {
        return structuredClone(store);
      }
      if (typeof keys === 'string') {
        return Object.hasOwn(store, keys)
          ? { [keys]: structuredClone(store[keys]) }
          : {};
      }
      if (Array.isArray(keys)) {
        /** @type {Record<string, unknown>} */
        const result = {};
        for (const key of keys) {
          if (Object.hasOwn(store, key)) {
            result[key] = structuredClone(store[key]);
          }
        }
        return result;
      }
      /** @type {Record<string, unknown>} */
      const result = {};
      for (const [key, defaultValue] of Object.entries(keys)) {
        result[key] = Object.hasOwn(store, key)
          ? structuredClone(store[key])
          : structuredClone(defaultValue);
      }
      return result;
    },

    /**
     * Writes key/value pairs to the mock store and emits `onChanged` events.
     *
     * @param {Record<string, unknown>} items
     * @returns {Promise<void>}
     */
    async set(items) {
      /** @type {Record<string, StorageChange>} */
      const changes = {};
      for (const [key, value] of Object.entries(items)) {
        const change = /** @type {StorageChange} */ ({
          newValue: structuredClone(value),
        });
        if (Object.hasOwn(store, key)) {
          change.oldValue = structuredClone(store[key]);
        }
        store[key] = structuredClone(value);
        changes[key] = change;
      }
      emitChanges(changes);
    },

    /**
     * Removes one or more keys from the mock store and emits `onChanged` events.
     *
     * @param {string | string[]} keys
     * @returns {Promise<void>}
     */
    async remove(keys) {
      const keyList = Array.isArray(keys) ? keys : [keys];
      /** @type {Record<string, StorageChange>} */
      const changes = {};
      for (const key of keyList) {
        if (Object.hasOwn(store, key)) {
          changes[key] = { oldValue: structuredClone(store[key]) };
          delete store[key];
        }
      }
      emitChanges(changes);
    },

    /**
     * Returns a deep-cloned snapshot of the entire mock store.
     *
     * @returns {Record<string, unknown>}
     */
    snapshot() {
      return structuredClone(store);
    },

    onChanged: {
      addListener(fn) {
        listeners.add(fn);
      },
      removeListener(fn) {
        listeners.delete(fn);
      },
      hasListener(fn) {
        return listeners.has(fn);
      },
    },
  };
}
