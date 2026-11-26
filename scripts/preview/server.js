/**
 * @fileoverview Local HTTP preview server for the Google Meet Transcript Viewer.
 *
 * Serves the extension viewer over localhost, injects a lightweight
 * `chrome.storage.local` + `chrome.runtime` shim, and reads either live
 * Brave/Chrome extension LevelDB storage (configured via `.env`) or synthetic
 * demo data when unconfigured.
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  createDemoStorageData,
  loadPreviewEnv,
  resolvePreviewConfig,
} from './browser-storage.js';
import { readChromeExtensionLevelDb } from './leveldb.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_REPO_ROOT = path.resolve(__dirname, '..', '..');

/** @type {Record<string, string>} */
const MIME_TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.yaml': 'application/yaml; charset=utf-8',
  '.yml': 'application/yaml; charset=utf-8',
};

/**
 * Builds the browser-side `chrome` shim injected only in local preview mode.
 *
 * @param {Record<string, unknown>} manifest
 * @param {{ mode: string, label: string, fallbackReason?: string | null }} sourceInfo
 * @returns {string}
 */
function buildChromeShimScript(manifest, sourceInfo) {
  const serializedManifest = JSON.stringify({
    version: typeof manifest?.version === 'string' ? manifest.version : '0.1.0',
    name: typeof manifest?.name === 'string' ? manifest.name : 'Google Meet Transcript Extractor',
  });
  const serializedSource = JSON.stringify(sourceInfo);

  return `(() => {
  if (globalThis.chrome && globalThis.chrome.storage && globalThis.chrome.storage.local) {
    return;
  }

  const manifest = ${serializedManifest};
  const sourceInfo = ${serializedSource};
  const listeners = new Set();

  async function fetchStore() {
    const res = await fetch('/__preview/storage', { cache: 'no-store' });
    if (!res.ok) {
      throw new Error('Failed to load preview storage (' + res.status + ')');
    }
    const payload = await res.json();
    return payload.data || {};
  }

  function clone(value) {
    return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  }

  const events = new EventSource('/__preview/events');
  events.addEventListener('file-changed', () => {
    globalThis.location?.reload?.();
  });
  events.addEventListener('storage-changed', (event) => {
    try {
      const detail = JSON.parse(event.data);
      const changes = detail && detail.changes ? detail.changes : null;
      if (!changes || Object.keys(changes).length === 0) return;
      for (const listener of listeners) {
        listener(clone(changes), detail.areaName || 'local');
      }
    } catch {
      // Ignore malformed SSE payload.
    }
  });

  globalThis.chrome = {
    runtime: {
      getManifest: () => clone(manifest),
      getURL: (relPath) => '/' + String(relPath || '').replace(/^\\/+/, ''),
    },
    storage: {
      local: {
        async get(keys) {
          const store = await fetchStore();
          if (keys === null || keys === undefined) {
            return clone(store);
          }
          if (typeof keys === 'string') {
            return Object.hasOwn(store, keys) ? { [keys]: clone(store[keys]) } : {};
          }
          if (Array.isArray(keys)) {
            const out = {};
            for (const key of keys) {
              if (Object.hasOwn(store, key)) {
                out[key] = clone(store[key]);
              }
            }
            return out;
          }
          const out = {};
          for (const [key, defaultValue] of Object.entries(keys)) {
            out[key] = Object.hasOwn(store, key) ? clone(store[key]) : clone(defaultValue);
          }
          return out;
        },
        async set(items) {
          const res = await fetch('/__preview/storage', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ set: items }),
          });
          if (!res.ok) {
            throw new Error('Failed to update preview storage (' + res.status + ')');
          }
        },
        async remove(keys) {
          const res = await fetch('/__preview/storage', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ remove: Array.isArray(keys) ? keys : [keys] }),
          });
          if (!res.ok) {
            throw new Error('Failed to remove preview storage keys (' + res.status + ')');
          }
        },
      },
      onChanged: {
        addListener(fn) {
          if (typeof fn === 'function') listeners.add(fn);
        },
        removeListener(fn) {
          listeners.delete(fn);
        },
        hasListener(fn) {
          return listeners.has(fn);
        },
      },
    },
  };

  console.info('[preview] Loaded storage source:', sourceInfo.label, sourceInfo.fallbackReason || '');
})();
`;
}

