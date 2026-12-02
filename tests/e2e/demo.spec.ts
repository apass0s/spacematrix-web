import { expect, test } from '@playwright/test';

test('example data: one click loads the files and the heights; the ZIP can be downloaded', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/');
  const [dl] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name: /Baixar os arquivos de exemplo/ }).click(),
  ]);
  expect(dl.suggestedFilename()).toBe('spacematrix-exemplo.zip');
  await page.screenshot({ path: 'test-results/demo-upload.png', fullPage: true });
  await page.getByRole('button', { name: 'Testar com dados de exemplo' }).click();
  await expect(page.getByRole('heading', { name: 'Relatório de correções' })).toBeVisible({
    timeout: 30_000,
  });
  await page.screenshot({ path: 'test-results/demo-report.png' });
  await page.getByRole('button', { name: 'Aceitar e analisar' }).click();
  await expect(page.getByRole('heading', { name: /Indicadores do tecido/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sem altura (1)' })).toBeVisible(); // only the kiosk
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'test-results/demo-2d.png' });
  await page.getByRole('radio', { name: '3D', exact: true }).click();
  await expect(page.locator('canvas.map3d-canvas')).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(1000);
  await page.screenshot({ path: 'test-results/demo-3d.png' });
  expect(errors).toEqual([]);
});
