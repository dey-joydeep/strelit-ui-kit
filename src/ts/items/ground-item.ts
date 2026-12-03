import {
  type ComponentItemConfig,
  type RowOrColumnItemConfig,
  type StackItemConfig,
  isComponentItemConfig,
  resolveItemConfigWithComponentReorderEnabledDefault,
} from '../config/config';
import {
  type ResolvedComponentItemConfig,
  createResolvedHeaderedItemConfigHeaderCopy,
  type ResolvedItemConfig,
  type ResolvedRootItemConfig,
  createResolvedGroundItemConfig,
  createResolvedItemConfigDefault,
  createResolvedRowOrColumnItemConfigDefault,
  createResolvedStackItemConfigDefault,
  isResolvedRootItemConfig,
} from '../config/resolved-config';
import { AssertError, UnexpectedNullError } from '../errors/internal-error';
import { LayoutManager } from '../layout-manager';
import { DomConstants } from '../utils/dom-constants';
import { reportSecondaryCleanupError } from '../utils/error-reporting';
import {
  AreaLinkedRect,
  ItemType,
  SizeUnit,
  WidthAndHeight,
} from '../utils/types';
import {
  getElementWidthAndHeight,
  setElementHeight,
  setElementWidth,
} from '../utils/utils';
import { ComponentItem } from './component-item';
import { ComponentParentableItem } from './component-parentable-item';
import { ContentItem, type ContentItemArea } from './content-item';
import { RowOrColumn } from './row-or-column';

export interface GroundItemArea extends ContentItemArea {
  side: keyof typeof GroundItemAreaSide;
}

export const enum GroundItemAreaSide {
  y2,
  x2,
  y1,
  x1,
}

export type GroundItemAreaSides = {
  [side in keyof typeof GroundItemAreaSide]: keyof typeof GroundItemAreaSide;
};

export const groundItemAreaOppositeSides: GroundItemAreaSides = {
  y2: 'y1',
  x2: 'x1',
  y1: 'y2',
  x1: 'x2',
};

export function createGroundItemElement(document: Document): HTMLDivElement {
  const element = document.createElement('div');
  element.classList.add(
    DomConstants.ClassName.LayoutRoot,
    DomConstants.ClassName.Item,
    DomConstants.ClassName.Root,
  );
  return element;
}

/**
 * GroundItem is the ContentItem whose one child is the root ContentItem (Root is planted in Ground).
 * (Previously it was called root however this was incorrect as its child is the root item)
 * There is only one instance of GroundItem and it is automatically created by the Layout Manager
 * @internal
 */
export class GroundItem extends ComponentParentableItem {
  private readonly _childElementContainer: HTMLElement;
  private readonly _containerElement: HTMLElement;

  constructor(
    layoutManager: LayoutManager,
    rootItemConfig: ResolvedRootItemConfig | undefined,
    containerElement: HTMLElement,
  ) {
    super(
      layoutManager,
      createResolvedGroundItemConfig(rootItemConfig),
      null,
      createGroundItemElement(document),
    );

    this.isGround = true;
    this._childElementContainer = this.element;
    this._containerElement = containerElement;

    // insert before any pre-existing content elements
    let before = null;
    while (true) {
      const prev: ChildNode | null = before
        ? before.previousSibling
        : this._containerElement.lastChild;
      if (
        prev instanceof Element &&
        prev.classList.contains(DomConstants.ClassName.Content)
      ) {
        before = prev;
      } else {
        break;
      }
    }
    this._containerElement.insertBefore(this.element, before);
  }

  override init(): void {
    if (this.isInitialised) return;

    this.updateNodeSize();

    for (const contentItem of this.contentItems) {
      this._childElementContainer.appendChild(contentItem.element);
    }

    super.init();

    this.initContentItems();
  }

  /**
   * Loads a new Layout
   * Internal only. To load a new layout with API, use {@link LayoutManager.loadLayout}
   */
  loadRoot(
    rootItemConfig: ResolvedRootItemConfig | undefined,
    postProcess?: () => void,
  ): void {
    const rootContentItem =
      rootItemConfig === undefined
        ? undefined
        : this.layoutManager.createAndInitContentItem(rootItemConfig, this);
    this.replaceRoot(rootContentItem, postProcess);
  }

