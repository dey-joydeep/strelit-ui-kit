import { describe, expect, it, vi } from 'vitest';
import {
  ComponentContainer,
  ComponentItem,
  Side,
  StrelitLayout,
} from '../../src';

describe('ComponentContainer sizing', () => {
  it('leaves sizes unchanged for invalid requested dimensions', () => {
    const layout = new StrelitLayout();
    try {
      layout.registerComponentFactoryFunction('panel', () => undefined);
      layout.loadLayout({
        root: {
          type: 'row',
          content: [
            { type: 'component', id: 'target', componentType: 'panel' },
            { type: 'component', componentType: 'panel' },
          ],
        },
      });
      const item = layout.findFirstComponentItemById('target') as ComponentItem;
      const row = item.parentItem.parent;
      const before = row?.contentItems.map((child) => child.size);
      for (const invalidWidth of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
        expect(item.container.setSize(invalidWidth, 100)).toBe(false);
        expect(row?.contentItems.map((child) => child.size)).toEqual(before);
      }
    } finally {
      layout.destroy();
    }
  });

  it('returns false when no row or column ancestor can be resized', () => {
    const layout = new StrelitLayout();
    try {
      layout.registerComponentFactoryFunction('panel', () => undefined);
      layout.loadLayout({
        root: { type: 'component', componentType: 'panel' },
      });
      const item = layout.rootItem?.contentItems[0] as ComponentItem;
      expect(item.container.setSize(100, 100)).toBe(false);
    } finally {
      layout.destroy();
    }
  });

  it('redistributes released size in proportion to sibling sizes', () => {
    const layout = new StrelitLayout();
    try {
      layout.registerComponentFactoryFunction('panel', () => undefined);
      layout.loadLayout({
        root: {
          type: 'row',
          content: [
            {
              type: 'component',
              id: 'target',
              componentType: 'panel',
              size: '50%',
            },
            { type: 'component', componentType: 'panel', size: '25%' },
            { type: 'component', componentType: 'panel', size: '25%' },
          ],
        },
      });
      const item = layout.findFirstComponentItemById('target') as ComponentItem;
      const row = item.parentItem.parent;
      (item.container as unknown as { _width: number })._width = 100;
      Object.defineProperty(item.parentItem.element, 'offsetWidth', {
        configurable: true,
        value: 100,
      });

      expect(item.container.setSize(50, 100)).toBe(true);
      const sizes = row?.contentItems.map((child) => child.size) ?? [];
      expect(sizes[0]).toBeCloseTo(25);
      expect(sizes[1]).toBeCloseTo(37.5);
      expect(sizes[2]).toBeCloseTo(37.5);
    } finally {
      layout.destroy();
    }
  });

  it('does not corrupt sibling sizes when the current dimension is zero', () => {
    const layout = new StrelitLayout();
    try {
      layout.registerComponentFactoryFunction(
        'panel',
        (_container: ComponentContainer) => undefined,
      );
      layout.loadLayout({
        root: {
          type: 'row',
          content: [
            {
              type: 'component',
              id: 'zero-size',
              componentType: 'panel',
              size: '0%',
            },
            {
              type: 'component',
              componentType: 'panel',
              size: '100%',
            },
          ],
        },
      });
      const item = layout.findFirstComponentItemById(
        'zero-size',
      ) as ComponentItem;
      const row = item.parentItem.parent;
      expect(row?.isRow).toBe(true);
      const originalSizes = row?.contentItems.map(
        (contentItem) => contentItem.size,
      );
      (
        item.container as unknown as {
          _width: number;
        }
      )._width = 0;

      expect(item.container.setSize(100, 100)).toBe(false);
      expect(row?.contentItems.map((contentItem) => contentItem.size)).toEqual(
        originalSizes,
      );
      expect(
        row?.contentItems.every((contentItem) =>
          Number.isFinite(contentItem.size),
        ),
      ).toBe(true);
    } finally {
      layout.destroy();
    }
  });

  it('takes growth only from sibling space above minimum sizes', () => {
    const layout = new StrelitLayout();
    try {
      layout.registerComponentFactoryFunction(
        'panel',
        (_container: ComponentContainer) => undefined,
      );
      layout.loadLayout({
        dimensions: { defaultMinItemWidth: '10px' },
        root: {
          type: 'row',
          content: [
            {
              type: 'component',
              id: 'target',
              componentType: 'panel',
              size: '10%',
            },
            {
              type: 'component',
              componentType: 'panel',
              size: '1%',
            },
            {
              type: 'component',
              componentType: 'panel',
              size: '89%',
            },
          ],
        },
      });
      const item = layout.findFirstComponentItemById('target') as ComponentItem;
      const row = item.parentItem.parent;
      expect(row?.isRow).toBe(true);
      (
        item.container as unknown as {
          _width: number;
        }
      )._width = 96;
      const previousTotal =
        row?.contentItems.reduce(
          (total, contentItem) => total + contentItem.size,
          0,
        ) ?? 0;

      expect(item.container.setSize(192, 100)).toBe(true);
      const sizes =
        row?.contentItems.map((contentItem) => contentItem.size) ?? [];
      expect(sizes.every((size) => Number.isFinite(size) && size >= 0)).toBe(
        true,
      );
      expect(sizes.reduce((total, size) => total + size, 0)).toBeCloseTo(
        previousTotal,
      );
      expect(sizes[1]).toBeGreaterThan(0);
    } finally {
      layout.destroy();
    }
  });

  it.each([
    { direction: 'row' as const, header: 'left' as const },
    { direction: 'row' as const, header: 'right' as const },
    { direction: 'column' as const, header: 'top' as const },
    { direction: 'column' as const, header: 'bottom' as const },
  ])(
    'includes a $header header when resizing content in a $direction',
    ({ direction, header }) => {
      const layout = new StrelitLayout();
      try {
        layout.registerComponentFactoryFunction('panel', () => undefined);
        layout.loadLayout({
          root: {
            type: direction,
            content: [
              {
                type: 'stack',
                size: '50%',
                header: { show: header },
                content: [
                  {
                    type: 'component',
                    id: 'target',
                    componentType: 'panel',
                  },
                ],
              },
              {
                type: 'stack',
                size: '50%',
                content: [{ type: 'component', componentType: 'panel' }],
              },
            ],
          },
        });
        const item = layout.findFirstComponentItemById(
          'target',
        ) as ComponentItem;
        const stack = item.parentItem;
        const rowOrColumn = stack.parent;
        const containerInternals = item.container as unknown as {
          _width: number;
          _height: number;
        };
        containerInternals._width = 90;
        containerInternals._height = 90;
        Object.defineProperty(
          stack.element,
          direction === 'row' ? 'offsetWidth' : 'offsetHeight',
          { configurable: true, value: 100 },
        );

        expect(item.container.setSize(140, 140)).toBe(true);
        expect(rowOrColumn?.contentItems[0].size).toBeCloseTo(75);
        expect(rowOrColumn?.contentItems[1].size).toBeCloseTo(25);
      } finally {
        layout.destroy();
      }
    },
  );

  it.each([
    { headerPosition: Side.top, axis: 'height' as const },
    { headerPosition: Side.bottom, axis: 'height' as const },
    { headerPosition: Side.left, axis: 'width' as const },
    { headerPosition: Side.right, axis: 'width' as const },
  ])(
    'clamps stack content size to 0px and notifies virtual recting for $headerPosition headers when shrunk below headerHeight',
    ({ headerPosition, axis }) => {
      const container = document.createElement('div');
      document.body.appendChild(container);
      const layout = new StrelitLayout(container);
      const virtualRoot = document.createElement('div');

      const bindStyleBackedOffsets = (element: HTMLElement) => {
        Object.defineProperty(element, 'offsetWidth', {
          configurable: true,
          get: () => Number.parseFloat(element.style.width) || 0,
        });
        Object.defineProperty(element, 'offsetHeight', {
          configurable: true,
          get: () => Number.parseFloat(element.style.height) || 0,
        });
      };

      try {
        layout.registerComponentFactoryFunction(
          'panel',
          () => ({ rootHtmlElement: virtualRoot }),
          true,
        );

        layout.loadLayout({
          dimensions: {
            headerHeight: 20,
            defaultMinItemHeight: '0px',
            defaultMinItemWidth: '0px',
          },
          root: {
            type: 'stack',
            header: { show: headerPosition },
            content: [
              {
                type: 'component',
                id: 'target',
                componentType: 'panel',
              },
            ],
          },
        });

        const item = layout.findFirstComponentItemById(
          'target',
        ) as ComponentItem;
        const stack = item.parentItem;
        bindStyleBackedOffsets(stack.element);
        bindStyleBackedOffsets(item.element);

        stack.element.style.width = '200px';
        stack.element.style.height = '200px';
        stack.updateSize(false);

        expect(item.element.style[axis]).toBe('180px');
        expect(virtualRoot.style[axis]).toBe('180px');

        const originalRecting = item.container.virtualRectingRequiredEvent!;
        const rectSpy = vi.fn(originalRecting);
        item.container.virtualRectingRequiredEvent = rectSpy;

        // Shrink below headerHeight (10px) and then to 0px: must clamp to 0px, not leave stale 180px.
        stack.element.style[axis] = '10px';
        stack.updateSize(false);
        expect(item.element.style[axis]).toBe('0px');
        expect(virtualRoot.style[axis]).toBe('0px');
        expect(rectSpy).toHaveBeenCalledWith(
          item.container,
          axis === 'width' ? 0 : 200,
          axis === 'height' ? 0 : 200,
        );

        stack.element.style[axis] = '0px';
        stack.updateSize(false);
        expect(item.element.style[axis]).toBe('0px');
        expect(virtualRoot.style[axis]).toBe('0px');
        expect(
          (
            stack as unknown as {
              _childElementContainer: HTMLElement;
            }
          )._childElementContainer.style[axis],
        ).toBe('0px');
      } finally {
        layout.destroy();
        container.remove();
      }
    },
  );
});
