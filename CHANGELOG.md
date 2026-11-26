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
- Made meeting URLs clickable and open in a separate browser tab or window.
- Moved the top-right meeting action buttons into a hamburger menu.
- Added `npm run preview` local server configurable via `.env` (`PREVIEW_BROWSER=brave|chrome`, `PREVIEW_PROFILE`, `PREVIEW_EXTENSION_ID`, `PREVIEW_STORAGE_PATH`) with live-reload on viewer file changes, live LevelDB storage streaming, and synthetic demo fallback.
- Added [CONTRIBUTING.md](./CONTRIBUTING.md) and an ISC [LICENSE](./LICENSE).

## 0.1.0

- Initial
