---
id: software
parent: null
requirements:
  - D1/R42
  - D1/R53
status: complete
---

# Software

## Scope

Own the runtime, dependency boundary, persistence boundary, and module model for
cross-meeting search.

## Decision

<a id="A1"></a>A1: Implement search inside the existing MV3 viewer using JavaScript
ES modules, vendored Preact + HTM, and existing `chrome.storage.local`; do not add a
backend, server process, worker, database, or persisted index.

<a id="A2"></a>A2: Keep search computation in pure JavaScript helpers colocated with
viewer concerns, while retaining `src/viewer/viewer.js` as the composition root.

<a id="A3"></a>A3: Treat storage events and the merge-speaker setting as inputs to
derived in-memory search state; never write search-only state back to storage.

## Alternatives considered

- Backend or IndexedDB search index: rejected for this corpus because it adds
  synchronization, schema, persistence, and failure surfaces without a measured
  requirement.
- Framework migration or build step: rejected; existing zero-build Preact is
  already available and feasibility-tested.
- Search worker: deferred until corpus and latency requirements exist.

## Evidence

- Current viewer imports vendored Preact + HTM and receives storage changes through
  `chrome.storage.onChanged`.
- F1 proves client-side JavaScript search semantics.
- F2 proves Preact live-update and scroll behavior.
- F3 proves Preact-safe highlighting.

## Constraints and consequences

- Search work executes on the viewer main thread.
- Meeting imports and live captions reuse the existing storage event path.
- Pure helpers must remain testable without a browser.

## Requirements covered

- D1/R42: storage changes recompute derived search state.
- D1/R53: scroll behavior remains in the viewer runtime.

## Limitations and non-claims

- No performance claim is made for an unbounded corpus.
- No offline indexing or cross-device synchronization is introduced.

## Open items

None.
