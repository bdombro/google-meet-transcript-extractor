---
id: search_accessibility
parent: search
requirements:
  - D1/R3
  - D1/R43
  - D1/R46
  - D1/R47
  - D1/R48
  - D1/R53
status: complete
---

# Search accessibility

## Scope

Own keyboard routing, semantic controls, announcements, focus preservation, and
edit-mode safety.

## Decision

<a id="A1"></a>A1: Use native inputs and buttons for the search field, clear action,
scope rows, group headers, turn results, result clear button, and scroll-to-latest
button.

<a id="A2"></a>A2: Expose `aria-pressed` for scoped meeting buttons. `Enter` and
`Space` use native button activation.

<a id="A3"></a>A3: The results region owns one `aria-live="polite"` summary that
announces match and meeting counts without moving focus.

<a id="A4"></a>A4: One document key handler supports `/` and `Cmd/Ctrl+K` outside
editable fields. `Escape` first closes an open menu; otherwise, unless editing,
it clears a non-empty query and all highlights.

<a id="A5"></a>A5: Entering YAML edit mode prevents search input, clearing, and
search keyboard shortcuts until save or cancel.

## Alternatives considered

- Custom div controls with key handlers: rejected because native controls already
  provide activation and focus semantics.
- Focus moves into results after every update: rejected as disruptive while typing.

## Evidence

- Existing viewer native controls and keyboard handlers.
- F2 focus-preservation and click behavior.

## Constraints and consequences

- Search shortcut behavior must not intercept text editing.
- Screen-reader announcements derive from final match counts, not intermediate
  parser states.

## Requirements covered

- D1/R3, R43, R46-R48, R53: shortcuts, edit safety, announcements, keyboard
  controls, Escape, and native scroll-to-latest activation.

## Limitations and non-claims

- Full assistive-technology certification remains a verification responsibility.

## Open items

None.
