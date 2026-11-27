# Viewer integration task

## Applicable files

- `src/viewer/viewer.js`
- `tests/viewer.test.js`

## Required conventions

- Preserve existing injected dependencies and controller API.
- WebMCP registration is optional and feature-detected.
- No UI behavior or transcript mutation is exposed through the adapter.
- Destruction aborts registrations and pending watch work.
- Do not run tests or browser checks before Phase 3.
