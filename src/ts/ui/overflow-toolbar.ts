/** Describes an action item rendered inside a {@link StrelitOverflowToolbar}. @public */
export interface OverflowToolbarItem {
  /** Unique item identifier. */
  readonly id: string;
  /** Visible label for the action button and overflow menu item. */
  readonly label: string;
  /** Optional accessible label overriding {@link OverflowToolbarItem.label}. */
  readonly ariaLabel?: string;
  /** Optional tooltip title. */
  readonly title?: string;
  /** Optional text/symbol icon rendered before the label. */
  readonly icon?: string;
  /** Optional CSS class names added to the button and menu item. */
  readonly className?: string;
  /** Disables interaction when `true`. */
  readonly disabled?: boolean;
  /**
   * Higher-priority items remain visible longer when space is constrained.
   * Defaults to `0`. Ties preserve insertion order (rightmost collapses first).
   */
  readonly priority?: number;
  /** Optional callback invoked when the item is activated. */
  readonly onSelect?: (
    item: OverflowToolbarItem,
    event: MouseEvent | KeyboardEvent,
  ) => void;
}

/** Configuration options for {@link StrelitOverflowToolbar}. @public */
export interface OverflowToolbarOptions {
  /** Optional initial toolbar items. */
  readonly items?: readonly OverflowToolbarItem[];
  /** Accessible label for the toolbar container (`role="toolbar"`). */
  readonly ariaLabel?: string;
  /** Accessible label for the overflow trigger button. */
  readonly overflowLabel?: string;
  /** Accessible label for the overflow dropdown menu. */
  readonly overflowMenuLabel?: string;
  /** Additional CSS class names added to the root element. */
  readonly className?: string;
  /** Callback invoked whenever any enabled item is activated. */
  readonly onSelect?: (
    item: OverflowToolbarItem,
    event: MouseEvent | KeyboardEvent,
  ) => void;
  /** Callback invoked whenever the set of overflowed items changes. */
  readonly onOverflowChange?: (
    overflowItems: readonly OverflowToolbarItem[],
  ) => void;
  /** Optional `Document` used for node creation and outside-click listeners. */
  readonly document?: Document;
  /** Optional `Window` used for resize fallback listeners. */
  readonly window?: Window;
}

let nextMenuId = 1;

const SVG_NS = 'http://www.w3.org/2000/svg';

function createOverflowIcon(doc: Document): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.classList.add('strelit-toolbar__overflow-icon');
  for (const cx of ['3', '8', '13']) {
    const circle = doc.createElementNS(SVG_NS, 'circle');
    circle.setAttribute('cx', cx);
    circle.setAttribute('cy', '8');
    circle.setAttribute('r', '1.4');
    circle.setAttribute('fill', 'currentColor');
    svg.appendChild(circle);
  }
  return svg;
}

