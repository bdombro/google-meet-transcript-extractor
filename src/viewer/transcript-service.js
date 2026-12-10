/**
 * @fileoverview Read-only transcript access service for agent tools.
 */

import { searchMeetings } from './search.js';

/**
 * @typedef {import('../shared/types.js').CaptionEntry} CaptionEntry
 * @typedef {import('../shared/types.js').MeetingSession} MeetingSession
 */

const LIMITS = Object.freeze({
  list: 100,
  search: 50,
  outline: 250,
  context: 50,
  range: 250,
  recent: 50,
  watch: 100,
  watchMs: 60000,
});

/**
 * Structured service failure for WebMCP tool error mapping.
 */
export class TranscriptServiceError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {Record<string, unknown>} [details]
   */
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'TranscriptServiceError';
    this.code = code;
    this.details = details;
  }
}

/**
 * @param {unknown} value
 * @param {number} fallback
 * @param {number} maximum
 * @returns {number}
 */
function limit(value, fallback, maximum) {
  if (!Number.isInteger(value)) return fallback;
  return Math.min(Math.max(value, 1), maximum);
}

/**
 * @param {MeetingSession} meeting
 * @returns {Record<string, unknown>}
 */
function meetingSummary(meeting) {
  const entries = Array.isArray(meeting?.entries) ? meeting.entries : [];
  return {
    meetingId: meeting.id,
    title: meeting.title || meeting.meetingCode || 'Untitled Meeting',
    meetingCode: meeting.meetingCode || '',
    url: meeting.url || '',
    status: meeting.status || 'unknown',
    startedAt: meeting.startedAt || null,
    endedAt: meeting.endedAt || null,
    speakers: [
      ...new Set(entries.map((entry) => entry?.speaker).filter(Boolean)),
    ],
    captionCount: entries.length,
    latestTurnId: entries.at(-1)?.id || null,
  };
}

/**
 * @param {string} meetingId
 * @param {CaptionEntry} entry
 * @returns {Record<string, unknown>}
 */
function turnResult(meetingId, entry) {
  return {
    meetingId,
    turnId: entry.id,
    timestamp: entry.timestamp,
    speaker: entry.speaker || 'Unknown',
    text: entry.text || '',
  };
}

/**
 * @param {string} text
 * @param {number} [maximum]
 * @returns {string}
 */
function firstSentence(text, maximum = 140) {
  const normalized = String(text || '').replace(/\s+/g, ' ').trim();
  const sentence = normalized.match(/^.*?[.!?](?:\s|$)/)?.[0]?.trim() || normalized;
  return sentence.length <= maximum ? sentence : `${sentence.slice(0, maximum - 1)}…`;
}

/**
 * @param {MeetingSession[]} meetings
 * @returns {MeetingSession[]}
 */
function newestFirst(meetings) {
  return [...meetings].sort(
    (left, right) =>
      (Date.parse(right.startedAt) || 0) - (Date.parse(left.startedAt) || 0),
  );
}

/**
 * @param {MeetingSession[]} meetings
 * @param {string} meetingId
 * @returns {MeetingSession}
 */
function requireMeeting(meetings, meetingId) {
  const meeting = meetings.find((item) => item.id === meetingId);
  if (!meeting) {
    throw new TranscriptServiceError('meeting_not_found', 'Meeting not found.', {
      meetingId,
    });
  }
  return meeting;
}

/**
 * @param {CaptionEntry[]} entries
 * @param {string} turnId
 * @returns {number}
 */
function requireTurnIndex(entries, turnId) {
  const index = entries.findIndex((entry) => entry.id === turnId);
  if (index < 0) {
    throw new TranscriptServiceError('turn_not_found', 'Turn not found.', { turnId });
  }
  return index;
}

/**
 * @param {string|undefined} cursor
 * @param {CaptionEntry[]} entries
 * @returns {number}
 */
function afterTurnIndex(cursor, entries) {
  if (!cursor) return -1;
  return requireTurnIndex(entries, cursor);
}

/**
 * @param {string[]} terms
 * @param {string|undefined} speaker
 * @returns {string}
 */
function queryWithSpeaker(terms, speaker) {
  if (!speaker) return terms;
  const escaped = String(speaker).replaceAll('"', '\\"');
  return `${terms} speaker:"${escaped}"`.trim();
}

/**
 * Creates a read-only transcript service.
 *
 * @param {{
 *   readMeetings: () => Promise<MeetingSession[]>|MeetingSession[],
 *   pollIntervalMs?: number
 * }} options
 */
