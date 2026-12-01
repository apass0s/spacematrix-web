import { useEffect, useState } from 'preact/hooks';
import { DEFAULT_HEIGHT_SETTINGS, type HeightSettings } from '../indicators/compute';
import { fmt, lang, t } from '../i18n';
import { heightSettings, setHeightSettings } from '../store/analysis';
import { dataset } from '../store/app';
import {
  currentProject,
  deleteSaved,
  listSaved,
  openFromBrowser,
  openProjectText,
  saveToBrowser,
  type SavedInfo,
} from '../store/project';
import { downloadText } from './download';
import { Modal } from './Modal';

export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const [s, setS] = useState<HeightSettings>(heightSettings.value);
  const save = () => {
    setHeightSettings(s);
    onClose();
  };
  return (
    <Modal title={t('settings.title')} onClose={onClose}>
      <form
        class="params"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <label class="param">
          <span>{t('settings.floorToFloor')}</span>
          <span class="inline">
            <input
              type="number"
              min={0.5}
              step={0.1}
              value={s.floorToFloor}
              onInput={(e) =>
                setS({
                  ...s,
                  floorToFloor: Math.max(0.5, parseFloat((e.currentTarget as HTMLInputElement).value) || 3),
                })
              }
            />
            <span class="unit">m</span>
          </span>
        </label>
        <label class="param">
          <span>{t('settings.defaultLevels')}</span>
          <span class="inline">
            <input
              type="number"
              min={0}
              step={1}
              value={s.defaultLevels}
              onInput={(e) =>
                setS({
                  ...s,
                  defaultLevels: Math.max(
                    0,
                    Math.floor(parseFloat((e.currentTarget as HTMLInputElement).value) || 0),
                  ),
                })
              }
            />
            <span class="unit" />
          </span>
        </label>
        <label class="inline small">
          <input
            type="checkbox"
            checked={s.subFloorAsOne}
            onChange={() => setS({ ...s, subFloorAsOne: !s.subFloorAsOne })}
          />
          {t('settings.subFloorAsOne', { ftf: fmt(s.floorToFloor, 1) })}
        </label>
        <p class="small muted">{t('settings.gfaNote')}</p>
        <div class="row">
          <button type="submit" class="btn primary">
            {t('settings.apply')}
          </button>
          <button type="button" class="btn ghost" onClick={() => setS({ ...DEFAULT_HEIGHT_SETTINGS })}>
            {t('report.defaults')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function ProjectDialog({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('projeto');
  const [saved, setSaved] = useState<SavedInfo[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const refresh = () =>
    listSaved()
      .then(setSaved)
      .catch(() => setMsg(t('project.storageUnavailable')));
  useEffect(() => {
    void refresh();
  }, []);
  const hasData = !!dataset.value;
  const dateFmt = (iso: string) => (iso ? new Date(iso).toLocaleString(lang.value) : '—');

  return (
    <Modal title={t('project.title')} onClose={onClose} wide>
      <section class="card">
        <h3>{t('project.save')}</h3>
        <div class="row">
          <label class="inline">
            {t('project.name')}
            <input
              type="text"
              value={name}
              onInput={(e) => setName((e.currentTarget as HTMLInputElement).value)}
            />
          </label>
          <button
            class="btn primary"
            disabled={!hasData || !name.trim()}
            onClick={async () => {
              try {
                await saveToBrowser(name.trim());
                setMsg(t('project.savedOk', { name: name.trim() }));
                void refresh();
              } catch {
                setMsg(t('project.storageUnavailable'));
              }
            }}
          >
            {t('project.saveBrowser')}
          </button>
          <button
            class="btn"
            disabled={!hasData}
            onClick={() => {
              const p = currentProject(name.trim() || 'projeto');
              if (p) downloadText(`${p.name}.spacematrix.json`, JSON.stringify(p), 'application/json');
            }}
          >
            {t('project.download')}
          </button>
        </div>
        <p class="small muted">{t('project.privacy')}</p>
      </section>
      <section class="card">
        <h3>{t('project.open')}</h3>
        <label class="btn" for="project-file">
          {t('project.openFile')}
        </label>
        <input
          id="project-file"
          class="visually-hidden"
          type="file"
          accept=".json,application/json"
          onChange={async (e) => {
            const f = (e.currentTarget as HTMLInputElement).files?.[0];
            if (!f) return;
            onClose();
            await openProjectText(await f.text());
          }}
        />
        {saved.length > 0 ? (
          <table class="types small saved">
            <thead>
              <tr>
                <th scope="col">{t('project.name')}</th>
                <th scope="col">{t('project.savedAt')}</th>
                <th scope="col" />
              </tr>
            </thead>
            <tbody>
              {saved.map((p) => (
                <tr key={p.name}>
                  <td>{p.name}</td>
                  <td>{dateFmt(p.savedAt)}</td>
                  <td class="num">
                    <button
                      class="btn small"
                      onClick={async () => {
                        onClose();
                        await openFromBrowser(p.name);
                      }}
                    >
                      {t('project.openOne')}
                    </button>{' '}
                    {confirmDel === p.name ? (
                      <button
                        class="btn small danger"
                        onClick={async () => {
                          await deleteSaved(p.name);
                          setConfirmDel(null);
                          void refresh();
                        }}
                      >
                        {t('project.confirmDelete')}
                      </button>
                    ) : (
                      <button class="btn small ghost" onClick={() => setConfirmDel(p.name)}>
                        {t('project.delete')}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p class="small muted">{t('project.none')}</p>
        )}
      </section>
      {msg && (
        <p class="small" role="status">
          {msg}
        </p>
      )}
    </Modal>
  );
}
