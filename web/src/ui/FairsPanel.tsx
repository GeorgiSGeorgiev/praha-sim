// The What's on drawer: markets and festivals through the year (core/fairs.ts), those open now first, then
// by when they come next. A name takes the view there; "Visit" also moves the clock to when it is busy.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { fairAt, bestTime, nextOpen, type Fair, type FairState } from '../core/fairs';
import type { StreetEventDef } from '../core/street-events';
import { lang, t } from '../i18n';
import type { AppHandle } from '../render/app';
import type { ShellCtx } from './tools';

const CHECK_MS = 1000;

interface Row {
  f: Fair;
  open: boolean;
  /** When it opens next (epoch ms); now when it is open. */
  at: number;
}

/** The parades and gatherings of the year among the markets: they begin by themselves at their hour. */
const yearly = (all: readonly StreetEventDef[]): Fair[] =>
  all
    .filter((d) => d.when)
    .map((d) => ({ ...d.when!, id: d.id, kind: 'party', name: d.name, x: d.x, z: d.z, crowd: 1000 }) as Fair);

/** Events with several places are one row per place name only when the names differ. */
function rows(fairs: readonly Fair[], now: number): Row[] {
  const st: FairState = { stands: false, open: false, since: 0, left: 0 };
  const seen = new Set<string>();
  const out: Row[] = [];
  for (const f of fairs) {
    const key = f.id.split(':')[0]!;
    if (seen.has(key)) continue;
    const open = fairAt(f, now, st).open;
    const at = open ? now : nextOpen(f, now);
    if (at === null) continue;
    seen.add(key);
    out.push({ f, open, at });
  }
  return out.sort((a, b) => Number(b.open) - Number(a.open) || a.at - b.at);
}

const when = (ms: number, l: string): string =>
  new Intl.DateTimeFormat(l === 'cs' ? 'cs-CZ' : 'en-GB', {
    timeZone: 'Europe/Prague',
    weekday: 'short',
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
  }).format(ms);

function go(app: AppHandle, f: Fair): void {
  app.look(f.x, f.z, f.crowd > 4000 ? 170 : 110, app.state().heading, 32, true);
}

export function FairsPanel({ ctx }: { ctx: ShellCtx }) {
  const { app } = ctx;
  const l = lang.value;
  const [hour, setHour] = useState(() => Math.floor(app.clock.time / 1_800_000));
  useEffect(() => {
    const id = window.setInterval(() => setHour(Math.floor(app.clock.time / 1_800_000)), CHECK_MS);
    return () => window.clearInterval(id);
  }, [app]);
  const list = useMemo(
    () => rows([...app.fairs(), ...yearly(app.streetEvents())], app.clock.time),
    [app, hour],
  );
  if (!list.length) return <p class="small">{t('fairs.none')}</p>;
  const visit = (r: Row): void => {
    const at = r.open ? app.clock.time : bestTime(r.f, r.at);
    if (!r.open) app.setTime(at);
    go(app, r.f);
    setHour(Math.floor(at / 1_800_000));
    ctx.announce(t('fairs.went').replace('{what}', r.f.name[l]).replace('{when}', when(at, l)));
  };
  return (
    <div class="collection fairs">
      <p class="small">{t('fairs.help')}</p>
      <ul class="collection-list">
        {list.map((r) => (
          <li key={r.f.id}>
            <button type="button" class="link" onClick={() => go(app, r.f)}>
              {r.f.name[l]}
            </button>{' '}
            {r.open ? (
              <strong class="small">{t('fairs.open')}</strong>
            ) : (
              <>
                <span class="label">{when(r.at, l)}</span>{' '}
                <button
                  type="button"
                  class="link small"
                  aria-label={t('fairs.visitLabel').replace('{what}', r.f.name[l])}
                  onClick={() => visit(r)}
                >
                  {t('fairs.visit')}
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
      <p class="small hint">{t('fairs.note')}</p>
    </div>
  );
}
