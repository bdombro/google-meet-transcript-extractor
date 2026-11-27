# P2 common implementation context

## Project

Expose saved and live meeting transcript data through seven read-only WebMCP tools
from the existing zero-build viewer. Reuse P1 search and the existing storage
repository.

## Frozen boundaries

- `src/viewer/transcript-service.js` owns all bounded read, cursor, range, and
  live-watch behavior.
- `src/viewer/webmcp.js` owns tool schemas, registration, errors, and cleanup.
- `viewer.js` supplies read-only meetings access and destroys registrations.
- No WebMCP tool receives DOM control or storage writes.

## Invariants

- No new runtime dependencies or build step.
- No UI control.
- No transcript mutation.
- Explicit bounds on every list/range/watch.
- Stable meeting and caption entry IDs.
- Graceful feature absence.
- Do not run tests or checks before Phase 3.
