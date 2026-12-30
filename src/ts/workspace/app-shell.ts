/** Density modes supported by Strelit UI App Shell primitives. @public */
export type StrelitDensity = 'compact' | 'comfortable' | 'spacious';

/** Horizontal slot positions shared by header and status bar primitives. @public */
export type StrelitShellSlot = 'start' | 'center' | 'end';

/** Placement side for {@link StrelitActivityRail} inside {@link StrelitAppShell}. @public */
export type StrelitActivityRailPosition = 'left' | 'right';

/** Renderable content accepted by header and status bar slots. @public */
export type StrelitSlotContent = HTMLElement | Node | string;

/** Configuration options for {@link StrelitHeader}. @public */
export interface StrelitHeaderOptions {
  /** Document used to create DOM nodes. Defaults to global `document`. */
  readonly document?: Document;
  /** Optional accessible label applied to the `<header>` landmark. */
  readonly ariaLabel?: string;
  /** Optional extra CSS class name(s). */
  readonly className?: string;
  /** Initial content for the start slot. */
  readonly start?: StrelitSlotContent | readonly StrelitSlotContent[];
  /** Initial content for the center slot. */
  readonly center?: StrelitSlotContent | readonly StrelitSlotContent[];
  /** Initial content for the end slot. */
  readonly end?: StrelitSlotContent | readonly StrelitSlotContent[];
}

/** Item definition for {@link StrelitActivityRail}. @public */
export interface StrelitActivityRailItem {
  /** Unique identifier for the rail item. */
  readonly id: string;
  /** Accessible label for the rail item button. */
  readonly label: string;
  /** Optional text/symbol icon or DOM element rendered inside the item. */
  readonly icon?: string | HTMLElement;
  /** Optional badge text or count shown on the item. */
  readonly badge?: string | number;
  /** Whether the item is disabled and skipped by keyboard navigation. */
  readonly disabled?: boolean;
  /** Whether the item is initially marked active. */
  readonly active?: boolean;
  /** Optional tooltip text; defaults to `label`. */
  readonly title?: string;
  /**
   * Optional `aria-current` token applied when active.
   * Defaults to `'page'`. Set to `false` to omit `aria-current`.
   */
  readonly ariaCurrent?:
    'page' | 'step' | 'location' | 'date' | 'time' | 'true' | false;
}

/** Configuration options for {@link StrelitActivityRail}. @public */
export interface StrelitActivityRailOptions {
  /** Document used to create DOM nodes. Defaults to global `document`. */
  readonly document?: Document;
  /** Accessible label applied to the `<nav>` landmark. */
  readonly ariaLabel?: string;
  /** Side of the shell where the rail sits. Defaults to `'left'`. */
  readonly position?: StrelitActivityRailPosition;
  /** Optional extra CSS class name(s). */
  readonly className?: string;
  /** Initial list of activity rail items. */
  readonly items?: readonly StrelitActivityRailItem[];
  /** Initially active item id (overrides item-level `active` when provided). */
  readonly activeId?: string;
  /** Callback invoked when an enabled item is selected via pointer or keyboard. */
  readonly onSelect?: (id: string, item: StrelitActivityRailItem) => void;
}

/** Item definition for {@link StrelitStatusBar}. @public */
export interface StrelitStatusBarItem {
  /** Unique identifier for updating or removing the item. */
  readonly id: string;
  /** Content rendered inside the item wrapper. */
  readonly content: StrelitSlotContent;
  /** Slot where the item is placed. Defaults to `'start'`. */
  readonly slot?: StrelitShellSlot;
  /** Optional tooltip text. */
  readonly title?: string;
  /** Optional accessible label. */
  readonly ariaLabel?: string;
  /** Optional extra CSS class name(s). */
  readonly className?: string;
}

