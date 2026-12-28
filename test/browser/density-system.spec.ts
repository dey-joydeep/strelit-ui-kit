import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import autoprefixer from 'autoprefixer';
import postcss from 'postcss';

const less = createRequire(resolve('package.json'))('less') as {
  render: (
    input: string,
    opts?: { filename?: string },
  ) => Promise<{ css: string }>;
};

async function compileLess(relativePath: string): Promise<string> {
  const fullPath = resolve(relativePath);
  const { css } = await less.render(readFileSync(fullPath, 'utf8'), {
    filename: fullPath,
  });
  const result = await postcss([autoprefixer]).process(css, { from: fullPath });
  return result.css;
}

const SCREENSHOT_DIR = resolve('.tmp/density-screenshots');

const DENSITY_MODES = ['compact', 'comfortable', 'spacious'] as const;
const EXPECTED_HEADER_HEIGHT = {
  compact: 18,
  comfortable: 20,
  spacious: 32,
} as const;

const THEME_NAMES = [
  'light',
  'dark',
  'borderless-dark',
  'soda',
  'translucent',
] as const;

interface DensityMetrics {
  headerHeight: number;
  tabFontSize: number;
  tabPaddingLeft: number;
  tabPaddingRight: number;
  tabMarginRight: number;
  controlWidth: number;
  controlHeight: number;
  closeWidth: number;
  closeHeight: number;
  splitterSize: number;
  dropdownTop: number;
  clippedControls: number;
  clippedCloseButtons: number;
  overlappingTitles: number;
  overlappingTabs: number;
  controlsOverlapsTabs: number;
  overflowingStacks: number;
  rowTopDiff: number;
}

