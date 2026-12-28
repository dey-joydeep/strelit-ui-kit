import {
  type ComponentItemConfig,
  resolveItemConfigWithComponentReorderEnabledDefault,
} from '../config/config';
import {
  type ResolvedComponentItemConfig,
  type ResolvedHeaderedItemConfig,
  createResolvedHeaderedItemConfigHeaderCopy,
  type ResolvedHeaderedItemConfigHeader,
  type ResolvedItemConfig,
  type ResolvedStackItemConfig,
  createResolvedItemConfigDefault,
  createResolvedStackItemConfigDefault,
} from '../config/resolved-config';
import { Header, type HeaderSettings } from '../controls/header';
import { type Tab } from '../controls/tab';
import {
  AssertError,
  UnexpectedNullError,
  UnexpectedUndefinedError,
} from '../errors/internal-error';
import { LayoutManager } from '../layout-manager';
import { DomConstants } from '../utils/dom-constants';
import { DragListener } from '../utils/drag-listener';
import { reportSecondaryCleanupError } from '../utils/error-reporting';
import {
  ClickBubblingEvent,
  TouchStartBubblingEvent,
  eventEmitterHeaderClickEventName,
  eventEmitterHeaderTouchStartEventName,
} from '../utils/event-emitter';
import {
  AreaLinkedRect,
  ComponentType,
  ItemType,
  Side,
  SerializableValue,
  SizeUnit,
  WidthAndHeight,
  WidthOrHeightPropertyName,
} from '../utils/types';
import {
  getElementWidthAndHeight,
  numberToPixels,
  setElementDisplay,
} from '../utils/utils';
import { ComponentItem } from './component-item';
import { ComponentParentableItem } from './component-parentable-item';
import { ContentItem, type ContentItemArea } from './content-item';

/** Identifies supported stack segment values. */
export const enum StackSegment {
  /** Uses the header value. */
  Header = 'header',
  /** Uses the body value. */
  Body = 'body',
  /** Uses the left value. */
  Left = 'left',
  /** Uses the right value. */
  Right = 'right',
  /** Uses the top value. */
  Top = 'top',
  /** Uses the bottom value. */
  Bottom = 'bottom',
}

/** Defines the stack content area dimension contract. */
export interface StackContentAreaDimension {
  /** The hover area. */
  hoverArea: AreaLinkedRect;
  /** The highlight area. */
  highlightArea: AreaLinkedRect;
}

/** Represents stack content area dimensions. */
export type StackContentAreaDimensions = {
  [segment: string]: StackContentAreaDimension;
};

/** Creates stack element. */
export function createStackElement(document: Document): HTMLDivElement {
  const element = document.createElement('div');
  element.classList.add(
    DomConstants.ClassName.Item,
    DomConstants.ClassName.Stack,
  );
  return element;
}

/**
 * Provides stack behavior.
 * @public
 */
export class Stack extends ComponentParentableItem {
  /** @internal */
  private readonly _headerConfig: ResolvedHeaderedItemConfigHeader | undefined;
  /** @internal */
  private readonly _header: Header;
  /** @internal */
  private readonly _childElementContainer: HTMLElement;
  /** @internal */
  private readonly _maximisedEnabled: boolean;
  /** @internal */
  private _activeComponentItem: ComponentItem | undefined;
  /** @internal */
  private _dropSegment!: StackSegment;
  /** @internal */
  private _dropIndex!: number;
  /** @internal */
  private _contentAreaDimensions!: StackContentAreaDimensions;
  /** @internal */
  private _headerSideChanged = false;
  /** @internal */
  private readonly _initialWantMaximise: boolean;
  /** @internal */
  private readonly _initialActiveItemIndex: number;
  private _resizeListenerDetached = false;
  private _maximisedListenerDetached = false;
  private _minimisedListenerDetached = false;
  private _headerDestroyed = false;

  /** @internal */
  private readonly _resizeListener = () => this.handleResize();
  /** @internal */
  private readonly _maximisedListener = () => this.handleMaximised();
  /** @internal */
  private readonly _minimisedListener = () => this.handleMinimised();

  /** Gets the child element container. */
  get childElementContainer(): HTMLElement {
    return this._childElementContainer;
  }
  /** Gets the header. */
  get header(): Header {
    return this._header;
  }
  /** Gets the header show. */
  get headerShow(): boolean {
    return this._header.show;
  }
  /** Gets the header side. */
  get headerSide(): Side {
    return this._header.side;
  }
  /** Gets the header left right sided. */
  get headerLeftRightSided(): boolean {
    return this._header.leftRightSided;
  }
  /** @internal */
  get contentAreaDimensions(): StackContentAreaDimensions | undefined {
    return this._contentAreaDimensions;
  }
  /** @internal */
  get initialWantMaximise(): boolean {
    return this._initialWantMaximise;
  }
  /** Gets the is maximised. */
  get isMaximised(): boolean {
    return this === this.layoutManager.maximisedStack;
  }
  /** Gets the stack parent. */
  get stackParent(): ContentItem {
    if (!this.parent) {
      throw new Error('Stack should always have a parent');
    }
    return this.parent;
  }

