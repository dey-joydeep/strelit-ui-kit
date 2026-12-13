import { componentFactoryTitleDefaults } from '../config/component-title-defaults';
import {
  ComponentContainer,
  type ComponentContainerComponent,
} from '../container/component-container';
import {
  type StrelitLayout,
  type StrelitLayoutComponentFactoryFunction,
  type StrelitLayoutVirtualComponent,
} from '../strelit-layout';
import { BindError } from '../errors/external-error';
import { I18nStringId, i18nStrings } from '../utils/i18n-strings';
import { type SerializableValue } from '../utils/types';

/** Lazy loader function that creates or asynchronously resolves a component. @public */
export type LazyPanelLoader<
  TState extends SerializableValue = SerializableValue,
  TComponent extends ComponentContainerComponent = ComponentContainerComponent,
> = (
  container: ComponentContainer,
  state: TState | undefined,
  virtual: boolean,
) => TComponent | undefined | void | Promise<TComponent | undefined | void>;

/** Describes a lazily loadable panel type. @public */
export interface PanelDescriptor<
  TState extends SerializableValue = SerializableValue,
  TComponent extends ComponentContainerComponent = ComponentContainerComponent,
> {
  /** Unique component type name. */
  readonly type: string;
  /** Optional default panel title. */
  readonly title?: string;
  /** Sync or async loader for the panel component. */
  readonly loader: LazyPanelLoader<TState, TComponent>;
  /** Whether the component uses virtual rendering. */
  readonly virtual?: boolean;
  /** Optional loading placeholder message. */
  readonly loadingMessage?: string;
}

/** Configuration options for {@link LazyPanelRegistry}. @public */
export interface LazyPanelRegistryOptions {
  /** Called when a lazy panel loader throws or rejects. */
  readonly onError?: (
    error: unknown,
    type: string,
    container: ComponentContainer,
  ) => void;
  /** Default loading placeholder message while an async loader is pending. */
  readonly loadingMessage?: string;
  /** Formats the fallback error message rendered into the container on failure. */
  readonly errorMessage?: (error: unknown, type: string) => string;
}

type LoadRes = Promise<ComponentContainerComponent | undefined>;
type PendingLoad = { type: string; promise: LoadRes; cancel: () => void };
type VirtualHost = { element: HTMLElement; mountedRoot?: HTMLElement };
const isDomEl = (el: unknown): el is HTMLElement =>
  el !== null &&
  typeof el === 'object' &&
  (el as Node).nodeType === 1 &&
  typeof (el as Element).tagName === 'string';

const isThenable = (v: unknown): v is PromiseLike<unknown> =>
  v !== null &&
  (typeof v === 'object' || typeof v === 'function') &&
  typeof (v as PromiseLike<unknown>).then === 'function';

/** Registry for lazy-loaded panels with deduplication, cancellation, and error fallbacks. @public */
export class LazyPanelRegistry {
  private readonly _descriptors = new Map<string, PanelDescriptor>();
  private readonly _pending = new Map<ComponentContainer, PendingLoad>();
  private readonly _boundLayouts = new Map<StrelitLayout, () => void>();
  private readonly _types = new WeakMap<StrelitLayout, Map<string, boolean>>();
  private readonly _vHosts = new WeakMap<ComponentContainer, VirtualHost>();
  private readonly _errors = new Map<ComponentContainer, () => void>();
  private readonly _virtualCleanups = new Set<() => void>();
  private _destroyed = false;

  constructor(private readonly _options: LazyPanelRegistryOptions = {}) {}

  /** Registers a panel descriptor. */
  register<
    TState extends SerializableValue = SerializableValue,
    TComponent extends ComponentContainerComponent =
      ComponentContainerComponent,
  >(descriptor: PanelDescriptor<TState, TComponent>): void {
    if (this._destroyed) throw new Error('LazyPanelRegistry destroyed');
    const { type } = descriptor;
    if (!type.trim()) throw new Error('Panel type must be non-empty');
    if (this._descriptors.has(type))
      throw new Error(`Duplicate panel type "${type}"`);
    for (const [l, u] of this._boundLayouts) if (l.isDestroyed) u();
    const v = descriptor.virtual ?? false;
    for (const l of this._boundLayouts.keys()) {
      this.preflightFactory(
        l,
        new Set(l.getRegisteredComponentTypeNames()),
        type,
        v,
      );
    }
    this._descriptors.set(type, descriptor as unknown as PanelDescriptor);
    for (const l of this._boundLayouts.keys()) this.bindDescriptor(l, type);
  }

