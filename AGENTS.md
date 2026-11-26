# Agent Instructions

## Repository-wide rule

- Maintain this file's [File index](#file-index) whenever repository files are added, removed, renamed, or materially reassigned. Keep each listed file grouped under the correct section and update its description if responsibility changes.
- Maintain [CHANGELOG.md](./CHANGELOG.md) whenever behavior, exports, imports, UI, schema, or extension capabilities change. Add concise entries under `Unreleased` for user-visible and compatibility changes.
- Maintain [transcript.schema.json](./transcript.schema.json) whenever the YAML transcript schema changes. Any change to exported or accepted YAML fields, required fields, value formats, or transcript entry structure must update the JSON Schema and the relevant YAML parser/rendering tests in the same change.
- Keep transcript exports as pure YAML. Do not add Markdown frontmatter or a Markdown transcript heading.
- Use `joinedAt` and `leftAt` for call lifecycle timestamps. Do not add a `status` or `meeting_code` export attribute.
- Wrap transcript entry `text` in YAML literal blocks and wrap text at 120 characters at word boundaries.
- Preserve zero-dependency, no-build-step browser extension conventions.

## File index

### Root

- [.env.example](./.env.example) - Template environment configuration for the local viewer preview server.
- [.gitignore](./.gitignore) - Git ignore rules for local secrets, environment files, and scratch artifacts.
- [.mcp.json](./.mcp.json) - Workspace MCP server configuration for Brave browser DevTools integration.
- [AGENTS.md](./AGENTS.md) - Repository instructions, file index, and schema-maintenance requirements.
- [CHANGELOG.md](./CHANGELOG.md) - Maintained record of notable repository changes.
- [CONTRIBUTING.md](./CONTRIBUTING.md) - Contributor setup, live-reload preview workflow, conventions, and verification checks.
- [LICENSE](./LICENSE) - ISC License for the repository.
- [README.md](./README.md) - Project overview, usage, layout, conventions, and local development instructions.
- [manifest.json](./manifest.json) - Chrome MV3 extension manifest and permissions.
- [package.json](./package.json) - Node package metadata and test/preview scripts.
- [transcript.schema.json](./transcript.schema.json) - JSON Schema for pure YAML meeting transcript exports.

### Source: background

- [src/background/service-worker.js](./src/background/service-worker.js) - Tab tracking, badge updates, runtime messages, and session finalization.

### Source: content

- [src/content/content.js](./src/content/content.js) - MV3 content-script loader for the ES-module session runner.
- [src/content/enable-captions.js](./src/content/enable-captions.js) - Semantic DOM automation for enabling Google Meet captions.
- [src/content/meet-session-runner.js](./src/content/meet-session-runner.js) - Meet lifecycle state machine, caption tracking, and debounced storage writes.

### Source: popup

- [src/popup/popup.css](./src/popup/popup.css) - Popup layout and control styles.
- [src/popup/popup.html](./src/popup/popup.html) - Popup markup for status, settings, recent meetings, and YAML downloads.
- [src/popup/popup.js](./src/popup/popup.js) - Popup controller and single-meeting YAML export downloads.

### Source: shared

- [src/shared/captions-extractor.js](./src/shared/captions-extractor.js) - Semantic caption DOM extraction and incremental caption tracking.
- [src/shared/meet-state.js](./src/shared/meet-state.js) - Meeting URL, lifecycle, title, and caption-state detection.
- [src/shared/storage.js](./src/shared/storage.js) - Chrome storage repository for meetings, settings, tab mappings, and batch operations.
- [src/shared/types.js](./src/shared/types.js) - Shared constants and JSDoc data contracts.
- [src/shared/yaml.js](./src/shared/yaml.js) - Pure YAML rendering/parsing, 120-character text wrapping, filenames, and timezone handling.

### Source: viewer

- [src/viewer/viewer.css](./src/viewer/viewer.css) - Transcript viewer layout and styles.
- [src/viewer/viewer.html](./src/viewer/viewer.html) - Viewer markup with search, import, edit mode, actions menu, multi-select, and export controls.
- [src/viewer/viewer.js](./src/viewer/viewer.js) - Viewer controller for browsing, previewing, editing, importing, selecting, downloading, and deleting transcripts.

### Scripts: preview

- [scripts/preview/browser-storage.js](./scripts/preview/browser-storage.js) - `.env` parsing, Brave/Chrome profile and extension ID discovery, and synthetic demo data.
- [scripts/preview/leveldb.js](./scripts/preview/leveldb.js) - Read-only LevelDB reader for Chromium/Brave `Local Extension Settings` storage.
- [scripts/preview/server.js](./scripts/preview/server.js) - Local preview HTTP server injecting the `chrome.storage` shim and live SSE updates.

### Fixtures

- [fixtures/20261125_1545__CAMP_Standup.yaml](./fixtures/20261125_1545__CAMP_Standup.yaml) - One-off YAML export generated from the meeting fixture.
- [fixtures/enable-captions.js](./fixtures/enable-captions.js) - Captions-enable console fixture for manual testing.
- [fixtures/meeting1.html](./fixtures/meeting1.html) - Captured Google Meet captions DOM fixture.

### Tests

- [tests/captions-extractor.test.js](./tests/captions-extractor.test.js) - Captions fixture extraction and caption tracker tests.
- [tests/enable-captions.test.js](./tests/enable-captions.test.js) - Captions enablement automation tests.
- [tests/helpers/mini-dom.js](./tests/helpers/mini-dom.js) - Zero-dependency mini-DOM parser for Node tests.
- [tests/helpers/mock-storage.js](./tests/helpers/mock-storage.js) - In-memory Chrome storage mock.
- [tests/meet-session-runner.test.js](./tests/meet-session-runner.test.js) - Meeting lifecycle and caption persistence tests.
- [tests/meet-state.test.js](./tests/meet-state.test.js) - Meeting URL and call-state detection tests.
- [tests/popup.test.js](./tests/popup.test.js) - Popup meeting selection and YAML download tests.
- [tests/preview-server.test.js](./tests/preview-server.test.js) - Local preview server, `.env` config, and LevelDB reader tests.
- [tests/service-worker.test.js](./tests/service-worker.test.js) - Background tab/session and message tests.
- [tests/storage.test.js](./tests/storage.test.js) - Storage repository and batch operation tests.
- [tests/viewer.test.js](./tests/viewer.test.js) - Viewer filtering, presentation, editing, YAML export, import, multi-select, and download tests.
- [tests/yaml.test.js](./tests/yaml.test.js) - YAML rendering, parsing, timezone, wrapping, and filename tests.