  /** Prevents unsupported direct construction. @public */
  constructor(_nonConstructible: never, ..._args: never[]);
  /** @internal */
  constructor(
    layoutManager: LayoutManager,
    config: ResolvedStackItemConfig,
    parent: ContentItem,
  );
  /** @internal */
  constructor(
    layoutManager: LayoutManager,
    config: ResolvedStackItemConfig,
    parent: ContentItem,
  ) {
    super(layoutManager, config, parent, createStackElement(document));

    this._headerConfig = config.header;
    const layoutHeaderConfig = layoutManager.layoutConfig.header;
    const configContent = config.content;
    // If stack has only one component, then we can also check this for header settings
    let componentHeaderConfig: ResolvedHeaderedItemConfigHeader | undefined;
    if (configContent.length !== 1) {
      componentHeaderConfig = undefined;
    } else {
      const firstChildItemConfig = configContent[0];
      componentHeaderConfig = (
        firstChildItemConfig as ResolvedHeaderedItemConfig
      ).header; // will be undefined if not component (and wont be stack)
    }

    this._initialWantMaximise = config.maximised;
    this._initialActiveItemIndex = config.activeItemIndex ?? 0; // make sure defined

    // check for defined value for each item in order of Stack (this Item), Component (first child), Manager.
    const show =
      this._headerConfig?.show ??
      componentHeaderConfig?.show ??
      layoutHeaderConfig.show;
    const popout =
      this._headerConfig?.popout ??
      componentHeaderConfig?.popout ??
      layoutHeaderConfig.popout;
    const maximise =
      this._headerConfig?.maximise ??
      componentHeaderConfig?.maximise ??
      layoutHeaderConfig.maximise;
    const close =
      this._headerConfig?.close ??
      componentHeaderConfig?.close ??
      layoutHeaderConfig.close;
    const minimise =
      this._headerConfig?.minimise ??
      componentHeaderConfig?.minimise ??
      layoutHeaderConfig.minimise;
    const tabDropdown =
      this._headerConfig?.tabDropdown ??
      componentHeaderConfig?.tabDropdown ??
      layoutHeaderConfig.tabDropdown;
    this._maximisedEnabled = maximise !== false;
    const headerSettings: HeaderSettings = {
      show: show !== false,
      side: show === false ? Side.top : show,
      popoutEnabled: popout !== false && !layoutManager.isSubWindow,
      popoutLabel: popout === false ? '' : popout,
      maximiseEnabled: this._maximisedEnabled,
      maximiseLabel: maximise === false ? '' : maximise,
      closeEnabled: close !== false && !layoutManager.isSubWindow,
      closeLabel: close === false ? '' : close,
      minimiseEnabled: true,
      minimiseLabel: minimise,
      tabDropdownEnabled: tabDropdown !== false,
      tabDropdownLabel: tabDropdown === false ? '' : tabDropdown,
    };

    this._header = new Header(
      layoutManager,
      this,
      headerSettings,
      config.isClosable,
      {
        getActiveComponentItem: () => this.getActiveComponentItem(),
        close: () => this.handleHeaderCloseEvent(),
        popout: () => this.handlePopoutEvent(),
        maximiseToggle: () => this.toggleMaximise(),
        click: (ev) => this.handleHeaderClickEvent(ev),
        touchStart: (ev) => this.handleHeaderTouchStartEvent(ev),
        componentRemove: (item) => this.handleHeaderComponentRemoveEvent(item),
        componentFocus: (item) => this.handleHeaderComponentFocusEvent(item),
        componentDragStart: (x, y, dragListener, item) =>
          this.handleHeaderComponentStartDragEvent(x, y, dragListener, item),
      },
    );

    // this._dropZones = {};

    this.isStack = true;

    this._childElementContainer = document.createElement('section');
    this._childElementContainer.classList.add(DomConstants.ClassName.Items);

    this.on('resize', this._resizeListener);
    if (this._maximisedEnabled) {
      this.on('maximised', this._maximisedListener);
      this.on('minimised', this._minimisedListener);
    }

    this.element.appendChild(this._header.element);
    this.element.appendChild(this._childElementContainer);

    this.setupHeaderPosition();
    this._header.updateClosability();
  }

  /** @internal */
  override updateSize(force: boolean): void {
    this.layoutManager.beginVirtualSizedContainerAdding();
    try {
      this.updateNodeSize();
      this.updateContentItemsSize(force);
    } finally {
      this.layoutManager.endVirtualSizedContainerAdding();
    }
  }

  /** @internal */
  override init(): void {
    if (this.isInitialised) return;

    this.updateNodeSize();

    for (const contentItem of this.contentItems) {
      this._childElementContainer.appendChild(contentItem.element);
    }

    super.init();

    const createdTabs = this.createInitialTabs();
    this._header.updateClosability();
    this.initContentItems();
    for (const tab of createdTabs) {
      this.layoutManager.emit('tabCreated', tab);
    }
  }

