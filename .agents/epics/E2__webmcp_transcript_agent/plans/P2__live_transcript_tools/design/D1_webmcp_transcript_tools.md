<!-- Rule: Pure end-state agent-tool design. Describe caller-visible behavior, outputs, lifecycle, and non-goals. -->

# D1: WebMCP Transcript Access Design

## Overview

The viewer exposes saved transcripts and the active meeting as read-only WebMCP
tools for agents following a live meeting. Agents can discover compact transcript
metadata, search prior meetings, expand exact context, scan outlines, retrieve
bounded turn ranges, and watch for newly captured turns.

The tool surface does not select, scroll, edit, or otherwise control the viewer UI.
All operations resolve through one transcript-access service so WebMCP and the
viewer use the same search and live-data semantics.

## Non-Goals

- No transcript creation, update, deletion, import, merge, or export through WebMCP.
- No viewer, sidebar, editor, focus, scroll, or mode control.
- No persisted agent sessions, subscriptions, indexes, or query state.
- No fuzzy matching or natural-language reranking in the first tool contract.
- No claim that unsupported browsers expose the tools to a native agent.

## Requirements

<!-- Highest requirement ID: R22 -->

### Registration and ownership

- <a id="R1"></a>**R1:** A viewer registers the tool set only when
  `document.modelContext` is available; unsupported contexts continue to operate
  without errors.
- <a id="R2"></a>**R2:** Tools are read-only and never mutate transcript data or
  viewer state.
- <a id="R3"></a>**R3:** The tool set is removed when the viewer controller is
  destroyed or the registering document becomes unavailable.
- <a id="R4"></a>**R4:** Each tool publishes a natural-language description,
  structured input/output schema, and read-only annotation.

### Common tool behavior

- <a id="R5"></a>**R5:** Every turn result includes stable `meetingId`, `turnId`,
  ISO-8601 timestamp, speaker, and text or bounded snippet.
- <a id="R6"></a>**R6:** Every paged or incremental result includes a cursor and
  `hasMore` or equivalent completion signal.
- <a id="R7"></a>**R7:** List, search, outline, context, and range responses enforce
  explicit caller limits and never silently return an unbounded corpus.
- <a id="R8"></a>**R8:** Invalid meeting, turn, cursor, range, or limit inputs return
  a structured tool error without changing application state.

### Saved transcript tools

- <a id="R9"></a>**R9:** `list_transcripts` returns newest-first meeting metadata,
  speaker list, caption count, recording status, and a next cursor.
- <a id="R10"></a>**R10:** `search_transcripts` accepts the existing query grammar
  plus optional speaker and date constraints, returning grouped match snippets
  with meeting and turn IDs.
- <a id="R11"></a>**R11:** `get_transcript_outline` returns a first-sentence or
  bounded preview for each selected turn in meeting order.
- <a id="R12"></a>**R12:** `get_transcript_context` expands one turn into a bounded
  number of turns before and after it.
- <a id="R13"></a>**R13:** `get_turn_range` returns complete consecutive turns by
  start/end turn IDs, start/end timestamps, or a cursor-based continuation.

### Meeting and live-follow tools

- <a id="R14"></a>**R14:** `get_meeting_context` returns title, status, started
  time, ended time, speakers, caption count, latest cursor, and a bounded recent
  turn preview for one meeting or the current recording meeting.
- <a id="R15"></a>**R15:** `watch_transcript` accepts a meeting ID or `current`, an
  optional `afterTurnId`, a result limit, and a maximum wait.
- <a id="R16"></a>**R16:** A watch resolves when at least one new turn is available,
  the maximum wait elapses, the meeting ends with no more turns, or the controller
  is destroyed.
- <a id="R17"></a>**R17:** Repeating a watch call with the returned cursor returns
  only turns after that cursor and does not duplicate already returned turns.
- <a id="R18"></a>**R18:** Watching `current` continues with the latest recording
  meeting; if none is active, the result reports `meetingStatus: "none"`.
- <a id="R19"></a>**R19:** Live watch results use the storage-backed caption data
  already captured by the extension and reflect new turns without a page reload.
- <a id="R20"></a>**R20:** A timed-out or ended watch is distinguishable from a tool
  error and still returns the unchanged cursor when no turns arrived.

### Data and result fidelity

- <a id="R21"></a>**R21:** Search, outline, context, range, and live tools preserve
  original turn order and stable caption IDs.
- <a id="R22"></a>**R22:** Transcript and caption strings remain JSON-safe text and
  are never interpreted as HTML or executable content by the adapter.
