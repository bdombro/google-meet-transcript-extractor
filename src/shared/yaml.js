/**
 * @fileoverview Pure YAML rendering and parsing, consecutive speaker turn
 * merging, timezone-aware timestamp formatting, and safe filename generation
 * for MeetingSession transcript exports.
 */

import { SESSION_STATUS } from './types.js';
import { getMeetingProvider } from '../providers/index.js';

/**
 * @typedef {import('./types.js').CaptionEntry} CaptionEntry
 * @typedef {import('./types.js').MeetingSession} MeetingSession
 */

/**
 * @typedef {Object} MergedCaptionTurn
 * @property {string} speaker - Trimmed speaker display name.
 * @property {string} text - Merged utterance text for the consecutive turn.
 * @property {string} timestamp - ISO-8601 timestamp of the first entry in the turn.
 */

/**
 * @typedef {Object} RenderYamlOptions
 * @property {boolean} [mergeSameSpeaker=true] - Whether to merge consecutive entries from the same speaker.
 * @property {string} [timeZone] - IANA timezone identifier; defaults to the current environment timezone.
 */

/**
 * @typedef {Object} ParseYamlOptions
 * @property {string} [fallbackTitle] - Fallback title (e.g. imported filename without extension).
 * @property {() => string} [now] - Clock returning ISO-8601 string if no started timestamp is present.
 * @property {string} [timeZone] - Default IANA timezone when not specified in YAML.
 * @property {string} [currentExtensionVersion] - Installed extension version used for import compatibility checks.
 */

export const EXPORT_SCHEMA_VERSION = '1';

export class MeetingYamlImportError extends Error {
  /**
   * @param {'unsupported_extension' | 'missing_required_field' | 'malformed_transcript'} code
   * @param {string} message
   */
  constructor(code, message) {
    super(message);
    this.name = 'MeetingYamlImportError';
    this.code = code;
  }
}

/**
 * Resolves a valid IANA timezone string, falling back to the runtime's current
 * timezone or `'UTC'` if unavailable.
 *
 * @param {string | null | undefined} [timeZone] - Candidate IANA timezone.
 * @returns {string} Valid IANA timezone identifier.
 */
export function resolveTimeZone(timeZone) {
  if (typeof timeZone === 'string' && timeZone.trim() !== '') {
    try {
      Intl.DateTimeFormat(undefined, { timeZone: timeZone.trim() });
      return timeZone.trim();
    } catch {
      // Fall through to system timezone.
    }
  }
  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (resolved) {
      return resolved;
    }
  } catch {
    // Fall through to UTC.
  }
  return 'UTC';
}

/**
 * Extracts calendar and clock parts (`year`, `month`, `day`, `hour`, `minute`, `second`)
 * for a `Date` in the specified IANA timezone.
 *
 * @param {Date} date - Date instance.
 * @param {string} timeZone - Valid IANA timezone.
 * @returns {{ year: number, month: number, day: number, hour: number, minute: number, second: number }}
 */
function getZonedParts(date, timeZone) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = formatter.formatToParts(date);
  /** @type {Record<string, number>} */
  const map = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = Number(part.value);
    }
  }
  return {
    year: map.year,
    month: map.month,
    day: map.day,
    hour: map.hour === 24 ? 0 : map.hour,
    minute: map.minute,
    second: map.second,
  };
}

/**
 * Converts a local date-time in `timeZone` back to an exact UTC epoch timestamp (ms).
 *
 * @param {number} year
 * @param {number} month - 1-based month (1..12)
 * @param {number} day - 1-based day (1..31)
 * @param {number} hour
 * @param {number} minute
 * @param {number} second
 * @param {string} timeZone
 * @returns {number} UTC epoch milliseconds.
 */
function zonedPartsToUtcMs(year, month, day, hour, minute, second, timeZone) {
  const targetAsUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  let candidate = targetAsUtc;
  for (let i = 0; i < 2; i += 1) {
    const observed = getZonedParts(new Date(candidate), timeZone);
    const observedAsUtc = Date.UTC(
      observed.year,
      observed.month - 1,
      observed.day,
      observed.hour,
      observed.minute,
      observed.second,
    );
    const diff = observedAsUtc - targetAsUtc;
    if (diff === 0) {
      break;
    }
    candidate -= diff;
  }
  return candidate;
}

