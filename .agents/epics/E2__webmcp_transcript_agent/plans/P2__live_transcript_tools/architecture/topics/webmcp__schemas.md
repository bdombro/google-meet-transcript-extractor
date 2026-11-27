---
id: webmcp_schemas
parent: webmcp
requirements: [D1/R4, D1/R5, D1/R6, D1/R7, D1/R8, D1/R22]
status: complete
---

# WebMCP tool schemas

## Scope

Own the seven public tool names, input contracts, output references, and limits.

## Decision

<a id="A1"></a>A1: Register exactly:
`list_transcripts`, `search_transcripts`, `get_meeting_context`,
`get_transcript_outline`, `get_transcript_context`, `get_turn_range`, and
`watch_transcript`.

<a id="A2"></a>A2: Use JSON Schema objects with explicit required fields, integer
limits, defaults, string patterns where useful, and no unconstrained object result.

<a id="A3"></a>A3: Every result shape containing turns includes meeting ID, turn ID,
timestamp, speaker, and text/snippet. Paged shapes include cursor and `hasMore`;
watch shapes include status, cursor, timeout, ended, and turns.

<a id="A4"></a>A4: Caps are list 100, search 50, outline 250, range 250, context
neighbor limit 50, recent live 50, watch batch 100, and watch wait 60 seconds.

## Alternatives considered

- Free-form input/output: rejected because WebMCP agents need structured discovery.
- UI control schemas: rejected by scope.

## Evidence

- WebMCP documented JSON Schema registration.
- F2/F3 bounded result and watch fixtures.

## Constraints and consequences

- Tool descriptions explicitly state read-only transcript access.
- Schemas are kept beside the adapter, not generated at runtime from UI code.

## Requirements covered

- D1/R4-R8 and R22.

## Limitations and non-claims

- Schema detail does not guarantee an agent chooses the intended tool.

## Open items

None.
