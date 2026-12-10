import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ComponentContainer,
  ComponentItem,
  RowOrColumn,
  StrelitLayout,
  type LayoutConfig,
} from '../../src';
import { GeometryBatchScheduler } from '../../src/ts/utils/geometry-batch-scheduler';

describe('rAF geometry batching', () => {
  const layouts: StrelitLayout[] = [];

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    for (const layout of layouts.splice(0)) {
      if (!layout.isDestroyed) {
        layout.destroy();
      }
    }
  });

  function createVirtualRowLayout(): {
    layout: StrelitLayout;
    virtualRectCounts: Map<ComponentContainer, number>;
  } {
    const layout = new StrelitLayout();
    layouts.push(layout);
    const virtualRectCounts = new Map<ComponentContainer, number>();

    layout.registerComponentFactoryFunction(
      'panel',
      (container: ComponentContainer) => {
        container.virtualRectingRequiredEvent = (target) => {
          virtualRectCounts.set(
            target,
            (virtualRectCounts.get(target) ?? 0) + 1,
          );
        };
        return {
          component: {},
          virtual: true,
        };
      },
    );

    const config: LayoutConfig = {
      root: {
        type: 'row',
        content: [
          { type: 'component', componentType: 'panel', title: 'Left' },
          { type: 'component', componentType: 'panel', title: 'Right' },
        ],
      },
    };
    layout.loadLayout(config);
    virtualRectCounts.clear();
    return { layout, virtualRectCounts };
  }

  it('coalesces rapid ResizeObserver bursts into a single rAF pass', () => {
    vi.useFakeTimers();
    const { layout, virtualRectCounts } = createVirtualRowLayout();
    layout.resizeDebounceInterval = 0;

    const scheduledCallbacks: FrameRequestCallback[] = [];
    const rafSpy = vi
      .spyOn(globalThis, 'requestAnimationFrame')
      .mockImplementation((callback) => {
        scheduledCallbacks.push(callback);
        return scheduledCallbacks.length;
      });

    const updateSizeSpy = vi.spyOn(layout, 'updateSizeFromContainer');
    const internals = layout as unknown as {
      handleContainerResize(): void;
      scheduleContainerResizeUpdate(): void;
    };

    for (let i = 0; i < 5; i++) {
      internals.handleContainerResize();
    }
    vi.advanceTimersByTime(1);

    // Also burst scheduleContainerResizeUpdate directly in the same frame
    internals.scheduleContainerResizeUpdate();
    internals.scheduleContainerResizeUpdate();

    expect(rafSpy).toHaveBeenCalledTimes(1);
    expect(updateSizeSpy).not.toHaveBeenCalled();

    scheduledCallbacks[0](16);

    expect(updateSizeSpy).toHaveBeenCalledTimes(1);
    for (const count of virtualRectCounts.values()) {
      expect(count).toBeLessThanOrEqual(1);
    }
  });

  it('coalesces container resize and splitter drag stop into one rAF frame', () => {
    const { layout } = createVirtualRowLayout();
    const row = layout.rootItem as RowOrColumn;
    for (const item of row.contentItems) {
      item.element.style.width = '200px';
    }

    const scheduledCallbacks: FrameRequestCallback[] = [];
    const rafSpy = vi
      .spyOn(globalThis, 'requestAnimationFrame')
      .mockImplementation((callback) => {
        scheduledCallbacks.push(callback);
        return 100 + scheduledCallbacks.length;
      });

    const rowUpdateSpy = vi.spyOn(row, 'updateSize');
    const layoutUpdateSpy = vi.spyOn(layout, 'updateSizeFromContainer');

    const layoutInternals = layout as unknown as {
      scheduleContainerResizeUpdate(): void;
    };
    const rowInternals = row as unknown as {
      _splitter: unknown[];
      _splitterPosition: number;
      onSplitterDragStop(splitter: unknown): void;
    };

    layoutInternals.scheduleContainerResizeUpdate();
    rowInternals._splitterPosition = 40;
    rowInternals.onSplitterDragStop(rowInternals._splitter[0]);

    expect(rafSpy).toHaveBeenCalledTimes(1);
    expect(rowUpdateSpy).not.toHaveBeenCalled();
    expect(layoutUpdateSpy).not.toHaveBeenCalled();

    scheduledCallbacks[0](16);

    expect(layoutUpdateSpy).toHaveBeenCalledTimes(1);
    expect(rowUpdateSpy).toHaveBeenCalled();
  });

  it('deduplicates virtualRectingRequiredEvent within a single geometry pass', () => {
    const { layout, virtualRectCounts } = createVirtualRowLayout();
    const container = (
      layout.rootItem!.contentItems[0].contentItems[0] as ComponentItem
    ).container;

    layout.beginVirtualSizedContainerAdding();
    layout.addVirtualSizedContainer(container);
    layout.addVirtualSizedContainer(container);
    layout.addVirtualSizedContainer(container);
    layout.endVirtualSizedContainerAdding();

    expect(virtualRectCounts.get(container)).toBe(1);
  });

  it('flushes pending geometry updates synchronously on saveLayout(), setSize(), and updateRootSize()', () => {
    const { layout } = createVirtualRowLayout();
    const row = layout.rootItem as RowOrColumn;
    for (const item of row.contentItems) {
      item.element.style.width = '200px';
    }

    const scheduledCallbacks: FrameRequestCallback[] = [];
    vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(
      (callback) => {
        scheduledCallbacks.push(callback);
        return 200 + scheduledCallbacks.length;
      },
    );
    const cancelSpy = vi.spyOn(globalThis, 'cancelAnimationFrame');

    const rowUpdateSpy = vi.spyOn(row, 'updateSize');
    const rowInternals = row as unknown as {
      _splitter: unknown[];
      _splitterPosition: number;
      _resizeFrame: number | undefined;
      onSplitterDragStop(splitter: unknown): void;
    };

    // 1. saveLayout() flushes pending splitter update synchronously
    rowInternals._splitterPosition = 50;
    rowInternals.onSplitterDragStop(rowInternals._splitter[0]);
    expect(rowInternals._resizeFrame).toBeDefined();
    expect(rowUpdateSpy).not.toHaveBeenCalled();

    const saved = layout.saveLayout();
    expect(saved.resolved).toBe(true);
    expect(cancelSpy).toHaveBeenCalledWith(201);
    expect(rowUpdateSpy).toHaveBeenCalledTimes(1);
    expect(rowInternals._resizeFrame).toBeUndefined();

    // 2. setSize() cancels pending container-resize and updates synchronously
    const layoutInternals = layout as unknown as {
      scheduleContainerResizeUpdate(): void;
    };
    const updateFromContainerSpy = vi.spyOn(layout, 'updateSizeFromContainer');
    layoutInternals.scheduleContainerResizeUpdate();
    layout.setSize(800, 600);
    expect(cancelSpy).toHaveBeenCalledWith(202);
    expect(updateFromContainerSpy).not.toHaveBeenCalled();
    expect(layout.width).toBe(800);
    expect(layout.height).toBe(600);

    // 3. updateRootSize() flushes pending splitter update synchronously
    rowUpdateSpy.mockClear();
    rowInternals._splitterPosition = -20;
    rowInternals.onSplitterDragStop(rowInternals._splitter[0]);
    layout.updateRootSize();
    expect(cancelSpy).toHaveBeenCalledWith(203);
    expect(rowUpdateSpy).toHaveBeenCalled();
    expect(rowInternals._resizeFrame).toBeUndefined();
  });

  it('cancels pending rAF and prevents post-destroy execution on destroy()', () => {
    const { layout, virtualRectCounts } = createVirtualRowLayout();

    const scheduledCallbacks: FrameRequestCallback[] = [];
    vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(
      (callback) => {
        scheduledCallbacks.push(callback);
        return 300 + scheduledCallbacks.length;
      },
    );
    const cancelSpy = vi.spyOn(globalThis, 'cancelAnimationFrame');

    const updateFromContainerSpy = vi.spyOn(layout, 'updateSizeFromContainer');
    const layoutInternals = layout as unknown as {
      scheduleContainerResizeUpdate(): void;
    };

    layoutInternals.scheduleContainerResizeUpdate();
    expect(scheduledCallbacks).toHaveLength(1);

    layout.destroy();

    expect(cancelSpy).toHaveBeenCalledWith(301);
    scheduledCallbacks[0](16);
    expect(updateFromContainerSpy).not.toHaveBeenCalled();
    expect(virtualRectCounts.size).toBe(0);
  });

  it('falls back to synchronous execution when requestAnimationFrame is unavailable', () => {
    const { layout } = createVirtualRowLayout();
    const row = layout.rootItem as RowOrColumn;
    for (const item of row.contentItems) {
      item.element.style.width = '200px';
    }
    const rowUpdateSpy = vi.spyOn(row, 'updateSize');
    const rowInternals = row as unknown as {
      _splitter: unknown[];
      _splitterPosition: number;
      _resizeFrame: number | undefined;
      onSplitterDragStop(splitter: unknown): void;
    };

    const originalRaf = globalThis.requestAnimationFrame;
    const originalCancelRaf = globalThis.cancelAnimationFrame;
    Object.defineProperty(globalThis, 'requestAnimationFrame', {
      value: undefined,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'cancelAnimationFrame', {
      value: undefined,
      configurable: true,
      writable: true,
    });

    try {
      rowInternals._splitterPosition = 25;
      rowInternals.onSplitterDragStop(rowInternals._splitter[0]);

      expect(rowInternals._resizeFrame).toBeUndefined();
      expect(rowUpdateSpy).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(globalThis, 'requestAnimationFrame', {
        value: originalRaf,
        configurable: true,
        writable: true,
      });
      Object.defineProperty(globalThis, 'cancelAnimationFrame', {
        value: originalCancelRaf,
        configurable: true,
        writable: true,
      });
    }
  });

  it('executes remaining queued tasks and rethrows the first error when a task throws', () => {
    const scheduler = new GeometryBatchScheduler();
    const scheduledCallbacks: FrameRequestCallback[] = [];
    vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(
      (callback) => {
        scheduledCallbacks.push(callback);
        return scheduledCallbacks.length;
      },
    );

    const firstError = new Error('first geometry task failed');
    const secondTask = vi.fn();

    scheduler.schedule('first', () => {
      throw firstError;
    });
    scheduler.schedule('second', secondTask);

    expect(() => scheduler.flush()).toThrow(firstError);
    expect(secondTask).toHaveBeenCalledOnce();
    expect(scheduler.hasPending).toBe(false);
  });

  it('skips a queued task if an earlier task in the same flush cancels it', () => {
    const scheduler = new GeometryBatchScheduler();
    const scheduledCallbacks: FrameRequestCallback[] = [];
    vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(
      (callback) => {
        scheduledCallbacks.push(callback);
        return scheduledCallbacks.length;
      },
    );

    const taskB = vi.fn();
    scheduler.schedule('task-a', () => {
      scheduler.cancel('container-resize');
    });
    scheduler.schedule('container-resize', taskB);

    scheduler.flush();

    expect(taskB).not.toHaveBeenCalled();
    expect(scheduler.hasPending).toBe(false);
  });

  it('defers a rescheduled key to the next frame instead of running the stale task', () => {
    const scheduler = new GeometryBatchScheduler();
    const scheduledCallbacks: FrameRequestCallback[] = [];
    vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(
      (callback) => {
        scheduledCallbacks.push(callback);
        return scheduledCallbacks.length;
      },
    );

    const staleTask = vi.fn();
    const replacementTask = vi.fn();
    scheduler.schedule('task-a', () => {
      scheduler.schedule('task-b', replacementTask);
    });
    scheduler.schedule('task-b', staleTask);

    scheduler.flush();

    expect(staleTask).not.toHaveBeenCalled();
    expect(replacementTask).not.toHaveBeenCalled();
    expect(scheduler.hasPending).toBe(true);
    expect(scheduledCallbacks).toHaveLength(2);

    scheduledCallbacks[1](32);
    expect(replacementTask).toHaveBeenCalledOnce();
    expect(scheduler.hasPending).toBe(false);
  });

  it('executes remaining tasks only once on re-entrant flush()', () => {
    const scheduler = new GeometryBatchScheduler();
    vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(() => 1);

    const taskB = vi.fn();
    scheduler.schedule('task-a', () => {
      scheduler.flush();
    });
    scheduler.schedule('task-b', taskB);

    scheduler.flush();

    expect(taskB).toHaveBeenCalledOnce();
    expect(scheduler.hasPending).toBe(false);
  });

  it('does not corrupt or skip virtual rect notifications when saveLayout() is called from a virtual recting handler during a batched splitter + container-resize flush', () => {
    const layout = new StrelitLayout();
    layouts.push(layout);
    const virtualRectCounts = new Map<ComponentContainer, number>();

    layout.registerComponentFactoryFunction(
      'virtual-panel',
      () => ({ rootHtmlElement: document.createElement('div') }),
      true,
    );
    layout.loadLayout({
      root: {
        type: 'row',
        content: [
          { type: 'component', componentType: 'virtual-panel', title: 'Left' },
          { type: 'component', componentType: 'virtual-panel', title: 'Right' },
        ],
      },
    });

    const row = layout.rootItem as RowOrColumn;
    const leftItem = row.contentItems[0].contentItems[0] as ComponentItem;
    const rightItem = row.contentItems[1].contentItems[0] as ComponentItem;
    const leftContainer = leftItem.container;
    const rightContainer = rightItem.container;

    // jsdom reports offsetWidth/offsetHeight as 0; derive them from inline styles
    // (and inherit stack dimensions for child ComponentItems) so updateSize(false)
    // observes real dimension changes across splitter & container resize.
    for (const el of [
      layout.container,
      row.element,
      row.contentItems[0].element,
      row.contentItems[1].element,
    ]) {
      Object.defineProperty(el, 'offsetWidth', {
        configurable: true,
        get() {
          const parsed = Number.parseFloat((this as HTMLElement).style.width);
          return Number.isFinite(parsed) ? parsed : 400;
        },
      });
      Object.defineProperty(el, 'offsetHeight', {
        configurable: true,
        get() {
          const parsed = Number.parseFloat((this as HTMLElement).style.height);
          return Number.isFinite(parsed) ? parsed : 300;
        },
      });
    }
    for (const [item, stack] of [
      [leftItem, row.contentItems[0]],
      [rightItem, row.contentItems[1]],
    ] as const) {
      Object.defineProperty(item.element, 'offsetWidth', {
        configurable: true,
        get: () => stack.element.offsetWidth,
      });
      Object.defineProperty(item.element, 'offsetHeight', {
        configurable: true,
        get: () => stack.element.offsetHeight,
      });
    }

    layout.setSize(400, 300);

    let savedConfig: ReturnType<StrelitLayout['saveLayout']> | undefined;
    let saveCalls = 0;
    const originalLeftRecting = leftContainer.virtualRectingRequiredEvent;
    leftContainer.virtualRectingRequiredEvent = (target, width, height) => {
      originalLeftRecting?.(target, width, height);
      virtualRectCounts.set(target, (virtualRectCounts.get(target) ?? 0) + 1);
      if (saveCalls === 0) {
        saveCalls++;
        savedConfig = layout.saveLayout();
      }
    };
    const originalRightRecting = rightContainer.virtualRectingRequiredEvent;
    rightContainer.virtualRectingRequiredEvent = (target, width, height) => {
      originalRightRecting?.(target, width, height);
      virtualRectCounts.set(target, (virtualRectCounts.get(target) ?? 0) + 1);
    };

    const scheduledCallbacks: FrameRequestCallback[] = [];
    vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(
      (callback) => {
        scheduledCallbacks.push(callback);
        return 400 + scheduledCallbacks.length;
      },
    );

    const updateSizeFromContainerSpy = vi.spyOn(
      layout,
      'updateSizeFromContainer',
    );
    const layoutInternals = layout as unknown as {
      scheduleContainerResizeUpdate(): void;
    };
    const rowInternals = row as unknown as {
      _splitter: unknown[];
      _splitterPosition: number;
      onSplitterDragStop(splitter: unknown): void;
    };

    // Splitter update precedes container resize in the same rAF batch
    rowInternals._splitterPosition = 40;
    rowInternals.onSplitterDragStop(rowInternals._splitter[0]);
    layoutInternals.scheduleContainerResizeUpdate();

    expect(scheduledCallbacks).toHaveLength(1);
    scheduledCallbacks[0](16);

    expect(saveCalls).toBe(1);
    expect(savedConfig?.resolved).toBe(true);
    expect(updateSizeFromContainerSpy).toHaveBeenCalledTimes(1);
    expect(virtualRectCounts.get(leftContainer)).toBeGreaterThanOrEqual(1);
    expect(virtualRectCounts.get(rightContainer)).toBeGreaterThanOrEqual(1);
  });

  it('does not corrupt or skip virtual rect notifications when saveLayout() is called from a virtual resize listener', () => {
    const layout = new StrelitLayout();
    layouts.push(layout);
    const resizeOrder: string[] = [];

    layout.registerComponentFactoryFunction(
      'virtual-panel',
      () => ({ rootHtmlElement: document.createElement('div') }),
      true,
    );
    layout.loadLayout({
      root: {
        type: 'row',
        content: [
          { type: 'component', componentType: 'virtual-panel', title: 'Left' },
          { type: 'component', componentType: 'virtual-panel', title: 'Right' },
        ],
      },
    });

    const row = layout.rootItem as RowOrColumn;
    const leftItem = row.contentItems[0].contentItems[0] as ComponentItem;
    const rightItem = row.contentItems[1].contentItems[0] as ComponentItem;
    const leftContainer = leftItem.container;
    const rightContainer = rightItem.container;

    for (const el of [
      layout.container,
      row.element,
      row.contentItems[0].element,
      row.contentItems[1].element,
    ]) {
      Object.defineProperty(el, 'offsetWidth', {
        configurable: true,
        get() {
          const parsed = Number.parseFloat((this as HTMLElement).style.width);
          return Number.isFinite(parsed) ? parsed : 400;
        },
      });
      Object.defineProperty(el, 'offsetHeight', {
        configurable: true,
        get() {
          const parsed = Number.parseFloat((this as HTMLElement).style.height);
          return Number.isFinite(parsed) ? parsed : 300;
        },
      });
    }
    for (const [item, stack] of [
      [leftItem, row.contentItems[0]],
      [rightItem, row.contentItems[1]],
    ] as const) {
      Object.defineProperty(item.element, 'offsetWidth', {
        configurable: true,
        get: () => stack.element.offsetWidth,
      });
      Object.defineProperty(item.element, 'offsetHeight', {
        configurable: true,
        get: () => stack.element.offsetHeight,
      });
    }

    layout.setSize(400, 300);

    let savedConfig: ReturnType<StrelitLayout['saveLayout']> | undefined;
    leftContainer.on('resize', () => {
      resizeOrder.push('left');
      if (savedConfig === undefined) {
        savedConfig = layout.saveLayout();
      }
    });
    rightContainer.on('resize', () => {
      resizeOrder.push('right');
    });

    const scheduledCallbacks: FrameRequestCallback[] = [];
    vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(
      (callback) => {
        scheduledCallbacks.push(callback);
        return 500 + scheduledCallbacks.length;
      },
    );

    const layoutInternals = layout as unknown as {
      scheduleContainerResizeUpdate(): void;
    };
    const rowInternals = row as unknown as {
      _splitter: unknown[];
      _splitterPosition: number;
      onSplitterDragStop(splitter: unknown): void;
    };

    rowInternals._splitterPosition = 40;
    rowInternals.onSplitterDragStop(rowInternals._splitter[0]);
    layoutInternals.scheduleContainerResizeUpdate();

    scheduledCallbacks[0](16);

    expect(savedConfig?.resolved).toBe(true);
    expect(resizeOrder).toEqual(['left', 'right', 'left', 'right']);
  });
});
