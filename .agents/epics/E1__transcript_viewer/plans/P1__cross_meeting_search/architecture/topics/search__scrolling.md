---
id: search_scrolling
parent: search
requirements:
  - D1/R35
  - D1/R41
  - D1/R42
  - D1/R50
  - D1/R53
status: complete
---

# Search scrolling

## Scope

Own search-feed scroll preservation, transcript jump behavior, bottom-follow, and
scroll-to-latest visibility.

## Decision

<a id="A1"></a>A1: Search results and transcript use separate scroll containers.
Changing the query resets results to top; live result updates preserve the
previous mode and cursor state.

<a id="A2"></a>A2: Before a live results commit, capture the first fully visible
meeting group or result key plus its viewport offset. After commit, restore that
anchor by adjusting scroll position; if the anchor disappeared, retain prior pixel
scroll position where possible.

<a id="A3"></a>A3: Selecting a result records a one-shot jump turn ID. Exiting search
mode scrolls that keyed transcript turn into view and adds temporary focus
emphasis; this jump overrides default bottom-follow for that commit only.

<a id="A4"></a>A4: Keep transcript bottom-follow only within 24px. Live captions
follow the bottom in that state and otherwise preserve reading position.

<a id="A5"></a>A5: While transcript mode is more than 24px above bottom, render a
floating native button with a down chevron. Clicking it scrolls to latest, restores
bottom-follow, and hides it; it is absent in results and edit modes.

## Alternatives considered

- Replacing the feed and resetting scroll: rejected by live-read continuity.
- Whole-document scrolling: rejected because sidebar and controls must remain
  independently usable.
- Always showing scroll-to-latest: rejected by the design's conditional control.

## Evidence

- [F2 live results and scroll anchoring](../../design/feasibility/F2__live_results_scroll_anchor.md)
- Existing viewer bottom-follow behavior and its 24px test boundary.

## Constraints and consequences

- Scroll measurements occur before/after committed Preact updates.
- Stable keys are required for anchor lookup.
- Jump targets must use the current merge-derived turn IDs.

## Requirements covered

- D1/R35, R41-R42, R50, R53: jump, recompute, live anchoring, and latest-turn
  navigation.

## Limitations and non-claims

- Evidence covers the named browser fixture, not every browser engine.
- Virtualized scrolling is not included.

## Open items

None.
