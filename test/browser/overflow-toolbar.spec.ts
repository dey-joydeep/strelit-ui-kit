import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

const SCREENSHOT_DIR = resolve('.tmp/toolbar-screenshots');

interface LayoutMetrics {
  scrollFits: boolean;
  triggerInside: boolean;
  itemsInside: boolean;
  pairwiseNoOverlap: boolean;
  lastItemBeforeTrigger: boolean;
}

async function checkToolbarLayout(
  host: import('@playwright/test').Locator,
): Promise<LayoutMetrics> {
  return host.evaluate((container) => {
    const tb = container.querySelector<HTMLElement>('.strelit-toolbar')!;
    const tbRect = tb.getBoundingClientRect();
    const trigger = container.querySelector<HTMLElement>(
      '.strelit-toolbar__overflow-trigger',
    )!;
    const triggerRect = trigger.getBoundingClientRect();
    const items = Array.from(
      container.querySelectorAll<HTMLElement>('.strelit-toolbar__item'),
    ).filter((el) => !el.hidden);
    const rects = items.map((el) => el.getBoundingClientRect());

    const inside = (r: DOMRect): boolean =>
      r.left >= tbRect.left - 1 &&
      r.right <= tbRect.right + 1 &&
      r.top >= tbRect.top - 1 &&
      r.bottom <= tbRect.bottom + 1;

    const triggerInside = trigger.hidden || inside(triggerRect);
    const itemsInside = rects.every(inside);
    let pairwiseNoOverlap = true;
    for (let i = 0; i < rects.length - 1; i++) {
      if (rects[i].right > rects[i + 1].left + 1) {
        pairwiseNoOverlap = false;
        break;
      }
    }
    const lastItemRight = rects[rects.length - 1]?.right ?? 0;
    const lastItemBeforeTrigger =
      trigger.hidden || lastItemRight <= triggerRect.left + 1;

    return {
      scrollFits: tb.scrollWidth <= tb.clientWidth + 1,
      triggerInside,
      itemsInside,
      pairwiseNoOverlap,
      lastItemBeforeTrigger,
    };
  });
}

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

  // Verify no clipping (left/right/vertical), scroll overflow, or overlap
  expect(await checkToolbarLayout(host)).toEqual({
    scrollFits: true,
    triggerInside: true,
    itemsInside: true,
    pairwiseNoOverlap: true,
    lastItemBeforeTrigger: true,
  });
  await host.screenshot({ path: resolve(SCREENSHOT_DIR, 'collapsed.png') });

  // Open menu via keyboard, verify ArrowDown moves focus, activate via Enter
  await trigger.focus();
  await trigger.press('Enter');
  const menu = host.locator('.strelit-toolbar__menu');
  await expect(menu).toBeVisible();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await page.screenshot({ path: resolve(SCREENSHOT_DIR, 'menu-open.png') });

  const firstFocusedId = await page.evaluate(
    () => (document.activeElement as HTMLElement | null)?.dataset.itemId,
  );
  expect(firstFocusedId).toBeTruthy();

  await page.keyboard.press('ArrowDown');
  const secondFocused = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    return {
      role: el?.getAttribute('role'),
      id: el?.dataset.itemId,
    };
  });
  expect(secondFocused.role).toBe('menuitem');
  expect(secondFocused.id).toBeTruthy();
  expect(secondFocused.id).not.toBe(firstFocusedId);

  // Activate the focused menuitem and assert __toolbarLog
  await page.keyboard.press('Enter');
  await expect(menu).toBeHidden();
  await expect(trigger).toBeFocused();
  const logAfterEnter = await page.evaluate(
    () => (window as unknown as { __toolbarLog: string[] }).__toolbarLog,
  );
  expect(logAfterEnter).toEqual([secondFocused.id]);

  // Reopen menu and verify Escape closes & restores focus to trigger
  await trigger.press('Enter');
  await expect(menu).toBeVisible();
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

  // Ensure spacious density also causes no clipping or overlap
  await expect(trigger).toBeVisible();
  expect(await checkToolbarLayout(host)).toEqual({
    scrollFits: true,
    triggerInside: true,
    itemsInside: true,
    pairwiseNoOverlap: true,
    lastItemBeforeTrigger: true,
  });

  // Restore wide width
  await page.evaluate(() => {
    document.getElementById('e2e-toolbar-host')!.style.width = '580px';
  });
  await expect(trigger).toBeHidden();
  await expect(host.locator('.strelit-toolbar__item:visible')).toHaveCount(6);

  expect(errors).toEqual([]);
});
