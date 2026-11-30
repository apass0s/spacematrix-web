import { LANGS, lang, setLang, t, type Lang } from '../i18n';
import { dataset, resetAnalysis, scenario, type Scenario } from '../store/app';

export function Header() {
  const soon = t('header.comingSoon');
  return (
    <header class="app-header">
      <div class="brand">
        <span class="logo" aria-hidden="true">
          ▮▮▮
        </span>
        <div>
          <div class="title">{t('app.name')}</div>
          <div class="tagline small">{t('app.tagline')}</div>
        </div>
      </div>
      <nav class="header-actions" aria-label="main">
        <label class="inline">
          {t('header.scenario')}{' '}
          <select
            value={scenario.value}
            onChange={(e) => (scenario.value = (e.currentTarget as HTMLSelectElement).value as Scenario)}
          >
            <option value="existing">{t('header.scenario.existing')}</option>
            <option value="proposal" disabled title={soon}>
              {t('header.scenario.proposal')}
            </option>
          </select>
        </label>
        {dataset.value && (
          <button class="btn ghost" onClick={resetAnalysis}>
            {t('header.newAnalysis')}
          </button>
        )}
        {(['header.project', 'header.corrections', 'header.settings', 'header.about'] as const).map((k) => (
          <button class="btn ghost" disabled title={soon} key={k}>
            {t(k)}
          </button>
        ))}
        <div class="lang-switch" role="group" aria-label={t('header.language')}>
          {LANGS.map((l: Lang) => (
            <button key={l} class={`btn small ${lang.value === l ? 'active' : 'ghost'}`} aria-pressed={lang.value === l} onClick={() => setLang(l)}>
              {l === 'pt-BR' ? 'PT-BR' : 'EN'}
            </button>
          ))}
        </div>
      </nav>
    </header>
  );
}