  private createInitialTabs(): Tab[] {
    const contentItems = this.contentItems;
    const contentItemCount = contentItems.length;
    const createdTabs: Tab[] = [];
    // contentItemCount will be 0 on drag drop
    if (contentItemCount === 0) {
      return createdTabs;
    }
    if (
      this._initialActiveItemIndex < 0 ||
      this._initialActiveItemIndex >= contentItemCount
    ) {
      throw new Error(
        `ActiveItemIndex out of range: ${this._initialActiveItemIndex} id: ${this.id}`,
      );
    }
    for (let i = 0; i < contentItemCount; i++) {
      const contentItem = contentItems[i];
      if (!(contentItem instanceof ComponentItem)) {
        throw new TypeError(
          `Stack Content Item is not of type ComponentItem: ${i} id: ${this.id}`,
        );
      }
      const tab = this._header.createTab(contentItem, i);
      if (tab !== undefined) {
        createdTabs.push(tab);
      }
      contentItem.hide();
      contentItem.container.setBaseLogicalZIndex();
    }

    this.setActiveComponentItem(
      contentItems[this._initialActiveItemIndex] as ComponentItem,
      false,
    );
    this._header.updateTabSizes();

    return createdTabs;
  }

  /** Sets active component item. */
  setActiveComponentItem(
    componentItem: ComponentItem,
    focus: boolean,
    suppressFocusEvent = false,
  ): void {
    if (this._activeComponentItem !== componentItem) {
      if (!this.contentItems.includes(componentItem)) {
        throw new Error('componentItem is not a child of this stack');
      } else {
        this.layoutManager.beginSizeInvalidation();
        try {
          if (this._activeComponentItem !== undefined) {
            this._activeComponentItem.hide();
          }
          this._activeComponentItem = componentItem;
          this._header.processActiveComponentChanged(componentItem);
          componentItem.show();
        } finally {
          this.layoutManager.endSizeInvalidation();
        }

        this.emit('activeContentItemChanged', componentItem);
        this.layoutManager.emit('activeContentItemChanged', componentItem);
        this.emitStateChangedEvent();
      }
    }

    if (this.focused || focus) {
      this.layoutManager.setFocusedComponentItem(
        componentItem,
        suppressFocusEvent,
      );
    }
  }

  /** Returns active component item. */
  getActiveComponentItem(): ComponentItem | undefined {
    return this._activeComponentItem;
  }

  /** @internal */
  focusActiveContentItem(): void {
    this._activeComponentItem?.focus();
  }

  /** @internal */
  override setFocusedValue(value: boolean): void {
    this._header.applyFocusedValue(value);
    super.setFocusedValue(value);
  }

  /** @internal */
  setRowColumnClosable(value: boolean): void {
    this._header.setRowColumnClosable(value);
  }

  /** Creates component. */
  newComponent(
    componentType: ComponentType,
    componentState?: SerializableValue,
    title?: string,
    index?: number,
  ): ComponentItem {
    const itemConfig: ComponentItemConfig = {
      type: 'component',
      componentType,
      componentState,
      title,
    };
    return this.newItem(itemConfig, index) as ComponentItem;
  }

  /** Adds component. */
  addComponent(
    componentType: ComponentType,
    componentState?: SerializableValue,
    title?: string,
    index?: number,
  ): number {
    const itemConfig: ComponentItemConfig = {
      type: 'component',
      componentType,
      componentState,
      title,
    };
    return this.addItem(itemConfig, index);
  }

  /** Creates item. */
  newItem(itemConfig: ComponentItemConfig, index?: number): ContentItem {
    index = this.addItem(itemConfig, index);
    return this.contentItems[index];
  }

  /** Adds item. */
  addItem(itemConfig: ComponentItemConfig, index?: number): number {
    this.validateInsertionIndex(index);
    this.layoutManager.checkMinimiseMaximisedStack();

    const resolvedItemConfig =
      resolveItemConfigWithComponentReorderEnabledDefault(
        itemConfig,
        this.layoutManager.layoutConfig.settings.reorderEnabled,
      );
    const contentItem = this.layoutManager.createAndInitContentItem(
      resolvedItemConfig,
      this,
    );
    try {
      if (this._isDestroyed) {
        throw new Error(
          'The destination stack was destroyed during component creation',
        );
      }
      // The component factory can synchronously change the stack's children.
      this.validateInsertionIndex(index);
    } catch (error) {
      try {
        contentItem.destroy();
      } catch (cleanupError) {
        reportSecondaryCleanupError(
          'uncommitted stack insertion',
          cleanupError,
        );
      }
      throw error;
    }
    return this.addChild(contentItem, index);
  }

  /** Adds child. */
  override addChild(
    contentItem: ContentItem,
    index?: number | null,
    suspendResize = false,
    focus = false,
  ): number {
    this.validateInsertionIndex(index);

    if (!(contentItem instanceof ComponentItem)) {
      throw new AssertError('SACC88532'); // Stacks can only have Component children
    } else {
      index = super.addChild(contentItem, index, suspendResize);
      this._childElementContainer.appendChild(contentItem.element);
      const tab = this._header.createTab(contentItem, index);
      // Establish the active child before sizing and z-index hooks, which may
      // invoke fallible host callbacks.
      this.setActiveComponentItem(contentItem, focus);
      this._header.updateTabSizes();
      if (!suspendResize) {
        this.updateSize(false);
      }
      contentItem.container.setBaseLogicalZIndex();
      this._header.updateClosability();
      this.emitStateChangedEvent();
      if (tab !== undefined) {
        this.layoutManager.emit('tabCreated', tab);
      }
      return index;
    }
  }

