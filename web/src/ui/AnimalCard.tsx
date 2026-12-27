// The card of an animal clicked in the city (M9 part 8): its kind and size, what it is doing now, and an invented
// name and character (marked as such).
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { animalProfile, type AnimalNow } from '../core/animal-profiles';
import { BIRD, type Species } from '../core/birds';
import { lang, t, type I18nKey } from '../i18n';
import { Estimate } from './Estimate';
import { Icon } from './icons';
import { fill } from './incidents/describe';

const LOOK_MS = 700;

export function AnimalCard({
  id,
  look,
  follow,
  onClose,
}: {
  id: string;
  look: (id: string) => AnimalNow | null;
  follow: (name: string) => ComponentChildren;
  onClose: () => void;
}) {
  const [now, set] = useState<AnimalNow | null>(() => look(id));
  const last = useRef<{ id: string; a: AnimalNow } | null>(null);
  useEffect(() => {
    set(look(id));
    const timer = window.setInterval(() => set(look(id)), LOOK_MS);
    return () => window.clearInterval(timer);
  }, [id]);
  if (last.current?.id !== id) last.current = null;
  if (now) last.current = { id, a: now };
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), [id]);
  const a = last.current?.a;
  const p = a && animalProfile(id, a.species);
  const size = a ? BIRD[a.species as Species] : undefined;
  const n = new Intl.NumberFormat(lang.value === 'cs' ? 'cs-CZ' : 'en-GB', { maximumFractionDigits: 1 });
  return (
    <aside
      class="panel info person animal"
      aria-label={t('animal.title')}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        onClose();
      }}
    >
      <header>
        <h2 tabIndex={-1} ref={heading} data-testid="animal-name">
          {p?.name ?? t('animal.title')}
        </h2>
        <button type="button" class="icon" aria-label={t('info.close')} onClick={onClose}>
          <Icon name="close" size={16} />
        </button>
      </header>
      {a && p && (
        <>
          <p class="label">{t(`animal.kind.${a.species}` as I18nKey)}</p>
          <p data-testid="animal-doing">
            {now ? t(`animal.do.${now.doing}` as I18nKey) : t('animal.gone')}
            {now && now.others > 1 && `. ${fill(t('animal.others'), { n: now.others })}`}
          </p>
          {now && follow(p.name)}
          <h3>
            {t('animal.character')} <Estimate why="animal.why" />
          </h3>
          <p>
            {t(`animal.trait.${p.traits[0]}` as I18nKey)} {t(`animal.trait.${p.traits[1]}` as I18nKey)}
          </p>
          <p>{t(`animal.likes.${p.sort}.${p.likes}` as I18nKey)}</p>
          {size && (
            <p class="small">
              {fill(t('animal.size'), {
                length: n.format(size.length * 100),
                span: n.format(size.span * 100),
              })}
            </p>
          )}
          <p class="small">{t('animal.note')}</p>
        </>
      )}
    </aside>
  );
}