/** Configuration options for {@link StrelitStatusBar}. @public */
export interface StrelitStatusBarOptions {
  /** Document used to create DOM nodes. Defaults to global `document`. */
  readonly document?: Document;
  /** Optional accessible label applied to the `<footer>` landmark. */
  readonly ariaLabel?: string;
  /** Optional extra CSS class name(s). */
  readonly className?: string;
  /** Initial keyed status bar items. */
  readonly items?: readonly StrelitStatusBarItem[];
  /** Initial content for the start slot. */
  readonly start?: StrelitSlotContent | readonly StrelitSlotContent[];
  /** Initial content for the center slot. */
  readonly center?: StrelitSlotContent | readonly StrelitSlotContent[];
  /** Initial content for the end slot. */
  readonly end?: StrelitSlotContent | readonly StrelitSlotContent[];
}

/** Configuration options for {@link StrelitAppShell}. @public */
export interface StrelitAppShellOptions {
  /** Optional parent element into which the shell root is mounted. */
  readonly container?: HTMLElement;
  /** Document used to create DOM nodes. Defaults to global `document`. */
  readonly document?: Document;
  /** Optional extra CSS class name(s) applied to the shell root element. */
  readonly className?: string;
  /** Optional initial density mode applied via `data-strelit-density`. */
  readonly density?: StrelitDensity;
  /** Optional header primitive placed in the top shell slot. */
  readonly header?: StrelitHeader;
  /** Optional activity rail primitive placed on the left or right edge. */
  readonly activityRail?: StrelitActivityRail;
  /** Optional caller-owned content element mounted in the center region. */
  readonly content?: HTMLElement;
  /** Optional status bar primitive placed in the bottom shell slot. */
  readonly statusBar?: StrelitStatusBar;
  /**
   * Whether `destroy()` also destroys attached header, rail, and status bar
   * primitives. Defaults to `true`.
   */
  readonly destroyOwnedPrimitives?: boolean;
}

const SLOTS: readonly StrelitShellSlot[] = ['start', 'center', 'end'];

function resolveDocument(doc?: Document): Document {
  if (doc) return doc;
  if (typeof document !== 'undefined') return document;
  throw new Error('Document is required to construct App Shell primitives.');
}

function addClasses(el: HTMLElement, className?: string): void {
  if (!className) return;
  for (const token of className.split(/\s+/)) {
    if (token) el.classList.add(token);
  }
}

function toNode(doc: Document, content: StrelitSlotContent): Node {
  return typeof content === 'string' ? doc.createTextNode(content) : content;
}

function setSlotContent(
  doc: Document,
  target: HTMLElement,
  content?: StrelitSlotContent | readonly StrelitSlotContent[],
): void {
  target.replaceChildren();
  if (content === undefined) return;
  const values = Array.isArray(content) ? content : [content];
  for (const value of values) {
    target.appendChild(toNode(doc, value));
  }
}

/**
 * Accessible banner header primitive with start, center, and end slots.
 * @public
 */
export class StrelitHeader {
  /** Root `<header>` landmark element for this header bar. */
  public readonly element: HTMLElement;
  private readonly _doc: Document;
  private readonly _slots: Record<StrelitShellSlot, HTMLElement>;
  private _destroyed = false;

  constructor(options: StrelitHeaderOptions = {}) {
    this._doc = resolveDocument(options.document);
    this.element = this._doc.createElement('header');
    this.element.className = 'strelit-header';
    this.element.setAttribute('role', 'banner');
    if (options.ariaLabel) {
      this.element.setAttribute('aria-label', options.ariaLabel);
    }
    addClasses(this.element, options.className);

    this._slots = {
      start: this.createSlot('start'),
      center: this.createSlot('center'),
      end: this.createSlot('end'),
    };
    for (const slot of SLOTS) {
      this.element.appendChild(this._slots[slot]);
      const initial = options[slot];
      if (initial !== undefined) {
        setSlotContent(this._doc, this._slots[slot], initial);
      }
    }
  }

  /** Whether {@link StrelitHeader.destroy} has been called. */
  public get isDestroyed(): boolean {
    return this._destroyed;
  }

  /** Returns the container element for the requested slot. */
  public getSlot(slot: StrelitShellSlot): HTMLElement {
    return this._slots[slot];
  }

  /** Replaces the contents of a header slot. */
  public setSlot(
    slot: StrelitShellSlot,
    content?: StrelitSlotContent | readonly StrelitSlotContent[],
  ): void {
    if (this._destroyed) return;
    setSlotContent(this._doc, this._slots[slot], content);
  }

