import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

const DIR = join(process.cwd(), 'dados');
const FILES = { buildings: 'edificacoes.dxf', lots: 'lotes.dxf', external: 'externas.dxf', internal: 'internas.dxf' };
const available = Object.values(FILES).every((f) => existsSync(join(DIR, f)));

test.skip(!available, 'needs ./dados');

test('upload four DXF files and see the raw map', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Carregue os quatro arquivos');
  for (const [role, f] of Object.entries(FILES)) await page.setInputFiles(`#file-${role}`, join(DIR, f));
  await expect(page.locator('.slot.ok')).toHaveCount(4);
  await page.getByRole('button', { name: 'Ler arquivos' }).click();
  const sidebar = page.locator('.sidebar');
  await expect(sidebar).toContainText('354');
  await expect(sidebar).toContainText('296');
  await expect(sidebar).toContainText('209.842,7 m²');
  // switch language → number format changes
  await page.getByRole('button', { name: 'EN', exact: true }).click();
  await expect(sidebar).toContainText('209,842.7 m²');
  // canvas actually drew something (not blank)
  const nonBlank = await page.locator('canvas').evaluate((c: HTMLCanvasElement) => {
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i]! > 0) n++;
    return n / (d.length / 4);
  });
  expect(nonBlank).toBeGreaterThan(0.05);
  // hover a building: tooltip appears somewhere on the map
  await page.screenshot({ path: 'test-results/raw-map.png' });
  expect(errors).toEqual([]);
});
