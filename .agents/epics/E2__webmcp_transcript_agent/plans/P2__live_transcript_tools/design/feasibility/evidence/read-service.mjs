import { searchMeetings } from '../../../../../../../../src/viewer/search.js';

function normalizeLimit(value, fallback, maximum) {
  if (!Number.isInteger(value)) return fallback;
  return Math.min(Math.max(value, 1), maximum);
}

function meetingMetadata(meeting) {
  return {
    meetingId: meeting.id,
    title: meeting.title || meeting.meetingCode || 'Untitled Meeting',
    meetingCode: meeting.meetingCode || '',
    url: meeting.url || '',
    status: meeting.status || 'unknown',
    startedAt: meeting.startedAt || null,
    endedAt: meeting.endedAt || null,
    speakers: [
      ...new Set(
        (meeting.entries || []).map((entry) => entry?.speaker).filter(Boolean),
      ),
    ],
    captionCount: Array.isArray(meeting.entries) ? meeting.entries.length : 0,
    latestTurnId: meeting.entries?.at(-1)?.id || null,
  };
}

function turnResult(entry) {
  return {
    meetingId: null,
    turnId: entry.id,
    timestamp: entry.timestamp,
    speaker: entry.speaker || 'Unknown',
    text: entry.text || '',
  };
}

function firstSentence(text, maximum = 120) {
  const normalized = String(text || '').replace(/\s+/g, ' ').trim();
  const sentence = normalized.match(/^.*?[.!?](?:\s|$)/)?.[0]?.trim() || normalized;
  return sentence.length <= maximum ? sentence : `${sentence.slice(0, maximum - 1)}…`;
}

function sortedMeetings(meetings) {
  return [...meetings].sort((left, right) =>
    (Date.parse(right.startedAt) || 0) - (Date.parse(left.startedAt) || 0),
  );
}

function meetingById(meetings, meetingId) {
  return meetings.find((meeting) => meeting.id === meetingId) || null;
}