  /** Appends content to a header slot. */
  public appendToSlot(
    slot: StrelitShellSlot,
    content: StrelitSlotContent,
  ): void {
    if (this._destroyed) return;
    this._slots[slot].appendChild(toNode(this._doc, content));
  }

  /** Clears all content from a header slot. */
  public clearSlot(slot: StrelitShellSlot): void {
    if (this._destroyed) return;
    this._slots[slot].replaceChildren();
  }

  /** Removes the header element from the DOM and clears slot contents. */
  public destroy(): void {
    if (this._destroyed) return;
    this._destroyed = true;
    for (const slot of SLOTS) {
      this._slots[slot].replaceChildren();
    }
    this.element.remove();
  }

  private createSlot(slot: StrelitShellSlot): HTMLElement {
    const el = this._doc.createElement('div');
    el.className = `strelit-header__slot strelit-header__${slot}`;
    return el;
  }
}

interface RailEntry {
  item: StrelitActivityRailItem;
  button: HTMLButtonElement;
  badgeEl?: HTMLElement;
}

/**
 * Accessible vertical activity rail navigation primitive with roving keyboard
 * navigation (`ArrowUp`, `ArrowDown`, `Home`, `End`, `Enter`, `Space`).
 * @public
 */
export class StrelitActivityRail {
  /** Root `<nav>` landmark element for this activity rail. */
  public readonly element: HTMLElement;
  private readonly _doc: Document;
  private readonly _list: HTMLElement;
  private readonly _onSelect?: (
    id: string,
    item: StrelitActivityRailItem,
  ) => void;
  private readonly _entries = new Map<string, RailEntry>();
  private readonly _order: string[] = [];
  private _position: StrelitActivityRailPosition;
  private _activeId: string | undefined;
  private _destroyed = false;

  private readonly _onClick = (event: MouseEvent): void => {
    if (this._destroyed) return;
    const btn = this.findItemButton(event.target);
    if (!btn || btn.disabled) return;
    const id = btn.dataset.itemId;
    if (id) this.selectItem(id);
  };

  private readonly _onKeyDown = (event: KeyboardEvent): void => {
    if (this._destroyed) return;
    const btn = this.findItemButton(event.target);
    if (!btn) return;

    const enabled = this.getEnabledButtons();
    if (enabled.length === 0) return;
    const currentIndex = enabled.indexOf(btn);

    let target: HTMLButtonElement | undefined;
    switch (event.key) {
      case 'ArrowDown':
        target = enabled[(currentIndex + 1) % enabled.length];
        break;
      case 'ArrowUp':
        target = enabled[(currentIndex - 1 + enabled.length) % enabled.length];
        break;
      case 'Home':
        target = enabled[0];
        break;
      case 'End':
        target = enabled[enabled.length - 1];
        break;
      case 'Enter':
      case ' ':
      case 'Spacebar': {
        if (btn.disabled) return;
        const id = btn.dataset.itemId;
        if (!id) return;
        event.preventDefault();
        this.selectItem(id);
        return;
      }
      default:
        return;
    }

    if (target) {
      event.preventDefault();
      for (const itemBtn of enabled) {
        itemBtn.tabIndex = itemBtn === target ? 0 : -1;
      }
      target.focus();
    }
  };

  constructor(options: StrelitActivityRailOptions = {}) {
    this._doc = resolveDocument(options.document);
    this._onSelect = options.onSelect;
    this._position = options.position ?? 'left';

    this.element = this._doc.createElement('nav');
    this.element.className = 'strelit-activity-rail';
    this.element.setAttribute('role', 'navigation');
    this.element.setAttribute(
      'aria-label',
      options.ariaLabel ?? 'Activity rail',
    );
    this.applyPositionClass();
    addClasses(this.element, options.className);

    this._list = this._doc.createElement('div');
    this._list.className = 'strelit-activity-rail__items';
    this.element.appendChild(this._list);

    this.element.addEventListener('click', this._onClick);
    this.element.addEventListener('keydown', this._onKeyDown);

    if (options.items) {
      this.setItems(options.items);
    }
    if (options.activeId !== undefined) {
      if (!this.setActive(options.activeId)) {
        this.setActive(undefined);
      }
    }
  }

