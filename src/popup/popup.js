/**
 * @fileoverview Popup controller for Google Meet Transcript Extractor.
 *
 * Manages loading extension settings, resolving the active tab's meeting
 * session, rendering the status banner and recent meetings list, toggling
 * settings, and triggering pure YAML `.yaml` file downloads.
 */

import { SESSION_STATUS, STORAGE_KEYS } from '../shared/types.js';
import { getSettings, saveSettings, listMeetings, getTabSession } from '../shared/storage.js';
import { renderMeetingYaml, formatMeetingFilename } from '../shared/yaml.js';

/**
 * @typedef {import('../shared/types.js').ExtensionSettings} ExtensionSettings
 * @typedef {import('../shared/types.js').MeetingSession} MeetingSession
 * @typedef {import('../shared/storage.js').StorageArea} StorageArea
 */

/**
 * @typedef {Object} DownloadDeps
 * @property {Document} [doc] - Document used to create and click the temporary anchor element.
 * @property {typeof Blob} [BlobImpl] - Blob constructor implementation.
 * @property {{ createObjectURL: (obj: Blob) => string, revokeObjectURL?: (url: string) => void }} [urlApi] - URL API used for object URL creation/cleanup.
 */

/**
 * @typedef {Object} PopupDeps
 * @property {Document} [doc] - Popup document instance.
 * @property {StorageArea} [storageArea] - Optional storage area override for testing.
 * @property {typeof chrome} [chromeApi] - Optional Chrome extension API object.
 * @property {typeof Blob} [BlobImpl] - Optional Blob constructor override.
 * @property {{ createObjectURL: (obj: Blob) => string, revokeObjectURL?: (url: string) => void }} [urlApi] - Optional URL API override.
 */

const MAX_RECENT_MEETINGS = 5;

/**
 * Selects the primary meeting to highlight in the popup status banner.
 * Prioritizes the active tab's session ID if present in `meetings`, then any
 * currently recording session, and finally the newest saved meeting.
 *
 * @param {MeetingSession[] | null | undefined} meetings - Saved meetings ordered newest-first.
 * @param {string | null | undefined} [activeSessionId] - Session ID associated with the active browser tab.
 * @returns {MeetingSession | null} The selected primary meeting, or `null` if none exist.
 */
export function pickPrimaryMeeting(meetings, activeSessionId) {
  if (!Array.isArray(meetings) || meetings.length === 0) {
    return null;
  }

  if (activeSessionId) {
    const activeMatch = meetings.find((meeting) => meeting?.id === activeSessionId);
    if (activeMatch) {
      return activeMatch;
    }
  }

  const recordingMatch = meetings.find(
    (meeting) => meeting?.status === SESSION_STATUS.RECORDING,
  );
  if (recordingMatch) {
    return recordingMatch;
  }

  return meetings[0] ?? null;
}

/**
 * Renders a meeting session to YAML and triggers a browser `.yaml` download
 * via a temporary Blob object URL and `<a download>` element.
 *
 * @param {MeetingSession} meeting - Meeting session to export.
 * @param {Partial<ExtensionSettings>} [settings] - Rendering settings (e.g. `mergeSameSpeaker`).
 * @param {DownloadDeps} [deps] - Injectable DOM/Blob/URL dependencies for testing.
 * @returns {{ filename: string, yaml: string }} The generated filename and YAML content.
 */
export function triggerYamlDownload(meeting, settings = {}, deps = {}) {
  const doc = deps.doc ?? globalThis.document;
  const BlobImpl = deps.BlobImpl ?? globalThis.Blob;
  const urlApi = deps.urlApi ?? globalThis.URL;

  const yaml = renderMeetingYaml(meeting, {
    mergeSameSpeaker: settings?.mergeSameSpeaker ?? true,
  });
  const filename = formatMeetingFilename(meeting);

  if (doc && BlobImpl && urlApi?.createObjectURL) {
    const blob = new BlobImpl([yaml], { type: 'application/yaml;charset=utf-8' });
    const objectUrl = urlApi.createObjectURL(blob);
    const anchor = doc.createElement('a');
    anchor.href = objectUrl;
    anchor.download = filename;

    if (doc.body?.appendChild) {
      doc.body.appendChild(anchor);
    }
    anchor.click();
    if (typeof anchor.remove === 'function') {
      anchor.remove();
    } else if (doc.body?.removeChild) {
      doc.body.removeChild(anchor);
    }
    urlApi.revokeObjectURL?.(objectUrl);
  }

  return { filename, yaml };
}

/**
 * Formats an entry count label (`0 entries`, `1 entry`, `N entries`).
 *
 * @param {MeetingSession | null | undefined} meeting - Meeting session.
 * @returns {string} Human-readable entry count label.
 */
