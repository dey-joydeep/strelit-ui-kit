# Overflow-Aware Toolbar

`StrelitOverflowToolbar` is a zero-dependency toolbar primitive that
automatically collapses lower-priority or rightmost action buttons into an
accessible dropdown overflow menu when horizontal space is constrained, and
restores them as the container grows.

All types and classes documented here are exported from the package root
(`strelit-ui-kit`).

## Types

### `OverflowToolbarItem`

| Property    | Type                                                                      | Default  | Description                                                                                           |
| ----------- | ------------------------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------- |
| `id`        | `string`                                                                  | required | Unique non-empty item identifier. Empty or duplicate ids throw an `Error`.                            |
| `label`     | `string`                                                                  | required | Visible label rendered inside the button and overflow menu item.                                      |
| `ariaLabel` | `string`                                                                  | -        | Optional accessible label overriding `label`.                                                         |
| `title`     | `string`                                                                  | -        | Optional tooltip title.                                                                               |
| `icon`      | `string`                                                                  | -        | Optional text/symbol icon rendered before the label with `aria-hidden="true"`.                        |
| `className` | `string`                                                                  | -        | Optional CSS class name(s) added to both the inline button and the overflow menu item.                |
| `disabled`  | `boolean`                                                                 | `false`  | Disables interaction and sets `aria-disabled="true"` when `true`.                                     |
| `priority`  | `number`                                                                  | `0`      | Higher-priority items remain visible longer when space is constrained. Ties collapse rightmost first. |
| `onSelect`  | `(item: OverflowToolbarItem, event: MouseEvent \| KeyboardEvent) => void` | -        | Optional callback invoked when the item is activated.                                                 |

### `OverflowToolbarOptions`

| Option              | Type                                                                      | Default                                   | Description                                                                |
| ------------------- | ------------------------------------------------------------------------- | ----------------------------------------- | -------------------------------------------------------------------------- |
| `items`             | `readonly OverflowToolbarItem[]`                                          | -                                         | Optional initial toolbar items.                                            |
| `ariaLabel`         | `string`                                                                  | `'Toolbar'`                               | Accessible label for the root `role="toolbar"` container.                  |
| `overflowLabel`     | `string`                                                                  | `'More actions'`                          | Accessible label and tooltip `title` for the overflow trigger button.      |
| `overflowMenuLabel` | `string`                                                                  | `options.overflowLabel ?? 'More actions'` | Accessible label for the overflow dropdown `role="menu"` container.        |
| `className`         | `string`                                                                  | -                                         | Additional CSS class name(s) added to the root `.strelit-toolbar` element. |
| `onSelect`          | `(item: OverflowToolbarItem, event: MouseEvent \| KeyboardEvent) => void` | -                                         | Callback invoked whenever any enabled item is activated.                   |
| `onOverflowChange`  | `(overflowItems: readonly OverflowToolbarItem[]) => void`                 | -                                         | Callback invoked whenever the set of overflowed items changes.             |
| `document`          | `Document`                                                                | `document`                                | Optional `Document` used for node creation and outside-click listeners.    |
| `window`            | `Window`                                                                  | `doc.defaultView ?? window`               | Optional `Window` used for `ResizeObserver` lookup and resize fallback.    |

## `StrelitOverflowToolbar`

The root element is `<div class="strelit-toolbar" role="toolbar">` containing:

- `.strelit-toolbar__items`: inline action buttons (`.strelit-toolbar__item`).
- `.strelit-toolbar__overflow-trigger`: ellipsis `<button type="button">` with
  `aria-haspopup="menu"`, `aria-expanded`, and `aria-controls` pointing to the
  dropdown menu id. Hidden when no items overflow.
- `.strelit-toolbar__menu`: dropdown `<div role="menu">` holding overflowed
  action buttons (`.strelit-toolbar__menu-item` with `role="menuitem"`).

### Properties and Methods

- `element: HTMLElement` (readonly): root `.strelit-toolbar` DOM element.
- `mount(container: HTMLElement): this`: appends `element` to `container`, runs
  `updateLayout()`, and returns `this`.
- `setItems(items: readonly OverflowToolbarItem[]): void`: validates and
  replaces all items, rebuilds buttons, and recalculates overflow.
- `addItem(item: OverflowToolbarItem, index?: number): void`: validates and
  inserts a single item at `index` (or at the end when omitted or past the
  end), then recalculates overflow.
- `updateItem(id: string, patch: Partial<Omit<OverflowToolbarItem, 'id'>>): boolean`:
  patches an existing item by id and recalculates overflow. Returns `false` if
  no item matches.
- `removeItem(id: string): boolean`: removes an item by id and recalculates
  overflow. Returns `false` if no item matches.
- `getItems(): readonly OverflowToolbarItem[]`: returns all configured items in
  insertion order.
- `getVisibleItems(): readonly OverflowToolbarItem[]`: returns items currently
  rendered inline.
- `getOverflowItems(): readonly OverflowToolbarItem[]`: returns items currently
  collapsed into the overflow menu.
- `isMenuOpen(): boolean`: returns whether the overflow menu is open.
- `openMenu(focusIndex = 0): void`: opens the overflow menu (when at least one
  item has overflowed), sets `aria-expanded="true"`, moves roving `tabIndex` to
  the trigger, and focuses the enabled menu item at clamped `focusIndex`.
