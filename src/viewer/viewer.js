/**
 * @fileoverview Full-page transcript viewer controller for browsing, searching,
 * previewing, downloading, and deleting saved Google Meet transcripts.
 *
 * All DOM, storage, and confirmation dependencies are injectable via
 * `initViewer(deps)` so module import has zero side effects in Node tests.
 */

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
 */

/**
 * @typedef {Object} ViewerController
 * @property {() => Promise<void>} refresh - Reloads meetings and settings from storage and re-renders the UI.
 * @property {(files: Array<{ name?: string, text: () => Promise<string> }> | FileList) => Promise<MeetingSession[]>} importFiles - Imports `.yaml` files into storage and refreshes the UI.
 * @property {() => void} destroy - Detaches registered event and storage listeners.
 * @property {() => { meetings: MeetingSession[], settings: ExtensionSettings, selectedId: string | null, checkedIds: string[], query: string, importFailures: Array<{ name: string, reason: string }> }} getState - Returns a snapshot of current viewer state.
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
  if (!Array.isArray(meetings)) {
    return [];
  }

  const normalizedQuery = typeof query === 'string' ? query.trim().toLowerCase() : '';
  if (normalizedQuery === '') {
    return meetings.slice();
  }

  return meetings.filter((meeting) => {
    if (!meeting || typeof meeting !== 'object') {
      return false;
    }

    if (
      typeof meeting.title === 'string' &&
      meeting.title.toLowerCase().includes(normalizedQuery)
    ) {
      return true;
    }

    if (
      typeof meeting.meetingCode === 'string' &&
      meeting.meetingCode.toLowerCase().includes(normalizedQuery)
    ) {
      return true;
    }

    if (Array.isArray(meeting.entries)) {
      return meeting.entries.some((entry) => {
        if (!entry || typeof entry !== 'object') {
          return false;
        }
        const speakerMatch =
          typeof entry.speaker === 'string' &&
          entry.speaker.toLowerCase().includes(normalizedQuery);
        const textMatch =
          typeof entry.text === 'string' &&
          entry.text.toLowerCase().includes(normalizedQuery);
        return speakerMatch || textMatch;
      });
    }

    return false;
  });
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
  const manifest =
    typeof globalThis.chrome?.runtime?.getManifest === 'function'
      ? globalThis.chrome.runtime.getManifest()
      : null;
  const currentExtensionVersion =
    typeof manifest?.version === 'string' ? manifest.version : undefined;
  const sleep =
    deps.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const downloadDelayMs = typeof deps.downloadDelayMs === 'number' ? deps.downloadDelayMs : 120;

  const searchInput = /** @type {HTMLInputElement | null} */ (doc.getElementById('search-input'));
  const mergeToggle = /** @type {HTMLInputElement | null} */ (
    doc.getElementById('merge-speaker-toggle')
  );
  const importYamlBtn = /** @type {HTMLButtonElement | null} */ (
    doc.getElementById('import-yaml-btn')
  );
  const importYamlInput = /** @type {HTMLInputElement | null} */ (
    doc.getElementById('import-yaml-input')
  );
  const selectAllCheckbox = /** @type {HTMLInputElement | null} */ (
    doc.getElementById('select-all-checkbox')
  );
  const selectedCountEl = doc.getElementById('selected-count');
  const downloadSelectedBtn = /** @type {HTMLButtonElement | null} */ (
    doc.getElementById('download-selected-btn')
  );
  const deleteSelectedBtn = /** @type {HTMLButtonElement | null} */ (
    doc.getElementById('delete-selected-btn')
  );
  const clearAllBtn = /** @type {HTMLButtonElement | null} */ (
    doc.getElementById('clear-all-btn')
  );
  const meetingListEl = /** @type {HTMLUListElement | null} */ (
    doc.getElementById('meeting-list')
  );
  const meetingTitleEl = doc.getElementById('meeting-title');
  const meetingMetaEl = doc.getElementById('meeting-meta');
  const downloadYamlBtn = /** @type {HTMLButtonElement | null} */ (
    doc.getElementById('download-yaml-btn')
  );
  const downloadSchemaBtn = /** @type {HTMLButtonElement | null} */ (
    doc.getElementById('download-schema-btn')
  );
  const extensionVersionEl = doc.getElementById('extension-version');
  const viewerLayoutEl = doc.getElementById('viewer-layout');
  const portraitToggleBtn = /** @type {HTMLButtonElement | null} */ (
    doc.getElementById('portrait-toggle-btn')
  );
  const actionsMenuBtn = /** @type {HTMLButtonElement | null} */ (
    doc.getElementById('actions-menu-btn')
  );
  const actionsMenuEl = doc.getElementById('actions-menu');
  const editYamlBtn = /** @type {HTMLButtonElement | null} */ (
    doc.getElementById('edit-yaml-btn')
  );
  const copyYamlBtn = /** @type {HTMLButtonElement | null} */ (
    doc.getElementById('copy-yaml-btn')
  );
  const saveYamlBtn = /** @type {HTMLButtonElement | null} */ (
    doc.getElementById('save-yaml-btn')
  );
  const cancelEditBtn = /** @type {HTMLButtonElement | null} */ (
    doc.getElementById('cancel-edit-btn')
  );
  const deleteMeetingBtn = /** @type {HTMLButtonElement | null} */ (
    doc.getElementById('delete-meeting-btn')
  );
  const previewEl = doc.getElementById('transcript-preview');
  const previewContainerEl = doc.getElementById('transcript-scroll-container');
  const editorPanelEl = doc.getElementById('yaml-editor-panel');
  const editorEl = /** @type {HTMLTextAreaElement | null} */ (
    doc.getElementById('yaml-editor')
  );
  const editorErrorEl = doc.getElementById('yaml-editor-error');

  /** @type {MeetingSession[]} */
  let meetings = [];
  /** @type {ExtensionSettings} */
  let settings = { autoEnableCaptions: true, mergeSameSpeaker: true };
  /** @type {string | null} */
  let selectedId = null;
  /** @type {Set<string>} */
  const checkedIds = new Set();
  let query = '';
  /** @type {Array<{ name: string, reason: string }>} */
  let importFailures = [];
  let isEditing = false;
  let isMenuOpen = false;
  let showPortraitControls = false;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let copyResetTimer = null;
  let renderedMeetingId = null;
  /** @type {HTMLParagraphElement | null} */
  let meetingSummaryEl = null;
  /** @type {HTMLParagraphElement | null} */
  let speakerSummaryEl = null;
  /** @type {HTMLAnchorElement | null} */
  let meetingLinkEl = null;
  /** @type {HTMLOListElement | null} */
  let transcriptListEl = null;
  /** @type {HTMLParagraphElement | null} */
  let transcriptEmptyEl = null;

  if (extensionVersionEl) {
    extensionVersionEl.textContent = manifest?.version
      ? `Extension v${manifest.version}`
      : 'Extension version unknown';
  }

  function setMenuOpen(open) {
    isMenuOpen = Boolean(open);
    if (actionsMenuEl) {
      actionsMenuEl.hidden = !isMenuOpen;
    }
    actionsMenuBtn?.setAttribute('aria-expanded', String(isMenuOpen));
  }

  function handleMenuToggle(event) {
    event?.stopPropagation?.();
    setMenuOpen(!isMenuOpen);
  }

  function handleDocumentClick(event) {
    if (!isMenuOpen) return;
    const target = event?.target;
    if (
      target &&
      (actionsMenuBtn?.contains?.(target) || actionsMenuEl?.contains?.(target))
    ) {
      return;
    }
    setMenuOpen(false);
  }

  function handleDocumentKeyDown(event) {
    if (event?.key === 'Escape' && isMenuOpen) {
      setMenuOpen(false);
      actionsMenuBtn?.focus?.();
    }
  }

  function handlePortraitToggle() {
    showPortraitControls = !showPortraitControls;
    if (showPortraitControls) {
      viewerLayoutEl?.classList?.add('show-portrait-controls');
    } else {
      viewerLayoutEl?.classList?.remove('show-portrait-controls');
    }
    if (portraitToggleBtn) {
      const label = showPortraitControls ? 'Hide controls' : 'Show controls';
      portraitToggleBtn.setAttribute('aria-expanded', String(showPortraitControls));
      portraitToggleBtn.setAttribute('aria-label', label);
      portraitToggleBtn.title = label;
    }
  }

  function syncMode(selected) {
    if (isEditing && isMenuOpen) {
      setMenuOpen(false);
    }
    if (actionsMenuBtn) {
      actionsMenuBtn.hidden = isEditing;
    }
    if (editYamlBtn) {
      editYamlBtn.disabled = !selected;
    }
    if (copyYamlBtn) {
      copyYamlBtn.disabled = !selected;
    }
    if (saveYamlBtn) saveYamlBtn.hidden = !isEditing;
    if (cancelEditBtn) cancelEditBtn.hidden = !isEditing;
    if (downloadYamlBtn) {
      downloadYamlBtn.disabled = !selected;
    }
    if (deleteMeetingBtn) {
      deleteMeetingBtn.disabled = !selected;
    }
    if (previewEl) previewEl.hidden = isEditing;
    if (editorPanelEl) editorPanelEl.hidden = !isEditing;
    if (mergeToggle) mergeToggle.disabled = isEditing;
  }

  function leaveEditMode() {
    isEditing = false;
    if (editorEl) editorEl.value = '';
    if (editorErrorEl) {
      editorErrorEl.textContent = '';
      editorErrorEl.hidden = true;
    }
    editorEl?.removeAttribute('aria-invalid');
  }

  function createTranscriptTurn(turn, timeZone) {
    const item = /** @type {HTMLLIElement} */ (doc.createElement('li'));
    item.className = 'transcript-turn';
    const header = doc.createElement('div');
    header.className = 'transcript-turn-header';
    const speaker = doc.createElement('strong');
    speaker.className = 'transcript-speaker';
    const time = doc.createElement('time');
    time.className = 'transcript-time';
    const text = doc.createElement('p');
    text.className = 'transcript-text';
    header.appendChild(speaker);
    header.appendChild(time);
    item.appendChild(header);
    item.appendChild(text);
    updateTranscriptTurn(item, turn, timeZone);
    return item;
  }

  function updateTranscriptTurn(item, turn, timeZone) {
    const header = item.children[0];
    const speaker = header.children[0];
    const time = header.children[1];
    const text = item.children[1];
    const signature = `${turn.speaker}\0${turn.timestamp}\0${turn.text}`;
    item.dataset.renderKey = turn.key;
    item.dataset.renderSignature = signature;
    speaker.textContent = turn.speaker;
    if (turn.timestamp) {
      time.setAttribute('datetime', turn.timestamp);
    } else {
      time.removeAttribute('datetime');
    }
    time.textContent = formatTimestamp(turn.timestamp, { timeZone });
    text.textContent = turn.text;
  }

  function buildDisplayTurns(entries) {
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
      if (settings.mergeSameSpeaker && last?.speaker === speaker) {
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

  function reconcileTranscriptTurns(turns, timeZone) {
    if (!transcriptListEl) return;
    for (let index = 0; index < turns.length; index += 1) {
      const turn = turns[index];
      const existing = transcriptListEl.children[index];
      if (!existing) {
        transcriptListEl.appendChild(createTranscriptTurn(turn, timeZone));
        continue;
      }
      if (existing.dataset.renderKey !== turn.key) {
        const replacement = createTranscriptTurn(turn, timeZone);
        transcriptListEl.replaceChild(replacement, existing);
        continue;
      }
      const signature = `${turn.speaker}\0${turn.timestamp}\0${turn.text}`;
      if (existing.dataset.renderSignature !== signature) {
        updateTranscriptTurn(existing, turn, timeZone);
      }
    }
    while (transcriptListEl.children.length > turns.length) {
      transcriptListEl.removeChild(transcriptListEl.children[transcriptListEl.children.length - 1]);
    }
  }

  function renderDetail() {
    const wasAtTranscriptBottom =
      !previewContainerEl ||
      previewContainerEl.scrollHeight - previewContainerEl.clientHeight -
        previewContainerEl.scrollTop <=
        24;
    const filtered = filterMeetings(meetings, query);
    const selected =
      filtered.find((m) => m.id === selectedId) ??
      meetings.find((m) => m.id === selectedId) ??
      null;

    if (!selected) {
      if (previewContainerEl) previewContainerEl.scrollTop = 0;
      renderedMeetingId = null;
      meetingSummaryEl = null;
      speakerSummaryEl = null;
      meetingLinkEl = null;
      transcriptListEl = null;
      transcriptEmptyEl = null;
      if (meetingTitleEl) {
        meetingTitleEl.textContent =
          meetings.length === 0 ? 'No transcripts saved' : 'No matching meeting';
      }
      if (meetingMetaEl) {
        meetingMetaEl.textContent =
          meetings.length === 0
            ? 'Join a Google Meet call with captions enabled to start recording.'
            : 'Try adjusting your search query or select a meeting from the sidebar.';
      }
      if (previewEl) {
        previewEl.textContent =
          meetings.length === 0 ? 'No transcripts captured yet.' : 'No meeting selected.';
      }
      syncMode(null);
      return;
    }

    const meetingChanged = renderedMeetingId !== selected.id;
    syncMode(selected);
    if (isEditing) {
      return;
    }

    if (meetingTitleEl) {
      meetingTitleEl.textContent = selected.title || selected.meetingCode || 'Untitled Meeting';
    }
    if (meetingMetaEl) {
      const suffix = formatMeetingMetaSuffix(selected);
      meetingMetaEl.textContent = '';
      if (selected.url) {
        const joinLink = doc.createElement('a');
        joinLink.className = 'meeting-meta-join';
        joinLink.href = selected.url;
        joinLink.textContent = 'join';
        joinLink.target = '_blank';
        joinLink.rel = 'noreferrer';
        meetingMetaEl.appendChild(joinLink);
        meetingMetaEl.appendChild(doc.createTextNode(` • ${suffix}`));
      } else {
        meetingMetaEl.textContent = `— • ${suffix}`;
      }
    }
    if (previewEl) {
      const entries = Array.isArray(selected.entries) ? selected.entries : [];
      const turns = buildDisplayTurns(entries);
      const speakers = [...new Set(entries
        .map((entry) => typeof entry?.speaker === 'string' ? entry.speaker.trim() : '')
        .filter(Boolean))];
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

      if (meetingChanged) {
        previewEl.textContent = '';
        meetingSummaryEl = /** @type {HTMLParagraphElement} */ (doc.createElement('p'));
        meetingSummaryEl.className = 'meeting-summary';
        speakerSummaryEl = /** @type {HTMLParagraphElement} */ (doc.createElement('p'));
        speakerSummaryEl.className = 'speaker-summary';
        previewEl.appendChild(meetingSummaryEl);
        previewEl.appendChild(speakerSummaryEl);
        transcriptListEl = /** @type {HTMLOListElement} */ (doc.createElement('ol'));
        transcriptListEl.setAttribute('aria-label', 'Transcript turns');
        transcriptListEl.className = 'transcript-turns';
        transcriptEmptyEl = /** @type {HTMLParagraphElement} */ (doc.createElement('p'));
        transcriptEmptyEl.className = 'transcript-empty';
        transcriptEmptyEl.textContent = 'No captions captured yet.';
        meetingLinkEl = null;
      }

      meetingSummaryEl.textContent = `${date} · ${timeRange} · ${timeZone}`;
      speakerSummaryEl.textContent = speakers.length
        ? `${speakers.length} speaker${speakers.length === 1 ? '' : 's'}: ${speakers.join(', ')}`
        : 'No speakers captured';

      if (selected.url) {
        if (!meetingLinkEl) {
          meetingLinkEl = /** @type {HTMLAnchorElement} */ (doc.createElement('a'));
          meetingLinkEl.className = 'meeting-url';
          meetingLinkEl.target = '_blank';
          meetingLinkEl.rel = 'noreferrer';
          previewEl.insertBefore(meetingLinkEl, previewEl.children[2] ?? null);
        }
        meetingLinkEl.href = selected.url;
        meetingLinkEl.textContent = selected.url;
      } else if (meetingLinkEl) {
        meetingLinkEl.remove();
        meetingLinkEl = null;
      }

      if (turns.length === 0) {
        if (transcriptListEl?.parentNode) transcriptListEl.remove();
        if (!transcriptEmptyEl.parentNode) previewEl.appendChild(transcriptEmptyEl);
      } else {
        transcriptEmptyEl?.remove();
        if (!transcriptListEl.parentNode) previewEl.appendChild(transcriptListEl);
        reconcileTranscriptTurns(turns, timeZone);
      }
    }
    if (previewContainerEl && !isEditing && (meetingChanged || wasAtTranscriptBottom)) {
      previewContainerEl.scrollTop = previewContainerEl.scrollHeight;
    }
    renderedMeetingId = selected.id;
  }

  function renderSelectionBar(filtered = filterMeetings(meetings, query)) {
    const checkedCount = checkedIds.size;
    const filteredCheckedCount = filtered.filter((m) => checkedIds.has(m.id)).length;

    if (selectAllCheckbox) {
      selectAllCheckbox.disabled = filtered.length === 0;
      selectAllCheckbox.checked =
        filtered.length > 0 && filteredCheckedCount === filtered.length;
      selectAllCheckbox.indeterminate =
        filteredCheckedCount > 0 && filteredCheckedCount < filtered.length;
    }

    if (selectedCountEl) {
      selectedCountEl.textContent =
        checkedCount > 0 ? `${checkedCount} selected` : 'Select all';
    }
    if (downloadSelectedBtn) {
      downloadSelectedBtn.disabled = checkedCount === 0;
      downloadSelectedBtn.textContent =
        checkedCount > 0 ? `Download (${checkedCount})` : 'Download';
    }
    if (deleteSelectedBtn) {
      deleteSelectedBtn.disabled = checkedCount === 0;
      deleteSelectedBtn.textContent =
        checkedCount > 0 ? `Delete (${checkedCount})` : 'Delete';
    }
  }

  function renderList() {
    const filtered = filterMeetings(meetings, query);
    renderSelectionBar(filtered);

    if (!meetingListEl) {
      return;
    }

    if (filtered.length > 0 && !filtered.some((m) => m.id === selectedId)) {
      selectedId = filtered[0].id;
    } else if (filtered.length === 0) {
      selectedId = null;
    }

    meetingListEl.innerHTML = '';

    if (clearAllBtn) {
      clearAllBtn.disabled = meetings.length === 0;
    }

    if (filtered.length === 0) {
      const emptyLi = doc.createElement('li');
      emptyLi.className = 'meeting-list-empty';
      emptyLi.textContent =
        meetings.length === 0 ? 'No saved meetings yet.' : 'No meetings match your search.';
      meetingListEl.appendChild(emptyLi);
      return;
    }

    for (const meeting of filtered) {
      const li = doc.createElement('li');
      const row = doc.createElement('div');
      row.className = 'meeting-row';

      const checkbox = /** @type {HTMLInputElement} */ (doc.createElement('input'));
      checkbox.type = 'checkbox';
      checkbox.className = 'meeting-checkbox';
      checkbox.checked = checkedIds.has(meeting.id);
      checkbox.setAttribute(
        'aria-label',
        `Select ${meeting.title || meeting.meetingCode || 'Untitled Meeting'}`,
      );
      checkbox.addEventListener('change', () => {
        if (checkbox.checked) {
          checkedIds.add(meeting.id);
        } else {
          checkedIds.delete(meeting.id);
        }
        renderSelectionBar(filterMeetings(meetings, query));
      });

      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'meeting-item';
      if (meeting.id === selectedId) {
        btn.classList.add('is-selected');
      }
      btn.dataset.sessionId = meeting.id;

      const topRow = doc.createElement('div');
      topRow.className = 'meeting-item-top';

      const titleSpan = doc.createElement('span');
      titleSpan.className = 'meeting-item-title';
      titleSpan.textContent = meeting.title || meeting.meetingCode || 'Untitled Meeting';

      const statusBadge = doc.createElement('span');
      const isRecording = meeting.status === 'recording';
      statusBadge.className = `status-badge ${isRecording ? 'is-recording' : 'is-ended'}`;
      statusBadge.textContent = isRecording ? 'REC' : 'Ended';

      topRow.appendChild(titleSpan);
      topRow.appendChild(statusBadge);

      const subRow = doc.createElement('div');
      subRow.className = 'meeting-item-sub';

      const dateSpan = doc.createElement('span');
      dateSpan.textContent = meeting.startedAt
        ? new Date(meeting.startedAt).toLocaleDateString()
        : 'Unknown date';

      const count = Array.isArray(meeting.entries) ? meeting.entries.length : 0;
      const countSpan = doc.createElement('span');
      countSpan.textContent = `${count} lines`;

      subRow.appendChild(dateSpan);
      subRow.appendChild(countSpan);

      btn.appendChild(topRow);
      btn.appendChild(subRow);

      btn.addEventListener('click', () => {
        leaveEditMode();
        selectedId = meeting.id;
        renderList();
        renderDetail();
      });

      row.appendChild(checkbox);
      row.appendChild(btn);
      li.appendChild(row);
      meetingListEl.appendChild(li);
    }
  }

  function renderAll() {
    if (mergeToggle) {
      mergeToggle.checked = Boolean(settings.mergeSameSpeaker);
    }
    renderList();
    renderDetail();
  }

  async function refresh() {
    const [loadedMeetings, loadedSettings] = await Promise.all([
      listMeetings(storageArea),
      getSettings(storageArea),
    ]);
    meetings = loadedMeetings;
    settings = loadedSettings;

    const validIds = new Set(meetings.map((m) => m.id));
    for (const id of checkedIds) {
      if (!validIds.has(id)) {
        checkedIds.delete(id);
      }
    }

    if (selectedId === null || !validIds.has(selectedId)) {
      selectedId = meetings[0]?.id ?? null;
    }

    renderAll();
  }

  /**
   * Parses and imports one or more YAML files into storage.
   *
   * @param {Array<{ name?: string, text: () => Promise<string> }> | FileList} files - Selected files.
   * @returns {Promise<MeetingSession[]>} Imported sessions.
   */
  async function importFiles(files) {
    leaveEditMode();
    const fileList = Array.from(files ?? []);
    importFailures = [];
    if (fileList.length === 0) {
      return [];
    }

    /** @type {MeetingSession[]} */
    const parsedSessions = [];
    for (const file of fileList) {
      if (!file || typeof file.text !== 'function') {
        importFailures.push({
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
        importFailures.push({
          name: typeof file.name === 'string' ? file.name : 'Unnamed file',
          reason: error instanceof Error ? error.message : 'Unable to parse YAML',
        });
      }
    }

    if (parsedSessions.length > 0) {
      await upsertMeetings(parsedSessions, storageArea);
      selectedId = parsedSessions[0].id;
      await refresh();
    }

    return parsedSessions;
  }

  function handleImportClick() {
    importYamlInput?.click?.();
  }

  async function handleImportChange() {
    if (!importYamlInput?.files?.length) {
      return;
    }
    try {
      const imported = await importFiles(importYamlInput.files);
      const importedCount = imported.length;
      const skippedCount = importFailures.length;
      if (importYamlBtn) {
        if (skippedCount === 0) {
          importYamlBtn.textContent =
            importedCount === 1 ? 'Imported 1 file' : `Imported ${importedCount} files`;
        } else if (importedCount === 0) {
          importYamlBtn.textContent = `Skipped ${skippedCount} file${skippedCount === 1 ? '' : 's'}`;
        } else {
          importYamlBtn.textContent =
            `Imported ${importedCount}, skipped ${skippedCount}`;
        }
        setTimeout(() => {
          importYamlBtn.textContent = 'Import .yaml';
        }, 2500);
      }
    } finally {
      importYamlInput.value = '';
    }
  }

  function handleSelectAllChange() {
    if (!selectAllCheckbox) return;
    const filtered = filterMeetings(meetings, query);
    if (selectAllCheckbox.checked) {
      for (const meeting of filtered) {
        checkedIds.add(meeting.id);
      }
    } else {
      for (const meeting of filtered) {
        checkedIds.delete(meeting.id);
      }
    }
    renderList();
  }

  async function handleDownloadSelected() {
    const selectedMeetings = meetings.filter((m) => checkedIds.has(m.id));
    if (selectedMeetings.length === 0) return;

    for (let i = 0; i < selectedMeetings.length; i += 1) {
      const { filename, yaml } = buildYamlExport(selectedMeetings[i], settings);
      downloadFile(filename, yaml);
      if (i < selectedMeetings.length - 1 && downloadDelayMs > 0) {
        await sleep(downloadDelayMs);
      }
    }
  }

  async function handleDeleteSelected() {
    const idsToDelete = meetings.filter((m) => checkedIds.has(m.id)).map((m) => m.id);
    if (idsToDelete.length === 0) return;

    const label =
      idsToDelete.length === 1 ? '1 selected transcript' : `${idsToDelete.length} selected transcripts`;
    if (!confirmFn(`Delete ${label}?`)) {
      return;
    }

    await deleteMeetings(idsToDelete, storageArea);
    for (const id of idsToDelete) {
      checkedIds.delete(id);
    }
    await refresh();
  }

  function handleSearchInput() {
    leaveEditMode();
    query = searchInput?.value ?? '';
    renderList();
    renderDetail();
  }

  async function handleMergeToggle() {
    if (!mergeToggle) return;
    settings = await saveSettings({ mergeSameSpeaker: mergeToggle.checked }, storageArea);
    renderDetail();
  }

  function handleEdit() {
    const selected = meetings.find((meeting) => meeting.id === selectedId);
    if (!selected || !editorEl) return;

    setMenuOpen(false);
    editorEl.value = renderMeetingYaml(selected, { mergeSameSpeaker: false });
    if (editorErrorEl) {
      editorErrorEl.textContent = '';
      editorErrorEl.hidden = true;
    }
    editorEl.removeAttribute('aria-invalid');
    isEditing = true;
    syncMode(selected);
    editorEl.focus?.();
  }

  async function handleSaveEdit() {
    const selected = meetings.find((meeting) => meeting.id === selectedId);
    if (!selected || !editorEl) return;

    try {
      const parsed = parseMeetingYaml(editorEl.value, {
        fallbackTitle: selected.title,
        currentExtensionVersion,
      });
      const edited = {
        ...parsed,
        id: selected.id,
        meetingCode: parsed.meetingCode || selected.meetingCode,
        extensionVersion:
          parsed.extensionVersion || currentExtensionVersion || selected.extensionVersion,
      };
      await upsertMeetings([edited], storageArea);
      leaveEditMode();
      await refresh();
    } catch (error) {
      if (editorErrorEl) {
        editorErrorEl.textContent =
          error instanceof Error ? error.message : 'Unable to save YAML';
        editorErrorEl.hidden = false;
      }
      editorEl.setAttribute('aria-invalid', 'true');
    }
  }

  function handleCancelEdit() {
    const selected = meetings.find((meeting) => meeting.id === selectedId);
    leaveEditMode();
    syncMode(selected);
    renderDetail();
  }

  async function handleCopy() {
    const selected = meetings.find((m) => m.id === selectedId);
    if (!selected) return;

    setMenuOpen(false);
    if (!clipboard?.writeText) return;

    const { yaml } = buildYamlExport(selected, settings);
    await clipboard.writeText(yaml);

    if (copyYamlBtn) {
      copyYamlBtn.textContent = 'Copied!';
      if (copyResetTimer) {
        clearTimeout(copyResetTimer);
      }
      copyResetTimer = setTimeout(() => {
        copyYamlBtn.textContent = 'Copy YAML';
        copyResetTimer = null;
      }, 1500);
    }
  }

  function handleDownload() {
    const selected = meetings.find((m) => m.id === selectedId);
    if (!selected) return;

    setMenuOpen(false);
    const { filename, yaml } = buildYamlExport(selected, settings);
    downloadFile(filename, yaml);
  }

  async function handleDownloadSchema() {
    setMenuOpen(false);
    if (!fetchImpl) {
      if (downloadSchemaBtn) {
        downloadSchemaBtn.textContent = 'Schema unavailable';
      }
      return;
    }

    try {
      const response = await fetchImpl(schemaUrl);
      if (!response.ok) {
        throw new Error(`Schema request failed (${response.status})`);
      }
      const schema = await response.text();
      downloadFile('transcript.schema.json', schema, 'application/schema+json');
      if (downloadSchemaBtn) {
        downloadSchemaBtn.textContent = 'Downloaded!';
        setTimeout(() => {
          downloadSchemaBtn.textContent = 'Download Schema';
        }, 1500);
      }
    } catch {
      if (downloadSchemaBtn) {
        downloadSchemaBtn.textContent = 'Schema download failed';
      }
    }
  }

  async function handleDelete() {
    const selected = meetings.find((m) => m.id === selectedId);
    if (!selected) return;

    setMenuOpen(false);
    const label = selected.title || selected.meetingCode || selected.id;
    if (!confirmFn(`Delete transcript for "${label}"?`)) {
      return;
    }

    await deleteMeeting(selected.id, storageArea);
    await refresh();
  }

  async function handleClearAll() {
    if (meetings.length === 0) return;
    if (!confirmFn('Delete all saved meeting transcripts? This cannot be undone.')) {
      return;
    }

    await clearAllMeetings(storageArea);
    leaveEditMode();
    selectedId = null;
    await refresh();
  }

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
      void refresh();
    }
  }

  searchInput?.addEventListener('input', handleSearchInput);
  mergeToggle?.addEventListener('change', handleMergeToggle);
  importYamlBtn?.addEventListener('click', handleImportClick);
  importYamlInput?.addEventListener('change', handleImportChange);
  selectAllCheckbox?.addEventListener('change', handleSelectAllChange);
  downloadSelectedBtn?.addEventListener('click', handleDownloadSelected);
  deleteSelectedBtn?.addEventListener('click', handleDeleteSelected);
  portraitToggleBtn?.addEventListener('click', handlePortraitToggle);
  actionsMenuBtn?.addEventListener('click', handleMenuToggle);
  doc.addEventListener?.('click', handleDocumentClick);
  doc.addEventListener?.('keydown', handleDocumentKeyDown);
  editYamlBtn?.addEventListener('click', handleEdit);
  copyYamlBtn?.addEventListener('click', handleCopy);
  saveYamlBtn?.addEventListener('click', handleSaveEdit);
  cancelEditBtn?.addEventListener('click', handleCancelEdit);
  downloadYamlBtn?.addEventListener('click', handleDownload);
  downloadSchemaBtn?.addEventListener('click', handleDownloadSchema);
  deleteMeetingBtn?.addEventListener('click', handleDelete);
  clearAllBtn?.addEventListener('click', handleClearAll);
  storageOnChanged?.addListener?.(handleStorageChange);

  await refresh();

  return {
    refresh,
    importFiles,
    getState: () => ({
      meetings: meetings.slice(),
      settings: { ...settings },
      selectedId,
      checkedIds: Array.from(checkedIds),
      query,
      importFailures: importFailures.map((failure) => ({ ...failure })),
    }),
    destroy: () => {
      if (copyResetTimer) {
        clearTimeout(copyResetTimer);
        copyResetTimer = null;
      }
      searchInput?.removeEventListener('input', handleSearchInput);
      mergeToggle?.removeEventListener('change', handleMergeToggle);
      importYamlBtn?.removeEventListener('click', handleImportClick);
      importYamlInput?.removeEventListener('change', handleImportChange);
      selectAllCheckbox?.removeEventListener('change', handleSelectAllChange);
      downloadSelectedBtn?.removeEventListener('click', handleDownloadSelected);
      deleteSelectedBtn?.removeEventListener('click', handleDeleteSelected);
      portraitToggleBtn?.removeEventListener('click', handlePortraitToggle);
      actionsMenuBtn?.removeEventListener('click', handleMenuToggle);
      doc.removeEventListener?.('click', handleDocumentClick);
      doc.removeEventListener?.('keydown', handleDocumentKeyDown);
      editYamlBtn?.removeEventListener('click', handleEdit);
      copyYamlBtn?.removeEventListener('click', handleCopy);
      saveYamlBtn?.removeEventListener('click', handleSaveEdit);
      cancelEditBtn?.removeEventListener('click', handleCancelEdit);
      downloadYamlBtn?.removeEventListener('click', handleDownload);
      downloadSchemaBtn?.removeEventListener('click', handleDownloadSchema);
      deleteMeetingBtn?.removeEventListener('click', handleDelete);
      clearAllBtn?.removeEventListener('click', handleClearAll);
      storageOnChanged?.removeListener?.(handleStorageChange);
    },
  };
}

if (typeof document !== 'undefined' && typeof window !== 'undefined') {
  const start = () => {
    if (document.getElementById('meeting-list')) {
      void initViewer();
    }
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
}