  /** Whether {@link StrelitActivityRail.destroy} has been called. */
  public get isDestroyed(): boolean {
    return this._destroyed;
  }

  /** Current side placement of the rail (`'left'` or `'right'`). */
  public get position(): StrelitActivityRailPosition {
    return this._position;
  }

  /** Currently active item identifier, if any. */
  public get activeId(): string | undefined {
    return this._activeId;
  }

  /** Updates the side placement of the rail. */
  public setPosition(position: StrelitActivityRailPosition): void {
    if (this._destroyed) return;
    this._position = position;
    this.applyPositionClass();
  }

  /** Replaces all rail items and refreshes active state and roving tabindex. */
  public setItems(items: readonly StrelitActivityRailItem[]): void {
    if (this._destroyed) return;
    const validated: StrelitActivityRailItem[] = [];
    const seenIds = new Set<string>();
    for (const raw of items) {
      const item: StrelitActivityRailItem = { ...raw };
      if (!item.id.trim()) {
        throw new Error('Activity rail item id must be non-empty.');
      }
      if (seenIds.has(item.id)) {
        throw new Error(`Duplicate activity rail item id "${item.id}".`);
      }
      seenIds.add(item.id);
      validated.push(item);
    }

    this._list.replaceChildren();
    this._entries.clear();
    this._order.length = 0;

    let initialActive: string | undefined;
    for (const item of validated) {
      const button = this._doc.createElement('button');
      button.type = 'button';
      button.className = 'strelit-activity-rail__item';
      button.dataset.itemId = item.id;
      button.setAttribute('aria-label', item.label);
      button.title = item.title ?? item.label;
      button.disabled = Boolean(item.disabled);
      button.setAttribute('aria-pressed', 'false');

      if (item.icon !== undefined) {
        const iconWrap = this._doc.createElement('span');
        iconWrap.className = 'strelit-activity-rail__icon';
        iconWrap.setAttribute('aria-hidden', 'true');
        if (typeof item.icon === 'string') {
          iconWrap.textContent = item.icon;
        } else {
          iconWrap.appendChild(item.icon);
        }
        button.appendChild(iconWrap);
      } else {
        const fallback = this._doc.createElement('span');
        fallback.className = 'strelit-activity-rail__label';
        fallback.textContent = item.label;
        button.appendChild(fallback);
      }

      const entry: RailEntry = { item, button };
      if (item.badge !== undefined && String(item.badge) !== '') {
        entry.badgeEl = this.createBadge(item.badge);
        button.appendChild(entry.badgeEl);
      }

      this._entries.set(item.id, entry);
      this._order.push(item.id);
      this._list.appendChild(button);

      if (item.active && !item.disabled && initialActive === undefined) {
        initialActive = item.id;
      }
    }

    const nextActive =
      this._activeId !== undefined &&
      this._entries.has(this._activeId) &&
      !this._entries.get(this._activeId)!.item.disabled
        ? this._activeId
        : initialActive;

    this._activeId = undefined;
    if (nextActive !== undefined) {
      this.setActive(nextActive);
    } else {
      this.syncTabIndexes();
    }
  }

  /** Returns a shallow snapshot of the current rail items. */
  public getItems(): readonly StrelitActivityRailItem[] {
    return this._order.map((id) => ({
      ...this._entries.get(id)!.item,
      active: id === this._activeId,
    }));
  }

  /**
   * Sets the active rail item by id, or clears selection with `undefined`.
   * Returns `false` if the target item does not exist or is disabled.
   */
  public setActive(id: string | undefined): boolean {
    if (this._destroyed) return false;
    if (id !== undefined) {
      const target = this._entries.get(id);
      if (!target || target.item.disabled) return false;
    }

    this._activeId = id;
    for (const entryId of this._order) {
      const entry = this._entries.get(entryId)!;
      const isActive = entryId === id;
      entry.button.classList.toggle(
        'strelit-activity-rail__item--active',
        isActive,
      );
      entry.button.setAttribute('aria-pressed', String(isActive));
      if (isActive && entry.item.ariaCurrent !== false) {
        entry.button.setAttribute(
          'aria-current',
          entry.item.ariaCurrent ?? 'page',
        );
      } else {
        entry.button.removeAttribute('aria-current');
      }
    }
    this.syncTabIndexes();
    return true;
  }

