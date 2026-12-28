# Using Vue with 'virtual via events' component binding

This guide shows how to integrate Strelit Layout with Vue 3 using [**virtual via events**](../../binding-components/index.md#virtual-via-events) component binding (`VirtualLayout`).

> **Note:** There is no official `@strelit/vue` adapter package yet. Vue stays out of `strelit-ui-kit` core dependencies. If you prefer fewer events and do not mind Strelit reparenting panel DOM nodes, see [embedding via events](./embedding-via-events.md).

## Why virtual via events?

When using traditional embedded binding, Strelit Layout reparents container DOM nodes whenever panels are dragged, split, or re-ordered. With **virtual via events**:

- **Vue retains ownership of the component tree.** Each panel is rendered with `<Teleport>` into a stable host element outside Strelit's rearranged DOM subtree.
- **Provide/inject context, state, and component instances are preserved.** Moving a panel to a different stack or split does not unmount or remount the Vue component.
- **Modern Vue 3 compatible.** Uses `<script setup>`, Composition API (`shallowRef`, `onMounted`, `onBeforeUnmount`), and `<Teleport>`.

## Example (TypeScript + Vue 3)

Create a host component that owns a `VirtualLayout` instance and renders each active panel through `<Teleport>`. The outer container uses `position: relative` so virtual panel host elements can be positioned directly relative to it.

```vue
<script setup lang="ts">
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
import { type Component, onBeforeUnmount, onMounted, shallowRef } from 'vue';

interface MountedPanel {
  id: number;
  container: ComponentContainer;
  componentType: string;
  componentState: unknown;
  host: HTMLDivElement;
}

const props = defineProps<{
  components: Record<string, Component>;
  layoutConfig: LayoutConfig;
}>();

const rootRef = shallowRef<HTMLDivElement | null>(null);
const panels = shallowRef<MountedPanel[]>([]);

const hostMap = new Map<ComponentContainer, HTMLDivElement>();
let layout: VirtualLayout | undefined;
let rootRect: DOMRect | null = null;
let nextId = 0;

onMounted(() => {
  const rootElement = rootRef.value;
  if (rootElement === null) {
    return;
  }

  const handleBind = (
    container: ComponentContainer,
    itemConfig: ResolvedComponentItemConfig,
  ) => {
    const componentType = resolveComponentTypeName(itemConfig);
    if (componentType === undefined || !(componentType in props.components)) {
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
      const bounds = rootRect ?? rootElement.getBoundingClientRect();
      const containerRect = target.element.getBoundingClientRect();
      host.style.left = `${containerRect.left - bounds.left}px`;
      host.style.top = `${containerRect.top - bounds.top}px`;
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

    panels.value = [
      ...panels.value,
      {
        id: ++nextId,
        container,
        componentType,
        componentState: itemConfig.componentState,
        host,
      },
    ];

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
    panels.value = panels.value.filter(
      (panel) => panel.container !== container,
    );
  };

  layout = new VirtualLayout(rootElement, handleBind, handleUnbind, true);
  layout.beforeVirtualRectingEvent = () => {
    rootRect = rootElement.getBoundingClientRect();
  };
  layout.afterVirtualRectingEvent = () => {
    rootRect = null;
  };
  layout.init();
  layout.loadLayout(props.layoutConfig);
});

onBeforeUnmount(() => {
  layout?.destroy();
  layout = undefined;
  for (const host of hostMap.values()) {
    host.remove();
  }
  hostMap.clear();
  rootRect = null;
  panels.value = [];
});
</script>

<template>
  <div ref="rootRef" style="position: relative; width: 100%; height: 75vh">
    <Teleport v-for="panel in panels" :key="panel.id" :to="panel.host">
      <component
        :is="props.components[panel.componentType]"
        :container="panel.container"
        :component-state="panel.componentState"
      />
    </Teleport>
  </div>
</template>
```

### Usage

```vue
<script setup lang="ts">
import type { ComponentContainer, LayoutConfig } from 'strelit-ui-kit';
import { defineComponent, h } from 'vue';
import StrelitWorkspace from './StrelitWorkspace.vue';

const EditorPanel = defineComponent({
  props: {
    container: {
      type: Object as () => ComponentContainer,
      required: true,
    },
    componentState: {
      type: null,
      default: undefined,
    },
  },
  setup(props) {
    return () =>
      h(
        'div',
        { style: 'padding: 12px' },
        `Editor: ${String(props.componentState)}`,
      );
  },
});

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
</script>

<template>
  <StrelitWorkspace :components="components" :layout-config="layoutConfig" />
</template>
```

## Notes on lifecycle and API details

- **Deferred initialization:** Passing `skipInit = true` as the fourth argument to `new VirtualLayout(rootElement, handleBind, handleUnbind, true)` lets you attach `beforeVirtualRectingEvent` and `afterVirtualRectingEvent` before calling `layout.init()`.
- **Cleanup:** Calling `layout.destroy()` triggers `unbindComponentEvent` for every live panel and clears `bindComponentEvent` / `unbindComponentEvent`. The `onBeforeUnmount` hook also removes any remaining host elements and clears `panels`.
- **Replacing components:** `container.replaceComponent()` calls `unbindComponentEvent` for the old component and `bindComponentEvent` for the new one, so the same handlers cover both close and replacement flows.
- **Vue provide/inject:** Because each panel is rendered via `<Teleport>` inside `StrelitWorkspace`, any `provide()` values from ancestor components remain available via `inject()` inside every panel.
- **Embedding alternative:** See [Using Vue with 'embedding via events' component binding](./embedding-via-events.md) if you want the simpler non-virtual event integration.