test('applies compact, comfortable, and spacious density modes cleanly without clipping or overlap', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await expect(page.locator('.lm_strelit.lm_root.lm_item')).toBeVisible();
  await expect(page.locator('.lm_tab').first()).toBeVisible();

  const readMetrics = (): Promise<DensityMetrics> =>
    page.evaluate(() => {
      const num = (value: string) => Number.parseFloat(value);
      const header = document.querySelector('.lm_header');
      const tab =
        document.querySelector('.lm_tab.lm_active') ??
        document.querySelector('.lm_tab');
      const control = document.querySelector('.lm_header .lm_controls > *');
      const closeBtn = document.querySelector('.lm_tab .lm_close_tab');
      const dropdown = document.querySelector('.lm_tabdropdown_list');
      const vSplitter = document.querySelector('.lm_splitter.lm_vertical');
      const hSplitter = document.querySelector('.lm_splitter.lm_horizontal');

      const tabStyle = tab ? getComputedStyle(tab) : undefined;
      const controlStyle = control ? getComputedStyle(control) : undefined;
      const closeStyle = closeBtn ? getComputedStyle(closeBtn) : undefined;
      const dropdownStyle = dropdown ? getComputedStyle(dropdown) : undefined;

      let splitterSize = 0;
      if (vSplitter) {
        const afterH = num(getComputedStyle(vSplitter, '::after').height);
        splitterSize =
          Number.isFinite(afterH) && afterH > 0
            ? afterH
            : vSplitter.getBoundingClientRect().height;
      } else if (hSplitter) {
        const afterW = num(getComputedStyle(hSplitter, '::after').width);
        splitterSize =
          Number.isFinite(afterW) && afterW > 0
            ? afterW
            : hSplitter.getBoundingClientRect().width;
      }

      let clippedControls = 0;
      for (const h of document.querySelectorAll('.lm_stack .lm_header')) {
        const hr = h.getBoundingClientRect();
        if (hr.width === 0 || hr.height === 0) continue;
        for (const c of h.querySelectorAll('.lm_controls > *')) {
          const cr = c.getBoundingClientRect();
          if (cr.width === 0 || cr.height === 0) continue;
          if (cr.top < hr.top - 1 || cr.bottom > hr.bottom + 1) {
            clippedControls += 1;
          }
        }
      }

      let clippedCloseButtons = 0;
      let overlappingTitles = 0;
      for (const t of document.querySelectorAll('.lm_tabs .lm_tab')) {
        const tr = t.getBoundingClientRect();
        if (tr.width === 0 || tr.height === 0) continue;
        const cb = t.querySelector('.lm_close_tab');
        const title = t.querySelector('.lm_title');
        if (cb) {
          const cr = cb.getBoundingClientRect();
          if (cr.width > 0 && cr.height > 0) {
            if (
              cr.top < tr.top - 1 ||
              cr.bottom > tr.bottom + 1 ||
              cr.right > tr.right + 1 ||
              cr.left < tr.left - 1
            ) {
              clippedCloseButtons += 1;
            }
            if (title) {
              const lr = title.getBoundingClientRect();
              if (lr.width > 0 && lr.right > cr.left + 1) {
                overlappingTitles += 1;
              }
            }
          }
        }
      }

      let overlappingTabs = 0;
      for (const tabsContainer of document.querySelectorAll('.lm_tabs')) {
        const tabs = Array.from(tabsContainer.querySelectorAll('.lm_tab'))
          .map((el) => el.getBoundingClientRect())
          .filter((r) => r.width > 0 && r.height > 0)
          .sort((a, b) => a.left - b.left);
        for (let i = 0; i < tabs.length - 1; i += 1) {
          if (tabs[i].right > tabs[i + 1].left + 1) {
            overlappingTabs += 1;
          }
        }
      }

      let controlsOverlapsTabs = 0;
      for (const h of document.querySelectorAll('.lm_stack .lm_header')) {
        const tabsContainer = h.querySelector(':scope > .lm_tabs');
        const controlsContainer = h.querySelector(':scope > .lm_controls');
        if (!tabsContainer || !controlsContainer) continue;
        const ctr = controlsContainer.getBoundingClientRect();
        if (ctr.width === 0 || ctr.height === 0) continue;
        const tabsRect = tabsContainer.getBoundingClientRect();
        if (tabsRect.right > ctr.left + 1) {
          controlsOverlapsTabs += 1;
        }
        for (const t of tabsContainer.querySelectorAll('.lm_tab')) {
          const tr = t.getBoundingClientRect();
          if (tr.width === 0 || tr.height === 0) continue;
          const visibleRight = Math.min(tr.right, tabsRect.right);
          if (visibleRight > ctr.left + 1) {
            controlsOverlapsTabs += 1;
          }
        }
      }

      let overflowingStacks = 0;
      for (const stack of document.querySelectorAll('.lm_stack')) {
        const sr = stack.getBoundingClientRect();
        if (sr.width === 0 || sr.height === 0) continue;
        const h = stack.querySelector(':scope > .lm_header');
        const it = stack.querySelector(':scope > .lm_items');
        if (!h || !it) continue;
        const hr = h.getBoundingClientRect();
        const ir = it.getBoundingClientRect();
        if (hr.height + ir.height > sr.height + 1) {
          overflowingStacks += 1;
        }
      }

      const fntsStack = document
        .querySelector('.lm_tab[title="Fnts 100"]')
        ?.closest('.lm_stack');
      const comp1Stack = document
        .querySelector('.lm_tab[title="comp 1"]')
        ?.closest('.lm_stack');
      if (!fntsStack || !comp1Stack) {
        throw new Error(
          'Expected both "Fnts 100" and "comp 1" stacks to be rendered',
        );
      }
      const rowTopDiff = Math.abs(
        fntsStack.getBoundingClientRect().top -
          comp1Stack.getBoundingClientRect().top,
      );

      return {
        headerHeight: header ? header.getBoundingClientRect().height : 0,
        tabFontSize: tabStyle ? num(tabStyle.fontSize) : 0,
        tabPaddingLeft: tabStyle ? num(tabStyle.paddingLeft) : 0,
        tabPaddingRight: tabStyle ? num(tabStyle.paddingRight) : 0,
        tabMarginRight: tabStyle ? num(tabStyle.marginRight) : 0,
        controlWidth: controlStyle ? num(controlStyle.width) : 0,
        controlHeight: controlStyle ? num(controlStyle.height) : 0,
        closeWidth: closeStyle ? num(closeStyle.width) : 0,
        closeHeight: closeStyle ? num(closeStyle.height) : 0,
        splitterSize,
        dropdownTop: dropdownStyle ? num(dropdownStyle.top) : 0,
        clippedControls,
        clippedCloseButtons,
        overlappingTitles,
        overlappingTabs,
        controlsOverlapsTabs,
        overflowingStacks,
        rowTopDiff,
      };
    });

  const baseline = await readMetrics();
  expect(baseline.headerHeight).toBe(20);
  expect(baseline.tabFontSize).toBe(12);
  expect(baseline.tabPaddingLeft).toBe(10);
  expect(baseline.tabPaddingRight).toBe(25);
  expect(baseline.dropdownTop).toBe(20);
  expect(baseline.rowTopDiff).toBeLessThanOrEqual(1);

  mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const results = new Map<string, DensityMetrics>();

  for (const mode of DENSITY_MODES) {
    await page.evaluate((density) => {
      document.documentElement.setAttribute('data-strelit-density', density);
    }, mode);
    await page.evaluate(
      () =>
        new Promise<void>((resolveFrame) => {
          requestAnimationFrame(() =>
            requestAnimationFrame(() => resolveFrame()),
          );
        }),
    );

    const metrics = await readMetrics();
    results.set(mode, metrics);

    expect(metrics.clippedControls, `${mode} clipped controls`).toBe(0);
    expect(metrics.clippedCloseButtons, `${mode} clipped close buttons`).toBe(
      0,
    );
    expect(metrics.overlappingTitles, `${mode} overlapping titles`).toBe(0);
    expect(metrics.overlappingTabs, `${mode} overlapping tabs`).toBe(0);
    expect(
      metrics.controlsOverlapsTabs,
      `${mode} tabs overlapping controls`,
    ).toBe(0);
    expect(metrics.overflowingStacks, `${mode} overflowing stacks`).toBe(0);
    expect(metrics.rowTopDiff, `${mode} top row alignment`).toBeLessThanOrEqual(
      1,
    );

    if (testInfo.project.name === 'chromium') {
      await page.screenshot({
        path: resolve(SCREENSHOT_DIR, `${mode}.png`),
      });
    }
  }

  const compact = results.get('compact')!;
  const comfortable = results.get('comfortable')!;
  const spacious = results.get('spacious')!;

  expect(compact.headerHeight).toBe(18);
  expect(comfortable.headerHeight).toBe(20);
  expect(spacious.headerHeight).toBe(32);

  expect(compact.tabFontSize).toBeLessThan(comfortable.tabFontSize);
  expect(comfortable.tabFontSize).toBeLessThan(spacious.tabFontSize);
  expect(compact.tabPaddingLeft).toBeLessThan(comfortable.tabPaddingLeft);
  expect(comfortable.tabPaddingLeft).toBeLessThan(spacious.tabPaddingLeft);
  expect(compact.tabPaddingRight).toBeLessThan(comfortable.tabPaddingRight);
  expect(comfortable.tabPaddingRight).toBeLessThan(spacious.tabPaddingRight);
  expect(compact.tabMarginRight).toBeLessThan(comfortable.tabMarginRight);
  expect(comfortable.tabMarginRight).toBeLessThan(spacious.tabMarginRight);
  expect(compact.controlWidth).toBeLessThan(comfortable.controlWidth);
  expect(comfortable.controlWidth).toBeLessThan(spacious.controlWidth);
  expect(compact.closeWidth).toBeLessThan(comfortable.closeWidth);
  expect(comfortable.closeWidth).toBeLessThan(spacious.closeWidth);
  expect(compact.splitterSize).toBeLessThan(comfortable.splitterSize);
  expect(comfortable.splitterSize).toBeLessThan(spacious.splitterSize);
  expect(compact.dropdownTop).toBe(18);
  expect(comfortable.dropdownTop).toBe(20);
  expect(spacious.dropdownTop).toBe(32);

  // Removing the attribute restores baseline values
  await page.evaluate(() => {
    document.documentElement.removeAttribute('data-strelit-density');
  });
  const restored = await readMetrics();
  expect(restored.headerHeight).toBe(baseline.headerHeight);
  expect(restored.tabFontSize).toBe(baseline.tabFontSize);
  expect(restored.tabPaddingLeft).toBe(baseline.tabPaddingLeft);
  expect(restored.tabPaddingRight).toBe(baseline.tabPaddingRight);
  expect(restored.dropdownTop).toBe(baseline.dropdownTop);
});