  private validateInsertionIndex(index: number | null | undefined): void {
    if (
      index !== null &&
      index !== undefined &&
      (!Number.isInteger(index) ||
        index < 0 ||
        index > this.contentItems.length)
    ) {
      throw new AssertError('SAC99728'); // undisplayChild() removed so this condition should no longer occur
    }
  }

  /** Removes child. */
  override removeChild(contentItem: ContentItem, keepChild: boolean): void {
    const componentItem = contentItem as ComponentItem;
    const index = this.contentItems.indexOf(componentItem);
    const stackWillBeDeleted = this.contentItems.length === 1;

    if (index === -1) {
      throw new Error("Can't remove child. ContentItem is not child of Stack");
    }

    if (!keepChild) {
      componentItem.destroy();
    }

    if (this._activeComponentItem === componentItem) {
      if (componentItem.focused) {
        componentItem.blur();
      }
      if (!stackWillBeDeleted) {
        // At this point we're already sure we have at least one content item left *after*
        // removing contentItem, so we can safely assume index 1 is a valid one if
        // the index of contentItem is 0, otherwise we just use the previous content item.
        const newActiveComponentIdx = index === 0 ? 1 : index - 1;
        this.setActiveComponentItem(
          this.contentItems[newActiveComponentIdx] as ComponentItem,
          false,
        );
      }
    }

    this._header.removeTab(componentItem);

    super.removeChild(componentItem, true);

    if (stackWillBeDeleted) {
      this._activeComponentItem = undefined;
    } else {
      this._header.updateClosability();
    }

    this.emitStateChangedEvent();
  }

  /**
   * Maximises the Item or minimises it if it is already maximised
   */
  toggleMaximise(): void {
    if (this.isMaximised) {
      this.minimise();
    } else {
      this.maximise();
    }
  }

  /** Performs the maximise operation. */
  maximise(): void {
    if (!this.isMaximised) {
      this.layoutManager.setMaximisedStack(this);
      const contentItems = this.contentItems;
      const contentItemCount = contentItems.length;
      for (let i = 0; i < contentItemCount; i++) {
        const contentItem = contentItems[i];
        if (contentItem instanceof ComponentItem) {
          contentItem.enterStackMaximised();
        } else {
          throw new AssertError('SMAXI87773');
        }
      }
      this.emitStateChangedEvent();
    }
  }

  /** Performs the minimise operation. */
  minimise(): void {
    if (this.isMaximised) {
      this.layoutManager.setMaximisedStack(undefined);
      const contentItems = this.contentItems;
      const contentItemCount = contentItems.length;
      for (let i = 0; i < contentItemCount; i++) {
        const contentItem = contentItems[i];
        if (contentItem instanceof ComponentItem) {
          contentItem.exitStackMaximised();
        } else {
          throw new AssertError('SMINI87773');
        }
      }
      this.emitStateChangedEvent();
    }
  }

  /** @internal */
  override destroy(): void {
    if (this._isDestroyed && !this._destroyCleanupFailed) {
      return;
    }
    let firstError: unknown;
    let hasError = false;
    const attempt = (action: () => void) => {
      try {
        action();
      } catch (error) {
        if (!hasError) firstError = error;
        hasError = true;
      }
    };
    if (this._activeComponentItem?.focused) {
      attempt(() => this._activeComponentItem?.blur());
    }
    attempt(() => super.destroy());
    if (!this._resizeListenerDetached) {
      attempt(() => {
        this.off('resize', this._resizeListener);
        this._resizeListenerDetached = true;
      });
    }
    if (this._maximisedEnabled && !this._maximisedListenerDetached) {
      attempt(() => {
        this.off('maximised', this._maximisedListener);
        this._maximisedListenerDetached = true;
      });
    }
    if (this._maximisedEnabled && !this._minimisedListenerDetached) {
      attempt(() => {
        this.off('minimised', this._minimisedListener);
        this._minimisedListenerDetached = true;
      });
    }
    if (!this._headerDestroyed) {
      attempt(() => {
        this._header.destroy();
        this._headerDestroyed = true;
      });
    }
    if (hasError) {
      this._destroyCleanupFailed = true;
      throw firstError;
    }
    this._destroyCleanupFailed = false;
  }

  /** Performs the to config operation. */
  toConfig(): ResolvedStackItemConfig {
    let activeItemIndex: number | undefined;
    if (this._activeComponentItem) {
      activeItemIndex = this.contentItems.indexOf(this._activeComponentItem);
      if (activeItemIndex < 0) {
        throw new Error('active component item not found in stack');
      }
    }
    if (this.contentItems.length > 0 && activeItemIndex === undefined) {
      throw new Error(
        'expected non-empty stack to have an active component item',
      );
    } else {
      const result: ResolvedStackItemConfig = {
        type: 'stack',
        content: this.calculateConfigContent() as ResolvedComponentItemConfig[],
        size: this.size,
        sizeUnit: this.sizeUnit,
        minSize: this.minSize,
        minSizeUnit: this.minSizeUnit,
        id: this.id,
        isClosable: this.isClosable,
        maximised: this.isMaximised,
        header: this.createHeaderConfig(),
        activeItemIndex,
        popInParentIds: [...this.popInParentIds],
      };
      return result;
    }
  }

