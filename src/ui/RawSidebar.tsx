import { ROLES, type RawDataset, type Role } from '../dxf/dataset';
import { fmt, t } from '../i18n';
import { hiddenLayers, visibleRoles } from '../store/app';

const SWATCH: Record<Role, string> = { lots: '#ece7d9', buildings: '#4b5060', internal: '#d0621b', external: '#b3261e' };

function toggleLayer(role: Role, layer: string) {
  const cur = hiddenLayers.value[role] ?? [];
  hiddenLayers.value = { ...hiddenLayers.value, [role]: cur.includes(layer) ? cur.filter((l) => l !== layer) : [...cur, layer] };
}

export function RawSidebar({ ds }: { ds: RawDataset }) {
  return (
    <aside class="sidebar" aria-label={t('raw.title')}>
      <h2>{t('raw.title')}</h2>
      <p class="note small">{t('raw.phaseNote')}</p>
      {ROLES.map((role) => {
        const r = ds.roles[role];
        if (!r) return null;
        const layers = Object.entries(r.layers);
        const hidden = hiddenLayers.value[role] ?? [];
        return (
          <section class="card" key={role}>
            <h3>
              <label class="inline">
                <input
                  type="checkbox"
                  checked={visibleRoles.value[role]}
                  onChange={() => (visibleRoles.value = { ...visibleRoles.value, [role]: !visibleRoles.value[role] })}
                />
                <span class="swatch" style={{ background: SWATCH[role] }} aria-hidden="true" />
                {t(`role.${role}`)}
              </label>
            </h3>
            <dl class="kv small">
              <dt>{t('raw.features')}</dt>
              <dd>{fmt(r.stats.count, 0)}</dd>
              {r.stats.area > 0 && (
                <>
                  <dt>{t('raw.area')}</dt>
                  <dd>{fmt(r.stats.area, 1)} m²</dd>
                </>
              )}
              {r.lines.length > 0 && (
                <>
                  <dt>{t('raw.length')}</dt>
                  <dd>{fmt(r.stats.length, 1)} m</dd>
                </>
              )}
              <dt>{t('raw.entities')}</dt>
              <dd>
                {Object.entries(r.entityCounts)
                  .map(([k, v]) => `${k} ${v}`)
                  .join(', ')}
              </dd>
              <dt>{t('raw.version')}</dt>
              <dd>
                {r.version ?? '—'} · <span title={r.fileName}>{r.fileName}</span>
              </dd>
              <dt>{t('raw.units')}</dt>
              <dd>{t('raw.unitsDeclared', { declared: r.units.declared, used: r.units.unit })}</dd>
            </dl>
            {layers.length > 1 && (
              <fieldset class="layers small">
                <legend>{t('raw.layerFilter')}</legend>
                {layers.map(([name, n]) => (
                  <label class="inline" key={name}>
                    <input type="checkbox" checked={!hidden.includes(name)} onChange={() => toggleLayer(role, name)} />
                    {name} ({n})
                  </label>
                ))}
              </fieldset>
            )}
            {(r.warnings.length > 0 || r.errors.length > 0) && (
              <ul class="msgs small">
                {r.errors.map((m, i) => (
                  <li class="error" key={`e${i}`}>
                    {t(m.code, m.params)}
                  </li>
                ))}
                {r.warnings.map((m, i) => (
                  <li class="warn" key={`w${i}`}>
                    {t(m.code, m.params)}
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
      <p class="small muted">
        {t('raw.origin')}: E {fmt(ds.origin[0], 0)} · N {fmt(ds.origin[1], 0)}
      </p>
    </aside>
  );
}
