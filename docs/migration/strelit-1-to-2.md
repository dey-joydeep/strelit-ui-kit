# Upgrade from Strelit UI Kit 1.x to 2.x

Upgrade the npm package with `npm install strelit-ui-kit@^2`. If you use
`@strelit/core` from JSR, upgrade it and your npm stylesheet assets to the
same 2.x version. Back up any saved layouts before updating your application.

Review how your application keeps tabs docked, closes protected components,
and places overlays before testing the upgrade.

In Strelit UI Kit 1.x, applications could rely on
`isClosable: false` to suppress the header popout for a non-closable component.
In 2.0, closing, popping out, and dragging a tab have independent controls.

## Keep a component docked through the layout UI

In 1.x, an application could configure a single-component layout like this:

```typescript
import type { LayoutConfig } from 'strelit-ui-kit';

const layoutConfig = {
  root: {
    type: 'component',
    componentType: 'inspector',
    isClosable: false,
  },
} satisfies LayoutConfig;
```

In 2.x, keep `isClosable: false` and hide the header popout explicitly.

```typescript
import type { LayoutConfig } from 'strelit-ui-kit';

const layoutConfig = {
  root: {
    type: 'component',
    componentType: 'inspector',
    isClosable: false,
    header: { popout: false },
  },
} satisfies LayoutConfig;
```

Register `inspector` before calling `layout.loadLayout(layoutConfig)`.
Set `reorderEnabled: false` on the component if the tab also needs to stay in
place. Strelit wraps the root component in a stack. For an explicitly
configured stack, its header setting takes precedence.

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

## Close or remove a protected component

`ComponentItem.close()` now honors `isClosable: false`. If your application
intentionally removes protected components through that method in 1.x, call
`ContentItem.remove()` for those explicit removals in 2.0.

```typescript
import type { ComponentItem } from 'strelit-ui-kit';

function removeInspector(inspector: ComponentItem): void {
  inspector.remove();
}
```

## Check what returns when a popout closes

Browser-window Close now returns non-closable tabs to the live parent even
when `popInOnClose` is `false`. In a mixed stack that setting dismisses
closable tabs and preserves the protected tabs in their relative order.
Explicit Dock returns the full stack. See the [closure matrix and recovery
limits](../popouts/index.md#closing-and-docking).

## Verify the upgrade

1. Load a saved layout and check that a protected tab stays docked when its
   stack has `header.popout: false`. Save and reopen the layout to verify the policy.
2. Close a popout through the browser window and confirm protected tabs return
   to the parent. Try the explicit Dock control separately.
3. Open any viewport-level dialogs or menus and confirm they still appear above
   adjacent panes.

## Major-release review

Regression coverage in
[`header-closability-drag-tests.ts`](../../test/specs/header-closability-drag-tests.ts)
exercises opening a non-closable component from the header, preserving its
closability in the child config, and controlling tab dragging through
`reorderEnabled`. [Popout tests](../../test/specs/popout-tests.ts) cover a
cached return and retry after a failed automatic return. The existing saved
layout schema and option defaults also support the 2.0 closure behavior.

See the [2.0.0 major-release review](../architecture/product-evolution-policy.md#200-major-release-review)
for the Bridge decision.
