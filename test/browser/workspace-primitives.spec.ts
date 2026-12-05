import { expect, test } from '@playwright/test';

test('lazy panel load, shortcut dispatch, and closed-panel undo work interactively', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.selectOption('#layoutSelect', 'miniStack');
  await page.locator('#loadLayoutButton').click();
  await expect(page.locator('.lm_stack .lm_tab')).toHaveCount(2);
  await page.evaluate(() => {
    const l = window.strelitApiTestApp._strelitLayout;
    const E = window.strelitApiTestExports;
    const reg = new E.LazyPanelRegistry();
    reg.register({
      type: 'lazyE2e',
      loader: async (c, s) => {
        await new Promise((r) => setTimeout(r, 20));
        const el = Object.assign(document.createElement('div'), {
          className: 'e2e-lazy-panel',
          textContent: String((s as { msg?: string })?.msg ?? ''),
        });
        c.element.appendChild(el);
        return { element: el };
      },
    });
    reg.bindToLayout(l);
    const h = new E.ClosedPanelHistory();
    h.attach(l);
    const cmds = new E.CommandRegistry({ isMac: false });
    cmds.registerDefaultLayoutCommands(l, h);
    cmds.bindShortcuts(window, l);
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
