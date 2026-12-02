import { useState } from 'preact/hooks';
import { guessRole, ROLES, type FileInput, type Role } from '../dxf/dataset';
import type { UnitChoice } from '../dxf/units';
import { t } from '../i18n';
import { busy, dataset, errorMsg, runClean } from '../store/app';
import { pipeline } from '../worker/client';
import { focused, pendingHeights, resetHeights, selectedBuildings } from '../store/analysis';

interface Slot {
  file: File;
  valid: boolean;
  units: UnitChoice;
}

const UNIT_CHOICES: UnitChoice[] = ['auto', 'm', 'cm', 'mm', 'ft', 'in'];
const FILE_NAMES: Record<Role, string> = {
  buildings: 'edificacoes.dxf',
  lots: 'lotes.dxf',
  external: 'externas.dxf',
  internal: 'internas.dxf',
};

/** Cheap format check: ASCII DXF starts with a group code 0 + SECTION (or a 999 comment). */
async function looksLikeDxf(f: File): Promise<boolean> {
  const head = await f.slice(0, 2048).text();
  return /^\s*(0\s*\r?\n\s*SECTION|999\s*\r?\n)/.test(head);
}

export async function runParse(inputs: FileInput[], heightsCsv: string | null = null) {
  busy.value = 'upload.reading';
  errorMsg.value = null;
  pendingHeights.value = heightsCsv;
  try {
    const r = await pipeline().parse(inputs);
    if (r.ok) {
      dataset.value = r.data;
      resetHeights();
      selectedBuildings.value = [];
      focused.value = null;
    } else errorMsg.value = r.error;
  } catch (e) {
    errorMsg.value = { code: 'error.generic', params: { detail: String(e) } };
  } finally {
    busy.value = null;
  }
  // cleaning runs automatically after upload (PROMPT §4)
  if (dataset.value) await runClean();
}

