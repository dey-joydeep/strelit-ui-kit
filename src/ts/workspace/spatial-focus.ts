import { ContentItem } from '../items/content-item';
import { type Stack } from '../items/stack';
import { type LayoutManager } from '../layout-manager';
import { type StrelitLayout } from '../strelit-layout';
import { ItemType } from '../utils/types';
import { type CommandRegistry } from './command-registry';

/** Cardinal directions supported by {@link focusAdjacentPane}. @public */
export type SpatialDirection = 'left' | 'right' | 'up' | 'down';

/** Configuration options for {@link registerWorkspaceShortcuts}. @public */
export interface WorkspaceShortcutsOptions {
  /** Event target for shortcut listeners. Defaults to `window` when available. */
  readonly target?: Window | Document | HTMLElement;
  /** Enables default `Ctrl+Shift+Digit1..8` and `Ctrl+Shift+Digit9` tab shortcuts. Defaults to `true`. */
  readonly enableDefaultTabShortcuts?: boolean;
  /** Overrides zero-based tab indices mapped to `KeyboardEvent.code` values with `Ctrl+Shift`. */
  readonly tabBindings?: Readonly<Record<number, string>>;
  /** Overrides the `KeyboardEvent.code` value used with `Ctrl+Shift` to focus the last tab. */
  readonly lastTabBinding?: string;
  /** Registers `workspace.cycleNextTab` and `workspace.cyclePreviousTab` commands. Defaults to `false`. */
  readonly enableTabCycle?: boolean;
  /** Registers `workspace.focusPaneLeft`, `Right`, `Up`, and `Down` commands. Defaults to `false`. */
  readonly enableSpatialFocus?: boolean;
}

const DEFAULT_TAB_CODES: readonly string[] = [
  'Digit1',
  'Digit2',
  'Digit3',
  'Digit4',
  'Digit5',
  'Digit6',
  'Digit7',
  'Digit8',
];
const DEFAULT_LAST_TAB_CODE = 'Digit9';

function getActiveStack(layout: LayoutManager): Stack | undefined {
  if (layout.isDestroyed) return undefined;
  const focusedParent = layout.focusedComponentItem?.parent;
  if (
    focusedParent !== null &&
    focusedParent !== undefined &&
    ContentItem.isStack(focusedParent)
  ) {
    return focusedParent;
  }
  const firstStack = layout
    .getItemsByType(ItemType.stack)
    .find((item) => ContentItem.isStack(item));
  return firstStack !== undefined && ContentItem.isStack(firstStack)
    ? firstStack
    : undefined;
}

function isEditableTarget(event: KeyboardEvent): boolean {
  const target = (event.composedPath?.()[0] ?? event.target) as
    Partial<HTMLElement> | null | undefined;
  if (!target || typeof target !== 'object') return false;
  const ce = target.getAttribute?.('contenteditable');
  const editableSelector = '[contenteditable]:not([contenteditable="false"])';
  return (
    /^(INPUT|TEXTAREA|SELECT)$/i.test(target.tagName ?? '') ||
    Boolean(target.isContentEditable || target.closest?.(editableSelector)) ||
    (ce != null && ce.toLowerCase() !== 'false')
  );
}

/**
 * Activates and focuses the tab at `index` within the active stack.
 *
 * Returns `false` if the layout is destroyed, the stack is missing or empty,
 * or `index` is negative, non-integer, or out of range.
 * @public
 */
export function focusTabByIndex(layout: LayoutManager, index: number): boolean {
  if (layout.isDestroyed || !Number.isInteger(index) || index < 0) return false;
  const stack = getActiveStack(layout);
  if (!stack || index >= stack.contentItems.length) return false;
  const target = stack.contentItems[index];
  if (!target || !ContentItem.isComponentItem(target)) return false;
  stack.setActiveComponentItem(target, true);
  return true;
}

/**
 * Activates and focuses the last tab within the active stack.
 *
 * Returns `false` if the layout is destroyed or the active stack is missing or empty.
 * @public
 */
export function focusLastTab(layout: LayoutManager): boolean {
  if (layout.isDestroyed) return false;
  const stack = getActiveStack(layout);
  if (!stack || stack.contentItems.length === 0) return false;
  return focusTabByIndex(layout, stack.contentItems.length - 1);
}

/**
 * Cycles through tabs in the active stack by `delta`, wrapping modulo stack length.
 *
 * Returns `false` if the layout is destroyed, `delta` is not finite, or the active
 * stack is missing or empty.
 * @public
 */
