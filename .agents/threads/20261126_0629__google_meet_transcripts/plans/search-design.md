# Transcript Viewer Search Design

## Overview

Search turns the transcript viewer from a meeting-by-meeting browser into a cross-meeting lookup tool. Instead of filtering only the sidebar and leaving the reader stranded at the bottom of one long transcript, typing a query replaces the reading pane with a dedicated search-results feed organized by meeting and matching speaker turn.

When a user finds the moment they were looking for and clicks a turn, the viewer opens that meeting scrolled directly to that turn while preserving the query so they can step back to the rest of the results without retyping.

---

## Visual Preview

The embedded preview below illustrates the desktop search results view (`#search-results-container`) and the jump-to-turn state when inspecting a match inside a meeting.

<div class="search-design-preview">
  <style>
    .search-design-preview {
      --sdp-bg: #f6f8fa;
      --sdp-surface: #ffffff;
      --sdp-hover: #f0f4f8;
      --sdp-border: #d0d7de;
      --sdp-text: #1f2328;
      --sdp-muted: #57606a;
      --sdp-primary: #1a73e8;
      --sdp-mark-bg: #fff3b0;
      --sdp-mark-text: #1f2328;
      --sdp-focus-ring: rgb(26 115 232 / 0.14);
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      color: var(--sdp-text);
      background: var(--sdp-bg);
      border: 1px solid var(--sdp-border);
      border-radius: 12px;
      padding: 20px;
      margin: 16px 0;
    }

    @media (prefers-color-scheme: dark) {
      .search-design-preview {
        --sdp-bg: #181a1f;
        --sdp-surface: #22262e;
        --sdp-hover: #303641;
        --sdp-border: #414956;
        --sdp-text: #eef1f6;
        --sdp-muted: #b4bccb;
        --sdp-primary: #8ab4f8;
        --sdp-mark-bg: rgb(250 204 21 / 0.24);
        --sdp-mark-text: #fef08a;
        --sdp-focus-ring: rgb(138 180 248 / 0.16);
      }
    }

    .sdp-pane-label {
      margin: 0 0 12px;
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--sdp-muted);
    }

    .sdp-shell {
      display: grid;
      grid-template-columns: 260px 1fr;
      border: 1px solid var(--sdp-border);
      border-radius: 10px;
      overflow: hidden;
      background: var(--sdp-bg);
    }

    .sdp-sidebar {
      background: var(--sdp-surface);
      border-right: 1px solid var(--sdp-border);
      padding: 14px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .sdp-search-box {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      padding: 7px 10px;
      border: 2px solid var(--sdp-primary);
      border-radius: 6px;
      background: var(--sdp-surface);
      font-size: 13px;
    }

    .sdp-clear {
      font-size: 11px;
      color: var(--sdp-muted);
      border: 1px solid var(--sdp-border);
      border-radius: 4px;
      padding: 1px 6px;
    }

    .sdp-sidebar-item {
      padding: 8px 10px;
      border-radius: 8px;
      border: 1px solid var(--sdp-border);
      font-size: 12px;
    }

    .sdp-sidebar-item.is-scoped {
      background: rgb(26 115 232 / 0.1);
      border-color: var(--sdp-primary);
    }

    .sdp-sidebar-item-title {
      font-weight: 600;
      margin-bottom: 2px;
    }

    .sdp-sidebar-item-meta {
      color: var(--sdp-muted);
      font-size: 11px;
    }

    .sdp-scope-hint {
      font-size: 11px;
      color: var(--sdp-muted);
    }

    .sdp-main {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }

    .sdp-header {
      background: var(--sdp-surface);
      border-bottom: 1px solid var(--sdp-border);
      padding: 14px 20px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }

    .sdp-header-title {
      margin: 0;
      font-size: 16px;
      font-weight: 600;
    }

    .sdp-header-sub {
      margin: 2px 0 0;
      font-size: 12px;
      color: var(--sdp-muted);
    }

    .sdp-btn {
      padding: 5px 10px;
      border-radius: 6px;
      border: 1px solid var(--sdp-border);
      background: var(--sdp-surface);
      color: var(--sdp-text);
      font-size: 12px;
    }

    .sdp-results {
      padding: 20px;
      display: flex;
      flex-direction: column;
      gap: 16px;
    }

    .sdp-group {
      background: var(--sdp-surface);
      border: 1px solid var(--sdp-border);
      border-radius: 12px;
      overflow: hidden;
    }

    .sdp-group-header {
      padding: 14px 18px;
      border-bottom: 1px solid var(--sdp-border);
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 12px;
    }

    .sdp-group-title {
      font-size: 15px;
      font-weight: 600;
      margin: 0;
    }

    .sdp-group-meta {
      font-size: 12px;
      color: var(--sdp-muted);
    }

    .sdp-match-count {
      font-size: 11px;
      font-weight: 600;
      color: var(--sdp-muted);
      white-space: nowrap;
    }

    .sdp-hit {
      padding: 14px 18px;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    .sdp-hit + .sdp-hit {
      border-top: 1px solid var(--sdp-border);
    }

    .sdp-hit:hover {
      background: var(--sdp-hover);
    }

    .sdp-hit-head {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      font-size: 12px;
    }

    .sdp-speaker {
      font-weight: 600;
    }

    .sdp-speaker-prefix {
      color: var(--sdp-muted);
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-weight: 400;
    }

    .sdp-time {
      color: var(--sdp-muted);
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 11px;
    }

    .sdp-text {
      margin: 0;
      font-size: 14px;
      line-height: 1.55;
    }

    .sdp-mark {
      background: var(--sdp-mark-bg);
      color: var(--sdp-mark-text);
      padding: 0 2px;
      border-radius: 3px;
    }

    .sdp-jump-card {
      margin-top: 18px;
      background: var(--sdp-surface);
      border: 1px solid var(--sdp-border);
      border-radius: 12px;
      overflow: hidden;
    }

    .sdp-jump-banner {
      padding: 10px 18px;
      border-bottom: 1px solid var(--sdp-border);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      font-size: 12px;
      color: var(--sdp-muted);
    }

    .sdp-turn-focused {
      background: var(--sdp-focus-ring);
      box-shadow: inset 3px 0 0 var(--sdp-primary);
    }

    @media (max-width: 680px) {
      .sdp-shell {
        grid-template-columns: 1fr;
      }
      .sdp-sidebar {
        border-right: 0;
        border-bottom: 1px solid var(--sdp-border);
      }
    }
  </style>

  <p class="sdp-pane-label">State 1: Active Search with Multi-Select Sidebar Scope (Only Matching Meetings Shown in Sidebar)</p>
  <div class="sdp-shell">
    <aside class="sdp-sidebar">
      <div class="sdp-search-box">
        <span>staging retry</span>
        <span class="sdp-clear">Esc</span>
      </div>
      <div class="sdp-scope-hint">2 matching meetings · click to scope results</div>
      <div class="sdp-sidebar-item is-scoped">
        <div class="sdp-sidebar-item-title">Product Team Sync</div>
        <div class="sdp-sidebar-item-meta">Mar 10, 2026 · 2 matches · Scoped</div>
      </div>
      <div class="sdp-sidebar-item">
        <div class="sdp-sidebar-item-title">API Design Review</div>
        <div class="sdp-sidebar-item-meta">Mar 8, 2026 · 1 match</div>
      </div>
    </aside>

    <section class="sdp-main">
      <header class="sdp-header">
        <div>
          <h3 class="sdp-header-title">Search results</h3>
          <p class="sdp-header-sub">2 matches in 1 scoped meeting for “staging retry”</p>
        </div>
        <span class="sdp-btn">Show all matching</span>
      </header>

      <div class="sdp-results">
        <article class="sdp-group">
          <div class="sdp-group-header">
            <div>
              <h4 class="sdp-group-title">Product Team Sync</h4>
              <div class="sdp-group-meta">March 10, 2026 · 3:00 PM–3:30 PM</div>
            </div>
            <span class="sdp-match-count">2 matches</span>
          </div>
          <div class="sdp-hit">
            <div class="sdp-hit-head">
              <span class="sdp-speaker"><span class="sdp-speaker-prefix">&gt; </span>Priya Shah</span>
              <span class="sdp-time">15:06:00</span>
            </div>
            <p class="sdp-text">
              That aligns with what I saw in <mark class="sdp-mark">staging</mark>. The <mark class="sdp-mark">retry</mark> behavior is stable now, and the logs have enough context to debug failures.
            </p>
          </div>
          <div class="sdp-hit">
            <div class="sdp-hit-head">
              <span class="sdp-speaker"><span class="sdp-speaker-prefix">&gt; </span>Jordan Ellis</span>
              <span class="sdp-time">15:12:00</span>
            </div>
            <p class="sdp-text">
              Agreed. I can verify the <mark class="sdp-mark">retry</mark> edge case before lunch, then pair on the final <mark class="sdp-mark">staging</mark> check.
            </p>
          </div>
        </article>
      </div>
    </section>
  </div>

  <p class="sdp-pane-label" style="margin-top: 18px;">State 2: Result Selected (Search Mode Exited, Meeting Selected &amp; Scrolled to Turn, Query Preserved)</p>
  <div class="sdp-jump-card">
    <div class="sdp-jump-banner">
      <span><strong>Product Team Sync</strong> · jumped to match (search input still holds “staging retry”)</span>
      <span class="sdp-btn">← Back to results</span>
    </div>
    <div class="sdp-hit">
      <div class="sdp-hit-head">
        <span class="sdp-speaker"><span class="sdp-speaker-prefix">&gt; </span>Jordan Ellis</span>
        <span class="sdp-time">15:04:00</span>
      </div>
      <p class="sdp-text">Thanks. I reviewed the API changes this morning. There is one edge case around empty result sets, but it should be a small fix.</p>
    </div>
    <div class="sdp-hit sdp-turn-focused">
      <div class="sdp-hit-head">
        <span class="sdp-speaker"><span class="sdp-speaker-prefix">&gt; </span>Priya Shah</span>
        <span class="sdp-time">15:06:00</span>
      </div>
      <p class="sdp-text">
        That aligns with what I saw in <mark class="sdp-mark">staging</mark>. The <mark class="sdp-mark">retry</mark> behavior is stable now, and the logs have enough context to debug failures.
      </p>
    </div>
    <div class="sdp-hit">
      <div class="sdp-hit-head">
        <span class="sdp-speaker"><span class="sdp-speaker-prefix">&gt; </span>Leo Martin</span>
        <span class="sdp-time">15:08:00</span>
      </div>
      <p class="sdp-text">I am still working through the import flow. The main path is done; today I am covering partial failures and checking the user-facing messages.</p>
    </div>
  </div>
</div>

---

## End-State Behavior

### 1. Entering and Exiting Search Mode

- Typing any non-whitespace character into the search box immediately activates search mode.
- Pressing `/` or `Cmd/Ctrl+K` outside an editable text field moves keyboard focus to the search box and selects any existing query.
- In search mode:
  - The reading container (`#transcript-scroll-container`) is hidden.
  - The search results container (`#search-results-container`) takes its place as the scrollable main area.
  - The detail header displays a search summary (for example, `Search results` and total match/meeting counts) alongside a clear-search control.
- Clearing the search box (manually, via its clear button, via `Clear search`, or by pressing `Escape` while search is active) exits search mode, hides `#search-results-container`, and restores `#transcript-scroll-container` with the user's prior scroll position preserved.

### 2. Query Matching Rules

- Search is case-insensitive and splits whitespace-separated words into terms that must all match (`AND` semantics).
  - Example: `staging retry` matches turns or meetings containing both `staging` and `retry` in any order, even when non-adjacent.
- Quoted phrases (`"empty result sets"`) match exact contiguous text.
- A `speaker:<name>` filter term narrows matches to turns spoken by speakers whose display name contains `<name>` (supporting quoted names such as `speaker:"Maya Chen"`).
- Matches are evaluated across:
  - **Meeting metadata:** meeting title, meeting code, and meeting URL.
  - **Transcript turns:** respecting the current **Merge consecutive speaker turns** setting so displayed turn boundaries and timestamps match what the user sees in the transcript view.
- A turn matches when all query terms are satisfied across that turn's speaker name and spoken text (or when meeting metadata satisfies terms not matched in individual turns, so searching a meeting title still surfaces that meeting).

### 3. Sidebar Filtering & Multi-Select Result Scoping

- While search mode is active, any meeting in the sidebar with zero matches is hidden.
- Each visible meeting in the sidebar displays its match count alongside its date.
- Clicking a meeting row in the sidebar during search mode toggles whether that meeting is selected as a search scope filter (instead of leaving search mode):
  - Multiple meetings can be selected simultaneously to narrow `#search-results-container` to just those meetings.
  - Meetings not currently selected in the sidebar have their results hidden in `#search-results-container`.
  - Clicking an already-selected meeting deselects it; when no meetings are scoped (or when the user activates `Show all matching`), `#search-results-container` shows results across all matching meetings.
  - The per-row checkboxes remain dedicated to batch **Download** / **Delete** so filtering search results never modifies batch action selections.

### 4. Search Results Presentation

- Results in `#search-results-container` are grouped by meeting, ordered newest-first (matching the sidebar order), and scoped to the currently selected sidebar meetings (or all matching meetings when none are scoped).
- Each meeting group card displays:
  - Meeting title, clickable meeting date/time summary, and a match count badge (`N matches`, or `Metadata match` when only title/code/URL matched).
  - Clicking a meeting group header exits search mode and opens that meeting in `#transcript-scroll-container` at its normal reading position while keeping the search input text intact.
  - Under the header, each matching turn is rendered with the `> ` speaker prefix, `HH:MM:SS` timestamp, and turn text.
- Every matched term within speaker names, meeting titles, and turn text is visually highlighted in both light and dark themes.
- Caption and metadata text are always rendered safely as plain text with inline highlight spans, never interpreted as HTML.

### 5. Jump-to-Turn and Preserved Search Input

- Clicking any matching turn in `#search-results-container`:
  - Exits search mode (`#search-results-container` is hidden and `#transcript-scroll-container` is shown).
  - Selects the meeting containing that turn.
  - Scrolls `#transcript-scroll-container` directly to the selected turn (overriding the default scroll-to-bottom behavior for that navigation).
  - Visually emphasizes the target turn and highlights matched query terms within the transcript until the query is cleared or another meeting is opened normally.
  - **Does not clear the search input:** the query remains in the search box and a `← Back to results` control appears in the meeting header (alongside refocusing/editing the search input) so the user can jump back into `#search-results-container` with their query and sidebar scope intact, or press `Escape` / clear the input to leave search completely.

### 6. Empty and Error States

- **No matches:** `#search-results-container` displays a clear empty state (`No matches for "<query>"`) along with a one-click action to clear the search.
- **No saved meetings:** When no transcripts are saved, `#search-results-container` clearly states that there are no saved transcripts to search.
- **Metadata-only match:** When a query matches a meeting's title, code, or URL without matching any individual spoken turn, the meeting card still appears in `#search-results-container` labeled as a metadata match so clicking it opens the meeting.

### 7. Interaction with Other Viewer Modes and Live Updates

- **Merge consecutive speaker turns toggle:** Toggling speaker merging while in search mode immediately recomputes turn groupings, match highlights, and match counts in `#search-results-container`.
- **Live caption and storage updates:** When an active Google Meet session records new captions or another tab imports/deletes meetings while search mode is active, `#search-results-container` updates live to reflect new matches or removed meetings without losing scroll position unless the user has scrolled elsewhere.
- **YAML edit mode:** Typing into search is disabled (or prompts/cancels only explicitly) while unsaved YAML edits are open so users cannot accidentally discard an active edit session.
- **Batch selection:** Sidebar checkboxes and batch actions (`Select all`, `Download`, `Delete`) continue operating on the filtered matching meetings during search.
- **Portrait view:** In portrait orientation, the floating `controls` tab remains accessible; users can open controls to enter or clear a search query, then collapse controls to browse `#search-results-container` across the full viewport height.

### 8. Accessibility

- `#search-results-container` announces updated match counts politely for screen readers (for example, `12 matches across 3 meetings`) without stealing focus from the search input while typing.
- Every sidebar scope button, meeting header, and matching turn result is keyboard-focusable, exposes selection state (`aria-pressed` for scoped sidebar meetings), and is activatable with `Enter` or `Space`.
- Pressing `Escape` from a jumped-to transcript returns to `#search-results-container`; pressing `Escape` in `#search-results-container` clears search and returns to `#transcript-scroll-container`.
