---
id: F4
status: bounded experiment
requirements:
  - D1/R16
evidence_kind: experiment
---

# F4: Metadata-only result precedence

## Question

Can D1 distinguish metadata-only meetings without contradicting R15's rule that
non-speaker terms may match parent meeting metadata for each turn?

## Acceptance criteria

- A turn qualifies only when the intended field-participation rule says it does.
- A meeting whose query is satisfied only by metadata appears once as a metadata match.
- Metadata-only classification does not create synthetic matching turns.
- A speaker filter prevents metadata-only classification.

## Method

- Environment and versions: Node.js 26
- Fixture or source revision: `evidence/F1/` synthetic search corpus
- Exact command or procedure:
  `node --test evidence/F1/search-query-engine.test.mjs`
- Negative control: an R15-first implementation evaluates every turn as matching
  when the metadata supplies the only term.

## Evidence

- Source: `evidence/F1/search-query-engine.mjs`
- Observed result: under R15 as written, `"api retry"` produces one matching turn
  for the meeting because the parent metadata satisfies the phrase for that turn.
- Independent verification: F1 preserves this as an explicit observed-result
  assertion.
- Fingerprint: `evidence/F1/receipt.json`

## Result

Status: bounded experiment

The initial R15/R16 wording conflicted. After the accepted clarification, the
F1 corpus passes 8/8 tests: mixed metadata plus turn-field matches return turns,
while metadata-only meetings return one metadata match with zero synthetic turns.

Accepted clarification:

- R15: every remaining term may match the turn's speaker or text, or parent
  meeting metadata; a turn result exists only when at least one remaining term
  matches the turn's own speaker or text.
- R16: when every remaining term is satisfied only by parent meeting metadata
  and no turn satisfies one from its own fields, return one metadata match.

## Invalidators

- D1/R15 or D1/R16 wording changes
- metadata fields change
- speaker-filter precedence changes

## Limitations and non-claims

- This does not question JavaScript's ability to implement either interpretation.
- This does not choose the production query representation.
- This does not establish query performance.

## Requirements satisfied

- D1/R16: metadata-only results and normal turn results now have an explicit,
  tested boundary.