export function createReadService({ readMeetings, pollIntervalMs = 20 }) {
  const read = async () => {
    const meetings = await readMeetings();
    return Array.isArray(meetings) ? meetings : [];
  };

  return {
    async listTranscripts({ afterCursor, limit = 20, status, dateAfter, dateBefore } = {}) {
      let meetings = sortedMeetings(await read());
      if (status) meetings = meetings.filter((meeting) => meeting.status === status);
      if (dateAfter) meetings = meetings.filter((meeting) => Date.parse(meeting.startedAt) >= Date.parse(dateAfter));
      if (dateBefore) meetings = meetings.filter((meeting) => Date.parse(meeting.startedAt) < Date.parse(dateBefore));
      const boundedLimit = normalizeLimit(limit, 20, 100);
      const start = afterCursor
        ? Math.max(0, meetings.findIndex((meeting) => meeting.id === afterCursor) + 1)
        : 0;
      const page = meetings.slice(start, start + boundedLimit);
      return {
        meetings: page.map(meetingMetadata),
        cursor: page.at(-1)?.id || afterCursor || null,
        hasMore: start + page.length < meetings.length,
      };
    },

    async searchTranscripts({ query, speaker, dateAfter, dateBefore, limit = 20 } = {}) {
      const boundedLimit = normalizeLimit(limit, 20, 50);
      const meetings = await read();
      const scoped = meetings.filter((meeting) => {
        const started = Date.parse(meeting.startedAt);
        return (!dateAfter || started >= Date.parse(dateAfter)) &&
          (!dateBefore || started < Date.parse(dateBefore));
      });
      const constrainedQuery = speaker ? `${query || ''} speaker:"${speaker}"`.trim() : query;
      return searchMeetings(scoped, constrainedQuery, { mergeSameSpeaker: false })
        .slice(0, boundedLimit)
        .map((group) => ({
          meeting: meetingMetadata(group.meeting),
          metadataMatch: group.metadataMatch,
          matchCount: group.matchCount,
          matches: group.turns.slice(0, boundedLimit).map((turn) => ({
            meetingId: group.meeting.id,
            turnId: turn.key,
            timestamp: turn.timestamp,
            speaker: turn.speaker,
            snippet: firstSentence(turn.text, 180),
          })),
        }));
    },

    async getMeetingContext({ meetingId = 'current', recentLimit = 8 } = {}) {
      const meetings = await read();
      const meeting =
        meetingId === 'current'
          ? sortedMeetings(meetings.filter((item) => item.status === 'recording'))[0]
          : meetingById(meetings, meetingId);
      if (!meeting) {
        return { meetingStatus: 'none', meeting: null, recentTurns: [], cursor: null };
      }
      const limit = normalizeLimit(recentLimit, 8, 50);
      return {
        meetingStatus: meeting.status,
        meeting: meetingMetadata(meeting),
        recentTurns: (meeting.entries || []).slice(-limit).map((entry) => ({
          ...turnResult(entry),
          meetingId: meeting.id,
        })),
        cursor: meeting.entries?.at(-1)?.id || null,
      };
    },

    async getTranscriptOutline({ meetingId, afterTurnId, limit = 100 } = {}) {
      const meeting = meetingById(await read(), meetingId);
      if (!meeting) throw new Error(`Meeting not found: ${meetingId}`);
      const entries = Array.isArray(meeting.entries) ? meeting.entries : [];
      const boundedLimit = normalizeLimit(limit, 100, 250);
      const start = afterTurnId
        ? Math.max(0, entries.findIndex((entry) => entry.id === afterTurnId) + 1)
        : 0;
      const page = entries.slice(start, start + boundedLimit);
      return {
        meetingId: meeting.id,
        turns: page.map((entry) => ({
          ...turnResult(entry),
          meetingId: meeting.id,
          preview: firstSentence(entry.text),
          text: undefined,
        })),
        cursor: page.at(-1)?.id || afterTurnId || null,
        hasMore: start + page.length < entries.length,
      };
    },

    async getTranscriptContext({ meetingId, turnId, before = 3, after = 3 } = {}) {
      const meeting = meetingById(await read(), meetingId);
      if (!meeting) throw new Error(`Meeting not found: ${meetingId}`);
      const entries = Array.isArray(meeting.entries) ? meeting.entries : [];
      const index = entries.findIndex((entry) => entry.id === turnId);
      if (index < 0) throw new Error(`Turn not found: ${turnId}`);
      const beforeLimit = normalizeLimit(before, 3, 50);
      const afterLimit = normalizeLimit(after, 3, 50);
      const start = Math.max(0, index - beforeLimit);
      const end = Math.min(entries.length, index + afterLimit + 1);
      return {
        meetingId: meeting.id,
        turnId,
        turns: entries.slice(start, end).map((entry) => ({
          ...turnResult(entry),
          meetingId: meeting.id,
        })),
      };
    },

    async getTurnRange({
      meetingId,
      startTurnId,
      endTurnId,
      startTimestamp,
      endTimestamp,
      afterTurnId,
      limit = 50,
    } = {}) {
      const meeting = meetingById(await read(), meetingId);
      if (!meeting) throw new Error(`Meeting not found: ${meetingId}`);
      const entries = Array.isArray(meeting.entries) ? meeting.entries : [];
      let start = afterTurnId
        ? Math.max(0, entries.findIndex((entry) => entry.id === afterTurnId) + 1)
        : 0;
      let end = entries.length;
      if (startTurnId) {
        start = entries.findIndex((entry) => entry.id === startTurnId);
        if (start < 0) throw new Error(`Start turn not found: ${startTurnId}`);
      }
      if (endTurnId) {
        const index = entries.findIndex((entry) => entry.id === endTurnId);
        if (index < 0) throw new Error(`End turn not found: ${endTurnId}`);
        end = index + 1;
      }
      if (startTimestamp) {
        const timestamp = Date.parse(startTimestamp);
        start = Math.max(start, entries.findIndex((entry) => Date.parse(entry.timestamp) >= timestamp));
      }
      if (endTimestamp) {
        const timestamp = Date.parse(endTimestamp);
        const candidates = entries.map((entry, index) =>
          Date.parse(entry.timestamp) <= timestamp ? index : -1,
        ).filter((index) => index >= 0);
        end = Math.min(end, candidates.length ? candidates.at(-1) + 1 : 0);
      }
      const boundedLimit = normalizeLimit(limit, 50, 250);
      const page = entries.slice(Math.max(0, start), end).slice(0, boundedLimit);
      return {
        meetingId: meeting.id,
        turns: page.map((entry) => ({ ...turnResult(entry), meetingId: meeting.id })),
        cursor: page.at(-1)?.id || afterTurnId || startTurnId || null,
        hasMore: Math.max(0, start) + page.length < end,
      };
    },

    async watchTranscript({
      meetingId = 'current',
      afterTurnId,
      limit = 20,
      maxWaitMs = 30000,
      signal,
    } = {}) {
      const boundedLimit = normalizeLimit(limit, 20, 100);
      const wait = Math.min(Math.max(Number(maxWaitMs) || 30000, 0), 60000);
      const startedAt = Date.now();

      while (true) {
        if (signal?.aborted) {
          return {
            turns: [],
            cursor: afterTurnId || null,
            meetingStatus: 'aborted',
            timedOut: false,
            ended: false,
          };
        }
        const meetings = await read();
        const meeting =
          meetingId === 'current'
            ? sortedMeetings(meetings.filter((item) => item.status === 'recording'))[0]
            : meetingById(meetings, meetingId);
        if (!meeting) {
          return {
            turns: [],
            cursor: afterTurnId || null,
            meetingStatus: meetingId === 'current' ? 'none' : 'not_found',
            timedOut: false,
            ended: meetingId !== 'current',
          };
        }
        const entries = Array.isArray(meeting.entries) ? meeting.entries : [];
        const afterIndex = afterTurnId
          ? entries.findIndex((entry) => entry.id === afterTurnId)
          : entries.length - 1;
        const next = entries.slice(afterIndex + 1, afterIndex + 1 + boundedLimit);
        if (next.length > 0) {
          return {
            turns: next.map((entry) => ({ ...turnResult(entry), meetingId: meeting.id })),
            cursor: next.at(-1)?.id || afterTurnId || null,
            meetingStatus: meeting.status,
            timedOut: false,
            ended: meeting.status !== 'recording',
            meetingId: meeting.id,
          };
        }
        if (meeting.status !== 'recording') {
          return {
            turns: [],
            cursor: afterTurnId || entries.at(-1)?.id || null,
            meetingStatus: meeting.status,
            timedOut: false,
            ended: true,
            meetingId: meeting.id,
          };
        }
        if (Date.now() - startedAt >= wait) {
          return {
            turns: [],
            cursor: afterTurnId || entries.at(-1)?.id || null,
            meetingStatus: meeting.status,
            timedOut: true,
            ended: false,
            meetingId: meeting.id,
          };
        }
        await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
      }
    },
  };
}
