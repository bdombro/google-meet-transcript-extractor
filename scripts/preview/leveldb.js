/**
 * @fileoverview Zero-dependency read-only LevelDB reader for Chromium/Brave
 * `Local Extension Settings` directories.
 *
 * Reads `CURRENT`, `MANIFEST-*`, `.ldb`/`.sst` SSTables (none, Snappy, Zstd),
 * and active `.log` WAL WriteBatches without opening or modifying `LOCK`.
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const LOG_BLOCK_SIZE = 32768;
const LOG_HEADER_SIZE = 7;
const SST_FOOTER_SIZE = 48;
const SST_MAGIC = 0xdb4775248b80fb57n;

/**
 * Reads an unsigned varint (up to 64-bit) from `buf` at `offset`.
 *
 * @param {Buffer} buf
 * @param {number} offset
 * @returns {{ value: bigint, nextOffset: number }}
 */
function readVarint64(buf, offset) {
  let result = 0n;
  let shift = 0n;
  let pos = offset;

  while (pos < buf.length && shift <= 63n) {
    const byte = buf[pos];
    pos += 1;
    result |= BigInt(byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) {
      return { value: result, nextOffset: pos };
    }
    shift += 7n;
  }
  throw new Error('Malformed varint64 in LevelDB data');
}

/**
 * Reads an unsigned 32-bit varint from `buf` at `offset`.
 *
 * @param {Buffer} buf
 * @param {number} offset
 * @returns {{ value: number, nextOffset: number }}
 */
function readVarint32(buf, offset) {
  const { value, nextOffset } = readVarint64(buf, offset);
  return { value: Number(value), nextOffset };
}

/**
 * Reads a length-prefixed byte slice from `buf` at `offset`.
 *
 * @param {Buffer} buf
 * @param {number} offset
 * @returns {{ slice: Buffer, nextOffset: number }}
 */
function readLengthPrefixedSlice(buf, offset) {
  const { value: length, nextOffset } = readVarint32(buf, offset);
  const end = nextOffset + length;
  if (end > buf.length) {
    throw new Error('Truncated slice in LevelDB data');
  }
  return {
    slice: buf.subarray(nextOffset, end),
    nextOffset: end,
  };
}

/**
 * Decompresses a Snappy-compressed block.
 *
 * @param {Buffer} src
 * @returns {Buffer}
 */
export function snappyUncompress(src) {
  const { value: uncompressedLength, nextOffset } = readVarint32(src, 0);
  const out = Buffer.allocUnsafe(uncompressedLength);
  let pos = nextOffset;
  let outPos = 0;

  while (pos < src.length) {
    const tag = src[pos];
    pos += 1;
    const tagType = tag & 0x03;

    if (tagType === 0) {
      const lenCode = tag >> 2;
      let length;
      if (lenCode < 60) {
        length = lenCode + 1;
      } else {
        const extraBytes = lenCode - 59;
        if (pos + extraBytes > src.length) {
          throw new Error('Truncated Snappy literal length');
        }
        let val = 0;
        for (let i = 0; i < extraBytes; i += 1) {
          val |= src[pos + i] << (8 * i);
        }
        pos += extraBytes;
        length = val + 1;
      }
      if (pos + length > src.length || outPos + length > out.length) {
        throw new Error('Snappy literal out of bounds');
      }
      src.copy(out, outPos, pos, pos + length);
      pos += length;
      outPos += length;
      continue;
    }

    let length;
    let copyOffset;
    if (tagType === 1) {
      if (pos >= src.length) {
        throw new Error('Truncated Snappy copy-1');
      }
      length = ((tag >> 2) & 0x07) + 4;
      copyOffset = ((tag & 0xe0) << 3) | src[pos];
      pos += 1;
    } else if (tagType === 2) {
      if (pos + 2 > src.length) {
        throw new Error('Truncated Snappy copy-2');
      }
      length = (tag >> 2) + 1;
      copyOffset = src.readUInt16LE(pos);
      pos += 2;
    } else {
      if (pos + 4 > src.length) {
        throw new Error('Truncated Snappy copy-4');
      }
      length = (tag >> 2) + 1;
      copyOffset = src.readUInt32LE(pos);
      pos += 4;
    }

    if (copyOffset <= 0 || copyOffset > outPos || outPos + length > out.length) {
      throw new Error('Snappy copy offset out of bounds');
    }

    for (let i = 0; i < length; i += 1) {
      out[outPos + i] = out[outPos - copyOffset + i];
    }
    outPos += length;
  }

  return outPos === out.length ? out : out.subarray(0, outPos);
}

