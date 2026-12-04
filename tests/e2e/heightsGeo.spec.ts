import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { clean } from '../../src/clean/pipeline';
import { buildDataset, guessRole } from '../../src/dxf/dataset';

// a QGIS-like export of the example buildings: GeoJSON in world coordinates, rows in another order
function exportBuildings(): string {
  const raw = buildDataset(
    ['edificacoes.dxf', 'lotes.dxf', 'externas.dxf', 'internas.dxf'].map((name) => ({
      role: guessRole(name)!,
      name,
      bytes: new Uint8Array(readFileSync(`public/demo/${name}`)),
      units: 'auto' as const,
    })),
  );
  const r = clean(raw);
  const [ox, oy] = r.origin;
  const features = r.buildings
    .filter((b) => !b.flags.includes('insideBuilding'))
    .reverse()
    .map((b, i) => ({
      type: 'Feature',
      properties: { fid: i + 1, pavimentos: 3 },
      geometry: {
        type: 'MultiPolygon',
        coordinates: b.geom.map((poly) => poly.map((ring) => ring.map(([x, y]) => [x + ox, y + oy]))),
      },
    }));
  return JSON.stringify({ type: 'FeatureCollection', features });
}

test('heights from a GIS export: matched by location, field chosen in a dialog, one undo step', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Testar com dados de exemplo' }).click();
  await page.getByRole('button', { name: 'Aceitar e analisar' }).click({ timeout: 30_000 });
  await page.setInputFiles('#heights-csv', {
    name: 'edificacoes.geojson',
    mimeType: 'application/geo+json',
    buffer: Buffer.from(exportBuildings()),
  });
  const dlg = page.getByRole('dialog');
  await expect(dlg).toContainText('Alturas de uma exportação de SIG');
  await expect(dlg.locator('select')).toHaveValue('pavimentos');
  await expect(dlg.getByRole('radio', { name: 'Nº de pavimentos' })).toBeChecked();
  await expect(dlg.getByRole('status')).toContainText(/^539 de 547 edificações recebem valor/);
  await page.screenshot({ path: 'test-results/heights-geo.png' });
  await dlg.getByRole('button', { name: 'Aplicar' }).click();
  await expect(page.locator('.card', { hasText: 'Alturas' }).getByRole('status')).toContainText('pavimentos');
  await expect(page.getByRole('button', { name: 'Sem altura (0)' })).toBeVisible();
  expect(errors).toEqual([]);
});
