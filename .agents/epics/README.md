# Epics

Each epic owns a Git branch. Its `plans/` directory holds the shared specs and
implementation plans. Threads link to those plans rather than keeping copies.
Live swarm databases stay local.

Use `epic-plan` to resolve the plan, choose the epic branch, and assign IDs. Commit
each round's changes on the epic branch. Leave new generated previews out of
routine commits until design sign-off or an explicit snapshot request.

- [E1: Transcript viewer](E1__transcript_viewer/README.md)
- [E2: WebMCP transcript agent](E2__webmcp_transcript_agent/README.md)
