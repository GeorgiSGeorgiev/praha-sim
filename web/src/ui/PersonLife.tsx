// The lines of a person's card about their own life (core/life.ts), and their mood right now: the happiness of their
// home (sim/mood/) with what the day brought.
import { t, type I18nKey } from '../i18n';
import type { Life } from '../core/life';
import type { HomeMood as Mood } from '../sim/mood';
import { Estimate } from './Estimate';
import { Meter, signed, useSim, type AskSim } from './HomeMood';
import { fill } from './incidents/describe';

const say = (key: string): string => t(`life.${key}` as I18nKey);
/** A visitor on holiday: this happy before the day's own events (estimate). */
const HOLIDAY = 72;
/** Points for having had to wait at a crossing, or to step aside for a vehicle. */
const WAITED = -3;

/** What they do and who is at home. */
export function LifeWork({ life, does }: { life: Life; does?: string }) {
  const [kind] = life.work?.split('.') ?? [];
  const work = !life.work
    ? does === 'home'
      ? say('between')
      : null
    : kind === 'job'
      ? fill(say(does === 'retired' ? 'was' : 'works'), { job: say(life.work) })
      : kind === 'school'
        ? fill(say('studiesAt'), { school: say(life.work) })
        : fill(say('studies'), { uni: say(life.work) });
  return (
    <p data-testid="person-life">
      {work} {life.home && say(life.home)} <Estimate why="person.why" />
      <br />
      {fill(say('likes'), { what: say(life.likes) })}
    </p>
  );
}

/** Their mood; `home`: the building they live in, none for a visitor. */
export function LifeMood({
  life,
  home,
  ask,
  bothered,
}: {
  life: Life;
  home: number | null;
  ask: AskSim;
  bothered: string[];
}) {
  const m = useSim<Mood>(ask, `mood:house:${home ?? -1}`);
  if (home !== null && !m) return null;
  const base = home === null ? HOLIDAY : m!.value;
  const day = [
    ...life.day.map((d) => ({ text: say(d.key), points: d.points })),
    ...bothered.map((text) => ({ text, points: WAITED })),
  ];
  const value = Math.min(
    100,
    Math.max(
      0,
      day.reduce((v, d) => v + d.points, base),
    ),
  );
  return (
    <section class="mood" aria-label={say('mood')} data-testid="person-mood">
      <h3>
        {say('mood')} <Estimate why="life.moodWhy" />
      </h3>
      <Meter value={value} label={say('mood')} />
      <ul class="mood-reasons">
        {day.map((d) => (
          <li key={d.text}>
            <span class="points">{signed(d.points)}</span>
            <span>{d.text}</span>
          </li>
        ))}
        <li>
          <span class="points">{Math.round(base)}</span>
          <span>{say(home === null ? 'trip' : 'home')}</span>
        </li>
      </ul>
    </section>
  );
}