export function UploadScreen() {
  const [slots, setSlots] = useState<Partial<Record<Role, Slot>>>({});
  const [unassigned, setUnassigned] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);

  const assign = async (role: Role, file: File) => {
    const valid = await looksLikeDxf(file);
    setSlots((s) => ({ ...s, [role]: { file, valid, units: s[role]?.units ?? 'auto' } }));
  };

  const addFiles = async (files: File[]) => {
    const rest: File[] = [];
    for (const f of files) {
      const role = guessRole(f.name);
      if (role) await assign(role, f);
      else rest.push(f);
    }
    setUnassigned((u) => [...u, ...rest]);
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer?.files) void addFiles([...e.dataTransfer.files]);
  };

  const ready = ROLES.every((r) => slots[r]?.valid);

  const analyse = async () => {
    const inputs: FileInput[] = [];
    for (const role of ROLES) {
      const s = slots[role]!;
      inputs.push({
        role,
        name: s.file.name,
        bytes: new Uint8Array(await s.file.arrayBuffer()),
        units: s.units,
      });
    }
    await runParse(inputs);
  };

  /** Load the four files (and the heights) of a folder of the site: the example, or ./dados in development. */
  const loadFolder = async (folder: string, heightsName?: string) => {
    busy.value = 'upload.reading';
    errorMsg.value = null;
    const get = async (name: string) => {
      const res = await fetch(`${import.meta.env.BASE_URL}${folder}/${name}`);
      if (!res.ok) throw new Error(`${folder}/${name} (${res.status})`);
      return res;
    };
    try {
      const inputs = await Promise.all(
        ROLES.map(async (role): Promise<FileInput> => {
          const name = FILE_NAMES[role];
          return { role, name, bytes: new Uint8Array(await (await get(name)).arrayBuffer()), units: 'auto' };
        }),
      );
      await runParse(inputs, heightsName ? await (await get(heightsName)).text() : null);
    } catch (e) {
      busy.value = null;
      errorMsg.value = { code: 'error.readFailed', params: { detail: String(e) } };
    }
  };

  return (
    <main class="upload" id="main">
      <h1>{t('upload.title')}</h1>
      <p class="muted">{t('upload.intro')}</p>
      <section
        class={`dropzone ${dragging ? 'dragging' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        aria-label={t('upload.drop')}
      >
        <p>{dragging ? t('upload.dropHere') : t('upload.drop')}</p>
        <div class="slots">
          {ROLES.map((role) => {
            const s = slots[role];
            const id = `file-${role}`;
            return (
              <div class={`slot ${s ? (s.valid ? 'ok' : 'bad') : ''}`} key={role}>
                <h2>{t(`role.${role}`)}</h2>
                <p class="muted small">{t(`role.${role}.help`)}</p>
                <div class="slot-file">
                  {s ? (
                    <>
                      <span class="fname" title={s.file.name}>
                        {s.file.name}
                      </span>
                      <span class={s.valid ? 'badge ok' : 'badge bad'}>
                        {s.valid ? t('upload.ok') : t('upload.notDxf')}
                      </span>
                    </>
                  ) : (
                    <span class="muted">{t('upload.empty')}</span>
                  )}
                </div>
                <div class="slot-actions">
                  <label class="btn" for={id}>
                    {t('upload.choose')}
                  </label>
                  <input
                    id={id}
                    class="visually-hidden"
                    type="file"
                    accept=".dxf"
                    onChange={(e) => {
                      const f = (e.currentTarget as HTMLInputElement).files?.[0];
                      if (f) void assign(role, f);
                    }}
                  />
                  {s && (
                    <button
                      class="btn ghost"
                      onClick={() =>
                        setSlots((x) => {
                          const y = { ...x };
                          delete y[role];
                          return y;
                        })
                      }
                    >
                      {t('upload.remove')}
                    </button>
                  )}
                  <label class="inline">
                    {t('upload.units')}{' '}
                    <select
                      value={s?.units ?? 'auto'}
                      disabled={!s}
                      onChange={(e) => {
                        const units = (e.currentTarget as HTMLSelectElement).value as UnitChoice;
                        setSlots((x) => (x[role] ? { ...x, [role]: { ...x[role]!, units } } : x));
                      }}
                    >
                      {UNIT_CHOICES.map((u) => (
                        <option value={u} key={u}>
                          {u === 'auto' ? t('upload.units.auto') : u}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>
            );
          })}
        </div>
        {unassigned.length > 0 && (
          <div class="unassigned" role="status">
            <p>{t('upload.unassigned')}</p>
            {unassigned.map((f, i) => (
              <label class="inline" key={f.name + i}>
                {f.name} — {t('upload.assignTo')}{' '}
                <select
                  onChange={(e) => {
                    const role = (e.currentTarget as HTMLSelectElement).value as Role;
                    void assign(role, f);
                    setUnassigned((u) => u.filter((_, j) => j !== i));
                  }}
                >
                  <option value="">—</option>
                  {ROLES.map((r) => (
                    <option value={r} key={r}>
                      {t(`role.${r}`)}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        )}
      </section>
      <div class="upload-actions">
        <button class="btn primary" disabled={!ready || !!busy.value} onClick={analyse}>
          {t('upload.analyse')}
        </button>
        {!ready && <span class="muted small">{t('upload.needAll')}</span>}
        {import.meta.env.DEV && (
          <button class="btn ghost" onClick={() => loadFolder('dados')} disabled={!!busy.value}>
            {t('upload.loadDev')}
          </button>
        )}
      </div>
      <section class="card example" aria-labelledby="example-title">
        <h2 class="h3" id="example-title">
          {t('example.title')}
        </h2>
        <p class="small">{t('example.text')}</p>
        <div class="row">
          <button class="btn" disabled={!!busy.value} onClick={() => loadFolder('demo', 'alturas.csv')}>
            {t('example.load')}
          </button>
          <a
            class="btn ghost"
            href={`${import.meta.env.BASE_URL}demo/spacematrix-exemplo.zip`}
            download="spacematrix-exemplo.zip"
          >
            {t('example.download')}
          </a>
        </div>
      </section>
      <p class="credit small muted">{t('about.author')}</p>
    </main>
  );
}