export function cycleTab(layout: LayoutManager, delta: number): boolean {
  if (layout.isDestroyed || !Number.isFinite(delta)) return false;
  const stack = getActiveStack(layout);
  if (!stack) return false;
  const items = stack.contentItems;
  const len = items.length;
  if (len === 0) return false;
  const active = stack.getActiveComponentItem();
  const activeIndex = active !== undefined ? items.indexOf(active) : 0;
  const baseIndex = activeIndex >= 0 ? activeIndex : 0;
  const step = Math.trunc(delta);
  const nextIndex = (baseIndex + (step % len) + len) % len;
  const target = items[nextIndex];
  if (!target || !ContentItem.isComponentItem(target)) return false;
  stack.setActiveComponentItem(target, true);
  return true;
}

interface VisibleStackRect {
  readonly stack: Stack;
  readonly rect: DOMRect;
  readonly cx: number;
  readonly cy: number;
}

/**
 * Moves focus to the nearest visible stack strictly in the given `direction`.
 *
 * Uses `getBoundingClientRect()` of visible stacks relative to the focused stack,
 * preferring direct axis-aligned neighbors over diagonal or distant panes.
 * Returns `false` if no neighbor exists, the layout is destroyed, or no visible
 * stacks are present.
 * @public
 */
export function focusAdjacentPane(
  layout: LayoutManager,
  direction: SpatialDirection,
): boolean {
  if (
    layout.isDestroyed ||
    layout.maximisedStack !== undefined ||
    (direction !== 'left' &&
      direction !== 'right' &&
      direction !== 'up' &&
      direction !== 'down')
  ) {
    return false;
  }
  const stacks = layout
    .getItemsByType(ItemType.stack)
    .filter((item): item is Stack => ContentItem.isStack(item));

  const visible: VisibleStackRect[] = [];
  for (const stack of stacks) {
    if (
      !stack.element ||
      typeof stack.element.getBoundingClientRect !== 'function'
    ) {
      continue;
    }
    const view = stack.element.ownerDocument.defaultView;
    if (view) {
      const style = view.getComputedStyle(stack.element);
      if (
        style.visibility === 'hidden' ||
        style.visibility === 'collapse' ||
        style.display === 'none'
      ) {
        continue;
      }
    }
    const rect = stack.element.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      visible.push({
        stack,
        rect,
        cx: rect.left + rect.width / 2,
        cy: rect.top + rect.height / 2,
      });
    }
  }
  if (visible.length < 2) return false;

  const focusedParent = layout.focusedComponentItem?.parent;
  const current =
    (focusedParent !== null &&
    focusedParent !== undefined &&
    ContentItem.isStack(focusedParent)
      ? visible.find((entry) => entry.stack === focusedParent)
      : undefined) ?? visible[0];
  if (!current) return false;

  const isHorizontal = direction === 'left' || direction === 'right';
  let best: VisibleStackRect | undefined;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const candidate of visible) {
    if (candidate.stack === current.stack) continue;
    const dx = candidate.cx - current.cx;
    const dy = candidate.cy - current.cy;

    let inDirection = false;
    let edgeGap = 0;
    if (direction === 'left') {
      inDirection = dx < -0.5;
      edgeGap = current.rect.left - candidate.rect.right;
    } else if (direction === 'right') {
      inDirection = dx > 0.5;
      edgeGap = candidate.rect.left - current.rect.right;
    } else if (direction === 'up') {
      inDirection = dy < -0.5;
      edgeGap = current.rect.top - candidate.rect.bottom;
    } else {
      inDirection = dy > 0.5;
      edgeGap = candidate.rect.top - current.rect.bottom;
    }
    if (!inDirection) continue;

    const perpGap = isHorizontal
      ? Math.max(
          0,
          Math.max(current.rect.top, candidate.rect.top) -
            Math.min(current.rect.bottom, candidate.rect.bottom),
        )
      : Math.max(
          0,
          Math.max(current.rect.left, candidate.rect.left) -
            Math.min(current.rect.right, candidate.rect.right),
        );
    const secondary = Math.abs(isHorizontal ? dy : dx);
    const score = Math.max(0, edgeGap) + perpGap * 2 + secondary * 0.01;

    if (score < bestScore) {
      bestScore = score;
      best = candidate;
    }
  }

  if (!best) return false;
  const activeItem =
    best.stack.getActiveComponentItem() ??
    best.stack.contentItems.find((item) => ContentItem.isComponentItem(item));
  if (!activeItem || !ContentItem.isComponentItem(activeItem)) return false;
  best.stack.setActiveComponentItem(activeItem, true);
  return true;
}

