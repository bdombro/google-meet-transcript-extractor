# P1 search implementation

This directory owns the frozen file contracts, dependency waves, task status, and
verification commands for P1 cross-meeting search. It begins only after design and
architecture are complete.

Status: ✅ implementation complete

## Inputs

- [Design](../design/README.md)
- [Architecture](../architecture/README.md)
- [Common context](common-context.md)
- [Requirements ledger](requirements.yaml)
- [Status rollup](status.md)

## Phases

- Phase 0: freeze contracts and complete requirement coverage.
- Phase 1: build the pure search module and its unit-test fixture contract.
- Phase 2: integrate search UI/state/scrolling, add styles, and update repository docs.
- Phase 3: run focused and browser verification, repair defects, and mark tasks verified.

## Task graph

```text
T001 search foundation
 ├── T002 viewer integration
 ├── T003 search styles
 └── T004 docs begins after T002 + T003
```

Phase 0 decisions, all build tasks, and Phase 3 verification are complete. All
repository tests pass using synthetic fixtures and do not depend on private meeting
data.

## Verification commands

Run only in Phase 3:

```sh
node --test tests/search.test.js tests/viewer.test.js
npm test
node --check src/viewer/search.js
node --check src/viewer/viewer.js
git diff --check
```

Browser verification:

1. Run `npm run preview`.
2. Verify active search, no-match, metadata-only, scope, result jump, YAML edit,
   portrait, live update, and scroll-to-latest flows.
3. Verify no page or console errors.
4. Stop the preview process.

Do not run checks during Phase 1 or Phase 2.
