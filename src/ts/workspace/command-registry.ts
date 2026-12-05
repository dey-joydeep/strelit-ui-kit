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
  /** Optional callback invoked when a command throws or rejects. */
  readonly onError?: (error: unknown, commandId: string) => void;
  /** Overrides macOS detection for `Mod` shortcut resolution. */
  readonly isMac?: boolean;
}

/** Registry for workspace commands and focus-aware keyboard shortcut routing. @public */
export class CommandRegistry {
  private readonly _commands = new Map<string, WorkspaceCommand>();
  private readonly _cleanups = new Set<() => void>();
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
    if (!cmd || (cmd.when && !cmd.when(ctx))) return false;
    try {
      const res = cmd.execute(ctx);
      return res instanceof Promise
        ? res.then(
            (r) => r !== false,
            (e: unknown) => (this._options.onError?.(e, id), false),
          )
        : res !== false;
    } catch (e: unknown) {
      return (this._options.onError?.(e, id), false);
    }
  }

  /** Binds keyboard shortcut handling to `target` and any popout windows of `layout`. */
  bindShortcuts(
    target: Window | Document | HTMLElement,
    layout?: StrelitLayout,
  ): () => void {
    if (this._destroyed) throw new Error('CommandRegistry destroyed');
    const cleanups: Array<() => void> = [];
    const attach = (
      t: Window | Document | HTMLElement,
      getLayout: () => StrelitLayout | undefined,
    ): (() => void) => {
      const onKey = (raw: Event): void => {
        const event = raw as KeyboardEvent;
        if (
          this._destroyed ||
          event.defaultPrevented ||
          this.isEditable(event.target)
        )
          return;
        const l = getLayout();
        const m = [...this._commands.values()].find(
          (c) =>
            c.shortcut &&
            this.matches(event, c.shortcut) &&
            (!c.when || c.when({ layout: l, event })),
        );
        if (!m) return;
        const r = this.execute(m.id, { layout: l, event });
        const handled = r instanceof Promise ? true : r;
        if (handled) event.preventDefault();
        this._options.onShortcut?.({
          commandId: m.id,
          shortcut: m.shortcut ?? '',
          event,
          handled,
        });
      };
      t.addEventListener('keydown', onKey);
      return () => t.removeEventListener('keydown', onKey);
    };
    cleanups.push(attach(target, () => layout));
    if (layout && !layout.isDestroyed) {
      const bindP = (p: BrowserPopout): void => {
        const go = () => {
          const w = p.getWindow();
          if (w && !w.closed)
            cleanups.push(
              attach(w, () => p.getStrelitInstance() as StrelitLayout),
            );
        };
        const w = p.getWindow();
        if (w && !w.closed) go();
        else {
          p.on('initialised', go);
          cleanups.push(() => p.off('initialised', go));
        }
      };
      for (const p of layout.openPopouts) bindP(p);
      layout.on('windowOpened', bindP);
      cleanups.push(() => layout.off('windowOpened', bindP));
    }
    const unbind = (): void => {
      for (const fn of cleanups.splice(0)) fn();
      this._cleanups.delete(unbind);
    };
    this._cleanups.add(unbind);
    return unbind;
  }

  /** Registers default workspace layout commands (close, next/prev tab, popout, optional undo). */
  registerDefaultLayoutCommands(
    layout: StrelitLayout,
    history?: ClosedPanelHistory,
  ): readonly string[] {
    if (this._destroyed) throw new Error('CommandRegistry destroyed');
    const res = (c?: WorkspaceCommandContext) => c?.layout ?? layout;
    const act = (c?: WorkspaceCommandContext) => {
      const l = res(c);
      if (l.isDestroyed) return undefined;
      return (
        l.focusedComponentItem ??
        l
          .getItemsByType(ItemType.stack)
          .find((s) => ContentItem.isStack(s))
          ?.getActiveComponentItem()
      );
    };
    const step = (c: WorkspaceCommandContext | undefined, d: number) => {
      const i = act(c);
      const s = i?.parentItem as Stack | undefined;
      if (!i || !s || !ContentItem.isStack(s) || s.contentItems.length < 2)
        return false;
      const idx =
        (s.contentItems.indexOf(i) + d + s.contentItems.length) %
        s.contentItems.length;
      const n = s.contentItems[idx];
      return n && ContentItem.isComponentItem(n) ? (n.focus(), true) : false;
    };
    const ok = (c?: WorkspaceCommandContext) => !res(c).isDestroyed;
    const has = (c?: WorkspaceCommandContext) => act(c) !== undefined;
    const cls = (c?: WorkspaceCommandContext) => {
      const i = act(c);
      return i?.isClosable ? (i.close(), true) : false;
    };
    const pop = (c?: WorkspaceCommandContext) => {
      const i = act(c);
      return i ? (i.popout(), true) : false;
    };
    const defs: [
      string,
      string,
      WorkspaceCommand['execute'],
      WorkspaceCommand['when']?,
    ][] = [
      ['workspace.closeActiveTab', 'Mod+W', cls, has],
      ['workspace.focusNextTab', 'Alt+ArrowRight', (c) => step(c, 1)],
      ['workspace.focusPreviousTab', 'Alt+ArrowLeft', (c) => step(c, -1)],
      ['workspace.popoutActiveTab', 'Mod+Shift+P', pop, has],
    ];
    if (history)
      defs.push([
        'workspace.undoClosePanel',
        'Mod+Shift+T',
        () => history.undo(),
        (c) => ok(c) && history.canUndo,
      ]);
    for (const [id, shortcut, execute, when = ok] of defs)
      if (!this._commands.has(id))
        this.register({ id, shortcut, execute, when });
    return defs.map(([id]) => id);
  }

  /** Removes all shortcut listeners, clears commands, and marks the registry destroyed. */
  destroy(): void {
    if (this._destroyed) return;
    this._destroyed = true;
    for (const fn of Array.from(this._cleanups)) fn();
    this._cleanups.clear();
    this._commands.clear();
  }

  private matches(e: KeyboardEvent, shortcut: string): boolean {
    const parts = shortcut.split('+').map((s) => s.trim().toLowerCase());
    const raw = parts.pop();
    if (!raw) return false;
    const m = new Set(parts);
    const k = raw === 'esc' ? 'escape' : raw === 'space' ? ' ' : raw;
    const mod = (a: string, b?: string) => m.has(a) || (b ? m.has(b) : false);
    return (
      e.ctrlKey ===
        (mod('ctrl', 'control') || (!this._isMac && m.has('mod'))) &&
      e.metaKey ===
        (mod('meta', 'cmd') ||
          m.has('command') ||
          (this._isMac && m.has('mod'))) &&
      e.altKey === mod('alt', 'option') &&
      e.shiftKey === m.has('shift') &&
      e.key.toLowerCase() === k
    );
  }

  private isEditable(target: EventTarget | null): boolean {
    if (!target || typeof target !== 'object') return false;
    const el = target as Partial<HTMLElement>;
    if (
      /^(INPUT|TEXTAREA|SELECT)$/i.test(el.tagName ?? '') ||
      el.isContentEditable
    )
      return true;
    const ce = el.getAttribute?.('contenteditable');
    return (
      (ce !== null && ce !== undefined && ce.toLowerCase() !== 'false') ||
      Boolean(el.closest?.('[contenteditable]:not([contenteditable="false"])'))
    );
  }
}
