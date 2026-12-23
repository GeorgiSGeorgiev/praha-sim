import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { capitalizeFirst } from './text';
import { t, type I18nKey } from '../i18n';
import type { Catalog } from '../data/catalog';
import { loadContent, type Content } from '../data/content';
import { found, isFound } from '../data/found';
import { parsePoint, pointEntry } from '../data/point-query';
import { buildIndex, KIND, mergePlaces, search, type SearchEntry, type SearchIndex } from '../data/search';

interface Props {
  catalog: Catalog;
  onPick: (e: SearchEntry) => void;
}

/**
 * ARIA combobox over districts, streets and places; "/" focuses it from anywhere. Hidden places
 * (curiosities, street art) join the index once found.
 */
export function Search({ catalog, onPick }: Props) {
  const [base, setBase] = useState<{ entries: SearchEntry[]; content: Content | null } | null>(null);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const foundState = found.value;
  const idx: SearchIndex | null = useMemo(
    () =>
      base &&
      buildIndex(mergePlaces(base.content?.searchEntries((r) => isFound(r.type, r.id)) ?? [], base.entries)),
    [base, foundState],
  );

  const load = () => {
    if (base) return;
    void Promise.all([catalog.global<{ entries: SearchEntry[] }>('search'), loadContent(catalog)]).then(
      ([s, content]) => setBase({ entries: s.entries, content }),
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

  // coordinates win over names; they need no index
  const typed = pointEntry(q, catalog.index.bounds);
  const results = typed ? [typed] : idx ? search(idx, q) : [];
  const outside = !typed && parsePoint(q) !== null;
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
    <div class="search">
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
          {results.length === 0 && <li class="none">{t(outside ? 'search.outside' : 'search.none')}</li>}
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
