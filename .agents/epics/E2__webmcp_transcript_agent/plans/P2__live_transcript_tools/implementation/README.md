# P2 WebMCP implementation

This directory owns frozen file contracts, dependency waves, task status, and
verification commands for P2 WebMCP transcript tools.

Status: ✅ implementation complete

Phase 0, build, and verification are complete. All repository tests pass, the
browser model-context smoke registered all seven tools, and tests use synthetic
data rather than private meeting fixtures.

## Inputs

- [Design](../design/README.md)
- [Architecture](../architecture/README.md)
- [Common context](common-context.md)
- [Requirements](requirements.yaml)
- [Status](status.md)

## Task graph

```text
T001 transcript read/watch service
 └── T002 WebMCP adapter + viewer integration
      └── T003 repository docs
```

## Verification commands

Run only in Phase 3:

```sh
node --test tests/transcript-service.test.js tests/webmcp.test.js tests/viewer.test.js
npm test
node --check src/viewer/transcript-service.js
node --check src/viewer/webmcp.js
node --check src/viewer/viewer.js
git diff --check
```

Browser smoke: start `npm run preview`, verify registration is a capability
no-op when unavailable, no page/console errors, and stop the preview server.
