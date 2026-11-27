---
id: webmcp_testing
parent: webmcp
requirements:
  - D1/R1
  - D1/R3
  - D1/R5
  - D1/R6
  - D1/R7
  - D1/R8
  - D1/R17
  - D1/R19
  - D1/R20
  - D1/R22
status: complete
---

# WebMCP testing

## Scope

Own service, adapter, lifecycle, cursor, schema, and integration verification.

## Decision

<a id="A1"></a>A1: Unit-test the transcript service with in-memory authoritative
meeting snapshots for list, search, context, outline, range, and watch.

<a id="A2"></a>A2: Unit-test the adapter with a model-context mock that records tool
definitions, captures AbortSignal, executes callbacks, and verifies cleanup.

<a id="A3"></a>A3: Extend viewer tests to verify optional registration, no-WebMCP
compatibility, and destroy cleanup through injected `modelContext` behavior.

<a id="A4"></a>A4: Browser smoke testing verifies capability absence or registration
availability without requiring a native agent invocation.

## Evidence

- F1 documentation feasibility.
- F2/F3 executable service fixtures.

## Requirements covered

- D1/R1, R3, R5-R8, R17, R19-R20, R22.

## Limitations and non-claims

- Native browser-agent tool discovery remains runtime-specific.

## Open items

None.
