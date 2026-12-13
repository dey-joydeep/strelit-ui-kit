# Upgrade from Strelit UI Kit 1.x to 2.0

In Strelit UI Kit 1.x, applications could rely on
`isClosable: false` to suppress the header popout for a non-closable component.
In 2.0, closing, popping out, and dragging a tab have independent controls.

## Keep a component docked through the layout UI

In 1.x, an application could configure a single-component layout like this:

```typescript
const layoutConfig = {
  root: {
    type: 'component',
    componentType: 'inspector',
    isClosable: false,
  },
} satisfies LayoutConfig;
```

In 2.0, keep `isClosable: false` and hide the header popout explicitly.
Set `reorderEnabled: false` if the tab also needs to stay in place:

```typescript
const layoutConfig = {
  root: {
    type: 'component',
    componentType: 'inspector',
    isClosable: false,
    header: { popout: false },
    reorderEnabled: false,
  },
} satisfies LayoutConfig;
```

Both examples assume `LayoutConfig` is imported as a type and `inspector`
is a registered component. The root component is automatically wrapped in a
stack. For an explicitly configured stack, its header setting takes precedence.

In 1.x, any non-closable tab hid the shared popout button for the entire
stack, even when a closable tab was active. In 2.0, that button can appear
for either tab. Set `header.popout: false` on the stack to keep the shared
button hidden for every tab.

Review application code that opens popouts programmatically
if it also needs to respect a docking restriction. See the [popout guide](../popouts/index.md#header-controls)
for the full precedence rules.

Existing saved layouts use the same schema for these options. Review any saved
layouts that rely on closability alone to keep a component docked, and set the
header policy on the configuration before loading it. Layouts that already
resolve `header.popout` to `false` continue to hide that control.

## Keep viewport overlays outside the pane

The base stylesheet applies `contain: layout style` to `.lm_content` in 2.0.
This creates a stacking context for the pane and makes it the containing
block for fixed-position descendants. If a dialog or menu needs to be fixed
to the viewport or appear above other panes, render it outside the pane.
For example, mount it in a top-level overlay container under `document.body`
in the same window.

## Major-release review

`ComponentItem.close()` now honors `isClosable: false`. If your application
intentionally removes protected components through that method in 1.x, call
`ContentItem.remove()` for those explicit removals in 2.0.

Browser-window Close now returns non-closable tabs to the live parent even
when `popInOnClose` is `false`. In a mixed stack that setting dismisses
closable tabs and preserves the protected tabs in their relative order.
Explicit Dock returns the full stack. See the [closure matrix and recovery
limits](../popouts/index.md#closing-and-docking).

The scoped contract change lets a user move a component without granting
permission to close it. The first affected release is 2.0.0. The compatibility
disposition is to migrate consumers that relied on the 1.x behavior to the
explicit header and tab settings above. The
[historical 1.0 contract](../architecture/stable-contract-1.0.md) and
[product evolution policy](../architecture/product-evolution-policy.md) define
the release boundary and the active Bridge phase.

Regression coverage in
[`header-closability-drag-tests.ts`](../../test/specs/header-closability-drag-tests.ts)
exercises opening a non-closable component from the header, preserving its
closability in the child config, and controlling tab dragging through
`reorderEnabled`. [Popout tests](../../test/specs/popout-tests.ts) cover a
cached return and retry after a failed automatic return. The existing saved
layout schema and option defaults also support the 2.0 closure behavior.

See the [2.0.0 major-release review](../architecture/product-evolution-policy.md#200-major-release-review)
for the Bridge decision.