/**
 * Reads logical records from a LevelDB `.log` or `MANIFEST-*` file.
 *
 * @param {Buffer} buf
 * @returns {Buffer[]}
 */
export function readLogRecords(buf) {
  /** @type {Buffer[]} */
  const records = [];
  /** @type {Buffer[]} */
  let fragments = [];
  let blockStart = 0;

  while (blockStart < buf.length) {
    const blockEnd = Math.min(blockStart + LOG_BLOCK_SIZE, buf.length);
    let pos = blockStart;

    while (pos + LOG_HEADER_SIZE <= blockEnd) {
      const length = buf.readUInt16LE(pos + 4);
      const type = buf[pos + 6];
      const payloadStart = pos + LOG_HEADER_SIZE;
      const payloadEnd = payloadStart + length;

      if (type === 0 || payloadEnd > blockEnd) {
        break;
      }

      const payload = buf.subarray(payloadStart, payloadEnd);
      pos = payloadEnd;

      if (type === 1) {
        fragments = [];
        records.push(payload);
      } else if (type === 2) {
        fragments = [payload];
      } else if (type === 3) {
        if (fragments.length > 0) {
          fragments.push(payload);
        }
      } else if (type === 4) {
        if (fragments.length > 0) {
          fragments.push(payload);
          records.push(Buffer.concat(fragments));
          fragments = [];
        }
      }
    }

    blockStart += LOG_BLOCK_SIZE;
  }

  return records;
}

/**
 * Parses a LevelDB `MANIFEST-*` buffer to recover active SSTables and WAL numbers.
 *
 * @param {Buffer} buf
 * @returns {{ liveFiles: Set<number>, logNumber: number, prevLogNumber: number }}
 */
export function parseManifest(buf) {
  const liveFiles = new Set();
  let logNumber = 0;
  let prevLogNumber = 0;

  for (const record of readLogRecords(buf)) {
    let pos = 0;
    while (pos < record.length) {
      const tagRes = readVarint32(record, pos);
      const tag = tagRes.value;
      pos = tagRes.nextOffset;

      if (tag === 1) {
        pos = readLengthPrefixedSlice(record, pos).nextOffset;
      } else if (tag === 2) {
        const res = readVarint64(record, pos);
        logNumber = Number(res.value);
        pos = res.nextOffset;
      } else if (tag === 3 || tag === 4) {
        pos = readVarint64(record, pos).nextOffset;
      } else if (tag === 5) {
        pos = readVarint32(record, pos).nextOffset;
        pos = readLengthPrefixedSlice(record, pos).nextOffset;
      } else if (tag === 6) {
        pos = readVarint32(record, pos).nextOffset;
        const fileRes = readVarint64(record, pos);
        liveFiles.delete(Number(fileRes.value));
        pos = fileRes.nextOffset;
      } else if (tag === 7) {
        pos = readVarint32(record, pos).nextOffset;
        const fileRes = readVarint64(record, pos);
        pos = fileRes.nextOffset;
        pos = readVarint64(record, pos).nextOffset;
        pos = readLengthPrefixedSlice(record, pos).nextOffset;
        pos = readLengthPrefixedSlice(record, pos).nextOffset;
        liveFiles.add(Number(fileRes.value));
      } else if (tag === 9) {
        const res = readVarint64(record, pos);
        prevLogNumber = Number(res.value);
        pos = res.nextOffset;
      } else {
        break;
      }
    }
  }

  return { liveFiles, logNumber, prevLogNumber };
}

