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
  const load = (
    l: StrelitLayout,
    ...s: [string, string?, SerializableValue?][]
  ) =>
    l.loadLayout({
      root: {
        type: ItemType.stack,
        content: s.map(([componentType, title, componentState]) => ({
          type: ItemType.component,
          componentType,
          title,
          componentState,
        })),
      },
    });
  const mk = (...titles: string[]) => {
    const l = new StrelitLayout(
      document.body.appendChild(document.createElement('div')),
    );
    layouts.push(l);
    l.registerComponentFactoryFunction('p', () => undefined);
    if (titles.length)
      load(l, ...titles.map((t) => ['p', t] as [string, string]));
    return l;
  };
  const send = (t: EventTarget, k: string, m: KeyboardEventInit = {}) =>
    t.dispatchEvent(
      new KeyboardEvent('keydown', { key: k, bubbles: true, ...m }),
    );

  afterEach(() => {
    for (const l of layouts.splice(0)) if (!l.isDestroyed) l.destroy();
    document.body.innerHTML = '';
  });

  it('LazyPanelRegistry handles lazy, virtual, dedupe, cancel, and sync errors', async () => {
    const l = mk();
    const onError = vi.fn();
    const reg = new LazyPanelRegistry({ onError });
    const d = (c: string, t: string) =>
      Object.assign(document.createElement('div'), {
        className: c,
        textContent: t,
      });
    reg.register({
      type: 'lazy',
      loader: (c, s) => {
        const n = d('lazy-ok', String((s as { v?: string })?.v ?? ''));
        c.element.appendChild(n);
        return { element: n };
      },
    });
    reg.register({
      type: 'vp',
      virtual: true,
      loader: async () => ({ rootHtmlElement: d('lazy-v', 'V') }),
    });
    reg.bindToLayout(l);
    load(l, ['lazy', 'L', { v: 'Ready' }], ['vp', 'VP']);
    await vi.waitFor(() => {
      expect(document.querySelector('.lazy-ok')?.textContent).toBe('Ready');
      expect(document.querySelector('.lazy-v')?.textContent).toBe('V');
    });
    let res!: (v: object) => void;
    let fail = true;
    const spy = vi.fn(() => new Promise<object>((r) => (res = r)));
    reg.register({ type: 'slow', loader: spy });
    reg.register({
      type: 'flaky',
      loader: () => {
        if (fail) throw new Error('boom');
        return { ok: true };
      },
    });
    const c = (i: number) =>
      l.rootItem!.contentItems[i] as unknown as {
        container: ComponentContainer;
        close(): void;
      };
    const p1 = reg.load('slow', c(0).container);
    expect(p1).toBe(reg.load('slow', c(0).container));
    expect(spy).toHaveBeenCalledTimes(1);
    c(0).close();
    res({ ok: true });
    expect(await p1).toBeUndefined();
    expect(await reg.load('flaky', c(0).container)).toBeUndefined();
    fail = false;
    expect(await reg.load('flaky', c(0).container)).toEqual({ ok: true });
    expect(onError).toHaveBeenCalledTimes(1);
    reg.destroy();
  });

  it('ClosedPanelHistory captures live state, retains on error, and restores', () => {
    expect(() => new ClosedPanelHistory({ maxEntries: 0 })).toThrow(RangeError);
    const h = new ClosedPanelHistory({ maxEntries: 2 });
    for (const x of ['a', 'b', 'c']) h.record({ componentType: x, title: x });
    expect(h.size).toBe(2);
    h.clear();
    expect(h.undo()).toBe(false);
    const l = mk();
    const states: unknown[] = [];
    let fail = false;
    l.registerComponentFactoryFunction('live', (c, s) => {
      if (fail) throw new Error('restore fail');
      states.push(s);
      c.stateRequestEvent = () => ({ live: 'new' });
    });
    h.attach(l);
    load(l, ['live', 'L', { live: 'old' }], ['live', 'K', {}]);
    const close = (i: number) =>
      (l.rootItem!.contentItems[i] as unknown as { close(): void }).close();
    close(0);
    fail = true;
    expect(() => h.undo()).toThrow('restore fail');
    fail = false;
    expect(h.undo()).toBe(true);
    expect(states[states.length - 1]).toEqual({ live: 'new' });
    close(1);
    close(0);
    expect(h.undo()).toBe(true);
    l.destroy();
    expect(h.undo()).toBe(false);
    h.destroy();
  });

  it('CommandRegistry routes main & popout shortcuts and editable boundaries', () => {
    const l = mk('First', 'Second'),
      pop = mk('Pop1');
    const h = new ClosedPanelHistory();
    h.attach(l);
    const onShortcut = vi.fn(),
      cmds = new CommandRegistry({ isMac: false, onShortcut });
    cmds.registerDefaultLayoutCommands(l, h);
    const popWin = new EventTarget() as unknown as Window;
    Object.defineProperty(l, 'openPopouts', {
      value: [{ getWindow: () => popWin, getStrelitInstance: () => pop }],
    });
    cmds.bindShortcuts(window, l);
    send(popWin, 'w', { ctrlKey: true });
    expect(pop.rootItem).toBeUndefined();
    expect(l.rootItem!.contentItems).toHaveLength(2);
    send(document.body.appendChild(document.createElement('input')), 'w', {
      ctrlKey: true,
    });
    expect(onShortcut).toHaveBeenCalledTimes(1);
    send(window, 'ArrowRight', { altKey: true });
    expect((l.focusedComponentItem as { title: string }).title).toBe('Second');
    send(window, 'w', { ctrlKey: true });
    send(window, 'T', { ctrlKey: true, shiftKey: true });
    expect(h.size).toBe(0);
    cmds.destroy();
    expect(cmds.execute('workspace.closeActiveTab')).toBe(false);
    h.destroy();
  });
});