  /**
   * Ok, this one is going to be the tricky one: The user has dropped a `ContentItem` onto this stack.
   *
   * It was dropped on either the stacks header or the top, right, bottom or left bit of the content area
   * (which one of those is stored in this._dropSegment). Now, if the user has dropped on the header the case
   * is relatively clear: We add the item to the existing stack... job done (might be good to have
   * tab reordering at some point, but lets not sweat it right now)
   *
   * If the item was dropped on the content part things are a bit more complicated. If it was dropped on either the
   * top or bottom region we need to create a new column and place the items accordingly.
   * Unless, of course if the stack is already within a column... in which case we want
   * to add the newly created item to the existing column...
   * either prepend or append it, depending on wether its top or bottom.
   *
   * Same thing for rows and left / right drop segments... so in total there are 9 things that can potentially happen
   * (left, top, right, bottom) * is child of the right parent (row, column) + header drop
   *
   * @internal
   */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  override onDrop(contentItem: ContentItem, area: ContentItemArea): void {
    if (this._dropSegment === StackSegment.Header) {
      this.dropOnHeader(contentItem);
      return;
    }

    if (this._dropSegment === StackSegment.Body) {
      this.dropOnBody(contentItem);
      return;
    }

    this.dropOnEdge(contentItem);
  }

  private dropOnHeader(contentItem: ContentItem): void {
    this.resetHeaderDropZone();
    if (this._dropIndex === undefined) {
      throw new UnexpectedUndefinedError('SODDI68990');
    }
    if (contentItem instanceof ComponentItem) {
      this.addChild(contentItem, this._dropIndex);
    } else {
      const components = this.extractComponentItems(contentItem);
      for (let i = 0; i < components.length; i++) {
        this.detachExtractedComponentItem(components[i]);
        this.addChild(components[i], this._dropIndex + i);
      }
      this.removeEmptiedExtractedContainer(contentItem);
    }
  }

  private dropOnBody(contentItem: ContentItem): void {
    if (contentItem instanceof ComponentItem) {
      this.addChild(contentItem, 0, false, true);
    } else {
      const components = this.extractComponentItems(contentItem);
      for (let i = 0; i < components.length; i++) {
        this.detachExtractedComponentItem(components[i]);
        this.addChild(components[i], i, false, true);
      }
      this.removeEmptiedExtractedContainer(contentItem);
    }
  }

  private dropOnEdge(contentItem: ContentItem): void {
    /*
     * The item was dropped on the top-, left-, bottom- or right- part of the content. Let's
     * aggregate some conditions to make the if statements later on more readable
     */
    const isVertical =
      this._dropSegment === StackSegment.Top ||
      this._dropSegment === StackSegment.Bottom;
    const isHorizontal =
      this._dropSegment === StackSegment.Left ||
      this._dropSegment === StackSegment.Right;
    const insertBefore =
      this._dropSegment === StackSegment.Top ||
      this._dropSegment === StackSegment.Left;
    const hasCorrectParent =
      (isVertical && this.stackParent.isColumn) ||
      (isHorizontal && this.stackParent.isRow);

    /*
     * The content item can be either a component or a stack. If it is a component, wrap it into a stack
     */
    if (contentItem.isComponent) {
      const itemConfig = createResolvedStackItemConfigDefault();
      itemConfig.header = this.createHeaderConfig();
      const stack = this.layoutManager.createAndInitContentItem(
        itemConfig,
        this,
      );
      stack.addChild(contentItem);
      contentItem = stack;
    }

    /*
     * If the item is dropped on top or bottom of a column or left and right of a row, it's already
     * layd out in the correct way. Just add it as a child
     */
    if (hasCorrectParent) {
      const index = this.stackParent.contentItems.indexOf(this);
      this.stackParent.addChild(
        contentItem,
        insertBefore ? index : index + 1,
        true,
      );
      this.size *= 0.5;
      contentItem.size = this.size;
      contentItem.sizeUnit = this.sizeUnit;
      this.stackParent.updateSize(false);
      /*
       * This handles items that are dropped on top or bottom of a row or left / right of a column. We need
       * to create the appropriate contentItem for them to live in
       */
    } else {
      const type = isVertical ? ItemType.column : ItemType.row;
      const itemConfig = createResolvedItemConfigDefault(
        type,
      ) as ResolvedItemConfig;
      const rowOrColumn = this.layoutManager.createContentItem(
        itemConfig,
        this,
      );
      this.stackParent.replaceChild(this, rowOrColumn);

      rowOrColumn.addChild(contentItem, insertBefore ? 0 : undefined, true);
      rowOrColumn.addChild(this, insertBefore ? undefined : 0, true);

      this.size = 50;
      contentItem.size = 50;
      contentItem.sizeUnit = SizeUnit.Percent;
      rowOrColumn.updateSize(false);
    }
  }

  /** @internal */
  private extractComponentItems(item: ContentItem): ComponentItem[] {
    if (item instanceof ComponentItem) {
      return [item];
    }
    const components: ComponentItem[] = [];
    for (const child of item.contentItems.slice()) {
      components.push(...this.extractComponentItems(child));
    }
    return components;
  }

