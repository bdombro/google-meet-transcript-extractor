---
id: software
parent: null
requirements: [D1/R1, D1/R2, D1/R3, D1/R19]
status: complete
---

# Software

## Scope

Own runtime, origin, persistence, and dependency boundaries.

## Decision

<a id="A1"></a>A1: Implement WebMCP as optional zero-build JavaScript modules in
the existing viewer; do not add a backend, build system, or runtime dependency.

<a id="A2"></a>A2: First expose tools from the extension viewer and localhost
preview origin only. Live meeting data comes from storage; do not inject a separate
WebMCP tool registry into the Meet page in this phase.

<a id="A3"></a>A3: `listMeetings(storageArea)` is the only authoritative read for
stored/live transcript data. WebMCP never receives storage write functions.

## Alternatives considered

- Meet content-script registration: deferred because isolated/main-world bridging
  and native-agent origin behavior require separate feasibility.
- Backend MCP server: rejected for this read/follow scope.
- Polyfill dependency: rejected from production; use it only for external/manual
  development when a caller chooses.

## Evidence

- F1 registration lifecycle.
- F2 storage-backed reads.
- F3 live watch.

## Consequences

- Agents use the viewer page as the transcript tool host.
- Existing extension and preview behavior is unchanged when WebMCP is absent.

## Requirements covered

- D1/R1-R3 and R19.

## Limitations and non-claims

- Browser native-agent support remains capability-dependent.
- Meet-page agent integration is outside this phase.

## Open items

None.
