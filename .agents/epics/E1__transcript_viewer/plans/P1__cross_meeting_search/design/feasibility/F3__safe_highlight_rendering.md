---
id: F3
status: bounded experiment
requirements:
  - D1/R30
  - D1/R31
  - D1/R36
evidence_kind: experiment
---

# F3: Safe highlight rendering

## Question

Can the current Preact/HTM rendering path insert highlight marks around matching
plain-text ranges without interpreting caption or metadata strings as HTML?

## Acceptance criteria

- Matching text is highlighted in titles, speakers, and turn text.
- Highlighting works in light and dark themes.
- Literal `<`, `>`, quotes, tags, scripts, event attributes, and malformed markup
  remain visible text and never create elements or execute handlers.
- Overlapping tokens and quoted phrases produce deterministic non-nested marks.
- Empty, Unicode, and case-insensitive matches remain aligned to source text.
- Highlighting a jumped-to transcript preserves safe rendering and focus emphasis.
- The source string is not mutated during rendering.

## Method

- Environment and versions: Node.js 26 and VS Code Insiders Electron on Chrome 150
- Fixture or source revision: synthetic hostile caption and metadata strings
- Exact command or procedure: renderer unit fixtures plus one browser smoke probe
- Negative control: raw `innerHTML` insertion must execute or materialize the
  hostile fixture, proving the test can detect unsafe rendering

## Evidence

- Source: `evidence/F3/highlight-ranges.mjs` and
  `evidence/F3/highlight-browser.html`
- Observed result: 4/4 range tests and the real Preact DOM smoke passed
- Independent verification: `evidence/F3/receipt.json`
- Fingerprint: source, test, and browser SHA-256 values in `evidence/F3/receipt.json`

## Result

Status: bounded experiment

The range tests preserved source text, merged overlap, and handled hostile tags
and Unicode. The Preact browser fixture rendered 12 marks across light and dark
states, preserved all source text, created no unsafe elements, and executed no
hostile handler.

## Invalidators

- highlighting algorithm changes
- rendering framework changes
- allowed transcript metadata fields change
- raw HTML support is introduced

## Limitations and non-claims

- This does not prove query parsing correctness.
- This does not prove visual contrast beyond the exercised theme fixtures.
- This does not prove every browser sanitizer behavior.

## Requirements satisfied

- D1/R30-R31: visible, themed highlights render from untrusted text safely.
- D1/R36: jumped-to transcript highlights retain the same safe rendering path.
