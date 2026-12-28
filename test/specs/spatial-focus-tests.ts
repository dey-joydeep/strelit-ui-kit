import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CommandRegistry,
  ItemType,
  type Stack,
  StrelitLayout,
  cycleTab,
  focusAdjacentPane,
  focusLastTab,
  focusTabByIndex,
  registerWorkspaceShortcuts,
} from '../../src';

describe('Spatial focus and tab shortcuts', () => {
  const layouts: StrelitLayout[] = [];

  const makeDiv = (tag = 'div'): HTMLElement => {
    const el = document.createElement(tag);
    document.body.appendChild(el);
    return el;
  };

  const makeLayout = (): StrelitLayout => {
    const layout = new StrelitLayout(makeDiv());
    layouts.push(layout);
    layout.registerComponentFactoryFunction('panel', () => undefined);
    return layout;
  };

  const loadStack = (layout: StrelitLayout, count: number): Stack => {
    const content = Array.from({ length: count }, (_, i) => ({
      type: ItemType.component,
      componentType: 'panel',
      title: `Tab ${i + 1}`,
    }));
    layout.loadLayout({ root: { type: ItemType.stack, content } });
    return layout.rootItem as Stack;
  };

  const dispatchKey = (
    target: EventTarget,
    code: string,
    key: string,
    init: KeyboardEventInit = {},
  ): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', {
      code,
      key,
      bubbles: true,
      cancelable: true,
      ...init,
    });
    target.dispatchEvent(event);
    return event;
  };

  const mockRect = (
    el: HTMLElement,
    left: number,
    top: number,
    width: number,
    height: number,
  ): void => {
    vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
      left,
      top,
      right: left + width,
      bottom: top + height,
      width,
      height,
      x: left,
      y: top,
      toJSON: () => ({}),
    } as DOMRect);
  };

  afterEach(() => {
    for (const layout of layouts.splice(0)) {
      if (!layout.isDestroyed) layout.destroy();
    }
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  describe('focusTabByIndex', () => {
    it('activates valid indices and handles boundaries on a 12-tab stack', () => {
      const layout = makeLayout();
      loadStack(layout, 12);

      expect(focusTabByIndex(layout, 0)).toBe(true);
      expect(layout.focusedComponentItem?.title).toBe('Tab 1');

      expect(focusTabByIndex(layout, 11)).toBe(true);
      expect(layout.focusedComponentItem?.title).toBe('Tab 12');

      expect(focusTabByIndex(layout, 5)).toBe(true);
      expect(layout.focusedComponentItem?.title).toBe('Tab 6');

      expect(focusTabByIndex(layout, -1)).toBe(false);
      expect(focusTabByIndex(layout, 12)).toBe(false);
      expect(focusTabByIndex(layout, 1.5)).toBe(false);
      expect(focusTabByIndex(layout, Number.NaN)).toBe(false);
      expect(layout.focusedComponentItem?.title).toBe('Tab 6');
    });

    it('returns false on empty or destroyed layout', () => {
      const layout = makeLayout();
      expect(focusTabByIndex(layout, 0)).toBe(false);

      loadStack(layout, 2);
      layout.destroy();
      expect(focusTabByIndex(layout, 0)).toBe(false);
    });
  });

  describe('focusLastTab', () => {
    it('activates the last tab on normal and 12-tab stacks', () => {
      const layout = makeLayout();
      expect(focusLastTab(layout)).toBe(false);

      loadStack(layout, 3);
      expect(focusLastTab(layout)).toBe(true);
      expect(layout.focusedComponentItem?.title).toBe('Tab 3');

      loadStack(layout, 12);
      expect(focusLastTab(layout)).toBe(true);
      expect(layout.focusedComponentItem?.title).toBe('Tab 12');

      layout.destroy();
      expect(focusLastTab(layout)).toBe(false);
    });
  });

  describe('cycleTab', () => {
    it('wraps forward and backward across a 12-tab stack and rejects non-finite deltas', () => {
      const layout = makeLayout();
      expect(cycleTab(layout, 1)).toBe(false);

      loadStack(layout, 12);
      expect(focusTabByIndex(layout, 0)).toBe(true);

      expect(cycleTab(layout, -1)).toBe(true);
      expect(layout.focusedComponentItem?.title).toBe('Tab 12');

      expect(cycleTab(layout, 1)).toBe(true);
      expect(layout.focusedComponentItem?.title).toBe('Tab 1');

      expect(cycleTab(layout, 14)).toBe(true);
      expect(layout.focusedComponentItem?.title).toBe('Tab 3');

      expect(cycleTab(layout, Number.POSITIVE_INFINITY)).toBe(false);
      expect(cycleTab(layout, Number.NaN)).toBe(false);
      expect(layout.focusedComponentItem?.title).toBe('Tab 3');

      layout.destroy();
      expect(cycleTab(layout, 1)).toBe(false);
    });
  });

  describe('focusAdjacentPane', () => {
    it('moves focus in all four cardinal directions and prefers direct neighbors over diagonals', () => {
      const layout = makeLayout();
      layout.loadLayout({
        root: {
          type: ItemType.column,
          content: [
            {
              type: ItemType.row,
              content: [
                {
                  type: ItemType.stack,
                  content: [
                    {
                      type: ItemType.component,
                      componentType: 'panel',
                      title: 'TopLeft',
                    },
                  ],
                },
                {
                  type: ItemType.stack,
                  content: [
                    {
                      type: ItemType.component,
                      componentType: 'panel',
                      title: 'TopRight',
                    },
                  ],
                },
              ],
            },
            {
              type: ItemType.row,
              content: [
                {
                  type: ItemType.stack,
                  content: [
                    {
                      type: ItemType.component,
                      componentType: 'panel',
                      title: 'BottomLeft',
                    },
                  ],
                },
                {
                  type: ItemType.stack,
                  content: [
                    {
                      type: ItemType.component,
                      componentType: 'panel',
                      title: 'BottomRight',
                    },
                  ],
                },
              ],
            },
          ],
        },
      });

      const stacks = layout.getItemsByType(ItemType.stack) as Stack[];
      expect(stacks).toHaveLength(4);
      const [topLeft, topRight, bottomLeft, bottomRight] = stacks;
      mockRect(topLeft.element, 0, 0, 300, 200);
      mockRect(topRight.element, 300, 0, 300, 200);
      mockRect(bottomLeft.element, 0, 200, 300, 200);
      mockRect(bottomRight.element, 300, 200, 300, 200);

      topLeft.focusActiveContentItem();
      expect(layout.focusedComponentItem?.title).toBe('TopLeft');

      expect(focusAdjacentPane(layout, 'left')).toBe(false);
      expect(focusAdjacentPane(layout, 'up')).toBe(false);

      expect(focusAdjacentPane(layout, 'right')).toBe(true);
      expect(layout.focusedComponentItem?.title).toBe('TopRight');

      expect(focusAdjacentPane(layout, 'down')).toBe(true);
      expect(layout.focusedComponentItem?.title).toBe('BottomRight');

      expect(focusAdjacentPane(layout, 'left')).toBe(true);
      expect(layout.focusedComponentItem?.title).toBe('BottomLeft');

      expect(focusAdjacentPane(layout, 'up')).toBe(true);
      expect(layout.focusedComponentItem?.title).toBe('TopLeft');
    });

    it('prefers a farther direct neighbor over an off-axis diagonal pane and skips zero-size stacks', () => {
      const layout = makeLayout();
      layout.loadLayout({
        root: {
          type: ItemType.row,
          content: [
            {
              type: ItemType.stack,
              content: [
                {
                  type: ItemType.component,
                  componentType: 'panel',
                  title: 'Origin',
                },
              ],
            },
            {
              type: ItemType.stack,
              content: [
                {
                  type: ItemType.component,
                  componentType: 'panel',
                  title: 'Hidden',
                },
              ],
            },
            {
              type: ItemType.stack,
              content: [
                {
                  type: ItemType.component,
                  componentType: 'panel',
                  title: 'Diagonal',
                },
              ],
            },
            {
              type: ItemType.stack,
              content: [
                {
                  type: ItemType.component,
                  componentType: 'panel',
                  title: 'DirectFar',
                },
              ],
            },
          ],
        },
      });

      const [origin, hidden, diagonal, directFar] = layout.getItemsByType(
        ItemType.stack,
      ) as Stack[];
      mockRect(origin.element, 0, 0, 100, 100);
      mockRect(hidden.element, 100, 0, 0, 0);
      mockRect(diagonal.element, 120, 400, 100, 100);
      mockRect(directFar.element, 250, 0, 100, 100);

      origin.focusActiveContentItem();
      expect(focusAdjacentPane(layout, 'right')).toBe(true);
      expect(layout.focusedComponentItem?.title).toBe('DirectFar');

      expect(focusAdjacentPane(layout, 'diagonal' as never)).toBe(false);

      layout.destroy();
      expect(focusAdjacentPane(layout, 'left')).toBe(false);
    });

    it('excludes stacks concealed by visibility: hidden or maximised containment', () => {
      const layout = makeLayout();
      layout.loadLayout({
        root: {
          type: ItemType.row,
          content: [
            {
              type: ItemType.stack,
              content: [
                {
                  type: ItemType.component,
                  componentType: 'panel',
                  title: 'LeftPane',
                },
              ],
            },
            {
              type: ItemType.stack,
              content: [
                {
                  type: ItemType.component,
                  componentType: 'panel',
                  title: 'RightPane',
                },
              ],
            },
          ],
        },
      });

      const [left, right] = layout.getItemsByType(ItemType.stack) as Stack[];
      mockRect(left.element, 0, 0, 300, 200);
      mockRect(right.element, 300, 0, 300, 200);

      left.focusActiveContentItem();
      expect(layout.focusedComponentItem?.title).toBe('LeftPane');

      right.element.style.visibility = 'hidden';
      expect(focusAdjacentPane(layout, 'right')).toBe(false);
      expect(layout.focusedComponentItem?.title).toBe('LeftPane');

      right.element.style.visibility = '';
      left.toggleMaximise();
      expect(layout.maximisedStack).toBe(left);
      expect(focusAdjacentPane(layout, 'right')).toBe(false);
      expect(layout.focusedComponentItem?.title).toBe('LeftPane');
    });
  });

  describe('registerWorkspaceShortcuts', () => {
    it('routes Ctrl+Shift+Digit1..9 via code, ignores Cmd+Shift and editable targets, supports overrides, and disposes idempotently', () => {
      const layout = makeLayout();
      loadStack(layout, 12);
      const registry = new CommandRegistry({ isMac: false });
      const dispose = registerWorkspaceShortcuts(layout, registry, {
        target: window,
        enableTabCycle: true,
        enableSpatialFocus: true,
      });

      // US keyboard Shift+1 reports key: '!'
      const e1 = dispatchKey(window, 'Digit1', '!', {
        ctrlKey: true,
        shiftKey: true,
      });
      expect(e1.defaultPrevented).toBe(true);
      expect(layout.focusedComponentItem?.title).toBe('Tab 1');

      // Ctrl+Shift+Digit9 jumps to last tab on 12-tab stack
      const e9 = dispatchKey(window, 'Digit9', '(', {
        ctrlKey: true,
        shiftKey: true,
      });
      expect(e9.defaultPrevented).toBe(true);
      expect(layout.focusedComponentItem?.title).toBe('Tab 12');

      // macOS Cmd+Shift+3 must NOT trigger tab jump
      const eCmd = dispatchKey(window, 'Digit3', '#', {
        metaKey: true,
        shiftKey: true,
        ctrlKey: false,
      });
      expect(eCmd.defaultPrevented).toBe(false);
      expect(layout.focusedComponentItem?.title).toBe('Tab 12');

      // Alt modifier must NOT trigger tab jump
      const eAlt = dispatchKey(window, 'Digit2', '@', {
        ctrlKey: true,
        shiftKey: true,
        altKey: true,
      });
      expect(eAlt.defaultPrevented).toBe(false);
      expect(layout.focusedComponentItem?.title).toBe('Tab 12');

      // Execute registered optional cycle and spatial focus commands
      expect(registry.execute('workspace.cycleNextTab')).toBe(true);
      expect(layout.focusedComponentItem?.title).toBe('Tab 1');
      expect(registry.execute('workspace.cyclePreviousTab')).toBe(true);
      expect(layout.focusedComponentItem?.title).toBe('Tab 12');
      expect(registry.execute('workspace.focusPaneLeft')).toBe(false);
      expect(registry.execute('workspace.focusPaneRight')).toBe(false);
      expect(registry.execute('workspace.focusPaneUp')).toBe(false);
      expect(registry.execute('workspace.focusPaneDown')).toBe(false);

      // Editable targets must be ignored
      const input = makeDiv('input');
      const textarea = makeDiv('textarea');
      const select = makeDiv('select');
      const editable = makeDiv('div');
      editable.setAttribute('contenteditable', 'true');

      for (const el of [input, textarea, select, editable]) {
        const ev = dispatchKey(el, 'Digit2', '@', {
          ctrlKey: true,
          shiftKey: true,
        });
        expect(ev.defaultPrevented).toBe(false);
        expect(layout.focusedComponentItem?.title).toBe('Tab 12');
      }

      // Idempotent dispose removes commands and listeners
      dispose();
      dispose();
      expect(registry.list()).toHaveLength(0);
      const afterDispose = dispatchKey(window, 'Digit1', '!', {
        ctrlKey: true,
        shiftKey: true,
      });
      expect(afterDispose.defaultPrevented).toBe(false);
      expect(layout.focusedComponentItem?.title).toBe('Tab 12');

      // Custom developer override works
      const disposeCustom = registerWorkspaceShortcuts(layout, registry, {
        target: window,
        enableDefaultTabShortcuts: false,
        tabBindings: { 2: 'KeyE' },
        lastTabBinding: 'Digit0',
      });
      const eOverride = dispatchKey(window, 'KeyE', 'E', {
        ctrlKey: true,
        shiftKey: true,
      });
      expect(eOverride.defaultPrevented).toBe(true);
      expect(layout.focusedComponentItem?.title).toBe('Tab 3');

      const eLastOverride = dispatchKey(window, 'Digit0', ')', {
        ctrlKey: true,
        shiftKey: true,
      });
      expect(eLastOverride.defaultPrevented).toBe(true);
      expect(layout.focusedComponentItem?.title).toBe('Tab 12');

      disposeCustom();
      registry.destroy();
    });

    it('disables Digit9 when lastTabBinding is empty string', () => {
      const layout = makeLayout();
      loadStack(layout, 12);
      const registry = new CommandRegistry({ isMac: false });
      const dispose = registerWorkspaceShortcuts(layout, registry, {
        target: window,
        lastTabBinding: '',
      });

      expect(
        registry.list().some((c) => c.id === 'workspace.focusLastTab'),
      ).toBe(false);
      const ev = dispatchKey(window, 'Digit9', '(', {
        ctrlKey: true,
        shiftKey: true,
      });
      expect(ev.defaultPrevented).toBe(false);

      dispose();
      registry.destroy();
    });

    it('rolls back registered commands when a duplicate command id throws', () => {
      const layout = makeLayout();
      loadStack(layout, 4);
      const registry = new CommandRegistry({ isMac: false });
      const addListener = vi.spyOn(window, 'addEventListener');
      registry.register({
        id: 'workspace.focusTab3',
        execute: () => true,
      });

      expect(() =>
        registerWorkspaceShortcuts(layout, registry, { target: window }),
      ).toThrow(/Duplicate command "workspace\.focusTab3"/);
      expect(registry.list().map((c) => c.id)).toEqual(['workspace.focusTab3']);
      expect(addListener).not.toHaveBeenCalled();

      registry.destroy();
    });

    it('auto-disposes on layout destroy and returns a no-op when layout is already destroyed', () => {
      const layout = makeLayout();
      loadStack(layout, 4);
      const registry = new CommandRegistry({ isMac: false });
      const removeListener = vi.spyOn(window, 'removeEventListener');
      registerWorkspaceShortcuts(layout, registry, { target: window });
      expect(registry.list().length).toBeGreaterThan(0);

      layout.destroy();
      expect(registry.list()).toHaveLength(0);
      expect(removeListener).toHaveBeenCalledWith(
        'keydown',
        expect.any(Function),
      );
      const afterDestroy = dispatchKey(window, 'Digit1', '!', {
        ctrlKey: true,
        shiftKey: true,
      });
      expect(afterDestroy.defaultPrevented).toBe(false);

      const addListener = vi.spyOn(window, 'addEventListener');
      const noopDispose = registerWorkspaceShortcuts(layout, registry, {
        target: window,
      });
      expect(registry.list()).toHaveLength(0);
      expect(addListener).not.toHaveBeenCalled();
      expect(() => noopDispose()).not.toThrow();

      registry.destroy();
    });
  });
});
