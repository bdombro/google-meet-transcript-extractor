---
id: F2
status: bounded experiment
requirements:
  - D1/R28
  - D1/R35
  - D1/R36
  - D1/R41
  - D1/R42
  - D1/R50
  - D1/R53
evidence_kind: experiment
---

# F2: Live results and scroll anchoring

## Question

Can the existing Preact viewer preserve result and transcript position while
search grouping changes, captions append, meetings update, and a selected result
jumps to a merged transcript turn?

## Acceptance criteria

- Selecting a result opens the correct meeting and scrolls the exact displayed
  turn into view despite the viewer's normal scroll-to-bottom behavior.
- A jumped-to turn receives a temporary focus emphasis.
- Query highlights survive the transition.
- Toggling consecutive-speaker merging recomputes result turn identities and
  jump targets deterministically.
- Live insertion before or inside the visible result list retains the first fully
  visible result as an anchor.
- When the anchor disappears, the previous pixel scroll position is preserved
  where possible.
- Changing the query resets the result feed to the top.
- In transcript mode, moving more than 24px above the bottom shows the native
  scroll-to-latest button; clicking it moves to the latest turn, restores
  bottom-follow behavior, and hides the button.
- Storage refreshes do not steal keyboard focus.
- Repeated live updates do not duplicate or reorder result identities.

## Method

- Environment and versions: VS Code Insiders Electron, Chrome 150, vendored Preact 11.2
- Fixture or source revision: synthetic meetings with known result anchors
- Exact command or procedure: isolated browser fixture with scripted storage,
  merge, selection, and insertion events
- Negative control: one reload-driven implementation must lose anchor position or
  focus, demonstrating that the experiment observes the required distinction

## Evidence

- Source: `evidence/F2/live-results-scroll.html`
- Observed result: anchor, fallback, focus, live insertion, merge identity, header
  open, jump, and scroll-to-latest checks passed
- Independent verification: browser receipt in `evidence/F2/receipt.json`
- Fingerprint: `evidence/F2/receipt.json`

## Result

Status: bounded experiment

The Preact browser fixture retained the visible result at a 0px offset delta,
retained the fallback pixel position at 0px delta, preserved focus, kept repeated
live items unique, retained stable merge IDs, opened a meeting at normal position,
jumped to the selected turn, and showed/hid the 24px scroll-to-latest control.

## Invalidators

- Preact or HTM version changes
- viewer scroll-container structure changes
- meeting turn identity algorithm changes
- merge-turn algorithm changes
- browser layout or history behavior changes materially

## Limitations and non-claims

- This does not establish query correctness or search performance.
- This does not establish a screen reader's announcement behavior.
- This proves only the exercised browser and fixture size.

## Requirements satisfied

- D1/R28 and D1/R35-R36: exit, select, jump, and emphasize a selected result.
- D1/R41-R42 and D1/R50: merge and live-update recomputation retain deterministic
  result identity and scroll context.
- D1/R53: transcript scroll proximity controls button visibility and click-to-latest
  restores bottom-follow.
