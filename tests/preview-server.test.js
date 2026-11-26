/**
 * @fileoverview Unit and integration tests for the local preview server,
 * `.env` / Brave & Chrome config resolution, and read-only LevelDB reader.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';

import {
  computeUnpackedExtensionId,
  parseEnvFile,
  resolveBrowserUserDataDir,
  resolvePreviewConfig,
} from '../scripts/preview/browser-storage.js';
import {
  readChromeExtensionLevelDb,
  snappyUncompress,
} from '../scripts/preview/leveldb.js';
import { startPreviewServer } from '../scripts/preview/server.js';

const SST_MAGIC = 0xdb4775248b80fb57n;

/**
 * Encodes an unsigned BigInt or number as a LevelDB varint.
 *
 * @param {number | bigint} value
 * @returns {Buffer}
 */
function encodeVarint(value) {
  let v = BigInt(value);
  /** @type {number[]} */
  const bytes = [];
  while (v >= 0x80n) {
    bytes.push(Number((v & 0x7fn) | 0x80n));
    v >>= 7n;
  }
  bytes.push(Number(v));
  return Buffer.from(bytes);
}

/**
 * Encodes a length-prefixed slice for LevelDB records.
 *
 * @param {Buffer | string} input
 * @returns {Buffer}
 */
function encodeSlice(input) {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return Buffer.concat([encodeVarint(buf.length), buf]);
}

/**
 * Wraps a payload as a single Snappy literal block (test helper for Snappy block decoding).
 *
 * @param {Buffer} raw
 * @returns {Buffer}
 */
function encodeSnappyLiteralBlock(raw) {
  const header = encodeVarint(raw.length);
  if (raw.length === 0) {
    return header;
  }
  const lenMinus1 = raw.length - 1;
  let tagBuf;
  if (lenMinus1 < 60) {
    tagBuf = Buffer.from([lenMinus1 << 2]);
  } else if (lenMinus1 <= 0xff) {
    tagBuf = Buffer.from([60 << 2, lenMinus1]);
  } else {
    tagBuf = Buffer.alloc(3);
    tagBuf[0] = 61 << 2;
    tagBuf.writeUInt16LE(lenMinus1, 1);
  }
  return Buffer.concat([header, tagBuf, raw]);
}

/**
 * Builds a LevelDB log record (`kFullType = 1`).
 *
 * @param {Buffer} payload
 * @returns {Buffer}
 */
function encodeLogRecord(payload) {
  const header = Buffer.alloc(7);
  header.writeUInt32LE(0, 0);
  header.writeUInt16LE(payload.length, 4);
  header[6] = 1;
  return Buffer.concat([header, payload]);
}

/**
 * Builds an uncompressed LevelDB block from sorted `(key, value)` pairs.
 *
 * @param {Array<{ key: Buffer, value: Buffer }>} entries
 * @returns {Buffer}
 */
function encodeSstBlock(entries) {
  /** @type {Buffer[]} */
  const parts = [];
  for (const entry of entries) {
    parts.push(encodeVarint(0));
    parts.push(encodeVarint(entry.key.length));
    parts.push(encodeVarint(entry.value.length));
    parts.push(entry.key);
    parts.push(entry.value);
  }
  const trailer = Buffer.alloc(8);
  trailer.writeUInt32LE(0, 0);
  trailer.writeUInt32LE(1, 4);
  parts.push(trailer);
  return Buffer.concat(parts);
}

/**
 * Builds an internal LevelDB key (`userKey + uint64(seq << 8 | valueType)`).
 *
 * @param {string} userKey
 * @param {bigint} seq
 * @param {number} valueType
 * @returns {Buffer}
 */
function encodeInternalKey(userKey, seq, valueType) {
  const keyBuf = Buffer.from(userKey, 'utf8');
  const trailer = Buffer.alloc(8);
  trailer.writeBigUInt64LE((seq << 8n) | BigInt(valueType), 0);
  return Buffer.concat([keyBuf, trailer]);
}

