// Random disasters in the Disasters drawer (M6b Part 6): off by default; how often, and which kinds.
import { useState } from 'preact/hooks';
import { loadRandom, randomCommand, saveRandom, type RandomSetting } from '../data/random-setting';
import { t, type I18nKey } from '../i18n';
import { PER_DAY, RANDOM_KINDS, type RandomKind, type RandomPace } from '../sim/events/random';
import { Estimate } from './Estimate';
import type { ShellCtx } from './tools';

const LABEL: Record<RandomKind, I18nKey> = {
  fire: 'events.kind.fire',
  crash: 'disaster.crash',
  waterMain: 'events.kind.waterMain',
  tramBreakdown: 'events.kind.tramBreakdown',
  outage: 'events.kind.outage',
  flood: 'events.kind.flood',
  cityEvent: 'random.cityEvent',
};

export function RandomDisasters({ ctx }: { ctx: ShellCtx }) {
  const [s, setS] = useState<RandomSetting>(loadRandom);
  const change = (patch: Partial<RandomSetting>) => {
    const next = { ...s, ...patch };
    setS(next);
    saveRandom(next);
    ctx.app.agents.sim.post(randomCommand(next));
  };
  return (
    <section class="random" aria-label={t('random.title')}>
      <label>
        <input
          type="checkbox"
          checked={s.on}
          onChange={(e) => change({ on: (e.currentTarget as HTMLInputElement).checked })}
        />{' '}
        {t('random.title')}
      </label>
      {s.on && (
        <>
          <div class="speeds" role="group" aria-label={t('random.pace')}>
            {(Object.keys(PER_DAY) as RandomPace[]).map((p) => (
              <button type="button" key={p} aria-pressed={s.pace === p} onClick={() => change({ pace: p })}>
                {t(`random.${p}` as I18nKey)}
              </button>
            ))}
          </div>
          <p class="small">
            {t('random.perDay').replace('{n}', String(PER_DAY[s.pace]))} <Estimate why="random.estimate" />
          </p>
          <fieldset class="small">
            <legend>{t('random.kinds')}</legend>
            {RANDOM_KINDS.map((k) => (
              <label key={k}>
                <input
                  type="checkbox"
                  checked={s.kinds.includes(k)}
                  onChange={(e) =>
                    change({
                      kinds: (e.currentTarget as HTMLInputElement).checked
                        ? [...s.kinds, k]
                        : s.kinds.filter((o) => o !== k),
                    })
                  }
                />{' '}
                {t(LABEL[k])}
              </label>
            ))}
          </fieldset>
        </>
      )}
    </section>
  );
}
