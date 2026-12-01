// The collection: hidden places the player has found (curiosities; street art joins in part 3).
// Found entries fly the view there and open their card; the rest show only their district hint.
// Progress lives in localStorage (data/found.ts) and can be reset.
import { useState } from 'preact/hooks';
import { lang, t, type I18nKey } from '../i18n';
import { pick, type Content, type ContentRecord } from '../data/content';
import { found, resetFound, type FoundKind } from '../data/found';
import type { AppHandle } from '../render/app';

interface Props {
  app: AppHandle;
  content: Content;
}

export function openPlace(app: AppHandle, r: ContentRecord): void {
  const s = app.state();
  app.look(r.x, r.z, 260, s.heading, Math.max(s.pitch, 35), true);
  app.interaction.select({ id: -1, tx: 0, tz: 0, place: r.id });
}

export function hiddenOf(content: Content, kind: FoundKind): ContentRecord[] {
  const l = lang.value;
  return content.file.records
    .filter((r) => r.type === kind && r.inArea)
    .sort(
      (a, b) =>
        (a.district ?? '').localeCompare(b.district ?? '', 'cs') ||
        pick(a.name, l).localeCompare(pick(b.name, l), l),
    );
}

function Section({ app, content, kind }: Props & { kind: FoundKind }) {
  const l = lang.value;
  const list = hiddenOf(content, kind);
  const have = found.value[kind];
  const n = list.filter((r) => have.has(r.id)).length;
  return (
    <section aria-labelledby={`col-${kind}`}>
      <h3 id={`col-${kind}`}>
        {t(`collection.${kind}` as I18nKey)}{' '}
        <span class="label">
          {t('collection.count').replace('{n}', String(n)).replace('{total}', String(list.length))}
        </span>
      </h3>
      <ul class="collection-list">
        {list.map((r) =>
          have.has(r.id) ? (
            <li key={r.id}>
              <button type="button" class="link" onClick={() => openPlace(app, r)}>
                {pick(r.name, l)}
              </button>{' '}
              <span class="label">
                · {kind === 'street_art' ? [r.artist, r.year].filter(Boolean).join(', ') : r.district}
              </span>
            </li>
          ) : (
            <li key={r.id} class="unfound">
              <span aria-hidden="true">? </span>
              <span class="sr-only">{t('collection.notFound')}: </span>
              {r.district && <span class="label">{r.district} · </span>}
              {pick(r.hint, l)}
            </li>
          ),
        )}
      </ul>
      {n > 0 && (
        <button
          type="button"
          class="link small"
          onClick={() => window.confirm(t('collection.resetConfirm')) && resetFound(kind)}
        >
          {t('collection.reset')}
        </button>
      )}
    </section>
  );
}

export function Collection({ app, content }: Props) {
  const [open, setOpen] = useState(false);
  const kinds: FoundKind[] = ['curiosity', 'street_art'];
  const total = kinds.reduce((s, k) => s + hiddenOf(content, k).length, 0);
  const n = kinds.reduce(
    (s, k) => s + hiddenOf(content, k).filter((r) => found.value[k].has(r.id)).length,
    0,
  );
  if (total === 0) return null;
  return (
    <div class="panel collection">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="collection-body"
        onClick={() => setOpen((v) => !v)}
      >
        {t('collection.title')}{' '}
        {t('collection.count').replace('{n}', String(n)).replace('{total}', String(total))}
      </button>
      {open && (
        <div id="collection-body">
          <p class="small">{t('collection.help')}</p>
          {kinds.map((k) => (
            <Section key={k} app={app} content={content} kind={k} />
          ))}
        </div>
      )}
    </div>
  );
}
