# Changelog

## 2.0.0 (planned)

### Breaking changes

- A non-closable component can be popped out when its stack header exposes the
  popout button. In 1.x, any non-closable tab also hid the shared popout
  button for the entire stack. Set `header.popout: false` on the stack to
  preserve that behavior. Set `reorderEnabled: false` separately to disable tab dragging.
  See the [1.x to 2.0 migration guide](docs/migration/strelit-1-to-2.md).

### Fixes

- Return non-closable tabs to the live parent when the browser popout closes,
  including with `popInOnClose: false`. In a mixed stack, that setting still
  dismisses closable tabs.
- Honor component closability in `ComponentItem.close()`. Use
  `ContentItem.remove()` for explicit removal.

- Preserve hash-based routes when opening popout windows and recognize lookup
  keys in hash-route queries when bootstrapping a child window.
- Recalculate tab sizes after title changes and prevent overlap in narrow headers.
- Clamp stack content dimensions at zero and keep maximized stacks within
  their layout containers.
- Keep tab drag proxies within the layout's drag bounds.

## 1.0.0

First stable Strelit UI Kit release. See the
[1.0.0 release notes](https://github.com/dey-joydeep/strelit-ui-kit/releases/tag/v1.0.0).