  private replaceRoot(
    rootContentItem: ContentItem | undefined,
    postProcess?: () => void,
  ): void {
    const previousRoot = this.contentItems[0];
    if (previousRoot !== undefined) {
      super.removeChild(previousRoot, true);
    }
    try {
      if (rootContentItem !== undefined) {
        this.addChild(rootContentItem, 0);
      }
      postProcess?.();
    } catch (error) {
      this.rollbackRootReplacement(rootContentItem, previousRoot);
      throw error;
    }
    try {
      previousRoot?.destroy();
    } catch (error) {
      // The replacement is committed. Surface cleanup failure without making
      // callers roll configuration back around a root that is already live.
      try {
        if (typeof globalThis.reportError === 'function') {
          globalThis.reportError(error);
        } else {
          console.error('Failed to release the previous layout root', error);
        }
      } catch {
        // A failing host diagnostic hook must not corrupt the committed root.
      }
    }
  }

  private rollbackRootReplacement(
    rootContentItem: ContentItem | undefined,
    previousRoot: ContentItem | undefined,
  ): void {
    if (
      rootContentItem !== undefined &&
      this.contentItems.includes(rootContentItem)
    ) {
      super.removeChild(rootContentItem, true);
    }
    if (previousRoot !== undefined) {
      // Restore structure without re-entering the failure-prone sizing path.
      super.addChild(previousRoot, 0, true);
    }
    try {
      rootContentItem?.destroy();
    } catch {
      // Preserve the transaction failure after restoring the live root.
    }
  }

  clearRoot(): void {
    // Remove existing root if it exists
    const contentItems = this.contentItems;
    switch (contentItems.length) {
      case 0: {
        return;
      }
      case 1: {
        const existingRootContentItem = contentItems[0];
        existingRootContentItem.remove();
        return;
      }
      default: {
        throw new AssertError('GILR07721');
      }
    }
  }

  /**
   * Adds a ContentItem child to root ContentItem.
   * Internal only. To add via the public API, use {@link LayoutManager.addItem}
   * @returns -1 if added as root otherwise index in root ContentItem's content
   */
  addItem(
    itemConfig: RowOrColumnItemConfig | StackItemConfig | ComponentItemConfig,
    index?: number,
  ): number {
    this.layoutManager.checkMinimiseMaximisedStack();

    const resolvedItemConfig =
      resolveItemConfigWithComponentReorderEnabledDefault(
        itemConfig,
        this.layoutManager.layoutConfig.settings.reorderEnabled,
      );
    if (this.contentItems.length === 0) {
      const contentItem = this.layoutManager.createAndInitContentItem(
        resolvedItemConfig,
        this,
      );
      this.addChild(contentItem, index);
      return -1;
    }
    const parent = this.contentItems[0];
    if (
      (parent.isComponent || parent.isStack) &&
      !isComponentItemConfig(itemConfig)
    ) {
      return this.addStructuralItemBesideIncompatibleRoot(
        parent,
        resolvedItemConfig,
        index,
      );
    } else if (parent.isComponent) {
      throw new Error('Cannot add item as child to ComponentItem');
    } else {
      const contentItem = this.layoutManager.createAndInitContentItem(
        resolvedItemConfig,
        parent,
      );
      return parent.addChild(contentItem, index);
    }
  }

  /** @internal Restores a detached root without invoking sizing or state propagation. */
  restoreRootWithoutResize(rootItem: ContentItem): void {
    if (this.contentItems.length !== 0) {
      throw new AssertError('GIRR99241');
    }
    this._childElementContainer.appendChild(rootItem.element);
    super.addChild(rootItem, 0, true);
  }

  /** Wraps a root that cannot directly own structural children. */
  private addStructuralItemBesideIncompatibleRoot(
    existingRoot: ContentItem,
    itemConfig: ResolvedItemConfig,
    index: number | undefined,
  ): number {
    index ??= 1;
    if (index !== 0 && index !== 1) {
      throw new RangeError('Structural root insertion index must be 0 or 1');
    }
    const wrapper = this.layoutManager.createAndInitContentItem(
      createResolvedRowOrColumnItemConfigDefault(ItemType.row),
      this,
    );
    let newItem: ContentItem;
    try {
      newItem = this.layoutManager.createAndInitContentItem(
        itemConfig,
        wrapper,
      );
      wrapper.addChild(newItem, 0, true);
    } catch (error) {
      try {
        wrapper.destroy();
      } catch {
        // Preserve the item-construction error.
      }
      throw error;
    }

    try {
      super.removeChild(existingRoot, true);
      this.addChild(wrapper, 0);
      wrapper.addChild(existingRoot, index === 0 ? 1 : 0, true);
      wrapper.updateSize(false);
      return index;
    } catch (error) {
      this.rollbackStructuralRootInsertion(existingRoot, wrapper, error);
    }
  }