export function createTranscriptService({ readMeetings, pollIntervalMs = 250 }) {
  if (typeof readMeetings !== 'function') {
    throw new TypeError('readMeetings must be a function');
  }
  const destroyController = new AbortController();
  const read = async () => {
    const meetings = await readMeetings();
    return Array.isArray(meetings) ? meetings : [];
  };

  return {
    destroy() {
      destroyController.abort();
    },

    /**
     * @param {{ afterCursor?: string, limit?: number, status?: string, dateAfter?: string, dateBefore?: string }} [input]
     */
    async listTranscripts(input = {}) {
      const boundedLimit = limit(input.limit, 20, LIMITS.list);
      let meetings = newestFirst(await read());
      if (input.status) meetings = meetings.filter((meeting) => meeting.status === input.status);
      if (input.dateAfter) {
        const dateAfter = Date.parse(input.dateAfter);
        meetings = meetings.filter((meeting) => Date.parse(meeting.startedAt) >= dateAfter);
      }
      if (input.dateBefore) {
        const dateBefore = Date.parse(input.dateBefore);
        meetings = meetings.filter((meeting) => Date.parse(meeting.startedAt) < dateBefore);
      }
      const start = input.afterCursor
        ? Math.max(0, meetings.findIndex((meeting) => meeting.id === input.afterCursor) + 1)
        : 0;
      const page = meetings.slice(start, start + boundedLimit);
      return {
        meetings: page.map(meetingSummary),
        cursor: page.at(-1)?.id || input.afterCursor || null,
        hasMore: start + page.length < meetings.length,
      };
    },

    /**
     * @param {{ query: string, speaker?: string, dateAfter?: string, dateBefore?: string, limit?: number }} input
     */
    async searchTranscripts(input = {}) {
      const query = typeof input.query === 'string' ? input.query.trim() : '';
      if (!query) {
        throw new TranscriptServiceError('invalid_input', 'query is required.');
      }
      const boundedLimit = limit(input.limit, 20, LIMITS.search);
      const meetings = (await read()).filter((meeting) => {
        const started = Date.parse(meeting.startedAt);
        return (!input.dateAfter || started >= Date.parse(input.dateAfter)) &&
          (!input.dateBefore || started < Date.parse(input.dateBefore));
      });
      const results = searchMeetings(
        meetings,
        queryWithSpeaker(query, input.speaker),
        { mergeSameSpeaker: false },
      ).slice(0, boundedLimit);
      return {
        query,
        results: results.map((group) => ({
          meeting: meetingSummary(group.meeting),
          metadataMatch: group.metadataMatch,
          matchCount: group.matchCount,
          matches: group.turns.slice(0, boundedLimit).map((turn) => ({
            meetingId: group.meeting.id,
            turnId: turn.key,
            timestamp: turn.timestamp,
            speaker: turn.speaker,
            snippet: firstSentence(turn.text, 180),
          })),
        })),
        resultCount: results.length,
      };
    },

    /**
     * @param {{ meetingId?: string, recentLimit?: number }} [input]
     */
    async getMeetingContext(input = {}) {
      const meetings = await read();
      const meetingId = input.meetingId || 'current';
      const meeting =
        meetingId === 'current'
          ? newestFirst(meetings.filter((item) => item.status === 'recording'))[0]
          : meetings.find((item) => item.id === meetingId);
      if (!meeting) {
        if (meetingId !== 'current') {
          throw new TranscriptServiceError('meeting_not_found', 'Meeting not found.', {
            meetingId,
          });
        }
        return {
          meetingStatus: 'none',
          meeting: null,
          recentTurns: [],
          cursor: null,
        };
      }
      const entries = Array.isArray(meeting.entries) ? meeting.entries : [];
      const recentLimit = limit(input.recentLimit, 8, LIMITS.recent);
      return {
        meetingStatus: meeting.status,
        meeting: meetingSummary(meeting),
        recentTurns: entries.slice(-recentLimit).map((entry) =>
          turnResult(meeting.id, entry),
        ),
        cursor: entries.at(-1)?.id || null,
      };
    },

    /**
     * @param {{ meetingId: string, afterTurnId?: string, limit?: number }} input
     */
    async getTranscriptOutline(input = {}) {
      const meeting = requireMeeting(await read(), input.meetingId);
      const entries = Array.isArray(meeting.entries) ? meeting.entries : [];
      const startIndex = afterTurnIndex(input.afterTurnId, entries) + 1;
      const boundedLimit = limit(input.limit, 100, LIMITS.outline);
      const page = entries.slice(startIndex, startIndex + boundedLimit);
      return {
        meetingId: meeting.id,
        turns: page.map((entry) => ({
          ...turnResult(meeting.id, entry),
          preview: firstSentence(entry.text),
          text: undefined,
        })),
        cursor: page.at(-1)?.id || input.afterTurnId || null,
        hasMore: startIndex + page.length < entries.length,
      };
    },

    /**
     * @param {{ meetingId: string, turnId: string, before?: number, after?: number }} input
     */
    async getTranscriptContext(input = {}) {
      const meeting = requireMeeting(await read(), input.meetingId);
      const entries = Array.isArray(meeting.entries) ? meeting.entries : [];
      const index = requireTurnIndex(entries, input.turnId);
      const before = limit(input.before, 3, LIMITS.context);
      const after = limit(input.after, 3, LIMITS.context);
      const start = Math.max(0, index - before);
      const end = Math.min(entries.length, index + after + 1);
      return {
        meetingId: meeting.id,
        turnId: input.turnId,
        turns: entries.slice(start, end).map((entry) =>
          turnResult(meeting.id, entry),
        ),
      };
    },

    /**
     * @param {{
     *   meetingId: string,
     *   startTurnId?: string,
     *   endTurnId?: string,
     *   startTimestamp?: string,
     *   endTimestamp?: string,
     *   afterTurnId?: string,
     *   limit?: number
     * }} input
     */
    async getTurnRange(input = {}) {
      const meeting = requireMeeting(await read(), input.meetingId);
      const entries = Array.isArray(meeting.entries) ? meeting.entries : [];
      let start = afterTurnIndex(input.afterTurnId, entries) + 1;
      let end = entries.length;

      if (input.startTurnId) start = requireTurnIndex(entries, input.startTurnId);
      if (input.endTurnId) end = requireTurnIndex(entries, input.endTurnId) + 1;
      if (input.startTimestamp) {
        const timestamp = Date.parse(input.startTimestamp);
        if (Number.isNaN(timestamp)) {
          throw new TranscriptServiceError('invalid_timestamp', 'Invalid startTimestamp.', {
            startTimestamp: input.startTimestamp,
          });
        }
        const timestampIndex = entries.findIndex(
          (entry) => Date.parse(entry.timestamp) >= timestamp,
        );
        start = Math.max(start, timestampIndex < 0 ? entries.length : timestampIndex);
      }
      if (input.endTimestamp) {
        const timestamp = Date.parse(input.endTimestamp);
        if (Number.isNaN(timestamp)) {
          throw new TranscriptServiceError('invalid_timestamp', 'Invalid endTimestamp.', {
            endTimestamp: input.endTimestamp,
          });
        }
        const last = entries.findLastIndex(
          (entry) => Date.parse(entry.timestamp) <= timestamp,
        );
        end = Math.min(end, last + 1);
      }
      if (end < start) {
        throw new TranscriptServiceError('invalid_range', 'Range ends before it starts.');
      }

      const boundedLimit = limit(input.limit, 50, LIMITS.range);
      const page = entries.slice(start, end).slice(0, boundedLimit);
      return {
        meetingId: meeting.id,
        turns: page.map((entry) => turnResult(meeting.id, entry)),
        cursor: page.at(-1)?.id || input.afterTurnId || input.startTurnId || null,
        hasMore: start + page.length < end,
      };
    },

    /**
     * @param {{
     *   meetingId?: string,
     *   afterTurnId?: string,
     *   limit?: number,
     *   maxWaitMs?: number,
     *   signal?: AbortSignal
     * }} [input]
     */
    async watchTranscript(input = {}) {
      const meetingId = input.meetingId || 'current';
      const boundedLimit = limit(input.limit, 20, LIMITS.watch);
      const waitMs = Math.min(
        Math.max(Number(input.maxWaitMs) || 30000, 0),
        LIMITS.watchMs,
      );
      const startedAt = Date.now();

      while (!destroyController.signal.aborted) {
        if (input.signal?.aborted) {
          return {
            meetingId,
            turns: [],
            cursor: input.afterTurnId || null,
            meetingStatus: 'aborted',
            timedOut: false,
            ended: false,
          };
        }
        const meetings = await read();
        const meeting =
          meetingId === 'current'
            ? newestFirst(meetings.filter((item) => item.status === 'recording'))[0]
            : meetings.find((item) => item.id === meetingId);
        if (!meeting) {
          return {
            meetingId,
            turns: [],
            cursor: input.afterTurnId || null,
            meetingStatus: meetingId === 'current' ? 'none' : 'not_found',
            timedOut: false,
            ended: meetingId !== 'current',
          };
        }
        const entries = Array.isArray(meeting.entries) ? meeting.entries : [];
        const afterIndex = input.afterTurnId
          ? requireTurnIndex(entries, input.afterTurnId)
          : entries.length - 1;
        const next = entries.slice(afterIndex + 1, afterIndex + 1 + boundedLimit);
        if (next.length > 0) {
          return {
            meetingId: meeting.id,
            turns: next.map((entry) => turnResult(meeting.id, entry)),
            cursor: next.at(-1)?.id || input.afterTurnId || null,
            meetingStatus: meeting.status,
            timedOut: false,
            ended: meeting.status !== 'recording',
          };
        }
        if (meeting.status !== 'recording') {
          return {
            meetingId: meeting.id,
            turns: [],
            cursor: input.afterTurnId || entries.at(-1)?.id || null,
            meetingStatus: meeting.status,
            timedOut: false,
            ended: true,
          };
        }
        if (Date.now() - startedAt >= waitMs) {
          return {
            meetingId: meeting.id,
            turns: [],
            cursor: input.afterTurnId || entries.at(-1)?.id || null,
            meetingStatus: meeting.status,
            timedOut: true,
            ended: false,
          };
        }
        await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
      }

      return {
        meetingId,
        turns: [],
        cursor: input.afterTurnId || null,
        meetingStatus: 'aborted',
        timedOut: false,
        ended: false,
      };
    },
  };
}
