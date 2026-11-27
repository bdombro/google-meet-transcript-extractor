import assert from 'node:assert/strict';
import test from 'node:test';

import {
  TRANSCRIPT_TOOL_NAMES,
  registerTranscriptWebMcpTools,
} from '../src/viewer/webmcp.js';

function serviceMock() {
  const calls = [];
  const methods = {
    destroy() {
      calls.push({ name: 'destroy' });
    },
  };
  for (const name of [
    'listTranscripts',
    'searchTranscripts',
    'getMeetingContext',
    'getTranscriptOutline',
    'getTranscriptContext',
    'getTurnRange',
    'watchTranscript',
  ]) {
    methods[name] = async (input) => {
      calls.push({ name, input });
      return { ok: true, name, input };
    };
  }
  return { methods, calls };
}

function modelContextMock() {
  const tools = new Map();
  const options = [];
  return {
    tools,
    options,
    async registerTool(definition, registrationOptions) {
      tools.set(definition.name, definition);
      options.push(registrationOptions);
    },
  };
}

test('registers exactly seven read-only transcript tools', async () => {
  const modelContext = modelContextMock();
  const { methods } = serviceMock();
  const controller = await registerTranscriptWebMcpTools({
    modelContext,
    service: methods,
  });

  assert.equal(controller.registered, true);
  assert.deepEqual([...modelContext.tools.keys()], TRANSCRIPT_TOOL_NAMES);
  for (const tool of modelContext.tools.values()) {
    assert.equal(tool.annotations.readOnlyHint, true);
    assert.equal(typeof tool.inputSchema, 'object');
    assert.equal(Array.isArray(tool.outputSchema.oneOf), true);
  }
  assert.equal(modelContext.options.every((option) => option.signal instanceof AbortSignal), true);
  controller.destroy();
});

test('routes tool calls through the transcript service and returns service errors', async () => {
  const modelContext = modelContextMock();
  const state = serviceMock();
  const controller = await registerTranscriptWebMcpTools({
    modelContext,
    service: state.methods,
  });

  const search = modelContext.tools.get('search_transcripts');
  const result = await search.execute({ query: 'retry', limit: 5 });
  assert.equal(result.ok, true);
  assert.equal(result.name, 'searchTranscripts');
  assert.equal(state.calls.at(-1).name, 'searchTranscripts');

  state.methods.searchTranscripts = async () => {
    const error = new Error('bad cursor');
    error.code = 'invalid_cursor';
    error.details = { cursor: 'x' };
    throw error;
  };
  const replaced = modelContext.tools.get('search_transcripts');
  const failure = await replaced.execute({ query: 'retry' });
  assert.equal(failure.error.code, 'tool_failure');
  controller.destroy();
});

test('missing WebMCP remains a no-op and still cleans up service work', async () => {
  const state = serviceMock();
  const controller = await registerTranscriptWebMcpTools({ service: state.methods });
  assert.equal(controller.registered, false);
  controller.destroy();
  assert.deepEqual(state.calls, [{ name: 'destroy' }]);
});

test('registration failure aborts prior registrations and service watch state', async () => {
  const { methods, calls } = serviceMock();
  let count = 0;
  await assert.rejects(
    registerTranscriptWebMcpTools({
      modelContext: {
        async registerTool(_definition, options) {
          count += 1;
          options.signal.addEventListener('abort', () => {});
          if (count === 2) throw new Error('registration failed');
        },
      },
      service: methods,
    }),
    /registration failed/,
  );
  assert.deepEqual(calls, [{ name: 'destroy' }]);
});
