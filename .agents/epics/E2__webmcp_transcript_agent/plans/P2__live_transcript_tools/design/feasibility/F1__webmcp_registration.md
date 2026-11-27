---
id: F1
status: bounded experiment
requirements: [D1/R1, D1/R3, D1/R4]
evidence_kind: documentation
---

# F1: WebMCP registration lifecycle

## Question

Can a viewer register optional read-only tools with schemas and unregister them
cleanly without making WebMCP mandatory?

## Acceptance criteria

- Registration uses `document.modelContext.registerTool`.
- Missing `document.modelContext` can be feature-detected without breaking viewer startup.
- JSON input/output schemas and annotations are supported.
- AbortSignal registration supports deterministic cleanup.
- A native-agent connection remains optional and outside this study's proof.

## Evidence

- WebMCP README and specification:
  https://webmachinelearning.github.io/webmcp/
- WebMCP implementation status:
  https://github.com/webmachinelearning/webmcp/blob/main/implementation-status.md
- The imperative registration example documents schema-bearing tools and
  AbortSignal cleanup.
- Chrome 149 exposes an origin trial and a local testing flag; a polyfill can
  provide the API during local testing but cannot connect unsupported native agents.

## Result

Status: bounded experiment

The documented API supports optional feature detection, structured registration,
annotations, and AbortSignal cleanup. Native agent availability remains
browser-dependent, so the product contract is progressive enhancement.

## Invalidators

- WebMCP registration signature or annotation shape changes
- AbortSignal cleanup semantics change
- target browser removes or changes its WebMCP testing surface

## Limitations and non-claims

- This proves API shape and capability existence, not native-agent connectivity in
  every browser.
- It does not prove extension-origin behavior separately from web origin behavior.

## Requirements satisfied

- D1/R1: optional feature detection.
- D1/R3: AbortSignal cleanup.
- D1/R4: schemas and annotations.
