---
id: search_responsive
parent: search
requirements:
  - D1/R45
status: complete
---

# Search responsive behavior

## Scope

Own portrait-mode control visibility and the search-results viewport layout.

## Decision

<a id="A1"></a>A1: Keep the existing portrait breakpoint and `controls` toggle.
Collapsed portrait mode hides the sidebar and header controls while the results
feed or transcript uses the available viewport height. Expanded portrait mode exposes
the existing search and merge controls without entering a separate page.

<a id="A2"></a>A2: The portrait state is transient viewer state and does not change
query, scope, selected meeting, or batch-checked IDs.

## Alternatives considered

- Separate mobile page: rejected because it duplicates state and actions.
- Always-visible controls: rejected by the portrait design.

## Evidence

- Existing portrait controls toggle and S6 preview.
- S7 isolates the transcript-mode floating scroll control.

## Constraints and consequences

- Search, clear, merge, and scope controls remain reachable after expansion.
- CSS owns layout; state code owns only whether controls are shown.

## Requirements covered

- D1/R45: portrait controls can expand for search and collapse over full-height
  search or transcript content.

## Limitations and non-claims

- No new breakpoint family or device persistence is added.

## Open items

None.
