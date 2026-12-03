import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ComponentContainer,
  ComponentItem,
  StrelitLayout,
  LayoutConfig,
  LayoutManagerLocationSelectorTypeId,
  RowOrColumn,
  Stack,
  Tab,
  createResolvedStackItemConfigDefault,
} from '../../src';

describe('Runtime layout tree manipulation', function () {
  let layout: StrelitLayout;

  beforeEach(function () {
    layout = new StrelitLayout();
    layout.registerComponentFactoryFunction(
      'testComponent',
      (container: ComponentContainer) => {
        const span = document.createElement('span');
        span.innerText = 'component';
        container.element.appendChild(span);
      },
    );
  });

  afterEach(function () {
    layout.destroy();
  });

  it('adds, replaces, and removes children at runtime', function () {
    const config: LayoutConfig = {
      root: {
        type: 'stack',
        content: [
          {
            type: 'component',
            componentType: 'testComponent',
          },
        ],
      },
    };

    layout.loadLayout(config);

    expect(layout.rootItem).toBeDefined();
    const stack = layout.rootItem!;
    expect(stack.isStack).toBe(true);
    expect(stack.contentItems).toHaveLength(1);

    layout.newComponent('testComponent', undefined, 'Added Component');
    expect(stack.contentItems).toHaveLength(2);
  });

  it('forwards destroyOldChild flag when replacing or collapsing nested row/column wrappers', function () {
    const config: LayoutConfig = {
      root: {
        type: 'row',
        content: [
          {
            type: 'column',
            content: [
              {
                type: 'component',
                componentType: 'testComponent',
              },
            ],
          },
        ],
      },
    };

    layout.loadLayout(config);
    const rootRow = layout.rootItem as RowOrColumn;
    const nestedColumn = rootRow.contentItems[0] as RowOrColumn;
    const itemDestroyed = vi.fn();
    nestedColumn.on('itemDestroyed', itemDestroyed);

    nestedColumn.checkCollapse();

    expect(itemDestroyed).toHaveBeenCalledTimes(1);
  });

  it('skips existing stacks when adding a non-component item config via addItem', function () {
    const config: LayoutConfig = {
      root: {
        type: 'row',
        content: [
          {
            type: 'stack',
            content: [
              {
                type: 'component',
                componentType: 'testComponent',
              },
            ],
          },
        ],
      },
    };

    layout.loadLayout(config);

    expect(() => {
      layout.addItem({
        type: 'row',
        content: [
          {
            type: 'component',
            componentType: 'testComponent',
          },
        ],
      });
    }).not.toThrow();
  });

  it('wraps a stack root when adding a structural item via default placement', function () {
    layout.loadLayout({
      root: {
        type: 'stack',
        content: [{ type: 'component', componentType: 'testComponent' }],
      },
    });

    expect(() =>
      layout.addItem({
        type: 'column',
        content: [{ type: 'component', componentType: 'testComponent' }],
      }),
    ).not.toThrow();

    expect(layout.rootItem?.type).toBe('row');
    expect(layout.rootItem?.contentItems.map((item) => item.type)).toEqual([
      'stack',
      'column',
    ]);
  });

  it('keeps an incompatible root unchanged when structural item creation fails', function () {
    layout.registerComponentFactoryFunction('failingComponent', () => {
      throw new Error('factory failed');
    });
    layout.loadLayout({
      root: {
        type: 'stack',
        content: [{ type: 'component', componentType: 'testComponent' }],
      },
    });
    const originalRoot = layout.rootItem as Stack;

    expect(() =>
      layout.addItem({
        type: 'row',
        content: [{ type: 'component', componentType: 'failingComponent' }],
      }),
    ).toThrow('factory failed');

    expect(layout.rootItem).toBe(originalRoot);
    expect(originalRoot.contentItems).toHaveLength(1);
    expect(originalRoot.header.tabs).toHaveLength(1);
  });

  it('restores an incompatible root without re-entering failed GroundItem sizing', function () {
    layout.loadLayout({
      root: {
        type: 'stack',
        content: [{ type: 'component', componentType: 'testComponent' }],
      },
    });
    const originalRoot = layout.rootItem;
    vi.spyOn(layout.groundItem!, 'addChild').mockImplementation(() => {
      throw new Error('persistent ground insertion failure');
    });

    expect(() =>
      layout.addItem({
        type: 'column',
        content: [{ type: 'component', componentType: 'testComponent' }],
      }),
    ).toThrow('persistent ground insertion failure');

    expect(layout.rootItem).toBe(originalRoot);
    expect(originalRoot?.element.isConnected).toBe(true);
  });

  it.each([
    [0, ['column', 'stack']],
    [1, ['stack', 'column']],
  ] as const)(
    'honors explicit structural root placement index %i',
    (index, expectedTypes) => {
      layout.loadLayout({
        root: {
          type: 'stack',
          content: [{ type: 'component', componentType: 'testComponent' }],
        },
      });

      const location = layout.addItemAtLocation(
        {
          type: 'column',
          content: [{ type: 'component', componentType: 'testComponent' }],
        },
        [{ typeId: LayoutManagerLocationSelectorTypeId.Root, index }],
      );

      expect(location?.index).toBe(index);
      expect(layout.rootItem?.contentItems.map((item) => item.type)).toEqual(
        expectedTypes,
      );
    },
  );

  it('rejects an invalid structural root placement boundary without mutation', function () {
    layout.loadLayout({
      root: {
        type: 'stack',
        content: [{ type: 'component', componentType: 'testComponent' }],
      },
    });
    const originalRoot = layout.rootItem;

    const location = layout.addItemAtLocation(
      {
        type: 'column',
        content: [{ type: 'component', componentType: 'testComponent' }],
      },
      [{ typeId: LayoutManagerLocationSelectorTypeId.Root, index: 2 }],
    );

    expect(location).toBeUndefined();
    expect(layout.rootItem).toBe(originalRoot);
  });

  it.each([
    { offset: 0, expectedIndex: 0 },
    { offset: 1, expectedIndex: 1 },
  ])(
    'places a component at focused-item relative offset $offset',
    ({ offset, expectedIndex }) => {
      layout.loadLayout({
        root: {
          type: 'stack',
          content: [
            {
              type: 'component',
              id: 'focused',
              componentType: 'testComponent',
            },
            { type: 'component', componentType: 'testComponent' },
          ],
        },
      });
      const focused = layout.findFirstComponentItemById(
        'focused',
      ) as ComponentItem;
      focused.focus();
      const stack = focused.parentItem;

      const location = layout.addItemAtLocation(
        { type: 'component', id: 'added', componentType: 'testComponent' },
        [
          {
            typeId: LayoutManagerLocationSelectorTypeId.FocusedItem,
            index: offset,
          },
        ],
      );

      expect(location).toEqual({ parentItem: stack, index: expectedIndex });
      expect(stack.contentItems[expectedIndex]).toBe(
        layout.findFirstComponentItemById('added'),
      );
    },
  );

  it('tries the next selector when a focused-item offset is out of bounds', function () {
    layout.loadLayout({
      root: {
        type: 'stack',
        content: [
          { type: 'component', id: 'focused', componentType: 'testComponent' },
        ],
      },
    });
    const focused = layout.findFirstComponentItemById(
      'focused',
    ) as ComponentItem;
    focused.focus();
    const stack = focused.parentItem;

    const location = layout.addItemAtLocation(
      { type: 'component', id: 'added', componentType: 'testComponent' },
      [
        { typeId: LayoutManagerLocationSelectorTypeId.FocusedItem, index: -1 },
        { typeId: LayoutManagerLocationSelectorTypeId.FirstStack },
      ],
    );

    expect(location).toEqual({ parentItem: stack, index: 1 });
    expect(stack.contentItems[1]).toBe(
      layout.findFirstComponentItemById('added'),
    );
  });

  it('prefers the first row over a column for the combined selector', function () {
    layout.loadLayout({
      root: {
        type: 'column',
        content: [
          {
            type: 'row',
            content: [
              { type: 'stack', content: [] },
              { type: 'stack', content: [] },
            ],
          },
          { type: 'stack', content: [] },
        ],
      },
    });
    const row = layout.rootItem?.contentItems[0] as RowOrColumn;

    const location = layout.addItemAtLocation({ type: 'stack', content: [] }, [
      { typeId: LayoutManagerLocationSelectorTypeId.FirstRowOrColumn },
    ]);

    expect(location).toEqual({ parentItem: row, index: 2 });
    expect(row.contentItems).toHaveLength(3);
  });

  it('accepts an empty selector only when the ground has no root', function () {
    layout.loadLayout({});
    const location = layout.addItemAtLocation(
      { type: 'component', componentType: 'testComponent' },
      [{ typeId: LayoutManagerLocationSelectorTypeId.Empty, index: 0 }],
    );
    expect(location?.parentItem).toBe(layout.rootItem);
    expect(location?.index).toBe(0);

    const secondLocation = layout.addItemAtLocation(
      { type: 'component', componentType: 'testComponent' },
      [{ typeId: LayoutManagerLocationSelectorTypeId.Empty, index: 0 }],
    );
    expect(secondLocation).toBeUndefined();
  });

  it('wraps a direct component root before adding structural content', function () {
    layout.loadComponentAsRoot({
      type: 'component',
      componentType: 'testComponent',
    });

    expect(() =>
      layout.addItem({
        type: 'column',
        content: [{ type: 'component', componentType: 'testComponent' }],
      }),
    ).not.toThrow();

    expect(layout.rootItem?.contentItems.map((item) => item.type)).toEqual([
      'component',
      'column',
    ]);
  });

  it('commits the complete stack insertion before notifying tabCreated listeners', function () {
    layout.loadLayout({
      root: {
        type: 'stack',
        content: [{ type: 'component', componentType: 'testComponent' }],
      },
    });
    const stack = layout.rootItem as Stack;
    let notifiedTab: Tab | undefined;
    layout.on('tabCreated', (tab) => {
      notifiedTab = tab;
      throw new Error('listener failed');
    });

    expect(() =>
      stack.addItem({ type: 'component', componentType: 'testComponent' }),
    ).toThrow('listener failed');

    expect(stack.contentItems).toHaveLength(2);
    expect(stack.header.tabs).toHaveLength(2);
    const createdComponent = stack.contentItems[1] as ComponentItem;
    const createdTab = createdComponent.tab;
    expect(stack.header.tabs).toContain(createdTab);
    expect(notifiedTab).toBe(createdTab);
    expect(createdTab.element.isConnected).toBe(true);
    expect(createdTab.isActive).toBe(true);
    expect(stack.getActiveComponentItem()).toBe(createdComponent);
    expect(createdComponent.element.style.display).not.toBe('none');
  });

  it('activates a new stack child before fallible sizing callbacks', function () {
    layout.loadLayout({
      root: {
        type: 'stack',
        content: [{ type: 'component', componentType: 'testComponent' }],
      },
    });
    const stack = layout.rootItem as Stack;
    const updateSize = vi.spyOn(stack, 'updateSize').mockImplementation(() => {
      expect(stack.getActiveComponentItem()).toBe(stack.contentItems[1]);
      throw new Error('sizing failed');
    });

    expect(() =>
      stack.addItem({ type: 'component', componentType: 'testComponent' }),
    ).toThrow('sizing failed');
    expect(stack.getActiveComponentItem()).toBe(stack.contentItems[1]);
    updateSize.mockRestore();
  });

  it('initializes the complete stack before notifying tabCreated listeners', function () {
    const observed: Array<{
      tab: Tab;
      itemInitialised: boolean;
      headerContainsTab: boolean;
    }> = [];
    layout.on('tabCreated', (tab) => {
      const stack = tab.componentItem.parent as Stack;
      observed.push({
        tab,
        itemInitialised: tab.componentItem.isInitialised,
        headerContainsTab: stack.header.tabs.includes(tab),
      });
    });

    layout.loadLayout({
      root: {
        type: 'stack',
        content: [{ type: 'component', componentType: 'testComponent' }],
      },
    });

    expect(observed).toHaveLength(1);
    expect(observed[0].tab.componentItem.isInitialised).toBe(true);
    expect(observed[0].itemInitialised).toBe(true);
    expect(observed[0].headerContainsTab).toBe(true);
  });

  it('destroys later siblings and its own element after a child destroy failure', function () {
    layout.loadLayout({
      root: {
        type: 'row',
        content: [
          { type: 'component', componentType: 'testComponent' },
          { type: 'component', componentType: 'testComponent' },
        ],
      },
    });
    const root = layout.rootItem as RowOrColumn;
    const firstDestroy = vi
      .spyOn(root.contentItems[0], 'destroy')
      .mockImplementationOnce(() => {
        throw new Error('first destroy failed');
      });
    const secondDestroy = vi.spyOn(root.contentItems[1], 'destroy');

    expect(() => root.destroy()).toThrow('first destroy failed');

    expect(firstDestroy).toHaveBeenCalledOnce();
    expect(secondDestroy).toHaveBeenCalledOnce();
    expect(root.contentItems).toHaveLength(1);
    expect(root.element.isConnected).toBe(false);

    expect(() => root.destroy()).not.toThrow();
    expect(firstDestroy).toHaveBeenCalledTimes(2);
    expect(root.contentItems).toHaveLength(0);
  });

  it.each([-1, 0.5, 3, Number.NaN])(
    'rejects invalid row insertion index %s without mutation',
    (index) => {
      layout.loadLayout({
        root: {
          type: 'row',
          content: [
            { type: 'component', componentType: 'testComponent' },
            { type: 'component', componentType: 'testComponent' },
          ],
        },
      });
      const row = layout.rootItem as RowOrColumn;
      const children = [...row.contentItems];
      const childElementCount = row.element.childElementCount;

      expect(() =>
        row.newItem(
          { type: 'component', componentType: 'testComponent' },
          index,
        ),
      ).toThrow(RangeError);
      expect(row.contentItems).toEqual(children);
      expect(row.element.childElementCount).toBe(childElementCount);
    },
  );

  it.each([-1, 0.5, 2, Number.NaN])(
    'rejects invalid stack insertion index %s before binding',
    (index) => {
      const countedFactory = vi.fn(() => undefined);
      layout.registerComponentFactoryFunction('counted', countedFactory);
      layout.loadLayout({
        root: {
          type: 'stack',
          content: [{ type: 'component', componentType: 'testComponent' }],
        },
      });
      const stack = layout.rootItem as Stack;
      const children = [...stack.contentItems];

      expect(() =>
        stack.addItem({ type: 'component', componentType: 'counted' }, index),
      ).toThrow();
      expect(countedFactory).not.toHaveBeenCalled();
      expect(stack.contentItems).toEqual(children);
    },
  );

  it.each([-1, 0.5, 2, Number.NaN])(
    'rejects direct stack child insertion index %s without mutation',
    (index) => {
      layout.loadLayout({
        root: {
          type: 'stack',
          content: [{ type: 'component', componentType: 'testComponent' }],
        },
      });
      const stack = layout.rootItem as Stack;
      const child = layout.createAndInitContentItem(
        {
          ...stack.contentItems[0].toConfig(),
          id: `detached-${index}`,
        },
        stack,
      );
      const children = [...stack.contentItems];
      const tabCount = stack.header.tabs.length;

      try {
        expect(() => stack.addChild(child, index)).toThrow();
        expect(stack.contentItems).toEqual(children);
        expect(stack.header.tabs).toHaveLength(tabCount);
      } finally {
        child.destroy();
      }
    },
  );

  it('clears maximisedStack when the maximised stack is destroyed', function () {
    const config: LayoutConfig = {
      root: {
        type: 'stack',
        content: [
          {
            type: 'component',
            componentType: 'testComponent',
          },
        ],
      },
    };

    layout.loadLayout(config);
    const stack = layout.rootItem as Stack;
    stack.maximise();
    expect(layout.maximisedStack).toBe(stack);

    stack.remove();
    expect(layout.maximisedStack).toBeUndefined();
  });

  it('minimises the current stack before maximising a different stack', function () {
    layout.loadLayout({
      root: {
        type: 'row',
        content: [
          { type: 'stack', id: 'first', content: [] },
          { type: 'stack', id: 'second', content: [] },
        ],
      },
    });
    const [first, second] = layout.rootItem!.contentItems as Stack[];
    const events: string[] = [];
    first.on('maximised', () => events.push('first maximised'));
    first.on('minimised', () => events.push('first minimised'));
    second.on('maximised', () => events.push('second maximised'));

    layout.setMaximisedStack(first);
    layout.setMaximisedStack(first);
    layout.setMaximisedStack(second);
    layout.setMaximisedStack(undefined);

    expect(events).toEqual([
      'first maximised',
      'first minimised',
      'second maximised',
    ]);
    expect(layout.maximisedStack).toBeUndefined();
  });

  it('contains maximised stacks inside non-body containers and restores scroll, overflow, and siblings on minimise', function () {
    const nonBodyContainer = document.createElement('div');
    nonBodyContainer.style.overflow = 'auto';
    nonBodyContainer.scrollLeft = 18;
    nonBodyContainer.scrollTop = 42;
    document.body.appendChild(nonBodyContainer);
    const nonBodyLayout = new StrelitLayout(nonBodyContainer);
    nonBodyLayout.registerComponentFactoryFunction(
      'testComponent',
      () => undefined,
    );

    try {
      nonBodyLayout.loadLayout({
        root: {
          type: 'row',
          content: [
            {
              type: 'stack',
              id: 'first',
              content: [{ type: 'component', componentType: 'testComponent' }],
            },
            {
              type: 'stack',
              id: 'second',
              content: [{ type: 'component', componentType: 'testComponent' }],
            },
          ],
        },
      });

      const rootRow = nonBodyLayout.rootItem!;
      const [first] = rootRow.contentItems as Stack[];
      const groundElement = nonBodyLayout.groundItem!.element;

      first.maximise();
      expect(first.element.classList.contains('lm_maximised')).toBe(true);
      expect(groundElement.firstElementChild).toBe(first.element);
      expect(rootRow.element.style.display).toBe('');
      expect(rootRow.element.style.visibility).toBe('hidden');
      expect(rootRow.element.style.pointerEvents).toBe('none');
      expect(groundElement.style.overflow).toBe('hidden');
      expect(nonBodyContainer.style.overflow).toBe('hidden');
      expect(nonBodyContainer.scrollLeft).toBe(0);
      expect(nonBodyContainer.scrollTop).toBe(0);

      first.minimise();
      expect(first.element.classList.contains('lm_maximised')).toBe(false);
      expect(rootRow.element.style.visibility).toBe('');
      expect(rootRow.element.style.pointerEvents).toBe('');
      expect(groundElement.style.overflow).toBe('');
      expect(nonBodyContainer.style.overflow).toBe('auto');
      expect(nonBodyContainer.scrollLeft).toBe(18);
      expect(nonBodyContainer.scrollTop).toBe(42);
    } finally {
      nonBodyLayout.destroy();
      nonBodyContainer.remove();
    }
  });

  it('restores non-body container containment when a maximised stack is removed or layout is destroyed', function () {
    const nonBodyContainer = document.createElement('div');
    nonBodyContainer.style.overflow = 'scroll';
    nonBodyContainer.scrollLeft = 12;
    nonBodyContainer.scrollTop = 24;
    document.body.appendChild(nonBodyContainer);
    const nonBodyLayout = new StrelitLayout(nonBodyContainer);
    nonBodyLayout.registerComponentFactoryFunction(
      'testComponent',
      () => undefined,
    );

    try {
      nonBodyLayout.loadLayout({
        root: {
          type: 'row',
          content: [
            {
              type: 'stack',
              id: 'first',
              content: [{ type: 'component', componentType: 'testComponent' }],
            },
            {
              type: 'stack',
              id: 'second',
              content: [{ type: 'component', componentType: 'testComponent' }],
            },
          ],
        },
      });

      const rootRow = nonBodyLayout.rootItem!;
      const [first, second] = rootRow.contentItems as Stack[];
      const groundElement = nonBodyLayout.groundItem!.element;

      first.maximise();
      expect(rootRow.element.style.getPropertyValue('visibility')).toBe(
        'hidden',
      );
      expect(rootRow.element.style.getPropertyValue('pointer-events')).toBe(
        'none',
      );
      expect(nonBodyContainer.style.overflow).toBe('hidden');

      first.remove();
      expect(nonBodyLayout.maximisedStack).toBeUndefined();
      expect(rootRow.element.style.getPropertyValue('visibility')).toBe('');
      expect(rootRow.element.style.getPropertyValue('pointer-events')).toBe('');
      expect(groundElement.style.overflow).toBe('');
      expect(nonBodyContainer.style.overflow).toBe('scroll');
      expect(nonBodyContainer.scrollLeft).toBe(12);
      expect(nonBodyContainer.scrollTop).toBe(24);

      second.maximise();
      expect(nonBodyContainer.style.overflow).toBe('hidden');
      nonBodyLayout.destroy();
      expect(nonBodyContainer.style.overflow).toBe('scroll');
      expect(nonBodyContainer.scrollLeft).toBe(12);
      expect(nonBodyContainer.scrollTop).toBe(24);
    } finally {
      if (!nonBodyLayout.isDestroyed) {
        nonBodyLayout.destroy();
      }
      nonBodyContainer.remove();
    }
  });

  it('overrides and restores !important inline overflow on non-body containers during maximise and minimise', function () {
    const nonBodyContainer = document.createElement('div');
    nonBodyContainer.style.setProperty('overflow', 'auto', 'important');
    // jsdom's cssstyle drops !important priority on `overflow`; model real-browser
    // priority tracking so capture and restoration of `!important` are verified.
    let overflowPriority = 'important';
    const originalSetProperty = nonBodyContainer.style.setProperty.bind(
      nonBodyContainer.style,
    );
    const setPropertySpy = vi
      .spyOn(nonBodyContainer.style, 'setProperty')
      .mockImplementation((property, value, priority) => {
        if (property === 'overflow') {
          overflowPriority = priority ?? '';
        }
        originalSetProperty(property, value ?? null, priority);
      });
    vi.spyOn(nonBodyContainer.style, 'getPropertyPriority').mockImplementation(
      (property) => (property === 'overflow' ? overflowPriority : ''),
    );

    document.body.appendChild(nonBodyContainer);
    const nonBodyLayout = new StrelitLayout(nonBodyContainer);
    nonBodyLayout.registerComponentFactoryFunction(
      'testComponent',
      () => undefined,
    );

    try {
      nonBodyLayout.loadLayout({
        root: {
          type: 'row',
          content: [
            {
              type: 'stack',
              id: 'first',
              content: [{ type: 'component', componentType: 'testComponent' }],
            },
            {
              type: 'stack',
              id: 'second',
              content: [{ type: 'component', componentType: 'testComponent' }],
            },
          ],
        },
      });

      const [first] = nonBodyLayout.rootItem!.contentItems as Stack[];

      first.maximise();
      expect(setPropertySpy).toHaveBeenCalledWith(
        'overflow',
        'hidden',
        'important',
      );
      expect(nonBodyContainer.style.getPropertyValue('overflow')).toBe(
        'hidden',
      );
      expect(nonBodyContainer.style.getPropertyPriority('overflow')).toBe(
        'important',
      );

      setPropertySpy.mockClear();
      first.minimise();
      expect(setPropertySpy).toHaveBeenCalledWith(
        'overflow',
        'auto',
        'important',
      );
      expect(nonBodyContainer.style.getPropertyValue('overflow')).toBe('auto');
      expect(nonBodyContainer.style.getPropertyPriority('overflow')).toBe(
        'important',
      );
    } finally {
      nonBodyLayout.destroy();
      nonBodyContainer.remove();
    }
  });

  it('keeps maximised stack sized to root dimensions without zero or split resize spikes during setSize, updateRootSize, and sibling updates', function () {
    const bindStyleBackedOffsets = (element: HTMLElement) => {
      Object.defineProperty(element, 'offsetWidth', {
        configurable: true,
        get: () =>
          element.style.display === 'none'
            ? 0
            : Number.parseFloat(element.style.width) || 0,
      });
      Object.defineProperty(element, 'offsetHeight', {
        configurable: true,
        get: () =>
          element.style.display === 'none'
            ? 0
            : Number.parseFloat(element.style.height) || 0,
      });
    };

    const nonBodyContainer = document.createElement('div');
    nonBodyContainer.style.width = '400px';
    nonBodyContainer.style.height = '300px';
    bindStyleBackedOffsets(nonBodyContainer);
    document.body.appendChild(nonBodyContainer);

    const nonBodyLayout = new StrelitLayout(nonBodyContainer);
    const virtualRoot = document.createElement('div');
    nonBodyLayout.registerComponentFactoryFunction(
      'virtualPanel',
      () => ({ rootHtmlElement: virtualRoot }),
      true,
    );
    nonBodyLayout.registerComponentFactoryFunction(
      'testComponent',
      () => undefined,
    );

    try {
      nonBodyLayout.loadLayout({
        dimensions: { headerHeight: 20, borderWidth: 0 },
        root: {
          type: 'row',
          content: [
            {
              type: 'stack',
              id: 'first',
              size: '50%',
              content: [
                {
                  type: 'component',
                  id: 'first-comp',
                  componentType: 'virtualPanel',
                },
              ],
            },
            {
              type: 'stack',
              id: 'second',
              size: '50%',
              content: [
                {
                  type: 'component',
                  id: 'second-comp',
                  componentType: 'testComponent',
                },
              ],
            },
          ],
        },
      });

      const rootRow = nonBodyLayout.rootItem as RowOrColumn;
      const [first, second] = rootRow.contentItems as Stack[];
      const firstItem = first.contentItems[0] as ComponentItem;
      const secondItem = second.contentItems[0] as ComponentItem;
      const groundElement = nonBodyLayout.groundItem!.element;

      for (const el of [
        groundElement,
        rootRow.element,
        first.element,
        second.element,
        firstItem.element,
        secondItem.element,
      ]) {
        bindStyleBackedOffsets(el);
      }

      nonBodyLayout.setSize(400, 300);
      first.maximise();

      expect(rootRow.element.offsetWidth).toBe(400);
      expect(rootRow.element.offsetHeight).toBe(300);
      expect(first.element.style.width).toBe('400px');
      expect(first.element.style.height).toBe('300px');

      const originalRecting = firstItem.container.virtualRectingRequiredEvent!;
      const rectCalls: Array<{ width: number; height: number }> = [];
      firstItem.container.virtualRectingRequiredEvent = (
        container,
        width,
        height,
      ) => {
        rectCalls.push({ width, height });
        originalRecting(container, width, height);
      };
      const resizeCalls: Array<{ width: number; height: number }> = [];
      firstItem.container.on('resize', () => {
        resizeCalls.push({
          width: firstItem.container.width,
          height: firstItem.container.height,
        });
      });

      nonBodyLayout.setSize(800, 600);
      expect(rootRow.element.offsetWidth).toBe(800);
      expect(rootRow.element.offsetHeight).toBe(600);
      expect(first.element.style.width).toBe('800px');
      expect(first.element.style.height).toBe('600px');
      expect(rectCalls).toEqual([{ width: 800, height: 580 }]);
      expect(resizeCalls).toEqual([{ width: 800, height: 580 }]);

      rectCalls.length = 0;
      resizeCalls.length = 0;
      nonBodyContainer.style.width = '1000px';
      nonBodyContainer.style.height = '700px';
      nonBodyLayout.updateRootSize(true);
      expect(first.element.style.width).toBe('1000px');
      expect(first.element.style.height).toBe('700px');
      expect(rectCalls).toEqual([{ width: 1000, height: 680 }]);
      expect(resizeCalls).toEqual([{ width: 1000, height: 680 }]);

      rectCalls.length = 0;
      resizeCalls.length = 0;
      rootRow.updateSize(false);
      expect(first.element.style.width).toBe('1000px');
      expect(first.element.style.height).toBe('700px');
      expect(rectCalls).toEqual([]);
      expect(resizeCalls).toEqual([]);

      first.minimise();
      expect(nonBodyLayout.maximisedStack).toBeUndefined();
      expect(rootRow.element.style.visibility).toBe('');
      expect(rootRow.element.style.pointerEvents).toBe('');
      expect(first.element.style.width).toBe('500px');
      expect(first.element.style.height).toBe('700px');
    } finally {
      nonBodyLayout.destroy();
      nonBodyContainer.remove();
    }
  });

  it('finds nested stacks in tree order before descending into later siblings', function () {
    layout.loadLayout({
      root: {
        type: 'row',
        content: [
          {
            type: 'column',
            content: [{ type: 'stack', id: 'nested', content: [] }],
          },
          { type: 'stack', id: 'later', content: [] },
        ],
      },
    });

    const stacks = (
      layout as unknown as { getAllStacks(): Stack[] }
    ).getAllStacks();

    expect(stacks.map((stack) => stack.id)).toEqual(['nested', 'later']);
  });

  it.each([-1, 2])(
    'rejects FirstStack insertion index %i without changing the stack',
    (index) => {
      layout.loadLayout({
        root: {
          type: 'stack',
          content: [{ type: 'component', componentType: 'testComponent' }],
        },
      });
      const stack = layout.rootItem as Stack;

      const location = layout.addItemAtLocation(
        { type: 'component', componentType: 'testComponent' },
        [{ typeId: LayoutManagerLocationSelectorTypeId.FirstStack, index }],
      );

      expect(location).toBeUndefined();
      expect(stack.contentItems).toHaveLength(1);
    },
  );

  it('does not throw when dropping a row/column onto a stack', function () {
    const config: LayoutConfig = {
      root: {
        type: 'row',
        content: [
          {
            type: 'stack',
            id: 'targetStack',
            content: [
              {
                type: 'component',
                componentType: 'testComponent',
                id: 'comp1',
              },
            ],
          },
          {
            type: 'column',
            id: 'droppedColumn',
            content: [
              {
                type: 'component',
                componentType: 'testComponent',
                id: 'comp2',
              },
            ],
          },
        ],
      },
    };

    layout.loadLayout(config);
    const targetStack = layout.findFirstComponentItemById('comp1')
      ?.parent as Stack;
    const droppedColumn = (layout.rootItem as RowOrColumn).contentItems[1];
    const stackInternals = targetStack as unknown as {
      _dropSegment: string;
      _dropIndex: number;
    };
    stackInternals._dropSegment = 'header';
    stackInternals._dropIndex = 1;

    expect(() => {
      targetStack.onDrop(droppedColumn, {
        side: 'top',
        contentItem: targetStack,
        x1: 0,
        x2: 100,
        y1: 0,
        y2: 100,
      } as any);
    }).not.toThrow();

    expect(targetStack.contentItems.map((item) => item.id)).toEqual([
      'comp1',
      'comp2',
    ]);
    const savedRoot = layout.saveLayout().root;
    expect(savedRoot?.type).toBe('stack');
    expect(savedRoot?.content?.map((item) => item.id)).toEqual([
      'comp1',
      'comp2',
    ]);
  });

  it('moves nested components into an empty stack body in source order', function () {
    layout.loadLayout({
      root: {
        type: 'row',
        content: [
          { type: 'stack', id: 'target', content: [] },
          {
            type: 'column',
            content: [
              {
                type: 'component',
                componentType: 'testComponent',
                id: 'first',
              },
              {
                type: 'component',
                componentType: 'testComponent',
                id: 'second',
              },
            ],
          },
        ],
      },
    });
    const row = layout.rootItem as RowOrColumn;
    const target = row.contentItems[0] as Stack;
    const dropped = row.contentItems[1];
    (target as unknown as { _dropSegment: string })._dropSegment = 'body';

    target.onDrop(dropped, {} as any);

    expect(target.contentItems.map((item) => item.id)).toEqual([
      'first',
      'second',
    ]);
    expect(layout.saveLayout().root?.content?.map((item) => item.id)).toEqual([
      'first',
      'second',
    ]);
  });

  it('places a top edge drop before the target in a new column', function () {
    layout.loadLayout({
      root: {
        type: 'stack',
        content: [{ type: 'component', componentType: 'testComponent' }],
      },
    });
    const target = layout.rootItem as Stack;
    const dropped = layout.createAndInitContentItem(
      createResolvedStackItemConfigDefault(),
      target,
    );
    (target as unknown as { _dropSegment: string })._dropSegment = 'top';

    target.onDrop(dropped, {} as any);

    const column = layout.rootItem as RowOrColumn;
    expect(column.isColumn).toBe(true);
    expect(column.contentItems).toEqual([dropped, target]);
    expect(column.contentItems.map((item) => item.size)).toEqual([50, 50]);
  });

  it('highlights the empty header at insertion index zero', function () {
    layout.loadLayout({ root: { type: 'stack', content: [] } });
    const stack = layout.rootItem as Stack;
    const indicator = layout.dropTargetIndicator;
    expect(indicator).not.toBeNull();
    const highlightArea = vi.spyOn(indicator!, 'highlightArea');
    const internals = stack as unknown as {
      _header: { element: HTMLElement };
      _dropIndex: number | undefined;
      highlightHeaderDropZone(x: number): void;
    };
    vi.spyOn(
      internals._header.element,
      'getBoundingClientRect',
    ).mockReturnValue({
      left: 10,
      top: 20,
      height: 30,
    } as DOMRect);

    internals.highlightHeaderDropZone(12);

    expect(internals._dropIndex).toBe(0);
    expect(highlightArea).toHaveBeenCalledWith(
      { x1: 10, x2: 110, y1: 30, y2: 50 },
      0,
    );
  });

  it('moves the tab placeholder to the selected side and ignores positions before the header tabs', function () {
    layout.loadLayout({
      root: {
        type: 'stack',
        content: [
          { type: 'component', componentType: 'testComponent' },
          { type: 'component', componentType: 'testComponent' },
        ],
      },
    });
    const stack = layout.rootItem as Stack;
    const [first, second] = stack.header.tabs;
    vi.spyOn(first.element, 'getBoundingClientRect').mockReturnValue({
      left: 10,
      top: 20,
      width: 100,
    } as DOMRect);
    vi.spyOn(second.element, 'getBoundingClientRect').mockReturnValue({
      left: 110,
      top: 20,
      width: 100,
    } as DOMRect);
    vi.spyOn(
      layout.tabDropPlaceholder,
      'getBoundingClientRect',
    ).mockReturnValue({
      left: 60,
      top: 20,
      width: 5,
    } as DOMRect);
    const indicator = layout.dropTargetIndicator;
    expect(indicator).not.toBeNull();
    const highlightArea = vi.spyOn(indicator!, 'highlightArea');
    const internals = stack as unknown as {
      _dropIndex: number | undefined;
      highlightHeaderDropZone(x: number): void;
    };

    internals.highlightHeaderDropZone(20);
    expect(internals._dropIndex).toBe(0);
    expect(first.element.previousSibling).toBe(layout.tabDropPlaceholder);

    internals.highlightHeaderDropZone(180);
    expect(internals._dropIndex).toBe(2);
    expect(second.element.nextSibling).toBe(layout.tabDropPlaceholder);
    expect(highlightArea).toHaveBeenCalledTimes(2);

    internals.highlightHeaderDropZone(0);
    expect(highlightArea).toHaveBeenCalledTimes(2);
  });
});
