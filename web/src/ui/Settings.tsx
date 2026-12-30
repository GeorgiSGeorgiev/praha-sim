import { useEffect, useState } from 'preact/hooks';
import { setLang, t, type I18nKey, type Lang } from '../i18n';
import { chipName, gpuName, strongGpu } from '../core/gpu';
import type { Tier } from '../core/tier';
import type { AppHandle } from '../render/app';

const SIZES = { s: 13, m: 15, l: 18 } as const;
type Size = keyof typeof SIZES;

function initialReducedMotion(): boolean {
  const saved = localStorage.getItem('reducedMotion');
  if (saved === '1' || saved === '0') return saved === '1';
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Language, reduced motion, text size and the graphics tier (stored locally only). */
export function Settings({ app, tier, lang }: { app: AppHandle | null; tier: Tier; lang: Lang }) {
  const [reduced, setReduced] = useState(initialReducedMotion);
  const [size, setSize] = useState<Size>(() => {
    const s = localStorage.getItem('uiSize');
    return s === 's' || s === 'l' ? s : 'm';
  });

  const [auto, setAuto] = useState(() => localStorage.getItem('autoResolution') !== '0');
  const [gpu] = useState(gpuName);

  useEffect(() => {
    app?.setReducedMotion(reduced);
    document.documentElement.classList.toggle('reduced-motion', reduced);
  }, [app, reduced]);
  useEffect(() => {
    document.documentElement.style.fontSize = `${SIZES[size]}px`;
  }, [size]);

  return (
    <div class="settings">
      <label class="lang">
        <span class="label">{t('hud.language')}</span>
        <select value={lang} onChange={(e) => setLang((e.currentTarget as HTMLSelectElement).value as Lang)}>
          <option value="en">English</option>
          <option value="cs">Čeština</option>
        </select>
      </label>
      <label class="small">
        <input
          type="checkbox"
          checked={reduced}
          onChange={(e) => {
            const v = (e.currentTarget as HTMLInputElement).checked;
            setReduced(v);
            localStorage.setItem('reducedMotion', v ? '1' : '0');
          }}
        />{' '}
        {t('settings.reducedMotion')}
      </label>
      <label class="small">
        <input
          type="checkbox"
          checked={auto}
          onChange={(e) => {
            const v = (e.currentTarget as HTMLInputElement).checked;
            setAuto(v);
            localStorage.setItem('autoResolution', v ? '1' : '0');
            app?.setAutoResolution(v);
          }}
        />{' '}
        {t('settings.autoResolution')}
      </label>
      <div class="small" role="group" aria-label={t('settings.uiSize')}>
        <span class="label">{t('settings.uiSize')}</span>
        {(Object.keys(SIZES) as Size[]).map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={size === s}
            onClick={() => {
              setSize(s);
              localStorage.setItem('uiSize', s);
            }}
          >
            {t(`size.${s}` as I18nKey)}
          </button>
        ))}
      </div>
      <span class="label small">
        {t('hud.tier')}: {t(`tier.${tier.name}` as I18nKey)}
        {gpu && `, ${chipName(gpu)}`}
      </span>
      {gpu && !strongGpu(gpu) && navigator.userAgent.includes('Windows') && (
        <p class="small gpu-hint">{t('settings.weakGpu')}</p>
      )}
    </div>
  );
}