/**
 * Reads and decompresses a LevelDB SSTable block at `(offset, size)`.
 *
 * @param {Buffer} buf
 * @param {number} offset
 * @param {number} size
 * @returns {Buffer}
 */
function readSstBlock(buf, offset, size) {
  const end = offset + size;
  if (end + 5 > buf.length) {
    throw new Error('Truncated SSTable block');
  }
  const payload = buf.subarray(offset, end);
  const compressionType = buf[end];

  if (compressionType === 0) {
    return payload;
  }
  if (compressionType === 1) {
    return snappyUncompress(payload);
  }
  if (compressionType === 2 && typeof zlib.zstdDecompressSync === 'function') {
    return zlib.zstdDecompressSync(payload);
  }
  throw new Error(`Unsupported LevelDB block compression type: ${compressionType}`);
}

/**
 * Decodes entries from an uncompressed LevelDB SSTable block.
 *
 * @param {Buffer} block
 * @returns {Array<{ key: Buffer, value: Buffer }>}
 */
function decodeSstBlockEntries(block) {
  if (block.length < 4) {
    return [];
  }
  const numRestarts = block.readUInt32LE(block.length - 4);
  const restartsOffset = block.length - 4 - numRestarts * 4;
  if (restartsOffset < 0) {
    throw new Error('Invalid SSTable restart offset');
  }

  /** @type {Array<{ key: Buffer, value: Buffer }>} */
  const entries = [];
  let prevKey = Buffer.alloc(0);
  let pos = 0;

  while (pos < restartsOffset) {
    const sharedRes = readVarint32(block, pos);
    const nonSharedRes = readVarint32(block, sharedRes.nextOffset);
    const valueLenRes = readVarint32(block, nonSharedRes.nextOffset);
    pos = valueLenRes.nextOffset;

    const nonShared = nonSharedRes.value;
    const valueLen = valueLenRes.value;
    const keyDelta = block.subarray(pos, pos + nonShared);
    pos += nonShared;
    const value = block.subarray(pos, pos + valueLen);
    pos += valueLen;

    const fullKey = Buffer.concat([prevKey.subarray(0, sharedRes.value), keyDelta]);
    prevKey = fullKey;
    entries.push({ key: fullKey, value });
  }

  return entries;
}

/**
 * Parses a LevelDB `.ldb` / `.sst` file into sequenced internal key records.
 *
 * @param {Buffer} buf
 * @returns {Array<{ key: Buffer, seq: bigint, valueType: number, value: Buffer }>}
 */
export function parseSst(buf) {
  if (buf.length < SST_FOOTER_SIZE) {
    return [];
  }
  const footer = buf.subarray(buf.length - SST_FOOTER_SIZE);
  const magic = footer.readBigUInt64LE(40);
  if (magic !== SST_MAGIC) {
    throw new Error('Invalid LevelDB SSTable magic');
  }

  const metaOffset = readVarint64(footer, 0);
  const metaSize = readVarint64(footer, metaOffset.nextOffset);
  const indexOffset = readVarint64(footer, metaSize.nextOffset);
  const indexSize = readVarint64(footer, indexOffset.nextOffset);

  const indexBlock = readSstBlock(
    buf,
    Number(indexOffset.value),
    Number(indexSize.value),
  );
  const indexEntries = decodeSstBlockEntries(indexBlock);

  /** @type {Array<{ key: Buffer, seq: bigint, valueType: number, value: Buffer }>} */
  const records = [];

  for (const indexEntry of indexEntries) {
    const blockOffset = readVarint64(indexEntry.value, 0);
    const blockSize = readVarint64(indexEntry.value, blockOffset.nextOffset);
    const dataBlock = readSstBlock(
      buf,
      Number(blockOffset.value),
      Number(blockSize.value),
    );
    for (const entry of decodeSstBlockEntries(dataBlock)) {
      if (entry.key.length < 8) {
        continue;
      }
      const userKey = entry.key.subarray(0, entry.key.length - 8);
      const tag = entry.key.readBigUInt64LE(entry.key.length - 8);
      records.push({
        key: userKey,
        seq: tag >> 8n,
        valueType: Number(tag & 0xffn),
        value: entry.value,
      });
    }
  }

  return records;
}

