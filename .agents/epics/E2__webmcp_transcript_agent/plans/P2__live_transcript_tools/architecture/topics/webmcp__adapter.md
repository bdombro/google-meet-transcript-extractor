---
id: webmcp_adapter
parent: webmcp
requirements: [D1/R1, D1/R2, D1/R3, D1/R4, D1/R8]
status: complete
---

# WebMCP adapter

## Scope

Own optional registration, lifecycle, and translation between WebMCP tools and the
transcript service.

## Decision

<a id="A1"></a>A1: `registerTranscriptWebMcpTools({ modelContext, service })`
returns a controller with `destroy()`. It owns one AbortController and registers
exactly seven named tools.

<a id="A2"></a>A2: `viewer.js` passes a read-only service and the current
`document.modelContext` only when both exist. Registration absence is not an error.

<a id="A3"></a>A3: Every tool callback calls one service method and maps known
validation errors to `{ error: { code, message, details } }`.

<a id="A4"></a>A4: Destroy aborts the registration controller and service watches,
so no tools or pending long-polls survive viewer teardown.

## Alternatives considered

- Registering inside each viewer component: rejected due to duplicate ownership.
- One generic `transcript` tool: rejected because narrow schemas improve agent
  selection and bounded output.

## Evidence

- F1 WebMCP registration lifecycle.
- WebMCP imperative registration lifecycle.

## Constraints and consequences

- No DOM action or storage mutation is imported by the adapter.
- Tool registration is asynchronous and idempotent per viewer controller.

## Requirements covered

- D1/R1-R4 and R8.

## Limitations and non-claims

- The adapter does not guarantee a native agent is attached.

## Open items

None.
