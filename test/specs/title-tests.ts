import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ComponentContainer,
  StrelitLayout,
  LayoutConfig,
  Stack,
  ComponentItem,
} from '../../src';

describe('Content item titles and dynamic updates', function () {
  let layout: StrelitLayout;

  beforeEach(function () {
    layout = new StrelitLayout();
    layout.registerComponentFactoryFunction(
      'testComponent',
      (container: ComponentContainer) => {
        const span = document.createElement('span');
        span.innerText = 'content';
        container.element.appendChild(span);
      },
    );
  });

  afterEach(function () {
    layout.destroy();
  });

  it('applies titles from config, falls back to componentType, and updates dynamically', function () {
    const config: LayoutConfig = {
      root: {
        type: 'stack',
        content: [
          {
            type: 'component',
            id: 'hasTitle',
            componentType: 'testComponent',
            title: 'First Title',
          },
          {
            type: 'component',
            id: 'noTitle',
            componentType: 'testComponent',
          },
        ],
      },
    };

    layout.loadLayout(config);

    const stack = layout.rootItem as Stack;
    expect(stack.header.tabs).toHaveLength(2);

    expect(stack.header.tabs[0].titleElement.innerText).toBe('First Title');
    expect(stack.header.tabs[1].titleElement.innerText).toBe('testComponent');

    const itemWithTitle = layout.findFirstComponentItemById(
      'hasTitle',
    ) as ComponentItem;
    itemWithTitle.setTitle('Updated Title');

    expect(stack.header.tabs[0].titleElement.innerText).toBe('Updated Title');
  });

  it('safely sets titles containing HTML symbols via native innerText (preventing XSS)', function () {
    const config: LayoutConfig = {
      root: {
        type: 'stack',
        content: [
          {
            type: 'component',
            componentType: 'testComponent',
            title: '<script>alert(1)</script>',
          },
        ],
      },
    };

    layout.loadLayout(config);

    const stack = layout.rootItem as Stack;
    expect(stack.header.tabs[0].titleElement.innerText).toBe(
      '<script>alert(1)</script>',
    );
    expect(stack.header.tabs[0].titleElement.children).toHaveLength(0);
  });

  it('bubbles title-driven stateChanged events to layout listeners', async function () {
    const config: LayoutConfig = {
      root: {
        type: 'stack',
        content: [
          {
            type: 'component',
            id: 'titleComponent',
            componentType: 'testComponent',
            title: 'Initial',
          },
        ],
      },
    };

    let stateChangedCount = 0;
    layout.on('stateChanged', () => {
      stateChangedCount++;
    });

    layout.loadLayout(config);

    const item = layout.findFirstComponentItemById(
      'titleComponent',
    ) as ComponentItem;
    item.setTitle('Updated');
    await new Promise((resolve) => {
      requestAnimationFrame(() => resolve(undefined));
    });

    expect(stateChangedCount).toBeGreaterThan(0);
  });

  it('recalculates header tab sizes when a component title changes dynamically', function () {
    const containers: ComponentContainer[] = [];
    layout.registerComponentFactoryFunction(
      'capturingComponent',
      (container: ComponentContainer) => {
        containers.push(container);
      },
    );

    layout.loadLayout({
      settings: { tabOverlapAllowance: 0, tabControlOffset: 10 },
      root: {
        type: 'stack',
        activeItemIndex: 1,
        content: [
          {
            type: 'component',
            componentType: 'capturingComponent',
            componentState: 'first',
            title: 'Tab 1',
          },
          {
            type: 'component',
            componentType: 'capturingComponent',
            componentState: 'second',
            title: 'Tab 2',
          },
        ],
      },
    });

    const stack = layout.rootItem as Stack;
    const header = stack.header;
    const tabs = header.tabs;
    for (const tab of tabs) {
      tab.element.style.marginRight = '0px';
    }
    vi.spyOn(header.element, 'offsetWidth', 'get').mockReturnValue(200);
    vi.spyOn(
      header.controlsContainerElement,
      'offsetWidth',
      'get',
    ).mockReturnValue(40);

    let secondTabWidth = 60;
    vi.spyOn(tabs[0].element, 'offsetWidth', 'get').mockReturnValue(60);
    vi.spyOn(tabs[1].element, 'offsetWidth', 'get').mockImplementation(
      () => secondTabWidth,
    );

    header.updateTabSizes();
    expect(tabs[0].element.parentElement).toBe(header.tabsContainerElement);
    expect(tabs[1].element.parentElement).toBe(header.tabsContainerElement);

    const updateSpy = vi.spyOn(header, 'updateTabSizes');
    secondTabWidth = 110;
    containers[1].setTitle('Very Long Updated Component Title');

    expect(updateSpy).toHaveBeenCalled();
    expect(tabs[0].element.parentElement).not.toBe(header.tabsContainerElement);
    expect(tabs[1].element.parentElement).toBe(header.tabsContainerElement);

    updateSpy.mockClear();
    secondTabWidth = 50;
    containers[1].setTitle('Short');

    expect(updateSpy).toHaveBeenCalled();
    expect(tabs[0].element.parentElement).toBe(header.tabsContainerElement);
    expect(tabs[1].element.parentElement).toBe(header.tabsContainerElement);
  });
});
