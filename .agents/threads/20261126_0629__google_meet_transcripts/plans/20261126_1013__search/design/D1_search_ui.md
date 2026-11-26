<!-- Rule: This is a pure end-state design spec. Describe only user-observable behavior, UI states, edge cases, non-goals, and settled agreements. Never include code symbols, internal file paths, or implementation tradeoffs. -->
<!-- Rule: Keep this section order: Overview -> Non-Goals -> Visual Previews -> Requirements -> Settled Agreements. -->

# D1: Transcript Viewer Search UI Design

## Overview

<!-- Rule: 2–4 sentences describing the user problem and target end-state experience. No architecture or code names. -->

Search turns the transcript viewer from a meeting-by-meeting browser into a cross-meeting lookup tool. Typing a query hides non-matching meetings in the sidebar and replaces the transcript reading pane with a dedicated search-results feed grouped by meeting and matching speaker turn.

Users can multi-select meetings in the sidebar to scope the results feed, click any matching turn to jump directly to that moment in the transcript with query highlights preserved, and clear both the query and highlights at any time using the clear (`×`) button or `Escape`.

## Non-Goals

<!-- Rule: Bullet what this design explicitly excludes so implementation stays bounded. -->

- No `Back to results` banner or multi-step browser-style view history stack after clicking a match.
- No fuzzy/typo-tolerant matching or regular-expression query syntax in this phase.
- No search persistence across browser reloads.

## Visual Previews

<!-- Rule: Keep state IDs stable and embed WebPs from ./assets/generated/ in preview-index order. -->

![S1: Active Search with Quoted Phrase and speaker: Filter](./assets/generated/S1__search__quoted_speaker.webp)

![S2: Multi-Select Sidebar Scoping and Cross-Field / Metadata Matching](./assets/generated/S2__search__scoped_cross_field.webp)

![S3: Result Selected (Search Mode Exited, Scrolled to Turn, Marks Preserved)](./assets/generated/S3__search__result_selected.webp)

![S4: No Matches Empty State](./assets/generated/S4__search__no_matches.webp)

![S5: YAML Edit Mode (Search Disabled)](./assets/generated/S5__search__yaml_edit_disabled.webp)

![S6: Portrait View (Controls Collapsed Over Full-Height Results)](./assets/generated/S6__search__portrait_search.webp)

## Requirements

<!-- Rule: Use one stable D1-R<n> anchor per verifiable requirement. Do not renumber or reuse IDs. -->

### Entering and Exiting Search Mode

- <a id="d1-r1"></a>**D1-R1:** Typing any non-whitespace character into the search box immediately activates search mode.
- <a id="d1-r2"></a>**D1-R2:** Focusing or editing the search box while it already contains a query (for example, after jumping to a turn from an earlier result) re-enters search mode for that query.
- <a id="d1-r3"></a>**D1-R3:** Pressing `/` or `Cmd/Ctrl+K` outside an editable text field moves keyboard focus to the search box and selects any existing query.
- In search mode:
  - <a id="d1-r4"></a>**D1-R4:** The transcript reading pane is hidden.
  - <a id="d1-r5"></a>**D1-R5:** The search results feed takes its place as the scrollable main area.
  - <a id="d1-r6"></a>**D1-R6:** The detail header displays a search summary (for example, `Search results` and match/meeting counts).
- When the search box contains text, clicking `×` or pressing `Escape`:
  - <a id="d1-r8"></a>**D1-R8:** Clears the search box and resets any sidebar meeting scoping.
  - <a id="d1-r9"></a>**D1-R9:** Exits search mode if active (hiding search results and restoring the transcript reading pane).
  - <a id="d1-r10"></a>**D1-R10:** Removes all term highlights and jump-focus emphasis from the transcript.

### Query Matching Rules

- <a id="d1-r11"></a>**D1-R11:** Search is case-insensitive and treats whitespace-separated tokens as `AND` conditions (all tokens must be satisfied).
- <a id="d1-r12"></a>**D1-R12:** Quoted phrases (such as `"failure-injection"` or `"empty result sets"`) match exact contiguous text.
- <a id="d1-r13"></a>**D1-R13:** `speaker:<name>` terms (including quoted names such as `speaker:"Maya Chen"`) restrict matches to turns spoken by speakers whose display name contains `<name>`.
- **Cross-field matching across metadata and turns:**
  - <a id="d1-r14"></a>**D1-R14:** Every `speaker:<name>` term must match the turn's speaker name.
  - <a id="d1-r15"></a>**D1-R15:** Every remaining term (word or quoted phrase) must match in at least one of: the turn's speaker name, the turn's spoken text, or the parent meeting's metadata (title, meeting code, or meeting URL).
  - Example: querying `api retry` matches turns containing `retry` inside a meeting titled `API Design Review`, because `api` matches the meeting title and `retry` matches the turn.
- <a id="d1-r16"></a>**D1-R16:** If a meeting satisfies all non-`speaker:` query terms via its metadata alone (with no `speaker:` filter and no individual turns matching remaining terms), the meeting appears as a **Metadata match**.
- <a id="d1-r17"></a>**D1-R17:** Turn boundaries and timestamps reflect the current **Merge consecutive speaker turns** setting so search matches align with displayed transcript turns.

### Sidebar Filtering and Multi-Select Result Scoping

