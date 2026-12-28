import { afterEach, describe, expect, it, vi } from 'vitest';
import { VirtualLayout } from '../../src';

describe('Density geometry invalidation', () => {
  const layouts: VirtualLayout[] = [];

  afterEach(() => {
    for (const layout of layouts.splice(0)) {
      if (!layout.isDestroyed) {
        layout.destroy();
      }
    }
    document.documentElement.removeAttribute('data-strelit-density');
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  function createMountedLayout(width = 400, height = 300) {
    const container = document.createElement('div');
    container.style.width = `${width}px`;
    container.style.height = `${height}px`;
    document.body.appendChild(container);

    const rectingCalls: { width: number; height: number }[] = [];
    const layout = new VirtualLayout(
      container,
      (componentContainer) => {
        componentContainer.virtualRectingRequiredEvent = (
          _c,
          nextWidth,
          nextHeight,
        ) => {
          rectingCalls.push({ width: nextWidth, height: nextHeight });
        };
        return {
          component: { id: 'test-component' },
          virtual: true,
        };
      },
      () => {},
    );
    layouts.push(layout);
    layout.loadLayout({
      dimensions: { headerHeight: 20 },
      root: {
        type: 'stack',
        content: [
          {
            type: 'component',
            componentType: 'test',
            title: 'Test Panel',
          },
        ],
      },
    });

    const stackElement = container.querySelector('.lm_stack') as HTMLElement;
    const headerElement = stackElement.querySelector(
      ':scope > .lm_header',
    ) as HTMLElement;
    const componentElement = stackElement.querySelector(
      '.lm_items > *',
    ) as HTMLElement;

    const realGetComputedStyle = globalThis.getComputedStyle.bind(globalThis);
    vi.spyOn(globalThis, 'getComputedStyle').mockImplementation(
      (el, pseudo) => {
        const style = realGetComputedStyle(el, pseudo);
        if (el !== headerElement) {
          return style;
        }
        const densityHost = stackElement.closest('[data-strelit-density]');
        const density = densityHost?.getAttribute('data-strelit-density');
        const headerHeight =
          density === 'spacious'
            ? '32px'
            : density === 'compact'
              ? '18px'
              : '20px';
        return new Proxy(style, {
          get(target, prop) {
            if (prop === 'height') {
              return headerHeight;
            }
            const value = Reflect.get(target, prop, target);
            return typeof value === 'function' ? value.bind(target) : value;
          },
        });
      },
    );

    // Mock element size helpers via inline style / getBoundingClientRect
    Object.defineProperty(stackElement, 'offsetWidth', {
      configurable: true,
      get: () => width,
    });
    Object.defineProperty(stackElement, 'offsetHeight', {
      configurable: true,
      get: () => height,
    });
    Object.defineProperty(componentElement, 'offsetWidth', {
      configurable: true,
      get: () => Number.parseFloat(componentElement.style.width) || width,
    });
    Object.defineProperty(componentElement, 'offsetHeight', {
      configurable: true,
      get: () => Number.parseFloat(componentElement.style.height) || height,
    });
    stackElement.style.width = `${width}px`;
    stackElement.style.height = `${height}px`;

    return { container, layout, rectingCalls, componentElement };
  }

  async function flushMutations() {
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  it('recomputes component height and fires virtualRectingRequiredEvent when container density changes and is removed', async () => {
    const { container, rectingCalls, componentElement } = createMountedLayout(
      400,
      300,
    );
    rectingCalls.length = 0;

    container.setAttribute('data-strelit-density', 'spacious');
    await flushMutations();

    expect(componentElement.style.height).toBe('268px');
    expect(rectingCalls.at(-1)).toEqual({ width: 400, height: 268 });

    rectingCalls.length = 0;
    container.removeAttribute('data-strelit-density');
    await flushMutations();

    expect(componentElement.style.height).toBe('280px');
    expect(rectingCalls.at(-1)).toEqual({ width: 400, height: 280 });
  });

  it('observes data-strelit-density changes on document.documentElement', async () => {
    const { rectingCalls, componentElement } = createMountedLayout(400, 300);
    rectingCalls.length = 0;

    document.documentElement.setAttribute('data-strelit-density', 'compact');
    await flushMutations();

    expect(componentElement.style.height).toBe('282px');
    expect(rectingCalls.at(-1)).toEqual({ width: 400, height: 282 });
  });

  it('disconnects the density MutationObserver on destroy()', async () => {
    const { container, layout, rectingCalls } = createMountedLayout(400, 300);
    rectingCalls.length = 0;

    layout.destroy();

    expect(() => {
      container.setAttribute('data-strelit-density', 'spacious');
      document.documentElement.setAttribute('data-strelit-density', 'spacious');
    }).not.toThrow();
    await flushMutations();

    expect(rectingCalls).toHaveLength(0);
  });
});