/**
 * Formats an ISO-8601 timestamp string into `HH:MM:SS` in the target (or current)
 * timezone. Returns `'--:--:--'` when missing or invalid.
 *
 * @param {string | null | undefined} isoString - ISO-8601 timestamp string.
 * @param {{ timeZone?: string }} [options] - Optional timezone override.
 * @returns {string} Formatted `HH:MM:SS` time string, or `'--:--:--'` if invalid.
 */
export function formatTimestamp(isoString, options = {}) {
  if (typeof isoString !== 'string' || isoString.trim() === '') {
    return '--:--:--';
  }

  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return '--:--:--';
  }

  const timeZone = resolveTimeZone(options?.timeZone);
  const parts = getZonedParts(date, timeZone);
  const hours = String(parts.hour).padStart(2, '0');
  const minutes = String(parts.minute).padStart(2, '0');
  const seconds = String(parts.second).padStart(2, '0');
  return `${hours}:${minutes}:${seconds}`;
}

/**
 * Merges consecutive caption entries spoken by the same speaker into single turns.
 * Trims speaker names and caption text, preserves chronological order, and never
 * mutates the input array or its elements.
 *
 * @param {CaptionEntry[] | null | undefined} entries - Ordered list of captured caption entries.
 * @returns {MergedCaptionTurn[]} New array of merged speaker turns.
 */
export function mergeConsecutiveEntries(entries) {
  if (!Array.isArray(entries) || entries.length === 0) {
    return [];
  }

  /** @type {MergedCaptionTurn[]} */
  const merged = [];

  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') {
      continue;
    }

    const speaker =
      typeof entry.speaker === 'string' && entry.speaker.trim() !== ''
        ? entry.speaker.trim()
        : 'Unknown';
    const text = typeof entry.text === 'string' ? entry.text.trim() : '';

    if (text === '') {
      continue;
    }

    const lastTurn = merged[merged.length - 1];
    if (lastTurn && lastTurn.speaker === speaker) {
      lastTurn.text = `${lastTurn.text} ${text}`;
    } else {
      merged.push({
        speaker,
        text,
        timestamp: typeof entry.timestamp === 'string' ? entry.timestamp : '',
      });
    }
  }

  return merged;
}

/**
 * Sanitizes a string segment so it is safe to use in cross-platform filenames.
 *
 * @param {string} value - Raw title or meeting code segment.
 * @param {{ separator?: string, replaceHyphens?: boolean }} [options] - Sanitization options.
 * @returns {string} Filesystem-safe slug.
 */
