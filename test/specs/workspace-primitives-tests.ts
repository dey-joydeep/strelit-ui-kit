import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ClosedPanelHistory,
  CommandRegistry,
  type ComponentContainer,
  ItemType,
  LazyPanelRegistry,
  type SerializableValue,
  StrelitLayout,
} from '../../src';

describe('Workspace primitives', () => {
  const layouts: StrelitLayout[] = [];
  const comp = (t: string, title?: string, state?: SerializableValue) => ({
    type: ItemType.component,
    componentType: t,
    title,
    componentState: state,
  });
  const load = (l: StrelitLayout, ...items: ReturnType<typeof comp>[]) =>
    l.loadLayout({ root: { type: ItemType.stack, content: items } });
  const mk = (...items: ReturnType<typeof comp>[]): StrelitLayout => {
    const l = new StrelitLayout(
      document.body.appendChild(document.createElement('div')),
    );
    layouts.push(l);
    if (items.length) {
      l.registerComponentFactoryFunction('p', () => undefined);
      load(l, ...items);
    }
    return l;
  };
  const key = (k: string, mods: Partial<KeyboardEventInit> = {}) =>
    new KeyboardEvent('keydown', { key: k, bubbles: true, ...mods });

  afterEach(() => {
    for (const l of layouts.splice(0)) if (!l.isDestroyed) l.destroy();
    document.body.innerHTML = '';
  });

  it('LazyPanelRegistry registers, deduplicates, cancels stale loads, and reports errors', async () => {
    const l = mk();
    const onError = vi.fn();
    const reg = new LazyPanelRegistry({
      loadingMessage: 'Loading...',
      onError,
    });
    reg.register({
      type: 'lazy',
      loader: async (c, s) => {
        await Promise.resolve();
        const node = Object.assign(document.createElement('div'), {
          className: 'lazy-mounted',
          textContent: String(
            (s as { label?: string } | undefined)?.label ?? 'ok',
          ),
        });
        c.element.appendChild(node);
        return { element: node };
      },
    });
    expect(reg.has('lazy')).toBe(true);
    expect(reg.get('lazy')?.type).toBe('lazy');
    for (const bad of ['lazy', ' '])
      expect(() =>
        reg.register({ type: bad, loader: () => undefined }),
      ).toThrow();
    reg.bindToLayout(l);
    load(l, comp('lazy', 'L', { label: 'Ready' }));
    await vi.waitFor(() =>
      expect(document.querySelector('.lazy-mounted')?.textContent).toBe(
        'Ready',
      ),
    );
    expect(document.querySelector('.lm_lazy_loading')).toBeNull();
    expect(reg.unregister('lazy')).toBe(true);

    let res!: (v: object) => void;
    const spy = vi.fn(
      () =>
        new Promise<object>((r) => {
          res = r;
        }),
    );
    reg.register({ type: 'slow', loader: spy });
    l.registerComponentFactoryFunction('host', () => undefined);
    load(l, comp('host'));
    const item = l.rootItem!.contentItems[0] as unknown as {
      container: ComponentContainer;
      close(): void;
    };
    const p1 = reg.load('slow', item.container);
    expect(p1).toBe(reg.load('slow', item.container));
    expect(spy).toHaveBeenCalledTimes(1);
    item.close();
    res({ ok: true });
    expect(await p1).toBeUndefined();
    expect(onError).not.toHaveBeenCalled();

    reg.register({
      type: 'bad',
      loader: async () => {
        throw new Error('network failed');
      },
    });
    load(l, comp('bad'));
    await vi.waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
    expect(
      document.querySelector('.lm_lazy_error[role="alert"]')?.textContent,
    ).toContain('network failed');
    reg.destroy();
  });

  it('ClosedPanelHistory validates maxEntries, bounds history, and restores to stack or root', () => {
    for (const bad of [0, -1, Number.NaN])
      expect(() => new ClosedPanelHistory({ maxEntries: bad })).toThrow(
        RangeError,
      );
    const h = new ClosedPanelHistory({ maxEntries: 2 });
    for (const x of ['a', 'b', 'c']) h.record({ componentType: x, title: x });
    expect(h.size).toBe(2);
    h.clear();
    expect(h.undo()).toBe(false);
    const l = mk(comp('p', 'One', { id: 1 }), comp('p', 'Two', { id: 2 }));
    h.attach(l);
    const s = l.rootItem!;
    (s.contentItems[0] as unknown as { close(): void }).close();
    expect(h.undo()).toBe(true);
    expect((s.contentItems[0] as unknown as { title: string }).title).toBe(
      'One',
    );
    (s.contentItems[1] as unknown as { close(): void }).close();
    (s.contentItems[0] as unknown as { close(): void }).close();
    expect(h.undo()).toBe(true);
    expect(l.rootItem).toBeDefined();
    l.destroy();
    expect(h.undo()).toBe(false);
    h.destroy();
  });

  it('CommandRegistry routes shortcuts, respects editable focus boundaries, and cleans up on destroy', () => {
    const l = mk(comp('p', 'First'), comp('p', 'Second'));
    const h = new ClosedPanelHistory();
    h.attach(l);
    const onShortcut = vi.fn();
    const cmds = new CommandRegistry({ isMac: false, onShortcut });
    expect(cmds.registerDefaultLayoutCommands(l, h)).toContain(
      'workspace.undoClosePanel',
    );
    cmds.bindShortcuts(window, l);
    document.body
      .appendChild(document.createElement('input'))
      .dispatchEvent(key('w', { ctrlKey: true }));
    expect(onShortcut).not.toHaveBeenCalled();
    window.dispatchEvent(key('ArrowRight', { altKey: true }));
    expect(
      (l.focusedComponentItem as unknown as { title: string })?.title,
    ).toBe('Second');
    window.dispatchEvent(key('w', { ctrlKey: true }));
    expect(h.size).toBe(1);
    window.dispatchEvent(key('T', { ctrlKey: true, shiftKey: true }));
    expect(h.size).toBe(0);
    cmds.destroy();
    expect(cmds.execute('workspace.closeActiveTab')).toBe(false);
    onShortcut.mockClear();
    window.dispatchEvent(key('w', { ctrlKey: true }));
    expect(onShortcut).not.toHaveBeenCalled();
    h.destroy();
  });
});
