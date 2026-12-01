import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
const URL = process.env.LIVE_URL ?? 'https://apass0s.github.io/spacematrix-web/';
test.skip(!existsSync(join(process.cwd(), 'dados', 'lotes.dxf')), 'needs ./dados');
const DIR = join(process.cwd(), 'dados');
const FILES = {
  buildings: 'edificacoes.dxf',
  lots: 'lotes.dxf',
  external: 'externas.dxf',
  internal: 'internas.dxf',
};
test('live site end to end', async ({ page }) => {
  const errors: string[] = [];
  const failed: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('requestfailed', (r) => failed.push(r.url()));
  page.on('response', (r) => r.status() >= 400 && failed.push(`${r.status()} ${r.url()}`));
  await page.goto(URL);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Carregue os quatro arquivos');
  await expect(page.getByRole('button', { name: /dados de desenvolvimento/ })).toHaveCount(0); // dev-only
  await expect(page.locator('.credit')).toContainText('LInA-UFC');
  for (const [role, f] of Object.entries(FILES)) await page.setInputFiles(`#file-${role}`, join(DIR, f));
  await page.getByRole('button', { name: 'Ler arquivos' }).click();
  await expect(page.getByRole('heading', { name: /Relatório de correções/ })).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.locator('.sidebar .kv').first()).toContainText('24');
  await page.getByRole('button', { name: 'Aceitar e analisar' }).click();
  await expect(page.getByRole('heading', { name: /Indicadores do tecido/ })).toBeVisible();
  await page.getByRole('radio', { name: '3D', exact: true }).click();
  await expect(page.locator('canvas.map3d-canvas')).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Sobre', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('BERGHAUSER PONT');
  await page.screenshot({ path: 'test-results/live.png' });
  expect(failed).toEqual([]);
  expect(errors).toEqual([]);
});
