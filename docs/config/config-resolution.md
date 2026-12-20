# Config Resolution

Strelit separates user-facing configuration from normalized runtime configuration.

- `LayoutConfig` and item config interfaces accept the Strelit input schema.
- `ResolvedLayoutConfig` and resolved item interfaces contain explicit defaults and normalized units.
- `resolveLayoutConfig()` applies defaults and normalizes values in the Strelit schema.
- `createLayoutConfigFromResolved()` converts a resolved snapshot, such as the result of `saveLayout()`, to a serializable `LayoutConfig` for `loadLayout()`.

## Normalization

Resolution performs these transformations:

- `size` strings become numeric values plus `%` or `fr` units
- `minSize` strings become numeric pixel values
- omitted settings, dimensions, and header values receive Strelit defaults
- component state and component types are copied rather than shared by reference
- configuration resolution rejects cycles, item trees deeper than 128 levels, open-popout graphs deeper than 128 levels, and graphs containing more than 10,000 resolved nodes with `ConfigurationError`
- component-state copying uses the same depth and node limits and performs an iterative clone so hostile input cannot exhaust the JavaScript call stack
- a layout and all nested open popouts share one resolution budget, so limits cannot be bypassed by distributing input across popout configurations

Pass a `LayoutConfig` to `loadLayout()`. For older applications, choose the
guide for your input format in the [migration index](../migration/index.md).

## Minification

`minifyResolvedLayoutConfig()` and `unminifyResolvedLayoutConfig()` provide
compact storage for resolved configs in the current Strelit schema. Use
`unminifyResolvedLayoutConfig()` on data written by the matching Strelit
minifier.

The `strelit-window` URL parameter carries a lookup key. The matching
`localStorage` entry contains the minified resolved config as JSON, including
`componentState`. The child reads the key from the URL query string or falls
back to the hash-route query, then parses, unminifies, and resolves the stored
configuration. See the [popout guide](../popouts/index.md#browser-storage-and-cleanup)
for storage and cleanup details.
