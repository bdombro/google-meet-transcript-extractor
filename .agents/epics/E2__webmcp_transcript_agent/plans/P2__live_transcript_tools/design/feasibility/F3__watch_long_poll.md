---
id: F3
status: bounded experiment
requirements:
  - D1/R15
  - D1/R16
  - D1/R17
  - D1/R18
  - D1/R19
  - D1/R20
evidence_kind: experiment
---

# F3: Watch long-poll

## Question

Can one bounded `watch_transcript` call follow storage updates and resolve cleanly
on new turns, timeout, meeting end, or teardown?

## Acceptance criteria

- New turns after the supplied cursor return once.
- Repeated calls do not duplicate turns.
- Waiting `current` tracks the newest recording meeting.
- No active meeting and an ended meeting are distinct successful outcomes.
- Timeout returns the unchanged cursor.
- Teardown abort returns a distinct result without throwing.

## Method

- Environment and versions: Node.js 26
- Fixture: mutable in-memory storage records
- Command: `node --test feasibility/evidence/read-service.test.mjs`

## Evidence

- Source: `evidence/read-service.mjs`
- Tests: `evidence/read-service.test.mjs`
- Result: new-turn, repeat-cursor, timeout, no-active, and ended-meeting cases passed.

## Result

Status: bounded experiment

A bounded long-poll service can resolve on new storage-backed turns, time out with
an unchanged cursor, distinguish no-active and ended meetings, and avoid duplicate
turns across repeated calls.

## Invalidators

- storage change latency or lifecycle changes
- accepted maximum watch duration changes
- browser page teardown changes pending-promise semantics

## Limitations and non-claims

- This proves the service long-poll lifecycle, not native WebMCP mediation.
- A production browser may apply its own invocation lifecycle limits.

## Requirements satisfied

- D1/R15-R20: watch inputs, terminal states, no-duplicate cursors, current meeting,
  storage refresh, and successful empty completion.
