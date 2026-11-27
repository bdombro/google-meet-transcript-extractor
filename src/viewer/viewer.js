/**
 * @fileoverview Full-page Preact + HTM transcript viewer for browsing, searching,
 * previewing, editing, importing, downloading, and deleting saved Google Meet
 * transcripts.
 *
 * All DOM, storage, and confirmation dependencies are injectable via
 * `initViewer(deps)` so module import has zero side effects in Node tests.
 */

import { html, render } from '../vendor/htm-preact.mjs';
import { useLayoutEffect, useRef, useState } from '../vendor/preact-hooks.mjs';
import { createTranscriptService } from './transcript-service.js';
import { registerTranscriptWebMcpTools } from './webmcp.js';
import {
  listMeetings,
  getSettings,
  saveSettings,
  upsertMeetings,
  deleteMeeting,
  deleteMeetings,
  clearAllMeetings,
} from '../shared/storage.js';
import {
  renderMeetingYaml,
  formatMeetingFilename,
  formatTimestamp,
  resolveTimeZone,
  parseMeetingYaml,
} from '../shared/yaml.js';
import {
  parseSearchQuery,
  searchMeetings,
  splitHighlightedText,
} from './search.js';

/**
 * @typedef {import('../shared/types.js').MeetingSession} MeetingSession
 * @typedef {import('../shared/types.js').ExtensionSettings} ExtensionSettings
 * @typedef {import('../shared/storage.js').StorageArea} StorageArea
 */

/**
 * @typedef {Object} YamlExport
 * @property {string} filename - Filesystem-safe `.yaml` filename for the meeting.
 * @property {string} yaml - Rendered YAML transcript document.
 */

/**
 * @typedef {Object} ViewerDependencies
 * @property {Document} [doc] - Document object used to query and update viewer elements.
 * @property {StorageArea} [storageArea] - Storage area override for reading/writing meetings and settings.
 * @property {{ addListener: Function, removeListener?: Function }} [storageOnChanged] - `chrome.storage.onChanged` event target.
 * @property {{ writeText: (text: string) => Promise<void> }} [clipboard] - Clipboard API for copying YAML.
 * @property {(message: string) => boolean} [confirmFn] - Confirmation prompt function for destructive actions.
 * @property {(filename: string, content: string, mimeType?: string) => void} [downloadFile] - File download handler.
 * @property {(ms: number) => Promise<void>} [sleep] - Delay helper used between staggered multi-file downloads.
 * @property {number} [downloadDelayMs] - Delay in ms between consecutive multi-file downloads.
 * @property {(input: string, init?: RequestInit) => Promise<Response>} [fetchImpl] - Fetch implementation for downloading the JSON Schema.
 * @property {string} [schemaUrl] - URL for the transcript JSON Schema file.
 * @property {{ registerTool: Function } | null} [modelContext] - Optional WebMCP model context override.
 */

/**
 * @typedef {Object} ViewerController
 * @property {() => Promise<void>} refresh - Reloads meetings and settings from storage and re-renders the UI.
 * @property {(files: Array<{ name?: string, text: () => Promise<string> }> | FileList) => Promise<MeetingSession[]>} importFiles - Imports `.yaml` files into storage and refreshes the UI.
 * @property {() => void} destroy - Detaches registered event and storage listeners.
 * @property {() => { meetings: MeetingSession[], settings: ExtensionSettings, selectedId: string | null, checkedIds: string[], query: string, scopedMeetingIds: string[], selectedResult: { meetingId: string, turnId: string | null } | null, importFailures: Array<{ name: string, reason: string }> }} getState - Returns a snapshot of current viewer state.
 */

/**
 * Filters meeting sessions case-insensitively by `title`, `meetingCode`, or any
 * caption entry's `speaker` or `text`. Returns all meetings when `query` is empty
 * or contains only whitespace.
 *
 * @param {MeetingSession[] | null | undefined} meetings - List of saved meeting sessions.
 * @param {string | null | undefined} query - Search query string.
 * @returns {MeetingSession[]} Matching meeting sessions in their original order.
 */
export function filterMeetings(meetings, query) {
  if (!Array.isArray(meetings)) return [];
  if (typeof query !== 'string' || query.trim() === '') return meetings.slice();
  return searchMeetings(meetings, query).map((group) => group.meeting);
}

/**
 * Builds the `.yaml` export filename and rendered YAML content for a meeting
 * session using the supplied extension settings.
 *
 * @param {MeetingSession} meeting - Meeting session to export.
 * @param {Partial<ExtensionSettings>} [settings] - Settings controlling YAML rendering (e.g. `mergeSameSpeaker`).
 * @returns {YamlExport} Object containing `filename` and `yaml`.
 */
export function buildYamlExport(meeting, settings = {}) {
  return {
    filename: formatMeetingFilename(meeting),
    yaml: renderMeetingYaml(meeting, {
      mergeSameSpeaker: settings?.mergeSameSpeaker ?? true,
    }),
  };
}

/**
 * Formats a concise human-readable metadata line for the selected meeting header.
 *
 * @param {MeetingSession} meeting - Selected meeting session.
 * @returns {string} Summary metadata string.
 */
function formatMeetingMetaSuffix(meeting) {
  const started = meeting.startedAt ? new Date(meeting.startedAt).toLocaleString() : '—';
  const count = Array.isArray(meeting.entries) ? meeting.entries.length : 0;
  const entryLabel = count === 1 ? '1 caption' : `${count} captions`;
  const status = meeting.status || 'unknown';
  return `${started} • ${entryLabel} • ${status}`;
}

/**
 * Triggers a browser file download for the given filename and text content.
 *
 * @param {Document} doc - Document used to create the temporary anchor element.
 * @param {string} filename - Suggested download filename.
 * @param {string} content - File text content.
 */
function defaultDownloadFile(doc, filename, content, mimeType = 'application/yaml;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = doc.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  doc.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

/**
 * Builds deduplicated display turns for the selected meeting.
 *
 * @param {import('../shared/types.js').CaptionEntry[]} entries
 * @param {boolean} mergeSameSpeaker
 * @returns {Array<{ key: string, speaker: string, text: string, timestamp: string }>}
 */
function buildDisplayTurns(entries, mergeSameSpeaker) {
  const turns = [];
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    if (!entry || typeof entry.text !== 'string' || entry.text.trim() === '') {
      continue;
    }
    const speaker =
      typeof entry.speaker === 'string' && entry.speaker.trim() !== ''
        ? entry.speaker.trim()
        : 'Unknown';
    const text = entry.text.trim();
    const key = entry.id || `${entry.timestamp || 'unknown'}_${index}`;
    const last = turns[turns.length - 1];
    if (mergeSameSpeaker && last?.speaker === speaker) {
      last.text += ` ${text}`;
    } else {
      turns.push({
        key,
        speaker,
        text,
        timestamp: typeof entry.timestamp === 'string' ? entry.timestamp : '',
      });
    }
  }
  return turns;
}

/**
 * Resolves the effective selected meeting ID against the active filter query.
 *
 * @param {MeetingSession[]} meetings
 * @param {string} query
 * @param {string | null} preferredId
 * @returns {string | null}
 */
function resolveEffectiveSelectedId(meetings, query, preferredId) {
  const filtered = filterMeetings(meetings, query);
  if (filtered.length === 0) {
    return null;
  }
  if (preferredId && filtered.some((m) => m.id === preferredId)) {
    return preferredId;
  }
  return filtered[0].id;
}

function renderHighlightedText(source, matchedTerms, className = '') {
  return splitHighlightedText(source, matchedTerms).map((part) =>
    part.type === 'mark'
      ? html`<mark class=${className}>${part.value}</mark>`
      : part.value,
  );
}

function findSearchAnchor(container, key) {
  const visit = (node) => {
    if (node?.nodeType === 1) {
      if (node.getAttribute?.('data-search-key') === key) return node;
      for (const child of node.childNodes ?? []) {
        const found = visit(child);
        if (found) return found;
      }
    }
    return null;
  };
  return visit(container);
}

