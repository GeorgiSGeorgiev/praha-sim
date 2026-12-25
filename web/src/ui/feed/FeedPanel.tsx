// The City feed drawer: posts by invented residents, the newest first, each with the place it is about.
import { useEffect } from 'preact/hooks';
import { lang, t, type I18nKey } from '../../i18n';
import type { ShellCtx } from '../tools';
import { feed, readFeed, setFeed, type FeedPost } from './store';

const VIEW_M = 170;

const when = (ms: number, l: string): string =>
  new Intl.DateTimeFormat(l === 'cs' ? 'cs-CZ' : 'en-GB', {
    timeZone: 'Europe/Prague',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(ms);

export function FeedPanel({ ctx }: { ctx: ShellCtx }) {
  const { app } = ctx;
  const l = lang.value;
  const { on, posts } = feed.value;
  useEffect(() => {
    readFeed(true);
    return () => readFeed(false);
  }, []);
  const text = (p: FeedPost): string =>
    t(`feed.${p.topic}.${p.wording}` as I18nKey)
      .replace('{n}', String(p.n))
      .replace('{what}', p.what?.[l] ?? '');
  return (
    <div class="collection feed">
      <p class="small">{t('feed.help')}</p>
      <label class="small">
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => setFeed(app, (e.currentTarget as HTMLInputElement).checked)}
        />{' '}
        {t('feed.on')}
      </label>
      {!on && <p class="small">{t('feed.off')}</p>}
      {on && !posts.length && <p class="small">{t('feed.none')}</p>}
      <ul class="feed-list" aria-label={t('feed.list')}>
        {posts.map((p) => (
          <li key={p.id} data-topic={p.topic}>
            <p class="small feed-who">
              <strong>
                {p.name}, {p.age}
              </strong>{' '}
              · {p.street || t('feed.city')} · <time>{when(p.at, l)}</time>
            </p>
            <p>{text(p)}</p>
            {p.place && (
              <button
                type="button"
                class="link small"
                aria-label={t('feed.showLabel').replace('{name}', p.name)}
                onClick={() => app.look(p.place![0], p.place![1], VIEW_M, app.state().heading, 35, true)}
              >
                {t('feed.show')}
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
