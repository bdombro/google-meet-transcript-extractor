/**
 * @fileoverview `.env` configuration, Brave/Chrome profile & extension discovery,
 * and synthetic demo data for the local viewer preview server.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Parses `.env` content into key/value pairs without mutating `process.env`.
 *
 * @param {string} content
 * @returns {Record<string, string>}
 */
export function parseEnvFile(content) {
  /** @type {Record<string, string>} */
  const parsed = {};
  if (typeof content !== 'string') {
    return parsed;
  }

  for (const rawLine of content.replace(/\r\n?/g, '\n').split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }
    const stripped = line.startsWith('export ') ? line.slice(7).trim() : line;
    const eqIdx = stripped.indexOf('=');
    if (eqIdx <= 0) {
      continue;
    }
    const key = stripped.slice(0, eqIdx).trim();
    let value = stripped.slice(eqIdx + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    } else {
      const commentIdx = value.indexOf(' #');
      if (commentIdx !== -1) {
        value = value.slice(0, commentIdx).trim();
      }
    }

    parsed[key] = value;
  }

  return parsed;
}

/**
 * Loads `.env` (and `.env.local` if present) from `repoRoot`, keeping explicit
 * environment variables higher priority.
 *
 * @param {string} repoRoot
 * @param {NodeJS.ProcessEnv} [baseEnv=process.env]
 * @returns {Record<string, string | undefined>}
 */
export function loadPreviewEnv(repoRoot, baseEnv = process.env) {
  /** @type {Record<string, string | undefined>} */
  const merged = {};
  for (const filename of ['.env', '.env.local']) {
    const filePath = path.join(repoRoot, filename);
    if (fs.existsSync(filePath)) {
      Object.assign(merged, parseEnvFile(fs.readFileSync(filePath, 'utf8')));
    }
  }
  return {
    ...merged,
    ...baseEnv,
  };
}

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
 * Resolves the User Data directory for a named browser (`brave`, `chrome`, etc.)
 * or returns a custom path if `browser` looks like a filesystem path.
 *
 * @param {string} browser
 * @param {{ platform?: string, homeDir?: string, localAppData?: string }} [envInfo]
 * @returns {string | null}
 */
export function resolveBrowserUserDataDir(browser, envInfo = {}) {
  const raw = typeof browser === 'string' ? browser.trim() : '';
  if (!raw) {
    return null;
  }

  if (raw.includes('/') || raw.includes('\\') || raw.startsWith('~')) {
    const home = envInfo.homeDir ?? os.homedir();
    return raw.startsWith('~') ? path.join(home, raw.slice(1)) : path.resolve(raw);
  }

  const key = raw.toLowerCase();
  const platform = envInfo.platform ?? process.platform;
  const home = envInfo.homeDir ?? os.homedir();
  const localAppData =
    envInfo.localAppData ??
    process.env.LOCALAPPDATA ??
    path.join(home, 'AppData', 'Local');

  /** @type {Record<string, Record<string, string>>} */
  const pathsByPlatform = {
    darwin: {
      brave: path.join(home, 'Library', 'Application Support', 'BraveSoftware', 'Brave-Browser'),
      'brave-beta': path.join(
        home,
        'Library',
        'Application Support',
        'BraveSoftware',
        'Brave-Browser-Beta',
      ),
      chrome: path.join(home, 'Library', 'Application Support', 'Google', 'Chrome'),
      'chrome-beta': path.join(home, 'Library', 'Application Support', 'Google', 'Chrome Beta'),
      'chrome-canary': path.join(
        home,
        'Library',
        'Application Support',
        'Google',
        'Chrome Canary',
      ),
      'chrome-dev': path.join(home, 'Library', 'Application Support', 'Google', 'Chrome Dev'),
      chromium: path.join(home, 'Library', 'Application Support', 'Chromium'),
    },
    linux: {
      brave: path.join(home, '.config', 'BraveSoftware', 'Brave-Browser'),
      'brave-beta': path.join(home, '.config', 'BraveSoftware', 'Brave-Browser-Beta'),
      chrome: path.join(home, '.config', 'google-chrome'),
      'chrome-beta': path.join(home, '.config', 'google-chrome-beta'),
      'chrome-canary': path.join(home, '.config', 'google-chrome-unstable'),
      'chrome-dev': path.join(home, '.config', 'google-chrome-unstable'),
      chromium: path.join(home, '.config', 'chromium'),
    },
    win32: {
      brave: path.join(localAppData, 'BraveSoftware', 'Brave-Browser', 'User Data'),
      'brave-beta': path.join(localAppData, 'BraveSoftware', 'Brave-Browser-Beta', 'User Data'),
      chrome: path.join(localAppData, 'Google', 'Chrome', 'User Data'),
      'chrome-beta': path.join(localAppData, 'Google', 'Chrome Beta', 'User Data'),
      'chrome-canary': path.join(localAppData, 'Google', 'Chrome SxS', 'User Data'),
      'chrome-dev': path.join(localAppData, 'Google', 'Chrome Dev', 'User Data'),
      chromium: path.join(localAppData, 'Chromium', 'User Data'),
    },
  };

  return pathsByPlatform[platform]?.[key] ?? null;
}

/**
 * Attempts to locate the extension ID inside a browser profile directory by
 * reading `Preferences` / `Secure Preferences` or checking the computed unpacked ID.
 *
 * @param {string} profileDir
 * @param {string} repoRoot
 * @param {string} [extensionName='Google Meet Transcript Extractor']
 * @returns {string | null}
 */
