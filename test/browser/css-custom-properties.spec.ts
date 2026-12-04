import { expect, test } from '@playwright/test';

test('applies CSS containment and supports runtime --strelit-* overrides without recting regressions', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('.lm_strelit.lm_root.lm_item')).toBeVisible();

  const initialContainment = await page.evaluate(() => {
    const item = document.querySelector('.lm_item');
    const content = document.querySelector('.lm_content');
    const contentRect = content?.getBoundingClientRect();
    return {
      itemContain: item ? getComputedStyle(item).contain : '',
      contentContain: content ? getComputedStyle(content).contain : '',
      contentWidth: contentRect?.width ?? 0,
      contentHeight: contentRect?.height ?? 0,
    };
  });

  expect(initialContainment.itemContain).toContain('style');
  expect(initialContainment.contentContain).toContain('layout');
  expect(initialContainment.contentContain).toContain('style');
  expect(initialContainment.contentWidth).toBeGreaterThan(50);
  expect(initialContainment.contentHeight).toBeGreaterThan(50);

  await page.evaluate(() => {
    const root = document.documentElement;
    root.style.setProperty('--strelit-tab-bg', 'rgb(12, 34, 56)');
    root.style.setProperty('--strelit-splitter-bg', 'rgb(78, 90, 102)');
    root.style.setProperty('--strelit-icon-color', 'rgb(255, 0, 128)');
    root.style.setProperty('--strelit-tab-font-size', '15px');
  });

  const overridden = await page.evaluate(() => {
    const content = document.querySelector('.lm_content');
    const inactiveTab = document.querySelector('.lm_tab:not(.lm_active)');
    const splitter = document.querySelector('.lm_splitter');
    const closeTab = document.querySelector('.lm_close_tab');
    const popoutIcon = document.querySelector('.lm_controls .lm_popout');
    const contentRect = content?.getBoundingClientRect();
    return {
      tabBg: inactiveTab ? getComputedStyle(inactiveTab).backgroundColor : '',
      tabFontSize: inactiveTab ? getComputedStyle(inactiveTab).fontSize : '',
      splitterBg: splitter ? getComputedStyle(splitter).backgroundColor : '',
      iconColor: closeTab ? getComputedStyle(closeTab).backgroundColor : '',
      popoutColor: popoutIcon
        ? getComputedStyle(popoutIcon).backgroundColor
        : '',
      contentWidth: contentRect?.width ?? 0,
      contentHeight: contentRect?.height ?? 0,
    };
  });

  expect(overridden.tabBg).toBe('rgb(12, 34, 56)');
  expect(overridden.tabFontSize).toBe('15px');
  expect(overridden.splitterBg).toBe('rgb(78, 90, 102)');
  expect(overridden.iconColor).toBe('rgb(255, 0, 128)');
  expect(overridden.popoutColor).toBe('rgb(255, 0, 128)');
  expect(overridden.contentWidth).toBeGreaterThan(50);
  expect(overridden.contentHeight).toBeGreaterThan(50);
});
