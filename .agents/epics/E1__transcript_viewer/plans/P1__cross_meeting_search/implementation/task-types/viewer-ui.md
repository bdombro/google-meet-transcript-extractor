# Viewer UI task

## Applicable files

- `src/viewer/viewer.js`
- `tests/viewer.test.js`

## Required conventions

- Keep `ViewerApp` as the composition and state root.
- Keep dependency injection through `initViewer(deps)`.
- Use refs for async handler freshness and stable keyed nodes.
- Use native buttons and inputs for interactive controls.
- Preserve existing editor, menu, storage, import, download, and delete contracts.
- Render untrusted strings only as text plus `<mark>`.
- Do not run tests or checks in Phase 2.
