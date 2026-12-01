// Accessibility (axe-core, WCAG 2.1 A/AA) on every screen and in a dialog.
import AxeBuilder from '@axe-core/playwright';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const available = existsSync(join(process.cwd(), 'dados', 'lotes.dxf'));

async function audit(page: Page, name: string) {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const summary = r.violations.map(
    (v) =>
      `${v.id} (${v.impact}): ${v.nodes.length}× — ${v.nodes
        .slice(0, 3)
        .map((n) => n.target.join(' '))
        .join(' | ')}`,
  );
  expect(summary, `${name}\n${summary.join('\n')}`).toEqual([]);
}

test('upload screen', async ({ page }) => {
  await page.goto('/');
  await audit(page, 'upload');
});

test('report, main screen, dialogs', async ({ page }) => {
  test.skip(!available, 'needs ./dados');
  await page.goto('/');
  await page.getByRole('button', { name: /dados de desenvolvimento/ }).click();
  await expect(page.getByRole('heading', { name: /Relatório de correções/ })).toBeVisible({
    timeout: 30_000,
  });
  await audit(page, 'report');
  await page.getByRole('button', { name: 'Aceitar e analisar' }).click();
  await expect(page.getByRole('heading', { name: /Indicadores do tecido/ })).toBeVisible();
  await audit(page, 'main');
  await page.getByRole('button', { name: /Sobre: FSI/ }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await audit(page, 'info dialog');
  await page.keyboard.press('Escape');
  await page.locator('.scenario-switch').getByRole('radio', { name: 'Proposta', exact: true }).click();
  await audit(page, 'proposal');
});