function parsePx(value: string | undefined): number {
  if (!value) return 0;
  const n = Number.parseFloat(value);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Zero-dependency overflow-aware toolbar primitive.
 *
 * Automatically collapses lower-priority or rightmost action buttons into an
 * accessible dropdown overflow menu when horizontal space is constrained, and
 * restores them as the container grows.
 *
 * @public
 */
export class StrelitOverflowToolbar {
  /** Root toolbar DOM element (`role="toolbar"`). */
  public readonly element: HTMLElement;

  private readonly _doc: Document;
  private readonly _win: Window | undefined;
  private readonly _itemsEl: HTMLElement;
  private readonly _triggerEl: HTMLButtonElement;
  private readonly _menuEl: HTMLElement;
  private readonly _menuId: string;
  private readonly _onSelect: OverflowToolbarOptions['onSelect'];
  private readonly _onOverflowChange: OverflowToolbarOptions['onOverflowChange'];

  private _items: OverflowToolbarItem[] = [];
  private _itemButtons = new Map<string, HTMLButtonElement>();
  private _overflowIds: string[] = [];
  private _itemsDirty = false;
  private _menuOpen = false;
  private _destroyed = false;
  private _resizeObserver: ResizeObserver | undefined;

  private readonly _onResize = (): void => {
    if (!this._destroyed) this.updateLayout();
  };

  private readonly _onToolbarKeyDown = (event: KeyboardEvent): void => {
    if (this._destroyed) return;
    if (event.key === 'Escape' && this._menuOpen) {
      event.preventDefault();
      event.stopPropagation();
      this.closeMenu(true);
      return;
    }
    const target = event.target as HTMLElement | null;
    if (!target || this._menuEl.contains(target)) return;

    if (target === this._triggerEl && event.key === 'ArrowDown') {
      event.preventDefault();
      this.openMenu(0);
      return;
    }

    const focusables = this.getFocusableBarControls();
    if (focusables.length === 0) return;
    const currentIndex = focusables.indexOf(target as HTMLButtonElement);
    if (currentIndex === -1) return;

    let nextIndex = -1;
    if (event.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % focusables.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (currentIndex - 1 + focusables.length) % focusables.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = focusables.length - 1;
    }

    if (nextIndex !== -1) {
      event.preventDefault();
      this.setRovingTabIndex(focusables[nextIndex]);
      focusables[nextIndex].focus();
    }
  };

  private readonly _onMenuKeyDown = (event: KeyboardEvent): void => {
    if (this._destroyed || !this._menuOpen) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.closeMenu(true);
      return;
    }
    if (event.key === 'Tab') {
      this.closeMenu(true);
      return;
    }

    const items = this.getFocusableMenuItems();
    const target = event.target as HTMLButtonElement | null;
    const currentIndex = target ? items.indexOf(target) : -1;

    if (event.key === 'ArrowDown') {
      if (items.length === 0) return;
      event.preventDefault();
      const next = (currentIndex + 1) % items.length;
      items[next].focus();
    } else if (event.key === 'ArrowUp') {
      if (items.length === 0) return;
      event.preventDefault();
      const prev = currentIndex <= 0 ? items.length - 1 : currentIndex - 1;
      items[prev].focus();
    } else if (event.key === 'Home') {
      if (items.length === 0) return;
      event.preventDefault();
      items[0].focus();
    } else if (event.key === 'End') {
      if (items.length === 0) return;
      event.preventDefault();
      items[items.length - 1].focus();
    } else if (event.key === 'Enter' || event.key === ' ') {
      const id = target?.dataset.itemId;
      if (!id) return;
      event.preventDefault();
      event.stopPropagation();
      const item = this._items.find((entry) => entry.id === id);
      if (item && !item.disabled) {
        this.activateItem(item, event, true);
      }
    }
  };

  private readonly _onTriggerClick = (event: MouseEvent): void => {
    if (this._destroyed) return;
    event.stopPropagation();
    this.toggleMenu();
  };

  private readonly _onOutsideEvent = (event: Event): void => {
    if (this._destroyed || !this._menuOpen) return;
    const target = event.target as Node | null;
    if (target && this.element.contains(target)) return;
    this.closeMenu(false);
  };

  constructor(options: OverflowToolbarOptions = {}) {
    const doc = options.document ?? document;
    this._doc = doc;
    this._win =
      options.window ??
      doc.defaultView ??
      (typeof window !== 'undefined' ? window : undefined);
    this._onSelect = options.onSelect;
    this._onOverflowChange = options.onOverflowChange;
    this._menuId = `strelit-toolbar-menu-${nextMenuId++}`;

    this.element = doc.createElement('div');
    this.element.className = options.className
      ? `strelit-toolbar ${options.className}`
      : 'strelit-toolbar';
    this.element.setAttribute('role', 'toolbar');
    this.element.setAttribute('aria-label', options.ariaLabel ?? 'Toolbar');

    this._itemsEl = doc.createElement('div');
    this._itemsEl.className = 'strelit-toolbar__items';
    this.element.appendChild(this._itemsEl);

    this._triggerEl = doc.createElement('button');
    this._triggerEl.type = 'button';
    this._triggerEl.className = 'strelit-toolbar__overflow-trigger';
    this._triggerEl.setAttribute(
      'aria-label',
      options.overflowLabel ?? 'More actions',
    );
    this._triggerEl.setAttribute(
      'title',
      options.overflowLabel ?? 'More actions',
    );
    this._triggerEl.setAttribute('aria-haspopup', 'menu');
    this._triggerEl.setAttribute('aria-expanded', 'false');
    this._triggerEl.setAttribute('aria-controls', this._menuId);
    this._triggerEl.hidden = true;
    this._triggerEl.appendChild(createOverflowIcon(doc));
    this.element.appendChild(this._triggerEl);

    this._menuEl = doc.createElement('div');
    this._menuEl.id = this._menuId;
    this._menuEl.className = 'strelit-toolbar__menu';
    this._menuEl.setAttribute('role', 'menu');
    this._menuEl.setAttribute(
      'aria-label',
      options.overflowMenuLabel ?? options.overflowLabel ?? 'More actions',
    );
    this._menuEl.hidden = true;
    this.element.appendChild(this._menuEl);

    this.element.addEventListener('keydown', this._onToolbarKeyDown);
    this._menuEl.addEventListener('keydown', this._onMenuKeyDown);
    this._triggerEl.addEventListener('click', this._onTriggerClick);
    this._doc.addEventListener('pointerdown', this._onOutsideEvent);
    this._doc.addEventListener('click', this._onOutsideEvent);

    const ResizeObserverCtor =
      (
        this._win as
          (Window & { ResizeObserver?: typeof ResizeObserver }) | undefined
      )?.ResizeObserver ??
      (typeof ResizeObserver !== 'undefined' ? ResizeObserver : undefined);

    if (typeof ResizeObserverCtor === 'function') {
      this._resizeObserver = new ResizeObserverCtor(this._onResize);
      this._resizeObserver.observe(this.element);
    } else if (this._win) {
      this._win.addEventListener('resize', this._onResize);
    }

    if (options.items && options.items.length > 0) {
      this.setItems(options.items);
    }
  }

  /** Appends the toolbar root element to `container` and updates overflow layout. */
  public mount(container: HTMLElement): this {
    if (this._destroyed) return this;
    container.appendChild(this.element);
    this.updateLayout();
    return this;
  }

  /** Replaces all toolbar items and recalculates overflow. */
  public setItems(items: readonly OverflowToolbarItem[]): void {
    if (this._destroyed) return;
    const seen = new Set<string>();
    const next: OverflowToolbarItem[] = [];
    for (const item of items) {
      if (!item.id.trim()) {
        throw new Error('Toolbar item id must be non-empty');
      }
      if (seen.has(item.id)) {
        throw new Error(`Duplicate toolbar item id "${item.id}"`);
      }
      seen.add(item.id);
      next.push(item);
    }
    this._items = next;
    this.rebuildItemButtons();
    this.updateLayout();
  }

  /** Adds a single item at the optional index (defaults to end). */
  public addItem(item: OverflowToolbarItem, index?: number): void {
    if (this._destroyed) return;
    if (!item.id.trim()) {
      throw new Error('Toolbar item id must be non-empty');
    }
    if (this._items.some((entry) => entry.id === item.id)) {
      throw new Error(`Duplicate toolbar item id "${item.id}"`);
    }
    const next = [...this._items];
    if (index === undefined || index >= next.length) {
      next.push(item);
    } else {
      next.splice(Math.max(0, index), 0, item);
    }
    this._items = next;
    this.rebuildItemButtons();
    this.updateLayout();
  }

  /** Updates an existing item by `id`. Returns `false` if no item matches. */
  public updateItem(
    id: string,
    patch: Partial<Omit<OverflowToolbarItem, 'id'>>,
  ): boolean {
    if (this._destroyed) return false;
    const idx = this._items.findIndex((entry) => entry.id === id);
    if (idx === -1) return false;
    const updated: OverflowToolbarItem = { ...this._items[idx], ...patch, id };
    this._items[idx] = updated;
    this.rebuildItemButtons();
    this.updateLayout();
    return true;
  }

  /** Removes an item by `id`. Returns `false` if no item matches. */
  public removeItem(id: string): boolean {
    if (this._destroyed) return false;
    const idx = this._items.findIndex((entry) => entry.id === id);
    if (idx === -1) return false;
    this._items.splice(idx, 1);
    this.rebuildItemButtons();
    this.updateLayout();
    return true;
  }

  /** Returns all configured toolbar items in insertion order. */
  public getItems(): readonly OverflowToolbarItem[] {
    return [...this._items];
  }

  /** Returns items currently rendered inline on the toolbar. */
  public getVisibleItems(): readonly OverflowToolbarItem[] {
    const overflowSet = new Set(this._overflowIds);
    return this._items.filter((item) => !overflowSet.has(item.id));
  }

  /** Returns items currently collapsed into the overflow menu. */
  public getOverflowItems(): readonly OverflowToolbarItem[] {
    const overflowSet = new Set(this._overflowIds);
    return this._items.filter((item) => overflowSet.has(item.id));
  }

  /** Whether the overflow menu is currently open. */
  public isMenuOpen(): boolean {
    return this._menuOpen;
  }

  /** Opens the overflow menu if there are overflowed items. */
  public openMenu(focusIndex = 0): void {
    if (this._destroyed || this._overflowIds.length === 0) return;
    this._menuOpen = true;
    this._menuEl.hidden = false;
    this._triggerEl.setAttribute('aria-expanded', 'true');
    this.setRovingTabIndex(this._triggerEl);
    const items = this.getFocusableMenuItems();
    if (items.length > 0) {
      const clamped = Math.max(0, Math.min(focusIndex, items.length - 1));
      items[clamped].focus();
    }
  }

  /** Closes the overflow menu, optionally returning focus to the trigger button. */
  public closeMenu(restoreFocus = false): void {
    if (!this._menuOpen) return;
    this._menuOpen = false;
    this._menuEl.hidden = true;
    this._triggerEl.setAttribute('aria-expanded', 'false');
    if (restoreFocus && !this._destroyed && !this._triggerEl.hidden) {
      this.setRovingTabIndex(this._triggerEl);
      this._triggerEl.focus();
    }
  }

  /** Toggles the overflow menu open state. */
  public toggleMenu(): void {
    if (this._menuOpen) {
      this.closeMenu(true);
    } else {
      this.openMenu(0);
    }
  }

  /** Alias for {@link StrelitOverflowToolbar.updateLayout}. */
  public refresh(): void {
    this.updateLayout();
  }

  /** Measures container width and collapses overflowing items into the menu. */
  public updateLayout(): void {
    if (this._destroyed) return;
    const totalItems = this._items.length;
    if (totalItems === 0) {
      this.applyOverflow([]);
      return;
    }

    const available = this.getAvailableWidth();
    if (!this.element.isConnected || available <= 0) {
      this.applyOverflow([]);
      return;
    }

    // Temporarily reveal all buttons for accurate measurement within one tick.
    const prevMenuOpen = this._menuOpen;
    for (const button of this._itemButtons.values()) {
      button.hidden = false;
    }
    const prevTriggerHidden = this._triggerEl.hidden;
    this._triggerEl.hidden = false;

    const triggerWidth = this.measureWidth(this._triggerEl);
    const itemsGap = this.getGap(this._itemsEl);
    const rootGap = this.getGap(this.element);
    const widths = this._items.map((item) => {
      const btn = this._itemButtons.get(item.id);
      return btn ? this.measureWidth(btn) : 0;
    });

    this._triggerEl.hidden = prevTriggerHidden;

    const totalItemsWidth =
      widths.reduce((sum, w) => sum + w, 0) +
      Math.max(0, widths.length - 1) * itemsGap;

    if (totalItemsWidth <= available) {
      this.applyOverflow([]);
      return;
    }

    const reserveForTrigger = triggerWidth + rootGap;
    const maxVisibleWidth = Math.max(0, available - reserveForTrigger);

    // Order candidates to collapse: lowest priority first; on ties, rightmost first.
    const collapseOrder = this._items
      .map((item, index) => ({
        index,
        priority: item.priority ?? 0,
      }))
      .sort((a, b) => a.priority - b.priority || b.index - a.index);

    const overflowIndices = new Set<number>();
    let visibleCount = widths.length;
    let visibleWidth = totalItemsWidth;

    for (const candidate of collapseOrder) {
      if (visibleWidth <= maxVisibleWidth) break;
      overflowIndices.add(candidate.index);
      const removedWidth = widths[candidate.index];
      if (visibleCount > 1) {
        visibleWidth -= removedWidth + itemsGap;
      } else {
        visibleWidth = 0;
      }
      visibleCount -= 1;
    }

    const nextOverflowIds = this._items
      .filter((_, index) => overflowIndices.has(index))
      .map((item) => item.id);

    this.applyOverflow(nextOverflowIds);
    if (prevMenuOpen && nextOverflowIds.length === 0) {
      this.closeMenu(false);
    }
  }

  /**
   * Disconnects observers, removes listeners, closes any open menu, and
   * detaches the toolbar element from the DOM. Safe to call multiple times.
   */
  public destroy(): void {
    if (this._destroyed) return;
    this._destroyed = true;
    this.closeMenu(false);
    this._resizeObserver?.disconnect();
    this._resizeObserver = undefined;
    this._win?.removeEventListener('resize', this._onResize);
    this.element.removeEventListener('keydown', this._onToolbarKeyDown);
    this._menuEl.removeEventListener('keydown', this._onMenuKeyDown);
    this._triggerEl.removeEventListener('click', this._onTriggerClick);
    this._doc.removeEventListener('pointerdown', this._onOutsideEvent);
    this._doc.removeEventListener('click', this._onOutsideEvent);
    this._itemButtons.clear();
    this._items = [];
    this._overflowIds = [];
    this.element.remove();
  }

  private getAvailableWidth(): number {
    const style = this._win?.getComputedStyle?.(this.element);
    const paddingX = parsePx(style?.paddingLeft) + parsePx(style?.paddingRight);
    return Math.max(0, this.element.clientWidth - paddingX);
  }

  private getGap(el: HTMLElement): number {
    const style = this._win?.getComputedStyle?.(el);
    return parsePx(style?.columnGap) || parsePx(style?.gap);
  }

  private measureWidth(el: HTMLElement): number {
    const rect = el.getBoundingClientRect?.();
    if (rect && rect.width > 0) return rect.width;
    return el.offsetWidth || 0;
  }

  private rebuildItemButtons(): void {
    this._itemsDirty = true;
    this._itemsEl.replaceChildren();
    this._itemButtons.clear();
    for (const item of this._items) {
      const btn = this._doc.createElement('button');
      btn.type = 'button';
      btn.className = item.className
        ? `strelit-toolbar__item ${item.className}`
        : 'strelit-toolbar__item';
      btn.dataset.itemId = item.id;
      btn.tabIndex = -1;
      if (item.disabled) {
        btn.disabled = true;
        btn.setAttribute('aria-disabled', 'true');
      }
      if (item.ariaLabel) {
        btn.setAttribute('aria-label', item.ariaLabel);
      }
      if (item.title) {
        btn.title = item.title;
      }
      this.appendButtonContent(btn, item);
      btn.addEventListener('click', (event) => {
        if (this._destroyed || item.disabled) return;
        this.activateItem(item, event, false);
      });
      this._itemButtons.set(item.id, btn);
      this._itemsEl.appendChild(btn);
    }
    this.ensureRovingTabIndex();
  }

  private appendButtonContent(
    target: HTMLButtonElement,
    item: OverflowToolbarItem,
    isMenuItem = false,
  ): void {
    if (item.icon) {
      const iconEl = this._doc.createElement('span');
      iconEl.className = isMenuItem
        ? 'strelit-toolbar__menu-icon'
        : 'strelit-toolbar__icon';
      iconEl.setAttribute('aria-hidden', 'true');
      iconEl.textContent = item.icon;
      target.appendChild(iconEl);
    }
    const labelEl = this._doc.createElement('span');
    labelEl.className = isMenuItem
      ? 'strelit-toolbar__menu-label'
      : 'strelit-toolbar__label';
    labelEl.textContent = item.label;
    target.appendChild(labelEl);
  }

  private applyOverflow(nextOverflowIds: string[]): void {
    const prevKey = this._overflowIds.join('\0');
    const nextKey = nextOverflowIds.join('\0');
    const overflowSet = new Set(nextOverflowIds);
    this._overflowIds = nextOverflowIds;

    for (const [id, btn] of this._itemButtons) {
      btn.hidden = overflowSet.has(id);
    }

    const hasOverflow = nextOverflowIds.length > 0;
    this._triggerEl.hidden = !hasOverflow;
    if (!hasOverflow && this._menuOpen) {
      this.closeMenu(false);
    }

    const needsMenuRebuild = this._itemsDirty || prevKey !== nextKey;
    this._itemsDirty = false;
    if (needsMenuRebuild) {
      const focusedMenuItemId =
        this._menuOpen && this._menuEl.contains(this._doc.activeElement)
          ? (this._doc.activeElement as HTMLElement | null)?.dataset.itemId
          : undefined;
      this.rebuildMenuItems(overflowSet);
      if (focusedMenuItemId !== undefined) {
        const items = this.getFocusableMenuItems();
        const matching = items.find(
          (btn) => btn.dataset.itemId === focusedMenuItemId,
        );
        if (matching) {
          matching.focus();
        } else if (items.length > 0) {
          items[0].focus();
        } else if (!this._triggerEl.hidden) {
          this.setRovingTabIndex(this._triggerEl);
          this._triggerEl.focus();
        }
      }
    }
    this.ensureRovingTabIndex();

    if (prevKey !== nextKey && this._onOverflowChange) {
      this._onOverflowChange(this.getOverflowItems());
    }
  }

  private rebuildMenuItems(overflowSet: Set<string>): void {
    this._menuEl.replaceChildren();
    for (const item of this._items) {
      if (!overflowSet.has(item.id)) continue;
      const btn = this._doc.createElement('button');
      btn.type = 'button';
      btn.className = item.className
        ? `strelit-toolbar__menu-item ${item.className}`
        : 'strelit-toolbar__menu-item';
      btn.setAttribute('role', 'menuitem');
      btn.dataset.itemId = item.id;
      btn.tabIndex = -1;
      if (item.disabled) {
        btn.disabled = true;
        btn.setAttribute('aria-disabled', 'true');
      }
      if (item.ariaLabel) {
        btn.setAttribute('aria-label', item.ariaLabel);
      }
      if (item.title) {
        btn.title = item.title;
      }
      this.appendButtonContent(btn, item, true);
      btn.addEventListener('click', (event) => {
        if (this._destroyed || item.disabled) return;
        this.activateItem(item, event, true);
      });
      this._menuEl.appendChild(btn);
    }
  }

  private activateItem(
    item: OverflowToolbarItem,
    event: MouseEvent | KeyboardEvent,
    fromMenu: boolean,
  ): void {
    if (fromMenu) {
      this.closeMenu(true);
    } else if (this._menuOpen) {
      this.closeMenu(false);
    }
    item.onSelect?.(item, event);
    this._onSelect?.(item, event);
  }

  private getFocusableBarControls(): HTMLButtonElement[] {
    const controls: HTMLButtonElement[] = [];
    for (const item of this._items) {
      const btn = this._itemButtons.get(item.id);
      if (btn && !btn.hidden && !btn.disabled) {
        controls.push(btn);
      }
    }
    if (!this._triggerEl.hidden && !this._triggerEl.disabled) {
      controls.push(this._triggerEl);
    }
    return controls;
  }

  private getFocusableMenuItems(): HTMLButtonElement[] {
    const items = Array.from(
      this._menuEl.querySelectorAll<HTMLButtonElement>(
        'button.strelit-toolbar__menu-item',
      ),
    );
    return items.filter((btn) => !btn.disabled);
  }

  private setRovingTabIndex(active: HTMLButtonElement): void {
    for (const btn of this._itemButtons.values()) {
      btn.tabIndex = btn === active ? 0 : -1;
    }
    this._triggerEl.tabIndex = this._triggerEl === active ? 0 : -1;
  }

  private ensureRovingTabIndex(): void {
    const controls = this.getFocusableBarControls();
    if (controls.length === 0) {
      for (const btn of this._itemButtons.values()) btn.tabIndex = -1;
      this._triggerEl.tabIndex = -1;
      return;
    }
    const existing = controls.find((btn) => btn.tabIndex === 0);
    this.setRovingTabIndex(existing ?? controls[0]);
  }
}
