/**
 * @fileoverview Pure query parsing, meeting search, turn normalization, and safe
 * highlight range helpers for the transcript viewer.
 */

/**
 * @typedef {import('../shared/types.js').CaptionEntry} CaptionEntry
 * @typedef {import('../shared/types.js').MeetingSession} MeetingSession
 */

/**
 * @typedef {Object} SearchTerm
 * @property {'text'|'speaker'} kind
 * @property {string} value
 * @property {boolean} phrase
 */

/**
 * @typedef {Object} SearchTurn
 * @property {string} key
 * @property {string[]} sourceEntryIds
 * @property {string} speaker
 * @property {string} text
 * @property {string} timestamp
 */

/**
 * @typedef {Object} SearchResultGroup
 * @property {MeetingSession} meeting
 * @property {SearchTurn[]} turns
 * @property {boolean} metadataMatch
 * @property {number} matchCount
 * @property {string[]} matchedTerms
 */

/**
 * @typedef {Object} SearchOptions
 * @property {boolean} [mergeSameSpeaker]
 * @property {Iterable<string>} [scopedMeetingIds]
 */

/**
 * @param {string} source
 * @param {number} start
 * @returns {{ value: string, next: number }}
 */
function readQuotedTerm(source, start) {
  let value = '';
  let escaped = false;
  for (let index = start + 1; index < source.length; index += 1) {
    const character = source[index];
    if (escaped) {
      value += character;
      escaped = false;
    } else if (character === '\\') {
      escaped = true;
    } else if (character === '"') {
      return { value, next: index + 1 };
    } else {
      value += character;
    }
  }
  return { value, next: source.length };
}

/**
 * Parses a query into forgiving text and speaker terms. An unmatched quote consumes
 * the remaining input, and an empty speaker prefix is ignored while typing.
 *
 * @param {string} query
 * @returns {SearchTerm[]}
 */
export function parseSearchQuery(query) {
  const source = typeof query === 'string' ? query : '';
  const terms = [];
  let cursor = 0;

  while (cursor < source.length) {
    while (/\s/.test(source[cursor] ?? '')) cursor += 1;
    if (cursor >= source.length) break;

    const speakerPrefix = /^speaker:/i.exec(source.slice(cursor));
    if (speakerPrefix) {
      cursor += speakerPrefix[0].length;
      if (source[cursor] === '"') {
        const quoted = readQuotedTerm(source, cursor);
        const value = quoted.value.trim();
        if (value) terms.push({ kind: 'speaker', value, phrase: true });
        cursor = quoted.next;
        continue;
      }

      const value = source.slice(cursor).match(/^\S*/)?.[0] ?? '';
      if (value.trim()) {
        terms.push({ kind: 'speaker', value, phrase: false });
      }
      cursor += value.length;
      continue;
    }

    if (source[cursor] === '"') {
      const quoted = readQuotedTerm(source, cursor);
      terms.push({ kind: 'text', value: quoted.value, phrase: true });
      cursor = quoted.next;
      continue;
    }

    const value = source.slice(cursor).match(/^\S+/)?.[0] ?? '';
    if (value) terms.push({ kind: 'text', value, phrase: false });
    cursor += value.length;
  }

  return terms;
}

/**
 * Normalizes caption entries into stable display turns and optionally merges
 * consecutive entries from the same speaker.
 *
 * @param {CaptionEntry[]} entries
 * @param {boolean} mergeSameSpeaker
 * @returns {SearchTurn[]}
 */
export function buildDisplayTurns(entries, mergeSameSpeaker) {
  const turns = [];
  const safeEntries = Array.isArray(entries) ? entries : [];

  for (let index = 0; index < safeEntries.length; index += 1) {
    const entry = safeEntries[index];
    if (!entry || typeof entry.text !== 'string' || entry.text.trim() === '') {
      continue;
    }
    const speaker =
      typeof entry.speaker === 'string' && entry.speaker.trim() !== ''
        ? entry.speaker.trim()
        : 'Unknown';
    const text = entry.text.trim();
    const entryId = typeof entry.id === 'string' && entry.id !== ''
      ? entry.id
      : `${entry.timestamp || 'unknown'}_${index}`;
    const previous = turns[turns.length - 1];

    if (mergeSameSpeaker && previous?.speaker === speaker) {
      previous.text += ` ${text}`;
      previous.sourceEntryIds.push(entryId);
    } else {
      turns.push({
        key: entryId,
        sourceEntryIds: [entryId],
        speaker,
        text,
        timestamp: typeof entry.timestamp === 'string' ? entry.timestamp : '',
      });
    }
  }

  return turns;
}

/**
 * @param {string} value
 * @param {string} term
 * @returns {boolean}
 */
