/**
 * Provider registry for supported Google Meet participant and stream routes.
 */

import { GoogleMeetProvider } from './google-meet.js';
import { GoogleMeetStreamProvider } from './google-meet-stream.js';

export { Provider } from './provider.js';
export { GoogleMeetProvider, GoogleMeetStreamProvider };

export const googleMeetProvider = new GoogleMeetProvider();
export const googleMeetStreamProvider = new GoogleMeetStreamProvider();
export const MEETING_PROVIDERS = Object.freeze([
  googleMeetProvider,
  googleMeetStreamProvider,
]);

/**
 * Selects the provider that owns a Meet pathname.
 *
 * @param {unknown} pathname URL pathname to inspect.
 * @returns {import('./provider.js').Provider | null} Matching provider.
 */
export function getMeetingProvider(pathname) {
  return MEETING_PROVIDERS.find((provider) => provider.matches(pathname)) ?? null;
}

/**
 * Selects a provider from rendered UI when no pathname is available.
 *
 * @param {Document | null | undefined} doc DOM root to inspect.
 * @returns {import('./provider.js').Provider | null} Matching provider.
 */
export function getMeetingProviderForDocument(doc) {
  return (
    MEETING_PROVIDERS.find((provider) => provider.matchesDocument(doc)) ?? null
  );
}