/**
 * Builds a complete LevelDB `.ldb` SSTable buffer with a Snappy-compressed data block.
 *
 * @param {Array<{ userKey: string, seq: bigint, valueType: number, value: string }>} records
 * @returns {Buffer}
 */
function buildSyntheticSst(records) {
  const dataRaw = encodeSstBlock(
    records.map((r) => ({
      key: encodeInternalKey(r.userKey, r.seq, r.valueType),
      value: Buffer.from(r.value, 'utf8'),
    })),
  );
  const dataCompressed = encodeSnappyLiteralBlock(dataRaw);
  const dataTrailer = Buffer.from([1, 0, 0, 0, 0]);
  const dataOffset = 0;
  const dataSize = dataCompressed.length;

  const lastKey = encodeInternalKey(
    records[records.length - 1].userKey,
    records[records.length - 1].seq,
    records[records.length - 1].valueType,
  );
  const dataHandle = Buffer.concat([encodeVarint(dataOffset), encodeVarint(dataSize)]);
  const indexRaw = encodeSstBlock([{ key: lastKey, value: dataHandle }]);
  const indexTrailer = Buffer.from([0, 0, 0, 0, 0]);
  const indexOffset = dataSize + dataTrailer.length;
  const indexSize = indexRaw.length;

  const handles = Buffer.concat([
    encodeVarint(0),
    encodeVarint(0),
    encodeVarint(indexOffset),
    encodeVarint(indexSize),
  ]);
  const footer = Buffer.alloc(48);
  handles.copy(footer, 0);
  footer.writeBigUInt64LE(SST_MAGIC, 40);

  return Buffer.concat([dataCompressed, dataTrailer, indexRaw, indexTrailer, footer]);
}

/**
 * Builds a LevelDB `WriteBatch` log file buffer.
 *
 * @param {bigint} startSeq
 * @param {Array<{ userKey: string, valueType: number, value?: string }>} ops
 * @returns {Buffer}
 */
function buildSyntheticWriteLog(startSeq, ops) {
  const header = Buffer.alloc(12);
  header.writeBigUInt64LE(startSeq, 0);
  header.writeUInt32LE(ops.length, 8);
  /** @type {Buffer[]} */
  const parts = [header];
  for (const op of ops) {
    parts.push(Buffer.from([op.valueType]));
    parts.push(encodeSlice(op.userKey));
    if (op.valueType === 1) {
      parts.push(encodeSlice(op.value ?? ''));
    }
  }
  return encodeLogRecord(Buffer.concat(parts));
}

/**
 * Builds a LevelDB `MANIFEST` record referencing live SSTables and minimum log number.
 *
 * @param {{ liveFiles: number[], deletedFiles?: number[], logNumber: number }} info
 * @returns {Buffer}
 */
function buildSyntheticManifest(info) {
  /** @type {Buffer[]} */
  const parts = [Buffer.from([2]), encodeVarint(info.logNumber)];
  for (const fileNum of info.deletedFiles ?? []) {
    parts.push(Buffer.from([6]), encodeVarint(0), encodeVarint(fileNum));
  }
  for (const fileNum of info.liveFiles) {
    parts.push(
      Buffer.from([7]),
      encodeVarint(0),
      encodeVarint(fileNum),
      encodeVarint(128),
      encodeSlice('a'),
      encodeSlice('z'),
    );
  }
  return encodeLogRecord(Buffer.concat(parts));
}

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

