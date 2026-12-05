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

/** Bounded LIFO history of closed component panels with safe stack-aware undo restoration. @public */
export class ClosedPanelHistory {
  private readonly _maxEntries: number;
  private readonly _entries: Array<{
    snapshot: ClosedPanelSnapshot;
    stack?: Stack;
    unbind?: () => void;
  }> = [];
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
    if (!Number.isFinite(max) || !Number.isInteger(max) || max <= 0)
      throw new RangeError('Invalid maxEntries');
    this._maxEntries = max;
  }

  /** Attaches the history tracker to a {@link StrelitLayout} instance and returns a detach callback. */
  attach(layout: StrelitLayout): () => void {
    if (this._destroyed) throw new Error('History destroyed');
    if (this._layout === layout && this._detachCurrent)
      return this._detachCurrent;
    this._detachCurrent?.();
    this._layout = layout;

    const live = new WeakMap<ComponentItem, SerializableValue | undefined>();
    const cleanups = new Set<() => void>();
    const watch = (item: ComponentItem): void => {
      const c = item.container;
      const onRel = () =>
        live.set(item, cloneState(c.stateRequestEvent?.() ?? c.state));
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
    const onCreated = (ev: EventEmitterBubblingEvent): void => {
      const t = ev.target;
      if (t instanceof ContentItem && ContentItem.isComponentItem(t)) watch(t);
    };
    const onBeforeDestroy = (ev: EventEmitterBubblingEvent): void => {
      const t = ev.target;
      if (
        this._destroyed ||
        layout.isDestroyed ||
        !(t instanceof ContentItem) ||
        !ContentItem.isComponentItem(t)
      )
        return;
      const cfg = t.toConfig();
      const componentState = live.has(t) ? live.get(t) : cfg.componentState;
      live.delete(t);
      const p = t.parent;
      const stack = p && ContentItem.isStack(p) ? p : undefined;
      const idx = p ? p.contentItems.indexOf(t) : -1;
      const stackId = stack?.id.length ? stack.id : undefined;
      this.push(
        {
          componentType: cfg.componentType,
          title: cfg.title,
          componentState,
          stackId,
          index: idx >= 0 ? idx : undefined,
        },
        stack,
      );
    };
    const detach = (): void => {
      layout.off('componentCreated', onCreated);
      layout.off('beforeItemDestroyed', onBeforeDestroy);
      layout.off('destroy', detach);
      for (const fn of Array.from(cleanups)) fn();
      cleanups.clear();
      this._layout = undefined;
      this._detachCurrent = undefined;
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
    this.push(
      { ...snapshot, componentState: cloneState(snapshot.componentState) },
      undefined,
    );
  }

  /** Restores the most recently closed panel into its original stack or a fallback stack/root. */
  undo(): boolean {
    if (
      this._destroyed ||
      !this._layout ||
      this._layout.isDestroyed ||
      !this._entries.length
    )
      return false;
    const entry = this._entries[this._entries.length - 1];
    const { snapshot: s, stack } = entry;
    const cfg: ComponentItemConfig = {
      type: ItemType.component,
      componentType: s.componentType,
      title: s.title,
      componentState: cloneState(s.componentState),
    };
    const target = this.resolveStack(this._layout, s, stack);
    if (target) {
      const idx =
        s.index === undefined
          ? undefined
          : Math.max(0, Math.min(s.index, target.contentItems.length));
      target.addItem(cfg, idx);
    } else {
      const l = this._layout;
      if (l.rootItem) l.addItem(cfg);
      else l.loadLayout({ root: { type: ItemType.stack, content: [cfg] } });
    }
    this._entries.pop();
    entry.unbind?.();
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
    const entry: (typeof this._entries)[number] = { snapshot, stack };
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
    snap: ClosedPanelSnapshot,
    orig: Stack | undefined,
  ): Stack | undefined {
    const ok = (s: ContentItem | undefined): s is Stack =>
      Boolean(
        s &&
        ContentItem.isStack(s) &&
        s.layoutManager === layout &&
        s.parent?.contentItems.includes(s),
      );
    if (ok(orig)) return orig;
    const ids = snap.stackId
      ? Array.isArray(snap.stackId)
        ? snap.stackId
        : [snap.stackId]
      : [];
    return (
      ids.flatMap((id) => layout.getItemsById(id)).find(ok) ??
      (ok(layout.focusedComponentItem?.parentItem)
        ? layout.focusedComponentItem.parentItem
        : layout.getItemsByType(ItemType.stack).find(ok))
    );
  }
}