- <a id="d1-r18"></a>**D1-R18:** While search mode is active, any meeting in the sidebar with zero matches is hidden.
- <a id="d1-r19"></a>**D1-R19:** Each visible sidebar meeting displays its match count (or `Metadata match`) alongside its date.
- <a id="d1-r20"></a>**D1-R20:** Clicking a meeting row in the sidebar during search mode toggles that meeting's selection in the search scope.
  - <a id="d1-r21"></a>**D1-R21:** Multiple meetings can be selected simultaneously.
  - <a id="d1-r22"></a>**D1-R22:** When one or more meetings are scoped, the feed hides results for unselected meetings.
  - <a id="d1-r23"></a>**D1-R23:** Clicking an already-selected meeting deselects it; when zero meetings are scoped (or when the user clicks `Show all matching`), the feed shows results across all matching meetings.
- <a id="d1-r24"></a>**D1-R24:** Per-row checkboxes remain dedicated solely to batch **Download** and **Delete**, independent of search scope selection.

### Search Results Presentation

- <a id="d1-r25"></a>**D1-R25:** Results in the search results feed are grouped by meeting, ordered newest-first, and filtered to the active sidebar scope (or all matching meetings when none are scoped).
- Each meeting group card:
  - <a id="d1-r27"></a>**D1-R27:** Meeting title, meeting date/time summary, and match count (`N matches` or `Metadata match`).
  - <a id="d1-r28"></a>**D1-R28:** Clicking a meeting group header exits search mode and opens that meeting in the transcript reading pane at its normal reading position while keeping the search box populated and matching terms highlighted.
  - <a id="d1-r29"></a>**D1-R29:** Under the header, each matching turn displays the `> ` speaker prefix, `HH:MM:SS` timestamp, and turn text.
- <a id="d1-r30"></a>**D1-R30:** Matched terms in meeting titles, speaker names, and turn text are highlighted cleanly in both light and dark themes.
- <a id="d1-r31"></a>**D1-R31:** All caption and metadata strings are rendered safely as plain text with inline highlight marks, never interpreted as raw HTML.

### Result Selection, Jump-to-Turn, and Clearing Marks

- Clicking any matching turn in the search results feed:
  - <a id="d1-r33"></a>**D1-R33:** Exits search mode (hiding search results and showing the transcript reading pane).
  - <a id="d1-r34"></a>**D1-R34:** Selects the meeting containing that turn.
  - <a id="d1-r35"></a>**D1-R35:** Scrolls the transcript directly to that turn (overriding default scroll-to-bottom behavior for that jump).
  - <a id="d1-r36"></a>**D1-R36:** Visually emphasizes the jumped-to turn and preserves term highlights across matching text in the transcript.
  - <a id="d1-r37"></a>**D1-R37:** Keeps the query text in the search box.

### Empty States

- <a id="d1-r39"></a>**D1-R39:** **No matches:** The search results feed displays `No matches for "<query>"` with a clear-search button, and the sidebar displays `No meetings match your search.`.
- <a id="d1-r40"></a>**D1-R40:** **No saved meetings:** The search results feed indicates there are no saved transcripts to search.

### Interaction with Other Viewer Modes and Live Updates

- <a id="d1-r41"></a>**D1-R41:** **Merge consecutive speaker turns toggle:** Toggling speaker merging immediately recomputes turn groupings, highlights, and match counts in both the search results feed and any highlighted jumped-to transcript.
- <a id="d1-r42"></a>**D1-R42:** **Live caption and storage updates:** New captions from an active call or imported/deleted meetings update the search results feed and sidebar counts live without resetting the user's scroll position.
- <a id="d1-r43"></a>**D1-R43:** **YAML edit mode:** The search box and its `×` clear button are disabled while editing YAML so users cannot lose unsaved edits by starting or clearing a search.
- <a id="d1-r44"></a>**D1-R44:** **Batch selection:** Sidebar checkboxes and batch actions (`Select all`, `Download`, `Delete`) continue operating on visible matching meetings.
- <a id="d1-r45"></a>**D1-R45:** **Portrait view:** Users can expand the floating `controls` tab to type or clear a search, and collapse `controls` to browse search results across the full viewport height.

### Accessibility

- <a id="d1-r46"></a>**D1-R46:** The search results region announces updated match counts politely for screen readers (for example, `3 matches across 2 meetings`) without stealing focus from the search box while typing.
- <a id="d1-r47"></a>**D1-R47:** Every sidebar scope button, meeting header, matching turn result, and `×` clear button is keyboard-focusable and activatable with `Enter` or `Space`, exposing `aria-pressed` on scoped sidebar meetings.
- <a id="d1-r48"></a>**D1-R48:** Pressing `Escape` clears the search box whenever it contains text (unless editing YAML), exiting search mode and clearing highlights cleanly.

## Settled Agreements

<!-- Rule: Record review decisions with links to requirements, not additional normative behavior. -->

- Keep quoted phrases and speaker filters ([D1-R12](#d1-r12), [D1-R13](#d1-r13); S1).
- Match across metadata and turns ([D1-R15](#d1-r15); S2).
- Keep query and marks after jumping, with a single clear action and no Back to results banner ([D1-R36](#d1-r36), [D1-R37](#d1-r37); S3).
- No matches and YAML-edit states stay distinct ([D1-R39](#d1-r39), [D1-R43](#d1-r43); S4 and S5).
- Portrait controls can collapse for full-height browsing ([D1-R45](#d1-r45); S6).