  private rollbackStructuralRootInsertion(
    existingRoot: ContentItem,
    wrapper: ContentItem,
    error: unknown,
  ): never {
    const rollbackErrors: unknown[] = [];
    if (wrapper.contentItems.includes(existingRoot)) {
      try {
        wrapper.removeChild(existingRoot, true);
      } catch (rollbackError) {
        rollbackErrors.push(rollbackError);
      }
    }
    if (this.contentItems.includes(wrapper)) {
      try {
        super.removeChild(wrapper, true);
      } catch (rollbackError) {
        rollbackErrors.push(rollbackError);
      }
    }
    this.restoreStructuralRootAndDestroyWrapper(
      existingRoot,
      wrapper,
      rollbackErrors,
    );
    if (rollbackErrors.length > 0) {
      throw Object.assign(
        new Error(
          'Structural root insertion failed and rollback was incomplete',
        ),
        { errors: [error, ...rollbackErrors] },
      );
    }
    throw error;
  }

  private restoreStructuralRootAndDestroyWrapper(
    existingRoot: ContentItem,
    wrapper: ContentItem,
    rollbackErrors: unknown[],
  ): void {
    if (
      !this.contentItems.includes(existingRoot) &&
      !wrapper.contentItems.includes(existingRoot)
    ) {
      try {
        this.restoreRootWithoutResize(existingRoot);
      } catch (rollbackError) {
        rollbackErrors.push(rollbackError);
      }
    }
    if (
      !this.contentItems.includes(wrapper) &&
      !wrapper.contentItems.includes(existingRoot)
    ) {
      try {
        wrapper.destroy();
      } catch (rollbackError) {
        rollbackErrors.push(rollbackError);
      }
    }
  }

  loadComponentAsRoot(itemConfig: ComponentItemConfig): void {
    const resolvedItemConfig =
      resolveItemConfigWithComponentReorderEnabledDefault(
        itemConfig,
        this.layoutManager.layoutConfig.settings.reorderEnabled,
      ) as ResolvedComponentItemConfig;

    if (resolvedItemConfig.maximised) {
      throw new Error('Root Component cannot be maximised');
    } else {
      const rootContentItem = new ComponentItem(
        this.layoutManager,
        resolvedItemConfig,
        this,
      );
      try {
        rootContentItem.init();
      } catch (error) {
        try {
          rootContentItem.destroy();
        } catch (cleanupError) {
          reportSecondaryCleanupError(
            'root-component initialization',
            cleanupError,
          );
        }
        throw error;
      }
      this.replaceRoot(rootContentItem);
    }
  }

  /**
   * Adds a Root ContentItem.
   * Internal only. To replace the root content item with API, use {@link LayoutManager.loadLayout}
   */
  override addChild(contentItem: ContentItem, index?: number): number {
    if (this.contentItems.length > 0) {
      throw new Error('Ground node can only have a single child');
    } else {
      // contentItem = this.layoutManager._$normalizeContentItem(contentItem, this);
      this._childElementContainer.appendChild(contentItem.element);
      index = super.addChild(contentItem, index);

      this.updateSize(false);
      this.emitBaseBubblingEvent('stateChanged');

      return index;
    }
  }

  /** @internal */
  override calculateConfigContent(): ResolvedRootItemConfig[] {
    const contentItems = this.contentItems;
    const count = contentItems.length;
    const result: ResolvedRootItemConfig[] = [];
    result.length = count;
    for (let i = 0; i < count; i++) {
      const item = contentItems[i];
      const itemConfig = item.toConfig();
      if (isResolvedRootItemConfig(itemConfig)) {
        // GroundItem is not serialized itself, so preserve markers attached to
        // it on the root snapshot that will be persisted instead.
        const popInParentIds =
          this.popInParentIds.length === 0
            ? itemConfig.popInParentIds
            : [...this.popInParentIds, ...(itemConfig.popInParentIds ?? [])];
        result[i] =
          popInParentIds === undefined
            ? itemConfig
            : { ...itemConfig, popInParentIds };
      } else {
        throw new AssertError('RCCC66832');
      }
    }
    return result;
  }

