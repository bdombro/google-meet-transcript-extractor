# P1 search architecture

This directory owns P1's technical decisions, topic boundaries, and requirement
coverage. It consumes completed design feasibility and must finish before
implementation planning.

Status: ✅ complete

## System overview

- [architecture.md](architecture.md)

## Coverage

- [requirements.yaml](requirements.yaml)

## Topics

- [Topic index](topics/README.md)
- [Software](topics/software.md)
- [Query engine](topics/search__query.md)
- [Viewer state](topics/search__state.md)
- [Rendering](topics/search__rendering.md)
- [Scrolling](topics/search__scrolling.md)
- [Responsive behavior](topics/search__responsive.md)
- [Accessibility](topics/search__accessibility.md)
- [Testing](topics/search__testing.md)

## Completion

Architecture is complete only when the lifecycle validator accepts every D/R
mapping and every `unsatisfied` value remains `null`.

```sh
node ~/.agents/skills/epic-plan/scripts/validate-lifecycle.ts \
  "$PWD/.agents/epics/E1__transcript_viewer/plans/P1__cross_meeting_search" architecture
```
