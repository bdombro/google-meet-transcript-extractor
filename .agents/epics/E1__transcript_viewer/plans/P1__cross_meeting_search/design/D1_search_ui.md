<!-- Rule: This is a pure end-state design spec. Describe only user-observable behavior, UI states, edge cases, and non-goals. Never include code symbols, internal file paths, or implementation tradeoffs. -->
<!-- Rule: Keep this section order: Overview -> Non-Goals -> Visual Previews -> Requirements. -->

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

![S7: Transcript Scroll-to-Latest Button](./assets/generated/S7__transcript__scroll_to_latest.webp)

## Requirements

<!-- Highest requirement ID: R53 -->
<!-- Rule: Use one uppercase R<n> anchor per verifiable requirement. Assign new IDs above the marker and update it. After an outside citation or implementation handoff, never renumber or reuse IDs. Delete dropped requirements without lowering the marker. -->

### Entering and Exiting Search Mode

- <a id="R1"></a>**R1:** Typing any non-whitespace character into the search box immediately activates search mode.
- <a id="R2"></a>**R2:** Focusing or editing the search box while it already contains a query (for example, after jumping to a turn from an earlier result) re-enters search mode for that query.
- <a id="R3"></a>**R3:** Pressing `/` or `Cmd/Ctrl+K` outside an editable text field moves keyboard focus to the search box and selects any existing query.
- In search mode:
  - <a id="R4"></a>**R4:** The transcript reading pane is hidden.
  - <a id="R5"></a>**R5:** The search results feed takes its place as the scrollable main area.
  - <a id="R6"></a>**R6:** The detail header displays a search summary (for example, `Search results` and match/meeting counts).
- When the search box contains text, clicking `×` or pressing `Escape`:
  - <a id="R8"></a>**R8:** Clears the search box and resets any sidebar meeting scoping.
  - <a id="R9"></a>**R9:** Exits search mode if active (hiding search results and restoring the transcript reading pane).
  - <a id="R10"></a>**R10:** Removes all term highlights and jump-focus emphasis from the transcript.

### Query Matching Rules

- <a id="R11"></a>**R11:** Search is case-insensitive and treats whitespace-separated tokens as `AND` conditions (all tokens must be satisfied).
- <a id="R12"></a>**R12:** Quoted phrases (such as `"failure-injection"` or `"empty result sets"`) match exact contiguous text.
- <a id="R13"></a>**R13:** `speaker:<name>` terms (including quoted names such as `speaker:"Maya Chen"`) restrict matches to turns spoken by speakers whose display name contains `<name>`.
- **Cross-field matching across metadata and turns:**
  - <a id="R14"></a>**R14:** Every `speaker:<name>` term must match the turn's speaker name.
  - <a id="R15"></a>**R15:** Every remaining term (word or quoted phrase) must match in at least one of: the turn's speaker name, the turn's spoken text, or the parent meeting's metadata (title, meeting code, or meeting URL). A normal turn result must also satisfy at least one remaining term directly in the turn's speaker name or spoken text.
  - Example: querying `api retry` matches turns containing `retry` inside a meeting titled `API Design Review`, because `api` matches the meeting title and `retry` matches the turn.
- <a id="R16"></a>**R16:** If a meeting satisfies all non-`speaker:` query terms via its metadata and no turn directly satisfies any remaining term (and there is no `speaker:` filter), the meeting appears as one **Metadata match** without synthetic matching turns.
- <a id="R17"></a>**R17:** Turn boundaries and timestamps reflect the current **Merge consecutive speaker turns** setting so search matches align with displayed transcript turns.
- <a id="R51"></a>**R51:** Incomplete query syntax remains forgiving while typing: an unmatched opening quote treats the remaining query as a phrase, and `speaker:` with no name is ignored rather than preventing all matches.

### Sidebar Filtering and Multi-Select Result Scoping

- <a id="R18"></a>**R18:** While search mode is active, any meeting in the sidebar with zero matches is hidden.
- <a id="R19"></a>**R19:** Each visible sidebar meeting displays its match count (or `Metadata match`) alongside its date.
- <a id="R20"></a>**R20:** Clicking a meeting row in the sidebar during search mode toggles that meeting's selection in the search scope.
  - <a id="R21"></a>**R21:** Multiple meetings can be selected simultaneously.
  - <a id="R22"></a>**R22:** When one or more meetings are scoped, the feed hides results for unselected meetings.
  - <a id="R23"></a>**R23:** Clicking an already-selected meeting deselects it; when zero meetings are scoped (or when the user clicks `Show all matching`), the feed shows results across all matching meetings.
