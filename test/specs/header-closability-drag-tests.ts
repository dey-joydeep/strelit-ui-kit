import { afterEach, describe, expect, it, vi } from 'vitest';
import { ComponentItem, LayoutConfig, Stack, StrelitLayout } from '../../src';
import TestTools from './test-tools';

function startTabDrag(tabElement: HTMLElement, pointerId = 41): void {
  tabElement.dispatchEvent(
    new PointerEvent('pointerdown', {
      bubbles: true,
      clientX: 10,
      clientY: 10,
      isPrimary: true,
      pointerId,
      pointerType: 'mouse',
      button: 0,
    }),
  );
  document.dispatchEvent(
    new PointerEvent('pointermove', {
      bubbles: true,
      clientX: 40,
      clientY: 40,
      pointerId,
      pointerType: 'mouse',
    }),
  );
}

function endTabDrag(pointerId = 41, clientX = 40, clientY = 40): void {
  document.dispatchEvent(
    new PointerEvent('pointerup', {
      bubbles: true,
      clientX,
      clientY,
      pointerId,
      pointerType: 'mouse',
    }),
  );
}

describe('header closability and draggability decoupling', () => {
  let layout: StrelitLayout | undefined;

  afterEach(() => {
    layout?.destroy();
    layout = undefined;
    vi.restoreAllMocks();
  });

  it('allows dragging a single non-closable component when reorderEnabled is true', () => {
    const config: LayoutConfig = {
      root: {
        type: 'row',
        content: [
          {
            type: 'stack',
            content: [
              {
                type: 'component',
                componentType: TestTools.TEST_COMPONENT_NAME,
                isClosable: false,
                title: 'Locked Close',
              },
            ],
          },
          {
            type: 'stack',
            content: [
              {
                type: 'component',
                componentType: TestTools.TEST_COMPONENT_NAME,
                title: 'Target',
              },
            ],
          },
        ],
      },
    };

    layout = TestTools.createLayout(config);
    const firstStack = layout.rootItem?.contentItems[0] as Stack;
    const secondStack = layout.rootItem?.contentItems[1] as Stack;
    const tab = firstStack.header.tabs[0];

    expect(tab.closeElement?.style.display).toBe('none');
    const stackClose =
      firstStack.header.controlsContainerElement.querySelector<HTMLElement>(
        '.lm_close',
      );
    expect(stackClose?.style.display).toBe('none');

    const popoutButton =
      firstStack.header.controlsContainerElement.querySelector<HTMLElement>(
        '.lm_popout',
      );
    expect(popoutButton).not.toBeNull();
    expect(popoutButton?.style.display).toBe('');

    startTabDrag(tab.element, 51);
    expect(TestTools.getDragProxy()).not.toBeNull();

    // Cancel drag via pointercancel to restore cleanly
    document.dispatchEvent(
      new PointerEvent('pointercancel', {
        bubbles: true,
        pointerId: 51,
        pointerType: 'mouse',
      }),
    );
    expect(TestTools.getDragProxy()).toBeNull();
    expect(firstStack.contentItems).toHaveLength(1);
    expect(secondStack.contentItems).toHaveLength(1);
  });

  it('removes an empty auto-wrapped stack after dragging out a non-closable component', () => {
    const config: LayoutConfig = {
      root: {
        type: 'row',
        content: [
          {
            type: 'component',
            componentType: TestTools.TEST_COMPONENT_NAME,
            isClosable: false,
            title: 'Auto Wrapped Non-Closable',
          },
          {
            type: 'stack',
            content: [
              {
                type: 'component',
                componentType: TestTools.TEST_COMPONENT_NAME,
                title: 'Target',
              },
            ],
          },
        ],
      },
    };

    layout = TestTools.createLayout(config);
    const firstStack = layout.rootItem?.contentItems[0] as Stack;
    const secondStack = layout.rootItem?.contentItems[1] as Stack;
    expect(firstStack.isClosable).toBe(true);
    const tab = firstStack.header.tabs[0];

    expect(tab.closeElement?.style.display).toBe('none');
    const stackClose =
      firstStack.header.controlsContainerElement.querySelector<HTMLElement>(
        '.lm_close',
      );
    expect(stackClose?.style.display).toBe('none');

    // Drag and drop onto secondStack's header
    const targetRect = new DOMRect(200, 0, 200, 24);
    const bodyRect = new DOMRect(200, 24, 200, 176);
    secondStack.element.getBoundingClientRect = () =>
      new DOMRect(200, 0, 200, 200);
    secondStack.header.element.getBoundingClientRect = () => targetRect;
    (
      secondStack as unknown as { _childElementContainer: HTMLElement }
    )._childElementContainer.getBoundingClientRect = () => bodyRect;

    startTabDrag(tab.element, 52);
    expect(TestTools.getDragProxy()).not.toBeNull();

    const dropX = targetRect.left + targetRect.width / 2;
    const dropY = targetRect.top + targetRect.height / 2;
    const moveEvent = new PointerEvent('pointermove', {
      bubbles: true,
      clientX: dropX,
      clientY: dropY,
      pointerId: 52,
      pointerType: 'mouse',
    });
    Object.defineProperty(moveEvent, 'pageX', { value: dropX });
    Object.defineProperty(moveEvent, 'pageY', { value: dropY });
    document.dispatchEvent(moveEvent);
    endTabDrag(52, dropX, dropY);

    expect(TestTools.getDragProxy()).toBeNull();
    expect(secondStack.contentItems).toHaveLength(2);
    expect(layout.rootItem).toBe(secondStack);
    expect(
      (firstStack as unknown as { _isDestroyed: boolean })._isDestroyed,
    ).toBe(true);
  });

  it('allows dragging and tab-closing in a stack with header.close: false without hiding popout', () => {
    const config: LayoutConfig = {
      header: {
        close: false,
      },
      root: {
        type: 'stack',
        content: [
          {
            type: 'component',
            componentType: TestTools.TEST_COMPONENT_NAME,
            title: 'Closable Tab',
          },
        ],
      },
    };

    layout = TestTools.createLayout(config);
    const stack = layout.rootItem as Stack;
    const tab = stack.header.tabs[0];

    const stackClose =
      stack.header.controlsContainerElement.querySelector<HTMLElement>(
        '.lm_close',
      );
    expect(stackClose).toBeNull();

    const popoutButton =
      stack.header.controlsContainerElement.querySelector<HTMLElement>(
        '.lm_popout',
      );
    expect(popoutButton).not.toBeNull();
    expect(popoutButton?.style.display).toBe('');

    expect(tab.closeElement?.style.display).toBe('');

    startTabDrag(tab.element, 53);
    expect(TestTools.getDragProxy()).not.toBeNull();
    document.dispatchEvent(
      new PointerEvent('pointercancel', {
        bubbles: true,
        pointerId: 53,
        pointerType: 'mouse',
      }),
    );
    expect(TestTools.getDragProxy()).toBeNull();

    // Closing the closable tab still works (re-query tab after drag-cancel restore)
    stack.header.tabs[0].closeElement?.click();
    expect(stack.contentItems).toHaveLength(0);
  });

  it('closes a single closable tab inside an isClosable: false stack without deleting the empty stack', () => {
    const config: LayoutConfig = {
      root: {
        type: 'row',
        content: [
          {
            type: 'stack',
            isClosable: false,
            content: [
              {
                type: 'component',
                componentType: TestTools.TEST_COMPONENT_NAME,
                isClosable: true,
                title: 'Closable In Non-Closable Stack',
              },
            ],
          },
          {
            type: 'component',
            componentType: TestTools.TEST_COMPONENT_NAME,
            title: 'Sibling',
          },
        ],
      },
    };

    layout = TestTools.createLayout(config);
    const stack = layout.rootItem?.contentItems[0] as Stack;
    const component = stack.contentItems[0] as ComponentItem;
    const tab = stack.header.tabs[0];

    expect(tab.closeElement?.style.display).toBe('');
    tab.closeElement?.click();

    expect(
      (component as unknown as { _isDestroyed: boolean })._isDestroyed,
    ).toBe(true);
    expect(stack.parent).not.toBeNull();
    expect(stack.contentItems).toHaveLength(0);
    expect(() => layout?.saveLayout()).not.toThrow();
  });

  it('keeps drag disabled when reorderEnabled is false even if isClosable is true', () => {
    const config: LayoutConfig = {
      settings: { reorderEnabled: false },
      root: {
        type: 'stack',
        content: [
          {
            type: 'component',
            componentType: TestTools.TEST_COMPONENT_NAME,
            isClosable: true,
          },
        ],
      },
    };

    layout = TestTools.createLayout(config);
    const stack = layout.rootItem as Stack;
    const tab = stack.header.tabs[0];

    expect(tab.reorderEnabled).toBe(false);
    startTabDrag(tab.element, 54);
    expect(TestTools.getDragProxy()).toBeNull();
  });

  it('updates stack header close button visibility when replaceComponent changes isClosable', () => {
    layout = TestTools.createLayout({
      root: {
        type: 'stack',
        content: [
          {
            type: 'component',
            componentType: TestTools.TEST_COMPONENT_NAME,
            isClosable: true,
          },
        ],
      },
    });

    const stack = layout.rootItem as Stack;
    const item = stack.contentItems[0] as ComponentItem;
    const stackClose =
      stack.header.controlsContainerElement.querySelector<HTMLElement>(
        '.lm_close',
      );
    expect(stackClose?.style.display).toBe('');

    item.container.replaceComponent({
      type: 'component',
      componentType: TestTools.TEST_COMPONENT_NAME,
      isClosable: false,
    });

    expect(stackClose?.style.display).toBe('none');
    expect(item.tab.closeElement?.style.display).toBe('none');
  });

  it('updates stack header close button visibility when replaceComponent flips isClosable false -> true', () => {
    layout = TestTools.createLayout({
      root: {
        type: 'stack',
        content: [
          {
            type: 'component',
            componentType: TestTools.TEST_COMPONENT_NAME,
            isClosable: false,
          },
          {
            type: 'component',
            componentType: TestTools.TEST_COMPONENT_NAME,
            isClosable: false,
          },
        ],
      },
    });

    const stack = layout.rootItem as Stack;
    const first = stack.contentItems[0] as ComponentItem;
    const second = stack.contentItems[1] as ComponentItem;
    const stackClose =
      stack.header.controlsContainerElement.querySelector<HTMLElement>(
        '.lm_close',
      );
    expect(stackClose?.style.display).toBe('none');

    // Flipping one tab keeps stack close hidden because the sibling is still non-closable.
    first.container.replaceComponent({
      type: 'component',
      componentType: TestTools.TEST_COMPONENT_NAME,
      isClosable: true,
    });
    expect(first.tab.closeElement?.style.display).toBe('');
    expect(second.tab.closeElement?.style.display).toBe('none');
    expect(stackClose?.style.display).toBe('none');

    // Flipping the remaining non-closable tab makes the stack close button visible again.
    second.container.replaceComponent({
      type: 'component',
      componentType: TestTools.TEST_COMPONENT_NAME,
      isClosable: true,
    });
    expect(second.tab.closeElement?.style.display).toBe('');
    expect(stackClose?.style.display).toBe('');
  });

  it('allows popping out an isClosable: false component via the header popout button', () => {
    const mockWindow = {
      closed: false,
      close: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      document: {
        createElement: () => document.createElement('div'),
        body: document.createElement('body'),
        head: document.createElement('head'),
        write: vi.fn(),
        close: vi.fn(),
      },
      location: { href: '' },
    } as unknown as Window;
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(mockWindow);

    layout = TestTools.createLayout({
      root: {
        type: 'stack',
        content: [
          {
            type: 'component',
            id: 'non-closable-popout',
            componentType: TestTools.TEST_COMPONENT_NAME,
            isClosable: false,
            title: 'Non-Closable Popout',
          },
        ],
      },
    });

    const stack = layout.rootItem as Stack;
    const popoutButton =
      stack.header.controlsContainerElement.querySelector<HTMLElement>(
        '.lm_popout',
      );
    expect(popoutButton).not.toBeNull();
    expect(popoutButton?.style.display).toBe('');

    popoutButton?.click();

    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(layout.openPopouts).toHaveLength(1);
    expect(layout.openPopouts[0].toConfig().root).toMatchObject({
      type: 'stack',
      content: [
        expect.objectContaining({
          id: 'non-closable-popout',
          isClosable: false,
        }),
      ],
    });
  });

  it('closes a closable tab on middle-click (auxclick) even when header.close is false', () => {
    layout = TestTools.createLayout({
      header: {
        close: false,
      },
      root: {
        type: 'stack',
        content: [
          {
            type: 'component',
            componentType: TestTools.TEST_COMPONENT_NAME,
            isClosable: true,
            title: 'Closable Tab',
          },
          {
            type: 'component',
            componentType: TestTools.TEST_COMPONENT_NAME,
            isClosable: false,
            title: 'Locked Tab',
          },
        ],
      },
    });

    const stack = layout.rootItem as Stack;
    const closableTab = stack.header.tabs[0];
    const lockedTab = stack.header.tabs[1];

    lockedTab.element.dispatchEvent(
      new MouseEvent('auxclick', { bubbles: true, button: 1 }),
    );
    expect(stack.contentItems).toHaveLength(2);

    closableTab.element.dispatchEvent(
      new MouseEvent('auxclick', { bubbles: true, button: 1 }),
    );
    expect(stack.contentItems).toHaveLength(1);
    expect((stack.contentItems[0] as ComponentItem).title).toBe('Locked Tab');
  });
});
