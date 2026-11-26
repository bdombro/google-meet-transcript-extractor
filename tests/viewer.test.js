/**
 * @fileoverview Unit test suite for `src/viewer/viewer.js` covering
 * filtering, rendering, YAML export, and viewer actions.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { filterMeetings, buildYamlExport, initViewer } from '../src/viewer/viewer.js';
import {
  renderMeetingYaml,
  formatMeetingFilename,
  formatTimestamp,
} from '../src/shared/yaml.js';
import { SESSION_STATUS } from '../src/shared/types.js';
import { createMockStorage } from './helpers/mock-storage.js';

/**
 * Sample meeting fixtures used across viewer tests.
 * @type {import('../src/shared/types.js').MeetingSession[]}
 */
const SAMPLE_MEETINGS = [
  {
    id: 'abc-defg-hij_1700000000000',
    meetingCode: 'abc-defg-hij',
    title: 'Weekly Engineering Sync',
    url: 'https://meet.google.com/abc-defg-hij',
    startedAt: '2026-03-10T15:00:00.000Z',
    endedAt: '2026-03-10T15:30:00.000Z',
    status: SESSION_STATUS.ENDED,
    entries: [
      {
        id: 'e1',
        speaker: 'Alice Johnson',
        text: 'Let us review the deployment checklist.',
        avatarUrl: null,
        timestamp: '2026-03-10T15:01:00.000Z',
        updatedAt: '2026-03-10T15:01:00.000Z',
      },
      {
        id: 'e2',
        speaker: 'Alice Johnson',
        text: 'All staging checks passed.',
        avatarUrl: null,
        timestamp: '2026-03-10T15:01:10.000Z',
        updatedAt: '2026-03-10T15:01:10.000Z',
      },
      {
        id: 'e3',
        speaker: 'Bob Smith',
        text: 'Great, I will tag the release.',
        avatarUrl: null,
        timestamp: '2026-03-10T15:02:00.000Z',
        updatedAt: '2026-03-10T15:02:00.000Z',
      },
    ],
  },
  {
    id: 'xyz-1234-uvw_1700003600000',
    meetingCode: 'xyz-1234-uvw',
    title: 'Design Crit',
    url: 'https://meet.google.com/xyz-1234-uvw',
    startedAt: '2026-03-11T18:00:00.000Z',
    endedAt: null,
    status: SESSION_STATUS.RECORDING,
    entries: [
      {
        id: 'e4',
        speaker: 'Carol Lee',
        text: 'Here is the updated navigation prototype.',
        avatarUrl: null,
        timestamp: '2026-03-11T18:05:00.000Z',
        updatedAt: '2026-03-11T18:05:00.000Z',
      },
    ],
  },
];

