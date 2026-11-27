---
id: transcripts_service
parent: transcripts
requirements:
  - D1/R5
  - D1/R6
  - D1/R7
  - D1/R8
  - D1/R9
  - D1/R10
  - D1/R11
  - D1/R12
  - D1/R13
  - D1/R14
  - D1/R21
  - D1/R22
status: complete
---

# Transcript service

## Scope

Own all read-only transcript operations and structured result shapes.

## Decision

<a id="A1"></a>A1: Create one `createTranscriptService({ readMeetings })` service.
It owns list, search, meeting context, outline, neighbor context, range, and live
cursor operations.

<a id="A2"></a>A2: Reuse `searchMeetings` from the P1 viewer search module with
merge disabled for stable caption-entry turn IDs.

<a id="A3"></a>A3: Use stable meeting IDs and caption entry IDs as cursors. Apply
limits and cursors consistently before serializing results.

<a id="A4"></a>A4: Return compact metadata for list/search; full text only from
context, range, or live watch operations.

<a id="A5"></a>A5: Shape invalid input failures as `{ code, message, details }`.
The service never mutates storage or catches an invalid request as a success.

## Alternatives considered

- Adapter-side parsing and paging: rejected because it duplicates P1 logic.
- Full transcript returns for every operation: rejected as poor agent efficiency.
- Opaque cursor tokens: rejected until cross-process persistence is needed.

## Evidence

- F2 storage cursor reads.
- Existing P1 `searchMeetings` implementation.

## Constraints and consequences

- Reads are snapshots; each operation rereads current meetings.
- All limits have fixed upper bounds.
- Result text remains JSON-safe strings.

## Requirements covered

- D1/R5-R14, R21-R22.

## Limitations and non-claims

- No write operations or persistence migration.
- No cross-device cursor stability guarantee beyond stable caption IDs.

## Open items

None.
