import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

const SCREENSHOT_DIR = resolve('.tmp/density-screenshots');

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
  rowMisaligned: boolean;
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

      const fntsTop = document
        .querySelector('.lm_tab[title="Fnts 100"]')
        ?.closest('.lm_stack')
        ?.getBoundingClientRect().top;
      const comp1Top = document
        .querySelector('.lm_tab[title="comp 1"]')
        ?.closest('.lm_stack')
        ?.getBoundingClientRect().top;
      const rowMisaligned =
        fntsTop !== undefined &&
        comp1Top !== undefined &&
        Math.abs(fntsTop - comp1Top) > 1;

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
        rowMisaligned,
      };
    });

  const baseline = await readMetrics();
  expect(baseline.headerHeight).toBe(20);
  expect(baseline.tabFontSize).toBe(12);
  expect(baseline.tabPaddingLeft).toBe(10);
  expect(baseline.tabPaddingRight).toBe(25);
  expect(baseline.dropdownTop).toBe(20);

  mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const results = new Map<string, DensityMetrics>();

  for (const mode of ['compact', 'comfortable', 'spacious'] as const) {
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
    expect(metrics.rowMisaligned, `${mode} top row misaligned`).toBe(false);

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