/**
 * Parses a LevelDB `.log` file into sequenced WriteBatch operations.
 *
 * @param {Buffer} buf
 * @returns {Array<{ key: Buffer, seq: bigint, valueType: number, value: Buffer }>}
 */
export function parseWriteLog(buf) {
  /** @type {Array<{ key: Buffer, seq: bigint, valueType: number, value: Buffer }>} */
  const records = [];

  for (const batch of readLogRecords(buf)) {
    if (batch.length < 12) {
      continue;
    }
    let seq = batch.readBigUInt64LE(0);
    const count = batch.readUInt32LE(8);
    let pos = 12;

    for (let i = 0; i < count && pos < batch.length; i += 1) {
      const valueType = batch[pos];
      pos += 1;
      try {
        const keyRes = readLengthPrefixedSlice(batch, pos);
        pos = keyRes.nextOffset;
        let value = Buffer.alloc(0);
        if (valueType === 1) {
          const valRes = readLengthPrefixedSlice(batch, pos);
          pos = valRes.nextOffset;
          value = valRes.slice;
        }
        records.push({
          key: keyRes.slice,
          seq,
          valueType,
          value,
        });
        seq += 1n;
      } catch {
        break;
      }
    }
  }

  return records;
}

/**
 * Reads all JSON-encoded `chrome.storage.local` entries from a LevelDB directory.
 *
 * @param {string} dbDir - Path to `Local Extension Settings/<extension-id>`.
 * @returns {Record<string, unknown>} Key/value storage map.
 */
export function readChromeExtensionLevelDb(dbDir) {
  const entries = fs.readdirSync(dbDir, { withFileTypes: true });
  const filenames = new Set(entries.filter((e) => e.isFile()).map((e) => e.name));

  /** @type {Set<number> | null} */
  let liveFileNumbers = null;
  let minLogNumber = 0;
  let prevLogNumber = 0;

  if (filenames.has('CURRENT')) {
    const manifestName = fs.readFileSync(path.join(dbDir, 'CURRENT'), 'utf8').trim();
    if (manifestName && filenames.has(manifestName)) {
      const manifest = parseManifest(fs.readFileSync(path.join(dbDir, manifestName)));
      liveFileNumbers = manifest.liveFiles;
      minLogNumber = manifest.logNumber;
      prevLogNumber = manifest.prevLogNumber;
    }
  }

  /** @type {Array<{ key: Buffer, seq: bigint, valueType: number, value: Buffer }>} */
  const allRecords = [];

  for (const name of filenames) {
    const sstMatch = name.match(/^(\d+)\.(ldb|sst)$/);
    if (sstMatch) {
      const fileNum = Number(sstMatch[1]);
      if (liveFileNumbers && !liveFileNumbers.has(fileNum)) {
        continue;
      }
      const sstBuf = fs.readFileSync(path.join(dbDir, name));
      allRecords.push(...parseSst(sstBuf));
      continue;
    }

    const logMatch = name.match(/^(\d+)\.log$/);
    if (logMatch) {
      const fileNum = Number(logMatch[1]);
      if (liveFileNumbers && fileNum < minLogNumber && fileNum !== prevLogNumber) {
        continue;
      }
      const logBuf = fs.readFileSync(path.join(dbDir, name));
      allRecords.push(...parseWriteLog(logBuf));
    }
  }

  /** @type {Map<string, { seq: bigint, valueType: number, value: Buffer }>} */
  const latestByKey = new Map();
  for (const rec of allRecords) {
    const keyStr = rec.key.toString('utf8');
    const prev = latestByKey.get(keyStr);
    if (!prev || rec.seq >= prev.seq) {
      latestByKey.set(keyStr, rec);
    }
  }

  /** @type {Record<string, unknown>} */
  const result = {};
  for (const [key, rec] of latestByKey.entries()) {
    if (rec.valueType !== 1) {
      continue;
    }
    const raw = rec.value.toString('utf8');
    try {
      result[key] = JSON.parse(raw);
    } catch {
      result[key] = raw;
    }
  }

  return result;
}
