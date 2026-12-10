/**
 * @fileoverview MV3 classic-script content bootstrapper for Google Meet.
 *
 * Chrome Manifest V3 content scripts execute as classic scripts by default and
 * cannot use top-level static `import` or `export` statements. This loader
 * dynamically imports the ES-module session runner (`meet-session-runner.js`)
 * via `chrome.runtime.getURL` so the content layer can share standard ES modules
 * with the background service worker, popup, and viewer without a build step.
 */

/**
 * Bootstraps the Google Meet transcript session runner inside an async IIFE.
 *
 * Dynamically imports `src/content/meet-session-runner.js`, invokes
 * `startMeetSessionRunner()` if exported (falling back to module auto-start),
 * and catches any load or context-invalidation errors (for example, if the
 * Meet tab is closed or reloaded mid-import) without throwing unhandled errors.
 *
 * @returns {Promise<void>} Resolves once bootstrap completes or fails safely.
 */
(async function bootstrapMeetTranscriptExtractor() {
  const stateKey = '__meetTranscriptExtractorBootstrap';
  const currentState = globalThis[stateKey];
  if (currentState?.pending) {
    return;
  }
  await currentState?.stop?.();

  const state = { pending: true, stop: null };
  globalThis[stateKey] = state;
  try {
    if (typeof chrome === 'undefined' || !chrome.runtime?.getURL) {
      return;
    }

    const runnerUrl = chrome.runtime.getURL('src/content/meet-session-runner.js');
    const runner = await import(runnerUrl);

    if (typeof runner?.startMeetSessionRunner === 'function') {
      state.stop = runner.startMeetSessionRunner();
    }
  } catch (error) {
    console.error('[meet-transcript] Failed to load Meet session runner:', error);
  } finally {
    state.pending = false;
  }
})();
