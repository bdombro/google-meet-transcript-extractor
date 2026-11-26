# Contributing

Zero build step, zero npm dependencies, and standard ES modules running on Node v26+.

## Project layout

- [manifest.json](./manifest.json) -- MV3 manifest and restricted `web_accessible_resources`
- [src/content/content.js](./src/content/content.js) -- classic-script loader that dynamically imports the ES-module runner
- [src/content/enable-captions.js](./src/content/enable-captions.js) -- captions menu click automation and popover cleanup
- [src/content/meet-session-runner.js](./src/content/meet-session-runner.js) -- call lifecycle state machine, `MutationObserver`, and debounced persistence
- [src/background/service-worker.js](./src/background/service-worker.js) -- tab tracking, badge updates, and tab-close session finalization
- [src/shared/](./src/shared) -- pure ES modules ([types.js](./src/shared/types.js), [captions-extractor.js](./src/shared/captions-extractor.js), [meet-state.js](./src/shared/meet-state.js), [yaml.js](./src/shared/yaml.js), [storage.js](./src/shared/storage.js))
- [src/popup/](./src/popup) and [src/viewer/](./src/viewer) -- extension UI pages
- [scripts/preview/](./scripts/preview) -- local preview HTTP server, `.env` browser config, and read-only LevelDB reader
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

### How live reload works

- **UI and shared module changes:** The server watches [src/viewer/](./src/viewer) and [src/shared/](./src/shared). Saving any file there sends a `file-changed` Server-Sent Event (`/__preview/events`) and reloads the preview page automatically (debounced by 120ms), leaving your running browser extension and active Meet tabs untouched.
- **Live transcript updates:** In browser storage mode, the server watches and polls (`1200ms`) the extension's LevelDB directory and sends `storage-changed` SSE events to the injected `chrome.storage.local` shim, updating the transcript in place without reloading the page.

### Choosing a data source

By default (with no `.env` config), `npm run preview` loads synthetic demo data (`Product Team Sync`).

To stream live transcripts from your local browser's `chrome.storage.local`, copy [.env.example](./.env.example) to `.env` (gitignored) and set `PREVIEW_BROWSER`:

```dotenv
PREVIEW_BROWSER=brave
# PREVIEW_PROFILE=Default
# PREVIEW_EXTENSION_ID=
# PREVIEW_STORAGE_PATH=
# PREVIEW_PORT=4173
# PREVIEW_OPEN=true
```

Supported options:

- `PREVIEW_BROWSER` — `brave`, `brave-beta`, `chrome`, `chrome-beta`, `chrome-canary`, `chrome-dev`, `chromium`, or a custom browser User Data path. Leave unset for demo data.
- `PREVIEW_PROFILE` — Browser profile folder name (defaults to `Default`, e.g. `Profile 1`).
- `PREVIEW_EXTENSION_ID` — Optional override. When omitted, the server looks up the unpacked extension ID from the profile's `Preferences` / `Secure Preferences` (or computes it from the repo path).
- `PREVIEW_STORAGE_PATH` — Direct path to `Local Extension Settings/<extension-id>`; overrides `PREVIEW_BROWSER`, `PREVIEW_PROFILE`, and `PREVIEW_EXTENSION_ID`.
- `PREVIEW_PORT` — Local server port (defaults to `4173`; `0` picks an ephemeral port).
- `PREVIEW_OPEN` — Set to `false` to skip auto-opening the browser.

Environment precedence: process env vars > `.env.local` > `.env`.

### Behavior & limitations

- **In-memory writes in preview:** Edits, imports, deletes, and settings toggles inside `npm run preview` update the server's in-memory store for that session only. They never write back to your browser's LevelDB files on disk.
- **Fallback to demo data:** If the configured browser storage directory cannot be read (e.g., extension not installed or OS directory permissions deny access), the server logs a warning and falls back to demo data. On macOS, your terminal app may need permission to read `~/Library/Application Support/BraveSoftware` or `~/Library/Application Support/Google/Chrome`.
- **When you still need to reload the extension:** Changes to [manifest.json](./manifest.json), [src/background/service-worker.js](./src/background/service-worker.js), [src/content/](./src/content), or [src/popup/](./src/popup) only take effect in the real browser after clicking **Reload** in `chrome://extensions` / `brave://extensions` and refreshing open `meet.google.com` tabs.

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
