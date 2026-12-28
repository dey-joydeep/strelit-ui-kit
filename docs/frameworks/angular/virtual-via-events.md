# Using Angular with 'virtual via events' component binding

This guide shows how to integrate Strelit Layout with Angular using [**virtual via events**](../../binding-components/index.md#virtual-via-events) component binding (`VirtualLayout`).

> **Note:** There is no official `@strelit/angular` adapter package yet. Angular stays out of `strelit-ui-kit` core dependencies, and legacy Golden Layout v1 integration patterns are not supported.

## Why virtual via events?

When using traditional embedded binding, Strelit Layout reparents container DOM nodes whenever panels are dragged, split, or re-ordered. With **virtual via events**:

- **Angular retains ownership of the component tree.** Each panel is created through `ViewContainerRef.createComponent()` and placed directly under the workspace root element, outside Strelit's rearranged DOM subtree.
- **Dependency injection, state, and component instances are preserved.** Moving a panel to a different stack or split does not destroy or recreate the Angular component.
- **Modern Angular compatible.** Uses standalone components, `ComponentRef`, `ViewContainerRef.createComponent()`, and standard lifecycle cleanup (`DestroyRef` or `ngOnDestroy`).

## Example (TypeScript + Angular)

Create a host component that owns a `VirtualLayout` instance and mounts each panel via `ViewContainerRef.createComponent()`. The outer container uses `position: relative` so virtual panel host elements can be positioned directly relative to it.

```typescript
import {
  type AfterViewInit,
  Component,
  type ComponentRef,
  DestroyRef,
  type ElementRef,
  type Type,
  ViewContainerRef,
  inject,
  input,
  viewChild,
} from '@angular/core';
import {
  type ComponentContainer,
  type LayoutConfig,
  type LogicalZIndex,
  type ResolvedComponentItemConfig,
  VirtualLayout,
  resolveComponentTypeName,
} from 'strelit-ui-kit';

@Component({
  selector: 'app-strelit-workspace',
  standalone: true,
  template: `
    <div #root style="position: relative; width: 100%; height: 75vh"></div>
  `,
})
export class StrelitWorkspaceComponent implements AfterViewInit {
  readonly components = input.required<Record<string, Type<unknown>>>();
  readonly layoutConfig = input.required<LayoutConfig>();

  private readonly rootRef =
    viewChild.required<ElementRef<HTMLElement>>('root');
  private readonly viewContainerRef = inject(ViewContainerRef);
  private readonly destroyRef = inject(DestroyRef);

  private readonly componentRefs = new Map<
    ComponentContainer,
    ComponentRef<unknown>
  >();
  private layout: VirtualLayout | undefined;
  private rootRect: DOMRect | null = null;

  ngAfterViewInit(): void {
    const rootElement = this.rootRef().nativeElement;
    const componentMap = this.components();

    const handleBind = (
      container: ComponentContainer,
      itemConfig: ResolvedComponentItemConfig,
    ) => {
      const componentType = resolveComponentTypeName(itemConfig);
      if (componentType === undefined || !(componentType in componentMap)) {
        throw new Error(
          `Unknown component type: '${String(itemConfig.componentType)}'`,
        );
      }

      const componentRef = this.viewContainerRef.createComponent(
        componentMap[componentType],
      );
      componentRef.setInput('container', container);
      componentRef.setInput('componentState', itemConfig.componentState);

      const host = componentRef.location.nativeElement as HTMLElement;
      host.style.position = 'absolute';
      host.style.overflow = 'hidden';
      rootElement.appendChild(host);
      this.componentRefs.set(container, componentRef);

      container.virtualRectingRequiredEvent = (
        target: ComponentContainer,
        width: number,
        height: number,
      ) => {
        const rootRect = this.rootRect ?? rootElement.getBoundingClientRect();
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

      return {
        component: componentRef,
        virtual: true,
      };
    };

    const handleUnbind = (container: ComponentContainer) => {
      const componentRef = this.componentRefs.get(container);
      if (componentRef !== undefined) {
        this.componentRefs.delete(container);
        componentRef.destroy();
      }
    };

    const layout = new VirtualLayout(
      rootElement,
      handleBind,
      handleUnbind,
      true,
    );
    layout.beforeVirtualRectingEvent = () => {
      this.rootRect = rootElement.getBoundingClientRect();
    };
    layout.afterVirtualRectingEvent = () => {
      this.rootRect = null;
    };
    layout.init();
    layout.loadLayout(this.layoutConfig());
    this.layout = layout;

    this.destroyRef.onDestroy(() => {
      this.layout?.destroy();
      this.layout = undefined;
      for (const componentRef of this.componentRefs.values()) {
        componentRef.destroy();
      }
      this.componentRefs.clear();
      this.rootRect = null;
    });
  }
}
```

### Usage

Define panel components with `container` and `componentState` inputs and load the base and theme stylesheets in your application styles (for example `styles.css` or `angular.json`):

```css
@import 'strelit-ui-kit/dist/css/strelit-base.css';
@import 'strelit-ui-kit/dist/css/themes/strelit-dark-theme.css';
```

```typescript
import { Component, input } from '@angular/core';
import { type ComponentContainer, type LayoutConfig } from 'strelit-ui-kit';
import { StrelitWorkspaceComponent } from './strelit-workspace.component';

@Component({
  selector: 'app-editor-panel',
  standalone: true,
  template: `<div style="padding: 12px">Editor: {{ componentState() }}</div>`,
})
export class EditorPanelComponent {
  readonly container = input.required<ComponentContainer>();
  readonly componentState = input<unknown>();
}

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [StrelitWorkspaceComponent],
  template: `
    <app-strelit-workspace
      [components]="components"
      [layoutConfig]="layoutConfig"
    />
  `,
})
export class AppComponent {
  readonly components = {
    Editor: EditorPanelComponent,
  };

  readonly layoutConfig: LayoutConfig = {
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
}
```

## Notes on lifecycle and API details

- **Deferred initialization:** Passing `skipInit = true` as the fourth argument to `new VirtualLayout(rootElement, handleBind, handleUnbind, true)` lets you attach `beforeVirtualRectingEvent` and `afterVirtualRectingEvent` before calling `layout.init()`.
- **Cleanup:** Calling `layout.destroy()` triggers `unbindComponentEvent` for every live panel and clears `bindComponentEvent` / `unbindComponentEvent`. The `DestroyRef.onDestroy` callback (or an equivalent `ngOnDestroy()` method) also destroys any remaining `ComponentRef` instances and clears the map.
- **Replacing components:** `container.replaceComponent()` calls `unbindComponentEvent` for the old component and `bindComponentEvent` for the new one, so the same handlers cover both close and replacement flows.
- **Dependency injection:** Because each panel is created through the workspace component's `ViewContainerRef`, Angular DI tokens provided at or above `StrelitWorkspaceComponent` remain available inside every panel.
- **Component inputs:** If your panel components do not accept `container` or `componentState` inputs, omit the corresponding `componentRef.setInput(...)` calls or pass state through a custom injector in `ViewContainerRef.createComponent()`.