  /** @internal */
  setSize(width: number, height: number): void {
    if (width === undefined || height === undefined) {
      this.updateSize(false);
    } else {
      this.layoutManager.beginVirtualSizedContainerAdding();
      try {
        setElementWidth(this.element, width);
        setElementHeight(this.element, height);

        // GroundItem can be empty
        if (this.contentItems.length > 0) {
          setElementWidth(this.contentItems[0].element, width);
          setElementHeight(this.contentItems[0].element, height);
        }

        this.updateContentItemsSize(false);
        this.syncMaximisedStackSize(width, height, false);
      } finally {
        this.layoutManager.endVirtualSizedContainerAdding();
      }
    }
  }

  /**
   * Adds a Root ContentItem.
   * Internal only. To replace the root content item with API, use {@link LayoutManager.updateRootSize}
   */
  override updateSize(force: boolean): void {
    this.layoutManager.beginVirtualSizedContainerAdding();
    try {
      const { width, height } = this.updateNodeSize();
      this.updateContentItemsSize(force);
      this.syncMaximisedStackSize(width, height, force);
    } finally {
      this.layoutManager.endVirtualSizedContainerAdding();
    }
  }

  createSideAreas(): GroundItemArea[] {
    const areaSize = 50;

    const oppositeSides = groundItemAreaOppositeSides;
    const result: GroundItemArea[] = [];
    result.length = Object.keys(oppositeSides).length;
    let idx = 0;

    for (const key in oppositeSides) {
      const side = key as keyof GroundItemAreaSides;
      const area = this.getElementArea() as GroundItemArea;
      if (area === null) {
        throw new UnexpectedNullError('RCSA77553');
      } else {
        area.side = side;
        if (oppositeSides[side][1] === '2')
          area[side] = area[oppositeSides[side]] - areaSize;
        else area[side] = area[oppositeSides[side]] + areaSize;
        area.surface = (area.x2 - area.x1) * (area.y2 - area.y1);
        result[idx++] = area;
      }
    }

    return result;
  }

  override highlightDropZone(x: number, y: number, area: AreaLinkedRect): void {
    this.layoutManager.tabDropPlaceholder.remove();
    super.highlightDropZone(x, y, area);
  }

  override onDrop(contentItem: ContentItem, area: GroundItemArea): void {
    contentItem = this.wrapDroppedComponent(contentItem);

    if (this.contentItems.length === 0) {
      this.addChild(contentItem);
      return;
    }

    const type = area.side.startsWith('x') ? ItemType.row : ItemType.column;
    const insertBefore = area.side[1] == '2';
    const rootItem = this.contentItems[0];
    if (!(rootItem instanceof RowOrColumn) || rootItem.type !== type) {
      this.insertIntoNewRowOrColumn(rootItem, contentItem, type, insertBefore);
    } else {
      this.insertIntoExistingRowOrColumn(rootItem, contentItem, insertBefore);
    }
  }

  private wrapDroppedComponent(contentItem: ContentItem): ContentItem {
    if (contentItem.isComponent) {
      const itemConfig = createResolvedStackItemConfigDefault();
      // since ResolvedItemConfig.contentItems not set up, we need to add header from Component
      const component = contentItem as ComponentItem;
      itemConfig.header = createResolvedHeaderedItemConfigHeaderCopy(
        component.headerConfig,
      );
      const stack = this.layoutManager.createAndInitContentItem(
        itemConfig,
        this,
      );
      stack.addChild(contentItem);
      contentItem = stack;
    }
    return contentItem;
  }

  private insertIntoNewRowOrColumn(
    rootItem: ContentItem,
    contentItem: ContentItem,
    type: ItemType,
    insertBefore: boolean,
  ): void {
    const itemConfig = createResolvedItemConfigDefault(type);
    const rowOrColumn = this.layoutManager.createContentItem(itemConfig, this);
    this.replaceChild(rootItem, rowOrColumn);
    rowOrColumn.addChild(contentItem, insertBefore ? 0 : undefined, true);
    rowOrColumn.addChild(rootItem, insertBefore ? undefined : 0, true);
    rootItem.size = 50;
    contentItem.size = 50;
    contentItem.sizeUnit = SizeUnit.Percent;
    rowOrColumn.updateSize(false);
  }

