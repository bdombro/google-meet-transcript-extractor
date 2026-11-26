# Changelog

All notable changes to this project are documented here.

## Unreleased

- Changed transcript exports to pure YAML with `joinedAt`, `leftAt`, literal text blocks, 120-character wrapping, and extension/schema version metadata.
- Added YAML import, per-file import failure skipping, JSON Schema download, extension version display, and multi-select download/delete actions.
- Removed `meeting_code` and `status` from transcript YAML exports.
- Added a readable meeting view that follows the system light/dark theme; removed Copy YAML and renamed the meeting download button.
- Added a validated YAML edit mode with save and cancel controls for stored transcripts.
- Made the transcript pane scroll to the newest turn when a meeting opens and continue following live updates while already at the bottom.
- Reconciled live transcript turns in place so updates preserve unchanged DOM nodes and reading position.
- Made meeting URLs clickable and open in a separate browser tab or window, and replaced the header meeting code with an underlined `join` link.
- Aligned sidebar controls and meeting list items to a consistent left inset.
- Hid the sidebar and detail header in portrait orientation by default with a floating top-right caret tab button to show or hide controls.
- Moved the top-right meeting action buttons into a hamburger menu (with **Edit YAML**, **Copy YAML**, **Download**, **Download Schema**, and **Delete**).
- Migrated the transcript viewer UI to zero-build Preact + HTM using static vendored ES modules under `src/vendor/`.
- Added `npm run preview` local server that auto-connects to the installed extension's `chrome.storage.local` via `externally_connectable` (`http://127.0.0.1/*`, `http://localhost/*`), streams live changes, live-reloads on viewer file changes, and falls back to synthetic demo data.
- Added [CONTRIBUTING.md](./CONTRIBUTING.md) and an ISC [LICENSE](./LICENSE).

## 0.1.0

- Initial
