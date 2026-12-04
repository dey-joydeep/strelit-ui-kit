import { expect, test } from '@playwright/test';

test('applies CSS containment, supports runtime --strelit-* overrides and fallbacks, and preserves overlay positioning', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('.lm_strelit.lm_root.lm_item')).toBeVisible();

  const readSnapshot = () =>
    page.evaluate(() => {
      const style = (selector: string) => {
        const el = document.querySelector(selector);
        return el ? getComputedStyle(el) : undefined;
      };
      const contentRect = document
        .querySelector('.lm_content')
        ?.getBoundingClientRect();
      return {
        itemContain: style('.lm_item')?.contain ?? '',
        contentContain: style('.lm_content')?.contain ?? '',
        tabBg: style('.lm_tab:not(.lm_active)')?.backgroundColor ?? '',
        tabFontSize: style('.lm_tab:not(.lm_active)')?.fontSize ?? '',
        splitterBg: style('.lm_splitter')?.backgroundColor ?? '',
        headerZ: style('.lm_header')?.zIndex ?? '',
        splitterZ: style('.lm_splitter')?.zIndex ?? '',
        dropdownTop: style('.lm_tabdropdown_list')?.top ?? '',
        dropdownZ: style('.lm_tabdropdown_list')?.zIndex ?? '',
        iconColor: style('.lm_close_tab')?.backgroundColor ?? '',
        popoutColor: style('.lm_controls .lm_popout')?.backgroundColor ?? '',
        contentWidth: contentRect?.width ?? 0,
        contentHeight: contentRect?.height ?? 0,
      };
    });

  const defaults = await readSnapshot();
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
    const s = document.documentElement.style;
    s.setProperty('--strelit-tab-bg', 'rgb(12, 34, 56)');
    s.setProperty('--strelit-splitter-bg', 'rgb(78, 90, 102)');
    s.setProperty('--strelit-icon-color', 'rgb(255, 0, 128)');
    s.setProperty('--strelit-tab-font-size', '15px');
    s.setProperty('--strelit-header-height', '26px');
    s.setProperty('--strelit-z-header', '11');
    s.setProperty('--strelit-z-splitter', '12');
    s.setProperty('--strelit-z-tabdropdown', '15');
  });

  const overridden = await readSnapshot();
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
    const s = document.documentElement.style;
    for (const prop of [
      '--strelit-tab-bg',
      '--strelit-header-height',
      '--strelit-z-header',
      '--strelit-z-splitter',
      '--strelit-z-tabdropdown',
    ]) {
      s.removeProperty(prop);
    }
    s.setProperty('--strelit-icon-color', 'not-a-valid-color');
  });

  const restored = await readSnapshot();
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