/**
 * Registers opt-in workspace tab-jump and spatial-focus commands and keyboard shortcuts.
 *
 * By default, binds `Ctrl+Shift+Digit1..8` to {@link focusTabByIndex} (`0..7`) and
 * `Ctrl+Shift+Digit9` to {@link focusLastTab}. Uses physical `KeyboardEvent.code`
 * matching with strict `ctrlKey && shiftKey && !altKey && !metaKey` so shifted digit
 * characters (such as `'!'` on US layouts) work reliably and macOS `Cmd+Shift+3/4/5`
 * screenshots never conflict. Editable targets and destroyed layouts are ignored.
 *
 * Returns an idempotent `dispose()` callback that removes all listeners and unregisters
 * every command added by this call.
 * @public
 */
export function registerWorkspaceShortcuts(
  layout: LayoutManager,
  registry: CommandRegistry,
  options: WorkspaceShortcutsOptions = {},
): () => void {
  if (layout.isDestroyed) return () => {};
  const registeredIds: string[] = [];
  const codeToCommandId = new Map<string, string>();
  const indexToCode = new Map<number, string>();
  let lastTabCode: string | undefined;

  const enableDefaults = options.enableDefaultTabShortcuts !== false;
  if (enableDefaults) {
    DEFAULT_TAB_CODES.forEach((code, index) => {
      indexToCode.set(index, code);
    });
    lastTabCode = DEFAULT_LAST_TAB_CODE;
  }

  if (options.tabBindings) {
    for (const [rawIndex, code] of Object.entries(options.tabBindings)) {
      const index = Number(rawIndex);
      if (!Number.isInteger(index) || index < 0 || !code) continue;
      for (const [existingIndex, existingCode] of indexToCode.entries()) {
        if (existingCode === code && existingIndex !== index) {
          indexToCode.delete(existingIndex);
        }
      }
      if (lastTabCode === code) lastTabCode = undefined;
      indexToCode.set(index, code);
    }
  }

  if (options.lastTabBinding !== undefined) {
    const code = options.lastTabBinding;
    if (code === '') {
      lastTabCode = undefined;
    } else {
      for (const [existingIndex, existingCode] of indexToCode.entries()) {
        if (existingCode === code) indexToCode.delete(existingIndex);
      }
      lastTabCode = code;
    }
  }

  const registerOnce = (
    id: string,
    title: string,
    execute: () => boolean,
  ): void => {
    registry.register({
      id,
      title,
      when: () => !layout.isDestroyed,
      execute,
    });
    registeredIds.push(id);
  };

  try {
    for (const [index, code] of indexToCode.entries()) {
      const id = `workspace.focusTab${index + 1}`;
      registerOnce(id, `Focus Tab ${index + 1}`, () =>
        focusTabByIndex(layout, index),
      );
      codeToCommandId.set(code, id);
    }

    if (lastTabCode !== undefined) {
      const id = 'workspace.focusLastTab';
      registerOnce(id, 'Focus Last Tab', () => focusLastTab(layout));
      codeToCommandId.set(lastTabCode, id);
    }

    if (options.enableTabCycle) {
      registerOnce('workspace.cycleNextTab', 'Focus Next Tab', () =>
        cycleTab(layout, 1),
      );
      registerOnce('workspace.cyclePreviousTab', 'Focus Previous Tab', () =>
        cycleTab(layout, -1),
      );
    }

    if (options.enableSpatialFocus) {
      const directions: readonly SpatialDirection[] = [
        'left',
        'right',
        'up',
        'down',
      ];
      for (const dir of directions) {
        const cap = dir.charAt(0).toUpperCase() + dir.slice(1);
        registerOnce(`workspace.focusPane${cap}`, `Focus Pane ${cap}`, () =>
          focusAdjacentPane(layout, dir),
        );
      }
    }
  } catch (error) {
    for (const id of registeredIds.splice(0)) {
      registry.unregister(id);
    }
    throw error;
  }

  const target =
    options.target ?? (typeof window !== 'undefined' ? window : undefined);
  let disposed = false;

  const onKeyDown = (raw: Event): void => {
    if (disposed || layout.isDestroyed) {
      dispose();
      return;
    }
    const event = raw as KeyboardEvent;
    if (event.defaultPrevented || isEditableTarget(event)) return;
    if (!event.ctrlKey || !event.shiftKey || event.altKey || event.metaKey) {
      return;
    }
    const commandId = codeToCommandId.get(event.code);
    if (!commandId) return;
    const handled = registry.execute(commandId, {
      layout: layout as StrelitLayout,
      event,
    });
    if (handled === true) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  if (target) {
    target.addEventListener('keydown', onKeyDown);
  }

  const onDestroy = (): void => {
    dispose();
  };
  if (!layout.isDestroyed) {
    layout.on('destroy', onDestroy);
  }

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    if (target) {
      target.removeEventListener('keydown', onKeyDown);
    }
    layout.off('destroy', onDestroy);
    for (const id of registeredIds.splice(0)) {
      registry.unregister(id);
    }
  };

  return dispose;
}
