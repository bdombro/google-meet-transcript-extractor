# Contributing

Zero build step, zero npm dependencies, and standard ES modules running on Node v26+.

## Project layout

- [manifest.json](./manifest.json) -- MV3 manifest and restricted `web_accessible_resources`
- [src/content/content.js](./src/content/content.js) -- classic-script loader that dynamically imports the ES-module runner
- [src/content/enable-captions.js](./src/content/enable-captions.js) -- captions menu click automation and popover cleanup
- [src/content/meet-session-runner.js](./src/content/meet-session-runner.js) -- call lifecycle state machine, `MutationObserver`, and debounced persistence
- [src/background/service-worker.js](./src/background/service-worker.js) -- tab tracking, badge updates, and tab-close session finalization
- [src/shared/](./src/shared) -- pure ES modules ([types.js](./src/shared/types.js), [captions-extractor.js](./src/shared/captions-extractor.js), [meet-state.js](./src/shared/meet-state.js), [yaml.js](./src/shared/yaml.js), [storage.js](./src/shared/storage.js))
- [src/popup/](./src/popup) and [src/viewer/](./src/viewer) -- extension UI pages (viewer uses Preact + HTM)
- [src/vendor/](./src/vendor) -- static vendored ES modules for Preact and HTM (zero build step, zero runtime npm dependencies)
- [scripts/preview/](./scripts/preview) -- local preview HTTP server with `externally_connectable` extension bridge and synthetic demo fallback
- [fixtures/](./fixtures) -- captured Meet DOM and console test fixtures
- [tests/](./tests) -- `node --test` unit suites and lightweight DOM/storage helpers

## Setup

1. Load the unpacked extension in Chrome or Brave:
   - Open `chrome://extensions` or `brave://extensions`
   - Enable **Developer mode**
   - Click **Load unpacked** and select this repository root
2. Run the unit tests (requires Node.js v26+, zero `npm install` needed):
   ```sh
   npm test
   # or directly:
   node --test tests/*.test.js
   ```

## Live-reload preview (`npm run preview`)

Use the local preview server when iterating on [src/viewer/](./src/viewer) or [src/shared/](./src/shared) without reloading the extension or restarting an active Google Meet session.

```sh
npm run preview
```

This starts a local server (default `http://127.0.0.1:4173/src/viewer/viewer.html`) and opens it in your default browser.

### How it works

- **UI and shared module live reload:** The server watches [src/viewer/](./src/viewer) and [src/shared/](./src/shared). Saving any file there sends a `file-changed` Server-Sent Event (`/__preview/events`) and reloads the preview page automatically (debounced by 120ms), leaving your running browser extension and active Meet tabs untouched.
- **Auto-connect to installed extension:** [manifest.json](./manifest.json) allows `http://127.0.0.1/*` and `http://localhost/*` under `externally_connectable`. On load, the injected shim probes the unpacked extension ID computed from the repository path and connects to [service-worker.js](./src/background/service-worker.js) over `chrome.runtime.sendMessage` / `chrome.runtime.connect` (no `.env` needed). Storage reads/writes go straight to `chrome.storage.local`, and `chrome.storage.onChanged` events stream live to the preview.
- **Synthetic demo fallback:** If the extension isn't installed or reachable in the browser viewing the preview, the shim automatically falls back to an in-memory demo store (`Product Team Sync`) served at `/__preview/storage`.
- **Optional overrides:** Pass `?extId=<id>` in the URL (or set `PREVIEW_EXTENSION_ID`, `PREVIEW_PORT`, or `PREVIEW_OPEN=false`) if needed.

### When you still need to reload the extension

Changes to [manifest.json](./manifest.json), [src/background/service-worker.js](./src/background/service-worker.js), [src/content/](./src/content), or [src/popup/](./src/popup) only take effect in the browser after clicking **Reload** in `chrome://extensions` / `brave://extensions` and refreshing open `meet.google.com` tabs. (After pulling the `externally_connectable` update, reload the extension once so the preview bridge is active.)

## Code conventions & maintenance

- **Zero dependencies / no build step:** Keep runtime code in `src/` and preview tooling in [scripts/preview/](./scripts/preview) dependency-free ES modules with JSDoc types.
- **Injectable globals in `src/shared/`:** Accept `storageArea`, `doc`, or clock overrides as parameters so modules run identically in Chrome and Node tests.
- **Semantic Meet selectors only:** Never match generated Meet CSS classes, `jsname`, or `jscontroller` attributes; use `role`, `aria-*`, `tagName`, and structure. If Google changes Meet's markup, save an anonymized DOM snippet under [fixtures/](./fixtures) and add a regression test in [tests/captions-extractor.test.js](./tests/captions-extractor.test.js) or [tests/meet-state.test.js](./tests/meet-state.test.js).
- **Keep repo docs in sync:**
  - Update [AGENTS.md](./AGENTS.md) when files are added, removed, or change responsibility.
  - Update [transcript.schema.json](./transcript.schema.json) and YAML tests when changing the export/import schema.
  - Record user-visible and compatibility changes under `Unreleased` in [CHANGELOG.md](./CHANGELOG.md).

## Checks before finishing

```sh
npm test
node --check <modified-js-files>
git diff --check
```