  /** Updates or clears the badge on an existing rail item. */
  public setBadge(id: string, badge: string | number | undefined): boolean {
    if (this._destroyed) return false;
    const entry = this._entries.get(id);
    if (!entry) return false;
    entry.item = { ...entry.item, badge };
    if (badge === undefined || String(badge) === '') {
      entry.badgeEl?.remove();
      entry.badgeEl = undefined;
    } else if (entry.badgeEl) {
      entry.badgeEl.textContent = String(badge);
    } else {
      entry.badgeEl = this.createBadge(badge);
      entry.button.appendChild(entry.badgeEl);
    }
    return true;
  }

  /** Updates the disabled state of an existing rail item. */
  public setDisabled(id: string, disabled: boolean): boolean {
    if (this._destroyed) return false;
    const entry = this._entries.get(id);
    if (!entry) return false;
    entry.item = { ...entry.item, disabled };
    entry.button.disabled = disabled;
    if (disabled && this._activeId === id) {
      this.setActive(undefined);
    } else {
      this.syncTabIndexes();
    }
    return true;
  }

  /** Removes event listeners, clears items, and removes the rail element. */
  public destroy(): void {
    if (this._destroyed) return;
    this._destroyed = true;
    this.element.removeEventListener('click', this._onClick);
    this.element.removeEventListener('keydown', this._onKeyDown);
    this._list.replaceChildren();
    this._entries.clear();
    this._order.length = 0;
    this._activeId = undefined;
    this.element.remove();
  }

  private selectItem(id: string): void {
    const entry = this._entries.get(id);
    if (!entry || entry.item.disabled) return;
    this.setActive(id);
    this._onSelect?.(id, { ...entry.item, active: true });
  }

  private applyPositionClass(): void {
    this.element.classList.toggle(
      'strelit-activity-rail--left',
      this._position === 'left',
    );
    this.element.classList.toggle(
      'strelit-activity-rail--right',
      this._position === 'right',
    );
    this.element.dataset.position = this._position;
  }

  private createBadge(badge: string | number): HTMLElement {
    const el = this._doc.createElement('span');
    el.className = 'strelit-activity-rail__badge';
    el.textContent = String(badge);
    return el;
  }

  private findItemButton(target: EventTarget | null): HTMLButtonElement | null {
    if (!target || typeof target !== 'object') return null;
    const el = target as Partial<Element>;
    const btn = el.closest?.('.strelit-activity-rail__item');
    if (!btn || !this._list.contains(btn)) return null;
    return btn as HTMLButtonElement;
  }

  private getEnabledButtons(): HTMLButtonElement[] {
    const buttons: HTMLButtonElement[] = [];
    for (const id of this._order) {
      const entry = this._entries.get(id)!;
      if (!entry.button.disabled) buttons.push(entry.button);
    }
    return buttons;
  }

  private syncTabIndexes(): void {
    const enabled = this.getEnabledButtons();
    const activeEnabled =
      this._activeId !== undefined
        ? this._entries.get(this._activeId)?.button
        : undefined;
    const focusTarget =
      activeEnabled && !activeEnabled.disabled ? activeEnabled : enabled[0];
    for (const id of this._order) {
      const btn = this._entries.get(id)!.button;
      btn.tabIndex = btn === focusTarget ? 0 : -1;
    }
  }
}

interface StatusItemEntry {
  slot: StrelitShellSlot;
  element: HTMLElement;
}

/**
 * Accessible status bar footer primitive with start, center, and end slots
 * plus keyed item update and removal helpers.
 * @public
 */
export class StrelitStatusBar {
  /** Root `<footer>` landmark element for this status bar. */
  public readonly element: HTMLElement;
  private readonly _doc: Document;
  private readonly _slots: Record<StrelitShellSlot, HTMLElement>;
  private readonly _items = new Map<string, StatusItemEntry>();
  private _destroyed = false;

