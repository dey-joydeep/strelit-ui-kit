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

describe('StrelitOverflowToolbar', () => {
  const mounted: StrelitOverflowToolbar[] = [];

  afterEach(() => {
    while (mounted.length > 0) {
      mounted.pop()?.destroy();
    }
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

  it('renders accessible toolbar items and manages item lifecycle', () => {
    const onSelect = vi.fn();
    const tb = createToolbar(
      [
        { id: 'save', label: 'Save', icon: 'S', title: 'Save file' },
        { id: 'run', label: 'Run', ariaLabel: 'Run task' },
        { id: 'del', label: 'Delete', disabled: true },
      ],
      { ariaLabel: 'Panel actions', onSelect },
    );

    expect(tb.element.getAttribute('role')).toBe('toolbar');
    expect(tb.element.getAttribute('aria-label')).toBe('Panel actions');
    expect(tb.getItems()).toHaveLength(3);

    const buttons = tb.element.querySelectorAll<HTMLButtonElement>(
      '.strelit-toolbar__item',
    );
    expect(buttons).toHaveLength(3);
    expect(buttons[0].title).toBe('Save file');
    expect(buttons[1].getAttribute('aria-label')).toBe('Run task');
    expect(buttons[2].disabled).toBe(true);

    buttons[0].click();
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0][0].id).toBe('save');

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
    expect(() => tb.addItem({ id: 'save', label: 'Dup' })).toThrow();
  });

  it('collapses overflowing items by priority/order and restores on resize', () => {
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

    const trigger = tb.element.querySelector<HTMLButtonElement>(
      '.strelit-toolbar__overflow-trigger',
    )!;
    mockWidth(trigger, 28);
    tb.element
      .querySelectorAll<HTMLButtonElement>('.strelit-toolbar__item')
      .forEach((btn) => mockWidth(btn, 60));

    // Wide enough for all 4 items (240px)
    mockWidth(tb.element, 260);
    tb.updateLayout();
    onOverflowChange.mockClear();
    expect(tb.getVisibleItems().map((i) => i.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(tb.getOverflowItems()).toEqual([]);
    expect(trigger.hidden).toBe(true);

    // Narrow to 170px: trigger takes 28px -> 142px left -> 2 items fit.
    // Priority 0 items (d then b) collapse first; a (1) and c (2) stay visible.
    mockWidth(tb.element, 170);
    tb.refresh();
    expect(tb.getVisibleItems().map((i) => i.id)).toEqual(['a', 'c']);
    expect(tb.getOverflowItems().map((i) => i.id)).toEqual(['b', 'd']);
    expect(trigger.hidden).toBe(false);
    expect(onOverflowChange).toHaveBeenCalledTimes(1);

    // Grow back wide: all restored and trigger hidden.
    mockWidth(tb.element, 300);
    tb.updateLayout();
    expect(tb.getVisibleItems().map((i) => i.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(tb.getOverflowItems()).toEqual([]);
    expect(trigger.hidden).toBe(true);
    expect(onOverflowChange).toHaveBeenCalledTimes(2);
  });

  it('guards against detached or zero-width containers', () => {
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

    tb.mount(document.body);
    mockWidth(tb.element, 0);
    tb.updateLayout();
    expect(tb.getVisibleItems()).toHaveLength(2);
    expect(tb.getOverflowItems()).toHaveLength(0);
  });

  it('supports keyboard navigation, Escape focus return, and outside click close', () => {
    const itemSelect = vi.fn();
    const tb = createToolbar([
      { id: 'a', label: 'Alpha', priority: 2 },
      { id: 'b', label: 'Beta', priority: 1, onSelect: itemSelect },
      { id: 'c', label: 'Gamma', priority: 0, disabled: true },
    ]);

    const trigger = tb.element.querySelector<HTMLButtonElement>(
      '.strelit-toolbar__overflow-trigger',
    )!;
    mockWidth(trigger, 28);
    tb.element
      .querySelectorAll<HTMLButtonElement>('.strelit-toolbar__item')
      .forEach((btn) => mockWidth(btn, 60));
    mockWidth(tb.element, 100);
    tb.updateLayout();

    const alpha =
      tb.element.querySelector<HTMLButtonElement>('[data-item-id="a"]')!;
    alpha.focus();
    alpha.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }),
    );
    expect(document.activeElement).toBe(trigger);

    trigger.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }),
    );
    expect(document.activeElement).toBe(alpha);

    alpha.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'End', bubbles: true }),
    );
    expect(document.activeElement).toBe(trigger);

    trigger.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Home', bubbles: true }),
    );
    expect(document.activeElement).toBe(alpha);

    // Open menu via ArrowDown on trigger
    trigger.focus();
    trigger.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }),
    );
    expect(tb.isMenuOpen()).toBe(true);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    const menuItems = tb.element.querySelectorAll<HTMLButtonElement>(
      '.strelit-toolbar__menu-item',
    );
    expect(menuItems).toHaveLength(2);
    expect(document.activeElement).toBe(menuItems[0]);

    // Escape closes menu and restores focus to trigger
    menuItems[0].dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    expect(tb.isMenuOpen()).toBe(false);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(trigger);

    // Reopen and activate with Enter
    tb.openMenu(0);
    const active = tb.element.querySelector<HTMLButtonElement>(
      '.strelit-toolbar__menu-item',
    )!;
    active.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
    expect(itemSelect).toHaveBeenCalledTimes(1);
    expect(tb.isMenuOpen()).toBe(false);
    expect(document.activeElement).toBe(trigger);

    // Outside click closes menu
    tb.openMenu(0);
    expect(tb.isMenuOpen()).toBe(true);
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(tb.isMenuOpen()).toBe(false);
  });

  it('falls back to window resize when ResizeObserver is unavailable and cleans up on destroy', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    const addSpy = vi.spyOn(window, 'addEventListener');
    const removeSpy = vi.spyOn(window, 'removeEventListener');

    const tb = createToolbar([{ id: 'a', label: 'Alpha' }]);
    expect(addSpy).toHaveBeenCalledWith('resize', expect.any(Function));

    tb.destroy();
    tb.destroy(); // idempotent
    expect(removeSpy).toHaveBeenCalledWith('resize', expect.any(Function));
    expect(tb.element.isConnected).toBe(false);
  });
});
