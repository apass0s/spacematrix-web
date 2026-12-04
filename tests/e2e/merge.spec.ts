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

test('proposal: pick lots on the map with a rectangle and merge them into one outline', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Testar com dados de exemplo' }).click();
  await page.getByRole('button', { name: 'Aceitar e analisar' }).click({ timeout: 30_000 });
  await page.getByRole('radio', { name: 'Proposta' }).click();
  await page.locator('table tr', { hasText: 'L005' }).first().click();
  await page.getByRole('button', { name: 'Selecionar lotes no mapa para remembrar…' }).click();
  // a lot clicked in the table is not picked: the pick starts empty
  const status = page.locator('.merge-pick [role=status]');
  await expect(status).toHaveText('Nenhum lote selecionado ainda.');
  // drag a rectangle over the whole map: the pick keeps to one island (all its lots)
  await page.getByRole('radio', { name: 'Retângulo' }).click();
  const box = (await page.locator('.views canvas').first().boundingBox())!;
  await page.mouse.move(box.x + 5, box.y + 5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 5, box.y + box.height - 5, { steps: 5 });
  await page.mouse.up();
  await expect(status).toContainText(/^Selecionados \(\d+\): L/);
  await expect(page.getByRole('tab', { name: /^Lotes/ })).toHaveAttribute('aria-selected', 'true');
  await page.screenshot({ path: 'test-results/merge-pick.png' });
  const merge = page.getByRole('button', { name: 'Remembrar selecionados' });
  await expect(merge).toBeEnabled();
  await merge.click();
  await page.getByRole('button', { name: 'Gerar proposta' }).click();
  const row = page.locator('table tr', { hasText: 'Lotes remembrados na proposta' });
  await expect(row).toHaveCount(1, { timeout: 30_000 });
  await expect(row.locator('td').nth(9)).toHaveText('1');
  await row.click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'test-results/merge-pick-done.png' });
  expect(errors).toEqual([]);
});
