<!-- Generated from the thread-ctx template: templates/plans-README.md -->
# Plans

This directory owns design, plan, and task artifacts for the resolved thread. `design`,
`plan-suggestions`, and `swarm-mode` reuse this root and colocate per-feature design and
swarm artifacts under `<plan>/`; none should create a separate planning directory.

## Who

The lead owns plan scope, acceptance, and durable decisions. Design authors, plan
authors, refiners, executors, and scribes write only their assigned files.

## What

- `README.md`: this index and operating guide
- `.gitignore`: plan-owned local-file policy
- `*.md`: a standalone `plan-suggestions` artifact
- `<plan>/`: one colocated feature directory for design and swarm execution
- `<plan>/design/`: numbered UI/TUI and technical specs (`D<n>_<title>.md`) (`design`)
- `<plan>/design/assets/`: `preview.html` index, numbered state HTML/CSS, and snapshots in `generated/` (`design`)
- `<plan>/map.md`: tasks, dependencies, status, estimates, gates, and acceptance (`swarm-mode`)
- `<plan>/architecture.md`: plan-specific architecture and boundaries (`swarm-mode`)
- `<plan>/conventions.md`: validation and implementation guidance (`swarm-mode`)
- `<plan>/rules.md`: binding decisions and task rules (`swarm-mode`)
- `<plan>/tasks/`: contracts, handoffs, evidence, and task status (`swarm-mode`)
- `<plan>/decisions/`: focused decision packets (`swarm-mode`)

## How

1. Resolve the thread with `thread-ctx` before writing here.
2. Reuse an existing `<plan>/` directory whenever its feature/goal matches; otherwise
   create `<YYYYMMDD_HHMM__feature>/` for designs/swarms or `<YYYYMMDD_HHMM__plan>.md`
   for standalone suggestion plans.
3. Keep one canonical source of truth per concern. Point `state.md` and task files at
   the feature's design/plan docs rather than copying specs.
4. Upsert the index below whenever a feature directory or plan is added, materially
   changed, or completed.
5. Keep secrets, credentials, private reasoning, confidential source, and unsafe raw
   transcripts out of plan and design artifacts.

## Copy or move

`thread-ctx` coordinates the destination and reference policy. `design` prompts for
`design/` (numbered specs + `assets/`), `plan-suggestions` prompts for standalone plans,
and `swarm-mode` prompts for swarm-owned artifacts and swarms.
Neither skill treats all plans as selected by default. Update this index only for
selected artifacts, and remove a moved source entry only after destination
verification. The last transfer prompt is `Additional instructions`.

## Index

- ⬜ [20261126_1013__search](20261126_1013__search/design/D1_search_ui.md): Transcript viewer cross-meeting search end-state UI design and WebP previews.
