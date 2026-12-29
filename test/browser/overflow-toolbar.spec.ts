import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

const SCREENSHOT_DIR = resolve('.tmp/toolbar-screenshots');

test('overflow toolbar collapses, restores, supports keyboard menu, and respects density', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  mkdirSync(SCREENSHOT_DIR, { recursive: true });

  await page.goto('/');

  await page.evaluate(() => {
    const host = document.createElement('div');
    host.id = 'e2e-toolbar-host';
    host.setAttribute('data-strelit-density', 'comfortable');
    host.style.cssText =
      'position:fixed;top:16px;left:16px;z-index:10000;width:520px;padding:8px;background:#f4f4f4;border:1px solid #ccc;box-sizing:border-box;';
    document.body.appendChild(host);

    const E = window.strelitApiTestExports;
    const log: string[] = [];
    (window as unknown as { __toolbarLog: string[] }).__toolbarLog = log;
    const tb = new E.StrelitOverflowToolbar({
      ariaLabel: 'Document actions',
      items: [
        { id: 'save', label: 'Save', priority: 3 },
        { id: 'run', label: 'Run', priority: 2 },
        { id: 'build', label: 'Build', priority: 1 },
        { id: 'format', label: 'Format', priority: 0 },
        { id: 'export', label: 'Export', priority: 0 },
        { id: 'settings', label: 'Settings', priority: 0 },
      ],
      onSelect: (item) => log.push(item.id),
    });
    tb.mount(host);
    (
      window as unknown as {
        __toolbar: InstanceType<typeof E.StrelitOverflowToolbar>;
      }
    ).__toolbar = tb;
  });

  const host = page.locator('#e2e-toolbar-host');
  const trigger = host.locator('.strelit-toolbar__overflow-trigger');

  // Wide state: all items visible, trigger hidden
  await expect(trigger).toBeHidden();
  const visibleWide = await host
    .locator('.strelit-toolbar__item:visible')
    .count();
  expect(visibleWide).toBe(6);
  await host.screenshot({ path: resolve(SCREENSHOT_DIR, 'wide.png') });

  // Collapse state: shrink host width to force overflow
  await page.evaluate(() => {
    const el = document.getElementById('e2e-toolbar-host')!;
    el.style.width = '220px';
  });
  await expect(trigger).toBeVisible();
  const visibleCollapsed = await host
    .locator('.strelit-toolbar__item:visible')
    .count();
  expect(visibleCollapsed).toBeGreaterThan(0);
  expect(visibleCollapsed).toBeLessThan(6);

  // Verify no clipping / horizontal overlap between visible items and trigger
  const layoutCheck = await host.evaluate((container) => {
    const tbRect = container
      .querySelector('.strelit-toolbar')!
      .getBoundingClientRect();
    const triggerRect = container
      .querySelector('.strelit-toolbar__overflow-trigger')!
      .getBoundingClientRect();
    const items = Array.from(
      container.querySelectorAll<HTMLElement>('.strelit-toolbar__item'),
    ).filter((el) => !el.hidden);
    const rects = items.map((el) => el.getBoundingClientRect());
    const lastItemRight = rects[rects.length - 1]?.right ?? 0;
    return {
      fitsRight: triggerRect.right <= tbRect.right + 1,
      noOverlap: lastItemRight <= triggerRect.left + 1,
    };
  });
  expect(layoutCheck.fitsRight).toBe(true);
  expect(layoutCheck.noOverlap).toBe(true);
  await host.screenshot({ path: resolve(SCREENSHOT_DIR, 'collapsed.png') });

  // Open menu via keyboard and verify navigation + Escape
  await trigger.focus();
  await trigger.press('Enter');
  const menu = host.locator('.strelit-toolbar__menu');
  await expect(menu).toBeVisible();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await page.screenshot({ path: resolve(SCREENSHOT_DIR, 'menu-open.png') });

  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(trigger).toBeFocused();

  // Density compatibility check
  const getHeight = () =>
    trigger.evaluate((el) => el.getBoundingClientRect().height);
  const comfortableH = await getHeight();
  await page.evaluate(() => {
    document
      .getElementById('e2e-toolbar-host')!
      .setAttribute('data-strelit-density', 'compact');
  });
  const compactH = await getHeight();
  await page.evaluate(() => {
    document
      .getElementById('e2e-toolbar-host')!
      .setAttribute('data-strelit-density', 'spacious');
  });
  const spaciousH = await getHeight();
  expect(compactH).toBeLessThan(comfortableH);
  expect(spaciousH).toBeGreaterThan(comfortableH);

  // Restore wide width
  await page.evaluate(() => {
    document.getElementById('e2e-toolbar-host')!.style.width = '580px';
  });
  await expect(trigger).toBeHidden();
  await expect(host.locator('.strelit-toolbar__item:visible')).toHaveCount(6);

  expect(errors).toEqual([]);
});
