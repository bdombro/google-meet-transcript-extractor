/**
 * Compatibility facade for provider-backed caption automation.
 */

import {
  getMeetingProvider,
  getMeetingProviderForDocument,
  googleMeetProvider,
} from '../providers/index.js';

export { fireSyntheticClick } from '../providers/provider.js';

/**
 * Enables captions through the provider selected by route or rendered controls.
 *
 * @param {Pick<Document, 'querySelector' | 'querySelectorAll'>} [doc] DOM root to operate on.
 * @param {import('../providers/provider.js').CaptionEnableOptions} [options] Automation options.
 * @returns {Promise<{ ok: boolean, alreadyOn?: boolean, reason?: string }>}
 */
export async function enableCaptions(
  doc = typeof document !== 'undefined' ? document : undefined,
  options = {},
) {
  const provider =
    getMeetingProvider(options.pathname) ??
    getMeetingProviderForDocument(doc) ??
    googleMeetProvider;
  return provider.enableCaptions(doc, options);
}
