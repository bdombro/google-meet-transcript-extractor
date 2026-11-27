# P2: Live transcript tools

Epic: [E2: WebMCP transcript agent](../../README.md)

Status: ✅ design, architecture, and implementation complete

Expose a small, high-impact WebMCP tool set for agents that learn about prior
meetings and follow a current meeting. The plan is read-oriented: tools access
transcript data but do not control the viewer UI or manage transcript mutations.

## Initial tool scope

- `list_transcripts`
- `search_transcripts`
- `get_meeting_context`
- `get_transcript_outline`
- `get_transcript_context`
- `get_turn_range`
- `watch_transcript`

`watch_transcript` is the live-follow primitive: establish a cursor, return newly
available turns, report timeout or meeting end, and allow the agent to continue
with the updated cursor.

## Phase entry points

- Design: [design/](design/)
- Architecture: not started
- [Architecture overview](architecture/architecture.md)
- [Architecture requirements](architecture/requirements.yaml)
- [Architecture topics](architecture/topics/README.md)
- Implementation: not started

## First questions for design

1. Can WebMCP register from the extension viewer, localhost preview, and/or Meet
   content-script context?
2. How should `watch_transcript` long-wait and cursor advancement behave across
   timeout, tab changes, and meeting end?
3. What exact structured output and limits keep search, outline, and ranges useful
   without repeated full-transcript reads?
4. How does an agent request a saved transcript while the active meeting is still
   being captured?
