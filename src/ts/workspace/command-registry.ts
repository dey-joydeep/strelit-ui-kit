import { type BrowserPopout } from '../controls/browser-popout';
import { type ComponentItem } from '../items/component-item';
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
      (typeof navigator !== 'undefined' &&
        /mac/i.test(navigator.platform || navigator.userAgent));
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
      if (!(res instanceof Promise)) return res !== false;
      return res.then(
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

  /** Binds keyboard shortcut handling to `targetWindowOrElement` and any popout windows of `layout`. */
  bindShortcuts(
    target: Window | Document | HTMLElement,
    layout?: StrelitLayout,
  ): () => void {
    if (this._destroyed) throw new Error('CommandRegistry destroyed');
    const cleanups: Array<() => void> = [];
    const attach = (t: Window | Document | HTMLElement): (() => void) => {
      const onKey = (raw: Event): void => {
        const e = raw as KeyboardEvent;
        if (this._destroyed || e.defaultPrevented || this.isEditable(e.target))
          return;
        const m = [...this._commands.values()].find(
          (c) =>
            c.shortcut &&
            this.matches(e, c.shortcut) &&
            (!c.when || c.when({ layout, event: e })),
        );
        if (!m) return;
        const r = this.execute(m.id, { layout, event: e });
        const handled = r instanceof Promise ? true : r;
        if (handled) e.preventDefault();
        this._options.onShortcut?.({
          commandId: m.id,
          shortcut: m.shortcut ?? '',
          event: e,
          handled,
        });
      };
      t.addEventListener('keydown', onKey);
      return () => t.removeEventListener('keydown', onKey);
    };

    cleanups.push(attach(target));
    if (layout && !layout.isDestroyed) {
      const bindPopout = (p: BrowserPopout): void => {
        const w = p.getWindow();
        if (w && !w.closed) {
          cleanups.push(attach(w));
          return;
        }
        const go = (): void => {
          const pw = p.getWindow();
          if (pw && !pw.closed) cleanups.push(attach(pw));
        };
        p.on('initialised', go);
        cleanups.push(() => p.off('initialised', go));
      };
      for (const p of layout.openPopouts) bindPopout(p);
      layout.on('windowOpened', bindPopout);
      cleanups.push(() => layout.off('windowOpened', bindPopout));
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
    const active = (): ComponentItem | undefined =>
      layout.isDestroyed
        ? undefined
        : (layout.focusedComponentItem ??
          layout
            .getItemsByType(ItemType.stack)
            .map((s) =>
              ContentItem.isStack(s) ? s.getActiveComponentItem() : undefined,
            )
            .find(Boolean));
    const step = (d: number): boolean => {
      const i = active();
      const s = i?.parentItem as Stack | undefined;
      if (!i || !s || !ContentItem.isStack(s) || s.contentItems.length <= 1)
        return false;
      const n =
        s.contentItems[
          (s.contentItems.indexOf(i) + d + s.contentItems.length) %
            s.contentItems.length
        ];
      if (!n || !ContentItem.isComponentItem(n)) return false;
      n.focus();
      return true;
    };
    const ids: string[] = [];
    const add = (
      id: string,
      title: string,
      shortcut: string,
      execute: WorkspaceCommand['execute'],
      when: WorkspaceCommand['when'] = () => !layout.isDestroyed,
    ): void => {
      ids.push(id);
      if (!this._commands.has(id))
        this.register({ id, title, shortcut, execute, when });
    };
    const hasActive = (): boolean => active() !== undefined;
    const closeActive = (): boolean => {
      const i = active();
      if (!i?.isClosable) return false;
      i.close();
      return true;
    };
    const popoutActive = (): boolean => {
      const i = active();
      if (!i) return false;
      i.popout();
      return true;
    };
    add(
      'workspace.closeActiveTab',
      'Close Active Tab',
      'Mod+W',
      closeActive,
      hasActive,
    );
    add('workspace.focusNextTab', 'Focus Next Tab', 'Alt+ArrowRight', () =>
      step(1),
    );
    add(
      'workspace.focusPreviousTab',
      'Focus Previous Tab',
      'Alt+ArrowLeft',
      () => step(-1),
    );
    add(
      'workspace.popoutActiveTab',
      'Popout Active Tab',
      'Mod+Shift+P',
      popoutActive,
      hasActive,
    );
    if (history)
      add(
        'workspace.undoClosePanel',
        'Undo Close Panel',
        'Mod+Shift+T',
        () => history.undo(),
        () => !layout.isDestroyed && history.canUndo,
      );
    return ids;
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
    const mods = new Set(parts);
    const has = (...ks: string[]): boolean => ks.some((k) => mods.has(k));
    const key = raw === 'esc' ? 'escape' : raw === 'space' ? ' ' : raw;
    return (
      e.ctrlKey === (has('ctrl', 'control') || (!this._isMac && has('mod'))) &&
      e.metaKey ===
        (has('meta', 'cmd', 'command') || (this._isMac && has('mod'))) &&
      e.altKey === has('alt', 'option') &&
      e.shiftKey === has('shift') &&
      e.key.toLowerCase() === key
    );
  }

  private isEditable(target: EventTarget | null): boolean {
    if (!target || typeof target !== 'object') return false;
    const el = target as Partial<HTMLElement>;
    const tag = el.tagName?.toUpperCase() ?? '';
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || el.isContentEditable)
      return true;
    const attr = el.getAttribute?.('contenteditable') ?? null;
    return (
      (attr !== null && attr.toLowerCase() !== 'false') ||
      (el.closest?.('[contenteditable]:not([contenteditable="false"])') ??
        null) !== null
    );
  }
}
