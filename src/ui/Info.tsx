// Info dialogs (PROMPT §9): short original paraphrases with the book's printed page numbers, and the
// full reference at the bottom of every dialog. All text comes from the i18n dictionaries.
import { useState } from 'preact/hooks';
import { lang, t } from '../i18n';
import { Modal } from './Modal';

export const INFO_TOPICS = [
  'fsi',
  'gsi',
  'n',
  'l',
  'osr',
  't',
  'aggregation',
  'spacemate',
  'clustering',
  'cleaning',
  'design',
  'heights',
] as const;
export type InfoTopic = (typeof INFO_TOPICS)[number];

/** Full reference: ABNT in Portuguese, APA in English (PROMPT §9). */
export function Reference() {
  return (
    <div class="reference small">
      {lang.value === 'pt-BR' ? (
        <p>
          BERGHAUSER PONT, Meta; HAUPT, Per. <strong>Spacematrix: space, density and urban form</strong>. Ed.
          rev. e ampl. Rotterdam: nai010 publishers, 2023. ISBN 978-94-6208-539-8.
        </p>
      ) : (
        <p>
          Berghauser Pont, M., &amp; Haupt, P. (2023). <em>Spacematrix: Space, density and urban form</em>{' '}
          (Rev. ed.). nai010 publishers.
        </p>
      )}
      <p>{t('ref.firstEdition')}</p>
      <p class="muted">{t('ref.independent')}</p>
    </div>
  );
}

function Paragraphs({ text }: { text: string }) {
  return (
    <>
      {text.split('\n\n').map((p, i) => (
        <p key={i}>{p}</p>
      ))}
    </>
  );
}

export function InfoDialog({ topic, onClose }: { topic: InfoTopic; onClose: () => void }) {
  const pages = t(`info.${topic}.pages`);
  return (
    <Modal title={t(`info.${topic}.title`)} onClose={onClose} wide>
      <div class="info-body">
        <Paragraphs text={t(`info.${topic}.body`)} />
        {pages && (
          <p class="pages">
            <strong>{t('info.pagesLabel')}:</strong> {pages}
          </p>
        )}
      </div>
      <Reference />
    </Modal>
  );
}

/** Small "ⓘ" button that opens the info dialog for a topic. */
export function InfoButton({ topic }: { topic: InfoTopic }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        class="info-btn"
        aria-label={t('info.open', { topic: t(`info.${topic}.title`) })}
        title={t('info.open', { topic: t(`info.${topic}.title`) })}
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
      >
        ⓘ
      </button>
      {open && <InfoDialog topic={topic} onClose={() => setOpen(false)} />}
    </>
  );
}

/** "Sobre / Referências" (About / References). */
export function AboutDialog({ onClose }: { onClose: () => void }) {
  return (
    <Modal title={t('about.title')} onClose={onClose} wide>
      <div class="info-body">
        <Paragraphs text={t('about.body')} />
        <h3>{t('about.topics')}</h3>
        <ul class="about-topics">
          {INFO_TOPICS.map((k) => (
            <li key={k}>
              <InfoButton topic={k} /> {t(`info.${k}.title`)}
            </li>
          ))}
        </ul>
        <h3>{t('about.refsTitle')}</h3>
      </div>
      <Reference />
      <div class="info-body">
        <h3>{t('about.authorTitle')}</h3>
        <p>{t('about.author')}</p>
        <h3>{t('about.creditsTitle')}</h3>
        <Paragraphs text={t('about.credits')} />
      </div>
    </Modal>
  );
}