describe('viewer.js', () => {
  describe('filterMeetings', () => {
    it('returns all meetings when query is empty or whitespace', () => {
      assert.equal(filterMeetings(SAMPLE_MEETINGS, '').length, 2);
      assert.equal(filterMeetings(SAMPLE_MEETINGS, '   ').length, 2);
      assert.equal(filterMeetings(SAMPLE_MEETINGS, null).length, 2);
      assert.equal(filterMeetings(SAMPLE_MEETINGS, undefined).length, 2);
    });

    it('matches by meeting title case-insensitively', () => {
      const results = filterMeetings(SAMPLE_MEETINGS, 'engineering');
      assert.deepEqual(
        results.map((m) => m.id),
        ['abc-defg-hij_1700000000000'],
      );
    });

    it('matches by meeting code case-insensitively', () => {
      const results = filterMeetings(SAMPLE_MEETINGS, 'XYZ-1234');
      assert.deepEqual(
        results.map((m) => m.id),
        ['xyz-1234-uvw_1700003600000'],
      );
    });

    it('matches by speaker name in transcript entries', () => {
      const results = filterMeetings(SAMPLE_MEETINGS, 'carol lee');
      assert.deepEqual(
        results.map((m) => m.id),
        ['xyz-1234-uvw_1700003600000'],
      );
    });

    it('matches by utterance text in transcript entries', () => {
      const results = filterMeetings(SAMPLE_MEETINGS, 'staging checks');
      assert.deepEqual(
        results.map((m) => m.id),
        ['abc-defg-hij_1700000000000'],
      );
    });

    it('returns empty array when no meetings match or input is not an array', () => {
      assert.deepEqual(filterMeetings(SAMPLE_MEETINGS, 'nonexistent-keyword'), []);
      assert.deepEqual(filterMeetings(null, 'sync'), []);
    });
  });

  describe('buildYamlExport', () => {
    it('builds valid filename and merged YAML when mergeSameSpeaker is true', () => {
      const { filename, yaml } = buildYamlExport(SAMPLE_MEETINGS[0], {
        mergeSameSpeaker: true,
      });

      assert.equal(filename, formatMeetingFilename(SAMPLE_MEETINGS[0]));
      assert.ok(yaml.includes('speakers:\n  - Alice Johnson\n  - Bob Smith'));
      assert.ok(yaml.includes('title: Weekly Engineering Sync'));
      const t1 = formatTimestamp('2026-03-10T15:01:00.000Z');
      const t2 = formatTimestamp('2026-03-10T15:02:00.000Z');
      assert.ok(
        yaml.includes(
          `- timestamp: "${t1}"\n    speaker: Alice Johnson\n    text: |-\n      Let us review the deployment checklist. All staging checks passed.`,
        ),
      );
      assert.ok(
        yaml.includes(
          `- timestamp: "${t2}"\n    speaker: Bob Smith\n    text: |-\n      Great, I will tag the release.`,
        ),
      );
    });

    it('keeps consecutive speaker entries separate when mergeSameSpeaker is false', () => {
      const { filename, yaml } = buildYamlExport(SAMPLE_MEETINGS[0], {
        mergeSameSpeaker: false,
      });

      assert.equal(filename, formatMeetingFilename(SAMPLE_MEETINGS[0]));
      const t1 = formatTimestamp('2026-03-10T15:01:00.000Z');
      const t1b = formatTimestamp('2026-03-10T15:01:10.000Z');
      assert.ok(
        yaml.includes(
          `- timestamp: "${t1}"\n    speaker: Alice Johnson\n    text: |-\n      Let us review the deployment checklist.`,
        ),
      );
      assert.ok(
        yaml.includes(
          `- timestamp: "${t1b}"\n    speaker: Alice Johnson\n    text: |-\n      All staging checks passed.`,
        ),
      );
    });
  });

  describe('initViewer import, multi-select, and multi-download', () => {
    function createMockDoc() {
      const elementsById = new Map();

      function makeEl(tag, id = '') {
        const listeners = new Map();
        const children = [];
        const classes = new Set();
        const attrs = new Map();
        const el = {
          tagName: tag.toUpperCase(),
          id,
          type: '',
          value: '',
          checked: false,
          indeterminate: false,
          disabled: false,
          hidden: false,
          href: '',
          scrollTop: 0,
          scrollHeight: 640,
          clientHeight: 640,
          get textContent() {
            return text + children.map((child) => child.textContent).join('');
          },
          set textContent(value) {
            text = String(value);
            children.length = 0;
          },
          dataset: {},
          files: [],
          children,
          parentNode: null,
          classList: {
            add: (...c) => c.forEach((x) => classes.add(x)),
            remove: (...c) => c.forEach((x) => classes.delete(x)),
            contains: (c) => classes.has(c),
          },
          set className(val) {
            classes.clear();
            String(val)
              .split(/\s+/)
              .filter(Boolean)
              .forEach((c) => classes.add(c));
          },
          get className() {
            return Array.from(classes).join(' ');
          },
          set innerHTML(val) {
            if (val === '') {
              children.length = 0;
            }
          },
          get innerHTML() {
            return '';
          },
          setAttribute: (k, v) => attrs.set(k, String(v)),
          getAttribute: (k) => attrs.get(k) ?? null,
          removeAttribute: (k) => attrs.delete(k),
          contains: (node) => node === el || children.some((child) => child.contains?.(node)),
          appendChild: (child) => {
            child.parentNode = el;
            children.push(child);
            return child;
          },
          insertBefore: (child, before) => {
            child.parentNode = el;
            const index = before ? children.indexOf(before) : -1;
            if (index === -1) children.push(child);
            else children.splice(index, 0, child);
            return child;
          },
          replaceChild: (next, current) => {
            const index = children.indexOf(current);
            if (index !== -1) {
              children[index] = next;
              next.parentNode = el;
              current.parentNode = null;
            }
            return current;
          },
          removeChild: (child) => {
            const index = children.indexOf(child);
            if (index !== -1) children.splice(index, 1);
            child.parentNode = null;
            return child;
          },
          remove: () => {
            el.parentNode?.removeChild(el);
          },
          addEventListener: (type, fn) => {
            if (!listeners.has(type)) listeners.set(type, []);
            listeners.get(type).push(fn);
          },
          removeEventListener: (type, fn) => {
            const list = listeners.get(type);
            if (!list) return;
            const idx = list.indexOf(fn);
            if (idx >= 0) list.splice(idx, 1);
          },
          dispatch: async (type) => {
            for (const fn of [...(listeners.get(type) ?? [])]) {
              await fn({ target: el });
            }
          },
        };
        let text = '';
        if (id) elementsById.set(id, el);
        return el;
      }

      for (const [id, tag] of [
        ['search-input', 'input'],
        ['merge-speaker-toggle', 'input'],
        ['import-yaml-btn', 'button'],
        ['import-yaml-input', 'input'],
        ['select-all-checkbox', 'input'],
        ['selected-count', 'span'],
        ['download-selected-btn', 'button'],
        ['delete-selected-btn', 'button'],
        ['clear-all-btn', 'button'],
        ['meeting-list', 'ul'],
        ['meeting-title', 'h2'],
        ['meeting-meta', 'p'],
        ['viewer-layout', 'div'],
        ['portrait-toggle-btn', 'button'],
        ['actions-menu-btn', 'button'],
        ['actions-menu', 'div'],
        ['edit-yaml-btn', 'button'],
        ['copy-yaml-btn', 'button'],
        ['save-yaml-btn', 'button'],
        ['cancel-edit-btn', 'button'],
        ['download-yaml-btn', 'button'],
        ['download-schema-btn', 'button'],
        ['delete-meeting-btn', 'button'],
        ['transcript-preview', 'div'],
        ['transcript-scroll-container', 'section'],
        ['yaml-editor-panel', 'div'],
        ['yaml-editor', 'textarea'],
        ['yaml-editor-error', 'p'],
      ]) {
        makeEl(tag, id);
      }

      elementsById.get('actions-menu').hidden = true;
      const docListeners = new Map();

      return {
        getElementById: (id) => elementsById.get(id) ?? null,
        createElement: (tag) => makeEl(tag),
        createTextNode: (value) => ({ textContent: String(value) }),
        addEventListener: (type, fn) => {
          if (!docListeners.has(type)) docListeners.set(type, []);
          docListeners.get(type).push(fn);
        },
        removeEventListener: (type, fn) => {
          const list = docListeners.get(type);
          if (!list) return;
          const idx = list.indexOf(fn);
          if (idx >= 0) list.splice(idx, 1);
        },
        dispatch: async (type, event = {}) => {
          for (const fn of [...(docListeners.get(type) ?? [])]) {
            await fn(event);
          }
        },
      };
    }

    it('renders meeting details and safe speaker turns, and applies the merge toggle to downloads', async () => {
      const meeting = structuredClone(SAMPLE_MEETINGS[0]);
      meeting.entries[0].text = '<img src=x onerror=alert(1)>';
      const doc = createMockDoc();
      const storage = createMockStorage({ meetings: { [meeting.id]: meeting } });
      const downloads = [];
      const controller = await initViewer({
        doc,
        storageArea: storage,
        downloadFile: (filename, content) => downloads.push({ filename, content }),
      });

      const preview = doc.getElementById('transcript-preview');
      const meta = doc.getElementById('meeting-meta');
      assert.equal(meta.children[0].tagName, 'A');
      assert.equal(meta.children[0].textContent, 'join');
      assert.equal(meta.children[0].href, meeting.url);
      assert.equal(meta.children[0].target, '_blank');
      assert.match(meta.textContent, /^join • /);
      assert.match(preview.children[0].textContent, /March 10, 2026/);
      assert.match(preview.children[1].textContent, /2 speakers: Alice Johnson, Bob Smith/);
      assert.equal(preview.children[2].href, meeting.url);
      assert.equal(preview.children[2].textContent, meeting.url);
      assert.equal(
        doc.getElementById('transcript-scroll-container').scrollTop,
        doc.getElementById('transcript-scroll-container').scrollHeight,
      );
      let turns = preview.children[3].children;
      assert.equal(turns.length, 2);
      assert.equal(turns[0].children[0].children[0].textContent, 'Alice Johnson');
      assert.equal(turns[0].children[0].children[1].textContent, formatTimestamp(meeting.entries[0].timestamp));
      assert.equal(turns[0].children[1].textContent, '<img src=x onerror=alert(1)> All staging checks passed.');
      assert.equal(turns[0].children[1].children.length, 0);

      const toggle = doc.getElementById('merge-speaker-toggle');
      toggle.checked = false;
      await toggle.dispatch('change');
      turns = preview.children[3].children;
      assert.equal(turns.length, 3);
      assert.equal(turns[1].children[1].textContent, 'All staging checks passed.');
      await doc.getElementById('download-yaml-btn').dispatch('click');
      assert.equal(downloads[0].content, buildYamlExport(meeting, { mergeSameSpeaker: false }).yaml);

      const search = doc.getElementById('search-input');
      search.value = 'no such meeting';
      await search.dispatch('input');
      assert.equal(preview.textContent, 'No meeting selected.');
      assert.equal(preview.children.length, 0);
      assert.equal(doc.getElementById('download-yaml-btn').disabled, true);
      controller.destroy();
    });

    it('shows an empty transcript for meetings without captions', async () => {
      const meeting = { ...SAMPLE_MEETINGS[0], entries: [] };
      const doc = createMockDoc();
      const controller = await initViewer({
        doc,
        storageArea: createMockStorage({ meetings: { [meeting.id]: meeting } }),
      });
      const preview = doc.getElementById('transcript-preview');
      assert.equal(preview.children[1].textContent, 'No speakers captured');
      assert.equal(preview.children[3].textContent, 'No captions captured yet.');
      controller.destroy();
    });

    it('edits and saves YAML without replacing the selected meeting id', async () => {
      const meeting = structuredClone(SAMPLE_MEETINGS[0]);
      const storage = createMockStorage({ meetings: { [meeting.id]: meeting } });
      const doc = createMockDoc();
      const controller = await initViewer({ doc, storageArea: storage });
      const editor = doc.getElementById('yaml-editor');
      const editorPanel = doc.getElementById('yaml-editor-panel');

      await doc.getElementById('edit-yaml-btn').dispatch('click');
      assert.equal(editorPanel.hidden, false);
      assert.equal(doc.getElementById('transcript-preview').hidden, true);
      assert.ok(editor.value.includes('title: Weekly Engineering Sync'));
      assert.ok(
        editor.value.includes('Let us review the deployment checklist.') &&
          editor.value.includes('All staging checks passed.'),
      );

      editor.value = editor.value.replace(
        'title: Weekly Engineering Sync',
        'title: Edited Engineering Sync',
      );
      await doc.getElementById('save-yaml-btn').dispatch('click');

      assert.equal(editorPanel.hidden, true);
      assert.equal(doc.getElementById('transcript-preview').hidden, false);
      assert.equal(doc.getElementById('meeting-title').textContent, 'Edited Engineering Sync');
      assert.equal(controller.getState().meetings.length, 1);
      assert.equal(controller.getState().meetings[0].id, meeting.id);
      assert.equal(controller.getState().meetings[0].entries.length, 3);
      assert.equal(storage.snapshot().meetings[meeting.id].title, 'Edited Engineering Sync');
      controller.destroy();
    });

    it('keeps following a live meeting only while the transcript is at the bottom', async () => {
      const meeting = structuredClone(SAMPLE_MEETINGS[0]);
      const storage = createMockStorage({ meetings: { [meeting.id]: meeting } });
      const doc = createMockDoc();
      const controller = await initViewer({ doc, storageArea: storage });
      const container = doc.getElementById('transcript-scroll-container');

      container.scrollTop = 140;
      container.scrollHeight = 900;
      container.clientHeight = 640;
      await controller.refresh();
      assert.equal(container.scrollTop, 140);

      container.scrollTop = 260;
      container.scrollHeight = 920;
      await controller.refresh();
      assert.equal(container.scrollTop, container.scrollHeight);
      controller.destroy();
    });

    it('reuses unchanged transcript nodes while updating live captions', async () => {
      const meeting = structuredClone(SAMPLE_MEETINGS[0]);
      const storage = createMockStorage({ meetings: { [meeting.id]: meeting } });
      const doc = createMockDoc();
      const controller = await initViewer({ doc, storageArea: storage });
      const preview = doc.getElementById('transcript-preview');
      const list = preview.children[3];
      const aliceTurn = list.children[0];
      const bobTurn = list.children[1];

      const updatedMeeting = structuredClone(meeting);
      updatedMeeting.entries.push({
        id: 'e5',
        speaker: 'Bob Smith',
        text: 'Release notes are ready.',
        avatarUrl: null,
        timestamp: '2026-03-10T15:02:30.000Z',
        updatedAt: '2026-03-10T15:02:30.000Z',
      });
      updatedMeeting.entries.push({
        id: 'e6',
        speaker: 'Dana Jones',
        text: 'I will share the rollout plan.',
        avatarUrl: null,
        timestamp: '2026-03-10T15:03:00.000Z',
        updatedAt: '2026-03-10T15:03:00.000Z',
      });
      await storage.set({ meetings: { [meeting.id]: updatedMeeting } });
      await controller.refresh();

      assert.equal(preview.children[3], list);
      assert.equal(list.children[0], aliceTurn);
      assert.equal(list.children[1], bobTurn);
      assert.match(bobTurn.children[1].textContent, /Release notes are ready/);
      assert.equal(list.children[2].children[0].children[0].textContent, 'Dana Jones');
      controller.destroy();
    });

    it('toggles the actions hamburger menu and closes on outside click, Escape, or action', async () => {
      const meeting = structuredClone(SAMPLE_MEETINGS[0]);
      const storage = createMockStorage({ meetings: { [meeting.id]: meeting } });
      const doc = createMockDoc();
      const downloads = [];
      let copied = '';
      const controller = await initViewer({
        doc,
        storageArea: storage,
        clipboard: { writeText: async (text) => { copied = text; } },
        downloadFile: (filename, content) => downloads.push({ filename, content }),
      });

      const menuBtn = doc.getElementById('actions-menu-btn');
      const menu = doc.getElementById('actions-menu');
      assert.equal(menu.hidden, true);

      await menuBtn.dispatch('click');
      assert.equal(menu.hidden, false);
      assert.equal(menuBtn.getAttribute('aria-expanded'), 'true');

      await doc.dispatch('click', { target: doc.getElementById('transcript-preview') });
      assert.equal(menu.hidden, true);
      assert.equal(menuBtn.getAttribute('aria-expanded'), 'false');

      await menuBtn.dispatch('click');
      assert.equal(menu.hidden, false);
      await doc.dispatch('keydown', { key: 'Escape' });
      assert.equal(menu.hidden, true);

      await menuBtn.dispatch('click');
      await doc.getElementById('copy-yaml-btn').dispatch('click');
      assert.equal(menu.hidden, true);
      assert.equal(copied, buildYamlExport(meeting, { mergeSameSpeaker: true }).yaml);

      await menuBtn.dispatch('click');
      await doc.getElementById('download-yaml-btn').dispatch('click');
      assert.equal(menu.hidden, true);
      assert.equal(downloads.length, 1);
      controller.destroy();
    });

    it('toggles portrait controls visibility via the top portrait button', async () => {
      const doc = createMockDoc();
      const controller = await initViewer({
        doc,
        storageArea: createMockStorage(),
      });

      const layout = doc.getElementById('viewer-layout');
      const btn = doc.getElementById('portrait-toggle-btn');
      assert.equal(layout.classList.contains('show-portrait-controls'), false);

      await btn.dispatch('click');
      assert.equal(layout.classList.contains('show-portrait-controls'), true);
      assert.equal(btn.getAttribute('aria-expanded'), 'true');
      assert.equal(btn.getAttribute('aria-label'), 'Hide controls');

      await btn.dispatch('click');
      assert.equal(layout.classList.contains('show-portrait-controls'), false);
      assert.equal(btn.getAttribute('aria-expanded'), 'false');
      assert.equal(btn.getAttribute('aria-label'), 'Show controls');
      controller.destroy();
    });

    it('keeps invalid YAML open with an inline error', async () => {
      const meeting = structuredClone(SAMPLE_MEETINGS[0]);
      const storage = createMockStorage({ meetings: { [meeting.id]: meeting } });
      const doc = createMockDoc();
      const controller = await initViewer({ doc, storageArea: storage });
      const editor = doc.getElementById('yaml-editor');

      await doc.getElementById('edit-yaml-btn').dispatch('click');
      editor.value = editor.value.replace('title: Weekly Engineering Sync', 'name: Missing title');
      await doc.getElementById('save-yaml-btn').dispatch('click');

      const error = doc.getElementById('yaml-editor-error');
      assert.equal(doc.getElementById('yaml-editor-panel').hidden, false);
      assert.equal(error.hidden, false);
      assert.equal(error.textContent, 'Missing title');
      assert.equal(storage.snapshot().meetings[meeting.id].title, meeting.title);
      assert.ok(editor.value.includes('name: Missing title'));

      await doc.getElementById('cancel-edit-btn').dispatch('click');
      assert.equal(doc.getElementById('yaml-editor-panel').hidden, true);
      assert.equal(error.hidden, true);
      controller.destroy();
    });

    it('imports multiple .yaml files, supports multi-select, multi-downloads, and multi-deletes', async () => {
      const doc = createMockDoc();
      const storage = createMockStorage();
      /** @type {Array<{ filename: string, content: string }>} */
      const downloads = [];

      const controller = await initViewer({
        doc,
        storageArea: storage,
        confirmFn: () => true,
        downloadFile: (filename, content) => downloads.push({ filename, content }),
        sleep: async () => {},
        downloadDelayMs: 0,
        fetchImpl: async (url) => ({
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ title: 'Transcript Schema' }),
        }),
        schemaUrl: '/transcript.schema.json',
      });

      const yaml1 = renderMeetingYaml(SAMPLE_MEETINGS[0]);
      const yaml2 = renderMeetingYaml(SAMPLE_MEETINGS[1]);

      const importInput = doc.getElementById('import-yaml-input');
      importInput.files = [
        { name: 'one.yaml', text: async () => yaml1 },
        { name: 'two.yaml', text: async () => yaml2 },
        { name: 'bad.yaml', text: async () => 'title: Broken Export\n' },
      ];
      await importInput.dispatch('change');

      assert.equal(controller.getState().meetings.length, 2);
      assert.equal(controller.getState().importFailures.length, 1);
      assert.equal(controller.getState().importFailures[0].name, 'bad.yaml');
      assert.equal(importInput.value, '');

      const selectAll = doc.getElementById('select-all-checkbox');
      selectAll.checked = true;
      await selectAll.dispatch('change');
      assert.equal(controller.getState().checkedIds.length, 2);
      assert.equal(doc.getElementById('download-selected-btn').disabled, false);

      await doc.getElementById('download-selected-btn').dispatch('click');
      assert.deepEqual(
        downloads.map((d) => d.filename),
        [formatMeetingFilename(SAMPLE_MEETINGS[1]), formatMeetingFilename(SAMPLE_MEETINGS[0])],
      );

      await doc.getElementById('download-schema-btn').dispatch('click');
      assert.equal(downloads.at(-1).filename, 'transcript.schema.json');

      await doc.getElementById('delete-selected-btn').dispatch('click');
      assert.equal(controller.getState().meetings.length, 0);
      assert.equal(controller.getState().checkedIds.length, 0);

      controller.destroy();
    });
  });
});
