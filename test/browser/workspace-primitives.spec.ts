import { expect, test } from '@playwright/test';

test('workspace primitives work interactively', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.selectOption('#layoutSelect', 'miniStack');
  await page.locator('#loadLayoutButton').click();
  await expect(page.locator('.lm_stack .lm_tab')).toHaveCount(2);
  await page.evaluate(() => {
    const l = window.strelitApiTestApp._strelitLayout;
    const E = window.strelitApiTestExports;
    const r = new E.LazyPanelRegistry();
    r.register({
      type: 'lazyE2e',
      loader: async (c, s) => {
        const d = c.element.appendChild(document.createElement('div'));
        d.className = 'e2e-lazy-panel';
        d.textContent = String((s as { msg?: string })?.msg ?? '');
        return { element: d };
      },
    });
    r.bindToLayout(l);
    const h = new E.ClosedPanelHistory();
    h.attach(l);
    const c = new E.CommandRegistry({ isMac: false });
    c.registerDefaultLayoutCommands(l, h);
    c.bindShortcuts(window, l);
    l.addComponent('lazyE2e', { msg: 'Lazy E2E Ready' }, 'Lazy Panel');
  });
  await expect(page.locator('.e2e-lazy-panel')).toHaveText('Lazy E2E Ready');
  await page.locator('input, select').first().focus();
  await page.keyboard.press('Control+w');
  await expect(page.locator('.lm_stack .lm_tab')).toHaveCount(3);
  await page.locator('.lm_tab[title="Lazy Panel"]').click();
  await page.keyboard.press('Control+w');
  await expect(page.locator('.lm_stack .lm_tab')).toHaveCount(2);
  await page.keyboard.press('Control+Shift+T');
  await expect(page.locator('.e2e-lazy-panel')).toHaveText('Lazy E2E Ready');
  expect(errors).toEqual([]);
});
