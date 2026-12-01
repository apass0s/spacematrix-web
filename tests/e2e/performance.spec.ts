// Browser performance with 3,000 lots / 5,000 buildings (PROMPT §11). Synthetic DXF files are
// generated on the fly; timings are written to test-results/perf-browser.txt.
import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { syntheticFabric } from '../fixtures/synthetic';
import { dxf, hatchPoly, lwpoly } from '../fixtures/dxfBuilder';

function files() {
  const raw = syntheticFabric(10, 30);
  const poly = (role: 'buildings' | 'lots') =>
    dxf(
      raw.roles[role]!.polygons.map((p) =>
        hatchPoly(p.rings.map((r) => r.map(([x, y]) => [x, y] as [number, number]))),
      ),
      { insunits: 6 },
    );
  const lines = (role: 'external' | 'internal') =>
    dxf(
      raw.roles[role]!.lines.map((l) =>
        lwpoly(
          l.pts.map(([x, y]) => [x, y] as [number, number]),
          false,
        ),
      ),
      { insunits: 6 },
    );
  return {
    buildings: poly('buildings'),
    lots: poly('lots'),
    external: lines('external'),
    internal: lines('internal'),
  };
}

test('3,000 lots / 5,000 buildings stay responsive', async ({ page }) => {
  test.setTimeout(180_000);
  const f = files();
  const log: string[] = [];
  const time = async (label: string, fn: () => Promise<unknown>) => {
    const t0 = Date.now();
    await fn();
    const ms = Date.now() - t0;
    log.push(`${label}: ${ms} ms`);
    return ms;
  };
  await page.goto('/');
  const names = {
    buildings: 'edificacoes_sint.dxf',
    lots: 'lotes_sint.dxf',
    external: 'externas_sint.dxf',
    internal: 'internas_sint.dxf',
  };
  for (const [role, text] of Object.entries(f))
    await page.setInputFiles(`#file-${role}`, {
      name: names[role as keyof typeof names],
      mimeType: 'application/dxf',
      buffer: Buffer.from(text),
    });
  const tUpload = await time('upload → parse → clean → report', async () => {
    await page.getByRole('button', { name: 'Ler arquivos' }).click();
    await expect(page.getByRole('heading', { name: /Relatório de correções/ })).toBeVisible({
      timeout: 120_000,
    });
  });
  await expect(page.locator('.sidebar .kv').first()).toContainText('100');
  const tMain = await time('accept → main screen (map, table, Spacemate)', async () => {
    await page.getByRole('button', { name: 'Aceitar e analisar' }).click();
    await expect(page.getByRole('heading', { name: /Indicadores do tecido/ })).toBeVisible({
      timeout: 60_000,
    });
    await expect(page.locator('table.grid tbody tr')).toHaveCount(3000, { timeout: 60_000 });
  });
  const tEdit = await time(
    'height edit on all 5,000 buildings → indicators, map, table, Spacemate',
    async () => {
      await page.getByRole('button', { name: 'Todas', exact: true }).click();
      await page.locator('#height-value').fill('3');
      await page.getByRole('button', { name: 'Aplicar', exact: true }).click();
      await expect(
        page.locator('#heights-title ~ p[role="status"], .card p[role="status"]').first(),
      ).toContainText(/5[.,]?000/, { timeout: 60_000 });
    },
  );
  const tPan = await time('10 zoom steps on the 2D map', async () => {
    const c = page.locator('canvas.map-canvas');
    const box = (await c.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    for (let i = 0; i < 10; i++) await page.mouse.wheel(0, i < 5 ? -200 : 200);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  });
  const t3d = await time('switch to 3D (lazy load + 5,000 extrusions)', async () => {
    await page.getByRole('radio', { name: '3D', exact: true }).click();
    await expect(page.locator('canvas.map3d-canvas')).toBeVisible({ timeout: 60_000 });
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  });
  mkdirSync('test-results', { recursive: true });
  writeFileSync('test-results/perf-browser.txt', log.join('\n') + '\n');
  expect(tUpload).toBeLessThan(60_000);
  expect(tMain).toBeLessThan(15_000);
  expect(tEdit).toBeLessThan(5_000);
  expect(tPan).toBeLessThan(5_000);
  expect(t3d).toBeLessThan(15_000);
});