  constructor(options: StrelitStatusBarOptions = {}) {
    this._doc = resolveDocument(options.document);
    this.element = this._doc.createElement('footer');
    this.element.className = 'strelit-status-bar';
    this.element.setAttribute('role', 'contentinfo');
    if (options.ariaLabel) {
      this.element.setAttribute('aria-label', options.ariaLabel);
    }
    addClasses(this.element, options.className);

    this._slots = {
      start: this.createSlot('start'),
      center: this.createSlot('center'),
      end: this.createSlot('end'),
    };
    for (const slot of SLOTS) {
      this.element.appendChild(this._slots[slot]);
      const initial = options[slot];
      if (initial !== undefined) {
        setSlotContent(this._doc, this._slots[slot], initial);
      }
    }
    if (options.items) {
      for (const item of options.items) {
        this.setItem(item);
      }
    }
  }

  /** Whether {@link StrelitStatusBar.destroy} has been called. */
  public get isDestroyed(): boolean {
    return this._destroyed;
  }

  /** Returns the container element for the requested slot. */
  public getSlot(slot: StrelitShellSlot): HTMLElement {
    return this._slots[slot];
  }

  /** Replaces the contents of a status bar slot, clearing tracked items in that slot. */
  public setSlot(
    slot: StrelitShellSlot,
    content?: StrelitSlotContent | readonly StrelitSlotContent[],
  ): void {
    if (this._destroyed) return;
    for (const [id, entry] of this._items) {
      if (entry.slot === slot) this._items.delete(id);
    }
    setSlotContent(this._doc, this._slots[slot], content);
  }

  /** Inserts or updates a keyed status bar item. */
  public setItem(item: StrelitStatusBarItem): void {
    if (this._destroyed) return;
    if (!item.id.trim()) {
      throw new Error('Status bar item id must be non-empty.');
    }
    const slot = item.slot ?? 'start';
    const existing = this._items.get(item.id);
    const el = existing?.element ?? this._doc.createElement('span');
    el.className = 'strelit-status-bar__item';
    el.dataset.itemId = item.id;
    addClasses(el, item.className);
    if (item.title !== undefined) {
      el.title = item.title;
    } else {
      el.removeAttribute('title');
    }
    if (item.ariaLabel !== undefined) {
      el.setAttribute('aria-label', item.ariaLabel);
    } else {
      el.removeAttribute('aria-label');
    }
    el.replaceChildren(toNode(this._doc, item.content));

    if (!existing || existing.slot !== slot) {
      this._slots[slot].appendChild(el);
    }
    this._items.set(item.id, { slot, element: el });
  }

  /** Removes a keyed status bar item by id. Returns `true` if it existed. */
  public removeItem(id: string): boolean {
    if (this._destroyed) return false;
    const entry = this._items.get(id);
    if (!entry) return false;
    entry.element.remove();
    this._items.delete(id);
    return true;
  }

  /** Returns whether a keyed status bar item is currently present. */
  public hasItem(id: string): boolean {
    return this._items.has(id);
  }

  /** Removes all keyed status bar items. */
  public clearItems(): void {
    if (this._destroyed) return;
    for (const entry of this._items.values()) {
      entry.element.remove();
    }
    this._items.clear();
  }

  /** Clears all slots and items and removes the status bar element from the DOM. */
  public destroy(): void {
    if (this._destroyed) return;
    this._destroyed = true;
    this._items.clear();
    for (const slot of SLOTS) {
      this._slots[slot].replaceChildren();
    }
    this.element.remove();
  }

  private createSlot(slot: StrelitShellSlot): HTMLElement {
    const el = this._doc.createElement('div');
    el.className = `strelit-status-bar__slot strelit-status-bar__${slot}`;
    return el;
  }
}

/**
 * Lightweight CSS grid shell wrapping an optional {@link StrelitHeader},
 * optional {@link StrelitActivityRail}, caller-owned content node, and optional
 * {@link StrelitStatusBar}.
 * @public
 */