  /** Unregisters a panel descriptor by type. */
  unregister(type: string): boolean {
    return this._descriptors.delete(type);
  }

  /** Returns whether a panel type is registered. */
  has(type: string): boolean {
    return this._descriptors.has(type);
  }

  /** Returns a registered panel descriptor, if any. */
  get(type: string): PanelDescriptor | undefined {
    return this._descriptors.get(type);
  }

  /** Loads a registered panel into `container`, deduplicating concurrent loads and ignoring stale resolutions. */
  load(
    type: string,
    container: ComponentContainer,
    state?: SerializableValue,
    virtual?: boolean,
  ): Promise<ComponentContainerComponent | undefined> {
    const lm = container.layoutManager;
    if (this._destroyed || lm.isDestroyed || container._isDestroyingOrDestroyed)
      return Promise.resolve(undefined);
    const existing = this._pending.get(container);
    if (existing?.type === type) return existing.promise;
    existing?.cancel();
    this.clearErr(container);
    const virtualHost = this._vHosts.get(container);
    const vHost = virtualHost?.element;
    const desc = this._descriptors.get(type);
    if (!desc) {
      const err = new Error(`Panel "${type}" not registered`);
      this.onErr(err, type, container, vHost);
      return Promise.resolve(undefined);
    }
    let cancelled = false,
      settled = false;
    const m =
      desc.loadingMessage ?? this._options.loadingMessage ?? 'Loading...';
    const el = this.mountDiv(vHost ?? container.element, 'lm_lazy_loading', m);
    const detach = () => {
      container.off('beforeComponentRelease', onInvalidate);
      container.off('destroy', onInvalidate);
    };
    const cancel = () => {
      if (cancelled) return;
      cancelled = true;
      el.remove();
      detach();
      this._pending.delete(container);
      this.clearErr(container);
    };
    const onInvalidate = () => {
      cancel();
      this._vHosts.delete(container);
    };
    container.on('beforeComponentRelease', onInvalidate);
    container.on('destroy', onInvalidate);
    const stale = () => cancelled || this._destroyed || lm.isDestroyed;
    const virt = virtual ?? desc.virtual ?? false;
    let promise!: LoadRes;
    promise = (async () => {
      try {
        const res = desc.loader(container, state, virt);
        const comp = isThenable(res)
          ? await Promise.resolve(res as LoadRes)
          : res;
        if (stale()) return undefined;
        const inner = (comp as StrelitLayoutVirtualComponent)?.rootHtmlElement;
        if (virtualHost && isDomEl(inner) && inner !== vHost)
          this.mountVirtualRoot(virtualHost, inner);
        return comp ?? undefined;
      } catch (err: unknown) {
        if (!stale()) this.onErr(err, type, container, vHost);
        return undefined;
      } finally {
        el.remove();
        settled = true;
        if (!cancelled) detach();
        if (this._pending.get(container)?.promise === promise)
          this._pending.delete(container);
      }
    })();
    if (!settled && !stale())
      this._pending.set(container, { type, promise, cancel });
    return promise;
  }

  /** Binds all registered panels to a {@link StrelitLayout} instance and returns an unbind callback. */
  bindToLayout(layout: StrelitLayout): () => void {
    if (this._destroyed) throw new Error('LazyPanelRegistry destroyed');
    for (const [l, u] of this._boundLayouts) if (l.isDestroyed) u();
    if (layout.isDestroyed) return () => {};
    if (this._boundLayouts.has(layout)) return this._boundLayouts.get(layout)!;
    const registered = new Set(layout.getRegisteredComponentTypeNames());
    for (const [type, descriptor] of this._descriptors)
      this.preflightFactory(
        layout,
        registered,
        type,
        descriptor.virtual ?? false,
      );
    for (const type of this._descriptors.keys())
      this.bindDescriptor(layout, type);
    const unbind = (): void => {
      layout.off('destroy', unbind);
      this._boundLayouts.delete(layout);
    };
    layout.on('destroy', unbind);
    return (this._boundLayouts.set(layout, unbind), unbind);
  }