export function discoverExtensionId(
  profileDir,
  repoRoot,
  extensionName = 'Google Meet Transcript Extractor',
) {
  const realRepoRoot = (() => {
    try {
      return fs.realpathSync(repoRoot);
    } catch {
      return path.resolve(repoRoot);
    }
  })();

  for (const prefsFile of ['Preferences', 'Secure Preferences']) {
    const prefsPath = path.join(profileDir, prefsFile);
    try {
      if (!fs.existsSync(prefsPath)) continue;
      const prefs = JSON.parse(fs.readFileSync(prefsPath, 'utf8'));
      const settings = prefs?.extensions?.settings;
      if (!settings || typeof settings !== 'object') continue;

      for (const [id, info] of Object.entries(settings)) {
        if (!info || typeof info !== 'object') continue;
        const extPath = typeof info.path === 'string' ? info.path : '';
        if (extPath) {
          try {
            if (fs.realpathSync(extPath) === realRepoRoot) {
              return id;
            }
          } catch {
            if (path.resolve(extPath) === realRepoRoot) {
              return id;
            }
          }
        }
      }

      for (const [id, info] of Object.entries(settings)) {
        if (info?.manifest?.name === extensionName) {
          return id;
        }
      }
    } catch {
      // Try next preferences file or unpacked hash fallback.
    }
  }

  for (const candidatePath of [realRepoRoot, path.resolve(repoRoot)]) {
    const candidateId = computeUnpackedExtensionId(candidatePath);
    const settingsDir = path.join(profileDir, 'Local Extension Settings', candidateId);
    try {
      if (fs.existsSync(settingsDir)) {
        return candidateId;
      }
    } catch {
      // Ignore permission or stat errors here; handled by caller.
    }
  }

  return computeUnpackedExtensionId(realRepoRoot);
}

/**
 * Resolves preview server configuration from environment variables.
 * Defaults to synthetic demo data whenever `PREVIEW_BROWSER` and
 * `PREVIEW_STORAGE_PATH` are unset.
 *
 * @param {Record<string, string | undefined>} env
 * @param {{ repoRoot: string, extensionName?: string, platform?: string, homeDir?: string, localAppData?: string }} options
 * @returns {{
 *   mode: 'demo' | 'browser',
 *   browser: string | null,
 *   profile: string,
 *   extensionId: string | null,
 *   storagePath: string | null,
 *   port: number,
 *   shouldOpen: boolean,
 *   configError: string | null
 * }}
 */
export function resolvePreviewConfig(env, options) {
  const repoRoot = options.repoRoot;
  const rawPort = env.PREVIEW_PORT ? Number(env.PREVIEW_PORT) : 4173;
  const port = Number.isInteger(rawPort) && rawPort >= 0 && rawPort <= 65535 ? rawPort : 4173;
  const openFlag = typeof env.PREVIEW_OPEN === 'string' ? env.PREVIEW_OPEN.trim().toLowerCase() : '';
  const shouldOpen = openFlag !== 'false' && openFlag !== '0' && openFlag !== 'no';

  const explicitStoragePath =
    typeof env.PREVIEW_STORAGE_PATH === 'string' ? env.PREVIEW_STORAGE_PATH.trim() : '';
  const browser = typeof env.PREVIEW_BROWSER === 'string' ? env.PREVIEW_BROWSER.trim() : '';
  const profile =
    typeof env.PREVIEW_PROFILE === 'string' && env.PREVIEW_PROFILE.trim() !== ''
      ? env.PREVIEW_PROFILE.trim()
      : 'Default';
  const explicitExtensionId =
    typeof env.PREVIEW_EXTENSION_ID === 'string' ? env.PREVIEW_EXTENSION_ID.trim() : '';

  if (explicitStoragePath) {
    const resolvedStoragePath = explicitStoragePath.startsWith('~')
      ? path.join(options.homeDir ?? os.homedir(), explicitStoragePath.slice(1))
      : path.resolve(explicitStoragePath);
    return {
      mode: 'browser',
      browser: browser || null,
      profile,
      extensionId: explicitExtensionId || path.basename(resolvedStoragePath),
      storagePath: resolvedStoragePath,
      port,
      shouldOpen,
      configError: null,
    };
  }

  if (!browser) {
    return {
      mode: 'demo',
      browser: null,
      profile,
      extensionId: null,
      storagePath: null,
      port,
      shouldOpen,
      configError: null,
    };
  }

  const userDataDir = resolveBrowserUserDataDir(browser, {
    platform: options.platform,
    homeDir: options.homeDir,
    localAppData: options.localAppData,
  });
  if (!userDataDir) {
    return {
      mode: 'browser',
      browser,
      profile,
      extensionId: explicitExtensionId || null,
      storagePath: null,
      port,
      shouldOpen,
      configError: `Unsupported PREVIEW_BROWSER "${browser}". Use brave, chrome, chromium, or set PREVIEW_STORAGE_PATH.`,
    };
  }

  const profileDir = path.join(userDataDir, profile);
  const extensionId =
    explicitExtensionId ||
    discoverExtensionId(profileDir, repoRoot, options.extensionName);
  const storagePath = path.join(profileDir, 'Local Extension Settings', extensionId);

  return {
    mode: 'browser',
    browser: browser.toLowerCase(),
    profile,
    extensionId,
    storagePath,
    port,
    shouldOpen,
    configError: null,
  };
}

/**
 * Generates realistic synthetic demo data for previewing without live browser data.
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
