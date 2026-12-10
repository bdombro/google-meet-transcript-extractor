/**
 * @fileoverview Optional WebMCP adapter for read-only transcript tools.
 */

import { TranscriptServiceError } from './transcript-service.js';

export const TRANSCRIPT_TOOL_NAMES = Object.freeze([
  'list_transcripts',
  'search_transcripts',
  'get_meeting_context',
  'get_transcript_outline',
  'get_transcript_context',
  'get_turn_range',
  'watch_transcript',
]);

const PAGE_DEFAULTS = Object.freeze({
  list: 20,
  search: 20,
  outline: 100,
  range: 50,
  watch: 20,
});

const errorOutputSchema = {
  type: 'object',
  properties: {
    error: {
      type: 'object',
      properties: {
        code: { type: 'string' },
        message: { type: 'string' },
        details: { type: 'object', additionalProperties: true },
      },
      required: ['code', 'message'],
      additionalProperties: false,
    },
  },
  additionalProperties: true,
};

const turnSchema = {
  type: 'object',
  properties: {
    meetingId: { type: 'string' },
    turnId: { type: 'string' },
    timestamp: { type: 'string' },
    speaker: { type: 'string' },
    text: { type: 'string' },
    preview: { type: 'string' },
    snippet: { type: 'string' },
  },
  required: ['meetingId', 'turnId', 'timestamp', 'speaker'],
  additionalProperties: false,
};

const meetingSchema = {
  type: 'object',
  properties: {
    meetingId: { type: 'string' },
    title: { type: 'string' },
    meetingCode: { type: 'string' },
    url: { type: 'string' },
    status: { type: 'string' },
    startedAt: { type: ['string', 'null'] },
    endedAt: { type: ['string', 'null'] },
    speakers: { type: 'array', items: { type: 'string' } },
    captionCount: { type: 'integer', minimum: 0 },
    latestTurnId: { type: ['string', 'null'] },
  },
  required: ['meetingId', 'title', 'status', 'speakers', 'captionCount'],
  additionalProperties: false,
};

const successOrError = (success) => ({
  oneOf: [success, errorOutputSchema],
});

const pagedMeetingsOutput = {
  type: 'object',
  properties: {
    meetings: { type: 'array', items: meetingSchema },
    cursor: { type: ['string', 'null'] },
    hasMore: { type: 'boolean' },
  },
  required: ['meetings', 'cursor', 'hasMore'],
  additionalProperties: false,
};

const pagedTurnsOutput = {
  type: 'object',
  properties: {
    meetingId: { type: 'string' },
    turns: { type: 'array', items: turnSchema },
    cursor: { type: ['string', 'null'] },
    hasMore: { type: 'boolean' },
  },
  required: ['meetingId', 'turns', 'cursor', 'hasMore'],
  additionalProperties: false,
};

function toolError(error) {
  if (error instanceof TranscriptServiceError) {
    return {
      error: {
        code: error.code,
        message: error.message,
        details: error.details ?? {},
      },
    };
  }
  return {
    error: {
      code: 'tool_failure',
      message: error instanceof Error ? error.message : 'Transcript tool failed.',
      details: {},
    },
  };
}

function executeService(operation) {
  return async (input = {}) => {
    try {
      return await operation(input);
    } catch (error) {
      return toolError(error);
    }
  };
}

