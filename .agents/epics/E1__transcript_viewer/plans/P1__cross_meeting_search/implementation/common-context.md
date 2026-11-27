# P1 common implementation context

## Project

Add cross-meeting search to the existing zero-build Chrome MV3 transcript viewer.
Keep JavaScript ES modules, vendored Preact + HTM, `chrome.storage.local`, the
current no-build extension packaging, and the existing YAML/edit/import/export
contracts.

## Inputs

- [D1 design](../design/D1_search_ui.md)
- [Feasibility ledger](../design/feasibility.yaml)
- [Architecture overview](../architecture/architecture.md)
- [Architecture requirement ledger](../architecture/requirements.yaml)
- [Implementation requirements](requirements.yaml)

## Frozen boundaries

- `src/viewer/search.js` owns pure query parsing, display-turn normalization,
  matching, result grouping, scope projection, and safe highlight ranges.
- `src/viewer/viewer.js` owns Preact state, handlers, conditional rendering, keyed
  result components, live storage refresh, and scroll orchestration.
- `src/viewer/viewer.css` owns search/result/scroll visual states.
- `tests/search.test.js` proves pure search and highlight behavior.
- `tests/viewer.test.js` proves integrated viewer state, DOM, controls, keyboard,
  batch boundaries, and live behavior.
- `AGENTS.md` and `CHANGELOG.md` own file-index and release documentation.

## Invariants

- Respect exclusive file ownership.
- Do not add dependencies or a build step.
- Do not persist search state.
- Do not use `innerHTML` or `dangerouslySetInnerHTML`.
- Keep `checkedIds` separate from `scopedMeetingIds`.
- Keep normal transcript results distinct from metadata-only results.
- Search input and clearing remain disabled during YAML edit.
- Do not run tests/checks before Phase 3.
- Do not reinterpret D1/R or architecture A requirements to make implementation easier.

## Status semantics

Phase 1 and Phase 2 checklist items become `🧱` when implemented. Only Phase 3
moves items and tasks to `✅`.
