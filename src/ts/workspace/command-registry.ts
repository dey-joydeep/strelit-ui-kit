import { type BrowserPopout } from '../controls/browser-popout';
import { ContentItem } from '../items/content-item';
import { type Stack } from '../items/stack';
import { type StrelitLayout } from '../strelit-layout';
import { ItemType } from '../utils/types';
import { type ClosedPanelHistory } from './closed-panel-history';

/** Execution context passed to workspace commands. @public */
export interface WorkspaceCommandContext {
  /** Optional associated layout instance. */
  readonly layout?: StrelitLayout;
  /** Optional triggering keyboard event. */
  readonly event?: KeyboardEvent;
}

/** Defines a workspace command and optional keyboard shortcut. @public */
export interface WorkspaceCommand {
  /** Unique command identifier. */
  readonly id: string;
  /** Human-readable command label. */
  readonly title?: string;
  /** Optional shortcut chord (e.g. `"Mod+W"`, `"Mod+Shift+T"`). */
  readonly shortcut?: string;
  /** Optional predicate determining whether the command can run. */
  readonly when?: (context: WorkspaceCommandContext) => boolean;
  /** Command handler; returning `false` indicates it was not handled. */
  readonly execute: (
    context: WorkspaceCommandContext,
  ) => boolean | void | Promise<boolean | void>;
}

/** Metadata emitted when a keyboard shortcut matches a registered command. @public */
export interface CommandShortcutEvent {
  /** Matched command identifier. */
  readonly commandId: string;
  /** Shortcut chord that matched. */
  readonly shortcut: string;
  /** Originating keyboard event. */
  readonly event: KeyboardEvent;
  /** Whether the command executed as handled. */
  readonly handled: boolean;
}

/** Configuration options for {@link CommandRegistry}. @public */
export interface CommandRegistryOptions {
  /** Optional callback invoked when a shortcut triggers a command. */
  readonly onShortcut?: (info: CommandShortcutEvent) => void;
  /** Optional callback invoked when a command predicate or handler throws, or a handler rejects. */
  readonly onError?: (error: unknown, commandId: string) => void;
  /** Overrides macOS detection for `Mod` shortcut resolution. */
  readonly isMac?: boolean;
}

type Ctx = WorkspaceCommandContext;
const isThenable = (v: unknown): v is PromiseLike<boolean> =>
  v !== null &&
  (typeof v === 'object' || typeof v === 'function') &&
  typeof (v as PromiseLike<unknown>).then === 'function';

/** Registry for workspace commands and focus-aware keyboard shortcut routing. @public */
export class CommandRegistry {
  private readonly _commands = new Map<string, WorkspaceCommand>();
  private readonly _cleanups = new Map<() => void, StrelitLayout | undefined>();
  private readonly _isMac: boolean;
  private _destroyed = false;

  constructor(private readonly _options: CommandRegistryOptions = {}) {
    this._isMac =
      _options.isMac ??
      (typeof navigator !== 'undefined' && /mac/i.test(navigator.platform));
  }

  /** Registers a workspace command. */
  register(command: WorkspaceCommand): void {
    if (this._destroyed) throw new Error('CommandRegistry destroyed');
    if (!command.id.trim()) throw new Error('Command id must be non-empty');
    if (this._commands.has(command.id))
      throw new Error(`Duplicate command "${command.id}"`);
    this._commands.set(command.id, command);
  }

  /** Unregisters a command by id. */
  unregister(id: string): boolean {
    return this._commands.delete(id);
  }

  /** Lists all currently registered commands. */
  list(): readonly WorkspaceCommand[] {
    return [...this._commands.values()];
  }

  /** Executes a registered command by id. */
  execute(
    id: string,
    ctx: WorkspaceCommandContext = {},
  ): boolean | Promise<boolean> {
    if (this._destroyed) return false;
    const cmd = this._commands.get(id);
    if (!cmd || !this.isEnabled(cmd, ctx)) return false;
    return this.executeEnabled(cmd, ctx);
  }

  private isEnabled(cmd: WorkspaceCommand, ctx: Ctx): boolean {
    try {
      return !cmd.when || cmd.when(ctx);
    } catch (error) {
      this._options.onError?.(error, cmd.id);
      return false;
    }
  }

  private executeEnabled(
    cmd: WorkspaceCommand,
    ctx: Ctx,
  ): boolean | Promise<boolean> {
    if (this._destroyed || this._commands.get(cmd.id) !== cmd) return false;
    const id = cmd.id;
    try {
      const res = cmd.execute(ctx);
      if (!isThenable(res)) return res !== false;
      return Promise.resolve(res).then(
        (r) => r !== false,
        (e: unknown) => {
          this._options.onError?.(e, id);
          return false;
        },
      );
    } catch (e: unknown) {
      this._options.onError?.(e, id);
      return false;
    }
  }