function definitions(service) {
  return [
    {
      name: 'list_transcripts',
      title: 'List saved transcripts',
      description: 'List bounded newest-first meeting transcript metadata.',
      inputSchema: {
        type: 'object',
        properties: {
          afterCursor: { type: 'string' },
          limit: { type: 'integer', minimum: 1, maximum: 100, default: PAGE_DEFAULTS.list },
          status: { type: 'string' },
          dateAfter: { type: 'string', format: 'date-time' },
          dateBefore: { type: 'string', format: 'date-time' },
        },
        additionalProperties: false,
      },
      outputSchema: successOrError(pagedMeetingsOutput),
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      execute: executeService((input) => service.listTranscripts(input)),
    },
    {
      name: 'search_transcripts',
      title: 'Search saved transcripts',
      description: 'Search saved meetings with words, phrases, speaker filters, and date constraints.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', minLength: 1 },
          speaker: { type: 'string' },
          dateAfter: { type: 'string', format: 'date-time' },
          dateBefore: { type: 'string', format: 'date-time' },
          limit: { type: 'integer', minimum: 1, maximum: 50, default: PAGE_DEFAULTS.search },
        },
        required: ['query'],
        additionalProperties: false,
      },
      outputSchema: successOrError({
        type: 'object',
        properties: {
          query: { type: 'string' },
          resultCount: { type: 'integer', minimum: 0 },
          results: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                meeting: meetingSchema,
                metadataMatch: { type: 'boolean' },
                matchCount: { type: 'integer', minimum: 0 },
                matches: { type: 'array', items: turnSchema },
              },
              required: ['meeting', 'metadataMatch', 'matchCount', 'matches'],
              additionalProperties: false,
            },
          },
        },
        required: ['query', 'resultCount', 'results'],
        additionalProperties: false,
      }),
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      execute: executeService((input) => service.searchTranscripts(input)),
    },
    {
      name: 'get_meeting_context',
      title: 'Get meeting context',
      description: 'Get compact metadata and recent turns for a saved or current recording meeting.',
      inputSchema: {
        type: 'object',
        properties: {
          meetingId: { type: 'string', default: 'current' },
          recentLimit: { type: 'integer', minimum: 1, maximum: 50, default: 8 },
        },
        additionalProperties: false,
      },
      outputSchema: successOrError({
        type: 'object',
        properties: {
          meetingStatus: { type: 'string' },
          meeting: { oneOf: [meetingSchema, { type: 'null' }] },
          recentTurns: { type: 'array', items: turnSchema },
          cursor: { type: ['string', 'null'] },
        },
        required: ['meetingStatus', 'meeting', 'recentTurns', 'cursor'],
        additionalProperties: false,
      }),
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      execute: executeService((input) => service.getMeetingContext(input)),
    },
    {
      name: 'get_transcript_outline',
      title: 'Get transcript outline',
      description: 'Scan a transcript through bounded first-sentence turn previews.',
      inputSchema: {
        type: 'object',
        properties: {
          meetingId: { type: 'string' },
          afterTurnId: { type: 'string' },
          limit: { type: 'integer', minimum: 1, maximum: 250, default: PAGE_DEFAULTS.outline },
        },
        required: ['meetingId'],
        additionalProperties: false,
      },
      outputSchema: successOrError(pagedTurnsOutput),
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      execute: executeService((input) => service.getTranscriptOutline(input)),
    },
    {
      name: 'get_transcript_context',
      title: 'Get transcript context',
      description: 'Expand one transcript turn with bounded neighboring turns.',
      inputSchema: {
        type: 'object',
        properties: {
          meetingId: { type: 'string' },
          turnId: { type: 'string' },
          before: { type: 'integer', minimum: 0, maximum: 50, default: 3 },
          after: { type: 'integer', minimum: 0, maximum: 50, default: 3 },
        },
        required: ['meetingId', 'turnId'],
        additionalProperties: false,
      },
      outputSchema: successOrError({
        type: 'object',
        properties: {
          meetingId: { type: 'string' },
          turnId: { type: 'string' },
          turns: { type: 'array', items: turnSchema },
        },
        required: ['meetingId', 'turnId', 'turns'],
        additionalProperties: false,
      }),
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      execute: executeService((input) => service.getTranscriptContext(input)),
    },
    {
      name: 'get_turn_range',
      title: 'Get transcript turn range',
      description: 'Read a bounded range of complete transcript turns by ID, timestamp, or cursor.',
      inputSchema: {
        type: 'object',
        properties: {
          meetingId: { type: 'string' },
          startTurnId: { type: 'string' },
          endTurnId: { type: 'string' },
          startTimestamp: { type: 'string', format: 'date-time' },
          endTimestamp: { type: 'string', format: 'date-time' },
          afterTurnId: { type: 'string' },
          limit: { type: 'integer', minimum: 1, maximum: 250, default: PAGE_DEFAULTS.range },
        },
        required: ['meetingId'],
        additionalProperties: false,
      },
      outputSchema: successOrError(pagedTurnsOutput),
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      execute: executeService((input) => service.getTurnRange(input)),
    },
    {
      name: 'watch_transcript',
      title: 'Watch a live transcript',
      description: 'Wait for unseen turns from a saved or current recording meeting.',
      inputSchema: {
        type: 'object',
        properties: {
          meetingId: { type: 'string', default: 'current' },
          afterTurnId: { type: 'string' },
          limit: { type: 'integer', minimum: 1, maximum: 100, default: PAGE_DEFAULTS.watch },
          maxWaitMs: {
            type: 'integer',
            minimum: 0,
            maximum: 60000,
            default: 30000,
          },
        },
        additionalProperties: false,
      },
      outputSchema: successOrError({
        type: 'object',
        properties: {
          meetingId: { type: 'string' },
          turns: { type: 'array', items: turnSchema },
          cursor: { type: ['string', 'null'] },
          meetingStatus: { type: 'string' },
          timedOut: { type: 'boolean' },
          ended: { type: 'boolean' },
        },
        required: [
          'meetingId',
          'turns',
          'cursor',
          'meetingStatus',
          'timedOut',
          'ended',
        ],
        additionalProperties: false,
      }),
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      execute: executeService((input) => service.watchTranscript(input)),
    },
  ];
}

/**
 * Registers the seven read-only transcript tools when WebMCP is available.
 *
 * @param {{
 *   modelContext?: {
 *     registerTool: Function
 *   }|null,
 *   service: {
 *     destroy?: () => void,
 *     listTranscripts: Function,
 *     searchTranscripts: Function,
 *     getMeetingContext: Function,
 *     getTranscriptOutline: Function,
 *     getTranscriptContext: Function,
 *     getTurnRange: Function,
 *     watchTranscript: Function
 *   }
 * }} options
 * @returns {Promise<{ registered: boolean, destroy: () => void }>}
 */
export async function registerTranscriptWebMcpTools({ modelContext, service }) {
  if (!service) throw new TypeError('service is required');
  const abortController = new AbortController();
  let destroyed = false;
  let registered = 0;
  const destroy = () => {
    if (destroyed) return;
    destroyed = true;
    abortController.abort();
    service.destroy?.();
  };

  if (!modelContext || typeof modelContext.registerTool !== 'function') {
    return { registered: false, destroy };
  }

  try {
    for (const definition of definitions(service)) {
      await modelContext.registerTool(definition, { signal: abortController.signal });
      registered += 1;
    }
  } catch (error) {
    destroy();
    throw error;
  }

  return {
    registered: registered === definitions(service).length,
    destroy,
  };
}
