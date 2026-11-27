# P2 WebMCP architecture

## Overview

The viewer exposes one optional WebMCP adapter over a read-only transcript service.
The service owns list, search, outline, context, range, meeting-context, and
long-poll live reads. WebMCP supplies schemas and tool registration only.

1. **Feature-detected WebMCP**
   - `document.modelContext` is optional.
   - Registration uses an AbortController and one seven-tool registry.
   - Unsupported viewers behave exactly as before.
2. **One read service**
   - One service reads `chrome.storage.local` through `listMeetings`.
   - It owns query, cursor, range, outline, current-meeting, and watch semantics.
   - Neither the adapter nor viewer UI reimplements those operations.
3. **Read-only by construction**
   - No WebMCP tool receives a write-capable storage callback.
   - The adapter has no DOM/UI controller dependency.
4. **Live following as bounded long-poll**
   - `watch_transcript` rereads authoritative storage until new turns, timeout,
     ended meeting, no active meeting, abort, or controller teardown.
   - Every result carries the latest stable cursor.
5. **Progressive delivery**
   - First target is the extension viewer and localhost preview page.
   - The initial plan does not inject tools into the Meet document.
6. **Stable structured data**
   - Every tool returns JSON-safe records with stable meeting/turn references.
   - Full turn text is available only through explicit context/range/live tools.

## Boundaries

- `src/viewer/transcript-service.js`: pure read operations over injected meeting
  reads.
- `src/viewer/webmcp.js`: WebMCP schemas, registration, tool error shaping, and
  cleanup.
- `src/viewer/viewer.js`: creates the service/adapter from existing dependencies
  and destroys it on controller teardown.
- `src/shared/storage.js`: remains the persistence source; no storage write API is
  added for WebMCP.

## Runtime flow

1. The viewer loads through the existing entry point.
2. If WebMCP exists, the viewer registers seven read tools.
3. A tool calls the transcript service.
4. The service rereads current stored meetings and returns bounded JSON.
5. A watch call long-polls the same read function until a terminal condition.
6. Destroying the viewer aborts registration and pending watch service work.

## Data and state

- Persistent: existing meeting/settings storage.
- Ephemeral: WebMCP AbortController, per-call watch state, cursor inputs.
- No subscription registry or query state persists in storage.
- Tool result cursors are stable caption IDs or meeting IDs supplied to a later call.

## Reliability and failure model

- Unsupported WebMCP: no registration, viewer remains unchanged.
- Registration failure: propagate explicitly during initialization or report a
  disabled adapter status; never present a false-success tool.
- Invalid tool input: structured error object.
- Timeout/no meeting/ended watch: successful response with state and unchanged cursor.
- Viewer teardown: abort active registrations and watch loops.

## Constraints inherited from design

- No UI control tools.
- No transcript mutation tools.
- Seven-tool read/follow surface only.
- Explicit limits and cursors.
- Stable meeting/turn references and source order.
- JSON-safe text only.
