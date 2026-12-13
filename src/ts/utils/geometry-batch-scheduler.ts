/**
 * Coalesces asynchronous geometry updates into a single `requestAnimationFrame`
 * pass while supporting synchronous flushing and deterministic teardown.
 *
 * @internal
 */
export class GeometryBatchScheduler {
  private readonly _pendingTasks = new Map<unknown, () => void>();
  private _frameId: number | undefined;
  private _isDestroyed = false;

  get hasPending(): boolean {
    return this._pendingTasks.size > 0;
  }

  schedule(key: unknown, task: () => void): number | undefined {
    if (this._isDestroyed) {
      return undefined;
    }

    this._pendingTasks.set(key, task);

    if (typeof globalThis.requestAnimationFrame === 'function') {
      this._frameId ??= globalThis.requestAnimationFrame(() => {
        this._frameId = undefined;
        this.flush();
      });
      return this._frameId;
    }

    this.flush();
    return undefined;
  }

  cancel(key: unknown): void {
    this._pendingTasks.delete(key);
    if (this._pendingTasks.size === 0 && this._frameId !== undefined) {
      const frameId = this._frameId;
      if (typeof globalThis.cancelAnimationFrame === 'function') {
        globalThis.cancelAnimationFrame(frameId);
      }
      this._frameId = undefined;
    }
  }

  flush(): void {
    if (this._isDestroyed) {
      return;
    }

    if (this._frameId !== undefined) {
      const frameId = this._frameId;
      this._frameId = undefined;
      if (typeof globalThis.cancelAnimationFrame === 'function') {
        globalThis.cancelAnimationFrame(frameId);
      }
    }

    this.runPendingTasks();
  }

  private runPendingTasks(): void {
    if (this._pendingTasks.size === 0) {
      return;
    }

    const entries = Array.from(this._pendingTasks.entries());
    let firstError: unknown;
    let hasError = false;
    for (const [key, task] of entries) {
      if (this._isDestroyed) {
        break;
      }
      if (this._pendingTasks.get(key) !== task) {
        continue;
      }
      this._pendingTasks.delete(key);
      try {
        task();
      } catch (error) {
        if (!hasError) {
          firstError = error;
          hasError = true;
        }
      }
    }
    if (hasError) {
      throw firstError;
    }
  }

  destroy(): void {
    this._isDestroyed = true;
    this._pendingTasks.clear();
    if (this._frameId !== undefined) {
      const frameId = this._frameId;
      if (typeof globalThis.cancelAnimationFrame === 'function') {
        globalThis.cancelAnimationFrame(frameId);
      }
      this._frameId = undefined;
    }
  }
}

const ownerSchedulers = new WeakMap<object, GeometryBatchScheduler>();

export function getGeometryBatchScheduler(
  owner: object,
): GeometryBatchScheduler {
  let scheduler = ownerSchedulers.get(owner);
  if (scheduler === undefined) {
    scheduler = new GeometryBatchScheduler();
    ownerSchedulers.set(owner, scheduler);
  }
  return scheduler;
}
