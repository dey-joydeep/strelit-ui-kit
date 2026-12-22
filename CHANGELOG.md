# Changelog

## 2.1.0

### Features

- The API Workbench has a searchable command palette. Open it with
  `Cmd+K` on macOS, `Ctrl+K` on other platforms, or the sidebar button.

### Packaging

- The npm package has zero runtime dependencies. Existing CJS, ESM, and browser
  script consumers can use the same imports and global. The JavaScript target
  stays ES2020, with support for the latest Chrome and Firefox, the latest two
  major releases of Edge, Safari, and iOS, and Firefox ESR.

### Deprecated

- The raw `strelit-ui-kit/dist/less/*` and `strelit-ui-kit/dist/scss/*`
  stylesheet imports are deprecated and remain available throughout 2.x.
  Migrate to the compiled base and theme CSS with `--strelit-*` custom
  properties. See the [stylesheet migration guide](https://github.com/dey-joydeep/strelit-ui-kit/blob/main/docs/migration/stylesheet-imports.md).
  Removal requires maintainer approval for a future major release.

### Migration

- The Golden Layout migration tool rewrites known stylesheet imports to assets
  that ship in the npm package, preserves query and hash suffixes, and reports
  unsupported imports for manual review.

## 2.0.0

### Breaking changes

- A non-closable component can be popped out when its stack header exposes the
  popout button. In 1.x, any non-closable tab also hid the shared popout
  button for the entire stack. Set `header.popout: false` on the stack to
  preserve that behavior. Set `reorderEnabled: false` separately to disable tab dragging.
  See the [1.x to 2.0 migration guide](docs/migration/strelit-1-to-2.md).

- Pane content now uses CSS layout and style containment. Fixed-position
  overlays rendered inside a pane are positioned relative to that pane.
  See the [overlay migration guidance](docs/migration/strelit-1-to-2.md#keep-viewport-overlays-outside-the-pane).

### Features

- Customize layout and theme styles using the `--strelit-*` CSS custom properties.
- Set `settings.virtualizeHiddenTabs: true` to detach inactive tab DOM and
  reattach it on activation. It defaults to `false`.
- Use `LazyPanelRegistry` for lazy component loading, `CommandRegistry` for
  workspace commands and keyboard shortcuts, and `ClosedPanelHistory` to
  reopen recently closed panels.

### Performance

- Batch layout geometry updates from resize observation and splitter drags
  using animation frames.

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
