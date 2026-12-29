# RFC: `@strelit/react` Adapter

- **Status:** Proposed
- **Issue:** [#90](https://github.com/dey-joydeep/strelit-ui-kit/issues/90)
- **Date:** 2026-12-29
- **Product evolution phase:** Bridge (see
  [Product Evolution Policy](./product-evolution-policy.md))
- **Related docs:**
  [React virtual via events guide](../frameworks/react/virtual-via-events.md),
  [Compatibility and modernization audit](./v1-v2-compatibility-modernization-audit.md)

## Goal

Specify an official, core-neutral `@strelit/react` adapter package built on
Strelit's existing `VirtualLayout` and virtual-via-events contracts. The
adapter should give React 18 and 19 applications a typed, Strict Mode-safe,
context-preserving workspace component while keeping the low-level
`VirtualLayout` API unchanged for custom integrations.

This RFC is a design proposal only. It does not change `strelit-ui-kit` runtime
code, package exports, dependencies, or CI configuration.

## Non-Goals

- **No React in core:** `react` and `react-dom` will not be added to
  `strelit-ui-kit` dependencies or peer dependencies.
- **No legacy Golden Layout v1 React support:** `type: 'react-component'`,
  `lm-react-component`, global `React`/`ReactDOM`, `ReactDOM.render()`,
  `unmountComponentAtNode()`, and `componentWillUpdate` monkey-patching remain
  unsupported.
- **No core layout-engine coupling:** Layout tree, drag/drop, sizing, and
  persistence semantics stay in `strelit-ui-kit`.
- **No nested-stack redesign or selection API:** Both remain separate tracks.
- **No bundled theme side effects beyond consumer imports:** Apps keep control
  over importing `strelit-ui-kit/dist/css/strelit-base.css` and a theme CSS
  file.

## Packaging And Repository Layout Options

| Option                                       | Pros                                                                                                                                                                                                                                                                 | Cons                                                                                                                                                                                         |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A. Monorepo workspace (`packages/react`)** | Single PR can update core types, adapter code, docs, and cross-package tests atomically. Reuses root TypeScript, Oxlint, Prettier, Vitest, and Playwright tooling. Shared CI and single issue tracker. Clear upgrade path for `packages/vue` and `packages/angular`. | Adds npm workspaces to the root checkout, slightly increases CI runtime and lockfile size, and requires release tooling to publish multiple packages independently or in lockstep.           |
| **B. Separate repository**                   | Cleanly isolates React dependencies, issue triage, and release cadence from `strelit-ui-kit`. Core `npm ci` and `package-lock.json` stay untouched.                                                                                                                  | Cross-repo PRs for API or contract changes, duplicated lint/format/test/Playwright setup, harder synchronized releases, and higher risk of adapter-core drift during active `2.x` evolution. |

### Recommendation

Choose **Option A (monorepo workspace under `packages/react`)** once maintainer
sign-off is complete. `strelit-ui-kit` stays at the repository root (or moves
only if a later workspace migration is explicitly approved; keeping it at root
preserves existing CI paths, git history, and `verify:pr` assumptions). Adding
`packages/react` as a workspace lets core contract changes and adapter updates
be tested together while keeping `react` and `react-dom` strictly inside
`packages/react`.

If workspace setup adds unexpected friction to existing root publishing or
JSR tooling, Option B remains the fallback boundary with zero impact on the
adapter API specified below.

## Proposed Public API Surface

The adapter exports ES modules only (no namespaces). Core types are re-exported
only where needed to type the public adapter props cleanly.

```ts
import type { ComponentType, ErrorInfo, ReactNode, Ref } from 'react';
import type {
  ComponentContainer,
  LayoutConfig,
  LogicalZIndex,
  ResolvedComponentItemConfig,
  ResolvedLayoutConfig,
  SerializableValue,
  VirtualLayout,
} from 'strelit-ui-kit';

export type StrelitDensity = 'compact' | 'comfortable' | 'spacious';

export interface StrelitPanelProps<
  TState extends SerializableValue | undefined = SerializableValue | undefined,
> {
  /** Live container owned by VirtualLayout. */
  container: ComponentContainer;
  /** Initial/current serializable component state from item config. */
  componentState: TState;
  /** Component type string resolved via resolveComponentTypeName(). */
  componentType: string;
}

export type StrelitComponentMap = Record<
  string,
  ComponentType<StrelitPanelProps<any>>
>;

export interface StrelitLayoutHandle {
  /** Returns the active VirtualLayout instance, or null before mount/after destroy. */
  getLayout(): VirtualLayout | null;
  /** Serializes the current layout configuration via layout.saveLayout(). */
  saveLayout(): ResolvedLayoutConfig | null;
  /** Replaces the current layout tree via layout.loadLayout(config). */
  loadLayout(config: LayoutConfig): void;
  /** Calls layout.setSize(width, height) when explicitly resized. */
  setSize(width: number, height: number): void;
  /** Forces layout.updateSize() using the root element bounds. */
  updateSize(): void;
}

export interface StrelitLayoutErrorEvent {
  error: Error;
  errorInfo?: ErrorInfo;
  container?: ComponentContainer;
  componentType?: string;
  phase: 'bind' | 'render' | 'lifecycle';
}

export interface StrelitLayoutViewProps {
  /** Map of componentType names to React panel components. */
  components: StrelitComponentMap;
  /** Initial layout config applied once after layout.init(). */
  initialLayout: LayoutConfig;
  /** Controlled density mapped to data-strelit-density on the root element. */
  density?: StrelitDensity;
  /** Optional className applied to the outer layout root element. */
  className?: string;
  /** Optional inline style merged onto the outer layout root element. */
  style?: React.CSSProperties;
  /** Optional fallback UI rendered inside a panel if its React subtree throws. */
  panelErrorFallback?: (event: StrelitLayoutErrorEvent) => ReactNode;
  /** Called for bind errors, panel render errors, and lifecycle errors. */
  onError?: (event: StrelitLayoutErrorEvent) => void;
  /** Called once after VirtualLayout finishes init() and initial load. */
  onReady?: (layout: VirtualLayout) => void;
  /** Called when layout fires stateChanged. */
  onStateChanged?: () => void;
  /** Called before a panel is unbound (optional observability hook). */
  onPanelUnbind?: (container: ComponentContainer) => void;
  /** Optional custom handler for resolving logical z-index to CSS z-index. */
  resolveZIndex?: (
    logicalZIndex: LogicalZIndex,
    defaultZIndex: string,
  ) => string;
  /** Optional imperative handle ref (React 19 ref prop or forwardRef for 18). */
  ref?: Ref<StrelitLayoutHandle>;
}

/**
 * Renders a VirtualLayout inside a positioned root element and mounts every
 * panel via createPortal so React context and state survive reparenting.
 */
export function StrelitLayoutView(props: StrelitLayoutViewProps): ReactNode;

/**
 * Returns the enclosing ComponentContainer inside a Strelit panel.
 * Throws a clear error when called outside a StrelitLayoutView panel.
 */
export function useStrelitContainer(): ComponentContainer;
```

### API Design Notes

- **`initialLayout` vs reactive resets:** `StrelitLayoutView` applies
  `initialLayout` once per layout lifecycle instead of tearing down and
  rebuilding the layout whenever a parent re-renders with an inline object
  literal. Imperative replacements go through `ref.current.loadLayout(config)`.
- **`density` prop:** Sets `data-strelit-density` (`'compact' | 'comfortable' |
'spacious'`) on the root element. `strelit-base.less` already styles these
  three values, `LayoutManager` observes `attributeFilter:
['data-strelit-density']` with a `MutationObserver`, and `DragProxy` copies
  the attribute to dragged previews. When `density` is omitted, the attribute
  is not set so CSS inheritance or ancestor attributes continue to work.
- **`useStrelitContainer()`:** Backed by a small internal React context
  wrapping each portal subtree. Gives nested hooks and child controls direct
  access to `container.setTitle()`, `container.focus()`, `container.close()`,
  and `container.stateRequestEvent` without prop drilling.
- **Error boundary and `onError`:** Each portal wraps its panel component in a
  per-panel React error boundary so one failing panel does not unmount sibling
  panels or leave `VirtualLayout` stuck in a partial bind. Bind failures
  (such as an unknown `componentType` resolved via
  `resolveComponentTypeName(itemConfig)`) call `onError` with `phase: 'bind'`
  and rethrow so `ComponentContainer.replaceComponent()` rollback remains
  intact.
- **State persistence:** Panels may assign `container.stateRequestEvent` inside
  an effect (or via a future helper hook) to return a `SerializableValue |
undefined`. The adapter never hijacks or wraps `stateRequestEvent` unless the
  panel explicitly opts in.
- **React 18 and 19 ref compatibility:** Use `forwardRef` in the initial
  implementation so both React 18 and React 19 consumers can attach `ref`
  without version-conditional code.

## Lifecycle And Portal Invariants

1. **Deferred initialization (`skipInit = true`):** Always construct
   `new VirtualLayout(rootElement, handleBind, handleUnbind, true)` so
   `beforeVirtualRectingEvent` and `afterVirtualRectingEvent` are attached
   before `layout.init()` runs. Calling `init()` without `skipInit = true`
   would risk missing the initial recting batch in subwindow mode.
2. **Strict Mode double-mount safety:** Under React 18/19 Strict Mode, the
   effect runs mount -> cleanup -> mount against the same `rootElement`.
   Cleanup must:
   - Call `layout.destroy()`, which triggers `unbindComponentEvent` for every
     live panel, removes `window.__strelitInstance` when it matches, clears
     deferred init listeners, and clears `bindComponentEvent` /
     `unbindComponentEvent`.
   - Remove any remaining host `div` elements, clear the host map, reset any
     cached root `DOMRect`, and clear mounted panel state.
   - Guard against late callbacks firing after cleanup so an unmounted layout
     never calls `setPanels`.
3. **Batched virtual recting:** Implement `beforeVirtualRectingEvent` and
   `afterVirtualRectingEvent` on `VirtualLayout`:
   - `beforeVirtualRectingEvent(count, containers)` reads
     `rootElement.getBoundingClientRect()` once and pre-reads
     `container.element.getBoundingClientRect()` for each entry in `containers`
     (when provided) into a cache map.
   - `container.virtualRectingRequiredEvent(target, width, height)` uses the
     cached rects (falling back to a direct read only when invoked outside a
     batch) to position the portal host element (`left`, `top`, `width`,
     `height`) without triggering read/write layout thrashing.
   - `afterVirtualRectingEvent()` clears the cached root rect and container
     rect map.
4. **Virtual visibility:** `container.virtualVisibilityChangeRequiredEvent`
   toggles host visibility (`host.style.display = visible ? '' : 'none'`) without
   unmounting the React portal, preserving local state and subscriptions across
   inactive tabs.
5. **Virtual z-index:** `container.virtualZIndexChangeRequiredEvent(target,
logicalZIndex, defaultZIndex)` applies `resolveZIndex(logicalZIndex,
defaultZIndex)` (defaulting to `defaultZIndex` from
   `LogicalZIndexToDefaultMap`: `'auto'`, `'32'`, `'41'`).
6. **Container replacement (`replaceComponent()`):**
   `ComponentContainer.replaceComponent()` unbinds the old component, binds the
   new component (with rollback on bind or observer error), notifies virtual
   visibility and recting inside `fireBeforeVirtualRectingEvent` /
   `fireAfterVirtualRectingEvent`, restores maximised or base logical z-index,
   and emits `stateChanged`. Because the adapter keys portal entries by a
   monotonic panel ID (not by `componentType` alone) and updates host mapping
   in `handleUnbind` / `handleBind`, replacement cleanly unmounts the old
   React tree and mounts the new one without colliding keys or leaking hosts.
7. **Popout window ownership:** In a popout window opened via the
   `strelit-window` URL parameter (query or hash query),
   `VirtualLayout.isSubWindow` is `true` and `VirtualLayout` exposes itself as
   `window.__strelitInstance`. Popout windows run their own React root and
   `StrelitLayoutView` instance; portals are never teleported across separate
   browser `Window` objects. When `handleBind` is passed to the `VirtualLayout`
   constructor, `VirtualLayout` does not automatically call
   `clearHtmlAndAdjustStylesForSubWindow()`, so the host app owns subwindow
   chrome and pop-in button setup.

## Versioning, Peer Dependencies, And Release Integration

### Peer Dependencies

```json
{
  "peerDependencies": {
    "react": ">=18.0.0",
    "react-dom": ">=18.0.0",
    "strelit-ui-kit": "^2.1.0"
  }
}
```

- `react` and `react-dom` are peer dependencies only; neither is bundled.
- `strelit-ui-kit` is a peer dependency (not a bundled dependency) so
  consumers never end up with duplicate `LayoutManager` / `VirtualLayout`
  instances or broken `instanceof` checks.
- `@types/react` and `@types/react-dom` are `devDependencies` inside
  `packages/react` only.

### Versioning Strategy

- Start `@strelit/react` at `0.1.0` while the API settles under real consumer
  feedback, then graduate to `1.0.0` (or align with `strelit-ui-kit` major
  versions once stable).
- Document a compatibility matrix mapping `@strelit/react` ranges to tested
  `strelit-ui-kit` ranges and React versions (18 and 19).

### CI And Release Coordinator Integration

- Keep `strelit-ui-kit`'s existing `verify:pr` / `verify:ordered` pipeline
  intact.
- Add scoped CI jobs for `packages/react`: typecheck, unit tests, bundle build,
  packed-package import smoke, and Playwright browser tests.
- Extend `strelit-release-coordinator` only after the workspace layout is
  approved, adding an explicit release step for `@strelit/react` (npm publish
  and GitHub Release notes) without coupling every core patch release to an
  adapter bump.

## Testing And Visual Verification Plan

1. **Unit & lifecycle tests (Vitest + React Testing Library):**
   - Initial render, `onReady`, and `initialLayout` stability across parent
     re-renders with inline props.
   - Strict Mode double-mount (React 18 and 19) leaves zero stray host
     elements and a single live `VirtualLayout`.
   - Tab switch preserves React component state and Context values across
     `virtualVisibilityChangeRequiredEvent`.
   - `beforeVirtualRectingEvent` / `afterVirtualRectingEvent` batching reads
     bounding rects once per batch and clears caches afterward.
   - `virtualZIndexChangeRequiredEvent` applies `defaultZIndex` and custom
     `resolveZIndex` overrides across `base`, `drag`, and `stackMaximised`.
   - `container.replaceComponent()` replaces the panel cleanly and preserves
     rollback semantics when binding an unknown component throws.
   - Per-panel error boundary isolates throwing panels, renders
     `panelErrorFallback`, and invokes `onError` with `phase: 'render'`.
   - `density` prop sets/updates/removes `data-strelit-density` on the root.
   - `useStrelitContainer()` returns the enclosing container inside a panel and
     throws clearly outside one.
   - `StrelitLayoutHandle` (`getLayout`, `saveLayout`, `loadLayout`, `setSize`,
     `updateSize`) handles pre-mount and post-destroy calls safely.
2. **Cross-browser E2E & visual verification (Playwright):**
   - Chromium, Firefox, and WebKit smoke tests covering drag-to-split,
     stack maximize/restore, tab close, `loadLayout` / `saveLayout` round-trip,
     and `density` switching (`compact`, `comfortable`, `spacious`).
   - Baseline screenshots captured at each density in dark and light themes to
     catch portal offset, overflow clipping, or z-index regressions.

## Phased Rollout

1. **`@strelit/react` (Phase 1):** Implement the workspace package, tests,
   Playwright visual checks, and migration doc from the manual
   `virtual-via-events` example. Verify under React 18 and 19.
2. **`@strelit/vue` (Phase 2):** Mirror the same core-neutral contract using
   `<Teleport>`, `provide`/`inject`, and Vue composables (`useStrelitContainer`).
3. **`@strelit/angular` (Phase 3):** Mirror the contract using Angular portals
   or `createComponent` + `ApplicationRef.attachView`, respecting zone/zoneless
   change detection.

Each adapter remains an independent package that consumes only the public
`strelit-ui-kit` API. No framework code enters core in any phase.

## Open Decisions

Maintainer sign-off is required on these items before implementation begins:

1. **Repository layout:** Confirm **Option A** (`packages/react` workspace in
   this repository) vs **Option B** (separate repository).
2. **Package scope & licensing:** Confirm `@strelit/react` npm scope ownership
   and MIT license alignment with `strelit-ui-kit`.
3. **Version policy:** Confirm starting at `0.1.0` with a peer range on
   `strelit-ui-kit` (`^2.1.0`) vs lockstep versioning with core.
4. **React 18/19 support floor:** Confirm `react >= 18.0.0` and whether
   `forwardRef` is used across both 18 and 19 from day one.
5. **Popout DX:** Confirm whether `@strelit/react` ships a helper for detecting
   `strelit-window` subwindows and invoking
   `clearHtmlAndAdjustStylesForSubWindow()`, or leaves subwindow chrome purely
   to application code in v0.1.
6. **Controlled `components` map updates:** Confirm whether updating the
   `components` map prop after mount should stay static (matching
   `initialLayout`), rebind via `ref`, or support dynamic lookup via a ref so
   hot-reloaded panel components work seamlessly without layout teardown.