function sanitizeFilenameSegment(value, options = {}) {
  const sep = options.separator ?? '-';
  let result = value.replace(/[/\\:*?"<>|\x00-\x1f]+/g, sep).replace(/\s+/g, sep);
  if (options.replaceHyphens) {
    result = result.replace(/-/g, sep);
  }
  const escapedSep = sep.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return result
    .replace(new RegExp(`${escapedSep}+`, 'g'), sep)
    .replace(/^[._-]+|[._-]+$/g, '')
    .slice(0, 80);
}

/**
 * Builds a filesystem-safe `.yaml` filename for a meeting session in the form
 * `YYYYMMDD_HHMM__{title}.yaml`, using the resolved timezone for the timestamp
 * prefix and falling back to the meeting or stream identifier when title is empty.
 *
 * @param {Partial<MeetingSession> | null | undefined} session - Meeting session metadata.
 * @param {{ timeZone?: string }} [options] - Optional timezone override.
 * @returns {string} Safe `.yaml` filename.
 */
export function formatMeetingFilename(session, options = {}) {
  let timestampPrefix = 'unknown-date';
  if (typeof session?.startedAt === 'string' && session.startedAt.trim() !== '') {
    const parsed = new Date(session.startedAt);
    if (!Number.isNaN(parsed.getTime())) {
      const timeZone = resolveTimeZone(options?.timeZone);
      const parts = getZonedParts(parsed, timeZone);
      const y = parts.year;
      const m = String(parts.month).padStart(2, '0');
      const d = String(parts.day).padStart(2, '0');
      const hh = String(parts.hour).padStart(2, '0');
      const mm = String(parts.minute).padStart(2, '0');
      timestampPrefix = `${y}${m}${d}_${hh}${mm}`;
    }
  }

  const rawCode =
    typeof session?.meetingCode === 'string' && session.meetingCode.trim() !== ''
      ? session.meetingCode.trim()
      : 'transcript';
  const safeCode = sanitizeFilenameSegment(rawCode) || 'transcript';

  const rawTitle = typeof session?.title === 'string' ? session.title.trim() : '';
  const safeTitle = rawTitle
    ? sanitizeFilenameSegment(rawTitle, { separator: '_', replaceHyphens: true })
    : '';
  const titlePart = safeTitle || safeCode;

  return `${timestampPrefix}__${titlePart}.yaml`;
}

/**
 * Formats a scalar value safely for YAML output.
 *
 * @param {string | null | undefined} value - Raw string value.
 * @param {boolean} [forceQuote=false] - Whether to always double-quote non-null values.
 * @returns {string} YAML scalar representation.
 */
function formatYamlScalar(value, forceQuote = false) {
  if (value === null || value === undefined || value === '') {
    return 'null';
  }
  const str = String(value);
  if (forceQuote) {
    return JSON.stringify(str);
  }
  const needsQuotes =
    /^[\s\-?:,\[\]{}#&*!|>'"%@`]|[\s]$/.test(str) ||
    /[:#]\s|\n|\r/.test(str) ||
    /^(?:true|false|null|yes|no|on|off|~|[-+]?\d+(?:\.\d+)?)$/i.test(str);
  return needsQuotes ? JSON.stringify(str) : str;
}

/**
 * Unquotes a YAML scalar string (`"..."` or `'...'`), returning `null` for `null`/`~`.
 *
 * @param {string} raw - Raw YAML scalar substring.
 * @returns {string | null} Parsed string or `null`.
 */
function parseYamlScalar(raw) {
  const trimmed = raw.trim();
  if (trimmed === '' || trimmed === 'null' || trimmed === '~') {
    return null;
  }
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return trimmed.slice(1, -1);
    }
  }
  if (trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  return trimmed;
}

/**
 * Wraps plain text at a maximum line width without splitting words.
 * Existing line breaks are preserved as blank or line boundaries.
 *
 * @param {string} text - Plain text to wrap.
 * @param {number} [width=120] - Maximum line length.
 * @returns {string[]} Wrapped text lines.
 */
function wrapTextLines(text, width = 120) {
  /** @type {string[]} */
  const wrapped = [];

  for (const sourceLine of String(text ?? '').replace(/\r\n?/g, '\n').split('\n')) {
    if (sourceLine.trim() === '') {
      wrapped.push('');
      continue;
    }

    const words = sourceLine.trim().split(/\s+/);
    let line = '';
    for (const word of words) {
      if (line === '') {
        line = word;
      } else if (line.length + 1 + word.length <= width) {
        line += ` ${word}`;
      } else {
        wrapped.push(line);
        line = word;
      }
    }
    if (line !== '') {
      wrapped.push(line);
    }
  }

  return wrapped;
}

/**
 * Renders a `MeetingSession` into a pure YAML document containing meeting
 * metadata (`timezone`, `started`, `ended`, `speakers`, etc.) and `transcript`
 * entries with `HH:MM:SS` timestamps in the selected/current timezone.
 *
 * @param {MeetingSession} session - Meeting session to render.
 * @param {RenderYamlOptions} [options] - Optional rendering configuration.
 * @returns {string} Formatted YAML document.
 */
export function renderMeetingYaml(session, options = {}) {
  const mergeSameSpeaker = options?.mergeSameSpeaker ?? true;
  const timeZone = resolveTimeZone(options?.timeZone);
  const entries = Array.isArray(session?.entries) ? session.entries : [];

  const title =
    (typeof session?.title === 'string' && session.title.trim()) ||
    (typeof session?.meetingCode === 'string' && session.meetingCode.trim()) ||
    'Untitled Meeting';

  /** @type {string[]} */
  const speakers = [];
  const seenSpeakers = new Set();
  for (const entry of entries) {
    const speaker =
      typeof entry?.speaker === 'string' && entry.speaker.trim() !== ''
        ? entry.speaker.trim()
        : '';
    if (speaker && !seenSpeakers.has(speaker)) {
      seenSpeakers.add(speaker);
      speakers.push(speaker);
    }
  }

  /** @type {MergedCaptionTurn[]} */
  const turns = mergeSameSpeaker
    ? mergeConsecutiveEntries(entries)
    : entries
        .filter((entry) => entry && typeof entry.text === 'string' && entry.text.trim() !== '')
        .map((entry) => ({
          speaker:
            typeof entry.speaker === 'string' && entry.speaker.trim() !== ''
              ? entry.speaker.trim()
              : 'Unknown',
          text: entry.text.trim(),
          timestamp: typeof entry.timestamp === 'string' ? entry.timestamp : '',
        }));

  const lines = [
    `title: ${formatYamlScalar(title)}`,
    `exportSchemaVersion: "${EXPORT_SCHEMA_VERSION}"`,
    ...(typeof session?.extensionVersion === 'string' && session.extensionVersion
      ? [`extensionVersion: ${formatYamlScalar(session.extensionVersion)}`]
      : []),
    `url: ${formatYamlScalar(session?.url || null)}`,
    `timezone: ${formatYamlScalar(timeZone)}`,
    `joinedAt: ${formatYamlScalar(session?.startedAt || null)}`,
    `leftAt: ${formatYamlScalar(session?.endedAt || null)}`,
    speakers.length > 0 ? 'speakers:' : 'speakers: []',
    ...speakers.map((speaker) => `  - ${formatYamlScalar(speaker)}`),
    turns.length > 0 ? 'transcript:' : 'transcript: []',
  ];

  for (const turn of turns) {
    const timeStr = formatTimestamp(turn.timestamp, { timeZone });
    lines.push(`  - timestamp: ${formatYamlScalar(timeStr, true)}`);
    lines.push(`    speaker: ${formatYamlScalar(turn.speaker)}`);
    lines.push('    text: |-');
    for (const textLine of wrapTextLines(turn.text, 120)) {
      lines.push(textLine === '' ? '      ' : `      ${textLine}`);
    }
  }

  lines.push('');
  return lines.join('\n');
}

/**
 * Generates a stable short hash for deterministic IDs when importing YAML files
 * that lack a Meet URL or `joinedAt` metadata.
 *
 * @param {string} input - Input string to hash.
 * @returns {string} Base-36 hash string.
 */
function hashString(input) {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

/**
 * Parses a basic semantic version string.
 *
 * @param {string | null | undefined} version
 * @returns {{ major: number, minor: number, patch: number } | null}
 */
function parseSemanticVersion(version) {
  if (typeof version !== 'string') {
    return null;
  }
  const match = version.trim().match(/^v?(\d+)\.(\d+)\.(\d+)/);
  if (!match) {
    return null;
  }
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
  };
}

/**
 * Rejects imports that are newer than the installed extension or at least one
 * major version behind the installed extension.
 *
 * @param {string | null | undefined} importedVersion
 * @param {string | null | undefined} currentVersion
 * @returns {boolean}
 */
export function shouldRejectImportVersion(importedVersion, currentVersion) {
  const imported = parseSemanticVersion(importedVersion);
  const current = parseSemanticVersion(currentVersion);
  if (!imported || !current) {
    return false;
  }

  if (imported.major > current.major) {
    return true;
  }
  if (imported.major === current.major) {
    if (imported.minor > current.minor) {
      return true;
    }
    if (imported.minor === current.minor && imported.patch > current.patch) {
      return true;
    }
  }
  if (current.major - imported.major >= 1) {
    return true;
  }
  return false;
}

/**
 * Parses a pure YAML transcript document into a `MeetingSession` object,
 * resolving local `HH:MM:SS` entry timestamps against `timezone` and `joinedAt`.
 *
 * @param {string} yamlText - Raw `.yaml` file contents.
 * @param {ParseYamlOptions} [options] - Optional fallback title, clock, and default timezone.
 * @returns {MeetingSession} Parsed meeting session ready for storage.
 */
export function parseMeetingYaml(yamlText, options = {}) {
  const normalized = typeof yamlText === 'string' ? yamlText.replace(/\r\n?/g, '\n') : '';
  const fallbackNow =
    typeof options?.now === 'function' ? options.now : () => new Date().toISOString();

  /** @type {Record<string, string | null>} */
  const meta = {};
  /** @type {Array<{ timestamp?: string | null, speaker?: string | null, text?: string | null }>} */
  const rawTranscript = [];

  let section = null;
  let currentItem = null;
  let blockTextLines = null;
  let blockTextIndent = 0;
  let sawTranscript = false;

  for (const rawLine of normalized.split('\n')) {
    if (blockTextLines !== null) {
      if (rawLine.trim() === '') {
        blockTextLines.push('');
        continue;
      }
      const indent = rawLine.match(/^ */)?.[0].length ?? 0;
      if (indent >= blockTextIndent) {
        blockTextLines.push(rawLine.slice(blockTextIndent));
        continue;
      }
      if (currentItem) {
        currentItem.text = blockTextLines.join('\n').replace(/\n+$/, '');
      }
      blockTextLines = null;
      blockTextIndent = 0;
    }

    if (!rawLine.trim() || rawLine.trim().startsWith('#')) {
      continue;
    }

    const topMatch = rawLine.match(/^([A-Za-z0-9_]+):\s*(.*)$/);
    if (topMatch) {
      const key = topMatch[1].toLowerCase();
      const rawVal = topMatch[2].trim();
      section = key;
      currentItem = null;
      if (key === 'transcript') {
        sawTranscript = true;
      }
      if (rawVal !== '' && rawVal !== '[]') {
        meta[key] = parseYamlScalar(rawVal);
      }
      continue;
    }

    if (section === 'transcript') {
      const itemStart = rawLine.match(/^\s*-\s+([A-Za-z0-9_]+):\s*(.*)$/);
      if (itemStart) {
        currentItem = {};
        rawTranscript.push(currentItem);
        currentItem[itemStart[1].toLowerCase()] = parseYamlScalar(itemStart[2]);
        continue;
      }

      const itemProp = rawLine.match(/^\s+([A-Za-z0-9_]+):\s*(.*)$/);
      if (itemProp && currentItem) {
        const key = itemProp[1].toLowerCase();
        const rawVal = itemProp[2].trim();
        if (key === 'text' && /^[>|][+-]?$/.test(rawVal)) {
          blockTextLines = [];
          blockTextIndent = (rawLine.match(/^ */)?.[0].length ?? 0) + 2;
        } else {
          currentItem[key] = parseYamlScalar(rawVal);
        }
      }
    }
  }

  if (blockTextLines !== null && currentItem) {
    currentItem.text = blockTextLines.join('\n').replace(/\n+$/, '');
  }

  const exportSchemaVersion = meta.exportschemaversion || null;
  if (!exportSchemaVersion) {
    throw new MeetingYamlImportError(
      'missing_required_field',
      'Missing exportSchemaVersion',
    );
  }

  const importedExtensionVersion = meta.extensionversion || null;
  if (
    shouldRejectImportVersion(
      importedExtensionVersion,
      options?.currentExtensionVersion,
    )
  ) {
    throw new MeetingYamlImportError(
      'unsupported_extension',
      `Incompatible extension version: ${importedExtensionVersion}`,
    );
  }

  const title =
    meta.title ||
    (typeof options?.fallbackTitle === 'string' && options.fallbackTitle.trim()) ||
    'Imported Meeting';
  if (!meta.title) {
    throw new MeetingYamlImportError('missing_required_field', 'Missing title');
  }
  if (!meta.timezone) {
    throw new MeetingYamlImportError('missing_required_field', 'Missing timezone');
  }
  if (!meta.joinedat) {
    throw new MeetingYamlImportError('missing_required_field', 'Missing joinedAt');
  }
  if (!sawTranscript) {
    throw new MeetingYamlImportError('malformed_transcript', 'Missing transcript');
  }
  const url = meta.url || '';
  let meetingCode = '';
  if (typeof url === 'string' && url) {
    try {
      const parsedUrl = new URL(url);
      if (parsedUrl.hostname.toLowerCase() === 'meet.google.com') {
        const provider = getMeetingProvider(parsedUrl.pathname);
        meetingCode = provider?.parseMeetingId(parsedUrl.pathname) || '';
      }
    } catch {
      // Keep imports with malformed optional URLs while omitting a route identifier.
    }
  }
  const timeZone = resolveTimeZone(meta.timezone || options?.timeZone);

  const startedAtRaw = meta.joinedat || null;
  const startedMs = startedAtRaw ? Date.parse(startedAtRaw) : Number.NaN;
  const startedAt = !Number.isNaN(startedMs)
    ? new Date(startedMs).toISOString()
    : startedAtRaw || fallbackNow();

  const endedAtRaw = meta.leftat || null;
  const endedMs = endedAtRaw ? Date.parse(endedAtRaw) : Number.NaN;
  const endedAt = !Number.isNaN(endedMs) ? new Date(endedMs).toISOString() : endedAtRaw;
  const status = endedAt ? SESSION_STATUS.ENDED : SESSION_STATUS.RECORDING;

  const baseParts = !Number.isNaN(startedMs) ? getZonedParts(new Date(startedMs), timeZone) : null;
  let dayOffset = 0;
  let prevSecondsOfDay = baseParts
    ? baseParts.hour * 3600 + baseParts.minute * 60 + baseParts.second
    : -1;

  /** @type {CaptionEntry[]} */
  const entries = [];

  for (const item of rawTranscript) {
    const text = typeof item.text === 'string' ? item.text.trim() : '';
    if (!text) {
      continue;
    }

    const speaker =
      typeof item.speaker === 'string' && item.speaker.trim() !== ''
        ? item.speaker.trim()
        : 'Unknown';

    let entryTimestamp = '';
    const timeToken = typeof item.timestamp === 'string' ? item.timestamp.trim() : '';
    const hmsMatch = timeToken.match(/^(\d{2}):(\d{2}):(\d{2})$/);
    if (hmsMatch && baseParts) {
      const hh = Number(hmsMatch[1]);
      const mm = Number(hmsMatch[2]);
      const ss = Number(hmsMatch[3]);
      const secondsOfDay = hh * 3600 + mm * 60 + ss;
      if (prevSecondsOfDay >= 0 && secondsOfDay + 3600 < prevSecondsOfDay) {
        dayOffset += 1;
      }
      prevSecondsOfDay = secondsOfDay;
      const utcMs = zonedPartsToUtcMs(
        baseParts.year,
        baseParts.month,
        baseParts.day + dayOffset,
        hh,
        mm,
        ss,
        timeZone,
      );
      entryTimestamp = new Date(utcMs).toISOString();
    } else if (timeToken && !Number.isNaN(Date.parse(timeToken))) {
      entryTimestamp = new Date(Date.parse(timeToken)).toISOString();
    }

    entries.push({
      id: `imp_${entries.length + 1}`,
      speaker,
      text,
      avatarUrl: null,
      timestamp: entryTimestamp,
      updatedAt: entryTimestamp,
    });
  }

  const id =
    meetingCode && !Number.isNaN(startedMs)
      ? `${meetingCode}_${startedMs}`
      : `imported_${hashString(`${title}\n${url}\n${startedAtRaw || ''}\n${normalized}`)}`;

  return {
    id,
    meetingCode,
    title,
    url,
    startedAt,
    endedAt: endedAt ?? null,
    status,
    entries,
    ...(meta.extensionversion ? { extensionVersion: meta.extensionversion } : {}),
  };
}
