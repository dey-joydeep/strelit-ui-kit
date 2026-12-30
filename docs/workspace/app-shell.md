# App Shell Primitives

Strelit UI Kit provides lightweight, zero-dependency DOM primitives for framing
a docking workspace inside a CSS grid shell:

- `StrelitAppShell`: grid container with top header, left or right activity
  rail, caller-owned center content region, and bottom status bar.
- `StrelitHeader`: accessible `<header role="banner">` landmark with `start`,
  `center`, and `end` slots.
- `StrelitActivityRail`: accessible vertical `<nav role="navigation">` rail
  with roving keyboard navigation, active state tracking, badges, and
  left/right placement.
- `StrelitStatusBar`: accessible `<footer role="contentinfo">` landmark with
  `start`, `center`, and `end` slots plus keyed item management.

All types and classes documented here are exported from the package root
(`strelit-ui-kit`).

## Shared Types

```ts
type StrelitDensity = 'compact' | 'comfortable' | 'spacious';
type StrelitShellSlot = 'start' | 'center' | 'end';
type StrelitActivityRailPosition = 'left' | 'right';
type StrelitSlotContent = HTMLElement | Node | string;
```

String values passed as `StrelitSlotContent` are converted to text nodes via
`document.createTextNode(...)`.

## `StrelitAppShell`

`StrelitAppShell` renders a `.strelit-app-shell` CSS grid with named template
areas:

```css
grid-template-areas:
  'header header header'
  'rail-left content rail-right'
  'status status status';
```

### `StrelitAppShellOptions`

| Option                   | Type                  | Default                                        | Description                                                                                              |
| ------------------------ | --------------------- | ---------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `container`              | `HTMLElement`         | -                                              | Optional parent element into which the shell root is appended.                                           |
| `document`               | `Document`            | `options.container?.ownerDocument ?? document` | Document used to create DOM nodes. Throws if no document is available.                                   |
| `className`              | `string`              | -                                              | Optional extra whitespace-delimited CSS class name(s) applied to `.strelit-app-shell`.                   |
| `density`                | `StrelitDensity`      | -                                              | Optional initial density mode applied via `data-strelit-density`.                                        |
| `header`                 | `StrelitHeader`       | -                                              | Optional header primitive placed in the top shell slot.                                                  |
| `activityRail`           | `StrelitActivityRail` | -                                              | Optional activity rail primitive placed on the left or right edge.                                       |
| `content`                | `HTMLElement`         | -                                              | Optional caller-owned content element mounted inside `.strelit-app-shell__content`.                      |
| `statusBar`              | `StrelitStatusBar`    | -                                              | Optional status bar primitive placed in the bottom shell slot.                                           |
| `destroyOwnedPrimitives` | `boolean`             | `true`                                         | Whether `destroy()` also calls `destroy()` on attached header, activity rail, and status bar primitives. |

### Properties and Methods

- `element: HTMLElement` (readonly): root `.strelit-app-shell` grid element.
- `contentElement: HTMLElement` (readonly): `.strelit-app-shell__content`
  wrapper element hosting the caller-owned content node.
- `isDestroyed: boolean` (getter): whether `destroy()` has been called.
- `density: StrelitDensity | undefined` (getter): current density mode, if
  explicitly set.
- `setDensity(density: StrelitDensity | undefined): void`: sets or removes the
  `data-strelit-density` attribute on `element`.
- `setHeader(header: StrelitHeader | undefined): void`: attaches or detaches
  the header primitive (inserted before `element.firstChild`).
- `setActivityRail(rail: StrelitActivityRail | undefined): void`: attaches or
  detaches the activity rail primitive (inserted before `contentElement`).
- `setContent(content: HTMLElement | undefined): void`: mounts or detaches the
  caller-owned center content element. Detaching never destroys the
  caller-owned element.
- `setStatusBar(statusBar: StrelitStatusBar | undefined): void`: attaches or
  detaches the status bar primitive (appended to `element`).
- `destroy(): void`: idempotent teardown. Detaches caller-owned content
  without destroying it. When `destroyOwnedPrimitives` is `true` (default),
  calls `destroy()` on attached `header`, `activityRail`, and `statusBar`; when
  `false`, only removes their DOM elements from the shell. Removes `element`
  from the DOM.

### Density Propagation

Calling `setDensity('compact' | 'comfortable' | 'spacious')` (or passing
`options.density`) sets `data-strelit-density` on the `.strelit-app-shell` root
element. Because the shell wraps the layout container, the attribute cascades
into both the `--strelit-shell-*` tokens and any nested `StrelitLayout` inside
`contentElement` (see [Density System](../styles/density-system.md)). Passing
`undefined` removes `data-strelit-density`.

## `StrelitHeader`