function formatEntryCount(meeting) {
  const count = Array.isArray(meeting?.entries) ? meeting.entries.length : 0;
  return `${count} ${count === 1 ? 'entry' : 'entries'}`;
}

/**
 * Describes whether a saved meeting is idle, waiting for transcript data,
 * actively capturing, or ended.
 *
 * @param {MeetingSession | null | undefined} meeting
 * @returns {'Idle'|'Waiting for captions'|'Recording'|'Ended'}
 */
export function formatCaptureStatus(meeting) {
  if (!meeting) {
    return 'Idle';
  }
  if (meeting.status !== SESSION_STATUS.RECORDING) {
    return 'Ended';
  }
  return Array.isArray(meeting.entries) && meeting.entries.length > 0
    ? 'Recording'
    : 'Waiting for captions';
}

/**
 * Resolves the active tab's `sessionId` if the `chrome.tabs` API is available.
 *
 * @param {typeof chrome | undefined} chromeApi - Chrome extension API object.
 * @param {StorageArea | undefined} storageArea - Optional storage area override.
 * @returns {Promise<string | null>} Active tab session ID, or `null`.
 */
async function resolveActiveTabSessionId(chromeApi, storageArea) {
  try {
    const tabs = await chromeApi?.tabs?.query?.({ active: true, currentWindow: true });
    const activeTabId = tabs?.[0]?.id;
    if (typeof activeTabId === 'number') {
      return await getTabSession(activeTabId, storageArea);
    }
  } catch {
    // Ignore tabs query errors when running outside a standard browser popup context.
  }
  return null;
}

/**
 * Initializes the popup UI: loads settings, active tab session, and recent
 * meetings, wires toggle and action listeners, and subscribes to live storage
 * updates.
 *
 * @param {PopupDeps} [deps] - Injectable dependencies for DOM, storage, and Chrome APIs.
 * @returns {Promise<{ refresh: () => Promise<void>, destroy: () => void }>} Popup controller handle.
 */
