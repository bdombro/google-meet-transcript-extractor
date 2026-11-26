/**
 * @fileoverview Local HTTP preview server for the Google Meet Transcript Viewer.
 *
 * Serves the viewer over localhost, watches `src/viewer/` and `src/shared/` for
 * live-reload, and injects a `chrome.storage.local` + `chrome.runtime` shim
 * that auto-connects to the installed unpacked extension via
 * `externally_connectable` when present or falls back to synthetic demo data.
 */

import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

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
 * Computes Chromium's deterministic unpacked extension ID for a local folder path.
 *
 * @param {string} extensionDir
 * @returns {string} 32-character `[a-p]` extension ID.
 */
export function computeUnpackedExtensionId(extensionDir) {
  const normalized = path.resolve(extensionDir);
  const digest = crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 32);
  let id = '';
  for (const ch of digest) {
    id += String.fromCharCode(97 + Number.parseInt(ch, 16));
  }
  return id;
}

/**
 * Returns deduped candidate unpacked extension IDs for `repoRoot`.
 *
 * @param {string} repoRoot
 * @param {string} [explicitExtensionId]
 * @returns {string[]}
 */
export function getCandidateExtensionIds(repoRoot, explicitExtensionId) {
  const ids = new Set();
  if (typeof explicitExtensionId === 'string' && explicitExtensionId.trim()) {
    ids.add(explicitExtensionId.trim());
  }
  try {
    ids.add(computeUnpackedExtensionId(fs.realpathSync(repoRoot)));
  } catch {
    // Ignore realpath failure and use path.resolve below.
  }
  ids.add(computeUnpackedExtensionId(path.resolve(repoRoot)));
  return Array.from(ids);
}

/**
 * Generates realistic synthetic demo data when the extension is not reachable
 * in the browser viewing the preview.
 *
 * @param {string} [extensionVersion='0.1.0']
 * @returns {{ meetings: Record<string, unknown>, settings: { autoEnableCaptions: boolean, mergeSameSpeaker: boolean } }}
 */
export function createDemoStorageData(extensionVersion = '0.1.0') {
  const startedAt = '2026-03-10T15:00:00.000Z';
  const samples = [
    [
      'Maya Chen',
      'I finished the dashboard cleanup yesterday. The loading states are consistent now, and I left two small follow-ups for the analytics work.',
    ],
    [
      'Jordan Ellis',
      'Thanks. I reviewed the API changes this morning. There is one edge case around empty result sets, but it should be a small fix.',
    ],
    [
      'Priya Shah',
      'That aligns with what I saw in staging. The retry behavior is stable now, and the logs have enough context to debug failures.',
    ],
    [
      'Leo Martin',
      'I am still working through the import flow. The main path is done; today I am covering partial failures and checking the user-facing messages.',
    ],
    [
      'Maya Chen',
      'Let’s keep the release scope to those items. Anything unrelated can move to next week so we have time for a proper verification pass.',
    ],
    [
      'Jordan Ellis',
      'Agreed. I can have the edge-case fix ready before lunch, then I will pair with Priya on the final staging check.',
    ],
    [
      'Priya Shah',
      'I will update the release checklist and post the test notes in the project channel. There are no blockers on my side.',
    ],
    [
      'Leo Martin',
      'No blockers for me either. I expect the remaining import cases to be ready for review this afternoon.',
    ],
  ];

  const entries = samples.map(([speaker, text], index) => {
    const timestamp = new Date(Date.parse(startedAt) + (index + 1) * 120000).toISOString();
    return {
      id: `demo-${index + 1}`,
      speaker,
      text,
      avatarUrl: null,
      timestamp,
      updatedAt: timestamp,
    };
  });

  const demoId = 'demo-team-sync_1773154800000';
  return {
    meetings: {
      [demoId]: {
        id: demoId,
        meetingCode: 'demo-team-sync',
        title: 'Product Team Sync',
        url: 'https://meet.google.com/demo-team-sync',
        startedAt,
        endedAt: '2026-03-10T15:30:00.000Z',
        status: 'ended',
        extensionVersion,
        entries,
      },
    },
    settings: {
      autoEnableCaptions: true,
      mergeSameSpeaker: true,
    },
  };
}

/**
 * Builds the browser-side `chrome` shim injected in local preview mode.
 *
 * @param {Record<string, unknown>} manifest
 * @param {string[]} candidateIds
 * @returns {string}
 */
