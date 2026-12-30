import { afterEach, describe, expect, it, vi } from 'vitest';
import { type OverflowToolbarItem, StrelitOverflowToolbar } from '../../src';

function mockWidth(el: HTMLElement, width: number): void {
  Object.defineProperty(el, 'clientWidth', {
    value: width,
    configurable: true,
  });
  Object.defineProperty(el, 'offsetWidth', {
    value: width,
    configurable: true,
  });
  el.getBoundingClientRect = () =>
    ({
      width,
      height: 24,
      top: 0,
      left: 0,
      right: width,
      bottom: 24,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;
}

function assertRovingTabIndex(
  tb: StrelitOverflowToolbar,
  expectedActive: HTMLButtonElement,
): void {
  const buttons = Array.from(
    tb.element.querySelectorAll<HTMLButtonElement>(
      '.strelit-toolbar__item, .strelit-toolbar__overflow-trigger',
    ),
  );
  const tabbable = buttons.filter((btn) => btn.tabIndex === 0);
  expect(tabbable).toEqual([expectedActive]);
  for (const btn of buttons) {
    if (btn !== expectedActive) {
      expect(btn.tabIndex).toBe(-1);
    }
  }
}

describe('StrelitOverflowToolbar', () => {
  const mounted: StrelitOverflowToolbar[] = [];

  afterEach(() => {
    while (mounted.length > 0) {
      mounted.pop()?.destroy();
    }
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  function createToolbar(
    items: OverflowToolbarItem[],
    options: ConstructorParameters<typeof StrelitOverflowToolbar>[0] = {},
  ): StrelitOverflowToolbar {
    const tb = new StrelitOverflowToolbar({ items, ...options });
    mounted.push(tb);
    tb.mount(document.body);
    return tb;
  }

  function setupWidths(
    tb: StrelitOverflowToolbar,
    containerWidth: number,
    itemWidth = 60,
    triggerWidth = 28,
  ): HTMLButtonElement {
    const trigger = tb.element.querySelector<HTMLButtonElement>(
      '.strelit-toolbar__overflow-trigger',
    )!;
    mockWidth(trigger, triggerWidth);
    tb.element
      .querySelectorAll<HTMLButtonElement>('.strelit-toolbar__item')
      .forEach((btn) => mockWidth(btn, itemWidth));
    mockWidth(tb.element, containerWidth);
    tb.updateLayout();
    return trigger;
  }

  it('renders accessible toolbar items, icons, classes, and manages item lifecycle', () => {
    const onSelect = vi.fn();
    const itemOnSelect = vi.fn();
    const tb = createToolbar(
      [
        {
          id: 'save',
          label: 'Save',
          icon: 'S',
          title: 'Save file',
          className: 'custom-save',
          onSelect: itemOnSelect,
        },
        { id: 'run', label: 'Run', ariaLabel: 'Run task' },
        { id: 'del', label: 'Delete', disabled: true },
      ],
      { ariaLabel: 'Panel actions', className: 'custom-bar', onSelect },
    );

    expect(tb.element.getAttribute('role')).toBe('toolbar');
    expect(tb.element.getAttribute('aria-label')).toBe('Panel actions');
    expect(tb.element.classList.contains('custom-bar')).toBe(true);
    expect(tb.getItems()).toHaveLength(3);

    const buttons = tb.element.querySelectorAll<HTMLButtonElement>(
      '.strelit-toolbar__item',
    );
    expect(buttons).toHaveLength(3);
    expect(buttons[0].title).toBe('Save file');
    expect(buttons[0].classList.contains('custom-save')).toBe(true);
    expect(
      buttons[0].querySelector('.strelit-toolbar__icon')?.textContent,
    ).toBe('S');
    expect(
      buttons[0]
        .querySelector('.strelit-toolbar__icon')
        ?.getAttribute('aria-hidden'),
    ).toBe('true');
    expect(buttons[1].getAttribute('aria-label')).toBe('Run task');
    expect(buttons[2].disabled).toBe(true);
    expect(buttons[2].getAttribute('aria-disabled')).toBe('true');

    // Dual callback: both item.onSelect and global onSelect fire
    buttons[0].click();
    expect(itemOnSelect).toHaveBeenCalledTimes(1);
    expect(itemOnSelect.mock.calls[0][0].id).toBe('save');
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0][0].id).toBe('save');

    // Disabled item ignores clicks
    buttons[2].click();
    expect(onSelect).toHaveBeenCalledTimes(1);

    tb.addItem({ id: 'fmt', label: 'Format' }, 1);
    expect(tb.getItems().map((i) => i.id)).toEqual([
      'save',
      'fmt',
      'run',
      'del',
    ]);
    expect(tb.updateItem('fmt', { label: 'Pretty' })).toBe(true);
    expect(tb.updateItem('missing', { label: 'X' })).toBe(false);
    expect(tb.removeItem('run')).toBe(true);
    expect(tb.removeItem('missing')).toBe(false);
    expect(tb.getItems().map((i) => i.id)).toEqual(['save', 'fmt', 'del']);

    expect(() => tb.addItem({ id: '', label: 'Bad' })).toThrow();
    expect(() => tb.addItem({ id: '   ', label: 'Whitespace' })).toThrow();
    expect(() => tb.addItem({ id: 'save', label: 'Dup' })).toThrow();
  });

  it('supports setItems() replacement, empty clearing with menu close, and validation errors', () => {
    const tb = createToolbar([
      { id: 'a', label: 'Alpha', icon: 'A', className: 'cls-a', priority: 1 },
      { id: 'b', label: 'Beta', icon: 'B', className: 'cls-b', priority: 0 },
    ]);

    setupWidths(tb, 100);
    tb.openMenu(0);
    expect(tb.isMenuOpen()).toBe(true);

    const menuItem = tb.element.querySelector<HTMLButtonElement>(
      '.strelit-toolbar__menu-item',
    )!;
    expect(menuItem.classList.contains('cls-b')).toBe(true);
    expect(
      menuItem.querySelector('.strelit-toolbar__menu-icon')?.textContent,
    ).toBe('B');

    // Validation errors
    expect(() => tb.setItems([{ id: '', label: 'Empty' }])).toThrow();
    expect(() => tb.setItems([{ id: '   ', label: 'Spaces' }])).toThrow();
    expect(() =>
      tb.setItems([
        { id: 'dup', label: 'One' },
        { id: 'dup', label: 'Two' },
      ]),
    ).toThrow();

    // Replace items directly
    tb.setItems([
      { id: 'x', label: 'Xray' },
      { id: 'y', label: 'Yankee' },
    ]);
    expect(tb.getItems().map((i) => i.id)).toEqual(['x', 'y']);

    // Clear with setItems([]) closes any open menu
    setupWidths(tb, 100);
    tb.openMenu(0);
    expect(tb.isMenuOpen()).toBe(true);
    tb.setItems([]);
    expect(tb.getItems()).toEqual([]);
    expect(tb.getOverflowItems()).toEqual([]);
    expect(tb.isMenuOpen()).toBe(false);
  });

  it('collapses by priority and rightmost tie-break, emits exact payloads, and suppresses unchanged updates', () => {
    const onOverflowChange = vi.fn();
    const tb = createToolbar(
      [
        { id: 'a', label: 'Alpha', priority: 1 },
        { id: 'b', label: 'Beta', priority: 0 },
        { id: 'c', label: 'Gamma', priority: 2 },
        { id: 'd', label: 'Delta', priority: 0 },
      ],
      { onOverflowChange },
    );

    const trigger = setupWidths(tb, 260);
    onOverflowChange.mockClear();
    expect(tb.getVisibleItems().map((i) => i.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(tb.getOverflowItems()).toEqual([]);
    expect(trigger.hidden).toBe(true);

    // Repeating update at same width suppresses onOverflowChange
    tb.updateLayout();
    expect(onOverflowChange).not.toHaveBeenCalled();

    // Narrow to 210px: trigger takes 28px -> 182px left -> 3 items fit (180px).
    // Equal priority 0 items are b and d; rightmost (d) must collapse first.
    mockWidth(tb.element, 210);
    tb.updateLayout();
    expect(tb.getVisibleItems().map((i) => i.id)).toEqual(['a', 'b', 'c']);
    expect(tb.getOverflowItems().map((i) => i.id)).toEqual(['d']);
    expect(trigger.hidden).toBe(false);
    expect(onOverflowChange).toHaveBeenCalledTimes(1);
    expect(
      (onOverflowChange.mock.calls[0][0] as OverflowToolbarItem[]).map(
        (i) => i.id,
      ),
    ).toEqual(['d']);

    // Same overflow set suppresses callback
    tb.updateLayout();
    expect(onOverflowChange).toHaveBeenCalledTimes(1);

    // Narrow to 170px: trigger takes 28px -> 142px left -> 2 items fit.
    // b also collapses; a (1) and c (2) stay visible.
    mockWidth(tb.element, 170);
    tb.refresh();
    expect(tb.getVisibleItems().map((i) => i.id)).toEqual(['a', 'c']);
    expect(tb.getOverflowItems().map((i) => i.id)).toEqual(['b', 'd']);
    expect(onOverflowChange).toHaveBeenCalledTimes(2);
    expect(
      (onOverflowChange.mock.calls[1][0] as OverflowToolbarItem[]).map(
        (i) => i.id,
      ),
    ).toEqual(['b', 'd']);

    // Grow back wide: all restored and trigger hidden.
    mockWidth(tb.element, 300);
    tb.updateLayout();
    expect(tb.getVisibleItems().map((i) => i.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(tb.getOverflowItems()).toEqual([]);
    expect(trigger.hidden).toBe(true);
    expect(onOverflowChange).toHaveBeenCalledTimes(3);
    expect(onOverflowChange.mock.calls[2][0]).toEqual([]);
  });

  it('guards against detached or zero-width containers including recovery from overflow', () => {
    const tb = new StrelitOverflowToolbar({
      items: [
        { id: 'a', label: 'Alpha' },
        { id: 'b', label: 'Beta' },
      ],
    });
    mounted.push(tb);
    tb.updateLayout();
    expect(tb.getVisibleItems()).toHaveLength(2);
    expect(tb.getOverflowItems()).toHaveLength(0);

    // Zero-overflow openMenu is a no-op
    tb.openMenu(0);
    expect(tb.isMenuOpen()).toBe(false);

    tb.mount(document.body);
    setupWidths(tb, 100);
    expect(tb.getOverflowItems()).toHaveLength(1);

    // Zero-width recovers back to no overflow
    mockWidth(tb.element, 0);
    tb.updateLayout();
    expect(tb.getVisibleItems()).toHaveLength(2);
    expect(tb.getOverflowItems()).toHaveLength(0);
  });

  it('supports bar & menu keyboard nav, roving tabIndex, Space/Tab/Escape, and disabled menu items', () => {
    const itemSelect = vi.fn();
    const disabledSelect = vi.fn();
    const globalSelect = vi.fn();
    const tb = createToolbar(
      [
        { id: 'a', label: 'Alpha', priority: 3 },
        { id: 'b', label: 'Beta', priority: 2, onSelect: itemSelect },
        {
          id: 'c',
          label: 'Gamma',
          priority: 1,
          disabled: true,
          onSelect: disabledSelect,
        },
        { id: 'd', label: 'Delta', priority: 0 },
      ],
      { onSelect: globalSelect },
    );

    // Start wide so all items are visible and roving tabIndex initializes on alpha
    const trigger = setupWidths(tb, 400);
    const alpha =
      tb.element.querySelector<HTMLButtonElement>('[data-item-id="a"]')!;
    assertRovingTabIndex(tb, alpha);

    // Narrow to 100px so b, c, d overflow while alpha stays visible and tabbable
    mockWidth(tb.element, 100);
    tb.updateLayout();
    assertRovingTabIndex(tb, alpha);

    alpha.focus();
    alpha.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }),
    );
    expect(document.activeElement).toBe(trigger);
    assertRovingTabIndex(tb, trigger);

    trigger.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }),
    );
    expect(document.activeElement).toBe(alpha);
    assertRovingTabIndex(tb, alpha);

    alpha.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'End', bubbles: true }),
    );
    expect(document.activeElement).toBe(trigger);
    assertRovingTabIndex(tb, trigger);

    trigger.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Home', bubbles: true }),
    );
    expect(document.activeElement).toBe(alpha);
    assertRovingTabIndex(tb, alpha);

    // Open menu via ArrowDown on trigger updates roving tabIndex to trigger
    trigger.focus();
    trigger.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }),
    );
    expect(tb.isMenuOpen()).toBe(true);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    assertRovingTabIndex(tb, trigger);

    const menuItems = tb.element.querySelectorAll<HTMLButtonElement>(
      '.strelit-toolbar__menu-item',
    );
    expect(menuItems).toHaveLength(3);
    // Disabled item gamma has disabled + aria-disabled and ignores click & Enter
    const disabledMenuBtn = menuItems[1];
    expect(disabledMenuBtn.disabled).toBe(true);
    expect(disabledMenuBtn.getAttribute('aria-disabled')).toBe('true');
    disabledMenuBtn.click();
    disabledMenuBtn.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
    expect(disabledSelect).not.toHaveBeenCalled();
    expect(globalSelect).not.toHaveBeenCalled();

    // Enabled items: beta (0), delta (2). Disabled gamma (1) is skipped.
    expect(document.activeElement).toBe(menuItems[0]);

    // ArrowDown skips disabled item and moves to delta
    menuItems[0].dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }),
    );
    expect(document.activeElement).toBe(menuItems[2]);

    // ArrowDown wraps to beta
    menuItems[2].dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }),
    );
    expect(document.activeElement).toBe(menuItems[0]);

    // ArrowUp wraps to delta
    menuItems[0].dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }),
    );
    expect(document.activeElement).toBe(menuItems[2]);

    // Home focuses beta
    menuItems[2].dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Home', bubbles: true }),
    );
    expect(document.activeElement).toBe(menuItems[0]);

    // End focuses delta
    menuItems[0].dispatchEvent(
      new KeyboardEvent('keydown', { key: 'End', bubbles: true }),
    );
    expect(document.activeElement).toBe(menuItems[2]);

    // Escape closes menu and restores focus + roving tabIndex to trigger
    menuItems[2].dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    expect(tb.isMenuOpen()).toBe(false);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(trigger);
    assertRovingTabIndex(tb, trigger);

    // toggleMenu opens and closes cleanly
    tb.toggleMenu();
    expect(tb.isMenuOpen()).toBe(true);
    tb.toggleMenu();
    expect(tb.isMenuOpen()).toBe(false);
    expect(document.activeElement).toBe(trigger);

    // Reopen and dismiss with Tab -> anchors focus & roving tabIndex at trigger
    tb.openMenu(0);
    const activeBeta = tb.element.querySelector<HTMLButtonElement>(
      '.strelit-toolbar__menu-item[data-item-id="b"]',
    )!;
    activeBeta.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }),
    );
    expect(tb.isMenuOpen()).toBe(false);
    expect(document.activeElement).toBe(trigger);
    assertRovingTabIndex(tb, trigger);

    // Reopen and activate with Space
    tb.openMenu(0);
    tb.element
      .querySelector<HTMLButtonElement>(
        '.strelit-toolbar__menu-item[data-item-id="b"]',
      )!
      .dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    expect(itemSelect).toHaveBeenCalledTimes(1);
    expect(globalSelect).toHaveBeenCalledTimes(1);
    expect(tb.isMenuOpen()).toBe(false);
    expect(document.activeElement).toBe(trigger);

    // Reopen and activate with Enter
    tb.openMenu(0);
    tb.element
      .querySelector<HTMLButtonElement>(
        '.strelit-toolbar__menu-item[data-item-id="b"]',
      )!
      .dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      );
    expect(itemSelect).toHaveBeenCalledTimes(2);
    expect(globalSelect).toHaveBeenCalledTimes(2);
    expect(tb.isMenuOpen()).toBe(false);
    expect(document.activeElement).toBe(trigger);
  });

  it('closes menu on outside pointerdown/click and inline activation, stays open on inside click', () => {
    const tb = createToolbar([
      { id: 'a', label: 'Alpha', priority: 2 },
      { id: 'b', label: 'Beta', priority: 1 },
    ]);
    setupWidths(tb, 100);
    const alpha =
      tb.element.querySelector<HTMLButtonElement>('[data-item-id="a"]')!;

    // Outside click closes menu
    tb.openMenu(0);
    expect(tb.isMenuOpen()).toBe(true);
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(tb.isMenuOpen()).toBe(false);

    // Outside pointerdown closes menu
    tb.openMenu(0);
    expect(tb.isMenuOpen()).toBe(true);
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(tb.isMenuOpen()).toBe(false);

    // Inside click on menu container stays open
    tb.openMenu(0);
    const menuEl = tb.element.querySelector<HTMLElement>(
      '.strelit-toolbar__menu',
    )!;
    menuEl.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(tb.isMenuOpen()).toBe(true);

    // Clicking an inline toolbar button closes the open menu
    alpha.focus();
    alpha.click();
    expect(tb.isMenuOpen()).toBe(false);
    expect(document.activeElement).toBe(alpha);
  });

  it('preserves active menuitem focus across updateLayout() with unchanged or changed overflow sets', () => {
    const tb = createToolbar([
      { id: 'a', label: 'Alpha', priority: 3 },
      { id: 'b', label: 'Beta', priority: 2 },
      { id: 'c', label: 'Gamma', priority: 1 },
      { id: 'd', label: 'Delta', priority: 0 },
    ]);
    setupWidths(tb, 170); // visible: a, b; overflow: c, d
    tb.openMenu(1); // focus delta ('d')

    const deltaBefore = tb.element.querySelector<HTMLButtonElement>(
      '.strelit-toolbar__menu-item[data-item-id="d"]',
    )!;
    expect(document.activeElement).toBe(deltaBefore);

    // Unchanged overflow set: DOM node is preserved (no unnecessary rebuild)
    tb.updateLayout();
    const deltaAfterSame = tb.element.querySelector<HTMLButtonElement>(
      '.strelit-toolbar__menu-item[data-item-id="d"]',
    )!;
    expect(deltaAfterSame).toBe(deltaBefore);
    expect(document.activeElement).toBe(deltaBefore);

    // Changed overflow set where 'd' remains overflowed: focus restored to rebuilt 'd'
    mockWidth(tb.element, 100); // visible: a; overflow: b, c, d
    tb.updateLayout();
    const deltaRebuilt = tb.element.querySelector<HTMLButtonElement>(
      '.strelit-toolbar__menu-item[data-item-id="d"]',
    )!;
    expect(deltaRebuilt).not.toBe(deltaBefore);
    expect(document.activeElement).toBe(deltaRebuilt);

    // Changed overflow set where focused item ('b') moves inline: fallback to first enabled menuitem
    tb.openMenu(0); // focus 'b'
    expect((document.activeElement as HTMLElement | null)?.dataset.itemId).toBe(
      'b',
    );
    mockWidth(tb.element, 170); // visible: a, b; overflow: c, d
    tb.updateLayout();
    expect((document.activeElement as HTMLElement | null)?.dataset.itemId).toBe(
      'c',
    );
  });

  it('uses ResizeObserver when available and cleans up listeners idempotently on destroy', () => {
    let roCallback: ResizeObserverCallback | undefined;
    const observe = vi.fn();
    const disconnect = vi.fn();

    class FakeResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        roCallback = cb;
      }
      public observe = observe;
      public unobserve = vi.fn();
      public disconnect = disconnect;
    }

    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
    const docAddSpy = vi.spyOn(document, 'addEventListener');
    const docRemoveSpy = vi.spyOn(document, 'removeEventListener');

    const tb = createToolbar([
      { id: 'a', label: 'Alpha', priority: 1 },
      { id: 'b', label: 'Beta', priority: 0 },
    ]);

    expect(observe).toHaveBeenCalledTimes(1);
    expect(observe).toHaveBeenCalledWith(tb.element);

    const pointerDownHandler = docAddSpy.mock.calls.find(
      (call) => call[0] === 'pointerdown',
    )?.[1];
    const clickHandler = docAddSpy.mock.calls.find(
      (call) => call[0] === 'click',
    )?.[1];
    expect(pointerDownHandler).toBeDefined();
    expect(clickHandler).toBeDefined();

    setupWidths(tb, 200);
    expect(tb.getOverflowItems()).toHaveLength(0);

    // Trigger ResizeObserver callback after shrinking
    mockWidth(tb.element, 100);
    roCallback?.([], {} as ResizeObserver);
    expect(tb.getOverflowItems().map((i) => i.id)).toEqual(['b']);

    // Double destroy removes listeners and disconnects only once
    tb.destroy();
    tb.destroy();
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(tb.element.isConnected).toBe(false);

    const pointerDownRemovals = docRemoveSpy.mock.calls.filter(
      (call) => call[0] === 'pointerdown' && call[1] === pointerDownHandler,
    );
    const clickRemovals = docRemoveSpy.mock.calls.filter(
      (call) => call[0] === 'click' && call[1] === clickHandler,
    );
    expect(pointerDownRemovals).toHaveLength(1);
    expect(clickRemovals).toHaveLength(1);
  });

  it('falls back to window resize when ResizeObserver is unavailable and enforces post-destroy no-ops', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    const addSpy = vi.spyOn(window, 'addEventListener');
    const removeSpy = vi.spyOn(window, 'removeEventListener');

    const tb = createToolbar([
      { id: 'a', label: 'Alpha', priority: 1 },
      { id: 'b', label: 'Beta', priority: 0 },
    ]);
    const resizeHandler = addSpy.mock.calls.find(
      (call) => call[0] === 'resize',
    )?.[1];
    expect(resizeHandler).toBeDefined();

    setupWidths(tb, 200);
    expect(tb.getOverflowItems()).toHaveLength(0);

    // Window resize updates layout before destroy
    mockWidth(tb.element, 100);
    window.dispatchEvent(new Event('resize'));
    expect(tb.getOverflowItems().map((i) => i.id)).toEqual(['b']);

    tb.destroy();
    tb.destroy(); // idempotent
    expect(
      removeSpy.mock.calls.filter(
        (call) => call[0] === 'resize' && call[1] === resizeHandler,
      ),
    ).toHaveLength(1);
    expect(tb.element.isConnected).toBe(false);

    // Post-destroy no-op guards
    const updateSpy = vi.spyOn(tb, 'updateLayout');
    expect(tb.mount(document.body)).toBe(tb);
    expect(tb.element.isConnected).toBe(false);
    tb.setItems([{ id: 'z', label: 'Zed' }]);
    tb.addItem({ id: 'y', label: 'Why' });
    expect(tb.updateItem('a', { label: 'Nope' })).toBe(false);
    expect(tb.removeItem('a')).toBe(false);
    tb.openMenu(0);
    tb.updateLayout();
    expect(tb.isMenuOpen()).toBe(false);
    expect(tb.getItems()).toEqual([]);

    // Window resize after destroy does not invoke updateLayout
    updateSpy.mockClear();
    mockWidth(tb.element, 300);
    window.dispatchEvent(new Event('resize'));
    expect(updateSpy).not.toHaveBeenCalled();
    expect(tb.getOverflowItems()).toEqual([]);
  });

  it('syncs roving tabIndex on inline mouse click and skips toolbar onSelect if item destroys toolbar', () => {
    const globalSelect = vi.fn();
    let tb!: StrelitOverflowToolbar;
    tb = createToolbar(
      [
        { id: 'first', label: 'First' },
        {
          id: 'second',
          label: 'Second',
          onSelect: () => {
            tb.destroy();
          },
        },
      ],
      { onSelect: globalSelect },
    );

    setupWidths(tb, 300);
    const first = tb.element.querySelector<HTMLButtonElement>(
      '[data-item-id="first"]',
    )!;
    const second = tb.element.querySelector<HTMLButtonElement>(
      '[data-item-id="second"]',
    )!;
    assertRovingTabIndex(tb, first);

    second.click();
    expect(second.tabIndex).toBe(0);
    expect(first.tabIndex).toBe(-1);
    expect(tb.element.isConnected).toBe(false);
    expect(globalSelect).not.toHaveBeenCalled();
  });
});