test('cascades density tokens cleanly across all 5 compiled themes', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await expect(page.locator('.lm_tab').first()).toBeVisible();

  const baseCss = await compileLess('src/less/strelit-base.less');

  // Remove the Vite-injected Strelit base/theme styles so each theme loads cleanly
  await page.evaluate(() => {
    for (const styleEl of document.querySelectorAll('style')) {
      const id = styleEl.getAttribute('data-vite-dev-id') ?? '';
      if (
        id.includes('strelit-base') ||
        id.includes('strelit-light-theme') ||
        styleEl.textContent?.includes('.lm_header')
      ) {
        styleEl.remove();
      }
    }
  });

  for (const theme of THEME_NAMES) {
    const themeCss = await compileLess(
      `src/less/themes/strelit-${theme}-theme.less`,
    );
    await page.evaluate(
      ({ base, themeText }) => {
        document.getElementById('density-test-base')?.remove();
        document.getElementById('density-test-theme')?.remove();
        const b = document.createElement('style');
        b.id = 'density-test-base';
        b.textContent = base;
        document.head.appendChild(b);
        const t = document.createElement('style');
        t.id = 'density-test-theme';
        t.textContent = themeText;
        document.head.appendChild(t);
      },
      { base: baseCss, themeText: themeCss },
    );

    for (const mode of DENSITY_MODES) {
      await page.evaluate((density) => {
        document.documentElement.setAttribute('data-strelit-density', density);
      }, mode);
      await page.evaluate(
        () =>
          new Promise<void>((resolveFrame) => {
            requestAnimationFrame(() =>
              requestAnimationFrame(() => resolveFrame()),
            );
          }),
      );

      const check = await page.evaluate(() => {
        const header = document.querySelector('.lm_stack .lm_header');
        if (!header) {
          throw new Error('Expected at least one stack header');
        }
        let controlsOverlapsTabs = 0;
        let overflowingStacks = 0;
        for (const stack of document.querySelectorAll('.lm_stack')) {
          const sr = stack.getBoundingClientRect();
          if (sr.width === 0 || sr.height === 0) continue;
          const h = stack.querySelector(':scope > .lm_header');
          const it = stack.querySelector(':scope > .lm_items');
          if (!h || !it) continue;
          const hr = h.getBoundingClientRect();
          const ir = it.getBoundingClientRect();
          if (hr.height + ir.height > sr.height + 1) {
            overflowingStacks += 1;
          }
          const tabs = h.querySelector(':scope > .lm_tabs');
          const controls = h.querySelector(':scope > .lm_controls');
          if (tabs && controls) {
            const ctr = controls.getBoundingClientRect();
            const tabsRect = tabs.getBoundingClientRect();
            if (
              ctr.width > 0 &&
              ctr.height > 0 &&
              tabsRect.right > ctr.left + 1
            ) {
              controlsOverlapsTabs += 1;
            }
          }
        }
        return {
          headerHeight: header.getBoundingClientRect().height,
          controlsOverlapsTabs,
          overflowingStacks,
        };
      });

      expect(check.headerHeight, `${theme}/${mode} header height`).toBe(
        EXPECTED_HEADER_HEIGHT[mode],
      );
      expect(
        check.controlsOverlapsTabs,
        `${theme}/${mode} tab/controls overlap`,
      ).toBe(0);
      expect(
        check.overflowingStacks,
        `${theme}/${mode} overflowing stacks`,
      ).toBe(0);

      // Verify splitter outer hit area is transparent and ::after paints theme color at density size
      const splitterLocator = page.locator('.lm_splitter').first();
      const splitterBox = await splitterLocator.boundingBox();
      expect(splitterBox, `${theme}/${mode} splitter bounds`).not.toBeNull();
      await page.mouse.move(
        splitterBox!.x + splitterBox!.width / 2,
        splitterBox!.y + splitterBox!.height / 2,
      );
      await page.waitForTimeout(250);

      const expectedSplitterSize =
        mode === 'compact' ? 3 : mode === 'comfortable' ? 5 : 8;
      const splitterCheck = await page.evaluate(() => {
        const s = document.querySelector('.lm_splitter');
        if (!s) {
          throw new Error('Expected at least one .lm_splitter');
        }
        const isVertical = s.classList.contains('lm_vertical');
        const outerBg = getComputedStyle(s).backgroundColor;
        const afterStyle = getComputedStyle(s, '::after');
        const afterBg = afterStyle.backgroundColor;
        const afterSize = Number.parseFloat(
          isVertical ? afterStyle.height : afterStyle.width,
        );
        return { outerBg, afterBg, afterSize };
      });
      expect(
        splitterCheck.outerBg,
        `${theme}/${mode} splitter outer background must be transparent`,
      ).toBe('rgba(0, 0, 0, 0)');
      expect(
        splitterCheck.afterBg,
        `${theme}/${mode} splitter ::after background on hover must be painted`,
      ).not.toBe('rgba(0, 0, 0, 0)');
      expect(
        splitterCheck.afterSize,
        `${theme}/${mode} splitter ::after thickness`,
      ).toBe(expectedSplitterSize);

      if (testInfo.project.name === 'chromium') {
        if (theme === 'dark' && mode === 'spacious') {
          await page.mouse.move(10, 10);
          await page.waitForTimeout(250);
          await page.screenshot({
            path: resolve(SCREENSHOT_DIR, 'theme-dark-spacious.png'),
          });
        } else if (theme === 'soda' && mode === 'compact') {
          await page.mouse.move(10, 10);
          await page.waitForTimeout(250);
          await page.screenshot({
            path: resolve(SCREENSHOT_DIR, 'theme-soda-compact.png'),
          });
        } else if (theme === 'light' && mode === 'compact') {
          await page.screenshot({
            path: resolve(SCREENSHOT_DIR, 'splitter-hover-compact.png'),
          });
        } else if (theme === 'light' && mode === 'spacious') {
          await page.screenshot({
            path: resolve(SCREENSHOT_DIR, 'splitter-hover-spacious.png'),
          });
        }
      }
    }
  }
});