function includesTerm(value, term) {
  return typeof value === 'string' &&
    value.toLocaleLowerCase().includes(term.toLocaleLowerCase());
}

/**
 * @param {MeetingSession} meeting
 * @returns {string}
 */
function meetingMetadata(meeting) {
  return [meeting?.title, meeting?.meetingCode, meeting?.url]
    .filter((value) => typeof value === 'string')
    .join(' ');
}

/**
 * Searches meeting sessions with phrase, speaker, cross-field, merge-aware,
 * metadata-only, and scope semantics. A normal turn result needs at least one
 * direct speaker/text match; metadata-only meetings render once with no turns.
 *
 * @param {MeetingSession[]} meetings
 * @param {string} query
 * @param {SearchOptions} [options]
 * @returns {SearchResultGroup[]}
 */
export function searchMeetings(meetings, query, options = {}) {
  const terms = parseSearchQuery(query);
  if (terms.length === 0 || !Array.isArray(meetings)) return [];

  const mergeSameSpeaker = options.mergeSameSpeaker ?? true;
  const scope = options.scopedMeetingIds == null
    ? new Set()
    : new Set(options.scopedMeetingIds);
  const speakerTerms = terms.filter((term) => term.kind === 'speaker');
  const textTerms = terms.filter((term) => term.kind === 'text');
  const matchedTerms = terms.map((term) => term.value);

  return meetings
    .filter((meeting) =>
      meeting &&
      typeof meeting === 'object' &&
      (scope.size === 0 || scope.has(meeting.id)),
    )
    .map((meeting) => {
      const turns = buildDisplayTurns(meeting.entries, mergeSameSpeaker);
      const metadata = meetingMetadata(meeting);
      const matchingTurns = turns.filter((turn) => {
        const speakerMatches = speakerTerms.every((term) =>
          includesTerm(turn.speaker, term.value),
        );
        const textMatches = textTerms.every((term) =>
          [turn.speaker, turn.text, metadata].some((field) =>
            includesTerm(field, term.value),
          ),
        );
        const directTurnMatch =
          textTerms.length === 0 ||
          textTerms.some((term) =>
            [turn.speaker, turn.text].some((field) =>
              includesTerm(field, term.value),
            ),
          );
        return speakerMatches && textMatches && directTurnMatch;
      });
      const metadataMatch =
        speakerTerms.length === 0 &&
        matchingTurns.length === 0 &&
        textTerms.length > 0 &&
        textTerms.every((term) => includesTerm(metadata, term.value));

      return {
        meeting,
        turns: matchingTurns,
        metadataMatch,
        matchCount: matchingTurns.length,
        matchedTerms,
      };
    })
    .filter((group) => group.metadataMatch || group.matchCount > 0)
    .sort((left, right) => {
      const leftTime = Date.parse(left.meeting.startedAt) || 0;
      const rightTime = Date.parse(right.meeting.startedAt) || 0;
      return rightTime - leftTime;
    });
}

/**
 * Splits source text into non-overlapping plain-text and mark segments. The source
 * is never mutated and no segment is interpreted as markup.
 *
 * @param {string} source
 * @param {string[]} matchedTerms
 * @returns {Array<{ type: 'text'|'mark', value: string }>}
 */
export function splitHighlightedText(source, matchedTerms) {
  if (typeof source !== 'string' || source.length === 0) return [];
  if (!Array.isArray(matchedTerms) || matchedTerms.length === 0) {
    return [{ type: 'text', value: source }];
  }

  const lowerSource = source.toLocaleLowerCase();
  const ranges = [];
  for (const matchedTerm of matchedTerms) {
    if (typeof matchedTerm !== 'string' || matchedTerm.length === 0) continue;
    const term = matchedTerm.toLocaleLowerCase();
    let from = 0;
    while (from <= lowerSource.length - term.length) {
      const start = lowerSource.indexOf(term, from);
      if (start < 0) break;
      ranges.push({ start, end: start + term.length });
      from = start + term.length;
    }
  }
  ranges.sort((left, right) => left.start - right.start || left.end - right.end);

  const merged = [];
  for (const range of ranges) {
    const previous = merged[merged.length - 1];
    if (previous && range.start <= previous.end) {
      previous.end = Math.max(previous.end, range.end);
    } else {
      merged.push({ ...range });
    }
  }

  const parts = [];
  let cursor = 0;
  for (const range of merged) {
    if (range.start > cursor) {
      parts.push({ type: 'text', value: source.slice(cursor, range.start) });
    }
    parts.push({ type: 'mark', value: source.slice(range.start, range.end) });
    cursor = range.end;
  }
  if (cursor < source.length) {
    parts.push({ type: 'text', value: source.slice(cursor) });
  }
  return parts.length > 0 ? parts : [{ type: 'text', value: source }];
}
