import { LANGS, lang, setLang, t, type Lang } from '../i18n';
import { useState } from 'preact/hooks';
import { focused, resetHeights, selectedBuildings } from '../store/analysis';
import { resetAnalysis, result, scenario, step, type Scenario } from '../store/app';
import { ProjectDialog, SettingsDialog } from './Dialogs';
import { resetDesign } from '../store/design';
import { AboutDialog } from './Info';

function newAnalysis() {
  resetAnalysis();
  resetHeights();
  resetDesign();
  scenario.value = 'existing';
  selectedBuildings.value = [];
  focused.value = null;
}

export function Header() {
  const [dialog, setDialog] = useState<'project' | 'settings' | 'about' | null>(null);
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
            <option value="proposal" disabled={!result.value}>
              {t('header.scenario.proposal')}
            </option>
          </select>
        </label>
        {result.value && (
          <button class="btn ghost" onClick={newAnalysis}>
            {t('header.newAnalysis')}
          </button>
        )}
        <button
          class={`btn ${step.value === 'report' ? 'active' : 'ghost'}`}
          disabled={!result.value}
          aria-pressed={step.value === 'report'}
          onClick={() => (step.value = step.value === 'report' ? 'main' : 'report')}
        >
          {t('header.corrections')}
        </button>
        <button class="btn ghost" onClick={() => setDialog('project')}>
          {t('header.project')}
        </button>
        <button class="btn ghost" onClick={() => setDialog('settings')}>
          {t('header.settings')}
        </button>
        <button class="btn ghost" onClick={() => setDialog('about')}>
          {t('header.about')}
        </button>
        <div class="lang-switch" role="group" aria-label={t('header.language')}>
          {LANGS.map((l: Lang) => (
            <button
              key={l}
              class={`btn small ${lang.value === l ? 'active' : 'ghost'}`}
              aria-pressed={lang.value === l}
              onClick={() => setLang(l)}
            >
              {l === 'pt-BR' ? 'PT-BR' : 'EN'}
            </button>
          ))}
        </div>
      </nav>
      {dialog === 'project' && <ProjectDialog onClose={() => setDialog(null)} />}
      {dialog === 'settings' && <SettingsDialog onClose={() => setDialog(null)} />}
      {dialog === 'about' && <AboutDialog onClose={() => setDialog(null)} />}
    </header>
  );
}
