# Agent Instructions

## Repository-wide rule

- Maintain this file's [File index](#file-index) whenever repository files are added, removed, renamed, or materially reassigned. Keep each listed file grouped under the correct section and update its description if responsibility changes.
- Maintain [CHANGELOG.md](./CHANGELOG.md) whenever behavior, exports, imports, UI, schema, or extension capabilities change. Add concise entries under `Unreleased` for user-visible and compatibility changes.
- Maintain [transcript.schema.json](./transcript.schema.json) whenever the YAML transcript schema changes. Any change to exported or accepted YAML fields, required fields, value formats, or transcript entry structure must update the JSON Schema and the relevant YAML parser/rendering tests in the same change.
- Keep transcript exports as pure YAML. Do not add Markdown frontmatter or a Markdown transcript heading.
- Use `joinedAt` and `leftAt` for call lifecycle timestamps. Do not add a `status` or `meeting_code` export attribute.
- Wrap transcript entry `text` in YAML literal blocks and wrap text at 120 characters at word boundaries.
- Preserve zero-dependency, no-build-step browser extension conventions.
- Thread artifacts live in `.agents/threads`; read `.agents/threads/README.md` before creating or resuming thread work.
- Shared plans live under `.agents/epics`; read `.agents/epics/README.md` before creating or working on an epic plan.

## File index

### Root

- [.gitignore](./.gitignore) - Git ignore rules for local private files.
- [AGENTS.md](./AGENTS.md) - Repository instructions, file index, and schema-maintenance requirements.
- [CHANGELOG.md](./CHANGELOG.md) - Maintained record of notable repository changes.
- [CONTRIBUTING.md](./CONTRIBUTING.md) - Contributor setup, live-reload preview workflow, conventions, and verification checks.
- [LICENSE](./LICENSE) - ISC License for the repository.
- [README.md](./README.md) - Project overview, usage, layout, conventions, and local development instructions.
- [manifest.json](./manifest.json) - Chrome MV3 extension manifest and permissions.
- [package.json](./package.json) - Node package metadata and test/preview scripts.
- [transcript.schema.json](./transcript.schema.json) - JSON Schema for pure YAML meeting transcript exports.

### Agent workspace

- [.agents/epics/README.md](./.agents/epics/README.md) - Shared epic and plan index, branch and snapshot policy.
- [.agents/threads/README.md](./.agents/threads/README.md) - Thread artifact conventions and index.

### Source: background

- [src/background/service-worker.js](./src/background/service-worker.js) - Tab tracking, badge updates, runtime messages, and session finalization.

### Source: content

- [src/content/content.js](./src/content/content.js) - MV3 content-script loader for the ES-module session runner.
- [src/content/enable-captions.js](./src/content/enable-captions.js) - Compatibility facade for provider-backed caption automation.
- [src/content/meet-session-runner.js](./src/content/meet-session-runner.js) - Meet lifecycle state machine, caption tracking, and debounced storage writes.

### Source: popup

- [src/popup/popup.css](./src/popup/popup.css) - Popup layout and control styles.
- [src/popup/popup.html](./src/popup/popup.html) - Popup markup for status, settings, recent meetings, and YAML downloads.
- [src/popup/popup.js](./src/popup/popup.js) - Popup controller and single-meeting YAML export downloads.

### Source: providers

- [src/providers/google-meet-stream.js](./src/providers/google-meet-stream.js) - View-only Google Meet live-stream route, lifecycle, and caption provider.
- [src/providers/google-meet.js](./src/providers/google-meet.js) - Standard Google Meet route, lifecycle, and captions-menu provider.
- [src/providers/index.js](./src/providers/index.js) - Provider registry and route/document provider selection.
- [src/providers/provider.js](./src/providers/provider.js) - Shared provider contract, caption reads, title extraction, and semantic click helpers.

### Source: shared

- [src/shared/captions-extractor.js](./src/shared/captions-extractor.js) - Semantic caption DOM extraction and incremental caption tracking.
- [src/shared/meet-state.js](./src/shared/meet-state.js) - Compatibility facade for provider-backed Meet state helpers.
- [src/shared/storage.js](./src/shared/storage.js) - Chrome storage repository for meetings, settings, tab mappings, and batch operations.
- [src/shared/types.js](./src/shared/types.js) - Shared constants and JSDoc data contracts.
- [src/shared/yaml.js](./src/shared/yaml.js) - Pure YAML rendering/parsing, 120-character text wrapping, filenames, and timezone handling.

