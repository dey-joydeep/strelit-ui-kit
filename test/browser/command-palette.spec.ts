import { expect, test } from '@playwright/test';

test('filters command labels and runs the keyboard selection once', async ({
  page,
}) => {
  await page.goto('/');
  const trigger = page.getByRole('button', { name: 'Open command palette' });
  await trigger.focus();
  await page.keyboard.press('ControlOrMeta+k');

  const dialog = page.getByRole('dialog', { name: 'Command palette' });
  const search = dialog.getByRole('combobox', { name: 'Search commands' });
  await expect(search).toBeFocused();
  await search.pressSequentially(' LAYOUT ');
  const options = dialog.getByRole('option');
  await expect(options).toHaveText([
    'Copy current layout to editor',
    'Edit layout configuration',
  ]);
  const copy = options.first();
  const edit = options.last();
  await expect(copy).toHaveAttribute('aria-selected', 'true');
  await search.press('ArrowDown');
  await expect(edit).toHaveAttribute('aria-selected', 'true');
  await expect(search).toHaveAttribute(
    'aria-activedescendant',
    (await edit.getAttribute('id'))!,
  );
  await search.press('ArrowUp');
  await expect(copy).toHaveAttribute('aria-selected', 'true');
  await search.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(page.locator('#workbenchStatus')).toHaveText(
    'Current layout copied to editor',
  );
  await expect(
    page.getByText('Converted saveLayout() to editable LayoutConfig.', {
      exact: true,
    }),
  ).toHaveCount(1);
});

test('runs a pointer selection and retains focus set by the command', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Open command palette' }).click();
  const dialog = page.getByRole('dialog', { name: 'Command palette' });
  await dialog
    .getByRole('option', { name: 'Edit layout configuration' })
    .click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('#configEditor')).toBeFocused();
});

test('shows empty results and restores previous focus on Escape', async ({
  page,
}) => {
  await page.goto('/');
  const previous = page.locator('#saveLayoutButton');
  await previous.focus();
  await page.keyboard.press('ControlOrMeta+k');
  const dialog = page.getByRole('dialog', { name: 'Command palette' });
  const search = dialog.getByRole('combobox');
  await search.fill('a command that does not exist');
  await expect(dialog.getByRole('status')).toHaveText('No matching commands.');
  await expect(dialog.getByRole('option')).toHaveCount(0);
  await expect(search).not.toHaveAttribute('aria-activedescendant', /.+/);
  await search.press('Enter');
  await expect(search).toBeFocused();
  await search.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(previous).toBeFocused();

  await page.keyboard.press('ControlOrMeta+k');
  await expect(search).toHaveValue('');
  await expect(dialog.getByRole('option', { selected: true })).toHaveText(
    'Copy current layout to editor',
  );
});

for (const { platform, modifier, other } of [
  { platform: 'MacIntel', modifier: 'Meta', other: 'Control' },
  { platform: 'Win32', modifier: 'Control', other: 'Meta' },
]) {
  test(`routes the palette shortcut on ${platform} without hijacking editing`, async ({
    page,
  }) => {
    await page.addInitScript((value) => {
      Object.defineProperty(navigator, 'platform', { value });
    }, platform);
    await page.goto('/');
    const dialog = page.getByRole('dialog', { name: 'Command palette' });
    const editor = page.locator('#configEditor');
    await editor.press(`${modifier}+k`);
    await expect(editor).toBeFocused();
    await expect(dialog).toBeHidden();

    const trigger = page.getByRole('button', { name: 'Open command palette' });
    await trigger.press(`${other}+k`);
    await trigger.press(`${modifier}+Shift+k`);
    await trigger.dispatchEvent('keydown', {
      key: 'k',
      metaKey: modifier === 'Meta',
      ctrlKey: modifier === 'Control',
      repeat: true,
      bubbles: true,
    });
    await expect(dialog).toBeHidden();
    await trigger.press(`${modifier}+k`);
    await expect(dialog.getByRole('combobox')).toBeFocused();
  });
}

test('only offers execution for a closable selected component', async ({
  page,
}) => {
  await page.goto('/');
  const trigger = page.getByRole('button', { name: 'Open command palette' });
  const dialog = page.getByRole('dialog', { name: 'Command palette' });
  const search = dialog.getByRole('combobox');
  const close = dialog.getByRole('option', {
    name: 'Close selected component',
  });

  await trigger.click();
  await search.fill('close selected');
  await expect(close).toHaveAttribute('aria-selected', 'true');
  await close.click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('#layoutSummary')).toContainText('9 components');

  await trigger.click();
  await search.fill('close selected');
  await expect(close).toHaveAttribute('aria-disabled', 'true');
  await expect(close).toHaveAttribute('aria-selected', 'false');
  await search.press('Enter');
  await expect(dialog).toBeVisible();
  await close.click({ force: true });
  await expect(dialog).toBeVisible();
  await expect(page.locator('#layoutSummary')).toContainText('9 components');
  await expect(page.getByText(/^API action: close/)).toHaveCount(1);
});

test('reports command execution errors in the Workbench status and activity log', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#configEditor').evaluate((editor) => {
    editor.focus = () => {
      throw new Error('Editor focus failed');
    };
  });
  await page.getByRole('button', { name: 'Open command palette' }).click();
  const dialog = page.getByRole('dialog', { name: 'Command palette' });
  await dialog
    .getByRole('option', { name: 'Edit layout configuration' })
    .click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('#workbenchStatus')).toHaveClass(/error/);
  await expect(page.locator('#workbenchStatus')).toHaveText(
    'Editor focus failed',
  );
  await expect(
    page.getByText('Error: Editor focus failed', { exact: true }),
  ).toHaveCount(1);
});
