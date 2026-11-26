---
id: search_testing
parent: search
requirements:
  - D1/R17
  - D1/R30
  - D1/R31
  - D1/R42
  - D1/R46
  - D1/R47
  - D1/R53
status: complete
---

# Search testing

## Scope

Own the verification split between pure logic, viewer interaction, browser behavior,
and design-to-implementation traceability.

## Decision

<a id="A1"></a>A1: Test query parsing, matching, scope, ordering, turn merging, and
highlight ranges with deterministic Node `node:test` fixtures.

<a id="A2"></a>A2: Extend the existing injected viewer mini-DOM tests for search
state transitions, disabled edit state, batch boundaries, keyboard behavior, ARIA
state, empty states, and result selection.

<a id="A3"></a>A3: Use browser fixtures or the local preview for real scroll
measurement, Preact reconciliation, safe `<mark>` rendering, light/dark styles,
focus preservation, and live storage behavior.

<a id="A4"></a>A4: Every implementation task maps to one or more D1/R and A anchors.
Passing a check never permits weakening the architecture or design requirement.

## Alternatives considered

- Browser-only testing: rejected because pure semantics become slower and less
  diagnostic.
- Unit-only testing: rejected because scroll and safe DOM behavior need a real
  browser.
- Snapshot-only testing: rejected because snapshots do not prove state transitions
  or security properties.

## Evidence

- F1's deterministic Node corpus.
- F2's real browser result and scroll receipt.
- F3's Node range tests and Preact browser receipt.
- Existing `tests/viewer.test.js` injected-DOM and storage fixtures.

## Constraints and consequences

- Search behavior remains testable without adding a framework dependency.
- Browser evidence records runtime and fixture fingerprints.
- Production implementation can reuse but does not depend on `.agents/`.

## Requirements covered

- D1/R17, R30-R31, R42, R46-R47, R53: merge, safe rendering, live behavior,
  accessibility, and scroll control verification.

## Limitations and non-claims

- Browser fixtures prove only the named browser/runtime tuple.
- Tests do not establish unbounded performance.

## Open items

None.
