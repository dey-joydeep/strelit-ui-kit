import { runInNewContext } from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ClosedPanelHistory,
  CommandRegistry,
  type ComponentContainer,
  ItemType,
  type LazyPanelLoader,
  LazyPanelRegistry,
  type SerializableValue,
  StrelitLayout,
} from '../../src';

describe('Workspace primitives', () => {
  const ls: StrelitLayout[] = [];
  type S = SerializableValue;
  function cp(componentType: string, componentState?: S, title?: string) {
    return { type: ItemType.component, componentType, componentState, title };
  }
  const ld = (l: StrelitLayout, ...s: [string, string?, S?][]) => {
    const content = s.map(([t, ti, st]) => cp(t, st, ti));
    return l.loadLayout({ root: { type: ItemType.stack, content } });
  };
  const dv = (c = '', textContent = '', tag = 'div') =>
    Object.assign(document.createElement(tag), { className: c, textContent });
  const mk = (...t: string[]) => {
    const l = new StrelitLayout(document.body.appendChild(dv()));
    ls.push(l);
    l.registerComponentFactoryFunction('p', () => undefined);
    if (t.length) ld(l, ...t.map((x) => ['p', x] as [string, string]));
    return l;
  };
  type Itm = { container: ComponentContainer; close(): void };
  const itm = (l: StrelitLayout, i: number) =>
    l.rootItem!.contentItems[i] as unknown as Itm;
  const key = (t: EventTarget, k: string, m?: KeyboardEventInit) =>
    t.dispatchEvent(
      new KeyboardEvent('keydown', { key: k, bubbles: true, ...m }),
    );
  const vm = <T>(s: string) => runInNewContext(s) as Promise<T>;
  const popMock = (l: StrelitLayout, value: unknown[]) =>
    Object.defineProperty(l, 'openPopouts', { value, configurable: true });

  afterEach(() => {
    for (const l of ls.splice(0)) if (!l.isDestroyed) l.destroy();
    document.body.innerHTML = '';
  });

  it('LazyPanelRegistry handles lazy, virtual, dedupe, cancel, replacement, and sync errors', async () => {
    const l = mk(),
      onError = vi.fn(),
      r = new LazyPanelRegistry({ onError });
    let res!: (v: object) => void,
      fail = true;
    const spy = vi.fn(() => new Promise<object>((ok) => (res = ok)));
    const seen: unknown[] = [];
    const boom = () => {
      throw new Error('boom');
    };
    const add = (t: string, loader: LazyPanelLoader, virtual?: boolean) =>
      r.register({ type: t, loader, virtual });
    add('lazy', (c, s) => {
      const n = dv('lazy-ok', String((s as { v?: string })?.v ?? ''));
      return (c.element.appendChild(n), { element: n });
    });
    add('vp', async () => ({ rootHtmlElement: dv('lazy-v', 'V') }), true);
    add('slow', spy);
    add('flaky', () => (fail ? boom() : { ok: 1 }));
    add('vslow', spy, true);
    const iframe = document.body.appendChild(document.createElement('iframe'));
    const xEl = iframe.contentDocument!.createElement('div');
    xEl.className = 'v-next';
    xEl.textContent = 'N';
    expect(xEl).not.toBeInstanceOf(HTMLElement);
    add('vnext', () => ({ rootHtmlElement: xEl }), true);
    r.register({ type: 'titled', title: 'DefT', loader: () => ({ ok: 1 }) });
    add('rep', (_c, s) => (seen.push(s), new Promise(() => undefined)));
    const txt = (s: string) => document.querySelector(s)?.textContent;
    const cAt = (i: number) => itm(l, i).container;
    const c0 = () => cAt(0);
    const q = (s: string, c = c0()) => c.element.querySelector(s);
    r.bindToLayout(l);
    ld(l, ['titled'], ['titled', 'titled'], ['vslow']);
    await r.load('vnext', cAt(2));
    res({ rootHtmlElement: dv('v-stale', 'S') });
    expect([txt('.v-next'), txt('.v-stale')]).toEqual(['N', undefined]);
    expect([cAt(0).title, cAt(1).title]).toEqual(['DefT', 'titled']);
    cAt(1).replaceComponent(cp('titled'));
    expect(cAt(1).title).toBe('DefT');
    ld(l, ['lazy', 'L', { v: 'Ready' }], ['vp', 'VP']);
    await vi.waitFor(() => expect(txt('.lazy-v')).toBe('V'));
    expect(txt('.lazy-ok')).toBe('Ready');
    const p1 = r.load('slow', c0());
    expect(p1).toBe(r.load('slow', c0()));
    expect(spy).toHaveBeenCalledTimes(2);
    itm(l, 0).close();
    res({ ok: true });
    expect(await p1).toBeUndefined();
    expect(await r.load('flaky', c0())).toBeUndefined();
    fail = false;
    expect(await r.load('flaky', c0())).toEqual({ ok: 1 });
    expect(onError).toHaveBeenCalledTimes(1);
    ld(l, ['rep', 'R', { v: 1 }]);
    c0().replaceComponent(cp('rep', { v: 2 }));
    expect(q('.lm_lazy_loading')).not.toBeNull();
    c0().replaceComponent(cp('lazy'));
    expect([q('.lm_lazy_loading'), seen]).toEqual([null, [{ v: 1 }, { v: 2 }]]);
    fail = true;
    ld(l, ['vp', 'VP']);
    const offSpy = vi.spyOn(c0(), 'off');
    c0().replaceComponent(cp('flaky'));
    expect(offSpy).toHaveBeenCalled();
    await vi.waitFor(() => expect(q('.lm_lazy_error')).not.toBeNull());
    fail = false;
    expect(await r.load('flaky', c0())).toEqual({ ok: 1 });
    expect(q('.lm_lazy_error')).toBeNull();
    const spyReg = vi.spyOn(l, 'registerComponentFactoryFunction');
    l.destroy();
    const okFn = () => ({ ok: 1 });
    add('after', okFn);
    const l2 = mk();
    vi.spyOn(l2, 'registerComponentFactoryFunction').mockImplementationOnce(
      boom,
    );
    expect(() => r.bindToLayout(l2)).toThrow('boom');
    r.bindToLayout(l2);
    expect(spyReg).not.toHaveBeenCalled();
    r.unregister('after');
    expect(() => add('after', okFn, true)).toThrow(/virtual/);
    add('after', okFn);
    ld(l2, ['slow', 'S'], ['vp', 'V2']);
    const c2 = itm(l2, 0).container;
    const pSlow = r.load('slow', c2);
    await r.load('after', c2);
    res({ ok: true });
    expect(await pSlow).toBeUndefined();
    add('vmOk', () => vm('Promise.resolve({ ok: 2 })'));
    add('vmErr', () => vm('Promise.reject(new Error("vm"))'));
    const pVm = r.load('vmOk', c2);
    expect(pVm).toBe(r.load('vmOk', c2));
    expect(await pVm).toEqual({ ok: 2 });
    expect(await r.load('vmErr', c2)).toBeUndefined();
    expect(onError).toHaveBeenCalledTimes(3);
    void r.load('rep', c2);
    expect(q('.lm_lazy_loading', c2)).not.toBeNull();
    r.destroy();
    expect(q('.lm_lazy_loading', c2)).toBeNull();
  });

  it('replaces only the previously mounted virtual root after a successful reload', async () => {
    const layout = mk();
    const registry = new LazyPanelRegistry();
    const first = dv('first-root');
    const next = dv('next-root');
    registry.register({
      type: 'first',
      virtual: true,
      loader: () => ({ rootHtmlElement: first }),
    });
    registry.register({
      type: 'next',
      virtual: true,
      loader: async () => ({ rootHtmlElement: next }),
    });
    registry.register({
      type: 'broken',
      virtual: true,
      loader: () => {
        throw new Error('reload failed');
      },
    });
    registry.bindToLayout(layout);
    ld(layout, ['first']);

    const container = itm(layout, 0).container;
    const host = first.parentElement!;
    const unrelated = host.appendChild(dv('unrelated'));
    await registry.load('broken', container);
    expect(first.parentElement).toBe(host);

    await registry.load('next', container);
    expect(first.parentElement).toBeNull();
    expect(next.parentElement).toBe(host);
    expect(Array.from(host.children)).toEqual([next, unrelated]);
    await registry.load('next', container);
    expect(Array.from(host.children)).toEqual([next, unrelated]);
    registry.destroy();
  });
  it('removes settled lazy errors on binding release and registry destruction', async () => {
    const layout = mk();
    let duringFormat: (() => void) | undefined;
    const registry = new LazyPanelRegistry({
      errorMessage: () => {
        duringFormat?.();
        return 'load failed';
      },
    });
    registry.register({
      type: 'broken',
      loader: () => Promise.reject(new Error('loader failed')),
    });
    registry.bindToLayout(layout);
    ld(layout, ['broken']);
    const container = itm(layout, 0).container;
    const alert = () => container.element.querySelector('.lm_lazy_error');

    await registry.load('broken', container);
    expect(alert()?.getAttribute('role')).toBe('alert');
    container.replaceComponent(cp('p'));
    expect(alert()).toBeNull();

    duringFormat = () => container.replaceComponent(cp('p'));
    await registry.load('missing', container);
    expect(alert()).toBeNull();
    duringFormat = undefined;

    itm(layout, 0).close();
    await registry.load('missing', container);
    expect(alert()).toBeNull();

    ld(layout, ['p']);
    const remaining = itm(layout, 0).container;
    await registry.load('missing', remaining);
    expect(remaining.element.querySelector('.lm_lazy_error')).not.toBeNull();
    registry.destroy();
    expect(remaining.element.querySelector('.lm_lazy_error')).toBeNull();
  });
  it('ClosedPanelHistory captures live state, preserves null, retains on error, and restores', () => {
    expect(() => new ClosedPanelHistory({ maxEntries: 0 })).toThrow(RangeError);
    const h = new ClosedPanelHistory({ maxEntries: 2 });
    for (const x of ['a', 'b', 'c']) h.record({ componentType: x, title: x });
    expect([h.size, h.canUndo, h.undo()]).toEqual([2, false, false]);
    h.clear();
    const l = mk(),
      states: unknown[] = [];
    let fail = false;
    l.registerComponentFactoryFunction('live', (c, s) => {
      if (fail) throw new Error('restore fail');
      states.push(s);
      c.stateRequestEvent = () => ({ live: 'new' });
    });
    const d1 = h.attach(l),
      popClose = vi.fn();
    popMock(l, [{ close: popClose, destroy: vi.fn() }]);
    const content = [cp('live', { live: 'old' }, 'L'), cp('live', {}, 'K')];
    const root = { type: ItemType.stack, content };
    l.loadLayout({ settings: { reorderEnabled: false }, root });
    itm(l, 0).close();
    fail = true;
    expect(() => h.undo()).toThrow('restore fail');
    fail = false;
    expect([h.undo(), states.at(-1)]).toEqual([true, { live: 'new' }]);
    [1, 0].forEach((i) => itm(l, i).close());
    expect(h.undo()).toBe(true);
    expect(l.layoutConfig.settings.reorderEnabled).toBe(false);
    expect(popClose).not.toHaveBeenCalled();
    ld(l, ['live', 'N', { old: true }]);
    itm(l, 0).container.stateRequestEvent = () => null;
    itm(l, 0).close();
    expect([h.undo(), states.at(-1)]).toEqual([true, null]);
    d1();
    h.record({ componentType: 'x', title: 'x' });
    expect(h.canUndo).toBe(false);
    h.clear();
    const l2 = mk('P1', 'P2');
    const wo = vi.spyOn(window, 'open').mockReturnValueOnce({
      closed: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    } as unknown as Window);
    h.attach(l2);
    (itm(l2, 0) as unknown as { popout(): void }).popout();
    wo.mockRestore();
    expect([h.size, h.canUndo]).toEqual([0, false]);
    itm(l2, 0).close();
    expect(h.undo()).toBe(true);
    [l, l2].forEach((x) => x.destroy());
    expect([h.undo(), h.canUndo]).toEqual([false, false]);
    h.destroy();
  });

  it('closes a panel even when its history state provider throws', () => {
    const layout = mk('Broken', 'Remaining');
    const history = new ClosedPanelHistory();
    history.attach(layout);
    const broken = itm(layout, 0);
    const error = new Error('state provider failed');
    const report = vi.spyOn(console, 'error').mockImplementation(() => {});
    broken.container.stateRequestEvent = () => {
      throw error;
    };

    expect(() => broken.close()).not.toThrow();
    expect(layout.rootItem!.contentItems).toHaveLength(1);
    expect(itm(layout, 0).container.title).toBe('Remaining');
    expect(history.size).toBe(0);
    expect(report).toHaveBeenCalledWith(
      'Failed to capture closed panel state',
      error,
    );
    history.destroy();
  });
  it('releases a virtual binding when its default title observer throws', () => {
    const layout = mk();
    const registry = new LazyPanelRegistry();
    const root = dv('failed-title-root');
    const released = vi.fn();
    const error = new Error('title observer failed');
    registry.register({
      type: 'with-title',
      title: 'Default',
      virtual: true,
      loader: (container) => {
        container.on('beforeComponentRelease', released);
        container.parent.on('titleChanged', () => {
          throw error;
        });
        return { rootHtmlElement: root };
      },
    });
    registry.bindToLayout(layout);
    expect(() => layout.addComponent('with-title')).toThrow(error);
    expect(released).toHaveBeenCalledOnce();
    expect(root.isConnected).toBe(false);
    registry.destroy();
  });

  it('does not capture the previous workspace on layout replacement', () => {
    const layout = mk('A', 'B');
    const history = new ClosedPanelHistory({ maxEntries: 1 });
    history.attach(layout);
    itm(layout, 0).close();
    ld(layout, ['p', 'New workspace']);
    expect(history.size).toBe(1);
    expect(history.undo()).toBe(true);
    expect(
      layout.rootItem!.contentItems.map(
        (item) => (item as unknown as Itm).container.title,
      ),
    ).toEqual(['A', 'New workspace']);
    history.destroy();
  });

  it('preflights factory name collisions before writing a descriptor batch', () => {
    const registry = new LazyPanelRegistry();
    const layout = mk();
    registry.register({ type: 'new', loader: () => undefined });
    registry.register({ type: 'p', loader: () => undefined });
    expect(() => registry.bindToLayout(layout)).toThrow(/already registered/i);
    expect(layout.getRegisteredComponentTypeNames()).toEqual(['p']);
    registry.destroy();

    const multi = new LazyPanelRegistry();
    const first = mk();
    multi.bindToLayout(first);
    multi.bindToLayout(layout);
    layout.registerComponentFactoryFunction('collision', () => undefined);
    expect(() =>
      multi.register({ type: 'collision', loader: () => undefined }),
    ).toThrow(/already registered/i);
    expect(multi.has('collision')).toBe(false);
    expect(first.getRegisteredComponentTypeNames()).not.toContain('collision');
    multi.destroy();
  });

  it('preserves a closure recorded during Undo and rejects nested Undo', () => {
    const layout = mk();
    const history = new ClosedPanelHistory();
    let closeDuringRestore = false;
    layout.registerComponentFactoryFunction('restored', () => {
      if (closeDuringRestore) {
        closeDuringRestore = false;
        itm(layout, 0).close();
        expect(history.undo()).toBe(false);
      }
    });
    history.attach(layout);
    ld(layout, ['p', 'B'], ['restored', 'A'], ['p', 'Keep']);
    itm(layout, 1).close();
    closeDuringRestore = true;
    expect(history.undo()).toBe(true);
    expect(history.size).toBe(1);
    expect(history.undo()).toBe(true);
    expect(
      layout.rootItem!.contentItems.map(
        (item) => (item as unknown as Itm).container.title,
      ),
    ).toEqual(['B', 'Keep', 'A']);
    history.destroy();
  });
  it.each([0, 1])(
    'cleans a failed Undo binding at index %i when its stack closes',
    (index) => {
      const layout = mk();
      const history = new ClosedPanelHistory();
      const releaseFailedRestore = vi.fn();
      let closeDestination = false;
      layout.registerComponentFactoryFunction('restored', (container) => {
        if (!closeDestination) return;
        closeDestination = false;
        container.on('beforeComponentRelease', releaseFailedRestore);
        itm(layout, 0).close();
      });
      history.attach(layout);
      const tabs: [string, string][] = [['p', 'B']];
      tabs.splice(index, 0, ['restored', 'A']);
      ld(layout, ...tabs);
      itm(layout, index).close();
      closeDestination = true;

      expect(() => history.undo()).toThrow(/stack was destroyed/i);
      expect(releaseFailedRestore).toHaveBeenCalledOnce();
      expect(layout.rootItem).toBeUndefined();
      expect(history.size).toBe(2);
      expect(history.undo()).toBe(true);
      expect(history.undo()).toBe(true);
      expect(
        layout.rootItem!.contentItems.map(
          (item) => (item as unknown as Itm).container.title,
        ),
      ).toEqual(tabs.map(([, title]) => title));
      history.destroy();
    },
  );
  it('reports throwing command predicates and evaluates matching predicates once', () => {
    const target = dv();
    const onError = vi.fn();
    const registry = new CommandRegistry({ onError, isMac: false });
    const error = new Error('predicate failed');
    const rejected = vi.fn();
    const when = vi.fn(() => true);
    const execute = vi.fn();
    registry.register({
      id: 'broken',
      shortcut: 'X',
      when: () => {
        throw error;
      },
      execute: rejected,
    });
    registry.register({
      id: 'no-result',
      shortcut: 'X',
      when: vi.fn<() => boolean>(),
      execute: rejected,
    });
    registry.register({ id: 'fallback', shortcut: 'X', when, execute });
    registry.bindShortcuts(target);

    expect(registry.execute('broken')).toBe(false);
    expect(onError).toHaveBeenCalledExactlyOnceWith(error, 'broken');
    key(target, 'x');
    expect(onError).toHaveBeenCalledTimes(2);
    expect(onError).toHaveBeenLastCalledWith(error, 'broken');
    expect(rejected).not.toHaveBeenCalled();
    expect(when).toHaveBeenCalledOnce();
    expect(execute).toHaveBeenCalledOnce();
    registry.destroy();
  });

  it('ignores keyboard events without a key', () => {
    const target = dv();
    const registry = new CommandRegistry();
    const execute = vi.fn();
    registry.register({ id: 'keyed', shortcut: 'X', execute });
    registry.bindShortcuts(target);

    target.dispatchEvent(new Event('keydown', { cancelable: true }));
    expect(execute).not.toHaveBeenCalled();
    registry.destroy();
  });
  it('CommandRegistry routes main & popout shortcuts and editable boundaries', async () => {
    const l = mk('First', 'Second'),
      pop = mk('Pop1'),
      h = new ClosedPanelHistory();
    h.attach(l);
    const onShortcut = vi.fn(),
      onError = vi.fn();
    const cmds = new CommandRegistry({ isMac: false, onShortcut, onError });
    cmds.registerDefaultLayoutCommands(l, h);
    const popWin = new EventTarget() as unknown as Window;
    popMock(l, [{ getWindow: () => popWin, getStrelitInstance: () => pop }]);
    cmds.bindShortcuts(window, l);
    const cw = { ctrlKey: true };
    key(popWin, 'w', cw);
    expect(pop.rootItem).toBeUndefined();
    expect(l.rootItem!.contentItems).toHaveLength(2);
    key(document.body.appendChild(dv('', '', 'input')), 'w', cw);
    const sh = document.body.appendChild(dv()).attachShadow({ mode: 'open' });
    key(sh.appendChild(dv('', '', 'input')), 'w', { ...cw, composed: true });
    expect(onShortcut).toHaveBeenCalledTimes(1);
    key(window, 'ArrowRight', { altKey: true });
    expect(l.focusedComponentItem?.title).toBe('Second');
    key(window, 'w', cw);
    key(window, 'T', { ctrlKey: true, shiftKey: true });
    const rej = 'Promise.reject(new Error("x"))';
    cmds.register({ id: 'tf', execute: () => vm('Promise.resolve(false)') });
    cmds.register({ id: 'tr', execute: () => vm(rej) });
    cmds.register({ id: 'af', shortcut: 'Alt+X', execute: async () => false });
    key(window, 'x', { altKey: true });
    const last = () => onShortcut.mock.lastCall?.[0];
    await vi.waitFor(() => expect(last()?.handled).toBe(false));
    expect(last()?.commandId).toBe('af');
    expect(await cmds.execute('tf')).toBe(false);
    expect(await cmds.execute('tr')).toBe(false);
    expect(onError).toHaveBeenCalledTimes(1);
    cmds.destroy();
    expect(h.size).toBe(0);
    expect(cmds.execute('workspace.closeActiveTab')).toBe(false);
    h.destroy();
  });
});