- `closeMenu(restoreFocus = false): void`: closes the menu and sets
  `aria-expanded="false"`. When `restoreFocus` is `true` and the trigger is
  visible, restores roving `tabIndex` and focus to the trigger button.
- `toggleMenu(): void`: opens the menu if closed, or closes it with
  `restoreFocus = true` if open.
- `refresh(): void`: alias for `updateLayout()`.
- `updateLayout(): void`: measures available container width and collapses
  overflowing items into the dropdown menu.
- `destroy(): void`: idempotent teardown. Closes any open menu without
  restoring focus, disconnects `ResizeObserver`, removes `resize`, `keydown`,
  `click`, and outside-event listeners, clears internal state, and removes
  `element` from the DOM.

## Collapse Order (`priority` and Rightmost Tie-Break)

During `updateLayout()`, all inline buttons and the overflow trigger are
temporarily unhidden within a single synchronous tick to measure their widths
along with `columnGap`/`gap` and container horizontal padding. If the combined
width of all items fits within the available width, the overflow menu stays
hidden.

When items exceed available width, space is reserved for the overflow trigger
plus root gap, and collapse candidates are sorted by:

```ts
.sort((a, b) => a.priority - b.priority || b.index - a.index)
```

- Lowest `priority` collapses first (default `priority` is `0`).
- Ties in `priority` collapse **rightmost first** (`b.index - a.index`).
- Both inline and overflow menu lists preserve the original insertion order.
- `onOverflowChange` fires only when the ordered list of overflowed item ids
  changes.

If the toolbar element is not connected to the DOM or its available width is
`<= 0`, no items are collapsed into overflow.

## Resize Observation

In the constructor, `StrelitOverflowToolbar` resolves `ResizeObserver` from
`window.ResizeObserver` (or the global `ResizeObserver`). If available, it
observes `this.element` and calls `updateLayout()` on resize. When
`ResizeObserver` is not available, it falls back to listening for the `window`
`resize` event.

Both are cleaned up in `destroy()`.

## Keyboard Navigation and Roving `tabIndex`

### Inline Toolbar (`role="toolbar"`)

One enabled control (visible inline button or visible overflow trigger) holds
`tabIndex = 0`; all others hold `tabIndex = -1`.

| Key          | Behavior                                                                 |
| ------------ | ------------------------------------------------------------------------ |
| `ArrowRight` | Moves roving `tabIndex` and focus to the next focusable control (wraps). |
| `ArrowLeft`  | Moves roving `tabIndex` and focus to the previous control (wraps).       |
| `Home`       | Moves roving `tabIndex` and focus to the first focusable control.        |
| `End`        | Moves roving `tabIndex` and focus to the last focusable control.         |
| `ArrowDown`  | When focused on the overflow trigger, opens the menu at index `0`.       |
| `Escape`     | When the overflow menu is open, closes it and restores focus to trigger. |

### Overflow Menu (`role="menu"`)

| Key           | Behavior                                                                 |
| ------------- | ------------------------------------------------------------------------ |
| `ArrowDown`   | Focuses the next enabled menu item (wraps).                              |
| `ArrowUp`     | Focuses the previous enabled menu item (wraps).                          |
| `Home`        | Focuses the first enabled menu item.                                     |
| `End`         | Focuses the last enabled menu item.                                      |
| `Enter` / ` ` | Activates the focused enabled item, closes the menu, and restores focus. |
| `Escape`      | Closes the menu and restores focus to the overflow trigger.              |
| `Tab`         | Closes the menu and restores focus to the overflow trigger.              |

Pointer events (`pointerdown` or `click`) outside `this.element` close the menu
without stealing focus (`closeMenu(false)`).

### Focus Preservation

When the overflow menu is open and rebuilt during `updateLayout()` (for example,
after `updateItem`, `addItem`, or a resize that changes overflow items), the
toolbar tracks the currently focused menu item's `dataset.itemId` and restores
focus after rebuild:

1. If the same item id is still in the menu and enabled, focus returns to it.
2. Otherwise, focus moves to the first enabled menu item.
3. If no enabled menu items remain and the trigger is visible, roving
   `tabIndex` and focus move to the overflow trigger.

When an item is activated from the overflow menu, `closeMenu(true)` runs before
`item.onSelect` and `options.onSelect` so focus returns to the trigger cleanly.

## Usage Example

```ts
import {
  StrelitOverflowToolbar,
  type OverflowToolbarItem,
} from 'strelit-ui-kit';

const container = document.getElementById('toolbar-host')!;

const items: OverflowToolbarItem[] = [
  { id: 'save', label: 'Save', priority: 10 },
  { id: 'undo', label: 'Undo', priority: 5 },
  { id: 'redo', label: 'Redo', priority: 5 },
  { id: 'export', label: 'Export', priority: 1 },
  { id: 'settings', label: 'Settings', priority: 0 },
];

const toolbar = new StrelitOverflowToolbar({
  ariaLabel: 'Document actions',
  overflowLabel: 'More actions',
  items,
  onSelect: (item) => {
    console.log('Selected:', item.id);
  },
  onOverflowChange: (overflowItems) => {
    console.log(
      'Overflowed:',
      overflowItems.map((item) => item.id),
    );
  },
}).mount(container);

// Dynamically update an item:
toolbar.updateItem('save', { disabled: true });

// Force a layout recalculation after external style changes:
toolbar.refresh();

// Cleanup listeners, ResizeObserver, and DOM nodes:
toolbar.destroy();
```