  /** @internal */
  private detachExtractedComponentItem(component: ComponentItem): void {
    const parent = component.parent;
    if (parent !== null && parent !== this) {
      parent.removeChild(component, true);
    }
  }

  /** @internal */
  private removeEmptiedExtractedContainer(item: ContentItem): void {
    const parent = item.parent;
    if (
      parent !== null &&
      item.contentItems.length === 0 &&
      parent.contentItems.includes(item)
    ) {
      parent.removeChild(item, false);
    }
  }

  /**
   * If the user hovers above the header part of the stack, indicate drop positions for tabs.
   * otherwise indicate which segment of the body the dragged item would be dropped on
   *
   * @param x - Absolute Screen X
   * @param y - Absolute Screen Y
   * @internal
   */
  override highlightDropZone(x: number, y: number): void {
    for (const key in this._contentAreaDimensions) {
      const segment = key as StackSegment;
      const area = this._contentAreaDimensions[segment].hoverArea;

      if (area.x1 < x && area.x2 > x && area.y1 < y && area.y2 > y) {
        if (segment === StackSegment.Header) {
          this._dropSegment = StackSegment.Header;
          this.highlightHeaderDropZone(this._header.leftRightSided ? y : x);
        } else {
          this.resetHeaderDropZone();
          this.highlightBodyDropZone(segment);
        }

        return;
      }
    }
  }

  /** @internal */
  getArea(): ContentItemArea | null {
    if (this.element.style.display === 'none') {
      return null;
    }

    const headerArea = super.getElementArea(this._header.element);
    const contentArea = super.getElementArea(this._childElementContainer);
    if (headerArea === null || contentArea === null) {
      throw new UnexpectedNullError('SGAHC13086');
    }
    const contentWidth = contentArea.x2 - contentArea.x1;
    const contentHeight = contentArea.y2 - contentArea.y1;

    this._contentAreaDimensions = {
      header: {
        hoverArea: {
          x1: headerArea.x1,
          y1: headerArea.y1,
          x2: headerArea.x2,
          y2: headerArea.y2,
        },
        highlightArea: {
          x1: headerArea.x1,
          y1: headerArea.y1,
          x2: headerArea.x2,
          y2: headerArea.y2,
        },
      },
    };

    /**
     * Highlight the entire body if the stack is empty
     */
    if (this.contentItems.length === 0) {
      this._contentAreaDimensions.body = {
        hoverArea: {
          x1: contentArea.x1,
          y1: contentArea.y1,
          x2: contentArea.x2,
          y2: contentArea.y2,
        },
        highlightArea: {
          x1: contentArea.x1,
          y1: contentArea.y1,
          x2: contentArea.x2,
          y2: contentArea.y2,
        },
      };

      return super.getElementArea(this.element);
    } else {
      this._contentAreaDimensions.left = {
        hoverArea: {
          x1: contentArea.x1,
          y1: contentArea.y1,
          x2: contentArea.x1 + contentWidth * 0.25,
          y2: contentArea.y2,
        },
        highlightArea: {
          x1: contentArea.x1,
          y1: contentArea.y1,
          x2: contentArea.x1 + contentWidth * 0.5,
          y2: contentArea.y2,
        },
      };

      this._contentAreaDimensions.top = {
        hoverArea: {
          x1: contentArea.x1 + contentWidth * 0.25,
          y1: contentArea.y1,
          x2: contentArea.x1 + contentWidth * 0.75,
          y2: contentArea.y1 + contentHeight * 0.5,
        },
        highlightArea: {
          x1: contentArea.x1,
          y1: contentArea.y1,
          x2: contentArea.x2,
          y2: contentArea.y1 + contentHeight * 0.5,
        },
      };

      this._contentAreaDimensions.right = {
        hoverArea: {
          x1: contentArea.x1 + contentWidth * 0.75,
          y1: contentArea.y1,
          x2: contentArea.x2,
          y2: contentArea.y2,
        },
        highlightArea: {
          x1: contentArea.x1 + contentWidth * 0.5,
          y1: contentArea.y1,
          x2: contentArea.x2,
          y2: contentArea.y2,
        },
      };

      this._contentAreaDimensions.bottom = {
        hoverArea: {
          x1: contentArea.x1 + contentWidth * 0.25,
          y1: contentArea.y1 + contentHeight * 0.5,
          x2: contentArea.x1 + contentWidth * 0.75,
          y2: contentArea.y2,
        },
        highlightArea: {
          x1: contentArea.x1,
          y1: contentArea.y1 + contentHeight * 0.5,
          x2: contentArea.x2,
          y2: contentArea.y2,
        },
      };

      return super.getElementArea(this.element);
    }
  }

  /**
   * Programmatically operate with header position.
   *
   * @param position -
   *
   * @returns previous header position
   * @internal
   */
  positionHeader(position: Side): void {
    if (this._header.side !== position) {
      this._header.setSide(position);
      this._headerSideChanged = true;
      this.setupHeaderPosition();
    }
  }

  /** @internal */
  private getEffectiveHeaderSize(): number {
    let headerSize = this.layoutManager.layoutConfig.dimensions.headerHeight;
    if (this.element.closest('[data-strelit-density]') !== null) {
      const computedHeaderSize = Number.parseFloat(
        getComputedStyle(this._header.element)[
          this._header.leftRightSided ? 'width' : 'height'
        ],
      );
      if (Number.isFinite(computedHeaderSize) && computedHeaderSize >= 0) {
        headerSize = computedHeaderSize;
      }
    }
    return headerSize;
  }