/**
 * Computes a lightweight directory signature (`name:size:mtimeMs`) for LevelDB files.
 *
 * @param {string} dirPath
 * @returns {string}
 */
function getDirectorySignature(dirPath) {
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const stat = fs.statSync(path.join(dirPath, entry.name));
      return `${entry.name}:${stat.size}:${stat.mtimeMs}`;
    })
    .sort()
    .join('|');
}

/**
 * Computes `chrome.storage.onChanged` diff object between two snapshots.
 *
 * @param {Record<string, unknown>} prev
 * @param {Record<string, unknown>} next
 * @returns {Record<string, { oldValue?: unknown, newValue?: unknown }>}
 */
function diffStorageSnapshots(prev, next) {
  /** @type {Record<string, { oldValue?: unknown, newValue?: unknown }>} */
  const changes = {};
  const keys = new Set([...Object.keys(prev), ...Object.keys(next)]);
  for (const key of keys) {
    const hasPrev = Object.hasOwn(prev, key);
    const hasNext = Object.hasOwn(next, key);
    const prevJson = hasPrev ? JSON.stringify(prev[key]) : undefined;
    const nextJson = hasNext ? JSON.stringify(next[key]) : undefined;
    if (prevJson !== nextJson) {
      /** @type {{ oldValue?: unknown, newValue?: unknown }} */
      const entry = {};
      if (hasPrev) entry.oldValue = prev[key];
      if (hasNext) entry.newValue = next[key];
      changes[key] = entry;
    }
  }
  return changes;
}

/**
 * Opens a URL in the OS default browser without blocking the preview server.
 *
 * @param {string} url
 */
function openUrlInBrowser(url) {
  let command;
  let args;
  if (process.platform === 'darwin') {
    command = 'open';
    args = [url];
  } else if (process.platform === 'win32') {
    command = 'cmd';
    args = ['/c', 'start', '', url];
  } else {
    command = 'xdg-open';
    args = [url];
  }

  try {
    const child = spawn(command, args, { detached: true, stdio: 'ignore' });
    child.on('error', () => {});
    child.unref();
  } catch {
    // Opening the browser is best-effort.
  }
}

/**
 * Reads a JSON request body up to `maxBytes`.
 *
 * @param {http.IncomingMessage} req
 * @param {number} [maxBytes=5242880]
 * @returns {Promise<Record<string, unknown>>}
 */
