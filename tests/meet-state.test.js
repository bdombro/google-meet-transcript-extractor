/**
 * @fileoverview Unit test suite for `src/shared/meet-state.js` covering URL
 * meeting-code parsing, call lifecycle state detection, meeting title
 * extraction, and captions-enabled checks.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseHtmlFragment } from './helpers/mini-dom.js';
import { CALL_STATE } from '../src/shared/types.js';
import {
  parseMeetingCode,
  detectCallState,
  extractMeetingTitle,
  isCaptionsEnabled,
} from '../src/shared/meet-state.js';

/**
 * Builds a minimal document-like object from an HTML fragment and optional title.
 *
 * @param {string} html - HTML markup to parse.
 * @param {string} [title=''] - Document title string.
 * @returns {{ title: string, querySelector: Function, querySelectorAll: Function }} Document-like test fixture.
 */
function createDoc(html, title = '') {
  const root = parseHtmlFragment(html);
  return {
    title,
    querySelector: (selector) => root.querySelector(selector),
    querySelectorAll: (selector) => root.querySelectorAll(selector),
  };
}

describe('parseMeetingCode', () => {
  it('extracts lowercase meeting codes from standard Meet pathnames', () => {
    assert.equal(parseMeetingCode('/vts-twnm-dqw'), 'vts-twnm-dqw');
    assert.equal(parseMeetingCode('/VTS-TWNM-DQW/'), 'vts-twnm-dqw');
    assert.equal(parseMeetingCode('/abc-defg-hij?authuser=0'), 'abc-defg-hij');
  });

  it('returns null for non-meeting routes and invalid values', () => {
    assert.equal(parseMeetingCode('/home'), null);
    assert.equal(parseMeetingCode('/'), null);
    assert.equal(parseMeetingCode('/landing'), null);
    assert.equal(parseMeetingCode(''), null);
    assert.equal(parseMeetingCode(null), null);
  });
});

describe('detectCallState', () => {
  it('detects lobby state from Ready to join heading or Join now button', () => {
    const lobbyByHeadingAndButton = createDoc(`
      <div>
        <h1>Ready to join?</h1>
        <button>Join now</button>
      </div>
    `);
    assert.equal(detectCallState(lobbyByHeadingAndButton), CALL_STATE.LOBBY);

    const lobbyByAskToJoin = createDoc(`
      <div>
        <button>Ask to join</button>
      </div>
    `);
    assert.equal(detectCallState(lobbyByAskToJoin), CALL_STATE.LOBBY);
  });

  it('detects active call state from Leave call button or Call controls region', () => {
    const inCallByControls = createDoc(`
      <div role="region" aria-label="Call controls">
        <button aria-label="Microphone">Mic</button>
      </div>
    `);
    assert.equal(detectCallState(inCallByControls), CALL_STATE.IN_CALL);

    const inCallByLeaveButton = createDoc(`
      <div>
        <h1>Ready to join?</h1>
        <button aria-label="Leave call">Leave</button>
      </div>
    `);
    assert.equal(detectCallState(inCallByLeaveButton), CALL_STATE.IN_CALL);
  });

  it('detects ended state from You left the meeting heading or Rejoin button', () => {
    const endedDoc = createDoc(`
      <div>
        <h1>You left the meeting</h1>
        <button>Rejoin</button>
      </div>
    `);
    assert.equal(detectCallState(endedDoc), CALL_STATE.ENDED);

    const endedByRejoinOnly = createDoc(`<div><button>Rejoin</button></div>`);
    assert.equal(detectCallState(endedByRejoinOnly), CALL_STATE.ENDED);
  });

  it('returns unknown for blank or home pages', () => {
    const blankDoc = createDoc('<div><p>Google Meet</p></div>');
    assert.equal(detectCallState(blankDoc), CALL_STATE.UNKNOWN);
    assert.equal(detectCallState(null), CALL_STATE.UNKNOWN);
  });
});

describe('extractMeetingTitle', () => {
  it('prefers active call h1 over document.title and meetingCode', () => {
    const activeDoc = createDoc(
      `
        <div>
          <h1>Weekly Architecture Sync</h1>
          <button aria-label="Meeting details">Details</button>
        </div>
      `,
      'Meet - vts-twnm-dqw'
    );
    assert.equal(extractMeetingTitle(activeDoc, 'vts-twnm-dqw'), 'Weekly Architecture Sync');
  });

  it('falls back to doc.title without Meet prefix when only boilerplate h1 is present', () => {
    const lobbyDoc = createDoc(
      `
        <div>
          <h1>Ready to join?</h1>
          <button>Join now</button>
        </div>
      `,
      'Meet - Design Review'
    );
    assert.equal(extractMeetingTitle(lobbyDoc, 'vts-twnm-dqw'), 'Design Review');
  });

  it('falls back to meetingCode and then Untitled Meeting when no title is available', () => {
    const endedDoc = createDoc(
      `<div><h1>You left the meeting</h1></div>`,
      'Google Meet'
    );
    assert.equal(extractMeetingTitle(endedDoc, 'vts-twnm-dqw'), 'vts-twnm-dqw');
    assert.equal(extractMeetingTitle(endedDoc, null), 'Untitled Meeting');
  });
});

describe('isCaptionsEnabled', () => {
  it('returns true when captions button has aria-pressed="true"', () => {
    const doc = createDoc(`
      <div>
        <button aria-label="Captions and translation" aria-pressed="true">CC</button>
      </div>
    `);
    assert.equal(isCaptionsEnabled(doc), true);
  });

  it('returns true when captions region is present', () => {
    const doc = createDoc(`
      <div role="region" aria-label="Captions">
        <div><div><span>Alice</span></div><div>Hello</div></div>
      </div>
    `);
    assert.equal(isCaptionsEnabled(doc), true);
  });

  it('returns false when captions are off even if caption-like words appear in body text', () => {
    const doc = createDoc(`
      <div>
        <button aria-label="Captions and translation" aria-pressed="false">CC</button>
        <p>Captions are turned off. Click Captions to enable live captions.</p>
      </div>
    `);
    assert.equal(isCaptionsEnabled(doc), false);
    assert.equal(isCaptionsEnabled(null), false);
  });
});
