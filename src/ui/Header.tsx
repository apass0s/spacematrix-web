import { LANGS, lang, setLang, t, type Lang } from '../i18n';
import { useState } from 'preact/hooks';
import {
  applyPendingHeights,
  focused,
  pendingHeights,
  resetHeights,
  selectedBuildings,
} from '../store/analysis';
import { resetAnalysis, result, scenario, step } from '../store/app';
import { ProjectDialog, SettingsDialog } from './Dialogs';
import { resetDesign } from '../store/design';
import { AboutDialog } from './Info';
import { Modal } from './Modal';

function newAnalysis() {
  resetAnalysis();
  resetHeights();
  pendingHeights.value = null;
  resetDesign();
  scenario.value = 'existing';
  selectedBuildings.value = [];
  focused.value = null;
}

export function Header() {
  const [dialog, setDialog] = useState<'project' | 'settings' | 'about' | 'newAnalysis' | null>(null);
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
      {/* scenario: large buttons left-aligned with the map area, only on the analysis screen */}
      {result.value && step.value === 'main' && (
        <div class="scenario-switch" role="radiogroup" aria-label={t('header.scenario')}>
          {(['existing', 'proposal'] as const).map((s) => (
            <button
              key={s}
              role="radio"
              aria-checked={scenario.value === s}
              class={`btn scenario ${scenario.value === s ? 'active' : ''}`}
              onClick={() => (scenario.value = s)}
            >
              {t(`header.scenario.${s}`)}
            </button>
          ))}
        </div>
      )}
      <nav class="header-actions" aria-label="main">
        {result.value && (
          <button class="btn ghost" onClick={() => setDialog('newAnalysis')}>
            {t('header.newAnalysis')}
          </button>
        )}
        <button
          class={`btn ${step.value === 'report' ? 'active' : 'ghost'}`}
          disabled={!result.value}
          aria-pressed={step.value === 'report'}
          onClick={() => {
            if (step.value === 'report') applyPendingHeights();
            step.value = step.value === 'report' ? 'main' : 'report';
          }}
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
      {dialog === 'newAnalysis' && (
        <Modal title={t('newAnalysis.title')} onClose={() => setDialog(null)}>
          <p>{t('newAnalysis.body')}</p>
          <p class="small muted">{t('newAnalysis.hint')}</p>
          <div class="row">
            <button class="btn" onClick={() => setDialog('project')}>
              {t('newAnalysis.save')}
            </button>
            <button class="btn ghost" onClick={() => setDialog(null)}>
              {t('newAnalysis.cancel')}
            </button>
            <button
              class="btn danger"
              onClick={() => {
                setDialog(null);
                newAnalysis();
              }}
            >
              {t('newAnalysis.confirm')}
            </button>
          </div>
        </Modal>
      )}
    </header>
  );
}
