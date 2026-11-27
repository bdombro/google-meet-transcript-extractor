---
id: transcripts_watch
parent: transcripts
requirements: [D1/R15, D1/R16, D1/R17, D1/R18, D1/R19, D1/R20]
status: complete
---

# Transcript watch

## Scope

Own `watch_transcript` cursor, polling, terminal state, and teardown.

## Decision

<a id="A1"></a>A1: Implement watch as a bounded long-poll promise over repeated
authoritative meeting reads. Poll every 250ms for at most a caller-specified
duration capped at 60 seconds.

<a id="A2"></a>A2: Resolve with new turns immediately, otherwise return on timeout,
ended meeting, no current meeting, explicit invalid input, or AbortSignal.

<a id="A3"></a>A3: `afterTurnId` defines continuation. Results contain only entries
after that ID and return the newest result's ID as `cursor`.

<a id="A4"></a>A4: `current` selects the newest meeting with `recording` status.
If none exists, return `meetingStatus: "none"` without treating it as an error.

## Alternatives considered

- Persistent subscribe/poll/unsubscribe state: rejected for the first slice.
- Continuous SSE/WebSocket: rejected because the viewer has no backend and
  WebMCP calls are promise-based.

## Evidence

- F3 watch long-poll.

## Constraints and consequences

- Watch uses bounded polling, not push delivery.
- Pending watch work stops on adapter destruction.
- A next call is required to continue after a timeout or batch.

## Requirements covered

- D1/R15-R20.

## Limitations and non-claims

- The browser may impose additional limits on pending tool invocations.

## Open items

None.
