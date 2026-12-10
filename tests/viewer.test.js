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

function findElements(root, predicate, results = []) {
  if (root?.nodeType === 1 && predicate(root)) results.push(root);
  for (const child of root?.childNodes ?? []) {
    findElements(child, predicate, results);
  }
  return results;
}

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
      const docListeners = new Map();
      const flushMicrotasks = async () => {
        await Promise.resolve();
        await new Promise((resolve) => queueMicrotask(resolve));
      };

      function getNextSibling(node) {
        const list = node.parentNode?.childNodes;
        if (!list) return null;
        const idx = list.indexOf(node);
        return idx >= 0 && idx + 1 < list.length ? list[idx + 1] : null;
      }

      function getPrevSibling(node) {
        const list = node.parentNode?.childNodes;
        if (!list) return null;
        const idx = list.indexOf(node);
        return idx > 0 ? list[idx - 1] : null;
      }

      function makeTextNode(value) {
        const node = {
          nodeType: 3,
          data: String(value),
          ownerDocument: null,
          parentNode: null,
          get textContent() {
            return node.data;
          },
          set textContent(v) {
            node.data = String(v);
          },
          get nextSibling() {
            return getNextSibling(node);
          },
          get previousSibling() {
            return getPrevSibling(node);
          },
          remove() {
            node.parentNode?.removeChild(node);
          },
        };
        node.ownerDocument = doc;
        return node;
      }

      function makeCommentNode(value) {
        const node = {
          nodeType: 8,
          data: String(value),
          ownerDocument: null,
          parentNode: null,
          get nextSibling() {
            return getNextSibling(node);
          },
          get previousSibling() {
            return getPrevSibling(node);
          },
          remove() {
            node.parentNode?.removeChild(node);
          },
        };
        node.ownerDocument = doc;
        return node;
      }

      function makeEl(tag, namespaceURI = 'http://www.w3.org/1999/xhtml') {
        const listeners = new Map();
        const childNodes = [];
        const classes = new Set();
        const attrs = new Map();
        let typeVal = '';
        let valueVal = '';
        let checkedVal = false;
        let indeterminateVal = false;
        let disabledVal = false;
        let hiddenVal = false;
        let titleVal = '';

        const setClassesFromString = (val) => {
          classes.clear();
          String(val ?? '')
            .split(/\s+/)
            .filter(Boolean)
            .forEach((c) => classes.add(c));
        };

        const el = {
          nodeType: 1,
          tagName: tag.toUpperCase(),
          localName: tag.toLowerCase(),
          namespaceURI,
          ownerDocument: null,
          scrollTop: 0,
          scrollHeight: 640,
          clientHeight: 640,
          style: {
            cssText: '',
            setProperty(k, v) {
              this[k] = v;
            },
          },
          dataset: {},
          files: [],
          childNodes,
          parentNode: null,
          get children() {
            return childNodes.filter((node) => node.nodeType === 1);
          },
          get firstChild() {
            return childNodes[0] ?? null;
          },
          get lastChild() {
            return childNodes[childNodes.length - 1] ?? null;
          },
          get nextSibling() {
            return getNextSibling(el);
          },
          get previousSibling() {
            return getPrevSibling(el);
          },
          get attributes() {
            return Array.from(attrs, ([name, value]) => ({ name, value }));
          },
          focus: (options) => {
            doc.activeElement = el;
            el.focused = true;
            el.focusOptions = options;
          },
          select: () => {
            el.selectionRange = [0, valueVal.length];
          },
          scrollIntoView: (options) => {
            el.scrollIntoViewOptions = options;
          },
          get id() {
            return attrs.get('id') ?? '';
          },
          set id(v) {
            if (v === '' || v == null) attrs.delete('id');
            else attrs.set('id', String(v));
          },
          get type() {
            return typeVal;
          },
          set type(v) {
            typeVal = String(v ?? '');
          },
          get value() {
            return valueVal;
          },
          set value(v) {
            valueVal = String(v ?? '');
          },
          get checked() {
            return checkedVal;
          },
          set checked(v) {
            checkedVal = Boolean(v);
          },
          get indeterminate() {
            return indeterminateVal;
          },
          set indeterminate(v) {
            indeterminateVal = Boolean(v);
          },
          get disabled() {
            return disabledVal;
          },
          set disabled(v) {
            disabledVal = Boolean(v);
          },
          get hidden() {
            return hiddenVal;
          },
          set hidden(v) {
            hiddenVal = Boolean(v);
          },
          get title() {
            return titleVal;
          },
          set title(v) {
            titleVal = String(v ?? '');
          },
          get href() {
            return attrs.get('href') ?? '';
          },
          set href(v) {
            if (v == null) attrs.delete('href');
            else attrs.set('href', String(v));
          },
          get target() {
            return attrs.get('target') ?? '';
          },
          set target(v) {
            if (v == null) attrs.delete('target');
            else attrs.set('target', String(v));
          },
          get textContent() {
            return childNodes.map((child) => child.textContent).join('');
          },
          set textContent(value) {
            for (const child of childNodes) {
              child.parentNode = null;
            }
            childNodes.length = 0;
            const str = String(value ?? '');
            if (str !== '') {
              const textNode = makeTextNode(str);
              textNode.parentNode = el;
              childNodes.push(textNode);
            }
          },
          classList: {
            add: (...c) => {
              c.forEach((x) => classes.add(x));
              attrs.set('class', Array.from(classes).join(' '));
            },
            remove: (...c) => {
              c.forEach((x) => classes.delete(x));
              attrs.set('class', Array.from(classes).join(' '));
            },
            contains: (c) => classes.has(c),
          },
          set className(val) {
            setClassesFromString(val);
            attrs.set('class', Array.from(classes).join(' '));
          },
          get className() {
            return Array.from(classes).join(' ');
          },
          set innerHTML(val) {
            if (val === '') {
              for (const child of childNodes) {
                child.parentNode = null;
              }
              childNodes.length = 0;
            }
          },
          get innerHTML() {
            return '';
          },
          setAttribute: (k, v) => {
            const str = String(v);
            attrs.set(k, str);
            if (k === 'class') {
              setClassesFromString(str);
            } else if (k.startsWith('data-')) {
              const camel = k
                .slice(5)
                .replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
              el.dataset[camel] = str;
            }
          },
          getAttribute: (k) => attrs.get(k) ?? null,
          removeAttribute: (k) => {
            attrs.delete(k);
            if (k === 'class') {
              classes.clear();
            }
          },
          contains: (node) =>
            node === el || childNodes.some((child) => child.contains?.(node)),
          appendChild: (child) => {
            if (child.parentNode) {
              child.parentNode.removeChild(child);
            }
            child.parentNode = el;
            childNodes.push(child);
            return child;
          },
          insertBefore: (child, before) => {
            if (child.parentNode) {
              child.parentNode.removeChild(child);
            }
            child.parentNode = el;
            const index = before ? childNodes.indexOf(before) : -1;
            if (index === -1) childNodes.push(child);
            else childNodes.splice(index, 0, child);
            return child;
          },
          replaceChild: (next, current) => {
            if (next.parentNode) {
              next.parentNode.removeChild(next);
            }
            const index = childNodes.indexOf(current);
            if (index !== -1) {
              childNodes[index] = next;
              next.parentNode = el;
              current.parentNode = null;
            }
            return current;
          },
          removeChild: (child) => {
            const index = childNodes.indexOf(child);
            if (index !== -1) childNodes.splice(index, 1);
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
          dispatch: async (type, eventInit = {}) => {
            const event = {
              target: el,
              stopPropagation() {},
              preventDefault() {},
              ...eventInit,
            };
            for (const fn of [...(listeners.get(type) ?? [])]) {
              await fn.call(el, event);
            }
            await flushMicrotasks();
          },
        };
        el.ownerDocument = doc;
        return el;
      }

      function findById(node, id) {
        if (node.nodeType === 1 && node.id === id) {
          return node;
        }
        if (node.childNodes) {
          for (const child of node.childNodes) {
            const found = findById(child, id);
            if (found) return found;
          }
        }
        return null;
      }

      const doc = {
        nodeType: 9,
        body: null,
        activeElement: null,
        getElementById: (id) => (doc.body ? findById(doc.body, id) : null),
        createElement: (tag) => makeEl(tag),
        createElementNS: (ns, tag) => makeEl(tag, ns),
        createTextNode: (value) => makeTextNode(value),
        createComment: (value) => makeCommentNode(value),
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
          await flushMicrotasks();
        },
      };

      const body = makeEl('body');
      const app = makeEl('div');
      app.id = 'app';
      body.appendChild(app);
      doc.body = body;

      return doc;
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
      const meetingCheckbox = findElements(
        doc.body,
        (node) => node.classList?.contains('meeting-checkbox'),
      )[0];
      assert.deepEqual(controller.getState().checkedIds, [meeting.id]);
      assert.equal(meetingCheckbox.checked, true);
      assert.equal(doc.getElementById('selected-count').textContent, '1 selected');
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
      assert.equal(doc.getElementById('transcript-preview'), null);
      assert.match(
        doc.getElementById('search-results-container').textContent,
        /No matches for "no such meeting"/,
      );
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
      assert.equal(preview.children[3].textContent, 'No captions captured.');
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

    it('renders direct icon actions for editing, copying, downloads, schema, and deletion', async () => {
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

      await doc.getElementById('copy-yaml-btn').dispatch('click');
      assert.equal(copied, buildYamlExport(meeting, { mergeSameSpeaker: true }).yaml);

      await doc.getElementById('download-yaml-btn').dispatch('click');
      assert.equal(downloads.length, 1);

      assert.equal(doc.getElementById('edit-yaml-btn').getAttribute('aria-label'), 'Edit YAML');
      assert.equal(doc.getElementById('copy-yaml-btn').children[0].tagName, 'SVG');
      assert.equal(
        doc.getElementById('download-yaml-btn').getAttribute('aria-label'),
        'Download YAML',
      );
      assert.equal(
        doc.getElementById('download-schema-btn').getAttribute('aria-label'),
        'Download Schema',
      );
      assert.equal(
        doc.getElementById('delete-meeting-btn').getAttribute('aria-label'),
        'Delete meeting',
      );
      assert.equal(doc.getElementById('actions-menu-btn'), null);
      assert.equal(doc.getElementById('actions-menu'), null);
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

    it('selects meeting rows with normal, Ctrl, and Shift clicks', async () => {
      const meetings = Array.from({ length: 4 }, (_, index) => ({
        ...structuredClone(SAMPLE_MEETINGS[0]),
        id: `meeting-${index}`,
        title: `Meeting ${index}`,
        startedAt: `2026-03-${12 - index}T15:00:00.000Z`,
      }));
      const storage = createMockStorage({
        meetings: Object.fromEntries(meetings.map((meeting) => [meeting.id, meeting])),
      });
      const doc = createMockDoc();
      const controller = await initViewer({ doc, storageArea: storage });
      const meetingButton = (index) =>
        findElements(
          doc.body,
          (node) => node.classList?.contains('meeting-item'),
        )[index];

      await meetingButton(0).dispatch('click', { ctrlKey: true });
      assert.deepEqual(controller.getState().checkedIds, []);
      await meetingButton(3).dispatch('click', { shiftKey: true });
      assert.deepEqual(controller.getState().checkedIds, ['meeting-3']);
      assert.equal(doc.getElementById('meeting-title').textContent, 'Meeting 3');

      await meetingButton(1).dispatch('click');
      assert.deepEqual(controller.getState().checkedIds, ['meeting-1']);
      assert.equal(doc.getElementById('meeting-title').textContent, 'Meeting 1');

      await meetingButton(3).dispatch('click', { ctrlKey: true });
      assert.deepEqual(
        new Set(controller.getState().checkedIds),
        new Set(['meeting-1', 'meeting-3']),
      );
      assert.equal(doc.getElementById('meeting-title').textContent, 'Meeting 1');

      await meetingButton(2).dispatch('click', { shiftKey: true });
      assert.deepEqual(
        new Set(controller.getState().checkedIds),
        new Set(['meeting-1', 'meeting-2', 'meeting-3']),
      );
      assert.equal(doc.getElementById('meeting-title').textContent, 'Meeting 1');

      await meetingButton(1).dispatch('click', { ctrlKey: true });
      assert.deepEqual(
        new Set(controller.getState().checkedIds),
        new Set(['meeting-2', 'meeting-3']),
      );

      controller.destroy();
    });

    it('keeps scope separate from visible batch selection and guards edit search controls', async () => {
      const m1 = structuredClone(SAMPLE_MEETINGS[0]);
      const m2 = structuredClone(SAMPLE_MEETINGS[1]);
      m2.entries[0].text = 'Release review feedback is ready.';
      const doc = createMockDoc();
      const downloads = [];
      const controller = await initViewer({
        doc,
        storageArea: createMockStorage({ meetings: { [m1.id]: m1, [m2.id]: m2 } }),
        downloadFile: (filename, content) => downloads.push({ filename, content }),
      });

      const search = doc.getElementById('search-input');
      search.value = 'release';
      await search.dispatch('input');
      let meetingButtons = findElements(
        doc.body,
        (node) => node.classList?.contains('meeting-item'),
      );
      assert.equal(meetingButtons.length, 2);
      await meetingButtons[0].dispatch('click');
      assert.equal(controller.getState().scopedMeetingIds.length, 1);
      assert.equal(meetingButtons[0].getAttribute('aria-pressed'), 'true');

      const checkboxForM1 = findElements(
        doc.body,
        (node) =>
          node.classList?.contains('meeting-checkbox') &&
          node.parentNode?.children?.[1]?.dataset?.meetingId === m1.id,
      )[0];
      const checkboxForM2 = findElements(
        doc.body,
        (node) =>
          node.classList?.contains('meeting-checkbox') &&
          node.parentNode?.children?.[1]?.dataset?.meetingId === m2.id,
      )[0];
      checkboxForM1.checked = true;
      await checkboxForM1.dispatch('change');
      checkboxForM2.checked = true;
      await checkboxForM2.dispatch('change');
      assert.deepEqual(new Set(controller.getState().checkedIds), new Set([m1.id, m2.id]));

      search.value = 'staging';
      await search.dispatch('input');
      assert.deepEqual(controller.getState().checkedIds.sort(), [m1.id, m2.id].sort());
      assert.equal(doc.getElementById('selected-count').textContent, '1 selected');
      await doc.getElementById('download-selected-btn').dispatch('click');
      assert.equal(downloads.length, 1);
      assert.equal(downloads[0].filename, formatMeetingFilename(m1));

      const resultTurn = findElements(
        doc.body,
        (node) => node.classList?.contains('search-result-turn'),
      )[0];
      await resultTurn.dispatch('click');
      await doc.getElementById('edit-yaml-btn').dispatch('click');
      assert.equal(search.disabled, true);
      assert.equal(doc.getElementById('search-clear-btn').disabled, true);
      await doc.dispatch('keydown', { key: 'Escape', target: search });
      assert.equal(controller.getState().query, 'staging');
      controller.destroy();
    });

    it('renders grouped safe highlights and jumps to the current transcript turn', async () => {
      const meeting = structuredClone(SAMPLE_MEETINGS[0]);
      meeting.title = '<script>Weekly release</script>';
      const doc = createMockDoc();
      const controller = await initViewer({
        doc,
        storageArea: createMockStorage({ meetings: { [meeting.id]: meeting } }),
      });

      const search = doc.getElementById('search-input');
      search.value = 'script deployment';
      await search.dispatch('input');

      const title = findElements(
        doc.body,
        (node) => node.classList?.contains('search-result-title'),
      )[0];
      assert.equal(title.textContent, meeting.title);
      assert.equal(title.children[0].tagName, 'MARK');
      assert.equal(title.children.length, 2);

      const turn = findElements(
        doc.body,
        (node) => node.classList?.contains('search-result-turn'),
      )[0];
      assert.equal(turn.tagName, 'BUTTON');
      assert.equal(turn.dataset.meetingId, meeting.id);
      assert.ok(turn.dataset.turnId);
      await turn.dispatch('click');

      assert.equal(doc.getElementById('search-results-container'), null);
      assert.equal(search.value, 'script deployment');
      const focused = findElements(
        doc.body,
        (node) => node.classList?.contains('transcript-jump-focus'),
      );
      assert.equal(focused.length, 1);
      assert.equal(focused[0].dataset.turnId, turn.dataset.turnId);
      assert.deepEqual(focused[0].scrollIntoViewOptions, { block: 'center' });
      assert.equal(
        findElements(doc.body, (node) => node.classList?.contains('search-result-highlight')).length >
          0,
        true,
      );
      controller.destroy();
    });

    it('supports search shortcuts, live result anchoring, and scroll-to-latest', async () => {
      const m1 = structuredClone(SAMPLE_MEETINGS[0]);
      const m2 = structuredClone(SAMPLE_MEETINGS[1]);
      const storage = createMockStorage({ meetings: { [m1.id]: m1 } });
      const doc = createMockDoc();
      const controller = await initViewer({
        doc,
        storageArea: storage,
        storageOnChanged: storage.onChanged,
      });

      await doc.dispatch('keydown', { key: '/', target: doc.body });
      const search = doc.getElementById('search-input');
      assert.equal(doc.activeElement, search);

      search.value = 'release';
      await search.dispatch('input');
      const results = doc.getElementById('search-results-container');
      results.scrollTop = 96;
      await storage.set({ meetings: { [m1.id]: m1, [m2.id]: m2 } });
      await new Promise((resolve) => setTimeout(resolve, 10));
      assert.equal(results.scrollTop, 96);
      assert.match(
        doc.getElementById('search-results-live').textContent,
        /1 match across 1 meeting/,
      );

      await doc.dispatch('keydown', { key: 'Escape', target: doc.body });
      assert.equal(controller.getState().query, '');
      const transcript = doc.getElementById('transcript-scroll-container');
      transcript.scrollTop = 100;
      transcript.scrollHeight = 900;
      transcript.clientHeight = 640;
      await transcript.dispatch('scroll');
      const latest = doc.getElementById('scroll-to-latest-btn');
      assert.equal(latest.hidden, false);
      await latest.dispatch('click');
      assert.equal(transcript.scrollTop, transcript.scrollHeight);
      assert.equal(latest.hidden, true);
      controller.destroy();
    });

    it('optionally registers read-only WebMCP tools and cleans them up on destroy', async () => {
      const registered = [];
      const signals = [];
      let aborted = false;
      const modelContext = {
        async registerTool(definition, options) {
          registered.push(definition);
          signals.push(options.signal);
          options.signal.addEventListener('abort', () => {
            aborted = true;
          });
        },
      };
      const controller = await initViewer({
        doc: createMockDoc(),
        storageArea: createMockStorage(),
        modelContext,
      });

      assert.deepEqual(
        registered.map((tool) => tool.name),
        [
          'list_transcripts',
          'search_transcripts',
          'get_meeting_context',
          'get_transcript_outline',
          'get_transcript_context',
          'get_turn_range',
          'watch_transcript',
        ],
      );
      assert.equal(registered.every((tool) => tool.annotations.readOnlyHint), true);
      controller.destroy();
      assert.equal(aborted, true);
      assert.equal(signals.every((signal) => signal.aborted), true);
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

    it('syncs live storage.onChanged updates, preserves keyed nodes, and follows bottom only within 24px', async () => {
      const m1 = structuredClone(SAMPLE_MEETINGS[0]);
      const m2 = structuredClone(SAMPLE_MEETINGS[1]);
      const storage = createMockStorage({ meetings: { [m1.id]: m1 } });
      const doc = createMockDoc();
      const controller = await initViewer({
        doc,
        storageArea: storage,
        storageOnChanged: storage.onChanged,
      });

      const listEl = doc.getElementById('meeting-list');
      const firstRow = listEl.children[0];
      const container = doc.getElementById('transcript-scroll-container');
      container.scrollTop = 100;
      container.scrollHeight = 800;
      container.clientHeight = 640;

      await storage.set({ meetings: { [m1.id]: m1, [m2.id]: m2 } });
      await new Promise((resolve) => setTimeout(resolve, 10));

      assert.equal(listEl.children.length, 2);
      // m2 is newer so it renders first; keyed reconciliation reuses m1's <li> row.
      assert.equal(listEl.children[1], firstRow);
      assert.equal(container.scrollTop, 100);

      // Move within 24px of bottom and verify live update auto-follows.
      container.scrollTop = 140;
      container.scrollHeight = 800;
      const updatedM1 = structuredClone(m1);
      updatedM1.entries.push({
        id: 'e7',
        speaker: 'Bob Smith',
        text: 'Live caption update.',
        avatarUrl: null,
        timestamp: '2026-03-10T15:04:00.000Z',
        updatedAt: '2026-03-10T15:04:00.000Z',
      });
      await storage.set({ meetings: { [m1.id]: updatedM1, [m2.id]: m2 } });
      await new Promise((resolve) => setTimeout(resolve, 10));

      assert.equal(container.scrollTop, container.scrollHeight);
      assert.match(doc.getElementById('transcript-preview').textContent, /Live caption update/);
      controller.destroy();
    });

    it('switches meetings from sidebar, deletes meetings, clears all, and unmounts cleanly on destroy', async () => {
      const m1 = structuredClone(SAMPLE_MEETINGS[0]);
      const m2 = structuredClone(SAMPLE_MEETINGS[1]);
      const storage = createMockStorage({ meetings: { [m1.id]: m1, [m2.id]: m2 } });
      const doc = createMockDoc();
      const controller = await initViewer({
        doc,
        storageArea: storage,
        storageOnChanged: storage.onChanged,
        confirmFn: () => true,
      });

      const listEl = doc.getElementById('meeting-list');
      // Sorted newest-first: m2 (Design Crit) is index 0, m1 (Weekly Engineering Sync) is index 1.
      assert.equal(doc.getElementById('meeting-title').textContent, 'Design Crit');

      await doc.getElementById('edit-yaml-btn').dispatch('click');
      assert.equal(doc.getElementById('yaml-editor-panel').hidden, false);

      // Click second meeting button in sidebar; should leave edit mode and select m1.
      const secondMeetingBtn = listEl.children[1].children[0].children[1];
      await secondMeetingBtn.dispatch('click');
      assert.equal(doc.getElementById('yaml-editor-panel').hidden, true);
      assert.equal(doc.getElementById('meeting-title').textContent, 'Weekly Engineering Sync');
      assert.equal(secondMeetingBtn.classList.contains('is-selected'), true);

      // Delete single meeting via menu item.
      await doc.getElementById('delete-meeting-btn').dispatch('click');
      assert.equal(controller.getState().meetings.length, 1);
      assert.equal(doc.getElementById('meeting-title').textContent, 'Design Crit');

      assert.equal(doc.getElementById('clear-all-btn'), null);

      // Delete the remaining meeting through select-all and delete.
      const selectAll = doc.getElementById('select-all-checkbox');
      selectAll.checked = true;
      await selectAll.dispatch('change');
      await doc.getElementById('delete-selected-btn').dispatch('click');
      assert.equal(controller.getState().meetings.length, 0);
      assert.equal(doc.getElementById('meeting-title').textContent, 'No transcripts saved');
      assert.equal(doc.getElementById('transcript-preview').textContent, 'No transcripts captured yet.');

      controller.destroy();
      assert.equal(doc.getElementById('app').childNodes.length, 0);
      assert.equal(doc.getElementById('meeting-list'), null);
    });
  });
});
