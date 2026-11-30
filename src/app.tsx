import { t } from './i18n';
import { busy, dataset, errorMsg } from './store/app';
import { Header } from './ui/Header';
import { RawSidebar } from './ui/RawSidebar';
import { UploadScreen } from './ui/UploadScreen';
import { RawMap } from './views/RawMap';

export function App() {
  const ds = dataset.value;
  const err = errorMsg.value;
  return (
    <div class="app">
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
      {ds ? (
        <main class="workspace" id="main">
          <RawSidebar ds={ds} />
          <RawMap ds={ds} />
        </main>
      ) : (
        <UploadScreen />
      )}
    </div>
  );
}
