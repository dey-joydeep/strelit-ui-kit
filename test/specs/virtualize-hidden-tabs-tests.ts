import { afterEach, describe, expect, it } from 'vitest';
import {
  ComponentItem,
  createLayoutConfigFromResolved,
  type LayoutConfig,
  minifyResolvedLayoutConfig,
  type ResolvedComponentItemConfig,
  Stack,
  StrelitLayout,
  unminifyResolvedLayoutConfig,
} from '../../src';

function createStackConfig(virtualizeHiddenTabs?: boolean): LayoutConfig {
  return {
    ...(virtualizeHiddenTabs !== undefined
      ? { settings: { virtualizeHiddenTabs } }
      : {}),
    root: {
      type: 'stack',
      activeItemIndex: 0,
      content: [
        {
          type: 'component',
          componentType: 'panel',
          title: 'Tab A',
          componentState: { label: 'A', count: 1 },
        },
        {
          type: 'component',
          componentType: 'panel',
          title: 'Tab B',
          componentState: { label: 'B', count: 2 },
        },
      ],
    },
  };
}

describe('virtualizeHiddenTabs', () => {
  const layouts: StrelitLayout[] = [];
  const hosts: HTMLElement[] = [];

  function createConnectedHost(): HTMLElement {
    const host = document.createElement('div');
    host.style.width = '800px';
    host.style.height = '600px';
    document.body.appendChild(host);
    hosts.push(host);
    return host;
  }

  function registerPanelComponent(
    layout: StrelitLayout,
    onBeforeRelease?: (component: unknown) => void,
  ): void {
    layout.registerComponentFactoryFunction('panel', (container, state) => {
      const typedState = (state ?? {}) as { label?: string; count?: number };
      const el = document.createElement('div');
      el.className = `panel-content panel-${typedState.label ?? 'unknown'}`;
      el.textContent = `${typedState.label ?? 'unknown'}:${typedState.count ?? 0}`;
      container.element.appendChild(el);
      container.stateRequestEvent = () => ({ ...typedState });
      if (onBeforeRelease !== undefined) {
        container.on('beforeComponentRelease', onBeforeRelease);
      }
      return { el, state: typedState };
    });
  }

  afterEach(() => {
    while (layouts.length > 0) {
      layouts.pop()?.destroy();
    }
    while (hosts.length > 0) {
      hosts.pop()?.remove();
    }
  });

  it('keeps hidden tab DOM attached by default (virtualizeHiddenTabs: false)', () => {
    const host = createConnectedHost();
    const layout = new StrelitLayout(host);
    layouts.push(layout);
    registerPanelComponent(layout);

    layout.loadLayout(createStackConfig());

    const stack = layout.rootItem as Stack;
    const items = stack.contentItems as ComponentItem[];
    expect(layout.layoutConfig.settings.virtualizeHiddenTabs).toBe(false);
    expect(items[0].container.element.isConnected).toBe(true);
    expect(items[1].container.element.isConnected).toBe(true);
    expect(items[1].element.style.display).toBe('none');
  });

  it('detaches inactive tab DOM subtrees when virtualizeHiddenTabs is true and re-attaches on tab switch', () => {
    const host = createConnectedHost();
    const layout = new StrelitLayout(host);
    layouts.push(layout);
    registerPanelComponent(layout);

    layout.loadLayout(createStackConfig(true));

    const stack = layout.rootItem as Stack;
    const items = stack.contentItems as ComponentItem[];
    const tabAContent = items[0].container.element.querySelector('.panel-A');
    const tabBContent = items[1].container.element.querySelector('.panel-B');

    expect(layout.layoutConfig.settings.virtualizeHiddenTabs).toBe(true);
    expect(items[0].container.element.isConnected).toBe(true);
    expect(tabAContent?.isConnected).toBe(true);
    expect(items[1].container.element.isConnected).toBe(false);
    expect(tabBContent?.isConnected).toBe(false);

    // Switch to Tab B
    stack.setActiveComponentItem(items[1], false);
    expect(items[0].container.element.isConnected).toBe(false);
    expect(tabAContent?.isConnected).toBe(false);
    expect(items[1].container.element.isConnected).toBe(true);
    expect(tabBContent?.isConnected).toBe(true);

    // Switch back to Tab A
    stack.setActiveComponentItem(items[0], false);
    expect(items[0].container.element.isConnected).toBe(true);
    expect(tabAContent?.isConnected).toBe(true);
    expect(items[1].container.element.isConnected).toBe(false);
    expect(tabBContent?.isConnected).toBe(false);
  });

  it('round-trips saveLayout and loadLayout with detached hidden tabs', () => {
    const host = createConnectedHost();
    const layout = new StrelitLayout(host);
    layouts.push(layout);
    registerPanelComponent(layout);

    layout.loadLayout(createStackConfig(true));
    const saved = layout.saveLayout();
    expect(saved.settings.virtualizeHiddenTabs).toBe(true);
    expect(saved.root?.type).toBe('stack');
    if (saved.root?.type !== 'stack') {
      throw new Error('Expected stack root');
    }
    expect(saved.root.activeItemIndex).toBe(0);
    expect(saved.root.content).toHaveLength(2);
    expect(saved.root.content[1].type).toBe('component');
    if (saved.root.content[1].type === 'component') {
      expect(saved.root.content[1].componentState).toEqual({
        label: 'B',
        count: 2,
      });
    }

    const host2 = createConnectedHost();
    const layout2 = new StrelitLayout(host2);
    layouts.push(layout2);
    registerPanelComponent(layout2);
    const roundTripped = createLayoutConfigFromResolved(
      unminifyResolvedLayoutConfig(minifyResolvedLayoutConfig(saved)),
    );
    layout2.loadLayout(roundTripped);

    const stack2 = layout2.rootItem as Stack;
    const items2 = stack2.contentItems as ComponentItem[];
    expect(layout2.layoutConfig.settings.virtualizeHiddenTabs).toBe(true);
    expect(items2[0].container.element.isConnected).toBe(true);
    expect(items2[1].container.element.isConnected).toBe(false);
    stack2.setActiveComponentItem(items2[1], false);
    expect(items2[1].container.element.isConnected).toBe(true);
    expect(items2[1].container.element.textContent).toBe('B:2');
  });

  it('supports replaceComponent on a detached hidden tab and rolls back on failure', () => {
    const host = createConnectedHost();
    const layout = new StrelitLayout(host);
    layouts.push(layout);
    registerPanelComponent(layout);

    layout.registerComponentFactoryFunction(
      'replacement',
      (container, state) => {
        const typedState = (state ?? {}) as { text?: string };
        const el = document.createElement('span');
        el.className = 'replaced-content';
        el.textContent = typedState.text ?? 'replaced';
        container.element.replaceChildren(el);
        container.stateRequestEvent = () => ({ ...typedState });
        return { el };
      },
    );
    layout.registerComponentFactoryFunction('broken-replacement', () => {
      throw new Error('bind failed');
    });

    layout.loadLayout(createStackConfig(true));
    const stack = layout.rootItem as Stack;
    const hiddenItem = stack.contentItems[1] as ComponentItem;
    expect(hiddenItem.container.element.isConnected).toBe(false);

    // 1. Successful replacement while hidden/detached
    hiddenItem.container.replaceComponent({
      type: 'component',
      componentType: 'replacement',
      title: 'Replaced B',
      componentState: { text: 'new-B' },
    });
    expect(hiddenItem.container.element.isConnected).toBe(false);
    expect(hiddenItem.title).toBe('Replaced B');

    // Activating the tab attaches the replaced DOM
    stack.setActiveComponentItem(hiddenItem, false);
    expect(hiddenItem.container.element.isConnected).toBe(true);
    expect(hiddenItem.container.element.textContent).toBe('new-B');

    // Switch away so it is detached again, then test rollback on failed replacement
    stack.setActiveComponentItem(stack.contentItems[0] as ComponentItem, false);
    expect(hiddenItem.container.element.isConnected).toBe(false);

    hiddenItem.container.on('beforeComponentRelease', () => {
      hiddenItem.container.element.replaceChildren();
    });
    expect(() =>
      hiddenItem.container.replaceComponent({
        type: 'component',
        componentType: 'broken-replacement',
        title: 'Should Rollback',
        componentState: { text: 'broken' },
      }),
    ).toThrow('bind failed');

    // Rolled-back state remains detached while hidden, and restores original component on show
    expect(hiddenItem.container.element.isConnected).toBe(false);
    expect(hiddenItem.title).toBe('Replaced B');
    stack.setActiveComponentItem(hiddenItem, false);
    expect(hiddenItem.container.element.isConnected).toBe(true);
    expect(hiddenItem.container.element.textContent).toBe('new-B');
  });

  it('releases detached fragments on beforeComponentRelease/destroy and preserves popout config', () => {
    const host = createConnectedHost();
    const layout = new StrelitLayout(host);
    layouts.push(layout);
    const released: unknown[] = [];
    registerPanelComponent(layout, (component) => {
      released.push(component);
    });

    layout.loadLayout(createStackConfig(true));
    const stack = layout.rootItem as Stack;
    const hiddenItem = stack.contentItems[1] as ComponentItem;
    const hiddenContainerElement = hiddenItem.container.element;
    expect(hiddenContainerElement.isConnected).toBe(false);
    expect(hiddenContainerElement.parentNode).not.toBeNull();

    // Verify toConfig() preserves hidden tab state for popout/serialization
    const stackConfig = stack.toConfig();
    expect(stackConfig.content).toHaveLength(2);
    expect(
      (stackConfig.content[1] as ResolvedComponentItemConfig).componentState,
    ).toEqual({
      label: 'B',
      count: 2,
    });

    // Destroying the hidden tab fires beforeComponentRelease and clears the detached fragment
    hiddenItem.close();
    expect(released).toHaveLength(1);
    expect(hiddenContainerElement.parentNode).toBeNull();

    // Destroying the remaining layout also cleans up cleanly
    layout.destroy();
    expect(released).toHaveLength(2);
  });

  it('works safely with virtual components', () => {
    const host = createConnectedHost();
    const virtualVisibility = new Map<string, boolean[]>();
    const virtualRectCalls = new Map<string, number>();
    const strelitLayout = new StrelitLayout(host, (container, itemConfig) => {
      const title = itemConfig.title;
      virtualVisibility.set(title, []);
      virtualRectCalls.set(title, 0);
      container.virtualVisibilityChangeRequiredEvent = (_c, visible) => {
        virtualVisibility.get(title)?.push(visible);
      };
      container.virtualRectingRequiredEvent = () => {
        virtualRectCalls.set(title, (virtualRectCalls.get(title) ?? 0) + 1);
      };
      return { component: { title }, virtual: true };
    });
    layouts.push(strelitLayout);

    strelitLayout.loadLayout(createStackConfig(true));
    const stack = strelitLayout.rootItem as Stack;
    const items = stack.contentItems as ComponentItem[];

    expect(items[0].container.element.isConnected).toBe(true);
    expect(items[1].container.element.isConnected).toBe(false);
    expect(virtualVisibility.get('Tab A')?.at(-1)).toBe(true);
    expect(virtualVisibility.get('Tab B')?.at(-1)).toBe(false);

    stack.setActiveComponentItem(items[1], false);
    expect(items[0].container.element.isConnected).toBe(false);
    expect(items[1].container.element.isConnected).toBe(true);
    expect(virtualVisibility.get('Tab A')?.at(-1)).toBe(false);
    expect(virtualVisibility.get('Tab B')?.at(-1)).toBe(true);
    expect(virtualRectCalls.get('Tab B')).toBeGreaterThan(0);
  });

  it('loads legacy saved ResolvedLayoutConfig lacking virtualizeHiddenTabs as false', () => {
    const host = createConnectedHost();
    const layout = new StrelitLayout(host);
    layouts.push(layout);
    registerPanelComponent(layout);

    layout.loadLayout(createStackConfig());
    const legacySaved = JSON.parse(JSON.stringify(layout.saveLayout())) as {
      settings: Record<string, unknown>;
    };
    delete legacySaved.settings.virtualizeHiddenTabs;

    const host2 = createConnectedHost();
    const layout2 = new StrelitLayout(host2);
    layouts.push(layout2);
    registerPanelComponent(layout2);
    const decodedLegacy = unminifyResolvedLayoutConfig(
      minifyResolvedLayoutConfig(legacySaved as never),
    );
    expect(decodedLegacy.settings.virtualizeHiddenTabs).toBe(false);
    layout2.loadLayout(createLayoutConfigFromResolved(decodedLegacy));

    expect(layout2.layoutConfig.settings.virtualizeHiddenTabs).toBe(false);
    const stack2 = layout2.rootItem as Stack;
    const items2 = stack2.contentItems as ComponentItem[];
    expect(items2[0].container.element.isConnected).toBe(true);
    expect(items2[1].container.element.isConnected).toBe(true);
  });

  it('preserves detached content when unbind throws during close and restores it on activation', () => {
    const host = createConnectedHost();
    let shouldThrowOnUnbind = true;
    const layout = new StrelitLayout(
      host,
      (container, itemConfig) => {
        const state = (itemConfig.componentState ?? {}) as { label?: string };
        const el = document.createElement('div');
        el.className = `panel-${state.label ?? 'unknown'}`;
        el.textContent = `content-${state.label ?? 'unknown'}`;
        container.element.appendChild(el);
        return { component: { el }, virtual: false };
      },
      () => {
        if (shouldThrowOnUnbind) {
          throw new Error('unbind failed');
        }
      },
    );
    layouts.push(layout);

    layout.loadLayout(createStackConfig(true));
    const stack = layout.rootItem as Stack;
    const hiddenItem = stack.contentItems[1] as ComponentItem;
    expect(hiddenItem.container.element.isConnected).toBe(false);

    expect(() => hiddenItem.close()).toThrow('unbind failed');
    // Tab remains in the layout and detached fragment is still preserved
    expect(stack.contentItems).toHaveLength(2);
    expect(hiddenItem.container.element.isConnected).toBe(false);

    // Activating the tab restores its DOM content cleanly
    stack.setActiveComponentItem(hiddenItem, false);
    expect(hiddenItem.container.element.isConnected).toBe(true);
    expect(hiddenItem.container.element.textContent).toBe('content-B');

    // Allow afterEach cleanup to succeed
    shouldThrowOnUnbind = false;
  });
});
