# Spatial Focus and Keyboard Shortcuts

> **Note:** This guide documents the Spatial Focus and Shortcuts API introduced
> in PR #87 (`#86`). It requires a version of `strelit-ui-kit` that includes
> those exports.

Strelit UI Kit provides headless helpers for tab navigation and directional pane
focus, plus an opt-in shortcut registration helper that wires them into a
`CommandRegistry` and keyboard listener.

All APIs documented here are exported from the package root (`strelit-ui-kit`).

## Headless APIs

The headless functions operate directly on a `LayoutManager` (including
`StrelitLayout` and `VirtualLayout`) and attach no keyboard listeners.

For `focusTabByIndex`, `focusLastTab`, and `cycleTab`, the **active stack** is
resolved as the parent `Stack` of `layout.focusedComponentItem` when available,
or otherwise the first `Stack` returned by `layout.getItemsByType(ItemType.stack)`.

### `focusTabByIndex(layout, index)`

```ts
function focusTabByIndex(layout: LayoutManager, index: number): boolean;
```

Activates and focuses the tab at zero-based `index` within the active stack.

Returns `false` if:

- `layout.isDestroyed` is `true`
- `index` is negative, non-integer, or out of range
- no active stack exists, or the target item is not a `ComponentItem`

### `focusLastTab(layout)`

```ts
function focusLastTab(layout: LayoutManager): boolean;
```

Activates and focuses the last tab (`stack.contentItems.length - 1`) within the
active stack.

Returns `false` if the layout is destroyed or the active stack is missing or
empty.

### `cycleTab(layout, delta)`

```ts
function cycleTab(layout: LayoutManager, delta: number): boolean;
```

Cycles through tabs in the active stack by `delta` (truncated with
`Math.trunc(delta)`), wrapping modulo stack length. Uses the currently active
tab as the starting index, or `0` if none is active.

Returns `false` if the layout is destroyed, `delta` is not finite, the active
stack is missing or empty, or the resolved target is not a `ComponentItem`.

### `focusAdjacentPane(layout, direction)`

```ts
type SpatialDirection = 'left' | 'right' | 'up' | 'down';

function focusAdjacentPane(
  layout: LayoutManager,
  direction: SpatialDirection,
): boolean;
```

Moves focus to the nearest visible `Stack` strictly in the given `direction`
using `getBoundingClientRect()` geometry relative to the currently focused stack
(or the first visible stack if the focused stack is not visible).

Candidates are scored to prefer direct axis-aligned neighbors over diagonal or
distant panes. When a neighbor is found, its active component item (or its first
`ComponentItem` child) is activated and focused.

Exclusions and failure cases (returns `false`):

- `layout.isDestroyed` is `true`
- `layout.maximisedStack !== undefined` (spatial navigation is disabled while a
  stack is maximised)
- `direction` is not one of `'left'`, `'right'`, `'up'`, or `'down'`
- stacks with `visibility: hidden`, `visibility: collapse`, `display: none`,
  or zero width/height are excluded; if fewer than two visible stacks remain,
  returns `false`
- no visible stack exists strictly in the requested direction

## Opt-in Shortcuts: `registerWorkspaceShortcuts`

```ts
function registerWorkspaceShortcuts(
  layout: LayoutManager,
  registry: CommandRegistry,
  options?: WorkspaceShortcutsOptions,
): () => void;
```

Registers workspace tab-jump and optional spatial-focus commands on `registry`
and attaches a `keydown` listener on `options.target` (defaulting to `window`
when available).

### Default Bindings and Why `KeyboardEvent.code` Is Used

When `enableDefaultTabShortcuts` is not set to `false`:

- `Ctrl+Shift+Digit1` through `Ctrl+Shift+Digit8` focus tabs 1 through 8
  (zero-based indices `0..7`) via `workspace.focusTab1`..`workspace.focusTab8`.
- `Ctrl+Shift+Digit9` focuses the last tab via `workspace.focusLastTab`.

Matching uses the **physical** `KeyboardEvent.code` with strict modifiers
(`ctrlKey && shiftKey && !altKey && !metaKey`):

- Avoids shifted character differences across keyboard layouts (for example,
  `Shift+1` produces `event.key === '!'` on US layouts instead of `'1'`).
