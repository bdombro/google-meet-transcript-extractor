/**
 * @fileoverview Unit test suite for `src/content/meet-session-runner.js`
 * covering lobby-to-call transitions, one-time caption auto-enable per call,
 * manual caption-off non-interference, call-ended flush/finalization, and
 * SPA meeting URL switches.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseHtmlFragment } from './helpers/mini-dom.js';
import { createMockStorage } from './helpers/mock-storage.js';
import { CALL_STATE, SESSION_STATUS, MESSAGE_TYPES } from '../src/shared/types.js';
import { upsertMeeting } from '../src/shared/storage.js';
import { createMeetSessionController } from '../src/content/meet-session-runner.js';

/**
 * Creates a mutable browser-like environment for testing `createMeetSessionController`.
 *
 * @param {{ pathname: string, html: string, title?: string }} initial Initial URL and DOM state.
 * @returns {{
 *   doc: Document,
 *   win: Window & typeof globalThis,
 *   setHtml: (html: string) => void,
 *   setPathname: (pathname: string) => void,
 *   setTitle: (title: string) => void,
 * }}
 */
function createMutableEnv(initial) {
  let root = parseHtmlFragment(initial.html);
  let pathname = initial.pathname;
  let title = initial.title ?? 'Google Meet';

  const doc = /** @type {Document} */ (/** @type {unknown} */ ({
    get title() {
      return title;
    },
    querySelector: (selector) => root.querySelector(selector),
    querySelectorAll: (selector) => root.querySelectorAll(selector),
  }));

  const win = /** @type {Window & typeof globalThis} */ (/** @type {unknown} */ ({
    location: {
      get pathname() {
        return pathname;
      },
      get href() {
        return `https://meet.google.com${pathname}`;
      },
    },
  }));

  return {
    doc,
    win,
    setHtml(nextHtml) {
      root = parseHtmlFragment(nextHtml);
    },
    setPathname(nextPathname) {
      pathname = nextPathname;
    },
    setTitle(nextTitle) {
      title = nextTitle;
    },
  };
}

