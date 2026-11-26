---
id: search_state
parent: search
requirements:
  - D1/R1
  - D1/R2
  - D1/R3
  - D1/R4
  - D1/R5
  - D1/R6
  - D1/R8
  - D1/R9
  - D1/R10
  - D1/R18
  - D1/R19
  - D1/R20
  - D1/R21
  - D1/R22
  - D1/R23
  - D1/R24
  - D1/R44
  - D1/R49
  - D1/R52
status: complete
---

# Search state

## Scope

Own transient viewer state, search-mode transitions, selection boundaries, result
scope, and YAML-edit interaction.

## Decision

<a id="A1"></a>A1: `ViewerApp` owns `query`, `searchMode`, `scopedMeetingIds`,
`selectedMeetingId`, `checkedMeetingIds`, and `selectedResult`; all search result
data is derived on render rather than persisted.

<a id="A2"></a>A2: Search mode is active when `query.trim()` is non-empty; focusing
or editing a populated input re-enters it. Clearing query resets scope, exits
search mode, and clears selected-result emphasis.

<a id="A3"></a>A3: Search scope and batch selection are separate sets. Scope toggles
feed projection; batch checkboxes and visible batch actions use `checkedMeetingIds`
intersected with currently visible meetings.

<a id="A4"></a>A4: Query changes retain scope IDs only while they still match. If no
scoped ID matches, scope becomes empty and means all matching meetings.

<a id="A5"></a>A5: Selecting a meeting header or result exits search mode, selects
the meeting, retains query text, and records a transcript jump target where needed.

<a id="A6"></a>A6: YAML edit mode disables search input, clear action, merge toggles,
and search shortcuts so transient editor content cannot be discarded.

<a id="A7"></a>A7: Storage refresh recomputes the current view from authoritative
meeting/settings data and prunes only scope IDs that no longer have matches;
checked IDs remain for currently valid hidden meetings.

## Alternatives considered

- Persisted query/scope: rejected by the design non-goal.
- Reusing checked IDs for scope: rejected because it would break independent batch
  download/delete selection.
- Separate global store/library: rejected for one viewer with injectable test
  dependencies.

## Evidence

- Existing viewer controller already centralizes state, storage refresh, and refs.
- F2 proves live-derived state can update without losing focus or visible position.

## Constraints and consequences

- Search state is session-local and resets on reload.
- All actions operate from authoritative refs inside asynchronous handlers.
- Hidden checked IDs are retained until the meeting disappears or the user unchecks it.

## Requirements covered

- D1/R1-R10: entering, exiting, shortcuts, and clearing.
- D1/R18-R24: sidebar filtering, counts, scope, and independent batch state.
- D1/R44, D1/R49, D1/R52: edit safety and visible-action boundaries.

## Limitations and non-claims

- No browser-history synchronization is provided.
- Search state does not survive a viewer reload.

## Open items

None.
