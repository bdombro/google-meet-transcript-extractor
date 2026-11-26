<!-- Generated from the thread-ctx template: templates/threads-README.md -->
# Agent threads

## Who

This directory is shared by agent conversations working in the containing workspace.
The agent that starts or resumes a thread owns its artifact selection and acceptance.
Delegated agents may write only the files assigned to them.

## What

This is the durable home for thread-specific state, transcript summaries, and
coordination data. Each child directory represents one conversation thread. Source code
and general project documentation stay in their normal repository locations.

## Why

Resolve one thread identity and one artifact home instead of making every skill invent
its own directory naming and lookup rules. Agents should be able to resume work without
replaying the whole conversation or choosing among duplicate thread directories.

## When

- Read this file before creating, locating, or indexing a thread
- Resolve a thread through `thread-ctx` before writing child artifacts
- Reuse an existing matching thread directory before creating a canonical new one
- Preserve legacy child names rather than migrating them without an explicit request
- Update the index when a thread is created or materially changes status

## How

1. Ask `thread-ctx` to resolve the active or named conversation.
2. Use `thread_ctx.thread.existing_path`; otherwise use
   `thread_ctx.thread.suggested_path`.
3. Keep transcript captures under `transcripts/<transcript-id>/`.
4. Keep other skill-specific artifacts in the owning skill's documented child paths.
5. Never store secrets, credentials, private reasoning, confidential source, or unsafe
   full transcripts here.
6. Do not invent parallel summaries or state files when an owning artifact already
   exists.

## Copying or moving a thread

Ask `thread-ctx` to coordinate the transfer. It owns destination validation, root
index updates, transcript selection, reference policy, and the final
`Additional instructions` prompt. Follow the owning skills for legacy thread-local
artifacts. Shared epic plans stay in place unless explicitly selected separately.
Verify a move destination before removing selected source artifacts.

## Skills

- `thread-ctx`: resolves identity, owns this directory's templates, and handles
  transcript find/capture/summary plus `/thread-ctx continue`
- Shared epic plans live under [workspace epics](../epics/README.md). Link to them
  from the thread's `README.md`; don't copy their design or status into the thread.
- `plan-suggestions`: stores `suggestions.md` in the shared plan
- `swarm-mode`: stores its state, map, tasks, decisions, and local bus in the shared plan
- Other skills may write here only when they document an owned path and reuse the
  resolved thread

## Structure

Every path is conventional and optional unless the owning skill says otherwise.

```text
threads/
├── README.md
└── <thread-dir>/
    ├── README.md (links to shared epic plans)
    ├── state.md (legacy swarm)
    ├── workspace.md (legacy swarm)
    ├── bus.db (legacy swarm)
    ├── plans/ (legacy)
    │   ├── README.md
    │   ├── .gitignore
    │   ├── <suggestion-plan>.md
    │   └── <plan>/
    │       ├── map.md
    │       ├── architecture.md
    │       ├── conventions.md
    │       ├── rules.md
    │       ├── tasks/
    │       └── decisions/
    └── transcripts/
        ├── README.md
        ├── .gitignore
        └── <transcript-id>/
            ├── transcript-nothink.yaml
            ├── transcript-full.yaml
            ├── transcript-summary.yaml
            └── refs/
                └── <round-ts>/
                    └── <tool-artifact>.md
```

### Root files

- `README.md`: operating guide and index for all threads in the workspace

### Thread files and directories

- `<thread-dir>/state.md`, `workspace.md`, `bus.db`: legacy swarm state.
  New swarms keep them beside the plan map.
- `<thread-dir>/README.md`: links to plans in `.agents/epics/`; several threads may
  link to the same plan.
- `<thread-dir>/plans/`: legacy thread-local swarm folders and standalone
  `plan-suggestions` files. Don't create shared epic plans here.
- `<thread-dir>/transcripts/`: transcript index and transcript-specific ignore policy
- `<thread-dir>/transcripts/<transcript-id>/`: one transcript capture set
  - `transcript-nothink.yaml`: verbatim transcript without thinking
  - `transcript-full.yaml`: verbatim transcript including thinking
  - `transcript-summary.yaml`: turn-by-turn summary suitable for continuation and tracking
  - `refs/<round-ts>/`: bounded tool payloads linked from transcript entries

## Index

Progress: ⬜ not started · 🔄 active · ⏸️ paused · ✅ done · 🚫 abandoned

- 🔄 [20261126_0629__google_meet_transcripts](20261126_0629__google_meet_transcripts/): Viewer UX, live preview, documentation, and search design for Google Meet Transcript Extractor.