`StrelitHeader` renders `<header class="strelit-header" role="banner">` with
three flex slot containers: `.strelit-header__start`,
`.strelit-header__center`, and `.strelit-header__end` (each also has
`.strelit-header__slot`).

### `StrelitHeaderOptions`

| Option      | Type                                                  | Default    | Description                                               |
| ----------- | ----------------------------------------------------- | ---------- | --------------------------------------------------------- |
| `document`  | `Document`                                            | `document` | Document used to create DOM nodes.                        |
| `ariaLabel` | `string`                                              | -          | Optional `aria-label` applied to the `<header>` landmark. |
| `className` | `string`                                              | -          | Optional extra whitespace-delimited CSS class name(s).    |
| `start`     | `StrelitSlotContent \| readonly StrelitSlotContent[]` | -          | Initial content for the `'start'` slot.                   |
| `center`    | `StrelitSlotContent \| readonly StrelitSlotContent[]` | -          | Initial content for the `'center'` slot.                  |
| `end`       | `StrelitSlotContent \| readonly StrelitSlotContent[]` | -          | Initial content for the `'end'` slot.                     |

### Properties and Methods

- `element: HTMLElement` (readonly): root `<header>` landmark element.
- `isDestroyed: boolean` (getter): whether `destroy()` has been called.
- `getSlot(slot: StrelitShellSlot): HTMLElement`: returns the slot container
  element.
- `setSlot(slot: StrelitShellSlot, content?: StrelitSlotContent | readonly StrelitSlotContent[]): void`:
  replaces all contents of `slot`.
- `appendToSlot(slot: StrelitShellSlot, content: StrelitSlotContent): void`:
  appends a single node or text node to `slot`.
- `clearSlot(slot: StrelitShellSlot): void`: removes all contents from `slot`.
- `destroy(): void`: idempotent teardown. Clears all slots and removes
  `element` from the DOM.

## `StrelitActivityRail`

`StrelitActivityRail` renders
`<nav class="strelit-activity-rail" role="navigation">` containing a vertical
list (`.strelit-activity-rail__items`) of `<button type="button">` items
(`.strelit-activity-rail__item`).

### `StrelitActivityRailItem`

| Property      | Type                                                                    | Default  | Description                                                                                                        |
| ------------- | ----------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------ |
| `id`          | `string`                                                                | required | Unique non-empty identifier for the item. Empty or duplicate ids throw an `Error`.                                 |
| `label`       | `string`                                                                | required | Accessible `aria-label` (and fallback visible text when `icon` is omitted).                                        |
| `icon`        | `string \| HTMLElement`                                                 | -        | Optional text/symbol icon or DOM element rendered inside `.strelit-activity-rail__icon` with `aria-hidden="true"`. |
| `badge`       | `string \| number`                                                      | -        | Optional badge rendered inside `.strelit-activity-rail__badge`. Empty string hides it.                             |
| `disabled`    | `boolean`                                                               | `false`  | Disables the button and skips it during keyboard navigation and selection.                                         |
| `active`      | `boolean`                                                               | `false`  | Marks the item initially active (the first enabled active item wins if multiple match).                            |
| `title`       | `string`                                                                | `label`  | Optional tooltip text; defaults to `label`.                                                                        |
| `ariaCurrent` | `'page' \| 'step' \| 'location' \| 'date' \| 'time' \| 'true' \| false` | `'page'` | Token applied to `aria-current` while active. Pass `false` to omit `aria-current`.                                 |

### `StrelitActivityRailOptions`

| Option      | Type                                                  | Default           | Description                                                                      |
| ----------- | ----------------------------------------------------- | ----------------- | -------------------------------------------------------------------------------- |
| `document`  | `Document`                                            | `document`        | Document used to create DOM nodes.                                               |
| `ariaLabel` | `string`                                              | `'Activity rail'` | Accessible label applied to the `<nav>` landmark.                                |
| `position`  | `StrelitActivityRailPosition` (`'left' \| 'right'`)   | `'left'`          | Side of the shell where the rail sits (`data-position` and modifier class).      |
| `className` | `string`                                              | -                 | Optional extra whitespace-delimited CSS class name(s).                           |
| `items`     | `readonly StrelitActivityRailItem[]`                  | -                 | Initial list of activity rail items.                                             |
| `activeId`  | `string`                                              | -                 | Initially active item id (overrides item-level `active` when provided).          |
| `onSelect`  | `(id: string, item: StrelitActivityRailItem) => void` | -                 | Invoked when an enabled item is selected via pointer click, `Enter`, or `Space`. |

### Placement (`position: 'left' | 'right'`)

Setting `position` (via `options.position` or `setPosition(position)`) sets
`element.dataset.position` and toggles `.strelit-activity-rail--left` or
`.strelit-activity-rail--right`. The `--right` modifier moves the rail to the
`rail-right` grid area and swaps its border from `border-right` to
`border-left`.

