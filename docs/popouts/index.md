# Using Popouts

## Header controls

In Strelit UI Kit 2.0, setting `isClosable: false` prevents users from closing
the component through the layout UI. The header popout button can still move
that component into a child window. Set `header.popout: false` to hide the
button. Strelit uses the first defined `popout` value when it creates a stack
header, in this order:

1. The stack's `header.popout`.
2. The component's `header.popout` if the stack starts with a single component, including an automatically wrapped component.
3. The layout's `header.popout`, which supplies the default.

Set the option on a multi-tab stack to hide its shared button for every tab.
Use the layout option as the default across stacks, and check for stack or
single-component overrides. Popout subwindows omit the header popout button.
The button targets the active component by default or the whole stack when
`settings.popoutWholeStack` is enabled.

The setting controls the UI. Application code can still use
`ContentItem.popout()` or `LayoutManager.createPopout()`. Component-level
`reorderEnabled: false` disables tab dragging independently and overrides the
layout's `settings.reorderEnabled` default. See the
[Strelit 1.x to 2.0 migration guide](../migration/strelit-1-to-2.md) for an example.

If you use registration binding, register all component types before
initializing the Strelit Layout instance in each child window.

## Closing and docking

Browser-window Close uses the live parent's `settings.popInOnClose` and the
latest available component closability from the child.

| Popout contents                 | `popInOnClose: false` (default)                                                     | `popInOnClose: true`   |
| ------------------------------- | ----------------------------------------------------------------------------------- | ---------------------- |
| One non-closable tab            | Docks the tab                                                                       | Docks the tab          |
| One closable tab                | Dismisses the tab                                                                   | Docks the tab          |
| A stack with both kinds of tabs | Docks the non-closable tabs in their relative order and dismisses the closable tabs | Docks the entire stack |

Strelit tries the original return location first and can dock into an empty
parent. When a child closes its own popouts on unload, their available
configurations also participate in the return. Strelit waits for open nested
windows whose contents will be returned. Reconstructing nested splits can
recalculate their pane sizes. If automatic docking fails,
the parent reports the error and retains
the return configuration. Use `BrowserPopout.popIn()` to retry. The return can
use the last cached configuration if the child is inaccessible. If a snapshot
fails, Strelit reports the error. A failing component state callback falls
back to that component's stored state while retaining current closability and
the rest of the snapshot. Strelit rolls back an active tab drag in the closing
layout before capturing its state. If a layout snapshot fails, Strelit retains
its cached content and uses conservative docking to preserve tabs whose
current closability is uncertain.
Changes made after the last successful snapshot can be lost.
A browser crash that destroys both windows also destroys the live workspace.

The Dock button returns the full popout. In-layout tab and stack Close
controls follow the current closability rules. In a child with one returnable
stack, closing its sole remaining tab docks it if the tab is closable.
Application code can explicitly remove content with `ContentItem.remove()` or
dismiss popouts with `BrowserPopout.close()` and
`LayoutManager.closeAllOpenPopouts()`. If individual dismissal leaves the
window open, a later browser Close uses the normal return rules. Layout replacement and parent shutdown
also follow their application-owned cleanup paths.

## Browser storage and cleanup

Strelit adds a `strelit-window` lookup key to the current page URL's query
string, preserving other query parameters and the fragment. The matching
`localStorage` entry holds the minified layout configuration as JSON,
including application-provided `componentState`. The child first checks the
URL query string, then falls back to the hash-route query when the key is
absent. It loads the entry, parses the JSON, and checks the configuration
during unminification and layout resolution.

Minification reduces size, and the lookup key identifies the storage entry.
JavaScript running on the same origin can read or modify the entry. Keep
credentials, tokens, and sensitive user data out of `componentState`. Store
UI preferences or non-sensitive identifiers there and fetch protected data
through your application's authenticated API.

The entry stays available across child reloads. Strelit removes it when the
browser blocks the window or when it finishes handling window closure,
including after a successful pop-in. A failed automatic return keeps the entry
available for cleanup after a retry. If a child survives disposal of the
parent layout, Strelit can use a detached listener to clean up after the child
closes. An interrupted session can leave the entry in browser storage longer
than the lifetime of the window.

Popouts are automatically closed when the page unloads because `closePopoutsOnUnload` defaults to `true`. Set `settings.closePopoutsOnUnload` to `false` only when the application will manage popout lifetime itself, for example by calling `LayoutManager.closeAllOpenPopouts()` explicitly.

Popout examples are available in the `standard` and `tabDropdown` layouts within the apitest application.

## Events

EventHub can be used to broadcast messages and events to every other window in
the layout tree. The sending layout does not receive its own broadcast. The
LayoutManager.eventHub.emitUserBroadcast() function is used to broadcast
messages. Messages can be received by listening to “userBroadcast” events. For
example:

```typescript
layoutManager.eventHub.on(
  'userBroadcast',
  (...ev: EventEmitterUnknownParams) => {
    // respond to user broadcast event
  },
);
```

See event-component.ts in apitest for a complete example of broadcasting user messages.

## Limitations

- The EventHub is restricted to `userBroadcast` events, other event types will not be broadcasted between windows.
- This means the you have to take care of propagating state changes between windows yourself.