- <a id="R24"></a>**R24:** Per-row checkboxes remain dedicated solely to batch **Download** and **Delete**, independent of search scope selection.
- <a id="R49"></a>**R49:** When the query changes, scope selection persists for meetings that still match. Scoped meetings that no longer match are removed from the active scope; if no scoped meeting still matches, the feed returns to showing all matching meetings.
- <a id="R52"></a>**R52:** Checked batch selections on meetings hidden by a search remain intact for when the query is cleared, but batch action counts and execution include only currently visible matching meetings. Hidden checked meetings can never be downloaded or deleted by that filtered action.

### Search Results Presentation

- <a id="R25"></a>**R25:** Results in the search results feed are grouped by meeting, ordered newest-first, and filtered to the active sidebar scope (or all matching meetings when none are scoped).
- Each meeting group card:
  - <a id="R27"></a>**R27:** Meeting title, meeting date/time summary, and match count (`N matches` or `Metadata match`).
  - <a id="R28"></a>**R28:** Clicking a meeting group header exits search mode and opens that meeting in the transcript reading pane at its normal reading position while keeping the search box populated and matching terms highlighted.
  - <a id="R29"></a>**R29:** Under the header, each matching turn displays the `> ` speaker prefix, `HH:MM:SS` timestamp, and turn text.
- <a id="R30"></a>**R30:** Matched terms in meeting titles, speaker names, and turn text are highlighted cleanly in both light and dark themes.
- <a id="R31"></a>**R31:** All caption and metadata strings are rendered safely as plain text with inline highlight marks, never interpreted as raw HTML.

### Result Selection, Jump-to-Turn, and Clearing Marks

- Clicking any matching turn in the search results feed:
  - <a id="R33"></a>**R33:** Exits search mode (hiding search results and showing the transcript reading pane).
  - <a id="R34"></a>**R34:** Selects the meeting containing that turn.
  - <a id="R35"></a>**R35:** Scrolls the transcript directly to that turn (overriding default scroll-to-bottom behavior for that jump).
  - <a id="R36"></a>**R36:** Visually emphasizes the jumped-to turn and preserves term highlights across matching text in the transcript.
  - <a id="R37"></a>**R37:** Keeps the query text in the search box.

### Empty States

- <a id="R39"></a>**R39:** **No matches:** The search results feed displays `No matches for "<query>"` with a clear-search button, and the sidebar displays `No meetings match your search.`.
- <a id="R40"></a>**R40:** **No saved meetings:** The search results feed indicates there are no saved transcripts to search.

### Interaction with Other Viewer Modes and Live Updates

- <a id="R41"></a>**R41:** **Merge consecutive speaker turns toggle:** Toggling speaker merging immediately recomputes turn groupings, highlights, and match counts in both the search results feed and any highlighted jumped-to transcript.
- <a id="R42"></a>**R42:** **Live caption and storage updates:** New captions from an active call or imported/deleted meetings update the search results feed and sidebar counts live without resetting the user's scroll position.
- <a id="R50"></a>**R50:** During a live results update, the feed preserves the first fully visible meeting or result as an anchor. If that anchor disappeared, it preserves the previous pixel scroll position where possible; changing the query resets the feed to its top.
- <a id="R43"></a>**R43:** **YAML edit mode:** The search box and its `×` clear button are disabled while editing YAML so users cannot lose unsaved edits by starting or clearing a search.
- <a id="R44"></a>**R44:** **Batch selection:** Sidebar checkboxes and batch actions (`Select all`, `Download`, `Delete`) continue operating on visible matching meetings.
- <a id="R45"></a>**R45:** **Portrait view:** Users can expand the floating `controls` tab to type or clear a search, and collapse `controls` to browse search results across the full viewport height.
- <a id="R53"></a>**R53:** While the transcript reading pane is more than 24px from the bottom, a floating native down-chevron button appears near its lower-right corner. Clicking it scrolls to the latest turn, restores bottom-follow behavior, and hides the button. It does not appear in search results mode.

### Accessibility

- <a id="R46"></a>**R46:** The search results region announces updated match counts politely for screen readers (for example, `3 matches across 2 meetings`) without stealing focus from the search box while typing.
- <a id="R47"></a>**R47:** Every sidebar scope button, meeting header, matching turn result, and `×` clear button is keyboard-focusable and activatable with `Enter` or `Space`, exposing `aria-pressed` on scoped sidebar meetings.
- <a id="R48"></a>**R48:** Pressing `Escape` clears the search box whenever it contains text (unless editing YAML), exiting search mode and clearing highlights cleanly.
