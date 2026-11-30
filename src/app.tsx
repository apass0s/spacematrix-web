import { t } from './i18n';
import { busy, dataset, errorMsg, result, step } from './store/app';
import { Header } from './ui/Header';
import { MainScreen } from './ui/MainScreen';
import { ReportScreen } from './ui/ReportScreen';
import { UploadScreen } from './ui/UploadScreen';

export function App() {
  const err = errorMsg.value;
  const r = result.value;
  return (
    <div class="app">
      <a class="skip-link" href="#main">
        {t('a11y.skip')}
      </a>
      <Header />
      {err && (
        <div class="banner error" role="alert">
          <span>
            {err.params?.file && err.code !== 'error.generic'
              ? t('error.inFile', { file: String(err.params.file), message: t(err.code, err.params) })
              : t(err.code, err.params)}
          </span>
          <button class="btn ghost small" onClick={() => (errorMsg.value = null)}>
            {t('status.dismiss')}
          </button>
        </div>
      )}
      {busy.value && (
        <div class="banner info" role="status" aria-live="polite">
          <span class="spinner" aria-hidden="true" /> {t(busy.value)}
        </div>
      )}
      {step.value === 'report' && r && dataset.value ? (
        <ReportScreen r={r} />
      ) : step.value === 'main' && r ? (
        <MainScreen r={r} />
      ) : (
        <UploadScreen />
      )}
    </div>
  );
}