describe('createMeetSessionController', () => {
  it('starts and captures captions for a view-only live stream', async () => {
    const storageArea = createMockStorage();
    const streamId = '11111111-2222-3333-4444-555555555555';
    const joinedAt = 1_700_000_000_000;
    let enableCalls = 0;
    const env = createMutableEnv({
      pathname: `/stream/${streamId}`,
      title: `Meet Live Stream - ${streamId}`,
      html: `
        <div>
          <div role="status" aria-label="The live stream has started."></div>
          <div role="region" aria-label="Call controls">
            <button aria-label="Turn on captions">CC</button>
          </div>
        </div>
      `,
    });
    const controller = createMeetSessionController({
      doc: env.doc,
      win: env.win,
      storageArea,
      sendMessage: () => ({ ok: true }),
      enableCaptionsFn: async () => {
        enableCalls += 1;
        env.setHtml(`
          <div>
            <div role="status" aria-label="The live stream has started."></div>
            <div role="region" aria-label="Call controls">
              <button aria-label="Turn off captions">CC</button>
            </div>
            <div role="region" aria-label="Captions">
              <div><div><img src="https://example.test/polina.png"><span>Polina Giralt</span></div><div>Hello from the live stream</div></div>
            </div>
          </div>
        `);
        return { ok: true };
      },
      now: () => joinedAt,
      debounceMs: 60_000,
    });

    await controller.tick();

    const session = controller.getCurrentSession();
    assert.ok(session);
    assert.equal(session.meetingCode, streamId);
    assert.equal(
      session.title,
      `stream-${new Date(joinedAt).toLocaleTimeString(undefined, {
        hour: 'numeric',
        minute: '2-digit',
      })}`,
    );
    assert.equal(session.url, `https://meet.google.com/stream/${streamId}`);
    assert.equal(enableCalls, 1);
    assert.equal(session.entries.length, 1);
    assert.equal(session.entries[0].text, 'Hello from the live stream');

    await controller.stop();
  });

  it('finalizes a live stream when the viewer exits to the event-still-running page', async () => {
    const storageArea = createMockStorage();
    const streamId = '11111111-2222-3333-4444-555555555555';
    const sentMessages = [];
    const env = createMutableEnv({
      pathname: `/stream/${streamId}`,
      html: `
        <div role="region" aria-label="Call controls">
          <button aria-label="Turn off captions">CC</button>
          <button aria-label="Leave the live stream">Leave</button>
        </div>
        <div role="region" aria-label="Captions">
          <div><div><span>Alice</span></div><div>Last caption</div></div>
        </div>
      `,
    });
    const controller = createMeetSessionController({
      doc: env.doc,
      win: env.win,
      storageArea,
      sendMessage: (message) => sentMessages.push(message),
      now: () => 1_700_000_000_000,
      debounceMs: 0,
    });

    await controller.tick();
    const session = controller.getCurrentSession();
    assert.ok(session);
    assert.equal(session.status, SESSION_STATUS.RECORDING);

    env.setHtml(`
      <h1>Your event is still in progress</h1>
      <button>Keep watching</button>
      <a aria-label="Go to the home page"></a>
    `);
    await controller.tick();

    assert.equal(controller.getCurrentSession(), null);
    assert.equal(storageArea.snapshot().meetings[session.id].status, SESSION_STATUS.ENDED);
    assert.equal(
      sentMessages.at(-1)?.type,
      MESSAGE_TYPES.SESSION_ENDED,
    );
    await controller.stop();
  });

  it('recovers a mapped live stream that was left before the runner reloaded', async () => {
    const storageArea = createMockStorage();
    const streamId = '11111111-2222-3333-4444-555555555555';
    const sessionId = `${streamId}_1700000000000`;
    const sentMessages = [];
    await upsertMeeting(
      {
        id: sessionId,
        meetingCode: streamId,
        title: 'stream-10:13 PM',
        url: `https://meet.google.com/stream/${streamId}`,
        startedAt: '2023-11-14T22:13:20.000Z',
        endedAt: null,
        status: SESSION_STATUS.RECORDING,
        entries: [],
      },
      storageArea,
    );
    const env = createMutableEnv({
      pathname: `/stream/${streamId}`,
      html: `
        <h1>Your event is still in progress</h1>
        <button>Keep watching</button>
        <a aria-label="Go to the home page"></a>
      `,
    });
    const controller = createMeetSessionController({
      doc: env.doc,
      win: env.win,
      storageArea,
      sendMessage: async (message) => {
        sentMessages.push(message);
        return message.type === MESSAGE_TYPES.GET_ACTIVE_TAB_SESSION
          ? { ok: true, sessionId }
          : { ok: true };
      },
      now: () => 1_700_000_030_000,
      debounceMs: 60_000,
    });

    await controller.tick();

    assert.equal(controller.getCurrentSession(), null);
    assert.equal(storageArea.snapshot().meetings[sessionId].status, SESSION_STATUS.ENDED);
    assert.deepEqual(sentMessages, [
      { type: MESSAGE_TYPES.GET_ACTIVE_TAB_SESSION },
      { type: MESSAGE_TYPES.SESSION_ENDED, sessionId, entryCount: 0 },
    ]);
    await controller.stop();
  });

  it('transitions lobby -> in_call, enables captions once, and captures initial captions', async () => {
    const storageArea = createMockStorage();
    const sentMessages = [];
    let currentTimeMs = 1_700_000_000_000;
    let enableCalls = 0;

    const env = createMutableEnv({
      pathname: '/aaa-bbbb-ccc',
      html: `
        <div>
          <h1>Ready to join?</h1>
          <button>Join now</button>
        </div>
      `,
    });

    const controller = createMeetSessionController({
      doc: env.doc,
      win: env.win,
      storageArea,
      sendMessage: (msg) => {
        sentMessages.push(msg);
      },
      enableCaptionsFn: async () => {
        enableCalls += 1;
        env.setHtml(`
          <div>
            <h1>Weekly Sync</h1>
            <button aria-label="Meeting details">Details</button>
            <button aria-label="Leave call">Leave</button>
            <button aria-label="Captions and translation" aria-pressed="true">CC</button>
            <div role="region" aria-label="Captions">
              <div>
                <div><span>Alice</span></div>
                <div>Hello team</div>
              </div>
            </div>
          </div>
        `);
        return { ok: true };
      },
      now: () => currentTimeMs,
      debounceMs: 50,
    });

    await controller.tick();
    assert.equal(controller.getCurrentSession(), null);
    assert.equal(enableCalls, 0);
    assert.equal(sentMessages.length, 0);

    currentTimeMs += 1000;
    env.setHtml(`
      <div>
        <h1>Weekly Sync</h1>
        <button aria-label="Meeting details">Details</button>
        <button aria-label="Leave call">Leave</button>
        <button aria-label="Captions and translation" aria-pressed="false">CC</button>
      </div>
    `);

    await controller.tick();

    const session = controller.getCurrentSession();
    assert.ok(session);
    assert.equal(session.meetingCode, 'aaa-bbbb-ccc');
    assert.equal(session.title, 'Weekly Sync');
    assert.equal(session.status, SESSION_STATUS.RECORDING);
    assert.equal(session.endedAt, null);
    assert.equal(enableCalls, 1);
    assert.equal(session.entries.length, 1);
    assert.equal(session.entries[0].speaker, 'Alice');
    assert.equal(session.entries[0].text, 'Hello team');

    assert.deepEqual(sentMessages, [
      {
        type: MESSAGE_TYPES.GET_ACTIVE_TAB_SESSION,
      },
      {
        type: MESSAGE_TYPES.SESSION_ACTIVE,
        sessionId: session.id,
        entryCount: 0,
      },
    ]);

    await controller.stop();
    const stored = storageArea.snapshot().meetings[session.id];
    assert.equal(stored.entries.length, 1);
    assert.equal(stored.entries[0].text, 'Hello team');
  });

  it('does not re-enable captions during the same call if turned off manually', async () => {
    const storageArea = createMockStorage();
    let enableCalls = 0;

    const env = createMutableEnv({
      pathname: '/aaa-bbbb-ccc',
      html: `
        <div>
          <button aria-label="Leave call">Leave</button>
          <button aria-label="Captions and translation" aria-pressed="false">CC</button>
        </div>
      `,
    });

    const controller = createMeetSessionController({
      doc: env.doc,
      win: env.win,
      storageArea,
      sendMessage: () => {},
      enableCaptionsFn: async () => {
        enableCalls += 1;
        return { ok: true };
      },
      now: () => 1_700_000_000_000,
      debounceMs: 50,
    });

    await controller.tick();
    assert.equal(enableCalls, 1);

    // User manually turns captions off mid-call (aria-pressed="false", no captions region)
    env.setHtml(`
      <div>
        <button aria-label="Leave call">Leave</button>
        <button aria-label="Captions and translation" aria-pressed="false">CC</button>
      </div>
    `);
    await controller.tick();
    assert.equal(enableCalls, 1);

    await controller.stop();
  });

  it('updates a caption in place as Meet refines the current utterance', async () => {
    const storageArea = createMockStorage();
    const env = createMutableEnv({
      pathname: '/aaa-bbbb-ccc',
      html: `
        <div>
          <button aria-label="Leave call">Leave</button>
          <button aria-label="Captions and translation" aria-pressed="true">CC</button>
          <div role="region" aria-label="Captions">
            <div><div><span>Alice</span></div><div>Let us</div></div>
          </div>
        </div>
      `,
    });
    const controller = createMeetSessionController({
      doc: env.doc,
      win: env.win,
      storageArea,
      sendMessage: () => ({ ok: true }),
      now: () => 1_700_000_000_000,
      debounceMs: 0,
    });

    await controller.tick();
    const first = controller.getCurrentSession();
    assert.equal(first?.entries[0].text, 'Let us');

    const region = env.doc.querySelector('[role="region"]');
    const text = region?.children[0]?.children[1];
    assert.ok(text);
    text.textContent = 'Let us revisit this tomorrow';
    await controller.tick();

    const updated = controller.getCurrentSession();
    assert.equal(updated?.entries.length, 1);
    assert.equal(updated?.entries[0].id, first?.entries[0].id);
    assert.equal(updated?.entries[0].text, 'Let us revisit this tomorrow');
    await controller.flush();
    assert.equal(
      storageArea.snapshot().meetings[updated.id].entries[0].text,
      'Let us revisit this tomorrow',
    );
  });

  it('retains dirty captions and retries after a persistence failure', async () => {
    const backingStorage = createMockStorage();
    let failWrites = true;
    const storageArea = {
      ...backingStorage,
      async set(items) {
        if (failWrites && Object.hasOwn(items, 'meetings')) {
          throw new Error('storage temporarily unavailable');
        }
        await backingStorage.set(items);
      },
    };
    const env = createMutableEnv({
      pathname: '/aaa-bbbb-ccc',
      html: `
        <div>
          <button aria-label="Leave call">Leave</button>
          <button aria-label="Captions and translation" aria-pressed="true">CC</button>
          <div role="region" aria-label="Captions">
            <div><div><span>Alice</span></div><div>Keep this caption</div></div>
          </div>
        </div>
      `,
    });
    const controller = createMeetSessionController({
      doc: env.doc,
      win: env.win,
      storageArea,
      sendMessage: () => ({ ok: true }),
      now: () => 1_700_000_000_000,
      debounceMs: 60_000,
    });

    failWrites = false;
    await controller.tick();
    failWrites = true;
    const text = env.doc.querySelector('[role="region"]')?.children[0]?.children[1];
    assert.ok(text);
    text.textContent = 'Keep this caption updated';
    await controller.tick();

    assert.equal(await controller.flush(), false);
    failWrites = false;
    assert.equal(await controller.flush(), true);

    const active = controller.getCurrentSession();
    assert.ok(active);
    assert.equal(
      backingStorage.snapshot().meetings[active.id].entries[0].text,
      'Keep this caption updated',
    );
    await controller.stop();
  });

  it('flushes pending captions, marks session ended, and sends SESSION_ENDED on call end', async () => {
    const storageArea = createMockStorage();
    const sentMessages = [];
    let currentTimeMs = 1_700_000_000_000;

    const env = createMutableEnv({
      pathname: '/aaa-bbbb-ccc',
      html: `
        <div>
          <button aria-label="Leave call">Leave</button>
          <button aria-label="Captions and translation" aria-pressed="true">CC</button>
          <div role="region" aria-label="Captions">
            <div>
              <div><span>Bob</span></div>
              <div>Testing end flow</div>
            </div>
          </div>
        </div>
      `,
    });

    const controller = createMeetSessionController({
      doc: env.doc,
      win: env.win,
      storageArea,
      sendMessage: (msg) => {
        sentMessages.push(msg);
      },
      enableCaptionsFn: async () => ({ ok: true, alreadyOn: true }),
      now: () => currentTimeMs,
      debounceMs: 60_000,
    });

    await controller.tick();
    const active = controller.getCurrentSession();
    assert.ok(active);
    const sessionId = active.id;

    currentTimeMs += 5000;
    env.setHtml(`
      <div>
        <h1>You left the meeting</h1>
        <button>Rejoin</button>
      </div>
    `);

    await controller.tick();

    assert.equal(controller.getCurrentSession(), null);
    const saved = storageArea.snapshot().meetings[sessionId];
    assert.equal(saved.status, SESSION_STATUS.ENDED);
    assert.equal(saved.endedAt, new Date(currentTimeMs).toISOString());
    assert.equal(saved.entries.length, 1);
    assert.equal(saved.entries[0].speaker, 'Bob');
    assert.equal(saved.entries[0].text, 'Testing end flow');

    assert.deepEqual(sentMessages, [
      {
        type: MESSAGE_TYPES.GET_ACTIVE_TAB_SESSION,
      },
      {
        type: MESSAGE_TYPES.SESSION_ACTIVE,
        sessionId,
        entryCount: 0,
      },
      {
        type: MESSAGE_TYPES.SESSION_PROGRESS,
        sessionId,
        entryCount: 1,
      },
      {
        type: MESSAGE_TYPES.SESSION_ENDED,
        sessionId,
        entryCount: 1,
      },
    ]);

    await controller.stop();
  });

  it('finalizes first session and starts a distinct second session on SPA meeting switch', async () => {
    const storageArea = createMockStorage();
    const sentMessages = [];
    let currentTimeMs = 1_700_000_000_000;
    let enableCalls = 0;

    const env = createMutableEnv({
      pathname: '/aaa-bbbb-ccc',
      html: `
        <div>
          <h1>First Sync</h1>
          <button aria-label="Meeting details">Details</button>
          <button aria-label="Leave call">Leave</button>
          <button aria-label="Captions and translation" aria-pressed="false">CC</button>
          <div role="region" aria-label="Captions">
            <div>
              <div><span>Alice</span></div>
              <div>First meeting</div>
            </div>
          </div>
        </div>
      `,
    });

    const controller = createMeetSessionController({
      doc: env.doc,
      win: env.win,
      storageArea,
      sendMessage: (msg) => {
        sentMessages.push(msg);
      },
      enableCaptionsFn: async () => {
        enableCalls += 1;
        return { ok: true };
      },
      now: () => currentTimeMs,
      debounceMs: 60_000,
    });

    await controller.tick();
    const firstSession = controller.getCurrentSession();
    assert.ok(firstSession);
    assert.equal(firstSession.meetingCode, 'aaa-bbbb-ccc');

    currentTimeMs += 10_000;
    env.setPathname('/xxx-yyyy-zzz');
    env.setHtml(`
      <div>
        <h1>Second Sync</h1>
        <button aria-label="Meeting details">Details</button>
        <button aria-label="Leave call">Leave</button>
        <button aria-label="Captions and translation" aria-pressed="false">CC</button>
        <div role="region" aria-label="Captions">
          <div>
            <div><span>Bob</span></div>
            <div>Second meeting</div>
          </div>
        </div>
      </div>
    `);

    await controller.tick();
    const secondSession = controller.getCurrentSession();
    assert.ok(secondSession);
    assert.notEqual(secondSession.id, firstSession.id);
    assert.equal(secondSession.meetingCode, 'xxx-yyyy-zzz');
    assert.equal(secondSession.title, 'Second Sync');
    assert.equal(secondSession.status, SESSION_STATUS.RECORDING);

    await controller.stop();

    const meetings = storageArea.snapshot().meetings;
    assert.equal(meetings[firstSession.id].status, SESSION_STATUS.ENDED);
    assert.equal(meetings[firstSession.id].endedAt, new Date(currentTimeMs).toISOString());
    assert.equal(meetings[firstSession.id].entries[0].text, 'First meeting');

    assert.equal(meetings[secondSession.id].status, SESSION_STATUS.RECORDING);
    assert.equal(meetings[secondSession.id].endedAt, null);
    assert.equal(meetings[secondSession.id].entries[0].text, 'Second meeting');

    assert.deepEqual(sentMessages, [
      {
        type: MESSAGE_TYPES.GET_ACTIVE_TAB_SESSION,
      },
      {
        type: MESSAGE_TYPES.SESSION_ACTIVE,
        sessionId: firstSession.id,
        entryCount: 0,
      },
      {
        type: MESSAGE_TYPES.SESSION_PROGRESS,
        sessionId: firstSession.id,
        entryCount: 1,
      },
      {
        type: MESSAGE_TYPES.SESSION_ENDED,
        sessionId: firstSession.id,
        entryCount: 1,
      },
      {
        type: MESSAGE_TYPES.GET_ACTIVE_TAB_SESSION,
      },
      {
        type: MESSAGE_TYPES.SESSION_ACTIVE,
        sessionId: secondSession.id,
        entryCount: 0,
      },
      {
        type: MESSAGE_TYPES.SESSION_PROGRESS,
        sessionId: secondSession.id,
        entryCount: 1,
      },
    ]);
  });

  it('resumes the active tab session after the runner is re-injected', async () => {
    const storageArea = createMockStorage();
    const sessionId = 'aaa-bbbb-ccc_1700000000000';
    const sentMessages = [];
    let enableCalls = 0;

    await upsertMeeting(
      {
        id: sessionId,
        meetingCode: 'aaa-bbbb-ccc',
        title: 'Weekly Sync',
        url: 'https://meet.google.com/aaa-bbbb-ccc',
        startedAt: '2023-11-14T22:13:20.000Z',
        endedAt: null,
        status: SESSION_STATUS.RECORDING,
        entries: [
          {
            id: 'cap_1',
            speaker: 'Alice',
            text: 'Hello',
            avatarUrl: null,
            timestamp: '2023-11-14T22:13:21.000Z',
            updatedAt: '2023-11-14T22:13:21.000Z',
          },
        ],
      },
      storageArea,
    );

    const env = createMutableEnv({
      pathname: '/aaa-bbbb-ccc',
      html: `
        <div>
          <h1>Weekly Sync</h1>
          <button aria-label="Leave call">Leave</button>
          <button aria-label="Captions and translation" aria-pressed="false">CC</button>
          <div role="region" aria-label="Captions">
            <div><div><span>Alice</span></div><div>Hello</div></div>
            <div><div><span>Bob</span></div><div>Can you hear me?</div></div>
          </div>
        </div>
      `,
    });
    const controller = createMeetSessionController({
      doc: env.doc,
      win: env.win,
      storageArea,
      sendMessage: async (message) => {
        sentMessages.push(message);
        return message.type === MESSAGE_TYPES.GET_ACTIVE_TAB_SESSION
          ? { ok: true, sessionId }
          : { ok: true };
      },
      enableCaptionsFn: async () => {
        enableCalls += 1;
        return { ok: true };
      },
      now: () => 1_700_000_030_000,
      debounceMs: 60_000,
    });

    await controller.tick();
    const resumed = controller.getCurrentSession();
    assert.ok(resumed);
    assert.equal(resumed.id, sessionId);
    assert.equal(resumed.entries.length, 2);
    assert.equal(resumed.entries[0].id, 'cap_1');
    assert.equal(resumed.entries[1].text, 'Can you hear me?');
    assert.equal(enableCalls, 0);
    assert.deepEqual(sentMessages, [
      { type: MESSAGE_TYPES.GET_ACTIVE_TAB_SESSION },
      {
        type: MESSAGE_TYPES.SESSION_ACTIVE,
        sessionId,
        entryCount: 1,
      },
    ]);

    await controller.stop();
    assert.equal(storageArea.snapshot().meetings[sessionId].entries.length, 2);
  });

  it('retries when a resumed recording cannot enable captions immediately', async () => {
    const storageArea = createMockStorage();
    const sessionId = 'aaa-bbbb-ccc_1700000000000';
    let enableCalls = 0;
    let currentTimeMs = 1_700_000_030_000;

    await upsertMeeting(
      {
        id: sessionId,
        meetingCode: 'aaa-bbbb-ccc',
        title: 'Weekly Sync',
        url: 'https://meet.google.com/aaa-bbbb-ccc',
        startedAt: '2023-11-14T22:13:20.000Z',
        endedAt: null,
        status: SESSION_STATUS.RECORDING,
        entries: [],
      },
      storageArea,
    );

    const env = createMutableEnv({
      pathname: '/aaa-bbbb-ccc',
      html: `
        <div>
          <h1>Weekly Sync</h1>
          <button aria-label="Leave call">Leave</button>
          <button aria-label="Captions and translation" aria-pressed="false">CC</button>
        </div>
      `,
    });
    const controller = createMeetSessionController({
      doc: env.doc,
      win: env.win,
      storageArea,
      sendMessage: async (message) =>
        message.type === MESSAGE_TYPES.GET_ACTIVE_TAB_SESSION
          ? { ok: true, sessionId }
          : { ok: true },
      enableCaptionsFn: async () => {
        enableCalls += 1;
        return enableCalls === 1
          ? { ok: false, reason: 'toggle_not_found' }
          : { ok: true };
      },
      now: () => currentTimeMs,
      autoEnableRetryMs: 5000,
      debounceMs: 60_000,
    });

    await controller.tick();
    currentTimeMs += 4999;
    await controller.tick();

    assert.equal(controller.getCurrentSession()?.id, sessionId);
    assert.equal(enableCalls, 1);

    currentTimeMs += 1;
    await controller.tick();
    assert.equal(enableCalls, 2);

    await controller.stop();
  });
});