test('aligns bottom, left, and right headers and dropdown offsets across densities', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await expect(page.locator('.lm_tab').first()).toBeVisible();
  mkdirSync(SCREENSHOT_DIR, { recursive: true });

  for (const position of ['bottom', 'left', 'right'] as const) {
    await page.selectOption('#headerPositionSelect', position);
    if (position !== 'top') {
      await expect(
        page.locator(`#layoutContainer .lm_stack.lm_${position}`),
      ).toHaveCount(5);
    }

    for (const mode of DENSITY_MODES) {
      await page.evaluate((density) => {
        document.documentElement.setAttribute('data-strelit-density', density);
      }, mode);
      await page.evaluate(
        () =>
          new Promise<void>((resolveFrame) => {
            requestAnimationFrame(() =>
              requestAnimationFrame(() => resolveFrame()),
            );
          }),
      );

      const check = await page.evaluate((pos) => {
        const num = (value: string) => Number.parseFloat(value);
        const isSide = pos === 'left' || pos === 'right';
        let overflowingStacks = 0;
        let controlsOverlapsTabs = 0;
        let clippedControls = 0;
        let headerSizes: number[] = [];
        let dropdownOffsets: number[] = [];

        for (const stack of document.querySelectorAll('.lm_stack')) {
          const sr = stack.getBoundingClientRect();
          if (sr.width === 0 || sr.height === 0) continue;
          const h = stack.querySelector(':scope > .lm_header');
          const it = stack.querySelector(':scope > .lm_items');
          if (!h || !it) continue;
          const hr = h.getBoundingClientRect();
          const ir = it.getBoundingClientRect();
          if (isSide) {
            headerSizes.push(hr.width);
            if (hr.width + ir.width > sr.width + 1) {
              overflowingStacks += 1;
            }
          } else {
            headerSizes.push(hr.height);
            if (hr.height + ir.height > sr.height + 1) {
              overflowingStacks += 1;
            }
          }
          const tabs = h.querySelector(':scope > .lm_tabs');
          const controls = h.querySelector(':scope > .lm_controls');
          if (controls) {
            for (const c of controls.querySelectorAll(':scope > *')) {
              const cr = c.getBoundingClientRect();
              if (cr.width === 0 || cr.height === 0) continue;
              if (
                cr.left < hr.left - 1 ||
                cr.right > hr.right + 1 ||
                cr.top < hr.top - 1 ||
                cr.bottom > hr.bottom + 1
              ) {
                clippedControls += 1;
              }
            }
          }
          if (tabs && controls) {
            const ctr = controls.getBoundingClientRect();
            if (ctr.width > 0 && ctr.height > 0) {
              const tabsRect = tabs.getBoundingClientRect();
              if (isSide) {
                if (tabsRect.bottom > ctr.top + 1) {
                  controlsOverlapsTabs += 1;
                }
                for (const t of tabs.querySelectorAll('.lm_tab')) {
                  const tr = t.getBoundingClientRect();
                  if (tr.width === 0 || tr.height === 0) continue;
                  const visibleBottom = Math.min(tr.bottom, tabsRect.bottom);
                  if (visibleBottom > ctr.top + 1) {
                    controlsOverlapsTabs += 1;
                  }
                }
              } else {
                if (tabsRect.right > ctr.left + 1) {
                  controlsOverlapsTabs += 1;
                }
                for (const t of tabs.querySelectorAll('.lm_tab')) {
                  const tr = t.getBoundingClientRect();
                  if (tr.width === 0 || tr.height === 0) continue;
                  const visibleRight = Math.min(tr.right, tabsRect.right);
                  if (visibleRight > ctr.left + 1) {
                    controlsOverlapsTabs += 1;
                  }
                }
              }
            }
          }
          const dd = h.querySelector('.lm_tabdropdown_list');
          if (dd) {
            const ds = getComputedStyle(dd);
            dropdownOffsets.push(num(ds[pos]));
          }
        }
        return {
          overflowingStacks,
          controlsOverlapsTabs,
          clippedControls,
          headerSizes,
          dropdownOffsets,
        };
      }, position);

      const expected = EXPECTED_HEADER_HEIGHT[mode];
      expect(
        check.overflowingStacks,
        `${position}/${mode} overflowing stacks`,
      ).toBe(0);
      expect(
        check.controlsOverlapsTabs,
        `${position}/${mode} tabs overlapping controls`,
      ).toBe(0);
      expect(
        check.clippedControls,
        `${position}/${mode} clipped controls`,
      ).toBe(0);
      expect(check.headerSizes.length).toBeGreaterThan(0);
      for (const size of check.headerSizes) {
        expect(size, `${position}/${mode} header size`).toBe(expected);
      }
      expect(check.dropdownOffsets.length).toBeGreaterThan(0);
      for (const offset of check.dropdownOffsets) {
        expect(offset, `${position}/${mode} dropdown ${position} offset`).toBe(
          expected,
        );
      }

      if (
        testInfo.project.name === 'chromium' &&
        mode === 'spacious' &&
        (position === 'left' || position === 'bottom')
      ) {
        await page.screenshot({
          path: resolve(SCREENSHOT_DIR, `spacious-${position}.png`),
        });
      }
    }
  }
});