### ARIA State (`aria-pressed` and `aria-current`)

Every rail button sets `aria-pressed="true"` when active and
`aria-pressed="false"` otherwise. In addition, the active button sets
`aria-current` to `item.ariaCurrent ?? 'page'`, unless `item.ariaCurrent` is
`false` (in which case `aria-current` is omitted). Inactive buttons remove
`aria-current`.

### Keyboard Navigation and Roving `tabIndex`

Only one enabled button has `tabIndex = 0` at a time (the active enabled item,
or the first enabled item when none is active); all other buttons have
`tabIndex = -1`.

| Key                        | Behavior                                                                |
| -------------------------- | ----------------------------------------------------------------------- |
| `ArrowDown`                | Moves roving `tabIndex` and focus to the next enabled item (wraps).     |
| `ArrowUp`                  | Moves roving `tabIndex` and focus to the previous enabled item (wraps). |
| `Home`                     | Moves roving `tabIndex` and focus to the first enabled item.            |
| `End`                      | Moves roving `tabIndex` and focus to the last enabled item.             |
| `Enter` / ` ` / `Spacebar` | Activates the focused enabled item and invokes `onSelect`.              |

### Properties and Methods

- `element: HTMLElement` (readonly): root `<nav>` landmark element.
- `isDestroyed: boolean` (getter): whether `destroy()` has been called.
- `position: StrelitActivityRailPosition` (getter): current placement side.
- `activeId: string | undefined` (getter): currently active item id, if any.
- `setPosition(position: StrelitActivityRailPosition): void`: updates side
  placement.
- `setItems(items: readonly StrelitActivityRailItem[]): void`: validates and
  replaces all items, preserving the current `activeId` if it still exists and
  is enabled (otherwise falls back to the first enabled item with `active: true`).
- `getItems(): readonly StrelitActivityRailItem[]`: returns a shallow snapshot
  of current items with `active` reflecting `activeId`.
- `setActive(id: string | undefined): boolean`: sets the active item or clears
  selection with `undefined`. Returns `false` if the target does not exist or
  is disabled.
- `setBadge(id: string, badge: string | number | undefined): boolean`: updates
  or removes the badge on an existing item.
- `setDisabled(id: string, disabled: boolean): boolean`: updates disabled state;
  disabling the currently active item clears `activeId`.
- `destroy(): void`: idempotent teardown. Removes `click` and `keydown`
  listeners, clears items and internal maps, resets `activeId`, and removes
  `element` from the DOM.

## `StrelitStatusBar`

`StrelitStatusBar` renders `<footer class="strelit-status-bar" role="contentinfo">`
with `start`, `center`, and `end` slots (`.strelit-status-bar__slot` and
`.strelit-status-bar__<slot>`) and keyed item helpers.

### `StrelitStatusBarItem`

| Property    | Type                 | Default   | Description                                                               |
| ----------- | -------------------- | --------- | ------------------------------------------------------------------------- |
| `id`        | `string`             | required  | Unique non-empty identifier used to update or remove the item.            |
| `content`   | `StrelitSlotContent` | required  | Content rendered inside the `.strelit-status-bar__item` `<span>` wrapper. |
| `slot`      | `StrelitShellSlot`   | `'start'` | Target slot for placement.                                                |
| `title`     | `string`             | -         | Optional tooltip text.                                                    |
| `ariaLabel` | `string`             | -         | Optional accessible label.                                                |
| `className` | `string`             | -         | Optional extra whitespace-delimited CSS class name(s).                    |

### `StrelitStatusBarOptions`

| Option      | Type                                                  | Default    | Description                                               |
| ----------- | ----------------------------------------------------- | ---------- | --------------------------------------------------------- |
| `document`  | `Document`                                            | `document` | Document used to create DOM nodes.                        |
| `ariaLabel` | `string`                                              | -          | Optional `aria-label` applied to the `<footer>` landmark. |
| `className` | `string`                                              | -          | Optional extra whitespace-delimited CSS class name(s).    |
| `items`     | `readonly StrelitStatusBarItem[]`                     | -          | Initial keyed status bar items.                           |
| `start`     | `StrelitSlotContent \| readonly StrelitSlotContent[]` | -          | Initial content for the `'start'` slot.                   |
| `center`    | `StrelitSlotContent \| readonly StrelitSlotContent[]` | -          | Initial content for the `'center'` slot.                  |
| `end`       | `StrelitSlotContent \| readonly StrelitSlotContent[]` | -          | Initial content for the `'end'` slot.                     |

### Properties and Methods

- `element: HTMLElement` (readonly): root `<footer>` landmark element.
- `isDestroyed: boolean` (getter): whether `destroy()` has been called.
- `getSlot(slot: StrelitShellSlot): HTMLElement`: returns the slot container.
- `setSlot(slot: StrelitShellSlot, content?: StrelitSlotContent | readonly StrelitSlotContent[]): void`:
  replaces all contents of `slot` and removes tracked keyed items belonging to
  that slot.
