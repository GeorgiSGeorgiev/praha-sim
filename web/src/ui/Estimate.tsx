import { t, type I18nKey } from '../i18n';

/** Visible "estimate" marker with its explanation (also read by screen readers). */
export function Estimate({ why }: { why: I18nKey }) {
  return (
    <span class="estimate" title={t(why)}>
      {t('info.estimate')}
      <span class="sr-only">: {t(why)}</span>
    </span>
  );
}
