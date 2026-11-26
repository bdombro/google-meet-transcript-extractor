# P1 search design

This directory owns P1's end-state search requirements, visual states, and
feasibility evidence. Architecture does not begin until this directory's feasibility
ledger is complete.

Status: ✅ feasible; architecture ready

## Documents

- [D1: Search UI](D1_search_ui.md)
- [Preview index](assets/preview.html)

## Feasibility

- [Requirement ledger](feasibility.yaml)
- [F1: Query matching](feasibility/F1__search_query_engine.md)
- [F2: Live results and scroll](feasibility/F2__live_results_scroll_anchor.md)
- [F3: Safe highlighting](feasibility/F3__safe_highlight_rendering.md)
- [F4: Metadata-only precedence](feasibility/F4__metadata_only_precedence.md)

## Completion

F1-F4 are complete and accepted. Every active D1 requirement has complete
evidence and every `unsatisfied` value in `feasibility.yaml` is `null`.

Requirements not mapped to a study have an explicit no-study rationale because
they are deterministic UI, state, or accessibility behavior already supported by
the existing viewer and verifiable during implementation tests.

Validate:

```sh
node ~/.agents/skills/epic-plan/scripts/validate-lifecycle.ts \
  "$PWD/.agents/epics/E1__transcript_viewer/plans/P1__cross_meeting_search" design
```
