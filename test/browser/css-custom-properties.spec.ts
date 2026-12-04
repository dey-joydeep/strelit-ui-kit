import { expect, test } from '@playwright/test';

test('applies CSS containment, supports runtime --strelit-* overrides and fallbacks, and preserves overlay positioning', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('.lm_strelit.lm_root.lm_item')).toBeVisible();

  const defaults = await page.evaluate(() => {
    const item = document.querySelector('.lm_item');
    const content = document.querySelector('.lm_content');
    const inactiveTab = document.querySelector('.lm_tab:not(.lm_active)');
    const splitter = document.querySelector('.lm_splitter');
    const header = document.querySelector('.lm_header');
    const closeTab = document.querySelector('.lm_close_tab');
    const dropdownList = document.querySelector('.lm_tabdropdown_list');
    const contentRect = content?.getBoundingClientRect();
    return {
      itemContain: item ? getComputedStyle(item).contain : '',
      contentContain: content ? getComputedStyle(content).contain : '',
      tabBg: inactiveTab ? getComputedStyle(inactiveTab).backgroundColor : '',
      tabFontSize: inactiveTab ? getComputedStyle(inactiveTab).fontSize : '',
      splitterBg: splitter ? getComputedStyle(splitter).backgroundColor : '',
      headerZ: header ? getComputedStyle(header).zIndex : '',
      splitterZ: splitter ? getComputedStyle(splitter).zIndex : '',
      dropdownTop: dropdownList ? getComputedStyle(dropdownList).top : '',
      dropdownZ: dropdownList ? getComputedStyle(dropdownList).zIndex : '',
      iconColor: closeTab ? getComputedStyle(closeTab).backgroundColor : '',
      contentWidth: contentRect?.width ?? 0,
      contentHeight: contentRect?.height ?? 0,
    };
  });

  expect(defaults.itemContain).toContain('style');
  expect(defaults.contentContain).toContain('layout');
  expect(defaults.contentContain).toContain('style');
  expect(defaults.tabBg).toBe('rgb(250, 250, 250)');
  expect(defaults.tabFontSize).toBe('12px');
  expect(defaults.splitterBg).toBe('rgb(153, 153, 153)');
  expect(defaults.headerZ).toBe('1');
  expect(defaults.splitterZ).toBe('2');
  expect(defaults.dropdownTop).toBe('20px');
  expect(defaults.dropdownZ).toBe('5');
  expect(defaults.iconColor).toBe('rgb(0, 0, 0)');
  expect(defaults.contentWidth).toBeGreaterThan(50);
  expect(defaults.contentHeight).toBeGreaterThan(50);

  await page.evaluate(() => {
    const root = document.documentElement;
    root.style.setProperty('--strelit-tab-bg', 'rgb(12, 34, 56)');
    root.style.setProperty('--strelit-splitter-bg', 'rgb(78, 90, 102)');
    root.style.setProperty('--strelit-icon-color', 'rgb(255, 0, 128)');
    root.style.setProperty('--strelit-tab-font-size', '15px');
    root.style.setProperty('--strelit-header-height', '26px');
    root.style.setProperty('--strelit-z-header', '11');
    root.style.setProperty('--strelit-z-splitter', '12');
    root.style.setProperty('--strelit-z-tabdropdown', '15');
  });

  const overridden = await page.evaluate(() => {
    const content = document.querySelector('.lm_content');
    const inactiveTab = document.querySelector('.lm_tab:not(.lm_active)');
    const splitter = document.querySelector('.lm_splitter');
    const header = document.querySelector('.lm_header');
    const closeTab = document.querySelector('.lm_close_tab');
    const popoutIcon = document.querySelector('.lm_controls .lm_popout');
    const dropdownList = document.querySelector('.lm_tabdropdown_list');
    const contentRect = content?.getBoundingClientRect();
    return {
      tabBg: inactiveTab ? getComputedStyle(inactiveTab).backgroundColor : '',
      tabFontSize: inactiveTab ? getComputedStyle(inactiveTab).fontSize : '',
      splitterBg: splitter ? getComputedStyle(splitter).backgroundColor : '',
      headerZ: header ? getComputedStyle(header).zIndex : '',
      splitterZ: splitter ? getComputedStyle(splitter).zIndex : '',
      dropdownTop: dropdownList ? getComputedStyle(dropdownList).top : '',
      dropdownZ: dropdownList ? getComputedStyle(dropdownList).zIndex : '',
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
  expect(overridden.headerZ).toBe('11');
  expect(overridden.splitterZ).toBe('12');
  expect(overridden.dropdownTop).toBe('26px');
  expect(overridden.dropdownZ).toBe('15');
  expect(overridden.iconColor).toBe('rgb(255, 0, 128)');
  expect(overridden.popoutColor).toBe('rgb(255, 0, 128)');
  expect(overridden.contentWidth).toBeGreaterThan(50);
  expect(overridden.contentHeight).toBeGreaterThan(50);

  // Removing overrides or setting an invalid value falls back safely
  await page.evaluate(() => {
    const root = document.documentElement;
    root.style.removeProperty('--strelit-tab-bg');
    root.style.setProperty('--strelit-icon-color', 'not-a-valid-color');
    root.style.removeProperty('--strelit-header-height');
    root.style.removeProperty('--strelit-z-header');
    root.style.removeProperty('--strelit-z-splitter');
    root.style.removeProperty('--strelit-z-tabdropdown');
  });

  const restored = await page.evaluate(() => {
    const inactiveTab = document.querySelector('.lm_tab:not(.lm_active)');
    const closeTab = document.querySelector('.lm_close_tab');
    const dropdownList = document.querySelector('.lm_tabdropdown_list');
    return {
      tabBg: inactiveTab ? getComputedStyle(inactiveTab).backgroundColor : '',
      iconColor: closeTab ? getComputedStyle(closeTab).backgroundColor : '',
      dropdownTop: dropdownList ? getComputedStyle(dropdownList).top : '',
      dropdownZ: dropdownList ? getComputedStyle(dropdownList).zIndex : '',
    };
  });

  expect(restored.tabBg).toBe('rgb(250, 250, 250)');
  expect(restored.iconColor).not.toBe('rgb(255, 0, 128)');
  expect(restored.dropdownTop).toBe('20px');
  expect(restored.dropdownZ).toBe('5');

  // Verify overlays (.lm_maximised) remain visible and properly sized under containment
  const firstStack = page.locator('#layoutContainer .lm_stack').first();
  const initialBox = await firstStack.boundingBox();
  expect(initialBox).not.toBeNull();

  await page.selectOption('#apiActionSelect', 'maximize');
  await page.locator('#apiRunButton').click();
  await expect(page.locator('.lm_stack.lm_maximised')).toHaveCount(1);
  const maximisedBox = await page
    .locator('.lm_stack.lm_maximised')
    .boundingBox();
  expect(maximisedBox).not.toBeNull();
  expect(maximisedBox!.width).toBeGreaterThan(initialBox!.width);

  await page.locator('#apiRunButton').click();
  await expect(page.locator('.lm_stack.lm_maximised')).toHaveCount(0);
});