- `setItem(item: StrelitStatusBarItem): void`: inserts or updates a keyed item.
  Throws if `item.id` is empty/whitespace. Moves the item if `slot` changes.
- `removeItem(id: string): boolean`: removes a keyed item by id. Returns `true`
  if it existed.
- `hasItem(id: string): boolean`: returns whether a keyed item is present.
- `clearItems(): void`: removes all keyed status bar items.
- `destroy(): void`: idempotent teardown. Clears tracked items and all slots,
  then removes `element` from the DOM.

## CSS Custom Properties (`--strelit-shell-*`)

Defaults are defined on `:where(:root)` in `src/less/strelit-base.less`. Density
presets override the 7 sizing and typography tokens below when
`data-strelit-density` is set.

| Token                              | Unset Default                                     | `compact` | `comfortable` | `spacious` |
| ---------------------------------- | ------------------------------------------------- | --------- | ------------- | ---------- |
| `--strelit-shell-header-height`    | `40px`                                            | `32px`    | `40px`        | `48px`     |
| `--strelit-shell-rail-width`       | `48px`                                            | `44px`    | `48px`        | `56px`     |
| `--strelit-shell-status-height`    | `24px`                                            | `20px`    | `24px`        | `28px`     |
| `--strelit-shell-padding-x`        | `12px`                                            | `8px`     | `12px`        | `16px`     |
| `--strelit-shell-gap`              | `8px`                                             | `4px`     | `8px`         | `12px`     |
| `--strelit-shell-font-size`        | `13px`                                            | `12px`    | `13px`        | `14px`     |
| `--strelit-shell-status-font-size` | `12px`                                            | `11px`    | `12px`        | `13px`     |
| `--strelit-shell-bg`               | `transparent`                                     | -         | -             | -          |
| `--strelit-shell-fg`               | `inherit`                                         | -         | -             | -          |
| `--strelit-shell-border-color`     | `var(--strelit-transition-border-color, #555555)` | -         | -             | -          |
| `--strelit-shell-hover-bg`         | `rgba(128, 128, 128, 0.16)`                       | -         | -             | -          |
| `--strelit-shell-active-bg`        | `var(--strelit-tab-focused-bg, #354be3)`          | -         | -             | -          |
| `--strelit-shell-active-fg`        | `#ffffff`                                         | -         | -             | -          |
| `--strelit-shell-badge-bg`         | `var(--strelit-tab-focused-bg, #354be3)`          | -         | -             | -          |
| `--strelit-shell-badge-fg`         | `#ffffff`                                         | -         | -             | -          |

> **Note:** When customizing `--strelit-shell-bg`, always pair it with an
> explicit `--strelit-shell-fg` (and check `--strelit-shell-active-bg` /
> `--strelit-shell-active-fg` and `--strelit-shell-badge-bg` /
> `--strelit-shell-badge-fg`) because the default foreground is `inherit` and
> may lose contrast against a custom background.

## Usage Example

```ts
import {
  StrelitActivityRail,
  StrelitAppShell,
  StrelitHeader,
  StrelitLayout,
  StrelitStatusBar,
} from 'strelit-ui-kit';

const mount = document.getElementById('app')!;
const layoutHost = document.createElement('div');
layoutHost.style.width = '100%';
layoutHost.style.height = '100%';

const header = new StrelitHeader({
  ariaLabel: 'Workspace header',
  start: 'Strelit Workspace',
  end: 'Ready',
});

const activityRail = new StrelitActivityRail({
  ariaLabel: 'Primary navigation',
  position: 'left',
  activeId: 'explorer',
  items: [
    { id: 'explorer', label: 'Explorer', icon: 'E' },
    { id: 'search', label: 'Search', icon: 'S', badge: 3 },
    { id: 'settings', label: 'Settings', icon: 'G', disabled: true },
  ],
  onSelect: (id) => {
    statusBar.setItem({ id: 'view', content: `View: ${id}`, slot: 'start' });
  },
});

const statusBar = new StrelitStatusBar({
  ariaLabel: 'Workspace status',
  items: [
    { id: 'view', content: 'View: explorer', slot: 'start' },
    { id: 'branch', content: 'main', slot: 'end' },
  ],
});

const shell = new StrelitAppShell({
  container: mount,
  density: 'comfortable',
  header,
  activityRail,
  content: layoutHost,
  statusBar,
});

const layout = new StrelitLayout(layoutHost);

// Cleanup: destroy layout first; shell.destroy() also destroys owned header,
// rail, and status bar when destroyOwnedPrimitives is true (default), while
// leaving layoutHost intact.
layout.destroy();
shell.destroy();
```