function readJsonBody(req, maxBytes = 5 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    /** @type {Buffer[]} */
    const chunks = [];
    let total = 0;

    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

/**
 * Starts the local preview HTTP server.
 *
 * @param {{
 *   repoRoot?: string,
 *   env?: Record<string, string | undefined>,
 *   port?: number,
 *   open?: boolean,
 *   pollIntervalMs?: number,
 *   logger?: { log: Function, warn: Function }
 * }} [options]
 * @returns {Promise<{
 *   url: string,
 *   port: number,
 *   source: { mode: 'demo' | 'browser', label: string, storagePath: string | null, fallbackReason: string | null },
 *   close: () => Promise<void>
 * }>}
 */
export async function startPreviewServer(options = {}) {
  const repoRoot = options.repoRoot ? path.resolve(options.repoRoot) : DEFAULT_REPO_ROOT;
  const manifestPath = path.join(repoRoot, 'manifest.json');
  const manifest = fs.existsSync(manifestPath)
    ? JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
    : { version: '0.1.0', name: 'Google Meet Transcript Extractor' };

  const env = options.env ?? loadPreviewEnv(repoRoot);
  const config = resolvePreviewConfig(env, {
    repoRoot,
    extensionName: manifest.name,
  });

  const port = typeof options.port === 'number' ? options.port : config.port;
  const shouldOpen = typeof options.open === 'boolean' ? options.open : config.shouldOpen;
  const pollIntervalMs = typeof options.pollIntervalMs === 'number' ? options.pollIntervalMs : 1200;
  const logger = options.logger ?? console;

  /** @type {Record<string, unknown>} */
  let storeData = createDemoStorageData(manifest.version);
  /** @type {'demo' | 'browser'} */
  let activeMode = 'demo';
  let sourceLabel = 'demo data';
  /** @type {string | null} */
  let fallbackReason = null;
  let lastDirSignature = '';

  if (config.mode === 'browser') {
    if (config.configError) {
      fallbackReason = config.configError;
      logger.warn(`[preview] ${config.configError} Falling back to demo data.`);
    } else if (config.storagePath) {
      try {
        storeData = readChromeExtensionLevelDb(config.storagePath);
        lastDirSignature = getDirectorySignature(config.storagePath);
        activeMode = 'browser';
        sourceLabel = config.browser
          ? `${config.browser} (${config.profile} / ${config.extensionId})`
          : config.storagePath;
      } catch (error) {
        const errMsg = error instanceof Error ? error.message : String(error);
        fallbackReason = `Unable to read browser extension storage at ${config.storagePath}: ${errMsg}`;
        logger.warn(`[preview] ${fallbackReason}. Falling back to demo data.`);
      }
    }
  }

  /** @type {Set<http.ServerResponse>} */
  const sseClients = new Set();

  /**
   * Broadcasts a `storage-changed` event to connected preview browsers.
   *
   * @param {Record<string, { oldValue?: unknown, newValue?: unknown }>} changes
   */
  function broadcastChanges(changes) {
    if (!changes || Object.keys(changes).length === 0) {
      return;
    }
    const payload = `event: storage-changed\ndata: ${JSON.stringify({
      changes,
      areaName: 'local',
    })}\n\n`;
    for (const client of sseClients) {
      client.write(payload);
    }
  }

  function refreshFromBrowserStorage() {
    if (activeMode !== 'browser' || !config.storagePath) {
      return;
    }
    try {
      const nextSig = getDirectorySignature(config.storagePath);
      if (nextSig === lastDirSignature) {
        return;
      }
      lastDirSignature = nextSig;
      const nextData = readChromeExtensionLevelDb(config.storagePath);
      const changes = diffStorageSnapshots(storeData, nextData);
      if (Object.keys(changes).length > 0) {
        storeData = nextData;
        broadcastChanges(changes);
      }
    } catch {
      // Ignore transient mid-compaction read glitches; the next tick retries cleanly.
    }
  }

  /** @type {fs.FSWatcher | null} */
  let watcher = null;
  /** @type {ReturnType<typeof setInterval> | null} */
  let pollTimer = null;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let watchDebounce = null;

  if (activeMode === 'browser' && config.storagePath) {
    try {
      watcher = fs.watch(config.storagePath, () => {
        if (watchDebounce) clearTimeout(watchDebounce);
        watchDebounce = setTimeout(() => {
          watchDebounce = null;
          refreshFromBrowserStorage();
        }, 120);
      });
      watcher.on('error', () => {});
    } catch {
      // Rely on polling if fs.watch is unavailable.
    }
    pollTimer = setInterval(refreshFromBrowserStorage, pollIntervalMs);
    pollTimer.unref?.();
  }

  /** @type {fs.FSWatcher[]} */
  const fileWatchers = [];
  /** @type {ReturnType<typeof setTimeout> | null} */
  let fileReloadDebounce = null;
  for (const relDir of ['src/viewer', 'src/shared']) {
    const absDir = path.join(repoRoot, relDir);
    if (!fs.existsSync(absDir)) continue;
    try {
      const dirWatcher = fs.watch(absDir, () => {
        if (fileReloadDebounce) clearTimeout(fileReloadDebounce);
        fileReloadDebounce = setTimeout(() => {
          fileReloadDebounce = null;
          for (const client of sseClients) {
            client.write('event: file-changed\ndata: {}\n\n');
          }
        }, 120);
      });
      dirWatcher.on('error', () => {});
      fileWatchers.push(dirWatcher);
    } catch {
      // Ignore if fs.watch is unavailable on this directory.
    }
  }

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = decodeURIComponent(reqUrl.pathname);

    if (pathname === '/__preview/chrome-shim.js') {
      const script = buildChromeShimScript(manifest, {
        mode: activeMode,
        label: sourceLabel,
        fallbackReason,
      });
      res.writeHead(200, {
        'Content-Type': 'application/javascript; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(script);
      return;
    }

    if (pathname === '/__preview/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      });
      res.write(': connected\n\n');
      sseClients.add(res);
      req.on('close', () => {
        sseClients.delete(res);
      });
      return;
    }

    if (pathname === '/__preview/storage') {
      if (req.method === 'GET') {
        if (activeMode === 'browser') {
          refreshFromBrowserStorage();
        }
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(
          JSON.stringify({
            data: storeData,
            source: {
              mode: activeMode,
              label: sourceLabel,
              storagePath: activeMode === 'browser' ? config.storagePath : null,
              fallbackReason,
            },
          }),
        );
        return;
      }

      if (req.method === 'POST') {
        try {
          const body = await readJsonBody(req);
          const prev = structuredClone(storeData);
          if (body.set && typeof body.set === 'object' && !Array.isArray(body.set)) {
            for (const [key, value] of Object.entries(body.set)) {
              storeData[key] = value;
            }
          }
          if (Array.isArray(body.remove)) {
            for (const key of body.remove) {
              if (typeof key === 'string') {
                delete storeData[key];
              }
            }
          }
          const changes = diffStorageSnapshots(prev, storeData);
          broadcastChanges(changes);
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: true }));
        } catch (error) {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(
            JSON.stringify({
              error: error instanceof Error ? error.message : 'Bad request',
            }),
          );
        }
        return;
      }

      res.writeHead(405);
      res.end('Method not allowed');
      return;
    }

    const relativePath = pathname === '/' ? 'src/viewer/viewer.html' : pathname.replace(/^\/+/, '');
    const resolvedPath = path.resolve(repoRoot, relativePath);
    if (
      resolvedPath !== repoRoot &&
      !resolvedPath.startsWith(`${repoRoot}${path.sep}`)
    ) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }

    if (!fs.existsSync(resolvedPath) || !fs.statSync(resolvedPath).isFile()) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }

    const ext = path.extname(resolvedPath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';

    if (resolvedPath === path.join(repoRoot, 'src', 'viewer', 'viewer.html')) {
      const html = fs.readFileSync(resolvedPath, 'utf8').replace(
        '<script type="module" src="./viewer.js"></script>',
        '<script src="/__preview/chrome-shim.js"></script>\n    <script type="module" src="./viewer.js"></script>',
      );
      res.writeHead(200, {
        'Content-Type': contentType,
        'Cache-Control': 'no-store',
      });
      res.end(html);
      return;
    }

    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': 'no-store',
    });
    fs.createReadStream(resolvedPath).pipe(res);
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve());
  });

  const address = /** @type {import('node:net').AddressInfo} */ (server.address());
  const url = `http://127.0.0.1:${address.port}/src/viewer/viewer.html`;

  logger.log(`[preview] Listening at ${url}`);
  logger.log(
    `[preview] Storage source: ${sourceLabel}${
      activeMode === 'demo' && !fallbackReason
        ? ' (set PREVIEW_BROWSER=brave or chrome in .env for live browser storage)'
        : ''
    }`,
  );

  if (shouldOpen) {
    openUrlInBrowser(url);
  }

  return {
    url,
    port: address.port,
    source: {
      mode: activeMode,
      label: sourceLabel,
      storagePath: activeMode === 'browser' ? config.storagePath : null,
      fallbackReason,
    },
    close: async () => {
      if (watchDebounce) {
        clearTimeout(watchDebounce);
        watchDebounce = null;
      }
      if (fileReloadDebounce) {
        clearTimeout(fileReloadDebounce);
        fileReloadDebounce = null;
      }
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
      watcher?.close();
      watcher = null;
      for (const fw of fileWatchers) {
        fw.close();
      }
      fileWatchers.length = 0;
      for (const client of sseClients) {
        client.end();
      }
      sseClients.clear();
      await new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startPreviewServer().catch((error) => {
    console.error('[preview] Failed to start preview server:', error);
    process.exitCode = 1;
  });
}
