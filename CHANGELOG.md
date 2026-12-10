# Changelog

All notable changes to this project are documented here.

## Unreleased

- Added support for recording Google Meet view-only live streams, including
  direct caption controls and live-stream lifecycle detection.
- Moved regular-meeting and live-stream UI behavior behind shared transcript
  providers for route-specific lifecycle and caption handling.
- Fixed live streams remaining marked Recording after leaving the stream viewer,
  and label untitled streams with their local join time.
- Fixed resumed live sessions skipping caption auto-enable when Meet captions were off
- Added retries for transient caption auto-enable failures and serialized pending
  caption flushes during runner reinjection
- Changed recording indicators to show captured caption counts and a distinct
  "Waiting for captions" state when a session has not persisted any transcript

- Added cross-meeting transcript search with phrase, `speaker:`, metadata,
  consecutive-speaker, meeting-scope, and newest-first result behavior.
- Added safe transcript and metadata highlights, result-to-turn jumps, empty states,
  keyboard shortcuts, polite result announcements, and accessible native controls.
- Added live search-result anchoring, transcript bottom-follow controls, and
  portrait-safe search layouts without adding runtime dependencies.
- Added an optional WebMCP adapter with read-only saved transcript list/search,
  compact outlines, neighboring context, bounded turn ranges, meeting context,
  and incremental live-transcript watch tools.
- Fixed a caption-visibility observer feedback loop that could spike CPU on Meet
  tabs and interrupt live transcript capture.

## 0.1.0

- Initial
