// A short notice when the player finds a hidden place (announced to screen readers too).
import { useEffect, useState } from 'preact/hooks';
import { lang, t, type I18nKey } from '../i18n';
import { pick, type ContentRecord } from '../data/content';

const SHOW_MS = 15_000;

export function FoundToast({
  rec,
  onOpen,
}: {
  rec: ContentRecord | null;
  onOpen: (r: ContentRecord) => void;
}) {
  const [shown, setShown] = useState<ContentRecord | null>(null);
  useEffect(() => {
    if (!rec) return;
    setShown(rec);
    const id = window.setTimeout(() => setShown(null), SHOW_MS);
    return () => window.clearTimeout(id);
  }, [rec]);
  return (
    <div class="toast-slot" role="status" aria-live="polite">
      {shown && (
        <div class="panel toast">
          <span>
            {t(`found.${shown.type}` as I18nKey)}: <strong>{pick(shown.name, lang.value)}</strong>
          </span>{' '}
          <button type="button" onClick={() => (onOpen(shown), setShown(null))}>
            {t('found.open')}
          </button>
          <button type="button" class="close" aria-label={t('info.close')} onClick={() => setShown(null)}>
            ×
          </button>
        </div>
      )}
    </div>
  );
}