function buildChromeShimScript(manifest, candidateIds) {
  const serializedManifest = JSON.stringify({
    version: typeof manifest?.version === 'string' ? manifest.version : '0.1.0',
    name: typeof manifest?.name === 'string' ? manifest.name : 'Google Meet Transcript Extractor',
  });
  const serializedCandidateIds = JSON.stringify(candidateIds);

  return `(() => {
  const existingRuntime = globalThis.chrome && globalThis.chrome.runtime;
  if (globalThis.chrome && globalThis.chrome.storage && globalThis.chrome.storage.local) {
    return;
  }

  const manifest = ${serializedManifest};
  const candidateIds = ${serializedCandidateIds};
  const urlExtId = new URLSearchParams(globalThis.location?.search || '').get('extId');
  if (urlExtId && !candidateIds.includes(urlExtId)) {
    candidateIds.unshift(urlExtId);
  }

  const nativeSendMessage =
    typeof existingRuntime?.sendMessage === 'function'
      ? existingRuntime.sendMessage.bind(existingRuntime)
      : null;
  const nativeConnect =
    typeof existingRuntime?.connect === 'function'
      ? existingRuntime.connect.bind(existingRuntime)
      : null;

  const listeners = new Set();
  let activeExtensionId = null;
  let activePort = null;
  let backendPromise = null;

  function clone(value) {
    return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  }

  function emitStorageChanges(changes, areaName = 'local') {
    if (!changes || Object.keys(changes).length === 0) return;
    for (const listener of listeners) {
      listener(clone(changes), areaName);
    }
  }

  function sendToExtension(extId, payload, timeoutMs = 1500) {
    if (!nativeSendMessage) {
      return Promise.resolve(null);
    }
    return new Promise((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve(null);
        }
      }, timeoutMs);

      const finish = (response) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (existingRuntime?.lastError) {
          resolve(null);
          return;
        }
        resolve(response || null);
      };

      try {
        const maybePromise = nativeSendMessage(extId, payload, finish);
        if (maybePromise && typeof maybePromise.then === 'function') {
          maybePromise.then(finish, () => finish(null));
        }
      } catch {
        finish(null);
      }
    });
  }

  function connectExtensionPort(extId) {
    if (!nativeConnect) return;
    try {
      const port = nativeConnect(extId, { name: 'preview-storage' });
      activePort = port;
      port.onMessage?.addListener((msg) => {
        if (msg && msg.type === 'STORAGE_CHANGED') {
          emitStorageChanges(msg.changes, msg.areaName || 'local');
        }
      });
      port.onDisconnect?.addListener(() => {
        if (activePort === port) {
          activePort = null;
        }
        setTimeout(() => {
          if (activeExtensionId === extId && !activePort) {
            connectExtensionPort(extId);
            emitStorageChanges({ meetings: {}, settings: {} }, 'local');
          }
        }, 500);
      });
    } catch {
      // Fall back to one-shot request/response if port connect fails.
    }
  }

  async function resolveBackend() {
    if (!backendPromise) {
      backendPromise = (async () => {
        if (!nativeSendMessage) {
          console.info(
            '[preview] chrome.runtime.sendMessage is unavailable on localhost (reload the extension in chrome://extensions or brave://extensions after pulling externally_connectable); using synthetic demo data.',
          );
          return { kind: 'demo' };
        }
        for (const extId of candidateIds) {
          const res = await sendToExtension(extId, {
            type: 'PREVIEW_STORAGE_GET',
            keys: null,
          });
          if (res && res.ok) {
            activeExtensionId = extId;
            connectExtensionPort(extId);
            console.info('[preview] Connected to installed extension:', extId);
            return { kind: 'extension', extId };
          }
        }
        console.info(
          '[preview] No matching extension responded for ID(s):',
          candidateIds.join(', '),
          '(check your extension ID and reload it, or pass ?extId=<id>); using synthetic demo data.',
        );
        return { kind: 'demo' };
      })();
    }
    return backendPromise;
  }

  async function fetchDemoStore() {
    const res = await fetch('/__preview/storage', { cache: 'no-store' });
    if (!res.ok) {
      throw new Error('Failed to load demo storage (' + res.status + ')');
    }
    const payload = await res.json();
    return payload.data || {};
  }

  const events = new EventSource('/__preview/events');
  events.addEventListener('file-changed', () => {
    globalThis.location?.reload?.();
  });
  events.addEventListener('storage-changed', (event) => {
    if (activeExtensionId) return;
    try {
      const detail = JSON.parse(event.data);
      emitStorageChanges(detail?.changes, detail?.areaName || 'local');
    } catch {
      // Ignore malformed SSE payload.
    }
  });

  if (!globalThis.chrome) {
    globalThis.chrome = {};
  }
  const runtimeTarget = existingRuntime || {};
  if (!globalThis.chrome.runtime) {
    globalThis.chrome.runtime = runtimeTarget;
  }
  try {
    if (typeof runtimeTarget.getManifest !== 'function') {
      runtimeTarget.getManifest = () => clone(manifest);
    }
    if (typeof runtimeTarget.getURL !== 'function') {
      runtimeTarget.getURL = (relPath) => '/' + String(relPath || '').replace(/^\\/+/, '');
    }
  } catch {
    globalThis.chrome.runtime = {
      getManifest: () => clone(manifest),
      getURL: (relPath) => '/' + String(relPath || '').replace(/^\\/+/, ''),
      sendMessage: nativeSendMessage || undefined,
      connect: nativeConnect || undefined,
    };
  }

  globalThis.chrome.storage = {
      local: {
        async get(keys) {
          const backend = await resolveBackend();
          if (backend.kind === 'extension') {
            const res = await sendToExtension(
              backend.extId,
              { type: 'PREVIEW_STORAGE_GET', keys: keys === undefined ? null : keys },
              2500,
            );
            if (res && res.ok) {
              return clone(res.data || {});
            }
            throw new Error(res?.error || 'Failed to read extension storage');
          }

          const store = await fetchDemoStore();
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
          const backend = await resolveBackend();
          if (backend.kind === 'extension') {
            const res = await sendToExtension(
              backend.extId,
              { type: 'PREVIEW_STORAGE_SET', items },
              2500,
            );
            if (!res || !res.ok) {
              throw new Error(res?.error || 'Failed to update extension storage');
            }
            return;
          }

          const res = await fetch('/__preview/storage', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ set: items }),
          });
          if (!res.ok) {
            throw new Error('Failed to update demo storage (' + res.status + ')');
          }
        },
        async remove(keys) {
          const backend = await resolveBackend();
          if (backend.kind === 'extension') {
            const res = await sendToExtension(
              backend.extId,
              { type: 'PREVIEW_STORAGE_REMOVE', keys },
              2500,
            );
            if (!res || !res.ok) {
              throw new Error(res?.error || 'Failed to remove extension storage keys');
            }
            return;
          }

          const res = await fetch('/__preview/storage', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ remove: Array.isArray(keys) ? keys : [keys] }),
          });
          if (!res.ok) {
            throw new Error('Failed to remove demo storage keys (' + res.status + ')');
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
  };
})();
`;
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
 *   extensionId?: string,
 *   port?: number,
 *   open?: boolean,
 *   logger?: { log: Function, warn: Function }
 * }} [options]
 * @returns {Promise<{
 *   url: string,
 *   port: number,
 *   candidateExtensionIds: string[],
 *   close: () => Promise<void>
 * }>}
 */
