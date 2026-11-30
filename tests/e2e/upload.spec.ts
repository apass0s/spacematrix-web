import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const DIR = join(process.cwd(), 'dados');
const FILES = { buildings: 'edificacoes.dxf', lots: 'lotes.dxf', external: 'externas.dxf', internal: 'internas.dxf' };
const available = Object.values(FILES).every((f) => existsSync(join(DIR, f)));

test.skip(!available, 'needs ./dados');

async function canvasCoverage(page: Page) {
  return page.locator('canvas').evaluate((c: HTMLCanvasElement) => {
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i]! > 0) n++;
    return n / (d.length / 4);
  });
}

test('upload → correction report → accept → main map', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Carregue os quatro arquivos');
  for (const [role, f] of Object.entries(FILES)) await page.setInputFiles(`#file-${role}`, join(DIR, f));
  await expect(page.locator('.slot.ok')).toHaveCount(4);
  await page.getByRole('button', { name: 'Ler arquivos' }).click();

  // Step 2: report
  await expect(page.getByRole('heading', { name: 'Relatório de correções' })).toBeVisible({ timeout: 30_000 });
  const side = page.locator('.sidebar');
  await expect(side).toContainText(/325\.979,[0-9] m²/);
  await expect(side.locator('.kv').first()).toContainText('24');
  await expect(side).toContainText('Lacuna na rede fechada');
  await expect.poll(() => canvasCoverage(page), { timeout: 5000 }).toBeGreaterThan(0.05);
  await page.screenshot({ path: 'test-results/report.png' });

  // select a fix from the list → highlighted
  await side.locator('.fix-row').filter({ hasText: 'Lacuna' }).first().click();
  await expect(side.locator('.fix-row.selected')).toHaveCount(1);

  // CSV download
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Baixar CSV' }).click()]);
  const csv = readFileSync((await dl.path())!, 'utf8');
  expect(csv.split('\n')[0]).toContain('id,type,severity');
  expect(csv).toContain('gapClosed');

  // language switch
  await page.getByRole('button', { name: 'EN', exact: true }).click();
  await expect(side).toContainText(/325,979\.[0-9] m²/);
  await expect(page.getByRole('heading', { name: 'Correction report' })).toBeVisible();

  // accept → main
  await page.getByRole('button', { name: 'Accept and analyse' }).click();
  await expect(page.getByRole('heading', { name: 'Fabric indicators' })).toBeVisible();
  await expect.poll(() => canvasCoverage(page), { timeout: 5000 }).toBeGreaterThan(0.05);

  // fabric indicators: with the default 1 level, FSI = GSI; N ≈ (3,808.9 + 3,321.3/2)/325,979 ≈ 0.0168
  const panel = page.locator('.kv.ind');
  const ind = async (name: string) => parseFloat((await panel.locator(`dt:text-is("${name}") + dd`).innerText()).replace(/,/g, ''));
  const gsi = await ind('GSI');
  expect(gsi).toBeGreaterThan(0.12);
  expect(await ind('FSI')).toBeCloseTo(gsi, 3);
  expect(await ind('N')).toBeCloseTo(0.0168, 3);

  // height editing: all buildings → 2 levels → FSI doubles; undo restores
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await expect(page.locator('#heights-title ~ p').first()).toContainText('353');
  await page.getByLabel('Number of levels').first().check();
  await page.locator('#height-value').fill('2');
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect.poll(() => ind('FSI')).toBeCloseTo(2 * gsi, 3);
  await page.locator('canvas').focus();
  await page.keyboard.press('Control+z');
  await expect.poll(() => ind('FSI')).toBeCloseTo(gsi, 3);
  await page.keyboard.press('Control+y');
  await expect.poll(() => ind('FSI')).toBeCloseTo(2 * gsi, 3);
  await page.screenshot({ path: 'test-results/main.png' });

  // data table: islands tab has 24 rows; clicking a row focuses it
  await page.getByRole('tab', { name: /Islands/ }).click();
  await expect(page.locator('table.grid tbody tr')).toHaveCount(24);
  await page.locator('table.grid tbody tr').first().click();
  await expect(page.locator('table.grid tbody tr.selected')).toHaveCount(1);

  // project: download JSON, start over, reopen → heights kept
  await page.getByRole('button', { name: 'Project' }).click();
  const [pj] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Download file/ }).click()]);
  const projectPath = (await pj.path())!;
  const saved = JSON.parse(readFileSync(projectPath, 'utf8'));
  expect(Object.keys(saved.heights).length).toBe(353);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'New analysis' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Project' }).click();
  await page.setInputFiles('#project-file', projectPath);
  await expect(page.getByRole('heading', { name: 'Fabric indicators' })).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => ind('FSI')).toBeCloseTo(2 * gsi, 3);
  expect(errors).toEqual([]);
});
