// The "Sound and rides" drawer: volume, mute, subtitles, and riding along with the nearest tram or bus. The
// subtitles and the announcements are written at the foot of the picture (Captions).
import { useEffect, useState } from 'preact/hooks';
import { captions, setSound, soundSettings } from '../audio/soundscape';
import { HELIPAD } from '../core/aviation';
import { lang, t, type I18nKey } from '../i18n';
import type { ShellCtx } from './tools';
import { announced, czechVoice, getOff, getOn, ride, type TransitNames } from './ride';

export function SoundPanel({ ctx }: { ctx: ShellCtx }) {
  const s = soundSettings.value;
  const r = ride.value;
  const [none, setNone] = useState(false);
  const [voice, setVoice] = useState(() => czechVoice() !== null);
  useEffect(() => {
    if (typeof speechSynthesis === 'undefined') return;
    const on = (): void => setVoice(czechVoice() !== null);
    speechSynthesis.addEventListener('voiceschanged', on);
    return () => speechSynthesis.removeEventListener('voiceschanged', on);
  }, []);
  const load = (): Promise<TransitNames | null> =>
    ctx.catalog.global<TransitNames>('transitNames').catch(() => null);
  return (
    <section class="sound">
      <Level label="sound.volume" value={s.volume} set={(volume) => setSound({ volume })} />
      <Level label="sound.ambience" value={s.ambience} set={(ambience) => setSound({ ambience })} />
      <Level label="sound.traffic" value={s.traffic} set={(traffic) => setSound({ traffic })} />
      <label class="small">
        <input type="checkbox" checked={s.muted} onChange={() => setSound({ muted: !s.muted })} />{' '}
        {t('sound.mute')}
      </label>
      <label class="small">
        <input type="checkbox" checked={s.murmur} onChange={() => setSound({ murmur: !s.murmur })} />{' '}
        {t('sound.murmur')}
      </label>
      <label class="small">
        <input type="checkbox" checked={s.subtitles} onChange={() => setSound({ subtitles: !s.subtitles })} />{' '}
        {t('sound.subtitles')}
      </label>
      <p class="small">{t('sound.note')}</p>
      <h3>{t('ride.title')}</h3>
      {r ? (
        <div data-testid="ride">
          <p>
            <strong>{r.line}</strong> → {r.to}
            <br />
            {t('ride.next')} <strong>{r.next}</strong>
          </p>
          <button type="button" onClick={getOff}>
            {t('ride.off')}
          </button>
        </div>
      ) : (
        <button type="button" onClick={() => void getOn(ctx.app, load).then((ok) => setNone(!ok))}>
          {t('ride.on')}
        </button>
      )}
      {none && !r && <p role="status">{t('ride.none')}</p>}
      <h3>{t('heli.title')}</h3>
      <button type="button" onClick={() => watchHeli(ctx)}>
        {t('heli.watch')}
      </button>
      <p class="small">{t('heli.note')}</p>
      <p class="small">{voice ? t('ride.note') : t('ride.noVoice')}</p>
    </section>
  );
}

function Level({ label, value, set }: { label: I18nKey; value: number; set: (v: number) => void }) {
  return (
    <label class="slider">
      <span class="label">{t(label)}</span>
      <input
        type="range"
        min={0}
        max={100}
        step={5}
        value={Math.round(value * 100)}
        aria-valuetext={`${Math.round(value * 100)} %`}
        onInput={(e) => set(Number((e.currentTarget as HTMLInputElement).value) / 100)}
      />
    </label>
  );
}

function watchHeli({ app, announce }: ShellCtx): void {
  getOff();
  app.aviation.callHeli();
  app.look(HELIPAD.x, HELIPAD.z, 75, 125, 20, true);
  announce(t('heli.went'));
}

/** Subtitles and announcements at the foot of the picture. */
export function Captions() {
  const said = announced.value;
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!said) return;
    setNow(performance.now());
    const id = window.setTimeout(() => setNow(performance.now()), 7000);
    return () => window.clearTimeout(id);
  }, [said]);
  const fresh = said !== null && now - said.at < 6900;
  const list = soundSettings.value.subtitles ? captions.value : [];
  return (
    <div class="captions">
      <p class="announce" lang="cs" role="status" aria-live="polite">
        {fresh ? said.text : ''}
      </p>
      {list.length > 0 && (
        <ul data-testid="captions" aria-label={t('sound.subtitles')}>
          {list.map((c) => (
            <li key={c.key ?? c.name!.en} style={{ opacity: String(Math.min(1, 0.6 + c.heard * 2)) }}>
              {c.key ? t(c.key) : c.name![lang.value]}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