function captureSearchAnchor(container) {
  if (!container) return null;
  const viewportTop = container.getBoundingClientRect?.().top ?? 0;
  const viewportBottom = viewportTop + container.clientHeight;
  const nodes = [];
  const visit = (node) => {
    if (node?.nodeType === 1) {
      const key = node.getAttribute?.('data-search-key');
      if (key) nodes.push(node);
      for (const child of node.childNodes ?? []) visit(child);
    }
  };
  visit(container);

  const fullyVisible = nodes.find((node) => {
    const rect = node.getBoundingClientRect?.();
    return rect && rect.top >= viewportTop && rect.bottom <= viewportBottom;
  });
  if (!fullyVisible) {
    return { scrollTop: container.scrollTop, key: null, offset: 0 };
  }
  const rect = fullyVisible.getBoundingClientRect();
  return {
    scrollTop: container.scrollTop,
    key: fullyVisible.getAttribute('data-search-key'),
    offset: rect.top - viewportTop,
  };
}

/**
 * Sidebar with search, merge toggle, batch selection, import, clear all, and meeting rows.
 */
function Sidebar({
  extensionVersionText,
  meetingsCount,
  filteredMeetings,
  visibleMeetingIds,
  query,
  searchActive,
  scopedMeetingIds,
  matchCounts,
  mergeSameSpeaker,
  isEditing,
  selectedId,
  checkedIds,
  importBtnLabel,
  importInputRef,
  searchInputRef,
  selectAllRef,
  onImportClick,
  onImportChange,
  onClearAll,
  onSearchInput,
  onSearchFocus,
  onClearSearch,
  onShowAllMatches,
  onMergeToggle,
  onSelectAllChange,
  onDownloadSelected,
  onDeleteSelected,
  onToggleMeetingCheck,
  onSelectMeeting,
}) {
  const visibleIds = visibleMeetingIds ?? new Set(filteredMeetings.map((meeting) => meeting.id));
  const checkedCount = Array.from(checkedIds).filter((id) => visibleIds.has(id)).length;
  const filteredCheckedCount = filteredMeetings.filter((m) => checkedIds.has(m.id)).length;
  const allFilteredChecked =
    filteredMeetings.length > 0 && filteredCheckedCount === filteredMeetings.length;
  const someFilteredChecked =
    filteredCheckedCount > 0 && filteredCheckedCount < filteredMeetings.length;

  useLayoutEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someFilteredChecked;
    }
  }, [someFilteredChecked]);

  return html`
    <aside class="sidebar" aria-label="Saved meetings">
      <header class="sidebar-header">
        <div>
          <h1 class="app-title">Transcripts</h1>
          <p id="extension-version" class="extension-version">${extensionVersionText}</p>
        </div>
        <div class="sidebar-header-actions">
          <button
            id="import-yaml-btn"
            type="button"
            class="btn btn-secondary btn-sm"
            title="Import .yaml transcript files"
            onClick=${onImportClick}
          >
            ${importBtnLabel}
          </button>
          <input
            ref=${importInputRef}
            id="import-yaml-input"
            type="file"
            accept=".yaml,.yml,application/yaml,text/yaml"
            multiple
            hidden
            onChange=${onImportChange}
          />
          <button
            id="clear-all-btn"
            type="button"
            class="btn btn-danger-outline btn-sm"
            title="Delete all saved transcripts"
            disabled=${meetingsCount === 0}
            onClick=${onClearAll}
          >
            Clear All
          </button>
        </div>
      </header>

      <div class="sidebar-controls">
        <label class="sr-only" for="search-input">Search transcripts</label>
        <div class="search-input-wrap">
          <input
            ref=${searchInputRef}
            id="search-input"
            type="search"
            class="search-input"
            placeholder="Search title, code, speaker, or text..."
            autocomplete="off"
            value=${query}
            disabled=${isEditing}
            onInput=${onSearchInput}
            onFocus=${onSearchFocus}
          />
          <button
            id="search-clear-btn"
            type="button"
            class="search-clear-btn"
            aria-label="Clear search"
            title="Clear search"
            hidden=${query.trim() === ''}
            disabled=${isEditing}
            onClick=${onClearSearch}
          >
            ×
          </button>
        </div>

        ${searchActive && scopedMeetingIds.size > 0
          ? html`
              <button
                type="button"
                class="btn btn-secondary btn-sm show-all-matches-btn"
                onClick=${onShowAllMatches}
              >
                Show all matching
              </button>
            `
          : null}

        <label class="toggle-row" for="merge-speaker-toggle">
          <input
            id="merge-speaker-toggle"
            type="checkbox"
            checked=${Boolean(mergeSameSpeaker)}
            disabled=${isEditing}
            onChange=${onMergeToggle}
          />
          <span>Merge consecutive speaker turns</span>
        </label>

        <div class="selection-bar">
          <label class="toggle-row" for="select-all-checkbox">
            <input
              ref=${selectAllRef}
              id="select-all-checkbox"
              type="checkbox"
              disabled=${filteredMeetings.length === 0}
              checked=${allFilteredChecked}
              indeterminate=${someFilteredChecked}
              onChange=${onSelectAllChange}
            />
            <span id="selected-count">
              ${checkedCount > 0 ? `${checkedCount} selected` : 'Select all'}
            </span>
          </label>
          <div class="selection-actions">
            <button
              id="download-selected-btn"
              type="button"
              class="btn btn-secondary btn-sm"
              disabled=${checkedCount === 0}
              onClick=${onDownloadSelected}
            >
              ${checkedCount > 0 ? `Download (${checkedCount})` : 'Download'}
            </button>
            <button
              id="delete-selected-btn"
              type="button"
              class="btn btn-danger-outline btn-sm"
              disabled=${checkedCount === 0}
              onClick=${onDeleteSelected}
            >
              ${checkedCount > 0 ? `Delete (${checkedCount})` : 'Delete'}
            </button>
          </div>
        </div>
      </div>

      <ul id="meeting-list" class="meeting-list" aria-label="Meeting list">
        ${filteredMeetings.length === 0
          ? html`
              <li class="meeting-list-empty">
                ${meetingsCount === 0 ? 'No saved meetings yet.' : 'No meetings match your search.'}
              </li>
            `
          : filteredMeetings.map((meeting) => {
              const title = meeting.title || meeting.meetingCode || 'Untitled Meeting';
              const isRecording = meeting.status === 'recording';
              const dateStr = meeting.startedAt
                ? new Date(meeting.startedAt).toLocaleDateString()
                : 'Unknown date';
              const lineCount = Array.isArray(meeting.entries) ? meeting.entries.length : 0;
              return html`
                <li key=${meeting.id}>
                  <div class="meeting-row">
                    <input
                      type="checkbox"
                      class="meeting-checkbox"
                      checked=${checkedIds.has(meeting.id)}
                      aria-label=${`Select ${title}`}
                      onChange=${(event) =>
                        onToggleMeetingCheck(meeting.id, Boolean(event?.target?.checked))}
                    />
                    <button
                      type="button"
                      class=${[
                        'meeting-item',
                        meeting.id === selectedId && !searchActive ? 'is-selected' : '',
                        searchActive && scopedMeetingIds.has(meeting.id)
                          ? 'is-search-scoped'
                          : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      data-session-id=${meeting.id}
                      data-meeting-id=${meeting.id}
                      aria-pressed=${searchActive ? String(scopedMeetingIds.has(meeting.id)) : undefined}
                      onClick=${() => onSelectMeeting(meeting.id)}
                    >
                      <div class="meeting-item-top">
                        <span class="meeting-item-title">${title}</span>
                        <span class=${`status-badge ${isRecording ? 'is-recording' : 'is-ended'}`}>
                          ${isRecording ? 'REC' : 'Ended'}
                        </span>
                      </div>
                      <div class="meeting-item-sub">
                        <span>${dateStr}</span>
                        ${searchActive
                          ? html`<span class="meeting-match-count">${matchCounts.get(meeting.id)}</span>`
                          : html`<span>${`${lineCount} lines`}</span>`}
                      </div>
                    </button>
                  </div>
                </li>
              `;
            })}
      </ul>
    </aside>
  `;
}

/**
 * Hamburger menu for per-meeting YAML and export actions.
 */
function ActionsMenu({
  isEditing,
  isMenuOpen,
  hasSelection,
  copyBtnLabel,
  schemaBtnLabel,
  actionsMenuBtnRef,
  actionsMenuRef,
  onMenuToggle,
  onEdit,
  onCopy,
  onDownload,
  onDownloadSchema,
  onDelete,
}) {
  return html`
    <div class="actions-menu-container">
      <button
        ref=${actionsMenuBtnRef}
        id="actions-menu-btn"
        type="button"
        class="btn btn-secondary btn-icon"
        aria-label="Meeting actions"
        aria-haspopup="menu"
        aria-expanded=${String(isMenuOpen)}
        aria-controls="actions-menu"
        title="Actions"
        hidden=${isEditing}
        onClick=${onMenuToggle}
      >
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path
            d="M2.5 4h11M2.5 8h11M2.5 12h11"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
          />
        </svg>
      </button>
      <div
        ref=${actionsMenuRef}
        id="actions-menu"
        class="actions-menu"
        role="menu"
        aria-labelledby="actions-menu-btn"
        hidden=${!isMenuOpen}
      >
        <button
          id="edit-yaml-btn"
          type="button"
          class="actions-menu-item"
          role="menuitem"
          disabled=${!hasSelection}
          onClick=${onEdit}
        >
          Edit YAML
        </button>
        <button
          id="copy-yaml-btn"
          type="button"
          class="actions-menu-item"
          role="menuitem"
          disabled=${!hasSelection}
          onClick=${onCopy}
        >
          ${copyBtnLabel}
        </button>
        <button
          id="download-yaml-btn"
          type="button"
          class="actions-menu-item"
          role="menuitem"
          disabled=${!hasSelection}
          onClick=${onDownload}
        >
          Download
        </button>
        <button
          id="download-schema-btn"
          type="button"
          class="actions-menu-item"
          role="menuitem"
          onClick=${onDownloadSchema}
        >
          ${schemaBtnLabel}
        </button>
        <div class="actions-menu-divider" role="separator"></div>
        <button
          id="delete-meeting-btn"
          type="button"
          class="actions-menu-item actions-menu-item-danger"
          role="menuitem"
          disabled=${!hasSelection}
          onClick=${onDelete}
        >
          Delete
        </button>
      </div>
    </div>
  `;
}

/**
 * Main detail pane header showing meeting title, metadata/join link, and actions.
 */
function DetailHeader({
  meetingsCount,
  selected,
  searchActive,
  searchSummary,
  isEditing,
  isMenuOpen,
  copyBtnLabel,
  schemaBtnLabel,
  actionsMenuBtnRef,
  actionsMenuRef,
  onSaveEdit,
  onCancelEdit,
  onMenuToggle,
  onEdit,
  onCopy,
  onDownload,
  onDownloadSchema,
  onDelete,
}) {
  let titleText;
  if (searchActive) {
    titleText = 'Search results';
  } else if (!selected) {
    titleText = meetingsCount === 0 ? 'No transcripts saved' : 'No matching meeting';
  } else {
    titleText = selected.title || selected.meetingCode || 'Untitled Meeting';
  }

  let metaContent;
  if (searchActive) {
    metaContent = searchSummary;
  } else if (!selected) {
    metaContent =
      meetingsCount === 0
        ? 'Join a Google Meet call with captions enabled to start recording.'
        : 'Try adjusting your search query or select a meeting from the sidebar.';
  } else {
    const suffix = formatMeetingMetaSuffix(selected);
    metaContent = selected.url
      ? html`
          <a
            class="meeting-meta-join"
            href=${selected.url}
            target="_blank"
            rel="noreferrer"
          >join</a>${` • ${suffix}`}
        `
      : `— • ${suffix}`;
  }

  return html`
    <header class="detail-header">
      <div class="detail-heading">
        <h2 id="meeting-title" class="meeting-title">${titleText}</h2>
        <p id="meeting-meta" class="meeting-meta">${metaContent}</p>
      </div>

      <div class="detail-actions">
        <button
          id="save-yaml-btn"
          type="button"
          class="btn btn-primary"
          hidden=${!isEditing}
          onClick=${onSaveEdit}
        >
          Save
        </button>
        <button
          id="cancel-edit-btn"
          type="button"
          class="btn btn-secondary"
          hidden=${!isEditing}
          onClick=${onCancelEdit}
        >
          Cancel
        </button>
        <${ActionsMenu}
          isEditing=${isEditing}
          isMenuOpen=${isMenuOpen}
          hasSelection=${Boolean(selected)}
          copyBtnLabel=${copyBtnLabel}
          schemaBtnLabel=${schemaBtnLabel}
          actionsMenuBtnRef=${actionsMenuBtnRef}
          actionsMenuRef=${actionsMenuRef}
          onMenuToggle=${onMenuToggle}
          onEdit=${onEdit}
          onCopy=${onCopy}
          onDownload=${onDownload}
          onDownloadSchema=${onDownloadSchema}
          onDelete=${onDelete}
        />
      </div>
    </header>
  `;
}

function SearchResults({
  groups,
  query,
  meetingsCount,
  containerRef,
  onClearSearch,
  onSelectGroup,
  onSelectTurn,
}) {
  const matchCount = groups.reduce((total, group) => total + group.matchCount, 0);
  const metadataCount = groups.filter((group) => group.metadataMatch).length;
  const meetingLabel = `${groups.length} meeting${groups.length === 1 ? '' : 's'}`;
  const matchLabel = `${matchCount} match${matchCount === 1 ? '' : 'es'}`;
  const metadataLabel = `${metadataCount} metadata match${metadataCount === 1 ? '' : 'es'}`;
  const summary = metadataCount > 0
    ? matchCount > 0
      ? `${matchLabel} and ${metadataLabel} across ${meetingLabel}`
      : `${metadataLabel} across ${meetingLabel}`
    : `${matchLabel} across ${meetingLabel}`;

  return html`
    <section
      ref=${containerRef}
      id="search-results-container"
      class="search-results-container"
      aria-label="Search results"
    >
      <div id="search-results-live" class="search-results-summary" role="status" aria-live="polite">
        ${summary}
      </div>
      ${groups.length === 0
        ? html`
            <div class="search-results-empty">
              <p>
                ${meetingsCount === 0
                  ? 'No saved transcripts to search.'
                  : `No matches for "${query}"`}
              </p>
              ${meetingsCount > 0
                ? html`
                    <button type="button" class="btn btn-secondary" onClick=${onClearSearch}>
                      Clear search
                    </button>
                  `
                : null}
            </div>
          `
        : html`
            <div class="search-result-groups">
              ${groups.map((group) => {
                const meeting = group.meeting;
                const title = meeting.title || meeting.meetingCode || 'Untitled Meeting';
                const started = meeting.startedAt
                  ? new Date(meeting.startedAt).toLocaleString()
                  : 'Date unavailable';
                const countLabel = group.metadataMatch
                  ? 'Metadata match'
                  : `${group.matchCount} match${group.matchCount === 1 ? '' : 'es'}`;
                return html`
                  <article
                    key=${meeting.id}
                    class=${`search-result-group${group.metadataMatch ? ' is-metadata-match' : ''}`}
                    data-search-key=${`meeting:${meeting.id}`}
                  >
                    <button
                      type="button"
                      class="search-result-group-header"
                      data-meeting-id=${meeting.id}
                      onClick=${() => onSelectGroup(meeting.id)}
                    >
                      <span class="search-result-title">
                        ${renderHighlightedText(title, group.matchedTerms, 'search-result-highlight')}
                      </span>
                      <span class="search-result-date">${started}</span>
                      <span class="search-result-match-count">${countLabel}</span>
                    </button>
                    ${group.metadataMatch
                      ? html`
                          <p class="search-result-metadata">
                            Metadata match ·
                            ${renderHighlightedText(
                              [meeting.meetingCode, meeting.url].filter(Boolean).join(' · '),
                              group.matchedTerms,
                              'search-result-highlight',
                            )}
                          </p>
                        `
                      : group.turns.map((turn) => html`
                          <button
                            key=${turn.key}
                            type="button"
                            class="search-result-turn"
                            data-search-key=${`turn:${meeting.id}:${turn.key}`}
                            data-meeting-id=${meeting.id}
                            data-turn-id=${turn.key}
                            onClick=${() => onSelectTurn(meeting.id, turn.key)}
                          >
                            <span class="search-result-turn-header">
                              <strong class="search-result-speaker">
                                ${renderHighlightedText(
                                  `> ${turn.speaker}`,
                                  group.matchedTerms,
                                  'search-result-highlight',
                                )}
                              </strong>
                              <time
                                class="search-result-time"
                                datetime=${turn.timestamp || undefined}
                              >
                                ${formatTimestamp(turn.timestamp)}
                              </time>
                            </span>
                            <span class="search-result-text">
                              ${renderHighlightedText(
                                turn.text,
                                group.matchedTerms,
                                'search-result-highlight',
                              )}
                            </span>
                          </button>
                        `)}
                  </article>
                `;
              })}
            </div>
          `}
    </section>
  `;
}

/**
 * Floating portrait-mode controls toggle tab.
 */
function PortraitBar({ showPortraitControls, onPortraitToggle }) {
  const label = showPortraitControls ? 'Hide controls' : 'Show controls';
  return html`
    <div class="portrait-bar">
      <button
        id="portrait-toggle-btn"
        type="button"
        class="portrait-tab-btn"
        aria-label=${label}
        title=${label}
        aria-expanded=${String(showPortraitControls)}
        onClick=${onPortraitToggle}
      >
        <span>controls</span>
        <svg
          class="portrait-tab-caret"
          width="12"
          height="12"
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M3.5 6L8 10.5L12.5 6"
            stroke="currentColor"
            stroke-width="1.75"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </button>
    </div>
  `;
}

/**
 * Safe plain-text transcript reading pane with keyed speaker turns.
 */
function TranscriptPreview({
  meetingsCount,
  selected,
  isEditing,
  mergeSameSpeaker,
  matchedTerms,
  selectedTurnId,
}) {
  if (!selected) {
    return html`
      <div id="transcript-preview" class="transcript-preview" hidden=${isEditing}>
        ${meetingsCount === 0 ? 'No transcripts captured yet.' : 'No meeting selected.'}
      </div>
    `;
  }

  const entries = Array.isArray(selected.entries) ? selected.entries : [];
  const turns = buildDisplayTurns(entries, mergeSameSpeaker);
  const speakers = [
    ...new Set(
      entries
        .map((entry) => (typeof entry?.speaker === 'string' ? entry.speaker.trim() : ''))
        .filter(Boolean),
    ),
  ];
  const timeZone = resolveTimeZone();
  const started = selected.startedAt ? new Date(selected.startedAt) : null;
  const ended = selected.endedAt ? new Date(selected.endedAt) : null;
  const date = started
    ? started.toLocaleDateString(undefined, {
        month: 'long',
        day: 'numeric',
        year: 'numeric',
      })
    : 'Date unavailable';
  const startTime = started
    ? started.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
    : null;
  const endTime = ended
    ? ended.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
    : null;
  const timeRange = startTime ? `${startTime}${endTime ? `–${endTime}` : ''}` : 'Time unavailable';

  return html`
    <div id="transcript-preview" class="transcript-preview" hidden=${isEditing}>
      <p class="meeting-summary">${`${date} · ${timeRange} · ${timeZone}`}</p>
      <p class="speaker-summary">
        ${speakers.length
          ? `${speakers.length} speaker${speakers.length === 1 ? '' : 's'}: ${speakers.join(', ')}`
          : 'No speakers captured'}
      </p>
      ${selected.url
        ? html`
            <a class="meeting-url" href=${selected.url} target="_blank" rel="noreferrer">
              ${selected.url}
            </a>
          `
        : null}
      ${turns.length === 0
        ? html`<p class="transcript-empty">No captions captured yet.</p>`
        : html`
            <ol class="transcript-turns" aria-label="Transcript turns">
              ${turns.map((turn) => html`
                <li
                  key=${turn.key}
                  class=${turn.key === selectedTurnId
                    ? 'transcript-turn transcript-jump-focus'
                    : 'transcript-turn'}
                  data-meeting-id=${selected.id}
                  data-turn-id=${turn.key}
                  data-search-key=${`transcript:${selected.id}:${turn.key}`}
                  tabindex=${turn.key === selectedTurnId ? '-1' : undefined}
                >
                  <div class="transcript-turn-header">
                    <strong class="transcript-speaker">
                      ${renderHighlightedText(
                        turn.speaker,
                        matchedTerms,
                        'search-result-highlight',
                      )}
                    </strong>
                    <time class="transcript-time" datetime=${turn.timestamp || undefined}>
                      ${formatTimestamp(turn.timestamp, { timeZone })}
                    </time>
                  </div>
                  <p class="transcript-text">
                    ${renderHighlightedText(turn.text, matchedTerms, 'search-result-highlight')}
                  </p>
                </li>
              `)}
            </ol>
          `}
    </div>
  `;
}

/**
 * Validated raw YAML editor panel.
 */
function YamlEditorPanel({ isEditing, editorError, editorRef }) {
  return html`
    <div id="yaml-editor-panel" class="yaml-editor-panel" hidden=${!isEditing}>
      <label class="yaml-editor-label" for="yaml-editor">YAML</label>
      <textarea
        ref=${editorRef}
        id="yaml-editor"
        class="yaml-editor"
        aria-describedby="yaml-editor-error"
        aria-invalid=${editorError ? 'true' : undefined}
        spellcheck="false"
      ></textarea>
      <p id="yaml-editor-error" class="yaml-editor-error" role="alert" hidden=${!editorError}>
        ${editorError}
      </p>
    </div>
  `;
}

/**
 * Root Preact application component for the transcript viewer.
 */
function ViewerApp({
  doc,
  initialMeetings,
  initialSettings,
  currentExtensionVersion,
  storageArea,
  clipboard,
  confirmFn,
  downloadFile,
  sleep,
  downloadDelayMs,
  fetchImpl,
  schemaUrl,
  bridgeRef,
}) {
  const [meetings, setMeetings] = useState(initialMeetings);
  const [settings, setSettings] = useState(initialSettings);
  const [selectedMeetingId, setSelectedMeetingId] = useState(() =>
    resolveEffectiveSelectedId(initialMeetings, '', initialMeetings[0]?.id ?? null),
  );
  const [checkedMeetingIds, setCheckedMeetingIds] = useState(() => new Set());
  const [query, setQuery] = useState('');
  const [scopedMeetingIds, setScopedMeetingIds] = useState(() => new Set());
  const [importFailures, setImportFailures] = useState([]);
  const [isEditing, setIsEditing] = useState(false);
  const [selectedResult, setSelectedResult] = useState(null);
  const [showScrollToLatest, setShowScrollToLatest] = useState(false);
  const [editorError, setEditorError] = useState('');
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [showPortraitControls, setShowPortraitControls] = useState(false);
  const [importBtnLabel, setImportBtnLabel] = useState('Import .yaml');
  const [copyBtnLabel, setCopyBtnLabel] = useState('Copy YAML');
  const [schemaBtnLabel, setSchemaBtnLabel] = useState('Download Schema');

  // Authoritative refs keep async handlers, getState(), and doc listeners free of stale closures.
  const meetingsRef = useRef(meetings);
  const settingsRef = useRef(settings);
  const selectedIdRef = useRef(selectedMeetingId);
  const checkedIdsRef = useRef(checkedMeetingIds);
  const queryRef = useRef(query);
  const scopedMeetingIdsRef = useRef(scopedMeetingIds);
  const selectedResultRef = useRef(selectedResult);
  const isEditingRef = useRef(isEditing);
  const importFailuresRef = useRef(importFailures);
  const isMenuOpenRef = useRef(isMenuOpen);
  const renderedMeetingIdRef = useRef(null);
  const prevEditingRef = useRef(false);
  const previousSearchActiveRef = useRef(false);
  const previousSearchQueryRef = useRef('');
  const pendingJumpKeyRef = useRef(null);

  const previewContainerRef = useRef(null);
  const searchResultsContainerRef = useRef(null);
  const searchInputRef = useRef(null);
  const editorRef = useRef(null);
  const importInputRef = useRef(null);
  const selectAllRef = useRef(null);
  const actionsMenuBtnRef = useRef(null);
  const actionsMenuRef = useRef(null);

  const copyResetTimerRef = useRef(null);
  const importResetTimerRef = useRef(null);
  const schemaResetTimerRef = useRef(null);

  meetingsRef.current = meetings;
  settingsRef.current = settings;
  selectedIdRef.current = selectedMeetingId;
  checkedIdsRef.current = checkedMeetingIds;
  queryRef.current = query;
  scopedMeetingIdsRef.current = scopedMeetingIds;
  selectedResultRef.current = selectedResult;
  isEditingRef.current = isEditing;
  importFailuresRef.current = importFailures;
  isMenuOpenRef.current = isMenuOpen;

  const hasQuery = query.trim() !== '';
  const searchActive = hasQuery && !isEditing && selectedResult === null;
  const allSearchGroups = hasQuery
    ? searchMeetings(meetings, query, {
        mergeSameSpeaker: Boolean(settings.mergeSameSpeaker),
      })
    : [];
  const visibleSearchGroups =
    scopedMeetingIds.size > 0
      ? allSearchGroups.filter((group) => scopedMeetingIds.has(group.meeting.id))
      : allSearchGroups;
  const filteredMeetings = hasQuery
    ? allSearchGroups.map((group) => group.meeting)
    : meetings;
  const visibleMeetingIds = new Set(filteredMeetings.map((meeting) => meeting.id));
  const matchCounts = new Map(
    allSearchGroups.map((group) => [
      group.meeting.id,
      group.metadataMatch
        ? 'Metadata match'
        : `${group.matchCount} match${group.matchCount === 1 ? '' : 'es'}`,
    ]),
  );
  const selected =
    meetings.find((m) => m.id === selectedMeetingId) ??
    null;
  const searchMatchCount = visibleSearchGroups.reduce(
    (total, group) => total + group.matchCount,
    0,
  );
  const metadataMatchCount = visibleSearchGroups.filter((group) => group.metadataMatch).length;
  const searchMatchLabel = `${searchMatchCount} match${searchMatchCount === 1 ? '' : 'es'}`;
  const searchMeetingLabel = `${visibleSearchGroups.length} meeting${
    visibleSearchGroups.length === 1 ? '' : 's'
  }`;
  const searchSummary = metadataMatchCount > 0
    ? searchMatchCount > 0
      ? `${searchMatchLabel} and ${metadataMatchCount} metadata match${
          metadataMatchCount === 1 ? '' : 'es'
        } across ${searchMeetingLabel}`
      : `${metadataMatchCount} metadata match${
          metadataMatchCount === 1 ? '' : 'es'
        } across ${searchMeetingLabel}`
    : `${searchMatchLabel} across ${searchMeetingLabel}`;
  const matchedTerms = parseSearchQuery(query).map((term) => term.value);

  // Measure bottom proximity before Preact commits DOM changes so live updates only follow when at bottom.
  const containerEl = previewContainerRef.current;
  const wasAtTranscriptBottom =
    !containerEl ||
    containerEl.scrollHeight - containerEl.clientHeight - containerEl.scrollTop <= 24;

  const searchAnchor = previousSearchActiveRef.current
    ? captureSearchAnchor(searchResultsContainerRef.current)
    : null;

  useLayoutEffect(() => {
    if (searchActive) {
      setShowScrollToLatest(false);
      const resultsEl = searchResultsContainerRef.current;
      if (resultsEl) {
        if (previousSearchQueryRef.current !== query) {
          resultsEl.scrollTop = 0;
        } else if (searchAnchor?.key) {
          const anchor = findSearchAnchor(resultsEl, searchAnchor.key);
          const rect = anchor?.getBoundingClientRect?.();
          const containerRect = resultsEl.getBoundingClientRect?.();
          if (rect && containerRect) {
            resultsEl.scrollTop += rect.top - containerRect.top - searchAnchor.offset;
          } else if (searchAnchor.scrollTop != null) {
            resultsEl.scrollTop = searchAnchor.scrollTop;
          }
        } else if (searchAnchor?.scrollTop != null) {
          resultsEl.scrollTop = searchAnchor.scrollTop;
        }
      }
      previousSearchActiveRef.current = true;
      previousSearchQueryRef.current = query;
      return;
    }

    previousSearchActiveRef.current = false;
    previousSearchQueryRef.current = query;
    const el = previewContainerRef.current;
    if (!selected) {
      if (el) el.scrollTop = 0;
      renderedMeetingIdRef.current = null;
      return;
    }
    if (isEditing) {
      return;
    }
    const jumpTarget = pendingJumpKeyRef.current
      ? findSearchAnchor(el, pendingJumpKeyRef.current)
      : null;
    pendingJumpKeyRef.current = null;
    const meetingChanged = renderedMeetingIdRef.current !== selected.id;
    if (el && jumpTarget) {
      jumpTarget.scrollIntoView?.({ block: 'center' });
      jumpTarget.focus?.({ preventScroll: true });
      setShowScrollToLatest(true);
    } else if (el && (meetingChanged || wasAtTranscriptBottom)) {
      el.scrollTop = el.scrollHeight;
      setShowScrollToLatest(false);
    }
    renderedMeetingIdRef.current = selected.id;
  });

  useLayoutEffect(() => {
    if (isEditing && !prevEditingRef.current) {
      editorRef.current?.focus?.();
    }
    prevEditingRef.current = isEditing;
  }, [isEditing]);

  useLayoutEffect(() => {
    function handleDocumentClick(event) {
      if (!isMenuOpenRef.current) return;
      const target = event?.target;
      if (
        target &&
        (actionsMenuBtnRef.current?.contains?.(target) || actionsMenuRef.current?.contains?.(target))
      ) {
        return;
      }
      isMenuOpenRef.current = false;
      setIsMenuOpen(false);
    }

    function handleDocumentKeyDown(event) {
      if (event?.key === 'Escape' && isMenuOpenRef.current) {
        isMenuOpenRef.current = false;
        setIsMenuOpen(false);
        actionsMenuBtnRef.current?.focus?.();
        event.preventDefault?.();
        return;
      }

      const target = event?.target;
      const isEditable =
        target?.isContentEditable ||
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(target?.tagName);
      const isSearchShortcut =
        (!isEditable && event?.key === '/') ||
        (!isEditable &&
          event?.key?.toLowerCase() === 'k' &&
          (event?.metaKey || event?.ctrlKey));
      if (isSearchShortcut && !isEditingRef.current) {
        event?.preventDefault?.();
        selectedResultRef.current = null;
        setSelectedResult(null);
        searchInputRef.current?.focus?.();
        searchInputRef.current?.select?.();
        return;
      }

      if (
        event?.key === 'Escape' &&
        !isEditingRef.current &&
        queryRef.current.trim() !== ''
      ) {
        event?.preventDefault?.();
        clearSearch();
      }
    }

    doc.addEventListener?.('click', handleDocumentClick);
    doc.addEventListener?.('keydown', handleDocumentKeyDown);

    return () => {
      doc.removeEventListener?.('click', handleDocumentClick);
      doc.removeEventListener?.('keydown', handleDocumentKeyDown);
      if (copyResetTimerRef.current) {
        clearTimeout(copyResetTimerRef.current);
        copyResetTimerRef.current = null;
      }
      if (importResetTimerRef.current) {
        clearTimeout(importResetTimerRef.current);
        importResetTimerRef.current = null;
      }
      if (schemaResetTimerRef.current) {
        clearTimeout(schemaResetTimerRef.current);
        schemaResetTimerRef.current = null;
      }
    };
  }, [doc]);

  function flushRender() {
    return new Promise((resolve) => queueMicrotask(resolve));
  }

  function leaveEditMode() {
    setIsEditing(false);
    setEditorError('');
    if (editorRef.current) {
      editorRef.current.value = '';
    }
  }

  async function refresh(preferredSelectedId) {
    const [loadedMeetings, loadedSettings] = await Promise.all([
      listMeetings(storageArea),
      getSettings(storageArea),
    ]);

    const validIds = new Set(loadedMeetings.map((m) => m.id));
    const nextChecked = new Set();
    for (const id of checkedIdsRef.current) {
      if (validIds.has(id)) {
        nextChecked.add(id);
      }
    }
    const refreshedGroups =
      queryRef.current.trim() === ''
        ? []
        : searchMeetings(loadedMeetings, queryRef.current, {
            mergeSameSpeaker: Boolean(loadedSettings.mergeSameSpeaker),
          });
    const refreshedMatches = new Set(
      refreshedGroups.map((group) => group.meeting.id),
    );
    const nextScope = new Set(
      Array.from(scopedMeetingIdsRef.current).filter((id) => refreshedMatches.has(id)),
    );
    const nextSelectedResult =
      selectedResultRef.current &&
      validIds.has(selectedResultRef.current.meetingId)
        ? selectedResultRef.current
        : null;

    const candidateId =
      preferredSelectedId !== undefined ? preferredSelectedId : selectedIdRef.current;
    const nextSelectedId = resolveEffectiveSelectedId(
      loadedMeetings,
      queryRef.current,
      candidateId,
    );

    meetingsRef.current = loadedMeetings;
    settingsRef.current = loadedSettings;
    checkedIdsRef.current = nextChecked;
    scopedMeetingIdsRef.current = nextScope;
    selectedResultRef.current = nextSelectedResult;
    selectedIdRef.current = nextSelectedId;

    setMeetings(loadedMeetings);
    setSettings(loadedSettings);
    setCheckedMeetingIds(nextChecked);
    setScopedMeetingIds(nextScope);
    setSelectedResult(nextSelectedResult);
    setSelectedMeetingId(nextSelectedId);
    await flushRender();
  }

  async function importFiles(files) {
    leaveEditMode();
    const fileList = Array.from(files ?? []);
    const failures = [];
    if (fileList.length === 0) {
      importFailuresRef.current = [];
      setImportFailures([]);
      return [];
    }

    /** @type {MeetingSession[]} */
    const parsedSessions = [];
    for (const file of fileList) {
      if (!file || typeof file.text !== 'function') {
        failures.push({
          name: typeof file?.name === 'string' ? file.name : 'Unnamed file',
          reason: 'File is not readable',
        });
        continue;
      }
      try {
        const content = await file.text();
        const baseName = typeof file.name === 'string' ? file.name.replace(/\.[^.]+$/, '') : '';
        const session = parseMeetingYaml(content, {
          fallbackTitle: baseName || 'Imported Meeting',
          currentExtensionVersion,
        });
        parsedSessions.push(session);
      } catch (error) {
        failures.push({
          name: typeof file.name === 'string' ? file.name : 'Unnamed file',
          reason: error instanceof Error ? error.message : 'Unable to parse YAML',
        });
      }
    }

    importFailuresRef.current = failures;
    setImportFailures(failures);

    if (parsedSessions.length > 0) {
      await upsertMeetings(parsedSessions, storageArea);
      await refresh(parsedSessions[0].id);
    } else {
      await flushRender();
    }

    return parsedSessions;
  }

  bridgeRef.current = {
    refresh: () => refresh(),
    importFiles,
    getState: () => ({
      meetings: meetingsRef.current.slice(),
      settings: { ...settingsRef.current },
      selectedId: selectedIdRef.current,
      checkedIds: Array.from(checkedIdsRef.current),
      query: queryRef.current,
      scopedMeetingIds: Array.from(scopedMeetingIdsRef.current),
      selectedResult: selectedResultRef.current
        ? { ...selectedResultRef.current }
        : null,
      importFailures: importFailuresRef.current.map((failure) => ({ ...failure })),
    }),
  };

  function handleImportClick() {
    importInputRef.current?.click?.();
  }

  async function handleImportChange() {
    const inputEl = importInputRef.current;
    if (!inputEl?.files?.length) {
      return;
    }
    try {
      const imported = await importFiles(inputEl.files);
      const importedCount = imported.length;
      const skippedCount = importFailuresRef.current.length;
      let label;
      if (skippedCount === 0) {
        label = importedCount === 1 ? 'Imported 1 file' : `Imported ${importedCount} files`;
      } else if (importedCount === 0) {
        label = `Skipped ${skippedCount} file${skippedCount === 1 ? '' : 's'}`;
      } else {
        label = `Imported ${importedCount}, skipped ${skippedCount}`;
      }
      setImportBtnLabel(label);
      if (importResetTimerRef.current) {
        clearTimeout(importResetTimerRef.current);
      }
      importResetTimerRef.current = setTimeout(() => {
        importResetTimerRef.current = null;
        setImportBtnLabel('Import .yaml');
      }, 2500);
    } finally {
      inputEl.value = '';
    }
  }

  function handleSelectAllChange(event) {
    const checked = Boolean(event?.target?.checked);
    const visibleIds = getVisibleMeetingIds();
    const next = new Set(checkedIdsRef.current);
    if (checked) {
      for (const id of visibleIds) {
        next.add(id);
      }
    } else {
      for (const id of visibleIds) {
        next.delete(id);
      }
    }
    checkedIdsRef.current = next;
    setCheckedMeetingIds(next);
  }

  function getVisibleMeetingIds() {
    if (queryRef.current.trim() === '') {
      return new Set(meetingsRef.current.map((meeting) => meeting.id));
    }
    return new Set(
      searchMeetings(meetingsRef.current, queryRef.current, {
        mergeSameSpeaker: Boolean(settingsRef.current.mergeSameSpeaker),
      }).map((group) => group.meeting.id),
    );
  }

  function handleToggleMeetingCheck(meetingId, checked) {
    const next = new Set(checkedIdsRef.current);
    if (checked) {
      next.add(meetingId);
    } else {
      next.delete(meetingId);
    }
    checkedIdsRef.current = next;
    setCheckedMeetingIds(next);
  }

  function handleSelectMeeting(meetingId) {
    if (queryRef.current.trim() !== '' && selectedResultRef.current === null) {
      const nextScope = new Set(scopedMeetingIdsRef.current);
      if (nextScope.has(meetingId)) {
        nextScope.delete(meetingId);
      } else {
        nextScope.add(meetingId);
      }
      scopedMeetingIdsRef.current = nextScope;
      setScopedMeetingIds(nextScope);
      return;
    }

    leaveEditMode();
    selectedIdRef.current = meetingId;
    setSelectedMeetingId(meetingId);
  }

  async function handleDownloadSelected() {
    const visibleIds = getVisibleMeetingIds();
    const selectedMeetings = meetingsRef.current.filter(
      (m) => checkedIdsRef.current.has(m.id) && visibleIds.has(m.id),
    );
    if (selectedMeetings.length === 0) return;

    for (let i = 0; i < selectedMeetings.length; i += 1) {
      const { filename, yaml } = buildYamlExport(selectedMeetings[i], settingsRef.current);
      downloadFile(filename, yaml);
      if (i < selectedMeetings.length - 1 && downloadDelayMs > 0) {
        await sleep(downloadDelayMs);
      }
    }
  }

  async function handleDeleteSelected() {
    const visibleIds = getVisibleMeetingIds();
    const idsToDelete = meetingsRef.current
      .filter((m) => checkedIdsRef.current.has(m.id) && visibleIds.has(m.id))
      .map((m) => m.id);
    if (idsToDelete.length === 0) return;

    const label =
      idsToDelete.length === 1
        ? '1 selected transcript'
        : `${idsToDelete.length} selected transcripts`;
    if (!confirmFn(`Delete ${label}?`)) {
      return;
    }

    await deleteMeetings(idsToDelete, storageArea);
    const next = new Set(checkedIdsRef.current);
    for (const id of idsToDelete) {
      next.delete(id);
    }
    checkedIdsRef.current = next;
    setCheckedMeetingIds(next);
    await refresh();
  }

  function handleSearchInput(event) {
    if (isEditingRef.current) return;
    leaveEditMode();
    const nextQuery = event?.target?.value ?? '';
    const groups =
      nextQuery.trim() === ''
        ? []
        : searchMeetings(meetingsRef.current, nextQuery, {
            mergeSameSpeaker: Boolean(settingsRef.current.mergeSameSpeaker),
          });
    const matchingIds = new Set(groups.map((group) => group.meeting.id));
    const nextScope = new Set(
      Array.from(scopedMeetingIdsRef.current).filter((id) => matchingIds.has(id)),
    );
    queryRef.current = nextQuery;
    scopedMeetingIdsRef.current = nextScope;
    selectedResultRef.current = null;
    const nextSelectedId = resolveEffectiveSelectedId(
      meetingsRef.current,
      nextQuery,
      selectedIdRef.current,
    );
    selectedIdRef.current = nextSelectedId;
    setQuery(nextQuery);
    setScopedMeetingIds(nextScope);
    setSelectedResult(null);
    setSelectedMeetingId(nextSelectedId);
  }

  function handleSearchFocus() {
    if (isEditingRef.current || queryRef.current.trim() === '') return;
    selectedResultRef.current = null;
    setSelectedResult(null);
  }

  function clearSearch() {
    if (isEditingRef.current) return;
    const nextSelectedId = resolveEffectiveSelectedId(
      meetingsRef.current,
      '',
      selectedIdRef.current,
    );
    queryRef.current = '';
    scopedMeetingIdsRef.current = new Set();
    selectedResultRef.current = null;
    selectedIdRef.current = nextSelectedId;
    pendingJumpKeyRef.current = null;
    setQuery('');
    setScopedMeetingIds(new Set());
    setSelectedResult(null);
    setSelectedMeetingId(nextSelectedId);
  }

  function handleShowAllMatches() {
    scopedMeetingIdsRef.current = new Set();
    setScopedMeetingIds(new Set());
  }

  function handleSelectResultGroup(meetingId) {
    const result = { meetingId, turnId: null };
    selectedIdRef.current = meetingId;
    selectedResultRef.current = result;
    pendingJumpKeyRef.current = null;
    setSelectedMeetingId(meetingId);
    setSelectedResult(result);
  }

  function handleSelectResultTurn(meetingId, turnId) {
    const result = { meetingId, turnId };
    selectedIdRef.current = meetingId;
    selectedResultRef.current = result;
    pendingJumpKeyRef.current = `transcript:${meetingId}:${turnId}`;
    setSelectedMeetingId(meetingId);
    setSelectedResult(result);
  }

  async function handleMergeToggle(event) {
    if (isEditingRef.current) return;
    const checked = Boolean(event?.target?.checked);
    const updated = await saveSettings({ mergeSameSpeaker: checked }, storageArea);
    settingsRef.current = updated;
    setSettings(updated);
    const matchingIds = new Set(
      searchMeetings(meetingsRef.current, queryRef.current, {
        mergeSameSpeaker: Boolean(updated.mergeSameSpeaker),
      }).map((group) => group.meeting.id),
    );
    const nextScope = new Set(
      Array.from(scopedMeetingIdsRef.current).filter((id) => matchingIds.has(id)),
    );
    scopedMeetingIdsRef.current = nextScope;
    setScopedMeetingIds(nextScope);
  }

  function handleTranscriptScroll(event) {
    if (searchActive || isEditing) return;
    const el = event?.currentTarget ?? event?.target;
    const distance = el
      ? el.scrollHeight - el.clientHeight - el.scrollTop
      : 0;
    setShowScrollToLatest(distance > 24);
  }

  function handleScrollToLatest() {
    const el = previewContainerRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    setShowScrollToLatest(false);
  }

  function handleMenuToggle(event) {
    event?.stopPropagation?.();
    const next = !isMenuOpenRef.current;
    isMenuOpenRef.current = next;
    setIsMenuOpen(next);
  }

  function handlePortraitToggle() {
    setShowPortraitControls((prev) => !prev);
  }

  function handleEdit() {
    const currentSelected = meetingsRef.current.find((m) => m.id === selectedIdRef.current);
    if (!currentSelected || !editorRef.current) return;

    isMenuOpenRef.current = false;
    setIsMenuOpen(false);
    editorRef.current.value = renderMeetingYaml(currentSelected, { mergeSameSpeaker: false });
    setEditorError('');
    setIsEditing(true);
  }

  async function handleSaveEdit() {
    const currentSelected = meetingsRef.current.find((m) => m.id === selectedIdRef.current);
    if (!currentSelected || !editorRef.current) return;

    try {
      const parsed = parseMeetingYaml(editorRef.current.value, {
        fallbackTitle: currentSelected.title,
        currentExtensionVersion,
      });
      const edited = {
        ...parsed,
        id: currentSelected.id,
        meetingCode: parsed.meetingCode || currentSelected.meetingCode,
        extensionVersion:
          parsed.extensionVersion ||
          currentExtensionVersion ||
          currentSelected.extensionVersion,
      };
      await upsertMeetings([edited], storageArea);
      leaveEditMode();
      await refresh();
    } catch (error) {
      setEditorError(error instanceof Error ? error.message : 'Unable to save YAML');
    }
  }

  function handleCancelEdit() {
    leaveEditMode();
  }

  async function handleCopy() {
    const currentSelected = meetingsRef.current.find((m) => m.id === selectedIdRef.current);
    if (!currentSelected) return;

    isMenuOpenRef.current = false;
    setIsMenuOpen(false);
    if (!clipboard?.writeText) return;

    const { yaml } = buildYamlExport(currentSelected, settingsRef.current);
    await clipboard.writeText(yaml);

    setCopyBtnLabel('Copied!');
    if (copyResetTimerRef.current) {
      clearTimeout(copyResetTimerRef.current);
    }
    copyResetTimerRef.current = setTimeout(() => {
      copyResetTimerRef.current = null;
      setCopyBtnLabel('Copy YAML');
    }, 1500);
  }

  function handleDownload() {
    const currentSelected = meetingsRef.current.find((m) => m.id === selectedIdRef.current);
    if (!currentSelected) return;

    isMenuOpenRef.current = false;
    setIsMenuOpen(false);
    const { filename, yaml } = buildYamlExport(currentSelected, settingsRef.current);
    downloadFile(filename, yaml);
  }

  async function handleDownloadSchema() {
    isMenuOpenRef.current = false;
    setIsMenuOpen(false);
    if (!fetchImpl) {
      setSchemaBtnLabel('Schema unavailable');
      return;
    }

    try {
      const response = await fetchImpl(schemaUrl);
      if (!response.ok) {
        throw new Error(`Schema request failed (${response.status})`);
      }
      const schema = await response.text();
      downloadFile('transcript.schema.json', schema, 'application/schema+json');
      setSchemaBtnLabel('Downloaded!');
      if (schemaResetTimerRef.current) {
        clearTimeout(schemaResetTimerRef.current);
      }
      schemaResetTimerRef.current = setTimeout(() => {
        schemaResetTimerRef.current = null;
        setSchemaBtnLabel('Download Schema');
      }, 1500);
    } catch {
      setSchemaBtnLabel('Schema download failed');
    }
  }

  async function handleDelete() {
    const currentSelected = meetingsRef.current.find((m) => m.id === selectedIdRef.current);
    if (!currentSelected) return;

    isMenuOpenRef.current = false;
    setIsMenuOpen(false);
    const label =
      currentSelected.title || currentSelected.meetingCode || currentSelected.id;
    if (!confirmFn(`Delete transcript for "${label}"?`)) {
      return;
    }

    await deleteMeeting(currentSelected.id, storageArea);
    await refresh();
  }

  async function handleClearAll() {
    if (meetingsRef.current.length === 0) return;
    if (!confirmFn('Delete all saved meeting transcripts? This cannot be undone.')) {
      return;
    }

    await clearAllMeetings(storageArea);
    leaveEditMode();
    selectedIdRef.current = null;
    selectedResultRef.current = null;
    scopedMeetingIdsRef.current = new Set();
    setSelectedMeetingId(null);
    setSelectedResult(null);
    setScopedMeetingIds(new Set());
    await refresh(null);
  }

  const extensionVersionText = currentExtensionVersion
    ? `Extension v${currentExtensionVersion}`
    : 'Extension version unknown';

  return html`
    <div
      id="viewer-layout"
      class=${showPortraitControls ? 'viewer-layout show-portrait-controls' : 'viewer-layout'}
    >
      <${Sidebar}
        extensionVersionText=${extensionVersionText}
        meetingsCount=${meetings.length}
        filteredMeetings=${filteredMeetings}
        visibleMeetingIds=${visibleMeetingIds}
        query=${query}
        searchActive=${searchActive}
        scopedMeetingIds=${scopedMeetingIds}
        matchCounts=${matchCounts}
        mergeSameSpeaker=${settings.mergeSameSpeaker}
        isEditing=${isEditing}
        selectedId=${selectedMeetingId}
        checkedIds=${checkedMeetingIds}
        importBtnLabel=${importBtnLabel}
        importInputRef=${importInputRef}
        searchInputRef=${searchInputRef}
        selectAllRef=${selectAllRef}
        onImportClick=${handleImportClick}
        onImportChange=${handleImportChange}
        onClearAll=${handleClearAll}
        onSearchInput=${handleSearchInput}
        onSearchFocus=${handleSearchFocus}
        onClearSearch=${clearSearch}
        onShowAllMatches=${handleShowAllMatches}
        onMergeToggle=${handleMergeToggle}
        onSelectAllChange=${handleSelectAllChange}
        onDownloadSelected=${handleDownloadSelected}
        onDeleteSelected=${handleDeleteSelected}
        onToggleMeetingCheck=${handleToggleMeetingCheck}
        onSelectMeeting=${handleSelectMeeting}
      />

      <main class="detail-pane" aria-label="Transcript detail">
        <${DetailHeader}
          meetingsCount=${meetings.length}
          selected=${searchActive ? null : selected}
          searchActive=${searchActive}
          searchSummary=${searchSummary}
          isEditing=${isEditing}
          isMenuOpen=${isMenuOpen}
          copyBtnLabel=${copyBtnLabel}
          schemaBtnLabel=${schemaBtnLabel}
          actionsMenuBtnRef=${actionsMenuBtnRef}
          actionsMenuRef=${actionsMenuRef}
          onSaveEdit=${handleSaveEdit}
          onCancelEdit=${handleCancelEdit}
          onMenuToggle=${handleMenuToggle}
          onEdit=${handleEdit}
          onCopy=${handleCopy}
          onDownload=${handleDownload}
          onDownloadSchema=${handleDownloadSchema}
          onDelete=${handleDelete}
        />

        <${PortraitBar}
          showPortraitControls=${showPortraitControls}
          onPortraitToggle=${handlePortraitToggle}
        />

        ${searchActive
          ? html`
              <${SearchResults}
                groups=${visibleSearchGroups}
                query=${query}
                meetingsCount=${meetings.length}
                containerRef=${searchResultsContainerRef}
                onClearSearch=${clearSearch}
                onSelectGroup=${handleSelectResultGroup}
                onSelectTurn=${handleSelectResultTurn}
              />
            `
          : html`
              <div class="preview-viewport">
                <section
                  ref=${previewContainerRef}
                  id="transcript-scroll-container"
                  class="preview-container"
                  aria-label="Meeting transcript"
                  onScroll=${handleTranscriptScroll}
                >
                  <${TranscriptPreview}
                    meetingsCount=${meetings.length}
                    selected=${selected}
                    isEditing=${isEditing}
                    mergeSameSpeaker=${Boolean(settings.mergeSameSpeaker)}
                    matchedTerms=${hasQuery ? matchedTerms : []}
                    selectedTurnId=${selectedResult?.meetingId === selected?.id
                      ? selectedResult?.turnId ?? null
                      : null}
                  />
                  <${YamlEditorPanel}
                    isEditing=${isEditing}
                    editorError=${editorError}
                    editorRef=${editorRef}
                  />
                </section>
                <button
                  id="scroll-to-latest-btn"
                  type="button"
                  class="scroll-to-latest-btn"
                  aria-label="Scroll to latest transcript turn"
                  title="Scroll to latest"
                  hidden=${isEditing || !showScrollToLatest}
                  onClick=${handleScrollToLatest}
                >
                  ↓
                </button>
              </div>
            `}
      </main>
    </div>
  `;
}

/**
 * Initializes the transcript viewer UI, binding search, speaker-merge toggle,
 * meeting selection, download/delete/clear-all actions, and live
 * `chrome.storage.onChanged` updates.
 *
 * @param {ViewerDependencies} [deps] - Optional dependency overrides for testing.
 * @returns {Promise<ViewerController>} Controller handle for refreshing or tearing down the viewer.
 */
export async function initViewer(deps = {}) {
  const doc = deps.doc ?? globalThis.document;
  if (!doc) {
    throw new Error('Document is required to initialize viewer');
  }

  const mountEl = doc.getElementById('app') ?? doc.body;
  if (!mountEl) {
    throw new Error('Viewer mount element (#app or body) is required');
  }

  const storageArea = deps.storageArea;
  const storageOnChanged = deps.storageOnChanged ?? globalThis.chrome?.storage?.onChanged;
  const clipboard = deps.clipboard ?? globalThis.navigator?.clipboard;
  const confirmFn =
    deps.confirmFn ??
    (typeof globalThis.confirm === 'function' ? globalThis.confirm.bind(globalThis) : () => true);
  const downloadFile =
    deps.downloadFile ??
    ((filename, content, mimeType) =>
      defaultDownloadFile(doc, filename, content, mimeType));
  const fetchImpl = deps.fetchImpl ?? globalThis.fetch;
  const schemaUrl =
    deps.schemaUrl ??
    globalThis.chrome?.runtime?.getURL?.('transcript.schema.json') ??
    '../../transcript.schema.json';
  const modelContext =
    deps.modelContext === undefined
      ? globalThis.document?.modelContext ?? null
      : deps.modelContext;
  const manifest =
    typeof globalThis.chrome?.runtime?.getManifest === 'function'
      ? globalThis.chrome.runtime.getManifest()
      : null;
  const currentExtensionVersion =
    typeof manifest?.version === 'string' ? manifest.version : undefined;
  const sleep =
    deps.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const downloadDelayMs = typeof deps.downloadDelayMs === 'number' ? deps.downloadDelayMs : 120;

  const [initialMeetings, initialSettings] = await Promise.all([
    listMeetings(storageArea),
    getSettings(storageArea),
  ]);

  const bridgeRef = { current: null };

  render(
    html`
      <${ViewerApp}
        doc=${doc}
        initialMeetings=${initialMeetings}
        initialSettings=${initialSettings}
        currentExtensionVersion=${currentExtensionVersion}
        storageArea=${storageArea}
        clipboard=${clipboard}
        confirmFn=${confirmFn}
        downloadFile=${downloadFile}
        sleep=${sleep}
        downloadDelayMs=${downloadDelayMs}
        fetchImpl=${fetchImpl}
        schemaUrl=${schemaUrl}
        bridgeRef=${bridgeRef}
      />
    `,
    mountEl,
  );
  const transcriptService = createTranscriptService({
    readMeetings: () => listMeetings(storageArea),
  });
  const webMcpController = await registerTranscriptWebMcpTools({
    modelContext,
    service: transcriptService,
  });

  /**
   * Handles `chrome.storage.onChanged` events to keep the viewer synced with
   * live caption updates and settings changes.
   *
   * @param {Record<string, unknown>} changes - Storage keys that changed.
   * @param {string} [areaName] - Storage area name (`'local'`, etc.).
   */
  function handleStorageChange(changes, areaName) {
    if (areaName && areaName !== 'local') {
      return;
    }
    if (changes && (Object.hasOwn(changes, 'meetings') || Object.hasOwn(changes, 'settings'))) {
      void bridgeRef.current?.refresh();
    }
  }

  storageOnChanged?.addListener?.(handleStorageChange);

  return {
    refresh: () => bridgeRef.current.refresh(),
    importFiles: (files) => bridgeRef.current.importFiles(files),
    getState: () => bridgeRef.current.getState(),
    destroy: () => {
      webMcpController.destroy();
      storageOnChanged?.removeListener?.(handleStorageChange);
      render(null, mountEl);
    },
  };
}

if (typeof document !== 'undefined' && typeof window !== 'undefined') {
  const start = () => {
    if (document.getElementById('app') || document.getElementById('meeting-list')) {
      void initViewer();
    }
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
}
