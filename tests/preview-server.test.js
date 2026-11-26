/**
 * @fileoverview Unit and integration tests for the local preview server,
 * unpacked extension ID calculation, demo fallback store, and live-reload shim.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';

import {
  computeUnpackedExtensionId,
  getCandidateExtensionIds,
  startPreviewServer,
} from '../scripts/preview/server.js';

/** @type {string[]} */
const tempDirs = [];

function makeTempDir(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('preview server', () => {
  it('computes deterministic unpacked extension IDs and merges explicit override', () => {
    const repoDir = makeTempDir('gmte-ext-');
    const id = computeUnpackedExtensionId(repoDir);
    assert.match(id, /^[a-p]{32}$/);
    assert.equal(computeUnpackedExtensionId(repoDir), id);

    const candidates = getCandidateExtensionIds(repoDir, 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
    assert.equal(candidates[0], 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
    assert.ok(candidates.includes(id));
  });

  it('serves viewer HTML with injected chrome shim, extension probe, and demo fallback', async () => {
    const preview = await startPreviewServer({
      port: 0,
      open: false,
      logger: { log() {}, warn() {} },
    });

    try {
      const htmlRes = await fetch(preview.url);
      assert.equal(htmlRes.status, 200);
      const html = await htmlRes.text();
      assert.ok(html.includes('<script src="/__preview/chrome-shim.js"></script>'));

      const shimRes = await fetch(new URL('/__preview/chrome-shim.js', preview.url));
      assert.equal(shimRes.status, 200);
      const shimText = await shimRes.text();
      new Function(shimText);
      assert.ok(shimText.includes('PREVIEW_STORAGE_GET'));
      assert.ok(shimText.includes("addEventListener('file-changed'"));
      assert.ok(shimText.includes(preview.candidateExtensionIds[0]));

      const storageRes = await fetch(new URL('/__preview/storage', preview.url));
      assert.equal(storageRes.status, 200);
      const storageJson = await storageRes.json();
      const demoMeeting = Object.values(storageJson.data.meetings)[0];
      assert.equal(demoMeeting.title, 'Product Team Sync');

      const updateRes = await fetch(new URL('/__preview/storage', preview.url), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          set: { settings: { autoEnableCaptions: false, mergeSameSpeaker: false } },
        }),
      });
      assert.equal(updateRes.status, 200);
      const updated = await (await fetch(new URL('/__preview/storage', preview.url))).json();
      assert.equal(updated.data.settings.mergeSameSpeaker, false);
    } finally {
      await preview.close();
    }
  });
});
