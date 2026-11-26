<!-- Generated from the thread-ctx template: templates/plans-README.md -->
# Plans

This directory is for thread-local swarm artifacts and standalone suggestions.
Shared plans live under [workspace epics](../../../epics/README.md).

## Who

The lead owns plan scope, acceptance, and durable decisions. Design authors, plan
authors, refiners, executors, and scribes write only their assigned files.

## What

- `README.md`: this index and operating guide
- `.gitignore`: plan-owned local-file policy
- `*.md`: a standalone `plan-suggestions` artifact
- `<plan>/`: legacy thread-local swarm directory
- `<plan>/map.md`: tasks, dependencies, status, estimates, gates, and acceptance (`swarm-mode`)
- `<plan>/architecture.md`: plan-specific architecture and boundaries (`swarm-mode`)
- `<plan>/conventions.md`: validation and implementation guidance (`swarm-mode`)
- `<plan>/rules.md`: binding decisions and task rules (`swarm-mode`)
- `<plan>/tasks/`: contracts, handoffs, evidence, and task status (`swarm-mode`)
- `<plan>/decisions/`: focused decision packets (`swarm-mode`)

## How

1. Resolve the thread with `thread-ctx` before writing here.
2. Reuse an existing `<plan>/` directory whenever its feature/goal matches; otherwise
   create `<YYYYMMDD_HHMM__feature>/` for thread-local swarms or `<YYYYMMDD_HHMM__plan>.md`
   for standalone suggestion plans.
3. Keep one canonical source of truth per concern. Point `state.md` and task files at
   the feature's design/plan docs rather than copying specs.
4. Upsert the index below whenever a feature directory or plan is added, materially
   changed, or completed.
5. Keep secrets, credentials, private reasoning, confidential source, and unsafe raw
   transcripts out of plan and design artifacts.

## Copy or move

`thread-ctx` coordinates the destination and reference policy. Select standalone
plans through `plan-suggestions` and swarm artifacts through `swarm-mode`. Transfer
shared epic plans separately. Update this index only for
selected artifacts, and remove a moved source entry only after destination
verification. The last transfer prompt is `Additional instructions`.

## Index

Cross-meeting search moved to [P1](../../../epics/E1__transcript_viewer/plans/P1__cross_meeting_search/README.md).
