import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const DIR = join(process.cwd(), 'dados');
const FILES = {
  buildings: 'edificacoes.dxf',
  lots: 'lotes.dxf',
  external: 'externas.dxf',
  internal: 'internas.dxf',
};
const available = Object.values(FILES).every((f) => existsSync(join(DIR, f)));

test.skip(!available, 'needs ./dados');

async function canvasCoverage(page: Page) {
  return page.locator('canvas.map-canvas').evaluate((c: HTMLCanvasElement) => {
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
  await expect(page.getByRole('heading', { name: 'Relatório de correções' })).toBeVisible({
    timeout: 30_000,
  });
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
  const [dl] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Baixar CSV' }).click(),
  ]);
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
  const ind = async (name: string) =>
    parseFloat((await panel.locator(`dt:text-is("${name}") + dd`).innerText()).replace(/,/g, ''));
  const gsi = await ind('GSI');
  expect(gsi).toBeGreaterThan(0.12);
  expect(await ind('FSI')).toBeCloseTo(gsi, 3);
  expect(await ind('N')).toBeCloseTo(0.0168, 3);

  // info dialog: paraphrase with the printed page and the full reference (APA in English)
  await page.getByRole('button', { name: 'About: FSI — building intensity' }).click();
  const dlg = page.getByRole('dialog');
  await expect(dlg).toContainText('p. 96 (FSI)');
  await expect(dlg).toContainText('Berghauser Pont, M., & Haupt, P. (2023)');
  await expect(dlg).toContainText('not affiliated with the authors or the publisher');
  await page.keyboard.press('Escape');
  await expect(dlg).toHaveCount(0);
  await page.getByRole('button', { name: 'About', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('About / References');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /About: How to read the Spacemate/ })
    .click();
  await expect(page.getByRole('dialog').last()).toContainText('p. 99');
  await page.screenshot({ path: 'test-results/info.png' });
  await page.keyboard.press('Escape'); // closes the info dialog only
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await page.keyboard.press('Escape');

  // height editing: all buildings → 2 levels → FSI doubles; undo restores
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await expect(page.locator('#heights-title ~ p').first()).toContainText('353');
  await page.getByRole('radio', { name: 'Number of levels', exact: true }).check();
  await page.locator('#height-value').fill('2');
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect.poll(() => ind('FSI')).toBeCloseTo(2 * gsi, 3);
  await page.locator('canvas').focus();
  await page.keyboard.press('Control+z');
  await expect.poll(() => ind('FSI')).toBeCloseTo(gsi, 3);
  await page.keyboard.press('Control+y');
  await expect.poll(() => ind('FSI')).toBeCloseTo(2 * gsi, 3);
  await page.screenshot({ path: 'test-results/main.png' });

  // legend: fabric line follows the selected indicator
  const legend = page.locator('.legend');
  await expect(legend.locator('.legend-fabric')).toHaveText('Fabric — FSI: 0.26 · N: 0.017 m/m²');
  await expect(legend).not.toContainText('m/ha');
  // lower right corner of the viewport, as in the exported PNG
  const lb = (await legend.boundingBox())!;
  const mb = (await page.locator('.map-wrap').first().boundingBox())!;
  expect(Math.abs(mb.x + mb.width - (lb.x + lb.width) - 12)).toBeLessThanOrEqual(1);
  expect(Math.abs(mb.y + mb.height - (lb.y + lb.height) - 12)).toBeLessThanOrEqual(1);
  await page.getByRole('radio', { name: 'GSI' }).click();
  await expect(legend).toContainText(/Fabric — GSI: 0\.13/);
  await page.getByRole('radio', { name: 'Island', exact: true }).click();
  await expect(legend).toContainText('GSI — by island');
  await page.screenshot({ path: 'test-results/main-gsi-island.png' });

  // 3D view: WebGL canvas draws something; split view shows both maps
  await page.getByRole('radio', { name: '3D', exact: true }).click();
  const gl = page.locator('canvas.map3d-canvas');
  await expect(gl).toBeVisible({ timeout: 20_000 });
  await expect
    .poll(
      () =>
        gl.evaluate((c: HTMLCanvasElement) => {
          const d = document.createElement('canvas');
          d.width = c.width;
          d.height = c.height;
          const x = d.getContext('2d')!;
          x.drawImage(c, 0, 0);
          const px = x.getImageData(0, 0, d.width, d.height).data;
          let n = 0;
          for (let i = 0; i < px.length; i += 4) if (px[i]! < 200 || px[i + 2]! < 200) n++;
          return n / (px.length / 4);
        }),
      { timeout: 10_000 },
    )
    .toBeGreaterThan(0.05);
  await page.screenshot({ path: 'test-results/main-3d.png' });
  await page.getByRole('radio', { name: '2D + 3D' }).click();
  await expect(page.locator('.views.split canvas')).toHaveCount(2);
  await expect.poll(() => canvasCoverage(page), { timeout: 5000 }).toBeGreaterThan(0.05);
  await page.screenshot({ path: 'test-results/main-split.png' });
  await page.getByRole('radio', { name: '2D', exact: true }).click();
  await page.getByRole('radio', { name: 'FSI' }).click();
  await page.getByRole('radio', { name: 'Lot', exact: true }).click();

  // data table: islands tab has 24 rows; clicking a row focuses it
  await page.getByRole('tab', { name: /Islands/ }).click();
  await expect(page.locator('table.grid tbody tr')).toHaveCount(24);
  // the table follows the language switch (headers are translated in a cached computation)
  await page.getByRole('tab', { name: /Lots/ }).click();
  await expect(page.locator('table.grid thead')).toContainText('Island');
  await page.getByRole('button', { name: 'PT-BR', exact: true }).click();
  await expect(page.locator('table.grid thead')).toContainText('Ilha');
  await expect(page.locator('table.grid thead')).toContainText('Avisos');
  await page.getByRole('button', { name: 'EN', exact: true }).click();
  await expect(page.locator('table.grid thead')).toContainText('Warnings');
  await page.getByRole('tab', { name: /Islands/ }).click();
  await page.locator('table.grid tbody tr').first().click();
  await expect(page.locator('table.grid tbody tr.selected')).toHaveCount(1);
  await expect(page.locator('table.grid thead')).toContainText('Cluster');
  await page.getByRole('tab', { name: /Lots/ }).click();
  await expect(page.locator('table.grid thead')).toContainText('Lot cluster');
  await expect(page.locator('table.grid thead')).toContainText('Island cluster');
  // the table can be hidden and shown again
  await page.getByRole('button', { name: /Hide table/ }).click();
  await expect(page.locator('table.grid')).toHaveCount(0);
  await page.getByRole('button', { name: /Show table/ }).click();
  await expect(page.locator('table.grid tbody tr')).toHaveCount(295);
  await page.getByRole('tab', { name: /Islands/ }).click();
  await page.locator('table.grid tbody tr').first().click();

  // Spacemate: 295 lots ●, 24 islands ■, 1 fabric ▲; a lot row highlights lot → island → fabric
  await page.getByRole('radio', { name: 'Spacemate', exact: true }).click();
  const sm = page.locator('.sm-panel');
  await expect(sm.locator('svg circle[data-id^="L"]')).toHaveCount(295, { timeout: 10_000 });
  await expect(sm.locator('svg rect[data-id^="I"]')).toHaveCount(24 + 1); // the island focused in the table is drawn again, emphasised, on top
  await page.getByRole('tab', { name: /Lots/ }).click();
  await page.locator('table.grid tbody tr').nth(2).click();
  await expect(sm).toContainText(/Highlight: lot L\d{3} → island I\d{2} → fabric/);
  await expect(sm.locator('svg polyline[stroke-width="3"]')).toHaveCount(1);
  await expect(sm.locator('g.isolines')).toHaveCount(0); // L/OSR isolines off by default
  // map/diagram → table: picking a lot in the Spacemate highlights its row
  await sm.locator('svg circle[data-id="L200"]').first().dispatchEvent('click');
  await expect(page.locator('table.grid tbody tr.selected')).toHaveCount(1);
  await expect(page.locator('table.grid tbody tr.selected td').first()).toHaveText('L200');
  await sm.locator('.cluster-card > summary').click();
  await sm.getByRole('button', { name: 'Suggest k' }).first().click();
  await expect(sm).toContainText(/best silhouette: k = \d/);
  await sm.getByLabel('Colour 2D/3D maps by cluster').check();
  const [ccsv] = await Promise.all([
    page.waitForEvent('download'),
    sm.getByRole('button', { name: 'Export clusters (CSV)' }).click(),
  ]);
  const clusterCsv = readFileSync((await ccsv.path())!, 'utf8').split('\n');
  expect(clusterCsv[0]).toContain('population,cluster,n,centroid_gsi');
  expect(clusterCsv.filter((l) => l.startsWith('lots,'))).toHaveLength(4);
  const [svg] = await Promise.all([
    page.waitForEvent('download'),
    sm.getByRole('button', { name: 'SVG', exact: true }).click(),
  ]);
  expect(readFileSync((await svg.path())!, 'utf8')).toMatch(
    /^<svg[^>]+xmlns="http:\/\/www\.w3\.org\/2000\/svg"/,
  );
  await page.screenshot({ path: 'test-results/spacemate.png' });
  await page.getByRole('radio', { name: '2D', exact: true }).click();
  await expect(page.locator('.legend')).toContainText('k-means clusters by lot');
  await expect.poll(() => canvasCoverage(page), { timeout: 5000 }).toBeGreaterThan(0.05);
  await page.screenshot({ path: 'test-results/main-clusters.png' });
  const [png] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('.map-wrap').first().getByRole('button', { name: 'PNG', exact: true }).click(),
  ]);
  expect(
    readFileSync((await png.path())!)
      .subarray(1, 4)
      .toString(),
  ).toBe('PNG');

  // design tool: proposal for island I01 with the defaults (GSI_max 0.6, L_max 4, FSI_max 1.8)
  await page.locator('.scenario-switch').getByRole('radio', { name: 'Proposal', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Design tool' })).toBeVisible();
  await page.locator('.card.design select').selectOption('I01');
  await page.getByRole('button', { name: 'Generate proposal' }).click();
  const cmp = page.locator('table.compare');
  await expect(cmp).toBeVisible({ timeout: 20_000 });
  await expect(cmp).toContainText('I01');
  await expect(page.locator('section[aria-labelledby="compare-title"]')).toContainText(
    /building\(s\) generated; 0 lot\(s\) limited by L_max/,
  );
  // every lot of I01 now has FSI ≈ 1.8 (footprints within 0.5 %)
  await page.getByRole('tab', { name: /Lots/ }).click();
  const fsiOfI01 = await page.locator('table.grid tbody tr').evaluateAll(
    (rows) =>
      rows
        .map((r) => [...r.querySelectorAll('td')].map((td) => td.textContent ?? ''))
        .filter((c) => c[1] === 'I01')
        .map((c) => parseFloat(c[6]!.replace(/,/g, ''))), // columns: ID, Island, A, B, F, GSI, FSI, L, …
  );
  expect(fsiOfI01.length).toBeGreaterThan(5);
  for (const f of fsiOfI01) expect(Math.abs(f / 1.8 - 1)).toBeLessThanOrEqual(0.006);
  // Spacemate: ghosts + 2 arrows (island, fabric)
  await expect(sm.locator('[data-ghost]').first()).toBeAttached();
  await expect(sm.locator('line[marker-end]')).toHaveCount(2);
  await page.screenshot({ path: 'test-results/design.png' });
  // exports
  const [dxf] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export DXF' }).click(),
  ]);
  const dxfText = readFileSync((await dxf.path())!, 'utf8');
  expect(dxfText).toContain('AC1009');
  expect(dxfText).toContain('PROPOSTA_I01');
  const [gj] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export GeoJSON' }).click(),
  ]);
  const geo = JSON.parse(readFileSync((await gj.path())!, 'utf8'));
  expect(geo.features.length).toBe(fsiOfI01.length);
  expect(geo.features[0].geometry.coordinates[0][0][0][0]).toBeGreaterThan(686000); // world coordinates
  // second proposal with a 4 m front setback: applied to every lot of I01 (all face the street)
  await page.getByLabel('Minimum front setback').first().fill('4');
  await page.getByRole('button', { name: 'Generate proposal' }).click();
  const props = page.locator('ul.proposal-list li');
  await expect(props).toHaveCount(3); // existing + 2 proposals
  await expect(page.locator('section[aria-labelledby="compare-title"]')).toContainText(
    'Front setback applied to 16 lot(s)',
  );
  await page.getByLabel('Slice buildings into blocks').first().check();
  // typed key by key (as a user does): "6" must not be clamped to the minimum (10) on the way to "600"
  const maxArea = page.getByLabel('Max. footprint per block').first();
  await maxArea.fill('');
  await maxArea.pressSequentially('600');
  await expect(maxArea).toHaveValue('600');
  await maxArea.fill('');
  await maxArea.pressSequentially('5'); // below the minimum while typing: kept as typed…
  await expect(maxArea).toHaveValue('5');
  await maxArea.press('Tab'); // …and clamped to the minimum on leaving the field
  await expect(maxArea).toHaveValue('10');
  await maxArea.fill('');
  await maxArea.pressSequentially('150');
  await maxArea.press('Enter');
  // specific settings for one lot of I01 (picked in the table): actual GSI 0.3 and L 4 → FSI 1.2
  const firstI01 = page
    .locator('table.grid tbody tr')
    .filter({ has: page.locator('td:nth-child(2)', { hasText: /^I01$/ }) })
    .first();
  const lotOfI01 = (await firstI01.locator('td').first().textContent())!.trim();
  await firstI01.click();
  const lotSet = page.locator('fieldset.lot-set');
  await expect(lotSet).toContainText(`Selected lot: ${lotOfI01}`);
  await expect(lotSet).toContainText('This lot follows the island settings');
  await lotSet.getByLabel('Specific settings for this lot').check();
  await lotSet.getByLabel(/^Levels \(L\)/).fill('4');
  await lotSet.getByLabel(/^GSI/).fill('0.3');
  await expect(lotSet.getByLabel(/^FSI/)).toHaveValue('1.2');
  // slider limits come from the island settings (GSI_max 0.6, FSI_max 1.8, L_max 4, setback 4 m)
  await expect(lotSet.getByLabel(/^GSI/)).toHaveAttribute('max', '0.6');
  await expect(lotSet.getByLabel(/^FSI/)).toHaveAttribute('max', '1.8');
  await expect(lotSet.getByLabel(/^Levels/)).toHaveAttribute('max', '4');
  // setback: a number field with only a minimum (the island's)
  const lotSetback = lotSet.getByLabel('Minimum front setback');
  await expect(lotSetback).toHaveAttribute('type', 'number');
  await lotSetback.fill('2');
  await lotSetback.press('Tab');
  await expect(lotSetback).toHaveValue('4');
  await page.getByRole('button', { name: /^Update Proposal 2/ }).click();
  await expect(props).toHaveCount(3); // updated in place, no new proposal
  await expect(props.nth(2)).toContainText('blocks ≤ 150 m², gap 4.0 m');
  await expect(props.nth(2)).toContainText('1 lot(s) with specific settings');
  const lotRow = await page
    .locator('table.grid tbody tr')
    .filter({ has: page.locator('td:first-child', { hasText: new RegExp(`^${lotOfI01}$`) }) })
    .locator('td')
    .allTextContents();
  expect(parseFloat(lotRow[7]!)).toBeCloseTo(4, 5); // L
  expect(Math.abs(parseFloat(lotRow[5]!) / 0.3 - 1)).toBeLessThanOrEqual(0.006); // GSI
  await page.getByRole('radio', { name: '3D', exact: true }).click();
  await expect(page.locator('canvas.map3d-canvas')).toBeVisible({ timeout: 20_000 });
  await page.screenshot({ path: 'test-results/design-sliced-3d.png' });
  await page.getByRole('radio', { name: '2D', exact: true }).click();
  await page.screenshot({ path: 'test-results/design-panel.png' });
  await props
    .nth(2)
    .getByRole('button', { name: /Delete/ })
    .click();
  await expect(props).toHaveCount(2);
  // picking a proposal loads its settings back into the panel (Proposal 1: no setback, no lot settings)
  await props.nth(1).getByRole('radio').check();
  await expect(page.getByLabel('Minimum front setback').first()).toHaveValue('0');
  await expect(page.locator('fieldset.lot-set')).toContainText('This lot follows the island settings');
  await page.locator('.scenario-switch').getByRole('radio', { name: 'Existing', exact: true }).click();

  // project: download JSON, start over, reopen → heights kept
  await page.getByRole('button', { name: 'Project' }).click();
  const [pj] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /Download file/ }).click(),
  ]);
  const projectPath = (await pj.path())!;
  const saved = JSON.parse(readFileSync(projectPath, 'utf8'));
  expect(Object.keys(saved.heights).length).toBe(353);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'New analysis' }).click();
  await expect(page.getByRole('dialog')).toContainText('Start a new analysis?');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('heading', { name: 'Fabric indicators' })).toBeVisible();
  await page.getByRole('button', { name: 'New analysis' }).click();
  await page.getByRole('button', { name: 'Discard and start over' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Project' }).click();
  await page.setInputFiles('#project-file', projectPath);
  await expect(page.getByRole('heading', { name: 'Fabric indicators' })).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => ind('FSI')).toBeCloseTo(2 * gsi, 3);
  expect(errors).toEqual([]);
});
