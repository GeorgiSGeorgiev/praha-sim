// One construction project: what is there, what comes, the published figures, where the facts are from, and
// the button that finishes it or takes that back (projects/store.ts).
import { lang, t, type I18nKey } from '../i18n';
import type { Project } from '../projects/types';
import { Estimate } from './Estimate';

export function projectDates(p: Project): string {
  const from = p.start ?? '?';
  return p.end !== null ? `${from} – ${p.end}` : p.start !== null ? `${from} –` : t('projects.noDate');
}

const num = (v: number, l: string): string => new Intl.NumberFormat(l === 'cs' ? 'cs-CZ' : 'en-GB').format(v);

interface Props {
  p: Project;
  finished: boolean;
  onSet: (finished: boolean) => void;
  onGo?: () => void;
}

export function ProjectCard({ p, finished, onSet, onGo }: Props) {
  const l = lang.value;
  const guess = p.buildings.some((b) => b.est) || p.lines.some((x) => x.est);
  return (
    <div class="project-card">
      <p>{p.summary[l]}</p>
      <dl>
        <dt>{t('projects.today')}</dt>
        <dd>{p.before[l]}</dd>
        <dt>{t('projects.after')}</dt>
        <dd>{p.after[l]}</dd>
        <dt>{t('projects.dates')}</dt>
        <dd>{projectDates(p)}</dd>
        <dt>{t('projects.owner')}</dt>
        <dd>{p.owner}</dd>
      </dl>
      {p.changes.length > 0 && (
        <ul class="small">
          {p.changes.map((c) => (
            <li key={c.en}>{c[l]}</li>
          ))}
        </ul>
      )}
      {p.figures.length > 0 && (
        <details>
          <summary>{t('projects.figures')}</summary>
          <ul class="small">
            {p.figures.map((f) => (
              <li key={f.what.en}>
                {f.what[l]}: <strong>{num(f.value, l)}</strong> {f.unit}{' '}
                {f.estimate && <Estimate why="projects.estimateWhy" />}
              </li>
            ))}
          </ul>
        </details>
      )}
      <p class="actions">
        {p.status !== 'completed' && (
          <button type="button" aria-pressed={finished} onClick={() => onSet(!finished)}>
            {t(finished ? 'projects.undo' : 'projects.finish')}
          </button>
        )}{' '}
        {onGo && (
          <button type="button" class="link" onClick={onGo}>
            {t('projects.go')}
          </button>
        )}
      </p>
      {p.buildings.length > 0 && (
        <p class="small">
          {t('projects.ownModel')} {guess && <Estimate why="projects.estimateWhy" />}
        </p>
      )}
      <p class="small sources">
        {t('info.sources')}:{' '}
        {p.sources.map((s, i) => (
          <span key={s.url}>
            {i > 0 && ' · '}
            <a href={s.url} target="_blank" rel="noopener noreferrer">
              {s.title}
            </a>
          </span>
        ))}{' '}
        · {t('place.verified').replace('{date}', p.verified)} ·{' '}
        {t(`info.confidence.${p.confidence}` as I18nKey)}
      </p>
    </div>
  );
}
