import { type ComponentItemConfig } from '../config/config';
import { ContentItem } from '../items/content-item';
import { type Stack } from '../items/stack';
import { type StrelitLayout } from '../strelit-layout';
import { type EventEmitterBubblingEvent } from '../utils/event-emitter';
import {
  type ComponentType,
  ItemType,
  type SerializableValue,
} from '../utils/types';
import { deepCloneValue } from '../utils/utils';

/** Serializable snapshot of a closed component panel. @public */
export interface ClosedPanelSnapshot {
  /** Component type of the closed panel. */
  readonly componentType: ComponentType;
  /** Panel title at the time of closure. */
  readonly title: string;
  /** Serializable component state, if any. */
  readonly componentState?: SerializableValue;
  /** Optional parent stack id(s) hint for restoration. */
  readonly stackId?: string | readonly string[];
  /** Optional tab index within the parent stack. */
  readonly index?: number;
}

/** Configuration options for {@link ClosedPanelHistory}. @public */
export interface ClosedPanelHistoryOptions {
  /** Maximum number of closed-panel snapshots to retain (default: 20). */
  readonly maxEntries?: number;
}

interface StoredEntry {
  readonly snapshot: ClosedPanelSnapshot;
  stack: Stack | undefined;
  unbind?: () => void;
}

/** Bounded LIFO history of closed component panels with safe stack-aware undo restoration. @public */
export class ClosedPanelHistory {
  private readonly _maxEntries: number;
  private readonly _entries: StoredEntry[] = [];
  private _layout: StrelitLayout | undefined;
  private _detachCurrent: (() => void) | undefined;
  private _destroyed = false;

  /** Returns whether there is at least one closed panel that can be restored. */
  get canUndo(): boolean {
    return !this._destroyed && this._entries.length > 0;
  }

  /** Returns the current number of recorded closed-panel snapshots. */
  get size(): number {
    return this._entries.length;
  }

  constructor(options: ClosedPanelHistoryOptions = {}) {
    const max = options.maxEntries ?? 20;
    if (!Number.isFinite(max) || !Number.isInteger(max) || max <= 0) {
      throw new RangeError(
        `ClosedPanelHistory maxEntries must be a positive integer, received ${String(max)}`,
      );
    }
    this._maxEntries = max;
  }

  /** Attaches the history tracker to a {@link StrelitLayout} instance and returns a detach callback. */
  attach(layout: StrelitLayout): () => void {
    if (this._destroyed)
      throw new Error('ClosedPanelHistory has been destroyed');
    if (this._layout === layout && this._detachCurrent)
      return this._detachCurrent;
    this._detachCurrent?.();
    this._layout = layout;

    const onBeforeDestroy = (ev: EventEmitterBubblingEvent): void => {
      if (this._destroyed || layout.isDestroyed) return;
      const t = ev.target;
      if (!(t instanceof ContentItem) || !ContentItem.isComponentItem(t))
        return;
      const cfg = t.toConfig();
      const stack =
        t.parent && ContentItem.isStack(t.parent) ? t.parent : undefined;
      const idx = t.parent ? t.parent.contentItems.indexOf(t) : -1;
      this.push(
        {
          componentType: cfg.componentType,
          title: cfg.title,
          componentState: cfg.componentState,
          stackId: stack && stack.id.length > 0 ? stack.id : undefined,
          index: idx >= 0 ? idx : undefined,
        },
        stack,
      );
    };

    const detach = (): void => {
      layout.off('beforeItemDestroyed', onBeforeDestroy);
      layout.off('destroy', detach);
      if (this._layout === layout) {
        this._layout = undefined;
        this._detachCurrent = undefined;
      }
    };
    layout.on('beforeItemDestroyed', onBeforeDestroy);
    layout.on('destroy', detach);
    this._detachCurrent = detach;
    return detach;
  }

  /** Records a closed-panel snapshot manually. */
  record(snapshot: ClosedPanelSnapshot): void {
    if (this._destroyed) return;
    const s = snapshot.componentState;
    this.push(
      {
        ...snapshot,
        componentState:
          s === undefined
            ? undefined
            : (deepCloneValue(s) as SerializableValue),
      },
      undefined,
    );
  }

  /** Restores the most recently closed panel into its original stack or a fallback stack/root. */
  undo(): boolean {
    if (this._destroyed || !this._layout || this._layout.isDestroyed)
      return false;
    const entry = this._entries.pop();
    if (!entry) return false;
    const { snapshot: s, stack, unbind } = entry;
    unbind?.();
    const cfg: ComponentItemConfig = {
      type: ItemType.component,
      componentType: s.componentType,
      title: s.title,
      componentState:
        s.componentState === undefined
          ? undefined
          : (deepCloneValue(s.componentState) as SerializableValue),
    };
    const target = this.resolveStack(this._layout, s, stack);
    if (target) {
      target.addItem(
        cfg,
        s.index === undefined
          ? undefined
          : Math.max(0, Math.min(s.index, target.contentItems.length)),
      );
    } else if (this._layout.rootItem === undefined) {
      this._layout.loadLayout({
        root: { type: ItemType.stack, content: [cfg] },
      });
    } else {
      this._layout.addItem(cfg);
    }
    return true;
  }

  /** Clears all recorded snapshots. */
  clear(): void {
    for (const e of this._entries) e.unbind?.();
    this._entries.length = 0;
  }

  /** Detaches from the current layout, clears history, and prevents further use. */
  destroy(): void {
    if (this._destroyed) return;
    this._destroyed = true;
    this._detachCurrent?.();
    this._detachCurrent = undefined;
    this._layout = undefined;
    this.clear();
  }

  private push(snapshot: ClosedPanelSnapshot, stack: Stack | undefined): void {
    const entry: StoredEntry = { snapshot, stack };
    if (stack) {
      const onDestroy = (): void => {
        entry.stack = undefined;
        entry.unbind = undefined;
      };
      stack.on('destroy', onDestroy);
      entry.unbind = () => stack.off('destroy', onDestroy);
    }
    this._entries.push(entry);
    while (this._entries.length > this._maxEntries)
      this._entries.shift()?.unbind?.();
  }

  private resolveStack(
    layout: StrelitLayout,
    snapshot: ClosedPanelSnapshot,
    original: Stack | undefined,
  ): Stack | undefined {
    const usable = (s: ContentItem | undefined): s is Stack =>
      s !== undefined &&
      ContentItem.isStack(s) &&
      s.layoutManager === layout &&
      s.parent !== null &&
      s.parent.contentItems.includes(s);
    if (usable(original)) return original;
    const ids =
      snapshot.stackId === undefined
        ? []
        : Array.isArray(snapshot.stackId)
          ? snapshot.stackId
          : [snapshot.stackId];
    for (const id of ids)
      for (const m of layout.getItemsById(id)) if (usable(m)) return m;
    if (usable(layout.focusedComponentItem?.parentItem))
      return layout.focusedComponentItem.parentItem;
    return layout.getItemsByType(ItemType.stack).find(usable);
  }
}