- Avoids colliding with macOS `Cmd+Shift+3/4/5` screenshot shortcuts because
  `metaKey` must be `false`.

### `WorkspaceShortcutsOptions`

| Option                      | Type                                | Default    | Description                                                                                                     |
| --------------------------- | ----------------------------------- | ---------- | --------------------------------------------------------------------------------------------------------------- |
| `target`                    | `Window \| Document \| HTMLElement` | `window`   | Event target for the `keydown` listener (when `window` is defined).                                             |
| `enableDefaultTabShortcuts` | `boolean`                           | `true`     | Registers default `Ctrl+Shift+Digit1..8` and `Ctrl+Shift+Digit9` tab shortcuts.                                 |
| `tabBindings`               | `Readonly<Record<number, string>>`  | -          | Overrides zero-based tab indices mapped to `KeyboardEvent.code` values used with `Ctrl+Shift`.                  |
| `lastTabBinding`            | `string`                            | `'Digit9'` | Overrides the `KeyboardEvent.code` value used with `Ctrl+Shift` to focus the last tab. Pass `''` to disable it. |
| `enableTabCycle`            | `boolean`                           | `false`    | Registers `workspace.cycleNextTab` and `workspace.cyclePreviousTab` commands (no default keybinding).           |
| `enableSpatialFocus`        | `boolean`                           | `false`    | Registers `workspace.focusPaneLeft`, `Right`, `Up`, and `Down` commands (no default keybinding).                |

Override conflict handling:

- In `tabBindings`, non-integer, negative, or empty-string entries are ignored.
  Assigning a `code` that was already mapped to another tab index or
  `lastTabBinding` reassigns that code to the new index.
- Setting `lastTabBinding: ''` disables `workspace.focusLastTab`. Setting it to
  a non-empty `code` removes any tab index previously mapped to that code.

### Editable Targets and Event Handling

The `keydown` listener skips handling when:

- `event.defaultPrevented` is already `true`
- the event target (checked via `event.composedPath?.()[0] ?? event.target`) is
  an `INPUT`, `TEXTAREA`, or `SELECT` element, has `isContentEditable === true`,
  is inside `[contenteditable]:not([contenteditable="false"])`, or has a
  `contenteditable` attribute other than `'false'`
- modifiers do not match `ctrlKey && shiftKey && !altKey && !metaKey`

When a matching command executes, `event.preventDefault()` and
`event.stopPropagation()` are called only if `registry.execute(...)` returns
`true`.

### Cleanup and Rollback

- Returns an idempotent `dispose()` callback that removes the `keydown`
  listener, detaches the layout `destroy` listener, and unregisters every
  command added by that call.
- Automatically invokes `dispose()` when `layout` emits `'destroy'` (or if
  `layout.isDestroyed` is observed during a keydown event).
- If `layout.isDestroyed` is already `true` when `registerWorkspaceShortcuts`
  is called, no listeners or commands are added and a no-op `() => {}` is
  returned.
- If command registration throws (for example, due to a duplicate command id in
  `registry`), commands already registered during that call are unregistered
  before the error is rethrown.

## Usage Example

```ts
import {
  CommandRegistry,
  StrelitLayout,
  cycleTab,
  focusAdjacentPane,
  focusLastTab,
  focusTabByIndex,
  registerWorkspaceShortcuts,
} from 'strelit-ui-kit';

const layout = new StrelitLayout(container);
const registry = new CommandRegistry();

// Opt-in shortcut registration with custom overrides and optional commands.
const dispose = registerWorkspaceShortcuts(layout, registry, {
  target: container,
  tabBindings: {
    0: 'Digit1',
    1: 'Digit2',
  },
  lastTabBinding: '', // Disable Ctrl+Shift+Digit9 last-tab shortcut.
  enableTabCycle: true,
  enableSpatialFocus: true,
});

// Direct headless calls:
focusTabByIndex(layout, 0);
focusLastTab(layout);
cycleTab(layout, 1);
focusAdjacentPane(layout, 'right');

// Invoke registered commands through the registry:
registry.execute('workspace.cycleNextTab', { layout });
registry.execute('workspace.focusPaneLeft', { layout });

// Remove listeners and unregister commands (also runs automatically on layout.destroy()).
dispose();
```