export class StrelitAppShell {
  /** Root grid container element for the app shell. */
  public readonly element: HTMLElement;
  /** Center content wrapper element hosting the caller-owned node. */
  public readonly contentElement: HTMLElement;
  private readonly _doc: Document;
  private readonly _destroyOwnedPrimitives: boolean;
  private _density: StrelitDensity | undefined;
  private _header: StrelitHeader | undefined;
  private _activityRail: StrelitActivityRail | undefined;
  private _content: HTMLElement | undefined;
  private _statusBar: StrelitStatusBar | undefined;
  private _destroyed = false;

  constructor(options: StrelitAppShellOptions = {}) {
    this._doc = resolveDocument(
      options.document ?? options.container?.ownerDocument,
    );
    this._destroyOwnedPrimitives = options.destroyOwnedPrimitives ?? true;

    this.element = this._doc.createElement('div');
    this.element.className = 'strelit-app-shell';
    addClasses(this.element, options.className);

    this.contentElement = this._doc.createElement('div');
    this.contentElement.className = 'strelit-app-shell__content';
    this.element.appendChild(this.contentElement);

    if (options.density !== undefined) {
      this.setDensity(options.density);
    }
    if (options.header) this.setHeader(options.header);
    if (options.activityRail) this.setActivityRail(options.activityRail);
    if (options.content) this.setContent(options.content);
    if (options.statusBar) this.setStatusBar(options.statusBar);
    if (options.container) {
      options.container.appendChild(this.element);
    }
  }

  /** Whether {@link StrelitAppShell.destroy} has been called. */
  public get isDestroyed(): boolean {
    return this._destroyed;
  }

  /** Current shell density mode, if explicitly set. */
  public get density(): StrelitDensity | undefined {
    return this._density;
  }

  /** Sets or clears the `data-strelit-density` attribute on the shell root. */
  public setDensity(density: StrelitDensity | undefined): void {
    if (this._destroyed) return;
    this._density = density;
    if (density === undefined) {
      this.element.removeAttribute('data-strelit-density');
    } else {
      this.element.setAttribute('data-strelit-density', density);
    }
  }

  /** Attaches or detaches the header primitive. */
  public setHeader(header: StrelitHeader | undefined): void {
    if (this._destroyed || header?.isDestroyed || this._header === header) {
      return;
    }
    this._header?.element.remove();
    this._header = header;
    if (header) {
      this.element.insertBefore(header.element, this.element.firstChild);
    }
  }

  /** Attaches or detaches the activity rail primitive. */
  public setActivityRail(rail: StrelitActivityRail | undefined): void {
    if (this._destroyed || rail?.isDestroyed || this._activityRail === rail) {
      return;
    }
    this._activityRail?.element.remove();
    this._activityRail = rail;
    if (rail) {
      this.element.insertBefore(rail.element, this.contentElement);
    }
  }

  /**
   * Mounts or detaches the caller-owned center content element.
   * Detaching never destroys the caller-owned element.
   */
  public setContent(content: HTMLElement | undefined): void {
    if (this._destroyed || this._content === content) return;
    if (this._content && this._content.parentNode === this.contentElement) {
      this._content.remove();
    }
    this._content = content;
    if (content) {
      this.contentElement.appendChild(content);
    }
  }

  /** Attaches or detaches the status bar primitive. */
  public setStatusBar(statusBar: StrelitStatusBar | undefined): void {
    if (
      this._destroyed ||
      statusBar?.isDestroyed ||
      this._statusBar === statusBar
    ) {
      return;
    }
    this._statusBar?.element.remove();
    this._statusBar = statusBar;
    if (statusBar) {
      this.element.appendChild(statusBar.element);
    }
  }

  /**
   * Detaches caller-owned content safely, optionally destroys owned shell
   * primitives (enabled by default), and removes the shell root element.
   */
  public destroy(): void {
    if (this._destroyed) return;
    this._destroyed = true;

    if (this._content && this._content.parentNode === this.contentElement) {
      this._content.remove();
    }
    this._content = undefined;

    if (this._destroyOwnedPrimitives) {
      this._header?.destroy();
      this._activityRail?.destroy();
      this._statusBar?.destroy();
    } else {
      this._header?.element.remove();
      this._activityRail?.element.remove();
      this._statusBar?.element.remove();
    }
    this._header = undefined;
    this._activityRail = undefined;
    this._statusBar = undefined;

    this.element.remove();
  }
}
