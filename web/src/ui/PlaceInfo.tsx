// Curated facts about a place (content.json): our own short text, dates, facts and sources, with
// estimates marked. A Wikimedia Commons photo loads only when asked for (no third-party request
// before a click), with its author and licence.
import { useState } from 'preact/hooks';
import { lang, t, type I18nKey } from '../i18n';
import { builtText, pick, type ContentRecord } from '../data/content';
import { Estimate } from './Estimate';

function Photo({ image }: { image: NonNullable<ContentRecord['image']> }) {
  const [show, setShow] = useState(false);
  const file = image.commons.replace(/^File:/, '');
  const page = `https://commons.wikimedia.org/wiki/${encodeURIComponent(image.commons.replace(/ /g, '_'))}`;
  if (!show)
    return (
      <button type="button" class="link" onClick={() => setShow(true)}>
        {t('place.photo')}
      </button>
    );
  return (
    <figure class="photo">
      <img
        src={`https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=480`}
        alt={t('place.photoAlt')}
        loading="lazy"
        referrerpolicy="no-referrer"
      />
      <figcaption class="small">
        <a href={page} target="_blank" rel="noopener noreferrer">
          {t('place.photoCredit').replace('{author}', image.author).replace('{license}', image.license)}
        </a>
      </figcaption>
    </figure>
  );
}

function Sources({ rec }: { rec: ContentRecord }) {
  return (
    <p class="small sources">
      {t('info.sources')}:{' '}
      {rec.sources.map((s, i) => (
        <span key={s.url}>
          {i > 0 && ' · '}
          <a href={s.url} target="_blank" rel="noopener noreferrer">
            {s.title}
          </a>
        </span>
      ))}
      {rec.verified && <> · {t('place.verified').replace('{date}', rec.verified)}</>}
      {rec.confidence && <> · {t(`info.confidence.${rec.confidence}` as I18nKey)}</>}
    </p>
  );
}

/** Street art: who and when, a link to the artist, and that the map shows a placeholder only. */
function ArtInfo({ rec }: { rec: ContentRecord }) {
  return (
    <>
      <dl>
        <dt>{t('art.artist')}</dt>
        <dd>{rec.artist}</dd>
        {rec.year != null && (
          <>
            <dt>{t('art.year')}</dt>
            <dd>{rec.year}</dd>
          </>
        )}
        {rec.legalWall && (
          <>
            <dt>{t('art.wall')}</dt>
            <dd>{t('art.legalWall')}</dd>
          </>
        )}
      </dl>
      {rec.link && (
        <p class="small">
          <a href={rec.link} target="_blank" rel="noopener noreferrer">
            {t('art.link')}
          </a>
        </p>
      )}
      <p class="small">
        {t('art.placeholder')}{' '}
        {rec.ephemeral && rec.verified && t('art.mayChange').replace('{date}', rec.verified)}
      </p>
    </>
  );
}

interface Props {
  rec: ContentRecord;
  /** Show the record's name as a heading (false when it is already the panel title). */
  heading: boolean;
}

export function PlaceInfo({ rec, heading }: Props) {
  const l = lang.value;
  const built = builtText(rec.built);
  const facts = rec.facts ?? [];
  // the notable tier's `estimate` covers its facade colours, which the panel does not show
  const estimateNote = rec.estimate && rec.type !== 'notable';
  return (
    <section class="place" aria-label={pick(rec.name, l)}>
      {heading && (
        <h3>
          {pick(rec.name, l)} <span class="label">· {t(`type.${rec.type}` as I18nKey)}</span>
        </h3>
      )}
      {rec.summary && <p>{pick(rec.summary, l)}</p>}
      {(built || rec.architect || rec.style || rec.height || rec.address) && (
        <dl>
          {rec.address && (
            <>
              <dt>{t('place.address')}</dt>
              <dd>{rec.address}</dd>
            </>
          )}
          {built && (
            <>
              <dt>{t('place.built')}</dt>
              <dd>{built}</dd>
            </>
          )}
          {rec.architect && (
            <>
              <dt>{t('place.architect')}</dt>
              <dd>{rec.architect}</dd>
            </>
          )}
          {rec.style && (
            <>
              <dt>{t('place.style')}</dt>
              <dd>{pick(rec.style, l)}</dd>
            </>
          )}
          {rec.height && (
            <>
              <dt>{t('place.height')}</dt>
              <dd>
                {t('place.heightValue').replace('{h}', String(rec.height.value))}{' '}
                {rec.height.estimate && <Estimate why="place.heightEstimate" />}
              </dd>
            </>
          )}
        </dl>
      )}
      {facts.length > 0 && (
        <ul class="facts" aria-label={t('place.facts')}>
          {facts.map((f, i) => (
            <li key={i}>{pick(f, l)}</li>
          ))}
        </ul>
      )}
      {estimateNote && (
        <p class="small">
          <Estimate why="place.recordEstimate" /> {t('place.recordEstimate')}
        </p>
      )}
      {rec.type === 'street_art' && <ArtInfo rec={rec} />}
      {rec.image && <Photo image={rec.image} />}
      <Sources rec={rec} />
    </section>
  );
}
