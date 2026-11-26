<!-- Generated from the thread-ctx template: templates/threads-README.md -->
# Agent threads

## Who

This directory is shared by agent conversations working in the containing workspace.
The agent that starts or resumes a thread owns its artifact selection and acceptance.
Delegated agents may write only the files assigned to them.

## What

This is the durable home for thread transcript captures, summaries, and shared-plan
links. Each child directory is one conversation thread named by its canonical
`<transcript-id>` (multiple transcripts under one thread are not allowed). Source code
and general project documentation stay in their normal repository locations.

## Why

Resolve one deterministic thread directory per session ID instead of making every skill
invent directory naming and lookup rules. Agents should be able to resume work without
replaying the whole conversation or choosing among duplicate thread directories.

## When

- Read this file before creating, locating, or indexing a thread
- Resolve a thread through `thread-ctx` before writing child artifacts
- Reuse the matching `<transcript-id>/` (or legacy) directory before creating a new one
- Preserve legacy directories unless migrating them with `/thread-ctx catchup`
- Update the index when a thread is created, pruned, or materially changes status

## How

1. Use `/thread-ctx init` to create the directory for the active or named
   conversation without capturing a transcript. Use `/thread-ctx current` for
   read-only resolution. Use `/thread-ctx catchup` to update an existing layout
   without recapturing the thread.
2. Use `thread_ctx.thread.existing_path`; otherwise use
   `thread_ctx.thread.suggested_path` (`{agentsDir}/threads/<transcript-id>`).
3. Keep capture artifacts (`README.md`, `transcript-*.yaml`, `refs/`) directly inside
   `<transcript-id>/`.
4. Never store secrets, credentials, private reasoning, confidential source, or unsafe
   full transcripts here.
5. Do not invent parallel summaries or state files when an owning artifact already
   exists.

## Copying or moving a thread

Ask `thread-ctx` to coordinate the transfer. It owns destination validation, root
index and `.gitignore` updates, capture selection, reference policy, and the final
`Additional instructions` prompt. Choose whether to prune selected transcript
captures on the source side, the destination side, or neither. Follow the owning
skills for legacy thread-local artifacts. Shared epic plans stay in place unless
explicitly selected separately.
Verify a move destination before removing selected source artifacts.

## Skills

- `thread-ctx`: resolves identity, owns this directory's templates, and handles
  transcript find/capture/prune/summary plus `/thread-ctx continue`
- Shared epic plans live under `.agents/epics/`. Link to them from the thread's
  `README.md`; don't copy their design, architecture, implementation, or status
  into the thread.
- `design`: owns `design/` requirements, previews, feasibility studies, and evidence
- `epic-architect`: owns `architecture/` decisions, topics, and requirement coverage
- `epic-implement`: owns `implementation/` contracts, tasks, waves, and verification status
- `plan-suggestions`: stores `suggestions.md` in the shared plan
- `swarm-mode`: stores its state, map, tasks, decisions, and local bus in the shared plan
- Other skills may write here only when they document an owned path and reuse the
  resolved thread

## Structure

Every path is conventional and optional unless the owning skill says otherwise.

```text
threads/
├── README.md
├── .gitignore
└── <transcript-id>/
    ├── README.md (title, created_at, summary, and links to shared epic plans)
    ├── transcript-nothink.yaml
    ├── transcript-full.yaml
    ├── transcript-summary.yaml
    ├── continuations.json (local continuation source metadata; gitignored)
    └── refs/
        └── <round-ts>/
            └── <tool-artifact>.md
```

### Root files

- `README.md`: operating guide and index for all threads in the workspace
- `.gitignore`: ignores raw verbatim captures (`*/transcript-full.yaml`,
  `*/transcript-nothink.yaml`), `*/refs/`, and `*/continuations.json` while keeping
  `README.md` and `transcript-summary.yaml`

### Thread files and directories

- `<transcript-id>/README.md`: capture creation date, short conversation summary
  (even without a turn-by-turn YAML summary), and links to shared plans in
  `.agents/epics/`; several threads may link to the same plan
- `<transcript-id>/transcript-nothink.yaml`: verbatim transcript without thinking
- `<transcript-id>/transcript-full.yaml`: verbatim transcript including thinking
- `<transcript-id>/transcript-summary.yaml`: turn-by-turn summary suitable for
  continuation and tracking
- `<transcript-id>/continuations.json`: local detection metadata for `/thread-ctx
  continue` sources, omitted setup rounds, and whether source summaries should be
  prepended. It is ignored by Git.
- `<transcript-id>/refs/<round-ts>/`: bounded tool payloads linked from transcript entries

Continuation setup is capture metadata, not conversation content. The command,
thread selection, and transcript-loading rounds are omitted from full/nothink
captures along with their refs. `/thread-ctx capture` asks whether to prepend loaded
source summaries into `transcript-summary.yaml`; defaulting to no keeps the summary
native to this session.

Legacy `<YYYYMMDD_HHMM__title>/` or `<YYYY.MM.DD HH.MM - title>/` directories
(including `state.md`, `workspace.md`, `bus.db`, `plans/`, or `transcripts/`) remain
readable until migrated with `/thread-ctx catchup`.

Use `/thread-ctx prune` to remove selected material from a saved capture in place.
During capture, pruning the saved output is a yes/no choice.
Recapture from the original session to restore a full transcript.

## Index

Progress: ⬜ not started · 🔄 active · ⏸️ paused · ✅ done · 🚫 abandoned

Use the thread's creation time in UTC. Keep it when updating or transferring an
entry. Order oldest first, break ties by path, and put `unknown` dates last. Note
any `pruned` variants in the entry when a capture has been pruned.

- 🔄 [Google Meet transcripts](abbcadca-c219-4cf9-a66b-6b168b68009a/): created_at: `2026-11-26T13:13:07Z` | Viewer UX, live preview, documentation, and search design for Google Meet Transcript Extractor.