  /** Binds keyboard shortcut handling to `target` and any popout windows of `layout`. */
  bindShortcuts(
    target: Window | Document | HTMLElement,
    layout?: StrelitLayout,
  ): () => void {
    if (this._destroyed) throw new Error('CommandRegistry destroyed');
    for (const [fn, l] of Array.from(this._cleanups)) if (l?.isDestroyed) fn();
    if (layout?.isDestroyed) return () => {};
    const cleanups: Array<() => void> = [];
    const unbind = (): void => {
      cleanups.splice(0).forEach((fn) => fn());
      this._cleanups.delete(unbind);
    };
    const attach = (t: EventTarget, getL: () => StrelitLayout | undefined) => {
      const onKey = (raw: Event) => {
        const e = raw as KeyboardEvent;
        if (layout?.isDestroyed) return unbind();
        if (this._destroyed || e.defaultPrevented || this.isEditable(e)) return;
        const l = getL();
        if (l?.isDestroyed) return;
        const ctx = { layout: l, event: e };
        const m = this.list().find(
          (c) =>
            c.shortcut && this.matches(e, c.shortcut) && this.isEnabled(c, ctx),
        );
        if (!m) return;
        const res = this.executeEnabled(m, ctx);
        const asyncRes = isThenable(res);
        if (asyncRes || res) {
          e.preventDefault();
          e.stopPropagation();
        }
        const shortcut = m.shortcut ?? '';
        const fn = this._options.onShortcut;
        const emit = (handled: boolean) => {
          if (fn) fn({ commandId: m.id, shortcut, event: e, handled });
        };
        if (asyncRes) void res.then(emit);
        else emit(res);
      };
      t.addEventListener('keydown', onKey);
      return () => t.removeEventListener('keydown', onKey);
    };
    cleanups.push(attach(target, () => layout));
    if (layout && !layout.isDestroyed) {
      const bindP = (p: BrowserPopout) => {
        const get = () => p.getStrelitInstance() as StrelitLayout;
        const go = (w = p.getWindow()) =>
          w && !w.closed && cleanups.push(attach(w, get));
        if (!go()) {
          p.on('initialised', go);
          cleanups.push(() => p.off('initialised', go));
        }
      };
      for (const p of layout.openPopouts) bindP(p);
      layout.on('windowOpened', bindP);
      layout.on('destroy', unbind);
      cleanups.push(
        () => layout.off('windowOpened', bindP),
        () => layout.off('destroy', unbind),
      );
    }
    this._cleanups.set(unbind, layout);
    return unbind;
  }

  /** Registers default workspace layout commands (close, next/prev tab, popout, optional undo). */
  registerDefaultLayoutCommands(
    layout: StrelitLayout,
    history?: ClosedPanelHistory,
  ): readonly string[] {
    if (this._destroyed) throw new Error('CommandRegistry destroyed');
    const res = (c?: Ctx) => c?.layout ?? layout;
    const act = (cx?: Ctx) => {
      const l = res(cx);
      if (l.isDestroyed) return undefined;
      const st = ItemType.stack;
      const s = l.getItemsByType(st).find((x) => ContentItem.isStack(x));
      return l.focusedComponentItem ?? s?.getActiveComponentItem();
    };
    const step = (c: Ctx | undefined, d: number) => {
      const i = act(c);
      const s = i?.parentItem as Stack | undefined;
      if (!i || !s || !ContentItem.isStack(s) || s.contentItems.length < 2)
        return false;
      const arr = s.contentItems;
      const n = arr[(arr.indexOf(i) + d + arr.length) % arr.length];
      if (!n || !ContentItem.isComponentItem(n)) return false;
      n.focus();
      return true;
    };
    const ok = (c?: Ctx) => !res(c).isDestroyed;
    const has = (c?: Ctx) => act(c) !== undefined;
    type Ex = WorkspaceCommand['execute'];
    const reg = (id: string, shortcut: string, execute: Ex, when = ok) => {
      if (!this._commands.has(id))
        this.register({ id, shortcut, execute, when });
      return id;
    };
    const cls = (c?: Ctx) => {
      if (!act(c)?.isClosable) return false;
      act(c)!.close();
      return true;
    };
    const pop = (c?: Ctx) => {
      if (!act(c)) return false;
      act(c)!.popout();
      return true;
    };
    const ids = [
      reg('workspace.closeActiveTab', 'Mod+W', cls, has),
      reg('workspace.focusNextTab', 'Alt+ArrowRight', (c) => step(c, 1)),
      reg('workspace.focusPreviousTab', 'Alt+ArrowLeft', (c) => step(c, -1)),
      reg('workspace.popoutActiveTab', 'Mod+Shift+P', pop, has),
    ];
    if (history) {
      const u = (c?: Ctx) => ok(c) && history.canUndo;
      const undo = () => history.undo();
      ids.push(reg('workspace.undoClosePanel', 'Mod+Shift+T', undo, u));
    }
    return ids;
  }

  /** Removes all shortcut listeners, clears commands, and marks the registry destroyed. */
  destroy(): void {
    if (this._destroyed) return;
    this._destroyed = true;
    for (const fn of Array.from(this._cleanups.keys())) fn();
    this._commands.clear();
  }

  private matches(e: KeyboardEvent, shortcut: string): boolean {
    const p = shortcut.split('+').map((s) => s.trim().toLowerCase());
    let k = p.pop();
    if (k === 'esc') k = 'escape';
    else if (k === 'space') k = ' ';
    if (!k || typeof e.key !== 'string' || e.key.toLowerCase() !== k)
      return false;
    const m = new Set(p);
    const has = (...ks: string[]) => ks.some((k) => m.has(k));
    const ctrl = has('ctrl', 'control') || (!this._isMac && m.has('mod'));
    const meta = has('meta', 'cmd', 'command') || (this._isMac && m.has('mod'));
    return (
      e.ctrlKey === ctrl &&
      e.metaKey === meta &&
      e.altKey === has('alt', 'option') &&
      e.shiftKey === m.has('shift')
    );
  }

  private isEditable(e: KeyboardEvent): boolean {
    const t = (e.composedPath?.()[0] ?? e.target) as Partial<HTMLElement>;
    if (!t || typeof t !== 'object') return false;
    const ce = t.getAttribute?.('contenteditable');
    const sel = '[contenteditable]:not([contenteditable="false"])';
    return (
      /^(INPUT|TEXTAREA|SELECT)$/i.test(t.tagName ?? '') ||
      Boolean(t.isContentEditable || t.closest?.(sel)) ||
      (ce != null && ce.toLowerCase() !== 'false')
    );
  }
}
