# P1 search architecture

## Overview

Cross-meeting search runs entirely inside the existing zero-build viewer. The
viewer reads meetings from `chrome.storage.local`, derives a search model in
memory, and renders either transcript mode or grouped search-results mode with
Preact + HTM. No server, persisted search index, worker, or new runtime dependency
is added.

1. **Keep it client-side**
   - Existing JavaScript + Preact + HTM
   - No backend, database, worker, persisted index, or build step
   - `chrome.storage.local` remains authoritative
2. **Separate pure search logic**
   - Query parser for words, phrases, and `speaker:`
   - Merge-aware display turns
   - Matching and metadata-only result classification
   - Newest-first meeting grouping and scope filtering
   - Safe highlight-range calculation
   - Pure helpers remain easy to unit test
3. **Keep viewer state in Preact**
   - Separate transient values for query/search mode, selected meeting, scoped
     meetings, checked batch meetings, selected result/jump target,
     edit/menu/portrait state, and scroll anchors
   - Scope selection and batch checkboxes remain independent
4. **Render two main modes**
   - Transcript mode
   - Grouped search-results mode
   - Selecting a result exits search, selects its meeting, scrolls to the exact
     turn, and preserves the query and highlights
5. **Render untrusted text safely**
   - Preact text nodes plus `<mark>` elements only
   - No `innerHTML` or `dangerouslySetInnerHTML`
   - Hostile strings remain visible but inert
6. **Preserve scroll position**
   - Capture the visible result anchor before live updates
   - Restore it after Preact reconciliation
   - Fall back to the previous pixel position
   - Search-query changes reset results to the top
   - Transcript jumps override bottom-follow once
   - The floating down button restores bottom-follow and hides
7. **Preserve current viewer behavior**
   - Existing import/download/delete/YAML edit flows remain
   - Search and clearing are disabled during YAML editing
   - Portrait controls continue controlling sidebar visibility
   - Storage events update results live without stealing focus
8. **Split verification by risk**
   - Node unit tests for parser, matching, merge, scope, and highlights
   - Viewer DOM tests for interactions and state
   - Browser fixtures for scrolling, reconciliation, and safe rendering

The architecture favors simplicity and no new infrastructure over large-corpus
scalability. No performance requirement or workload currently justifies an index.

## Boundaries

- Browser storage remains the source of truth for meetings and settings.
- Pure JavaScript helpers own query parsing, display-turn construction, matching,
  grouping, scope projection, and highlight ranges.
- `ViewerApp` owns mutable interaction state and storage refresh.
- Preact components own conditional rendering and keyed reconciliation.
- CSS owns desktop/portrait layout and visual states.
- Node tests cover pure logic and injected-DOM behavior; browser checks cover
  scrolling, focus, live updates, and safe highlighting.

## Runtime flow

1. The viewer loads meetings and settings through the existing storage repository.
2. Editing, query input, keyboard commands, merge changes, and storage events update
   viewer state.
3. Pure helpers derive visible meetings, display turns, result groups, counts, and
   highlight ranges.
4. Search mode renders the results feed; selecting a meeting or result exits search
   mode and restores the transcript pane.
5. Scroll controllers preserve a visible result anchor or position, override
   bottom-follow for a selected result, and expose the scroll-to-latest control.

## Data and state

- Persisted data: meetings, settings.
- Transient data: query, search mode, result scope, selected meeting, batch-checked
  IDs, edit/menu state, portrait state, visible anchors, and scroll-follow state.
- Batch selection remains independent from result scope.
- Every search value is derived from the current meetings and merge setting; no
  search result is persisted.

## Reliability and security

- `chrome.storage.onChanged` refreshes derived search state live.
- Missing, empty, and imported/deleted meeting sets use explicit empty states.
- Transcript and metadata strings are always text nodes; highlight insertion only
  adds `<mark>` around safe string ranges.
- YAML editing disables search mutation so unsaved YAML cannot be discarded by
  search shortcuts or clearing.

## Topic index

- [Software](topics/software.md)
- [Query engine](topics/search__query.md)
- [Viewer state](topics/search__state.md)
- [Rendering](topics/search__rendering.md)
- [Scrolling](topics/search__scrolling.md)
- [Responsive behavior](topics/search__responsive.md)
- [Accessibility](topics/search__accessibility.md)
- [Testing](topics/search__testing.md)

## Constraints inherited from design

- Search is deterministic, case-insensitive, phrase-aware, and speaker-filterable.
- Metadata can complete terms for a normal turn only when at least one remaining
  term directly matches that turn's speaker or text.
- Metadata-only meetings render once without synthetic turns.
- Live updates preserve the reader's visible anchor or position.
- Search and editing modes cannot lose unsaved YAML.
- No fuzzy, regex, persisted query, or browser-history behavior is added.
