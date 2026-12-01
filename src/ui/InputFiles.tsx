// What was read from each file: counts, units (with warnings), entities, and a layer filter
// (shown when a file has more than one layer; excluded layers are left out of the cleaning).
import { ROLES, type RawDataset, type Role } from '../dxf/dataset';
import { fmt, t } from '../i18n';
import { excludedLayers, runClean } from '../store/app';

function toggleLayer(role: Role, layer: string) {
  const cur = excludedLayers.value[role] ?? [];
  excludedLayers.value = {
    ...excludedLayers.value,
    [role]: cur.includes(layer) ? cur.filter((l) => l !== layer) : [...cur, layer],
  };
  void runClean();
}

export function InputFiles({ ds }: { ds: RawDataset }) {
  const nWarn = ROLES.reduce((s, r) => s + (ds.roles[r]?.warnings.length ?? 0), 0);
  return (
    <details class="card">
      <summary>
        <strong>{t('input.title')}</strong>{' '}
        {nWarn > 0 && <span class="badge warn">{t('input.warnings', { count: nWarn })}</span>}
      </summary>
      {ROLES.map((role) => {
        const r = ds.roles[role];
        if (!r) return null;
        const layers = Object.entries(r.layers);
        const excl = excludedLayers.value[role] ?? [];
        return (
          <section class="input-file" key={role}>
            <h3>{t(`role.${role}`)}</h3>
            <dl class="kv small">
              <dt>{t('raw.file')}</dt>
              <dd>
                {r.fileName} ({r.version ?? '—'})
              </dd>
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
              <dt>{t('raw.units')}</dt>
              <dd>{t('raw.unitsDeclared', { declared: r.units.declared, used: r.units.unit })}</dd>
            </dl>
            {layers.length > 1 && (
              <fieldset class="layers small">
                <legend>{t('raw.layerFilter')}</legend>
                {layers.map(([name, n]) => (
                  <label class="inline" key={name}>
                    <input
                      type="checkbox"
                      checked={!excl.includes(name)}
                      onChange={() => toggleLayer(role, name)}
                    />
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
    </details>
  );
}
