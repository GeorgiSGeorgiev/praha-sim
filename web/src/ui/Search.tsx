import { useEffect, useRef, useState } from 'preact/hooks';
import { capitalizeFirst } from './text';
import { t, type I18nKey } from '../i18n';
import type { Catalog } from '../data/catalog';
import { loadContent, type ContentRecord } from '../data/content';
import { buildIndex, KIND, search, type SearchEntry, type SearchIndex } from '../data/search';

interface Props {
  catalog: Catalog;
  onPick: (e: SearchEntry) => void;
  /** Hidden places (curiosities, street art) become searchable once found. */
  isFound?: (r: ContentRecord) => boolean;
}

const NONE_FOUND = () => false;

/** ARIA combobox over districts, streets and places; "/" focuses it from anywhere. */
export function Search({ catalog, onPick, isFound = NONE_FOUND }: Props) {
  const [idx, setIdx] = useState<SearchIndex | null>(null);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const load = () => {
    if (idx) return;
    void Promise.all([catalog.global<{ entries: SearchEntry[] }>('search'), loadContent(catalog)]).then(
      ([s, content]) => setIdx(buildIndex([...(content?.searchEntries(isFound) ?? []), ...s.entries])),
    );
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (e.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
        e.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const results = idx ? search(idx, q) : [];
  const choose = (e: SearchEntry | undefined) => {
    if (!e) return;
    setQ(e[0]);
    setOpen(false);
    onPick(e);
  };
  const label = (e: SearchEntry) =>
    e[1] === KIND.place && e[7]
      ? t(e[7] as I18nKey)
      : e[1] === 4 && e[7]
        ? t(`poi.kind.${e[7]}` as I18nKey)
        : e[1] === 4 && e[4]
          ? t(`poi.${e[4]}` as I18nKey)
          : t(`kind.${e[1]}` as I18nKey);

  return (
    <div class="panel search">
      <label for="search-input" class="sr-only">
        {t('search.label')}
      </label>
      <input
        id="search-input"
        ref={input}
        type="search"
        role="combobox"
        list={undefined}
        aria-expanded={open && results.length > 0}
        aria-controls="search-results"
        aria-autocomplete="list"
        aria-activedescendant={open && results.length ? `search-r${active}` : undefined}
        placeholder={t('search.placeholder')}
        value={q}
        autocomplete="off"
        onFocus={load}
        onInput={(e) => {
          setQ((e.currentTarget as HTMLInputElement).value);
          setActive(0);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, results.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            choose(results[active]);
          } else if (e.key === 'Escape') {
            setOpen(false);
          }
        }}
      />
      {open && q.trim().length >= 2 && (
        <ul id="search-results" role="listbox" aria-label={t('search.label')}>
          {results.length === 0 && <li class="none">{t('search.none')}</li>}
          {results.map((e, i) => (
            <li
              key={`${e[0]}-${e[2]}-${e[3]}`}
              id={`search-r${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(ev) => {
                ev.preventDefault();
                choose(e);
              }}
            >
              {capitalizeFirst(e[0])} <span class="label">· {label(e)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
