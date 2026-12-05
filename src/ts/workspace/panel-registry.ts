import {
  ComponentContainer,
  type ComponentContainerComponent,
} from '../container/component-container';
import { type StrelitLayout } from '../strelit-layout';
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
    const desc = this._descriptors.get(type);
    if (!desc) {
      this.reportError(
        new Error(`Panel "${type}" not registered`),
        type,
        container,
      );
      return Promise.resolve(undefined);
    }

    let cancelled = false;
    const onDestroy = (): void => {
      cancelled = true;
      this._pending.delete(container);
    };
    container.on('destroy', onDestroy);
    const stale = (): boolean =>
      cancelled || this._destroyed || container.layoutManager.isDestroyed;

    const doc = container.element.ownerDocument;
    const loadingEl = doc?.createElement('div');
    if (loadingEl) {
      loadingEl.className = 'lm_lazy_loading';
      loadingEl.textContent =
        desc.loadingMessage ?? this._options.loadingMessage ?? 'Loading...';
      container.element.appendChild(loadingEl);
    }

    let promise!: Promise<ComponentContainerComponent | undefined>;
    promise = (async () => {
      try {
        const res = desc.loader(
          container,
          state,
          virtual ?? desc.virtual ?? false,
        );
        const component = res instanceof Promise ? await res : res;
        loadingEl?.remove();
        return stale() ? undefined : (component ?? undefined);
      } catch (err: unknown) {
        loadingEl?.remove();
        if (!stale()) this.reportError(err, type, container);
        return undefined;
      } finally {
        container.off('destroy', onDestroy);
        if (this._pending.get(container)?.promise === promise)
          this._pending.delete(container);
      }
    })();

    this._pending.set(container, { type, promise });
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
        void this.load(type, c, s, v);
        return undefined;
      },
      virtual,
    );
  }

  private reportError(
    err: unknown,
    type: string,
    container: ComponentContainer,
  ): void {
    const el = container.element.ownerDocument?.createElement('div');
    if (el) {
      el.className = 'lm_lazy_error';
      el.setAttribute('role', 'alert');
      const msg = err instanceof Error ? err.message : String(err);
      el.textContent =
        this._options.errorMessage?.(err, type) ??
        `Failed to load panel "${type}": ${msg}`;
      container.element.appendChild(el);
    }
    this._options.onError?.(err, type, container);
  }
}
