import { type ComponentItemConfig } from '../config/config';
import { type ComponentItem } from '../items/component-item';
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

const cloneState = (s: SerializableValue | undefined) =>
  s === undefined ? undefined : (deepCloneValue(s) as SerializableValue);

type HistoryEntry = {
  snapshot: ClosedPanelSnapshot;
  stack?: Stack;
  unbind?: () => void;
};

/** Bounded LIFO history of closed component panels with safe stack-aware undo restoration. @public */
export class ClosedPanelHistory {
  private readonly _maxEntries: number;
  private readonly _entries: HistoryEntry[] = [];
  private _layout: StrelitLayout | undefined;
  private _detachCurrent: (() => void) | undefined;
  private _destroyed = false;
  private _restoring = false;

  /** Returns whether there is at least one closed panel that can be restored. */
  get canUndo(): boolean {
    if (this._layout?.isDestroyed) this._detachCurrent?.();
    return (
      !this._destroyed &&
      !this._restoring &&
      !!this._layout &&
      !this._layout.isDestroyed &&
      this._entries.length > 0
    );
  }

  /** Returns the current number of recorded closed-panel snapshots. */
  get size(): number {
    return this._entries.length;
  }

  constructor(options: ClosedPanelHistoryOptions = {}) {
    const max = options.maxEntries ?? 20;
    if (!Number.isInteger(max) || max <= 0)
      throw new RangeError('Invalid maxEntries');
    this._maxEntries = max;
  }

  /** Attaches the history tracker to a {@link StrelitLayout} instance and returns a detach callback. */
  attach(layout: StrelitLayout): () => void {
    if (this._destroyed) throw new Error('History destroyed');
    if (this._layout?.isDestroyed) this._detachCurrent?.();
    if (layout.isDestroyed) return () => {};
    if (this._layout === layout && this._detachCurrent)
      return this._detachCurrent;
    this._detachCurrent?.();
    this._layout = layout;
    const live = new WeakMap<ComponentItem, SerializableValue | undefined>();
    const captureFailed = new WeakSet<ComponentItem>();
    const cleanups = new Set<() => void>();
    const watch = (item: ComponentItem) => {
      const c = item.container;
      const onRel = () => {
        try {
          const state = c.stateRequestEvent ? c.stateRequestEvent() : c.state;
          live.set(item, cloneState(state));
          captureFailed.delete(item);
        } catch (error) {
          live.delete(item);
          captureFailed.add(item);
          console.error('Failed to capture closed panel state', error);
        }
      };
      const off = () => {
        c.off('beforeComponentRelease', onRel);
        c.off('destroy', off);
        cleanups.delete(off);
      };
      c.on('beforeComponentRelease', onRel);
      c.on('destroy', off);
      cleanups.add(off);
    };
    for (const i of layout.getItemsByType(ItemType.component))
      if (ContentItem.isComponentItem(i)) watch(i);
    const onCreated = (ev: EventEmitterBubblingEvent) => {
      const t = ev.target;
      if (t instanceof ContentItem && ContentItem.isComponentItem(t)) watch(t);
    };
    const onBeforeDestroy = (ev: EventEmitterBubblingEvent) => {
      const t = ev.target;
      if (layout.isDestroyed) return detach();
      if (this._destroyed || !(t instanceof ContentItem)) return;
      if (!ContentItem.isComponentItem(t) || layout.isPopoutSourceTransfer(t))
        return;
      if (captureFailed.delete(t)) return;
      // A replaced root may still have parent pointers while it is disposed.
      let current: ContentItem = t;
      while (current !== layout.rootItem) {
        const parent = current.parent;
        if (!parent?.contentItems.includes(current)) return;
        current = parent;
      }
      const cfg = t.toConfig();
      const p = t.parent;
      const stack = p && ContentItem.isStack(p) ? p : undefined;
      const idx = p ? p.contentItems.indexOf(t) : -1;
      this.push(
        {
          componentType: cfg.componentType,
          title: cfg.title,
          componentState: live.has(t) ? live.get(t) : cfg.componentState,
          stackId: stack?.id.length ? stack.id : undefined,
          index: idx >= 0 ? idx : undefined,
        },
        stack,
      );
      live.delete(t);
    };
    let detached = false;
    const detach = (): void => {
      if (detached) return;
      detached = true;
      layout.off('componentCreated', onCreated);
      layout.off('beforeItemDestroyed', onBeforeDestroy);
      layout.off('destroy', detach);
      for (const fn of Array.from(cleanups)) fn();
      if (this._detachCurrent === detach)
        this._layout = this._detachCurrent = undefined;
    };
    layout.on('componentCreated', onCreated);
    layout.on('beforeItemDestroyed', onBeforeDestroy);
    layout.on('destroy', detach);
    this._detachCurrent = detach;
    return detach;
  }

  /** Records a closed-panel snapshot manually. */
  record(snapshot: ClosedPanelSnapshot): void {
    if (this._destroyed) return;
    const componentState = cloneState(snapshot.componentState);
    this.push({ ...snapshot, componentState });
  }

  /** Restores the most recently closed panel into its original stack or a fallback stack/root. */
  undo(): boolean {
    if (this._layout?.isDestroyed) this._detachCurrent?.();
    if (this._destroyed || this._restoring || !this._layout) return false;
    const entry = this._entries[this._entries.length - 1];
    if (!entry) return false;
    const { snapshot: s, stack } = entry;
    const cfg: ComponentItemConfig = {
      type: ItemType.component,
      componentType: s.componentType,
      title: s.title,
      componentState: cloneState(s.componentState),
    };
    const target = this.resolveStack(this._layout, s, stack);
    const len = target?.contentItems.length ?? 0;
    const idx =
      s.index === undefined ? undefined : Math.max(0, Math.min(s.index, len));
    this._restoring = true;
    try {
      if (target) target.addItem(cfg, idx);
      else this._layout.addItem(cfg);
      const restoredIndex = this._entries.indexOf(entry);
      if (restoredIndex !== -1) {
        this._entries.splice(restoredIndex, 1);
        entry.unbind?.();
      }
      return true;
    } finally {
      this._restoring = false;
    }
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
    this.clear();
  }

  private push(snapshot: ClosedPanelSnapshot, stack?: Stack): void {
    const entry: HistoryEntry = { snapshot, stack };
    if (stack) {
      const onDestroy = () => (entry.stack = entry.unbind = undefined);
      stack.on('destroy', onDestroy);
      entry.unbind = () => stack.off('destroy', onDestroy);
    }
    this._entries.push(entry);
    while (this._entries.length > this._maxEntries)
      this._entries.shift()?.unbind?.();
  }

  private resolveStack(l: StrelitLayout, s: ClosedPanelSnapshot, orig?: Stack) {
    const ok = (x?: ContentItem): x is Stack =>
      !!x &&
      ContentItem.isStack(x) &&
      x.layoutManager === l &&
      !!x.parent?.contentItems.includes(x);
    if (ok(orig)) return orig;
    const ids = ([] as readonly string[]).concat(s.stackId ?? []);
    const fc = l.focusedComponentItem?.parentItem;
    return (
      ids.flatMap((id) => l.getItemsById(id)).find(ok) ??
      (ok(fc) ? fc : l.getItemsByType(ItemType.stack).find(ok))
    );
  }
}
