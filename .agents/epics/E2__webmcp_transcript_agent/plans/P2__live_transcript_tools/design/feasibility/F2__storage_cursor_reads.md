---
id: F2
status: bounded experiment
requirements:
  - D1/R5
  - D1/R6
  - D1/R9
  - D1/R10
  - D1/R12
  - D1/R13
  - D1/R14
  - D1/R21
evidence_kind: experiment
---

# F2: Storage-backed transcript reads

## Question

Can current stored meeting and entry shapes support compact list, search, context,
outline, and range reads with stable cursors?

## Acceptance criteria

- Stable IDs and timestamps survive every result shape.
- Pagination uses stable cursors.
- Search reuses the existing query engine.
- Outline and range operations preserve source order.
- Context resolves neighbors without loading a full corpus into the caller output.
- Current recording selection is deterministic.

## Method

- Environment and versions: Node.js 26
- Fixture: synthetic storage records matching current `MeetingSession` and
  `CaptionEntry` shapes
- Command: `node --test feasibility/evidence/read-service.test.mjs`

## Evidence

- Source: `evidence/read-service.mjs`
- Tests: `evidence/read-service.test.mjs`
- Result: list/search/outline/context/range fixture passed.

## Result

Status: bounded experiment

The current meeting and caption shapes support stable ordered reads, bounded
pagination, search reuse, context windows, and ranges.

## Invalidators

- transcript entry ordering or ID semantics change
- existing search engine changes
- storage shape changes

## Limitations and non-claims

- This does not prove browser-agent transport.
- This does not establish unbounded corpus performance.

## Requirements satisfied

- D1/R5-R6: stable turn references and cursors.
- D1/R9-R10: list and search over stored records.
- D1/R12-R14: context, ranges, and compact meeting context.
- D1/R21: source order and IDs survive every read shape.
