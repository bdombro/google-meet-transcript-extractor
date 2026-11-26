---
id: F1
status: bounded experiment
requirements:
  - D1/R11
  - D1/R12
  - D1/R13
  - D1/R14
  - D1/R15
  - D1/R17
  - D1/R25
  - D1/R51
evidence_kind: experiment
---

# F1: Search query engine

## Question

Can one deterministic client-side query model satisfy all documented token,
phrase, speaker, cross-field, merge, scope, and incomplete-query
semantics?

## Acceptance criteria

- Case-insensitive whitespace tokens use AND semantics.
- Quoted phrases match exact contiguous text.
- `speaker:` accepts plain and quoted names and matches only speaker names.
- Each remaining term may match a turn field or its parent meeting metadata.
- Merge-on and merge-off produce the same meeting-level truth with turn-level
  boundaries matching the displayed transcript.
- Unmatched opening quotes remain phrases through the end of the input.
- Empty `speaker:` is ignored while typing.
- Scope filtering and newest-first grouping preserve the match set.
- Fixture corpus covers punctuation, Unicode, repeated terms, cross-field
  metadata, and no-match cases.

## Method

- Environment and versions: current project Node.js test runtime
- Fixture or source revision: synthetic search corpus stored with the study
- Exact command or procedure: unit fixture runner plus table-driven cases
- Negative control: old substring-only search must fail phrase and cross-field
  acceptance cases

## Evidence

- Source: `evidence/F1/search-query-engine.mjs`
- Test: `evidence/F1/search-query-engine.test.mjs`
- Observed result: 8/8 Node.js tests pass
- Independent verification:
  `node --test evidence/F1/search-query-engine.test.mjs`
- Fingerprint: `evidence/F1/receipt.json`

## Result

Status: bounded experiment

The JavaScript spike passed token, phrase, speaker, cross-field, merge, scope,
ordering, Unicode, incomplete-input, and empty-input cases. It also exposed the
separate R15/R16 metadata-classification conflict tracked in F4.

## Invalidators

- query grammar changes
- meeting or entry schema changes
- merge-turn algorithm changes
- added fuzzy, regex, or persistence semantics

## Limitations and non-claims

- This does not establish the preferred production file layout.
- This does not establish responsiveness for an unbounded transcript corpus.
- This does not prove the UI rendering or scroll behavior.

## Requirements satisfied

- D1/R11-R15, D1/R17, and D1/R51: exact query parsing, matching, merging, and
  cross-field semantics.
- D1/R25: grouped and scoped result membership follows the proven match set.
