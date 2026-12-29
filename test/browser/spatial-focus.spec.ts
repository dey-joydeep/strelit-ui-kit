import { expect, test } from '@playwright/test';

test('spatial focus APIs and opt-in Ctrl+Shift shortcuts work in browser layout', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1000, height: 600 });
  await page.goto('/');
  await expect(page.locator('.lm_tab').first()).toBeVisible();

  await page.evaluate(() => {
    const layout = window.strelitApiTestApp._strelitLayout;
    const exports = window.strelitApiTestExports;
    layout.registerComponentFactoryFunction('sf', () => undefined);
    layout.loadLayout({
      root: {
        type: 'row',
        content: [
          {
            type: 'stack',
            content: Array.from({ length: 10 }, (_, i) => ({
              type: 'component',
              componentType: 'sf',
              title: `L${i + 1}`,
            })),
          },
          {
            type: 'stack',
            content: [
              {
                type: 'component',
                componentType: 'sf',
                title: 'RightPane',
              },
            ],
          },
        ],
      },
    });
    const registry = new exports.CommandRegistry({ isMac: false });
    exports.registerWorkspaceShortcuts(layout, registry, { target: window });
  });

  await expect(page.locator('.lm_tab')).toHaveCount(11);

  const focusedTitle = () =>
    page.evaluate(
      () => window.strelitApiTestApp._strelitLayout.focusedComponentItem?.title,
    );

  // Ctrl+Shift+Digit1 with shifted key '!' activates first tab
  await page.evaluate(() => {
    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        code: 'Digit1',
        key: '!',
        ctrlKey: true,
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  expect(await focusedTitle()).toBe('L1');

  // Ctrl+Shift+Digit9 activates last tab (L10)
  await page.evaluate(() => {
    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        code: 'Digit9',
        key: '(',
        ctrlKey: true,
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  expect(await focusedTitle()).toBe('L10');

  // Spatial focus moves right to RightPane and back left to L10
  const movedRight = await page.evaluate(() => {
    const layout = window.strelitApiTestApp._strelitLayout;
    return window.strelitApiTestExports.focusAdjacentPane(layout, 'right');
  });
  expect(movedRight).toBe(true);
  expect(await focusedTitle()).toBe('RightPane');

  const movedLeft = await page.evaluate(() => {
    const layout = window.strelitApiTestApp._strelitLayout;
    return window.strelitApiTestExports.focusAdjacentPane(layout, 'left');
  });
  expect(movedLeft).toBe(true);
  expect(await focusedTitle()).toBe('L10');

  // Editable input target is ignored
  await page.evaluate(() => {
    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();
    input.dispatchEvent(
      new KeyboardEvent('keydown', {
        code: 'Digit2',
        key: '@',
        ctrlKey: true,
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    input.remove();
  });
  expect(await focusedTitle()).toBe('L10');
  expect(errors).toEqual([]);
});