  /** @internal */
  private updateNodeSize(): void {
    if (this.element.style.display !== 'none') {
      const content: WidthAndHeight = getElementWidthAndHeight(this.element);

      if (this._header.show) {
        const dimension = this._header.leftRightSided
          ? WidthOrHeightPropertyName.width
          : WidthOrHeightPropertyName.height;
        content[dimension] = Math.max(
          0,
          content[dimension] - this.getEffectiveHeaderSize(),
        );
      }
      content.width = Math.max(0, content.width);
      content.height = Math.max(0, content.height);
      this._childElementContainer.style.width = numberToPixels(content.width);
      this._childElementContainer.style.height = numberToPixels(content.height);
      for (const contentItem of this.contentItems) {
        contentItem.element.style.width = numberToPixels(content.width);
        contentItem.element.style.height = numberToPixels(content.height);
      }
      this.emit('resize');
      this.emitStateChangedEvent();
    }
  }

  /** @internal */
  private highlightHeaderDropZone(x: number): void {
    const visibleTabsLength = this._header.lastVisibleTabIndex + 1;
    const visibleTabElements = this.getVisibleTabElements(visibleTabsLength);
    const dropTargetIndicator = this.layoutManager.dropTargetIndicator;
    if (dropTargetIndicator === null) {
      throw new UnexpectedNullError('SHHDZDTI97110');
    }
    const area =
      visibleTabsLength === 0
        ? this.getEmptyHeaderDropArea()
        : this.getTabDropArea(x, visibleTabElements);
    if (area !== undefined) {
      dropTargetIndicator.highlightArea(area, 0);
    }
  }

  private getVisibleTabElements(visibleTabsLength: number): HTMLElement[] {
    const childNodes = this._header.tabsContainerElement.childNodes;
    const visibleTabElements: HTMLElement[] = [];
    visibleTabElements.length = visibleTabsLength;
    let tabIndex = 0;
    let tabCount = 0;
    while (tabCount < visibleTabsLength) {
      const tab = childNodes[tabIndex++] as HTMLElement;
      if (tab !== this.layoutManager.tabDropPlaceholder) {
        visibleTabElements[tabCount++] = tab;
      }
    }
    return visibleTabElements;
  }

  private getEmptyHeaderDropArea(): AreaLinkedRect {
    const headerRect = this._header.element.getBoundingClientRect();
    const headerTop = headerRect.top + document.body.scrollTop;
    const headerLeft = headerRect.left + document.body.scrollLeft;
    this._dropIndex = 0;
    return {
      x1: headerLeft,
      x2: headerLeft + 100,
      y1: headerTop + headerRect.height - 20,
      y2: headerTop + headerRect.height,
    };
  }

  private getTabDropArea(
    x: number,
    visibleTabElements: HTMLElement[],
  ): AreaLinkedRect | undefined {
    const visibleTabsLength = visibleTabElements.length;
    let tabIndex = 0;
    // This indicates whether our cursor is exactly over a tab
    let isAboveTab = false;
    let tabTop: number;
    let tabLeft: number;
    let tabWidth: number;
    let tabElement: HTMLElement;
    do {
      tabElement = visibleTabElements[tabIndex] as HTMLElement;
      const tabRect = tabElement.getBoundingClientRect();
      const tabRectTop = tabRect.top + document.body.scrollTop;
      const tabRectLeft = tabRect.left + document.body.scrollLeft;

      if (this._header.leftRightSided) {
        tabLeft = tabRectTop;
        tabTop = tabRectLeft;
        tabWidth = tabRect.height;
      } else {
        tabLeft = tabRectLeft;
        tabTop = tabRectTop;
        tabWidth = tabRect.width;
      }

      if (x >= tabLeft && x < tabLeft + tabWidth) {
        isAboveTab = true;
      } else {
        tabIndex++;
      }
    } while (tabIndex < visibleTabsLength && !isAboveTab);

    // If we're not above any tabs, or to the right of any tab, we are out of the area, so give up
    if (!isAboveTab && x < tabLeft) {
      return undefined;
    }

    const halfX = tabLeft + tabWidth / 2;

    if (x < halfX) {
      this._dropIndex = tabIndex;
      tabElement.insertAdjacentElement(
        'beforebegin',
        this.layoutManager.tabDropPlaceholder,
      );
    } else {
      this._dropIndex = Math.min(tabIndex + 1, visibleTabsLength);
      tabElement.insertAdjacentElement(
        'afterend',
        this.layoutManager.tabDropPlaceholder,
      );
    }

    const tabDropPlaceholderRect =
      this.layoutManager.tabDropPlaceholder.getBoundingClientRect();
    const tabDropPlaceholderRectTop =
      tabDropPlaceholderRect.top + document.body.scrollTop;
    const tabDropPlaceholderRectLeft =
      tabDropPlaceholderRect.left + document.body.scrollLeft;
    const tabDropPlaceholderRectWidth = tabDropPlaceholderRect.width;

    if (this._header.leftRightSided) {
      const placeHolderTop = tabDropPlaceholderRectTop;
      return {
        x1: tabTop,
        x2: tabTop + tabElement.clientHeight,
        y1: placeHolderTop,
        y2: placeHolderTop + tabDropPlaceholderRectWidth,
      };
    } else {
      const placeHolderLeft = tabDropPlaceholderRectLeft;
      return {
        x1: placeHolderLeft,
        x2: placeHolderLeft + tabDropPlaceholderRectWidth,
        y1: tabTop,
        y2: tabTop + tabElement.clientHeight,
      };
    }
  }

