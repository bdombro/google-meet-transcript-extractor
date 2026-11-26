---
id: search_query
parent: search
requirements:
  - D1/R11
  - D1/R12
  - D1/R13
  - D1/R14
  - D1/R15
  - D1/R16
  - D1/R17
  - D1/R51
status: complete
---

# Search query

## Scope

Own query parsing, display-turn normalization, matching, grouping, scope projection,
and matching-term output.

## Decision

<a id="A1"></a>A1: Parse into an ordered set of `text` and `speaker` terms, where
quoted text is one exact phrase and an unmatched opening quote continues through
input end; ignore an empty `speaker:`.

<a id="A2"></a>A2: Normalize entries with the current merge setting before matching.
Each display turn keeps the first entry ID/timestamp and merged speaker text.

<a id="A3"></a>A3: Match case-insensitively with AND semantics. Speaker terms inspect
only speaker names. Other terms may inspect speaker, turn text, or parent meeting
metadata; normal turn results require at least one direct speaker/text match.

<a id="A4"></a>A4: When all non-speaker terms are metadata-backed and no turn has a
direct match, emit one metadata-only meeting result with zero matching turns.

<a id="A5"></a>A5: Group accepted turns by meeting, sort meeting groups by
`startedAt` newest-first, apply active meeting scope after matching, and retain
matched-term ranges alongside the result model.

## Alternatives considered

- Regex or fuzzy parsing: excluded by design.
- Raw substring search over serialized meetings: rejected because it cannot enforce
  speaker, phrase, metadata-only, or merge semantics.
- Persisted derived index: rejected until a measured corpus-size requirement exists.

## Evidence

- [F1 search query engine](../../design/feasibility/F1__search_query_engine.md)
- [F4 metadata-only precedence](../../design/feasibility/F4__metadata_only_precedence.md)

## Constraints and consequences

- Query parsing and matching stay pure and deterministic.
- Search result identity derives from meeting ID and display-turn ID.
- Changing merge mode recomputes all turn boundaries and result counts.
- Metadata and speaker filters remain distinct.

## Requirements covered

- D1/R11-R17: query grammar and matching semantics.
- D1/R51: incomplete-query tolerance.

## Limitations and non-claims

- The selected algorithm makes no promise for unbounded data volume.
- Search persistence, fuzzy matching, regex, and typo tolerance remain out of scope.

## Open items

None.
