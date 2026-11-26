# Google Meet Transcript Extractor

Capture Google Meet live captions directly into local YAML files -- no meeting bots, no cloud audio uploads, no build step, and no brittle CSS class selectors.

## Why

Google Meet's built-in live captions disappear the moment you close the tab. Native Meet transcripts and Gemini notes depend on host settings, Workspace plan tiers, or recording permissions you don't always have, and third-party note-taker bots announce themselves in your call and ship your conversation to someone else's servers.

Copying the captions DOM yourself almost works, except two things break naive scrapers:

1. Google ships minified, hashed class names (`nMcdL`, `ygicle`, `NWpY1d`) that rotate on deploys.
2. Meet updates the active speaker's caption node in place word-by-word and prunes older DOM nodes in long calls.

This extension side-steps both. It anchors only on stable semantic attributes (`role="region"`, `aria-label`, `aria-pressed`, heading/tag structure), tracks every caption element with a `WeakMap` so in-place edits update cleanly without duplicates or lost history, and stores everything locally in `chrome.storage.local`.

## Usage

1. **Join a meeting** -- the extension auto-loads on `meet.google.com`, waits until you leave the pre-join lobby, turns live captions on once (and closes the menu), then captures and saves captions to `chrome.storage.local` as people speak (keyed by meeting code + start time so recurring calls don't overwrite each other). If you turn captions off mid-call, it leaves them off.
2. **Leave or switch meetings** -- closing the tab, leaving the call, or navigating to another meeting marks the session **Ended** and flushes the final lines.
3. **During or after a meeting** -- click the extension icon in Chrome's toolbar to see live status (`REC` / entry count), download `.yaml`, or open the full transcript viewer.

### Extension Popup

- View the current or latest meeting status (`Recording`, `Ended`, or `Idle`), title, and entry count.
- Click **Download .yaml** for the active/latest meeting, or `.yaml` next to any of the 5 most recent meetings.
- Toggle **Auto-enable captions** or **Merge consecutive speaker turns**.
- Click **Open Transcripts Viewer** to open the full-page view.

### Transcript Viewer

- Search across meeting titles, codes, speaker names, and spoken text.
- Read meeting details, open the meeting URL in a separate browser window, and browse speaker turns in a view that follows your system light or dark theme.
- The scrollable transcript opens at the newest turn and updates live without rebuilding unchanged turns.
- **Import .yaml** to load one or more YAML transcripts into the viewer.
- **Download Schema** to save [transcript.schema.json](./transcript.schema.json) for editor and validator support.
- Multi-select meetings with checkboxes to **Download** multiple `.yaml` files or **Delete** selected transcripts at once.
- Toggle **Merge consecutive speaker turns** live in the transcript view and YAML downloads.
- Open the top-right actions menu (`☰`) to **Edit YAML**, **Download**, **Download Schema**, or **Delete** a meeting, or use **Clear All** in the sidebar.

### Exported YAML format

Filenames are sanitized in the current timezone as `YYYYMMDD_HHMM__{title}.yaml` (replacing spaces and `-` in titles with `_`) and look like:

```yaml
title: Weekly Sync
exportSchemaVersion: "1"
extensionVersion: "0.1.0"
url: https://meet.google.com/vts-twnm-dqw
timezone: America/New_York
joinedAt: 2026-11-25T16:52:00.000Z
leftAt: 2026-11-25T17:20:00.000Z
speakers:
  - Alice
  - Bob
transcript:
  - timestamp: "11:52:04"
    speaker: Alice
    text: |-
      First point here. Combined across consecutive turns when enabled.
  - timestamp: "11:52:19"
    speaker: Bob
    text: |-
      Sounds good.
```

## Install

1. Open Chrome and go to `chrome://extensions`.
2. Turn on **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select this directory (`apps/google-meet-transcript-extractor`).
4. If you already had any `meet.google.com` tabs open, refresh them once so the content script attaches.

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md) for project layout, conventions, testing, and the live-reload preview workflow.

## License

[ISC](./LICENSE)