  /** @internal */
  private resetHeaderDropZone() {
    this.layoutManager.tabDropPlaceholder.remove();
  }

  /** @internal */
  private setupHeaderPosition() {
    setElementDisplay(this._header.element, this._header.show ? '' : 'none');
    this.element.classList.remove(
      DomConstants.ClassName.Left,
      DomConstants.ClassName.Right,
      DomConstants.ClassName.Bottom,
    );
    switch (this._header.side) {
      case Side.left:
        if (this._header.leftRightSided) {
          this.element.classList.add(DomConstants.ClassName.Left);
        }
        break;
      case Side.right:
        if (this._header.leftRightSided) {
          this.element.classList.add(DomConstants.ClassName.Right);
        }
        break;
      case Side.bottom:
        this.element.classList.add(DomConstants.ClassName.Bottom);
        break;
    }

    //if ([Side.right, Side.bottom].includes(this._header.side)) {
    //    // move the header behind the content.
    //    this.element.appendChild(this._header.element);
    //}
    this.updateSize(false);
  }

  /** @internal */
  private highlightBodyDropZone(segment: StackSegment): void {
    if (this._contentAreaDimensions === undefined) {
      throw new UnexpectedUndefinedError('SHBDZC82265');
    } else {
      const highlightArea = this._contentAreaDimensions[segment].highlightArea;
      const dropTargetIndicator = this.layoutManager.dropTargetIndicator;
      if (dropTargetIndicator === null) {
        throw new UnexpectedNullError('SHBDZD96110');
      } else {
        dropTargetIndicator.highlightArea(highlightArea, 1);
        this._dropSegment = segment;
      }
    }
  }

  /** @internal */
  private handleResize() {
    this._header.updateTabSizes();
  }

  /** @internal */
  private handleMaximised() {
    this._header.processMaximised();
  }

  /** @internal */
  private handleMinimised() {
    this._header.processMinimised();
  }

  /** @internal */
  private handlePopoutEvent() {
    this.popout();
  }

  /** @internal */
  private handleHeaderCloseEvent(): void {
    if (this.isReturnableSoleSubwindowStack()) {
      this.layoutManager.emit('popIn');
    } else {
      this.remove();
    }
  }

  private isReturnableSoleSubwindowStack(): boolean {
    if (
      !this.layoutManager.isSubWindow ||
      !this.layoutManager.hasEventListener('popIn')
    ) {
      return false;
    }
    const rootStacks = this.layoutManager.rootItem?.getItemsByType(
      ItemType.stack,
    );
    return rootStacks?.length === 1 && rootStacks[0] === this;
  }

  /** @internal */
  private handleHeaderClickEvent(ev: MouseEvent) {
    const eventName = eventEmitterHeaderClickEventName;
    const bubblingEvent = new ClickBubblingEvent(eventName, this, ev);
    this.emit(eventName, bubblingEvent);
  }

  /** @internal */
  private handleHeaderTouchStartEvent(ev: TouchEvent) {
    const eventName = eventEmitterHeaderTouchStartEventName;
    const bubblingEvent = new TouchStartBubblingEvent(eventName, this, ev);
    this.emit(eventName, bubblingEvent);
  }

  /** @internal */
  private handleHeaderComponentRemoveEvent(item: ComponentItem) {
    if (
      this.contentItems.length === 1 &&
      this.isReturnableSoleSubwindowStack()
    ) {
      this.layoutManager.emit('popIn');
      return;
    }
    this.removeChild(item, false);
  }

  /** @internal */
  private handleHeaderComponentFocusEvent(item: ComponentItem) {
    this.setActiveComponentItem(item, true);
  }

  /** @internal */
  private handleHeaderComponentStartDragEvent(
    x: number,
    y: number,
    dragListener: DragListener,
    componentItem: ComponentItem,
  ) {
    if (this.isMaximised) {
      this.toggleMaximise();
    }
    this.layoutManager.startComponentDrag(
      x,
      y,
      dragListener,
      componentItem,
      this,
    );
  }

  /** @internal */
  private createHeaderConfig() {
    if (!this._headerSideChanged) {
      return createResolvedHeaderedItemConfigHeaderCopy(this._headerConfig);
    } else {
      const show = this._header.show ? this._header.side : false;

      let result = createResolvedHeaderedItemConfigHeaderCopy(
        this._headerConfig,
        show,
      );
      result ??= {
        show,
        popout: undefined,
        dock: undefined,
        maximise: undefined,
        close: undefined,
        minimise: undefined,
        tabDropdown: undefined,
      };
      return result;
    }
  }

  /** @internal */
  private emitStateChangedEvent() {
    this.emitBaseBubblingEvent('stateChanged');
  }
}
