<!-- Generated from the thread-ctx template: templates/plans-README.md -->
# Plans

This directory owns plan and task artifacts for the resolved thread. `plan-suggestions`
and `swarm-mode` reuse this root; neither should create a separate planning directory.

## Who

The lead owns plan scope, acceptance, and durable decisions. Plan authors, refiners,
executors, and scribes write only their assigned plan files.

## What

- `README.md`: this index and operating guide
- `.gitignore`: plan-owned local-file policy
- `*.md`: a standalone plan-suggestions artifact
- `<plan>/`: one bounded swarm plan or other execution effort
- `<plan>/map.md`: tasks, dependencies, status, estimates, gates, and acceptance
- `<plan>/architecture.md`: plan-specific architecture and boundaries
- `<plan>/conventions.md`: validation and implementation guidance
- `<plan>/rules.md`: binding decisions and task rules
- `<plan>/tasks/`: contracts, handoffs, evidence, and task status
- `<plan>/decisions/`: focused decision packets

## How

1. Resolve the thread with `thread-ctx` before writing here.
2. Reuse an existing plan when its goal and scope still match; otherwise add one
   child directory.
3. Keep one canonical source of truth per concern. Point state and task files at the
   plan rather than copying it.
4. Upsert the index below whenever a plan is added, materially changed, or completed.
5. Keep secrets, credentials, private reasoning, confidential source, or unsafe raw
   transcripts out of plan artifacts.

## Copy or move

`thread-ctx` coordinates the destination and reference policy. `plan-suggestions`
prompts for standalone plans; `swarm-mode` prompts for swarm-owned plans and swarms.
Neither skill treats all plans as selected by default. Update this index only for
selected artifacts, and remove a moved source entry only after destination
verification. The last transfer prompt is `Additional instructions`.

## Index

- ⬜ [search-design.md](search-design.md): Ideal end-state UX and requirements for cross-meeting transcript search in the viewer.