### Source: vendor

- [src/vendor/htm-preact.mjs](./src/vendor/htm-preact.mjs) - Vendored HTM v3.1.1 Preact binding (`html`, `h`, `render`, `Component`).
- [src/vendor/htm.mjs](./src/vendor/htm.mjs) - Vendored HTM v3.1.1 tagged-template HTML builder.
- [src/vendor/preact-hooks.mjs](./src/vendor/preact-hooks.mjs) - Vendored Preact v11.2.0 hooks module.
- [src/vendor/preact.mjs](./src/vendor/preact.mjs) - Vendored Preact v11.2.0 core virtual DOM library.

### Source: viewer

- [src/viewer/search.js](./src/viewer/search.js) - Pure cross-meeting query parsing, display-turn matching, metadata results, scope filtering, and safe highlight ranges.
- [src/viewer/transcript-service.js](./src/viewer/transcript-service.js) - Read-only transcript list/search/context/range service with bounded live watch cursors.
- [src/viewer/viewer.css](./src/viewer/viewer.css) - Transcript viewer layout and styles.
- [src/viewer/viewer.html](./src/viewer/viewer.html) - Viewer page shell mounting the Preact transcript viewer app.
- [src/viewer/viewer.js](./src/viewer/viewer.js) - Preact + HTM viewer UI and controller for browsing, cross-meeting search, result jumps, live scrolling, editing, importing, selecting, downloading, and deleting transcripts.
- [src/viewer/webmcp.js](./src/viewer/webmcp.js) - Optional WebMCP adapter exposing seven read-only saved/live transcript tools.

### Scripts: preview

- [scripts/preview/server.js](./scripts/preview/server.js) - Local preview HTTP server with `externally_connectable` extension auto-connect, synthetic demo fallback, and SSE live-reload.

### Fixtures

- [fixtures/20261125_1545__CAMP_Standup.yaml](./fixtures/20261125_1545__CAMP_Standup.yaml) - One-off YAML export generated from the meeting fixture.
- [fixtures/enable-captions.js](./fixtures/enable-captions.js) - Captions-enable console fixture for manual testing.

### Tests

- [tests/captions-extractor.test.js](./tests/captions-extractor.test.js) - Captions fixture extraction and caption tracker tests.
- [tests/enable-captions.test.js](./tests/enable-captions.test.js) - Captions enablement automation tests.
- [tests/helpers/mini-dom.js](./tests/helpers/mini-dom.js) - Zero-dependency mini-DOM parser for Node tests.
- [tests/helpers/mock-storage.js](./tests/helpers/mock-storage.js) - In-memory Chrome storage mock.
- [tests/meet-session-runner.test.js](./tests/meet-session-runner.test.js) - Meeting lifecycle and caption persistence tests.
- [tests/meet-state.test.js](./tests/meet-state.test.js) - Provider selection, shared caption contract, and compatibility state tests.
- [tests/popup.test.js](./tests/popup.test.js) - Popup meeting selection and YAML download tests.
- [tests/preview-server.test.js](./tests/preview-server.test.js) - Local preview server, unpacked extension ID, and demo fallback tests.
- [tests/search.test.js](./tests/search.test.js) - Cross-meeting query parsing, matching, merge, scope, metadata-only, and safe highlight tests.
- [tests/service-worker.test.js](./tests/service-worker.test.js) - Background tab/session and message tests.
- [tests/storage.test.js](./tests/storage.test.js) - Storage repository and batch operation tests.
- [tests/transcript-service.test.js](./tests/transcript-service.test.js) - Transcript list/search/context/range/live-watch service tests.
- [tests/viewer.test.js](./tests/viewer.test.js) - Viewer search state, presentation, live scrolling, accessibility, editing, YAML export, import, multi-select, and download tests.
- [tests/webmcp.test.js](./tests/webmcp.test.js) - Optional WebMCP registration, schemas, routing, error, and cleanup tests.
- [tests/yaml.test.js](./tests/yaml.test.js) - YAML rendering, parsing, timezone, wrapping, and filename tests.
