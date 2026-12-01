// Fabric indicators (PROMPT §5): FSI, GSI, N_f (m/m² and m/ha), L, OSR, T — with the parts of N_f.
import { fmt, t } from '../i18n';
import type { FabricInd } from '../indicators/compute';
import { InfoButton } from './Info';

const v = (x: number | null, d: number) => (x === null ? '—' : fmt(x, d));

export function FabricPanel({ f }: { f: FabricInd }) {
  const nTip = t('ind.nParts', { li: fmt(f.lI, 1), le: fmt(f.lE, 1), af: fmt(f.A, 1) });
  return (
    <section class="card" aria-labelledby="fabric-title">
      <h2 class="h3" id="fabric-title">
        {t('ind.fabricTitle')} <InfoButton topic="aggregation" />
      </h2>
      <dl class="kv ind">
        <dt title={t('ind.fsi')}>
          FSI <InfoButton topic="fsi" />
        </dt>
        <dd>{v(f.FSI, 3)}</dd>
        <dt title={t('ind.gsi')}>
          GSI <InfoButton topic="gsi" />
        </dt>
        <dd>{v(f.GSI, 3)}</dd>
        <dt title={nTip}>
          N <InfoButton topic="n" />
        </dt>
        <dd title={nTip}>
          {v(f.N, 4)} m/m² ({f.N === null ? '—' : fmt(f.N * 10000, 0)} m/ha)
        </dd>
        <dt title={t('ind.l')}>
          L <InfoButton topic="l" />
        </dt>
        <dd>{v(f.L, 2)}</dd>
        <dt title={t('ind.osr')}>
          OSR <InfoButton topic="osr" />
        </dt>
        <dd>{v(f.OSR, 3)}</dd>
      </dl>
      <dl class="kv small">
        <dt>
          A_f <InfoButton topic="aggregation" />
        </dt>
        <dd>{fmt(f.A, 1)} m²</dd>
        <dt>
          Σl_i <InfoButton topic="n" />
        </dt>
        <dd>{fmt(f.lI, 1)} m</dd>
        <dt>
          Σl_e <InfoButton topic="n" />
        </dt>
        <dd>{fmt(f.lE, 1)} m</dd>
        <dt>
          B <InfoButton topic="gsi" />
        </dt>
        <dd>{fmt(f.B, 1)} m²</dd>
        <dt>
          F <InfoButton topic="heights" />
        </dt>
        <dd>{fmt(f.F, 1)} m²</dd>
        <dt>{t('entity.buildings')}</dt>
        <dd>{fmt(f.n, 0)}</dd>
      </dl>
    </section>
  );
}
