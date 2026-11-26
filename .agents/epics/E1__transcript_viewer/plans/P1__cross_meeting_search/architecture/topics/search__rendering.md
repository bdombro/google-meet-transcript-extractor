---
id: search_rendering
parent: search
requirements:
  - D1/R25
  - D1/R27
  - D1/R28
  - D1/R29
  - D1/R30
  - D1/R31
  - D1/R33
  - D1/R34
  - D1/R36
  - D1/R37
  - D1/R39
  - D1/R40
status: complete
---

# Search rendering

## Scope

Own search-mode components, grouped result presentation, safe highlights, result
selection, and empty states.

## Decision

<a id="A1"></a>A1: Render one `SearchResults` region in place of the transcript
preview while search mode is active. It receives grouped result models and uses
one keyed meeting group plus keyed turn buttons.

<a id="A2"></a>A2: Split untrusted source strings into plain-text and highlight-range
segments. Preact creates text nodes and `<mark>` nodes only; the renderer never uses
`innerHTML` or `dangerouslySetInnerHTML`.

<a id="A3"></a>A3: Use meeting IDs and display-turn IDs as keys. This preserves stable
DOM identity through storage refresh and merge changes.

<a id="A4"></a>A4: Meeting headers and result turns are native buttons. Header
selection opens the meeting at normal position; turn selection supplies a jump
target and preserves query text/highlights.

<a id="A5"></a>A5: Render explicit no-match and no-saved-meeting states with
clear-search behavior owned by the search component.

<a id="A6"></a>A6: Metadata-only matches render as one meeting group with zero turn
rows and a `Metadata match` label.

## Alternatives considered

- Raw HTML highlighting: rejected by F3 security evidence.
- Flat, ungrouped result list: rejected by the design's meeting-group workflow.
- Replacing the whole app DOM on refresh: rejected because it breaks identity,
  focus, and scroll anchoring.

## Evidence

- [F3 safe highlight rendering](../../design/feasibility/F3__safe_highlight_rendering.md)
- [F2 live results and scroll anchoring](../../design/feasibility/F2__live_results_scroll_anchor.md)

## Constraints and consequences

- All meeting, speaker, and caption text remains untrusted.
- Highlight ranges must be non-overlapping and preserve the source string exactly.
- Light and dark colors come from existing CSS variables.

## Requirements covered

- D1/R25, R27-R31: grouping, result content, and safe highlights.
- D1/R33-R37: result selection and retained query/highlights.
- D1/R39-R40: empty states.

## Limitations and non-claims

- This topic does not own query parsing or scroll measurement.
- Highlighting does not provide fuzzy or typo matching.

## Open items

None.
