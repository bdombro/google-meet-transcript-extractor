/**
 * @fileoverview Unit tests for `src/shared/captions-extractor.js` using synthetic
 * caption DOM fixtures and `tests/helpers/mini-dom.js`.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { parseHtmlFragment, MiniElement } from './helpers/mini-dom.js';
import {
  findCaptionsRegion,
  extractCaptionBlock,
  extractAllCaptions,
  CaptionTracker,
  createCaptionTracker,
} from '../src/shared/captions-extractor.js';

function createMeetingCaptionsFixture(count = 54) {
  const speakers = ['Ada Example', 'Blair Sample', 'Casey Demo'];
  const blocks = [];
  for (let index = 0; index < count; index += 1) {
    const speaker = speakers[index % speakers.length];
    blocks.push(
      `<div><div><img src="https://example.test/${index}.png"><span>${speaker}</span></div>` +
        `<div>Utterance ${index + 1}: this is synthetic caption data.</div></div>`,
    );
  }
  return (
    '<section><div role="region" aria-label="Captions">' +
    blocks.join('') +
    '<div><div><button>Jump to bottom</button></div><div>Ignore this control</div></div>' +
    '</div></section>'
  );
}

test('findCaptionsRegion locates the Meet captions region', () => {
  const root = parseHtmlFragment(createMeetingCaptionsFixture());
  const region = findCaptionsRegion(root);

  assert.ok(region, 'expected captions region to be found');
  assert.equal(region.getAttribute('role'), 'region');
  assert.equal(region.getAttribute('aria-label'), 'Captions');
  assert.equal(findCaptionsRegion(region), region);
  assert.equal(findCaptionsRegion(null), null);
});

test('extractAllCaptions extracts synthetic utterances and ignores trailing UI controls', () => {
  const root = parseHtmlFragment(createMeetingCaptionsFixture());
  const region = findCaptionsRegion(root);
  const captions = extractAllCaptions(region);

  assert.equal(captions.length, 54);

  const speakers = new Set(captions.map((c) => c.speaker));
  for (const expectedSpeaker of [
    'Ada Example',
    'Blair Sample',
    'Casey Demo',
  ]) {
    assert.ok(speakers.has(expectedSpeaker), `expected speaker ${expectedSpeaker} to be present`);
  }

  for (const entry of captions) {
    assert.ok(entry.speaker.length > 0);
    assert.ok(entry.text.length > 0);
    assert.ok(entry.avatarUrl && entry.avatarUrl.startsWith('https://'));
    assert.ok(!entry.text.includes('Jump to bottom'));
  }

  assert.equal(captions[0].speaker, 'Ada Example');
  assert.equal(captions[0].text, 'Utterance 1: this is synthetic caption data.');
  assert.equal(captions[captions.length - 1].speaker, 'Casey Demo');
  assert.equal(
    captions[captions.length - 1].text,
    'Utterance 54: this is synthetic caption data.',
  );
});

test('extractCaptionBlock ignores hidden divs, button wrappers, and incomplete blocks', () => {
  const hidden = parseHtmlFragment(
    '<div><div style="display: none;"><span>Alice</span></div><div>Hello</div></div>'
  ).children[0];
  assert.equal(extractCaptionBlock(hidden), null);

  const withButton = parseHtmlFragment(
    '<div><div><button><span>Jump to bottom</span></button></div><div>Extra</div></div>'
  ).children[0];
  assert.equal(extractCaptionBlock(withButton), null);

  const emptyText = parseHtmlFragment(
    '<div><div><span>Alice</span></div><div>   </div></div>'
  ).children[0];
  assert.equal(extractCaptionBlock(emptyText), null);

  assert.equal(extractCaptionBlock(null), null);
});

test('CaptionTracker.sync updates in-place mutated DOM elements without duplicating entries', () => {
  let tick = 0;
  const timestamps = [
    '2026-01-01T00:00:01.000Z',
    '2026-01-01T00:00:02.000Z',
    '2026-01-01T00:00:03.000Z',
  ];
  const tracker = createCaptionTracker({
    now: () => timestamps[tick++] ?? '2026-01-01T00:00:99.000Z',
  });

  assert.ok(tracker instanceof CaptionTracker);

  const root = parseHtmlFragment(
    '<div role="region" aria-label="Captions"><div><div><img src="https://example.com/a.png"><span>Alice</span></div><div>Hello</div></div></div>'
  );
  const region = findCaptionsRegion(root);

  const first = tracker.sync(region);
  assert.equal(first.changed, true);
  assert.equal(first.entries.length, 1);
  assert.equal(first.entries[0].text, 'Hello');
  assert.equal(first.entries[0].timestamp, '2026-01-01T00:00:01.000Z');
  assert.equal(first.entries[0].updatedAt, '2026-01-01T00:00:01.000Z');

  // Re-syncing unchanged DOM reports changed: false
  const unchanged = tracker.sync(region);
  assert.equal(unchanged.changed, false);
  assert.equal(unchanged.entries.length, 1);

  // Mutate the utterance text in place (as Meet does word-by-word)
  const block = region.children[0];
  block.children[1].textContent = 'Hello world';

  const updated = tracker.sync(region);
  assert.equal(updated.changed, true);
  assert.equal(updated.entries.length, 1);
  assert.equal(updated.entries[0].id, first.entries[0].id);
  assert.equal(updated.entries[0].timestamp, '2026-01-01T00:00:01.000Z');
  assert.equal(updated.entries[0].updatedAt, '2026-01-01T00:00:02.000Z');
  assert.equal(updated.entries[0].text, 'Hello world');
  assert.equal(updated.entries[0].avatarUrl, 'https://example.com/a.png');
});

test('CaptionTracker.sync preserves previously captured entries when Meet prunes older DOM nodes', () => {
  let seq = 0;
  const tracker = createCaptionTracker({
    now: () => `2026-01-01T00:00:0${++seq}.000Z`,
  });

  const root = parseHtmlFragment(
    '<div role="region" aria-label="Captions">' +
      '<div><div><span>Alice</span></div><div>First line</div></div>' +
      '<div><div><span>Bob</span></div><div>Second line</div></div>' +
    '</div>'
  );
  const region = /** @type {MiniElement} */ (findCaptionsRegion(root));

  const initial = tracker.sync(region);
  assert.equal(initial.entries.length, 2);

  // Meet prunes the oldest caption block from the top and appends a new one
  region.removeChild(region.children[0]);
  const thirdBlock = parseHtmlFragment(
    '<div><div><span>Carol</span></div><div>Third line</div></div>'
  ).children[0];
  region.appendChild(thirdBlock);

  const afterPrune = tracker.sync(region);
  assert.equal(afterPrune.changed, true);
  assert.equal(afterPrune.entries.length, 3);
  assert.deepEqual(
    afterPrune.entries.map((e) => ({ speaker: e.speaker, text: e.text })),
    [
      { speaker: 'Alice', text: 'First line' },
      { speaker: 'Bob', text: 'Second line' },
      { speaker: 'Carol', text: 'Third line' },
    ]
  );

  // getEntries returns a defensive snapshot; reset clears state
  const snapshot = tracker.getEntries();
  snapshot.pop();
  assert.equal(tracker.getEntries().length, 3);

  tracker.reset();
  assert.equal(tracker.getEntries().length, 0);
});

test('CaptionTracker.restore rebinds visible DOM blocks without duplicating persisted entries', () => {
  const tracker = createCaptionTracker({
    now: () => '2026-01-01T00:00:09.000Z',
  });
  tracker.restore([
    {
      id: 'cap_4',
      speaker: 'Alice',
      text: 'Hello',
      avatarUrl: null,
      timestamp: '2026-01-01T00:00:04.000Z',
      updatedAt: '2026-01-01T00:00:04.000Z',
    },
  ]);

  const root = parseHtmlFragment(
    '<div role="region" aria-label="Captions">' +
      '<div><div><span>Alice</span></div><div>Hello team</div></div>' +
      '<div><div><span>Alice</span></div><div>Later thought</div></div>' +
    '</div>'
  );
  const result = tracker.sync(findCaptionsRegion(root));

  assert.equal(result.changed, true);
  assert.equal(result.entries.length, 2);
  assert.equal(result.entries[0].id, 'cap_4');
  assert.equal(result.entries[0].text, 'Hello team');
  assert.equal(result.entries[0].timestamp, '2026-01-01T00:00:04.000Z');
  assert.equal(result.entries[1].id, 'cap_5');
  assert.equal(result.entries[1].text, 'Later thought');
});