test('keeps drag proxy header and content aligned across densities and orientations', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 800 });

  const cases = [
    { position: 'top', mode: 'compact' },
    { position: 'top', mode: 'comfortable' },
    { position: 'top', mode: 'spacious' },
    { position: 'bottom', mode: 'spacious' },
    { position: 'left', mode: 'spacious' },
  ] as const;

  for (const { position, mode } of cases) {
    await page.goto('/');
    await expect(page.locator('.lm_tab').first()).toBeVisible();
    await page.selectOption('#headerPositionSelect', position);
    if (position !== 'top') {
      await expect(
        page.locator(`#layoutContainer .lm_stack.lm_${position}`),
      ).toHaveCount(5);
    }

    await page.evaluate((density) => {
      document.documentElement.setAttribute('data-strelit-density', density);
    }, mode);

    const tab = page.locator('.lm_tab[title="Fnts 100"]');
    const box = await tab.boundingBox();
    expect(box, `${position}/${mode} source tab bounds`).not.toBeNull();

    const startX = box!.x + box!.width / 2;
    const startY = box!.y + box!.height / 2;
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX + 40, startY + 80, { steps: 10 });

    const proxy = page.locator('.lm_dragProxy');
    await expect(proxy).toBeVisible();

    const proxyCheck = await page.evaluate((pos) => {
      const proxyEl = document.querySelector('.lm_dragProxy');
      const headerEl = proxyEl?.querySelector(':scope > .lm_header');
      const contentEl = proxyEl?.querySelector(':scope > .lm_content');
      const itemEl = contentEl?.firstElementChild as HTMLElement | null;
      const itemContentEl = itemEl?.querySelector<HTMLElement>(
        ':scope > .lm_content',
      );
      if (!proxyEl || !headerEl || !contentEl || !itemEl || !itemContentEl) {
        throw new Error(
          'Expected .lm_dragProxy with header, wrapper content, dragged item, and inner content',
        );
      }
      const pr = proxyEl.getBoundingClientRect();
      const hr = headerEl.getBoundingClientRect();
      const cr = contentEl.getBoundingClientRect();
      const ir = itemEl.getBoundingClientRect();
      const icr = itemContentEl.getBoundingClientRect();
      return {
        isSide: pos === 'left' || pos === 'right',
        proxyWidth: pr.width,
        proxyHeight: pr.height,
        headerWidth: hr.width,
        headerHeight: hr.height,
        headerTop: hr.top,
        headerRight: hr.right,
        headerBottom: hr.bottom,
        contentLeft: cr.left,
        contentTop: cr.top,
        contentRight: cr.right,
        contentBottom: cr.bottom,
        contentWidth: cr.width,
        contentHeight: cr.height,
        itemRight: ir.right,
        itemBottom: ir.bottom,
        itemWidth: ir.width,
        itemHeight: ir.height,
        itemContentRight: icr.right,
        itemContentBottom: icr.bottom,
        itemInlineWidth: Number.parseFloat(itemEl.style.width),
        itemInlineHeight: Number.parseFloat(itemEl.style.height),
        innerInlineWidth: Number.parseFloat(itemContentEl.style.width),
        innerInlineHeight: Number.parseFloat(itemContentEl.style.height),
      };
    }, position);

    const expectedSize = EXPECTED_HEADER_HEIGHT[mode];
    if (proxyCheck.isSide) {
      expect(
        proxyCheck.headerWidth,
        `${position}/${mode} drag proxy header width`,
      ).toBe(expectedSize);
      expect(
        proxyCheck.contentLeft,
        `${position}/${mode} drag proxy content right of header`,
      ).toBeGreaterThanOrEqual(proxyCheck.headerRight - 1);
      expect(
        proxyCheck.headerWidth + proxyCheck.contentWidth,
        `${position}/${mode} drag proxy total width`,
      ).toBeLessThanOrEqual(proxyCheck.proxyWidth + 1);
      expect(
        proxyCheck.itemInlineWidth,
        `${position}/${mode} dragged item inline width matches density-adjusted wrapper`,
      ).toBeCloseTo(proxyCheck.proxyWidth - expectedSize, 0);
      expect(
        proxyCheck.innerInlineWidth,
        `${position}/${mode} dragged container inline width matches density-adjusted wrapper`,
      ).toBeCloseTo(proxyCheck.proxyWidth - expectedSize, 0);
    } else {
      expect(
        proxyCheck.headerHeight,
        `${position}/${mode} drag proxy header height`,
      ).toBe(expectedSize);
      if (position === 'bottom') {
        expect(
          proxyCheck.headerTop,
          `${position}/${mode} drag proxy header below content`,
        ).toBeGreaterThanOrEqual(proxyCheck.contentBottom - 1);
      } else {
        expect(
          proxyCheck.contentTop,
          `${position}/${mode} drag proxy content below header`,
        ).toBeGreaterThanOrEqual(proxyCheck.headerBottom - 1);
      }
      expect(
        proxyCheck.headerHeight + proxyCheck.contentHeight,
        `${position}/${mode} drag proxy total height`,
      ).toBeLessThanOrEqual(proxyCheck.proxyHeight + 1);
      expect(
        proxyCheck.itemInlineHeight,
        `${position}/${mode} dragged item inline height matches density-adjusted wrapper`,
      ).toBeCloseTo(proxyCheck.proxyHeight - expectedSize, 0);
      expect(
        proxyCheck.innerInlineHeight,
        `${position}/${mode} dragged container inline height matches density-adjusted wrapper`,
      ).toBeCloseTo(proxyCheck.proxyHeight - expectedSize, 0);
    }

    expect(
      proxyCheck.itemRight,
      `${position}/${mode} dragged item right within wrapper`,
    ).toBeLessThanOrEqual(proxyCheck.contentRight + 1);
    expect(
      proxyCheck.itemBottom,
      `${position}/${mode} dragged item bottom within wrapper`,
    ).toBeLessThanOrEqual(proxyCheck.contentBottom + 1);
    expect(
      proxyCheck.itemContentRight,
      `${position}/${mode} dragged container right within wrapper`,
    ).toBeLessThanOrEqual(proxyCheck.contentRight + 1);
    expect(
      proxyCheck.itemContentBottom,
      `${position}/${mode} dragged container bottom within wrapper`,
    ).toBeLessThanOrEqual(proxyCheck.contentBottom + 1);

    if (
      testInfo.project.name === 'chromium' &&
      position === 'top' &&
      mode === 'spacious'
    ) {
      mkdirSync(SCREENSHOT_DIR, { recursive: true });
      await page.screenshot({
        path: resolve(SCREENSHOT_DIR, 'drag-proxy-spacious.png'),
      });
    }

    await page.mouse.up();
    await expect(proxy).toHaveCount(0);
  }
});

