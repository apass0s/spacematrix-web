import { expect, test } from '@playwright/test';

test('proposal: merge two lots, generate, the merged lot is one lot with one building', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/');
  await page.getByRole('button', { name: 'Testar com dados de exemplo' }).click();
  await page.getByRole('button', { name: 'Aceitar e analisar' }).click({ timeout: 30_000 });
  await page.getByRole('radio', { name: 'Proposta' }).click();
  // pick a lot from the table (L005 is in a row of narrow lots)
  await page.locator('table tr', { hasText: 'L005' }).first().click();
  const panel = page.locator('fieldset.lot-set');
  await expect(panel).toContainText('L005');
  const merge = panel.locator('.merge-set button', { hasText: '+ L' }).first();
  const other = ((await merge.textContent()) ?? '').replace('+', '').trim();
  await merge.click();
  const mid = ['L005', other].sort().join('+');
  await expect(panel.locator('legend')).toContainText(mid);
  await expect(panel).toContainText('Desfazer remembramento');
  await page.getByRole('button', { name: 'Gerar proposta' }).click();
  await expect(page.locator('table tr', { hasText: mid })).toHaveCount(1, { timeout: 30_000 });
  const row = page.locator('table tr', { hasText: mid });
  await expect(row.locator('td').nth(9)).toHaveText('1'); // n: one building
  await page.locator('table tr', { hasText: mid }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'test-results/merge.png' });
  expect(errors).toEqual([]);
});

test('proposal: change one lot, the other lots of the island stay exactly as they are', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Testar com dados de exemplo' }).click();
  await page.getByRole('button', { name: 'Aceitar e analisar' }).click({ timeout: 30_000 });
  // columns A, B, F, GSI, FSI, L, OSR, n of a lot row
  const cells = async (id: string) =>
    (await page.locator('table tr', { hasText: id }).first().locator('td').allTextContents()).slice(2, 10);
  const before = await cells('L004');
  await page.getByRole('radio', { name: 'Proposta' }).click();
  await page.locator('table tr', { hasText: 'L005' }).first().click();
  await page.getByRole('checkbox', { name: 'Configurações específicas para este lote' }).check();
  await page.getByRole('radio', { name: 'ficam como existem' }).check();
  await expect(page.locator('.keep-others')).toContainText('A proposta altera só: L005.');
  await page.getByRole('button', { name: 'Gerar proposta' }).click();
  await expect(page.locator('table tr', { hasText: 'L005' }).first()).toContainText(
    'Lote alterado na proposta',
    {
      timeout: 30_000,
    },
  );
  expect(await cells('L004')).toEqual(before);
  await expect(page.locator('table tr', { hasText: 'Lote alterado na proposta' })).toHaveCount(1);
  await page.screenshot({ path: 'test-results/keep-others.png' });
  expect(errors).toEqual([]);
});