describe('preview server & browser storage', () => {
  it('parses .env files and defaults to demo mode when browser config is unset', () => {
    const parsed = parseEnvFile(`
      # comment
      PREVIEW_BROWSER="brave"
      export PREVIEW_PROFILE='Profile 1'
      PREVIEW_PORT=4900 # trailing comment
      PREVIEW_OPEN=false
    `);

    assert.deepEqual(parsed, {
      PREVIEW_BROWSER: 'brave',
      PREVIEW_PROFILE: 'Profile 1',
      PREVIEW_PORT: '4900',
      PREVIEW_OPEN: 'false',
    });

    const repoRoot = makeTempDir('gmte-repo-');
    const demoConfig = resolvePreviewConfig({}, { repoRoot });
    assert.equal(demoConfig.mode, 'demo');
    assert.equal(demoConfig.storagePath, null);
    assert.equal(demoConfig.port, 4173);
    assert.equal(demoConfig.shouldOpen, true);
  });

  it('resolves flexible Brave and Chrome paths and discovers extension ID from Preferences', () => {
    const homeDir = makeTempDir('gmte-home-');
    const repoRoot = makeTempDir('gmte-ext-');
    const braveUserData = resolveBrowserUserDataDir('brave', {
      platform: 'darwin',
      homeDir,
    });
    const chromeUserData = resolveBrowserUserDataDir('chrome', {
      platform: 'linux',
      homeDir,
    });

    assert.equal(
      braveUserData,
      path.join(homeDir, 'Library', 'Application Support', 'BraveSoftware', 'Brave-Browser'),
    );
    assert.equal(chromeUserData, path.join(homeDir, '.config', 'google-chrome'));

    const profileDir = path.join(braveUserData, 'Profile 2');
    fs.mkdirSync(profileDir, { recursive: true });
    fs.writeFileSync(
      path.join(profileDir, 'Preferences'),
      JSON.stringify({
        extensions: {
          settings: {
            aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa: {
              path: repoRoot,
              manifest: { name: 'Google Meet Transcript Extractor' },
            },
          },
        },
      }),
    );

    const cfg = resolvePreviewConfig(
      {
        PREVIEW_BROWSER: 'brave',
        PREVIEW_PROFILE: 'Profile 2',
      },
      { repoRoot, platform: 'darwin', homeDir },
    );
    assert.equal(cfg.mode, 'browser');
    assert.equal(cfg.browser, 'brave');
    assert.equal(cfg.extensionId, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    assert.equal(
      cfg.storagePath,
      path.join(profileDir, 'Local Extension Settings', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'),
    );

    const fallbackId = computeUnpackedExtensionId(repoRoot);
    assert.match(fallbackId, /^[a-p]{32}$/);
  });

  it('reads Snappy SSTables, MANIFEST deletions, and WAL WriteBatches from LevelDB', () => {
    const dbDir = makeTempDir('gmte-ldb-');
    const rawText = Buffer.from('Hello LevelDB Snappy world', 'utf8');
    const uncompressed = snappyUncompress(encodeSnappyLiteralBlock(rawText));
    assert.equal(uncompressed.toString('utf8'), 'Hello LevelDB Snappy world');

    fs.writeFileSync(path.join(dbDir, 'CURRENT'), 'MANIFEST-000001\n');
    fs.writeFileSync(
      path.join(dbDir, 'MANIFEST-000001'),
      buildSyntheticManifest({
        liveFiles: [2],
        deletedFiles: [1],
        logNumber: 3,
      }),
    );
    // Superseded SSTable #1 should be ignored by MANIFEST
    fs.writeFileSync(
      path.join(dbDir, '000001.ldb'),
      buildSyntheticSst([
        { userKey: 'stale', seq: 999n, valueType: 1, value: JSON.stringify(true) },
      ]),
    );
    fs.writeFileSync(
      path.join(dbDir, '000002.ldb'),
      buildSyntheticSst([
        {
          userKey: 'meetings',
          seq: 1n,
          valueType: 1,
          value: JSON.stringify({ m1: { id: 'm1', title: 'Old Title', entries: [] } }),
        },
        {
          userKey: 'removedKey',
          seq: 2n,
          valueType: 1,
          value: JSON.stringify('should-be-deleted'),
        },
      ]),
    );
    fs.writeFileSync(
      path.join(dbDir, '000003.log'),
      buildSyntheticWriteLog(3n, [
        {
          userKey: 'meetings',
          valueType: 1,
          value: JSON.stringify({ m1: { id: 'm1', title: 'Live Title', entries: [] } }),
        },
        {
          userKey: 'settings',
          valueType: 1,
          value: JSON.stringify({ mergeSameSpeaker: false }),
        },
        {
          userKey: 'removedKey',
          valueType: 0,
        },
      ]),
    );

    const parsed = readChromeExtensionLevelDb(dbDir);
    assert.deepEqual(parsed, {
      meetings: { m1: { id: 'm1', title: 'Live Title', entries: [] } },
      settings: { mergeSameSpeaker: false },
    });
  });

  it('serves demo preview HTML with injected chrome shim and streams live LevelDB updates', async () => {
    const serverDemo = await startPreviewServer({
      env: {},
      port: 0,
      open: false,
      logger: { log() {}, warn() {} },
    });

    try {
      const htmlRes = await fetch(serverDemo.url);
      assert.equal(htmlRes.status, 200);
      const html = await htmlRes.text();
      assert.ok(html.includes('<script src="/__preview/chrome-shim.js"></script>'));

      const storageRes = await fetch(new URL('/__preview/storage', serverDemo.url));
      const storageJson = await storageRes.json();
      assert.equal(storageJson.source.mode, 'demo');
      const demoMeeting = Object.values(storageJson.data.meetings)[0];
      assert.equal(demoMeeting.title, 'Product Team Sync');

      const shimRes = await fetch(new URL('/__preview/chrome-shim.js', serverDemo.url));
      const shimText = await shimRes.text();
      assert.ok(shimText.includes("addEventListener('file-changed'"));
    } finally {
      await serverDemo.close();
    }

    const dbDir = makeTempDir('gmte-live-');
    fs.writeFileSync(path.join(dbDir, 'CURRENT'), 'MANIFEST-000001\n');
    fs.writeFileSync(
      path.join(dbDir, 'MANIFEST-000001'),
      buildSyntheticManifest({ liveFiles: [], logNumber: 1 }),
    );
    fs.writeFileSync(
      path.join(dbDir, '000001.log'),
      buildSyntheticWriteLog(1n, [
        {
          userKey: 'meetings',
          valueType: 1,
          value: JSON.stringify({
            live1: { id: 'live1', title: 'Live Sync', entries: [] },
          }),
        },
      ]),
    );

    const serverLive = await startPreviewServer({
      env: { PREVIEW_STORAGE_PATH: dbDir },
      port: 0,
      open: false,
      pollIntervalMs: 50,
      logger: { log() {}, warn() {} },
    });

    try {
      assert.equal(serverLive.source.mode, 'browser');
      const initialRes = await fetch(new URL('/__preview/storage', serverLive.url));
      const initialJson = await initialRes.json();
      assert.equal(initialJson.data.meetings.live1.title, 'Live Sync');

      const sseController = new AbortController();
      const sseRes = await fetch(new URL('/__preview/events', serverLive.url), {
        signal: sseController.signal,
      });
      const reader = sseRes.body.getReader();
      const decoder = new TextDecoder();

      fs.writeFileSync(
        path.join(dbDir, '000001.log'),
        Buffer.concat([
          fs.readFileSync(path.join(dbDir, '000001.log')),
          buildSyntheticWriteLog(2n, [
            {
              userKey: 'meetings',
              valueType: 1,
              value: JSON.stringify({
                live1: { id: 'live1', title: 'Live Sync Updated', entries: [] },
              }),
            },
          ]),
        ]),
      );

      let buffer = '';
      const deadline = Date.now() + 3000;
      while (Date.now() < deadline && !buffer.includes('Live Sync Updated')) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
      }
      sseController.abort();
      assert.ok(buffer.includes('event: storage-changed'));
      assert.ok(buffer.includes('Live Sync Updated'));
    } finally {
      await serverLive.close();
    }
  });
});