test('preserves container-scoped density on dragged proxy over body-level density', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await expect(page.locator('.lm_tab').first()).toBeVisible();

  await page.evaluate(() => {
    document.body.setAttribute('data-strelit-density', 'compact');
    const container = document.getElementById('layoutContainer');
    if (container === null) {
      throw new Error('Expected #layoutContainer');
    }
    container.setAttribute('data-strelit-density', 'spacious');
  });

  await page.evaluate(
    () =>
      new Promise<void>((resolveFrame) => {
        requestAnimationFrame(() =>
          requestAnimationFrame(() => resolveFrame()),
        );
      }),
  );

  const tab = page.locator('.lm_tab[title="Fnts 100"]');
  const box = await tab.boundingBox();
  expect(box, 'scoped source tab bounds').not.toBeNull();

  const startX = box!.x + box!.width / 2;
  const startY = box!.y + box!.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 40, startY + 80, { steps: 10 });

  const proxy = page.locator('.lm_dragProxy');
  await expect(proxy).toBeVisible();

  const scopedCheck = await page.evaluate(() => {
    const proxyEl = document.querySelector<HTMLElement>('.lm_dragProxy');
    const headerEl = proxyEl?.querySelector<HTMLElement>(':scope > .lm_header');
    const contentEl = proxyEl?.querySelector<HTMLElement>(
      ':scope > .lm_content',
    );
    const itemEl = contentEl?.firstElementChild as HTMLElement | null;
    const itemContentEl = itemEl?.querySelector<HTMLElement>(
      ':scope > .lm_content',
    );
    if (!proxyEl || !headerEl || !contentEl || !itemEl || !itemContentEl) {
      throw new Error(
        'Expected scoped .lm_dragProxy with header, wrapper content, dragged item, and inner content',
      );
    }
    const pr = proxyEl.getBoundingClientRect();
    const hr = headerEl.getBoundingClientRect();
    const cr = contentEl.getBoundingClientRect();
    const ir = itemEl.getBoundingClientRect();
    const icr = itemContentEl.getBoundingClientRect();
    return {
      density: proxyEl.getAttribute('data-strelit-density'),
      headerToken: getComputedStyle(proxyEl)
        .getPropertyValue('--strelit-header-height')
        .trim(),
      proxyHeight: pr.height,
      headerHeight: hr.height,
      contentTop: cr.top,
      headerBottom: hr.bottom,
      contentBottom: cr.bottom,
      itemBottom: ir.bottom,
      itemContentBottom: icr.bottom,
      itemInlineHeight: Number.parseFloat(itemEl.style.height),
      innerInlineHeight: Number.parseFloat(itemContentEl.style.height),
    };
  });

  expect(scopedCheck.density).toBe('spacious');
  expect(scopedCheck.headerToken).toBe('32px');
  expect(scopedCheck.headerHeight).toBe(32);
  expect(scopedCheck.contentTop).toBeGreaterThanOrEqual(
    scopedCheck.headerBottom - 1,
  );
  expect(scopedCheck.itemInlineHeight).toBeCloseTo(
    scopedCheck.proxyHeight - 32,
    0,
  );
  expect(scopedCheck.innerInlineHeight).toBeCloseTo(
    scopedCheck.proxyHeight - 32,
    0,
  );
  expect(scopedCheck.itemBottom).toBeLessThanOrEqual(
    scopedCheck.contentBottom + 1,
  );
  expect(scopedCheck.itemContentBottom).toBeLessThanOrEqual(
    scopedCheck.contentBottom + 1,
  );

  await page.mouse.up();
  await expect(proxy).toHaveCount(0);
});
