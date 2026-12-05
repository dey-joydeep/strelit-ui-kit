import {
  ComponentContainer,
  type ComponentContainerComponent,
} from '../container/component-container';
import {
  type StrelitLayout,
  type StrelitLayoutVirtualComponent,
} from '../strelit-layout';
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

/** Registry for lazy-loaded panels with deduplication, cancellation, and error fallbacks. @public */
export class LazyPanelRegistry {
  private readonly _descriptors = new Map<string, PanelDescriptor>();
  private readonly _pending = new Map<
    ComponentContainer,
    { type: string; promise: Promise<ComponentContainerComponent | undefined> }
  >();
  private readonly _boundLayouts = new Map<StrelitLayout, () => void>();
  private readonly _layoutTypes = new WeakMap<StrelitLayout, Set<string>>();
  private readonly _virtualHosts = new WeakMap<
    ComponentContainer,
    HTMLElement
  >();
  private _destroyed = false;

  constructor(private readonly _options: LazyPanelRegistryOptions = {}) {}

  /** Registers a panel descriptor. */
  register<
    TState extends SerializableValue = SerializableValue,
    TComponent extends ComponentContainerComponent =
      ComponentContainerComponent,
  >(descriptor: PanelDescriptor<TState, TComponent>): void {
    if (this._destroyed) throw new Error('LazyPanelRegistry destroyed');
    if (!descriptor.type.trim())
      throw new Error('Panel type must be non-empty');
    if (this._descriptors.has(descriptor.type))
      throw new Error(`Duplicate panel type "${descriptor.type}"`);
    this._descriptors.set(
      descriptor.type,
      descriptor as unknown as PanelDescriptor,
    );
    for (const layout of this._boundLayouts.keys())
      this.bindDescriptor(layout, descriptor.type);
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
    if (this._destroyed || container.layoutManager.isDestroyed)
      return Promise.resolve(undefined);
    const existing = this._pending.get(container);
    if (existing?.type === type) return existing.promise;
    const vHost = this._virtualHosts.get(container);
    const desc = this._descriptors.get(type);
    if (!desc) {
      this.reportError(
        new Error(`Panel "${type}" not registered`),
        type,
        container,
        vHost,
      );
      return Promise.resolve(undefined);
    }
    let cancelled = false;
    let settled = false;
    const onDestroy = () => {
      cancelled = true;
      this._pending.delete(container);
    };
    container.on('destroy', onDestroy);
    const stale = () =>
      cancelled || this._destroyed || container.layoutManager.isDestroyed;
    const target = vHost ?? container.element;
    const loadingEl = this.mountDiv(
      target,
      'lm_lazy_loading',
      desc.loadingMessage ?? this._options.loadingMessage ?? 'Loading...',
    );
    let promise!: Promise<ComponentContainerComponent | undefined>;
    promise = (async () => {
      try {
        const res = desc.loader(
          container,
          state,
          virtual ?? desc.virtual ?? false,
        );
        const comp = res instanceof Promise ? await res : res;
        if (stale()) return undefined;
        const inner = (
          comp as Partial<StrelitLayoutVirtualComponent> | undefined
        )?.rootHtmlElement;
        if (vHost && inner instanceof HTMLElement && inner !== vHost)
          vHost.appendChild(inner);
        return comp ?? undefined;
      } catch (err: unknown) {
        if (!stale()) this.reportError(err, type, container, vHost);
        return undefined;
      } finally {
        loadingEl?.remove();
        settled = true;
        container.off('destroy', onDestroy);
        if (this._pending.get(container)?.promise === promise)
          this._pending.delete(container);
      }
    })();
    if (!settled && !stale()) this._pending.set(container, { type, promise });
    return promise;
  }

  /** Binds all registered panels to a {@link StrelitLayout} instance and returns an unbind callback. */
  bindToLayout(layout: StrelitLayout): () => void {
    if (this._destroyed) throw new Error('LazyPanelRegistry destroyed');
    const existing = this._boundLayouts.get(layout);
    if (existing) return existing;
    for (const type of this._descriptors.keys())
      this.bindDescriptor(layout, type);
    const unbind = (): void => {
      layout.off('destroy', unbind);
      this._boundLayouts.delete(layout);
    };
    layout.on('destroy', unbind);
    this._boundLayouts.set(layout, unbind);
    return unbind;
  }

  /** Destroys the registry and unbinds all attached layouts. */
  destroy(): void {
    if (this._destroyed) return;
    this._destroyed = true;
    for (const unbind of Array.from(this._boundLayouts.values())) unbind();
    this._boundLayouts.clear();
    this._pending.clear();
    this._descriptors.clear();
  }

  private bindDescriptor(layout: StrelitLayout, type: string): void {
    if (layout.isDestroyed) return;
    const set = this._layoutTypes.get(layout) ?? new Set<string>();
    this._layoutTypes.set(layout, set);
    if (set.has(type)) return;
    set.add(type);
    const virtual = this._descriptors.get(type)?.virtual ?? false;
    layout.registerComponentFactoryFunction(
      type,
      (c, s, v) => {
        const rootHtmlElement = v
          ? c.element.ownerDocument.createElement('div')
          : undefined;
        if (rootHtmlElement) this._virtualHosts.set(c, rootHtmlElement);
        void this.load(type, c, s, v);
        return rootHtmlElement ? { rootHtmlElement } : undefined;
      },
      virtual,
    );
  }

  private mountDiv(
    target: HTMLElement,
    className: string,
    textContent: string,
  ) {
    const el = Object.assign(target.ownerDocument.createElement('div'), {
      className,
      textContent,
    });
    target.appendChild(el);
    return el;
  }

  private reportError(
    err: unknown,
    type: string,
    container: ComponentContainer,
    vHost?: HTMLElement,
  ): void {
    const msg = err instanceof Error ? err.message : String(err);
    const text =
      this._options.errorMessage?.(err, type) ??
      `Failed to load "${type}": ${msg}`;
    this.mountDiv(
      vHost ?? container.element,
      'lm_lazy_error',
      text,
    ).setAttribute('role', 'alert');
    this._options.onError?.(err, type, container);
  }
}