  private insertIntoExistingRowOrColumn(
    rootItem: RowOrColumn,
    contentItem: ContentItem,
    insertBefore: boolean,
  ): void {
    if (rootItem.contentItems.length === 0) {
      rootItem.addChild(contentItem, undefined, true);
      contentItem.size = 100;
      contentItem.sizeUnit = SizeUnit.Percent;
      rootItem.updateSize(false);
      return;
    }
    const sibling =
      rootItem.contentItems[
        insertBefore ? 0 : rootItem.contentItems.length - 1
      ];
    rootItem.addChild(contentItem, insertBefore ? 0 : undefined, true);
    sibling.size *= 0.5;
    contentItem.size = sibling.size;
    contentItem.sizeUnit = SizeUnit.Percent;
    rootItem.updateSize(false);
  }

  // No ContentItem can dock with groundItem.  However Stack can have a GroundItem parent and Stack requires that
  // its parent implement dock() function.  Accordingly this function is implemented but throws an exception as it should
  // never be called
  dock(): void {
    throw new AssertError('GID87731');
  }

  // No ContentItem can dock with groundItem.  However Stack can have a GroundItem parent and Stack requires that
  // its parent implement validateDocking() function.  Accordingly this function is implemented but throws an exception as it should
  // never be called
  validateDocking(): void {
    throw new AssertError('GIVD87732');
  }

  getAllContentItems(): ContentItem[] {
    const result: ContentItem[] = [this];
    this.deepGetAllContentItems(this.contentItems, result);
    return result;
  }

  getConfigMaximisedItems(): ContentItem[] {
    const result: ContentItem[] = [];
    this.deepFilterContentItems(this.contentItems, result, (item) => {
      if (ContentItem.isStack(item) && item.initialWantMaximise) {
        return true;
      } else if (
        ContentItem.isComponentItem(item) &&
        item.initialWantMaximise
      ) {
        return true;
      } else {
        return false;
      }
    });

    return result;
  }

  getItemsByPopInParentId(popInParentId: string): ContentItem[] {
    const result: ContentItem[] = [];
    this.deepFilterContentItems(this.contentItems, result, (item) =>
      item.popInParentIds.includes(popInParentId),
    );
    return result;
  }

  toConfig(): ResolvedItemConfig {
    throw new Error('Cannot generate GroundItem config');
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  setActiveComponentItem(
    item: ComponentItem,
    _focus: boolean,
    suppressFocusEvent: boolean,
  ): void {
    this.layoutManager.setFocusedComponentItem(item, suppressFocusEvent);
  }

  private syncMaximisedStackSize(
    width: number,
    height: number,
    force: boolean,
  ): void {
    const maximisedStack = this.layoutManager.maximisedStack;
    if (
      maximisedStack !== undefined &&
      maximisedStack !== this.contentItems[0]
    ) {
      setElementWidth(maximisedStack.element, width);
      setElementHeight(maximisedStack.element, height);
      maximisedStack.updateSize(force);
    }
  }

  private updateNodeSize(): WidthAndHeight {
    const size = getElementWidthAndHeight(this._containerElement);

    setElementWidth(this.element, size.width);
    setElementHeight(this.element, size.height);

    /*
     * GroundItem can be empty
     */
    if (this.contentItems.length > 0) {
      setElementWidth(this.contentItems[0].element, size.width);
      setElementHeight(this.contentItems[0].element, size.height);
    }

    return size;
  }

  private deepGetAllContentItems(
    content: readonly ContentItem[],
    result: ContentItem[],
  ): void {
    for (const contentItem of content) {
      result.push(contentItem);
      this.deepGetAllContentItems(contentItem.contentItems, result);
    }
  }

  private deepFilterContentItems(
    content: readonly ContentItem[],
    result: ContentItem[],
    checkAcceptFtn: (this: void, item: ContentItem) => boolean,
  ): void {
    for (const contentItem of content) {
      if (checkAcceptFtn(contentItem)) {
        result.push(contentItem);
      }
      this.deepFilterContentItems(
        contentItem.contentItems,
        result,
        checkAcceptFtn,
      );
    }
  }
}