export async function startPreviewServer(options = {}) {
  const repoRoot = options.repoRoot ? path.resolve(options.repoRoot) : DEFAULT_REPO_ROOT;
  const manifestPath = path.join(repoRoot, 'manifest.json');
  const manifest = fs.existsSync(manifestPath)
    ? JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
    : { version: '0.1.0', name: 'Google Meet Transcript Extractor' };

  const rawPort =
    typeof options.port === 'number'
      ? options.port
      : process.env.PREVIEW_PORT
        ? Number(process.env.PREVIEW_PORT)
        : 4173;
  const port = Number.isInteger(rawPort) && rawPort >= 0 && rawPort <= 65535 ? rawPort : 4173;
  const openEnv = typeof process.env.PREVIEW_OPEN === 'string'
    ? process.env.PREVIEW_OPEN.trim().toLowerCase()
    : '';
  const shouldOpen =
    typeof options.open === 'boolean'
      ? options.open
      : openEnv !== 'false' && openEnv !== '0' && openEnv !== 'no';
  const logger = options.logger ?? console;

  const candidateExtensionIds = getCandidateExtensionIds(
    repoRoot,
    options.extensionId ?? process.env.PREVIEW_EXTENSION_ID,
  );
  /** @type {Record<string, unknown>} */
  const demoStore = createDemoStorageData(manifest.version);

  /** @type {Set<http.ServerResponse>} */
  const sseClients = new Set();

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
      const script = buildChromeShimScript(manifest, candidateExtensionIds);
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
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(JSON.stringify({ data: demoStore }));
        return;
      }

      if (req.method === 'POST') {
        try {
          const body = await readJsonBody(req);
          const prev = structuredClone(demoStore);
          if (body.set && typeof body.set === 'object' && !Array.isArray(body.set)) {
            for (const [key, value] of Object.entries(body.set)) {
              demoStore[key] = value;
            }
          }
          if (Array.isArray(body.remove)) {
            for (const key of body.remove) {
              if (typeof key === 'string') {
                delete demoStore[key];
              }
            }
          }
          const changes = diffStorageSnapshots(prev, demoStore);
          if (Object.keys(changes).length > 0) {
            const payload = `event: storage-changed\ndata: ${JSON.stringify({
              changes,
              areaName: 'local',
            })}\n\n`;
            for (const client of sseClients) {
              client.write(payload);
            }
          }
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
    `[preview] Auto-connecting to unpacked extension ID(s): ${candidateExtensionIds.join(', ')} (falls back to demo data if not installed in browser)`,
  );

  if (shouldOpen) {
    openUrlInBrowser(url);
  }

  return {
    url,
    port: address.port,
    candidateExtensionIds,
    close: async () => {
      if (fileReloadDebounce) {
        clearTimeout(fileReloadDebounce);
        fileReloadDebounce = null;
      }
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
