// Fabric indicators (PROMPT §5): FSI, GSI, N_f (m/m² and m/ha), L, OSR, T — with the parts of N_f.
import { fmt, t } from '../i18n';
import type { FabricInd } from '../indicators/compute';

const v = (x: number | null, d: number) => (x === null ? '—' : fmt(x, d));

export function FabricPanel({ f }: { f: FabricInd }) {
  const nTip = t('ind.nParts', { li: fmt(f.lI, 1), le: fmt(f.lE, 1), af: fmt(f.A, 1) });
  return (
    <section class="card" aria-labelledby="fabric-title">
      <h2 class="h3" id="fabric-title">
        {t('ind.fabricTitle')}
      </h2>
      <dl class="kv ind">
        <dt title={t('ind.fsi')}>FSI</dt>
        <dd>{v(f.FSI, 3)}</dd>
        <dt title={t('ind.gsi')}>GSI</dt>
        <dd>{v(f.GSI, 3)}</dd>
        <dt title={nTip}>N</dt>
        <dd title={nTip}>
          {v(f.N, 4)} m/m² ({f.N === null ? '—' : fmt(f.N * 10000, 0)} m/ha)
        </dd>
        <dt title={t('ind.l')}>L</dt>
        <dd>{v(f.L, 2)}</dd>
        <dt title={t('ind.osr')}>OSR</dt>
        <dd>{v(f.OSR, 3)}</dd>
      </dl>
      <p class="small muted">{nTip}</p>
      <dl class="kv small">
        <dt>A_f</dt>
        <dd>{fmt(f.A, 1)} m²</dd>
        <dt>B</dt>
        <dd>{fmt(f.B, 1)} m²</dd>
        <dt>F</dt>
        <dd>{fmt(f.F, 1)} m²</dd>
        <dt>{t('entity.buildings')}</dt>
        <dd>{fmt(f.n, 0)}</dd>
      </dl>
    </section>
  );
}