  /** Destroys the registry and unbinds all attached layouts. */
  destroy(): void {
    if (this._destroyed) return;
    this._destroyed = true;
    for (const e of Array.from(this._pending.values())) e.cancel();
    for (const fn of [...this._virtualCleanups, ...this._boundLayouts.values()])
      fn();
    for (const cleanup of this._errors.values()) cleanup();
    this._pending.clear();
    this._descriptors.clear();
  }

  private preflightFactory(
    layout: StrelitLayout,
    registered: ReadonlySet<string>,
    type: string,
    virtual: boolean,
  ): void {
    if (!this.assertVirtual(layout, type, virtual) && registered.has(type)) {
      throw new BindError(
        `${i18nStrings[I18nStringId.ComponentIsAlreadyRegistered]}: ${type}`,
      );
    }
  }
  private assertVirtual(l: StrelitLayout, type: string, v: boolean): boolean {
    const prev = this._types.get(l)?.get(type);
    if (prev !== undefined && prev !== v)
      throw new Error(
        `Cannot re-register panel "${type}" with a different virtual mode on an already-bound layout.`,
      );
    return prev !== undefined;
  }

  private bindDescriptor(layout: StrelitLayout, type: string): void {
    if (layout.isDestroyed) return;
    const map = this._types.get(layout) ?? new Map<string, boolean>();
    this._types.set(layout, map);
    const virtual = this._descriptors.get(type)?.virtual ?? false;
    if (this.assertVirtual(layout, type, virtual)) return;
    const factory: StrelitLayoutComponentFactoryFunction = (c, s, v) => {
      const el = v ? c.element.ownerDocument.createElement('div') : undefined;
      if (el) {
        this._vHosts.set(c, { element: el });
        const onRelease = () => {
          c.off('beforeComponentRelease', onRelease);
          this._virtualCleanups.delete(onRelease);
          this._vHosts.delete(c);
        };
        c.on('beforeComponentRelease', onRelease);
        this._virtualCleanups.add(onRelease);
      } else this._vHosts.delete(c);
      void this.load(type, c, s, v);
      return el ? { rootHtmlElement: el } : undefined;
    };
    componentFactoryTitleDefaults.set(
      factory,
      () => this._descriptors.get(type)?.title,
    );
    layout.registerComponentFactoryFunction(type, factory, virtual);
    map.set(type, virtual);
  }

  private mountVirtualRoot(host: VirtualHost, root: HTMLElement): void {
    const previous = host.mountedRoot;
    if (root === previous && root.parentNode === host.element) return;

    host.mountedRoot = root;
    try {
      if (previous?.parentNode === host.element) {
        host.element.replaceChild(root, previous);
      } else {
        host.element.appendChild(root);
      }
    } catch (error) {
      if (host.mountedRoot === root) host.mountedRoot = previous;
      throw error;
    }
  }
  private mountDiv(t: HTMLElement, className: string, textContent: string) {
    const el = t.ownerDocument.createElement('div');
    return t.appendChild(Object.assign(el, { className, textContent }));
  }

  private clearErr(c: ComponentContainer): void {
    this._errors.get(c)?.();
  }

  private onErr(e: unknown, t: string, c: ComponentContainer, h?: HTMLElement) {
    this.clearErr(c);
    const el = this.mountDiv(h ?? c.element, 'lm_lazy_error', '');
    el.setAttribute('role', 'alert');
    const cleanup = () => {
      if (this._errors.get(c) !== cleanup) return;
      this._errors.delete(c);
      c.off('beforeComponentRelease', cleanup);
      c.off('destroy', cleanup);
      el.remove();
    };
    this._errors.set(c, cleanup);
    c.on('beforeComponentRelease', cleanup);
    c.on('destroy', cleanup);
    try {
      const msg = e instanceof Error ? e.message : String(e);
      el.textContent =
        this._options.errorMessage?.(e, t) ?? `Failed to load "${t}": ${msg}`;
    } catch (error) {
      cleanup();
      throw error;
    }
    if (this._errors.get(c) === cleanup) this._options.onError?.(e, t, c);
  }
}
