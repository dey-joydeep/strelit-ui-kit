# Density System

Strelit UI Kit provides opt-in density presets (`compact`, `comfortable`, and
`spacious`) controlled by the `data-strelit-density` attribute. Setting the
attribute adjusts header height, tab sizing, control button size, close icon
size, and splitter visual thickness using CSS custom properties.

## Quick Start

Apply `data-strelit-density` to `<html>`, `<body>`, or a specific layout
container element:

```html
<!-- Global density -->
<html data-strelit-density="compact">
  ...
</html>

<!-- Or scoped to a single layout container -->
<div id="workspace" data-strelit-density="spacious"></div>
```

Valid preset values are `compact`, `comfortable`, and `spacious`.

## Density Token Table

Base defaults are defined on `:where(:root)` in
`src/less/strelit-base.less`. Built-in presets override the 9 tokens below when
`data-strelit-density` matches.

| Token                         | Unset Default      | `compact` | `comfortable` | `spacious` |
| ----------------------------- | ------------------ | --------- | ------------- | ---------- |
| `--strelit-header-height`     | `20px`<sup>1</sup> | `18px`    | `20px`        | `32px`     |
| `--strelit-tab-height`        | `14px`             | `12px`    | `14px`        | `24px`     |
| `--strelit-tab-font-size`     | `12px`<sup>1</sup> | `11px`    | `12px`        | `14px`     |
| `--strelit-tab-padding-x`     | `10px`             | `6px`     | `10px`        | `14px`     |
| `--strelit-tab-padding-right` | `25px`             | `20px`    | `25px`        | `28px`     |
| `--strelit-tab-gap`           | `2px`<sup>1</sup>  | `1px`     | `2px`         | `4px`      |
| `--strelit-control-size`      | `18px`             | `14px`    | `18px`        | `24px`     |
| `--strelit-close-tab-size`    | `11px`             | `9px`     | `11px`        | `13px`     |
| `--strelit-splitter-size`     | `5px`              | `3px`     | `5px`         | `8px`      |

<sup>1</sup> **Soda theme unset defaults**: when `strelit-soda-theme` is loaded
without `data-strelit-density`, it sets `--strelit-header-height: 28px`,
`--strelit-tab-gap: 0`, and `--strelit-tab-font-size: 13px`. Applying any
`data-strelit-density` preset overrides those values with the preset column
above.

You can further override any individual token in CSS on the same element or a
descendant.

## Live Runtime Switching

You can change `data-strelit-density` dynamically at runtime:

```ts
container.setAttribute('data-strelit-density', 'compact');
```

During initialisation, `LayoutManager.observeDensityChanges()` attaches a
`MutationObserver` with `attributes: true` and
`attributeFilter: ['data-strelit-density']` to:

1. the layout container element,
2. each `parentElement` ancestor up the DOM tree, and
3. `container.ownerDocument.documentElement`.

When `data-strelit-density` is added, modified, or removed on any observed
element (while the layout is initialised and not destroyed), `LayoutManager`
calls `updateRootSize(true)`. That forces a geometry recalculation across the
tree and emits `ComponentContainer.virtualRectingRequiredEvent` so virtual
components can update their bounding rects.

For each stack inside a `[data-strelit-density]` scope,
`Stack.getEffectiveHeaderSize()` reads the computed `width` (left/right-sided
headers) or `height` (top/bottom headers) of `.lm_header` instead of relying
solely on `layoutConfig.dimensions.headerHeight`.

### Runtime Observer Caveats

- **Ancestor reparenting**: the observed ancestor set is captured during
  initialisation. If the layout container is later reparented under a different
  DOM ancestor, mutations to `data-strelit-density` on the new ancestor are not
  automatically observed. Call `layout.updateRootSize(true)` after changing
  density on a reparented ancestor.
- **Shadow DOM**: the ancestor walk uses `parentElement`, which stops at a
  shadow root boundary. While `ownerDocument.documentElement` is still
  observed, changes on host elements above a shadow root are not observed by
  that walk.

## Container-Scoped Density and Drag Proxy Propagation

A `.lm_dragProxy` element may be attached outside the scoped layout container.
When a drag begins inside a layout with a matching `[data-strelit-density]`
ancestor (`container.closest('[data-strelit-density]')`),
`DragProxy.copyDensityScope()` propagates the scope by:

1. copying the `data-strelit-density` attribute from the closest matching
   ancestor onto `.lm_dragProxy`, and
2. copying the computed values of all 9 density custom properties from
   `getComputedStyle(layoutManager.container)` onto `.lm_dragProxy`:
   - `--strelit-header-height`
   - `--strelit-tab-height`
   - `--strelit-tab-font-size`
   - `--strelit-tab-padding-x`
   - `--strelit-tab-padding-right`
   - `--strelit-tab-gap`
   - `--strelit-control-size`
   - `--strelit-close-tab-size`
   - `--strelit-splitter-size`

During drag-mode sizing, `DragProxy` also measures the computed size of
`:scope > .lm_header` when inside a `[data-strelit-density]` scope so the
dragged component body matches the active header height.

### Drag Proxy Caveats

- If the layout container is detached, inside a Shadow DOM where
  `closest('[data-strelit-density]')` cannot cross the shadow boundary, or the
  drag proxy is placed in a cross-document context, `copyDensityScope()` either
  returns early (no matching host found) or cannot read the scoped custom
  properties. In those cases, the drag proxy falls back to unset/default
  styling and `layoutConfig.dimensions.headerHeight`.

## Custom Theme Contract

When `[data-strelit-density]` is active, `strelit-base.less` forces
`.lm_splitter` to `background: transparent !important` and renders the visible
splitter bar through `.lm_splitter::after`.

The `::after` background uses the following fallback chain:

- **Resting**:
  `var(--strelit-splitter-paint, var(--strelit-splitter-bg, transparent))`
- **Hover / dragging**:
  `var(--strelit-splitter-paint, var(--strelit-splitter-hover-bg, var(--strelit-splitter-bg, transparent)))`

Custom themes should define `--strelit-splitter-bg` and
`--strelit-splitter-hover-bg` (and optionally set `--strelit-splitter-paint`
on `.lm_splitter` and `.lm_splitter:hover, .lm_splitter.lm_dragging`, matching
the built-in themes) so splitter colors remain visible under density presets.

> **Note:** `--strelit-splitter-size` is **visual-only**. It sets the `height`
> (vertical splitter) or `width` (horizontal splitter) of `.lm_splitter::after`
> centered within the splitter element. It does not change the layout engine's
> logical splitter dimension (`layoutConfig.dimensions.borderWidth`).

## Disabling / Resetting

Remove the `data-strelit-density` attribute from the element (and ensure no
ancestor sets it):

```ts
container.removeAttribute('data-strelit-density');
```

Removing the attribute triggers the `MutationObserver`, calls
`updateRootSize(true)`, and restores the unset `:where(:root)` defaults
(including any active theme overrides such as Soda's `28px` header height and
`0` tab gap). Stack header geometry also returns to
`layoutConfig.dimensions.headerHeight`.