export async function initPopup(deps = {}) {
  const doc = deps.doc ?? globalThis.document;
  const storageArea = deps.storageArea;
  const chromeApi = deps.chromeApi ?? globalThis.chrome;
  const downloadDeps = {
    doc,
    BlobImpl: deps.BlobImpl,
    urlApi: deps.urlApi,
  };

  const statusBadge = doc.getElementById('status-badge');
  const meetingTitle = doc.getElementById('meeting-title');
  const entryCount = doc.getElementById('entry-count');
  const autoEnableToggle = /** @type {HTMLInputElement | null} */ (
    doc.getElementById('auto-enable-toggle')
  );
  const mergeSpeakerToggle = /** @type {HTMLInputElement | null} */ (
    doc.getElementById('merge-speaker-toggle')
  );
  const downloadLatestBtn = /** @type {HTMLButtonElement | null} */ (
    doc.getElementById('download-latest-btn')
  );
  const openViewerBtn = /** @type {HTMLButtonElement | null} */ (
    doc.getElementById('open-viewer-btn')
  );
  const recentMeetingsList = doc.getElementById('recent-meetings');

  /** @type {ExtensionSettings} */
  let currentSettings = await getSettings(storageArea);
  /** @type {MeetingSession | null} */
  let currentPrimary = null;

  /**
   * Renders the status banner and recent meetings list from current storage state.
   *
   * @returns {Promise<void>}
   */
  async function refresh() {
    const [settings, meetings, activeSessionId] = await Promise.all([
      getSettings(storageArea),
      listMeetings(storageArea),
      resolveActiveTabSessionId(chromeApi, storageArea),
    ]);

    currentSettings = settings;
    if (autoEnableToggle) {
      autoEnableToggle.checked = Boolean(settings.autoEnableCaptions);
    }
    if (mergeSpeakerToggle) {
      mergeSpeakerToggle.checked = Boolean(settings.mergeSameSpeaker);
    }

    currentPrimary = pickPrimaryMeeting(meetings, activeSessionId);

    if (statusBadge && meetingTitle && entryCount) {
      if (currentPrimary) {
        const isRecording = currentPrimary.status === SESSION_STATUS.RECORDING;
        const captureStatus = formatCaptureStatus(currentPrimary);
        const isWaiting = captureStatus === 'Waiting for captions';
        statusBadge.textContent = captureStatus;
        statusBadge.className = `badge ${
          isWaiting
            ? 'badge--waiting'
            : isRecording
              ? 'badge--recording'
              : 'badge--ended'
        }`;
        meetingTitle.textContent =
          currentPrimary.title || currentPrimary.meetingCode || 'Untitled Meeting';
        entryCount.textContent = formatEntryCount(currentPrimary);
      } else {
        statusBadge.textContent = 'Idle';
        statusBadge.className = 'badge badge--idle';
        meetingTitle.textContent = 'No meetings recorded yet';
        entryCount.textContent = '0 entries';
      }
    }

    if (downloadLatestBtn) {
      downloadLatestBtn.disabled = !currentPrimary;
    }

    if (recentMeetingsList) {
      recentMeetingsList.textContent = '';
      const recent = meetings.slice(0, MAX_RECENT_MEETINGS);
      if (recent.length === 0) {
        const emptyItem = doc.createElement('li');
        emptyItem.className = 'recent-empty';
        emptyItem.textContent = 'No saved transcripts yet.';
        recentMeetingsList.appendChild(emptyItem);
      } else {
        for (const meeting of recent) {
          const item = doc.createElement('li');
          item.className = 'recent-item';

          const info = doc.createElement('div');
          info.className = 'recent-item-info';

          const titleEl = doc.createElement('div');
          titleEl.className = 'recent-item-title';
          titleEl.textContent = meeting.title || meeting.meetingCode || 'Untitled Meeting';

          const metaEl = doc.createElement('div');
          metaEl.className = 'recent-item-meta';
          const dateLabel = meeting.startedAt ? meeting.startedAt.slice(0, 10) : 'Unknown date';
          metaEl.textContent = `${dateLabel} · ${formatEntryCount(meeting)}`;

          info.appendChild(titleEl);
          info.appendChild(metaEl);

          const dlBtn = doc.createElement('button');
          dlBtn.type = 'button';
          dlBtn.className = 'btn btn--secondary recent-download-btn';
          dlBtn.textContent = '.yaml';
          dlBtn.setAttribute('aria-label', `Download ${titleEl.textContent} as YAML`);
          dlBtn.addEventListener('click', () => {
            triggerYamlDownload(meeting, currentSettings, downloadDeps);
          });

          item.appendChild(info);
          item.appendChild(dlBtn);
          recentMeetingsList.appendChild(item);
        }
      }
    }
  }

  const onAutoEnableChange = async () => {
    if (!autoEnableToggle) {
      return;
    }
    currentSettings = await saveSettings(
      { autoEnableCaptions: autoEnableToggle.checked },
      storageArea,
    );
  };

  const onMergeSpeakerChange = async () => {
    if (!mergeSpeakerToggle) {
      return;
    }
    currentSettings = await saveSettings(
      { mergeSameSpeaker: mergeSpeakerToggle.checked },
      storageArea,
    );
  };

  const onDownloadLatest = () => {
    if (currentPrimary) {
      triggerYamlDownload(currentPrimary, currentSettings, downloadDeps);
    }
  };

  const onOpenViewer = () => {
    const viewerUrl =
      chromeApi?.runtime?.getURL?.('src/viewer/viewer.html') ?? '../viewer/viewer.html';
    if (chromeApi?.tabs?.create) {
      chromeApi.tabs.create({ url: viewerUrl });
    } else if (globalThis.window?.open) {
      globalThis.window.open(viewerUrl, '_blank');
    }
  };

  /**
   * Refreshes popup UI when relevant keys change in `chrome.storage.local`.
   *
   * @param {Record<string, unknown>} changes - Changed storage keys.
   * @param {string} areaName - Storage area name.
   */
  const onStorageChanged = (changes, areaName) => {
    if (areaName !== 'local') {
      return;
    }
    if (
      Object.hasOwn(changes, STORAGE_KEYS.MEETINGS) ||
      Object.hasOwn(changes, STORAGE_KEYS.SETTINGS) ||
      Object.hasOwn(changes, STORAGE_KEYS.ACTIVE_TABS)
    ) {
      void refresh();
    }
  };

  autoEnableToggle?.addEventListener('change', onAutoEnableChange);
  mergeSpeakerToggle?.addEventListener('change', onMergeSpeakerChange);
  downloadLatestBtn?.addEventListener('click', onDownloadLatest);
  openViewerBtn?.addEventListener('click', onOpenViewer);
  chromeApi?.storage?.onChanged?.addListener?.(onStorageChanged);

  await refresh();

  return {
    refresh,
    destroy() {
      autoEnableToggle?.removeEventListener('change', onAutoEnableChange);
      mergeSpeakerToggle?.removeEventListener('change', onMergeSpeakerChange);
      downloadLatestBtn?.removeEventListener('click', onDownloadLatest);
      openViewerBtn?.removeEventListener('click', onOpenViewer);
      chromeApi?.storage?.onChanged?.removeListener?.(onStorageChanged);
    },
  };
}

if (typeof globalThis.document !== 'undefined' && !globalThis.__SKIP_POPUP_AUTO_INIT__) {
  if (globalThis.document.readyState === 'loading') {
    globalThis.document.addEventListener(
      'DOMContentLoaded',
      () => {
        void initPopup();
      },
      { once: true },
    );
  } else {
    void initPopup();
  }
}
