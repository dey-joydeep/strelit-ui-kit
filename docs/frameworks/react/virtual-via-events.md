# Using React with 'virtual via events' component binding

This guide shows how to integrate Strelit Layout with React 18 or 19 using [**virtual via events**](../../binding-components/index.md#virtual-via-events) component binding (`VirtualLayout`).

> **Note:** There is no official `@strelit/react` adapter package yet. See the
> proposed [`@strelit/react` adapter RFC](../../architecture/react-adapter-rfc.md)
> for the planned package design. React stays out of `strelit-ui-kit` core
> dependencies, and legacy Golden Layout v1 `type: 'react-component'` entries
> (along with `ReactDOM.render` / `unmountComponentAtNode`) are not supported.

## Why virtual via events?

When using traditional embedded binding, Strelit Layout reparents container DOM nodes whenever panels are dragged, split, or re-ordered. With **virtual via events**:

- **React retains ownership of the component tree.** Each panel is rendered with `createPortal` into a stable host element outside Strelit's rearranged DOM subtree.
- **Context, state, and component instances are preserved.** Moving a panel to a different stack or split does not unmount or remount its React component.
- **Modern React compatible.** Uses standard `createPortal` and `useEffect` cleanup instead of legacy imperative root APIs.

## Example (TypeScript + React 18/19)

Create a host component that owns a `VirtualLayout` instance and renders each active panel through `createPortal`. The outer container uses `position: relative` so virtual panel host elements can be positioned directly relative to it.

```tsx
import {
  type ComponentContainer,
  type LayoutConfig,
  type LogicalZIndex,
  type ResolvedComponentItemConfig,
  VirtualLayout,
  resolveComponentTypeName,
} from 'strelit-ui-kit';
import 'strelit-ui-kit/dist/css/strelit-base.css';
import 'strelit-ui-kit/dist/css/themes/strelit-dark-theme.css';
import { type ComponentType, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface StrelitPanelProps {
  container: ComponentContainer;
  componentState: unknown;
}

interface MountedPanel {
  id: number;
  container: ComponentContainer;
  componentType: string;
  componentState: unknown;
  host: HTMLDivElement;
}

export interface StrelitWorkspaceProps {
  components: Record<string, ComponentType<StrelitPanelProps>>;
  layoutConfig: LayoutConfig;
}

export function StrelitWorkspace({
  components,
  layoutConfig,
}: StrelitWorkspaceProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const hostMapRef = useRef(new Map<ComponentContainer, HTMLDivElement>());
  const rootRectRef = useRef<DOMRect | null>(null);
  const nextIdRef = useRef(0);
  const [panels, setPanels] = useState<MountedPanel[]>([]);

  useEffect(() => {
    const rootElement = rootRef.current;
    if (rootElement === null) {
      return;
    }

    const hostMap = hostMapRef.current;

    const handleBind = (
      container: ComponentContainer,
      itemConfig: ResolvedComponentItemConfig,
    ) => {
      const componentType = resolveComponentTypeName(itemConfig);
      if (componentType === undefined || !(componentType in components)) {
        throw new Error(
          `Unknown component type: '${String(itemConfig.componentType)}'`,
        );
      }

      const host = document.createElement('div');
      host.style.position = 'absolute';
      host.style.overflow = 'hidden';
      rootElement.appendChild(host);
      hostMap.set(container, host);

      container.virtualRectingRequiredEvent = (
        target: ComponentContainer,
        width: number,
        height: number,
      ) => {
        const rootRect =
          rootRectRef.current ?? rootElement.getBoundingClientRect();
        const containerRect = target.element.getBoundingClientRect();
        host.style.left = `${containerRect.left - rootRect.left}px`;
        host.style.top = `${containerRect.top - rootRect.top}px`;
        host.style.width = `${width}px`;
        host.style.height = `${height}px`;
      };

      container.virtualVisibilityChangeRequiredEvent = (
        _target: ComponentContainer,
        visible: boolean,
      ) => {
        host.style.display = visible ? '' : 'none';
      };

      container.virtualZIndexChangeRequiredEvent = (
        _target: ComponentContainer,
        _logicalZIndex: LogicalZIndex,
        defaultZIndex: string,
      ) => {
        host.style.zIndex = defaultZIndex;
      };

      const id = ++nextIdRef.current;
      setPanels((current) => [
        ...current,
        {
          id,
          container,
          componentType,
          componentState: itemConfig.componentState,
          host,
        },
      ]);

      return {
        component: host,
        virtual: true,
      };
    };

    const handleUnbind = (container: ComponentContainer) => {
      const host = hostMap.get(container);
      if (host !== undefined) {
        hostMap.delete(container);
        host.remove();
      }
      setPanels((current) =>
        current.filter((panel) => panel.container !== container),
      );
    };

    const layout = new VirtualLayout(
      rootElement,
      handleBind,
      handleUnbind,
      true,
    );
    layout.beforeVirtualRectingEvent = () => {
      rootRectRef.current = rootElement.getBoundingClientRect();
    };
    layout.afterVirtualRectingEvent = () => {
      rootRectRef.current = null;
    };
    layout.init();
    layout.loadLayout(layoutConfig);

    return () => {
      layout.destroy();
      for (const host of hostMap.values()) {
        host.remove();
      }
      hostMap.clear();
      rootRectRef.current = null;
      setPanels([]);
    };
  }, [components, layoutConfig]);

  return (
    <div
      ref={rootRef}
      style={{ position: 'relative', width: '100%', height: '75vh' }}
    >
      {panels.map((panel) => {
        const PanelComponent = components[panel.componentType];
        return createPortal(
          <PanelComponent
            container={panel.container}
            componentState={panel.componentState}
          />,
          panel.host,
          String(panel.id),
        );
      })}
    </div>
  );
}
```

### Usage

Define `components` and `layoutConfig` outside render (or memoize them) so the effect only recreates the layout when you intend to reset it:

```tsx
import { type LayoutConfig } from 'strelit-ui-kit';
import { type StrelitPanelProps, StrelitWorkspace } from './StrelitWorkspace';

function EditorPanel({ componentState }: StrelitPanelProps) {
  return <div style={{ padding: 12 }}>Editor: {String(componentState)}</div>;
}

const components = {
  Editor: EditorPanel,
};

const layoutConfig: LayoutConfig = {
  root: {
    type: 'row',
    content: [
      {
        type: 'component',
        componentType: 'Editor',
        title: 'Main',
        componentState: 'index.ts',
      },
      {
        type: 'component',
        componentType: 'Editor',
        title: 'Preview',
        componentState: 'README.md',
      },
    ],
  },
};

export function App() {
  return (
    <StrelitWorkspace components={components} layoutConfig={layoutConfig} />
  );
}
```

## Notes on lifecycle and API details

- **Deferred initialization:** Passing `skipInit = true` as the fourth argument to `new VirtualLayout(rootElement, handleBind, handleUnbind, true)` lets you attach `beforeVirtualRectingEvent` and `afterVirtualRectingEvent` before calling `layout.init()`.
- **Cleanup:** Calling `layout.destroy()` triggers `unbindComponentEvent` for every live panel and clears `bindComponentEvent` / `unbindComponentEvent`. The `useEffect` cleanup also removes any remaining host elements and clears React state, which keeps React Strict Mode double-mounting clean.
- **Replacing components:** `container.replaceComponent()` calls `unbindComponentEvent` for the old component and `bindComponentEvent` for the new one, so the same handlers cover both close and replacement flows.
- **React 18/19 context:** Because each panel is rendered via `createPortal` inside `StrelitWorkspace`, any React Context provider placed above `StrelitWorkspace` remains available inside every panel.
