// The Constructions drawer: every project with its state today, opened to its card (ProjectCard.tsx).
import { useEffect, useState } from 'preact/hooks';
import { lang, t, type I18nKey } from '../i18n';
import type { ProjectStore } from '../projects/store';
import type { Project } from '../projects/types';
import type { ProjectFlowsFile } from '../sim/traffic/project-flows';
import { OverviewMap } from './OverviewMap';
import { ProjectCard } from './ProjectCard';
import type { ShellCtx } from './tools';

const VIEW_M = 260;

export function ProjectsPanel({ ctx }: { ctx: ShellCtx }) {
  const { app } = ctx;
  const l = lang.value;
  const [store, setStore] = useState<ProjectStore | null>(null);
  const [, redraw] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const [flows, setFlows] = useState<ProjectFlowsFile | null>(null);
  useEffect(() => {
    let live = true;
    void app.projects.then((s) => live && setStore(s));
    void ctx.catalog
      .global<ProjectFlowsFile>('projectFlows')
      .then((f) => live && setFlows(f))
      .catch(() => null);
    return () => {
      live = false;
    };
  }, [app]);
  if (!store) return <p class="small">{t('projects.loading')}</p>;
  const go = (p: Project): void => app.look(p.x, p.z, VIEW_M, app.state().heading, 32, true);
  const set = (p: Project, on: boolean): void => {
    if (!store.set(p.id, on)) return;
    if (on && p.area === 'pilot') go(p);
    ctx.announce(t(on ? 'projects.saidDone' : 'projects.saidUndone').replace('{what}', p.name[l]));
    redraw(store.rev);
  };
  return (
    <div class="collection projects">
      <p class="small">{t('projects.help')}</p>
      <OverviewMap catalog={ctx.catalog} store={store} open={open} onOpen={(p) => setOpen(p.id)} />
      <ul class="collection-list">
        {store.list.map((p) => {
          const done = store.finished(p.id);
          return (
            <li key={p.id}>
              <button
                type="button"
                class="link"
                aria-expanded={open === p.id}
                onClick={() => setOpen(open === p.id ? null : p.id)}
              >
                {p.name[l]}
              </button>{' '}
              <span class="label">
                {done ? t('projects.finished') : t(`projects.status.${p.status}` as I18nKey)}
                {p.area === 'overview' && ` · ${t('projects.outside')}`}
              </span>
              {open === p.id && (
                <ProjectCard
                  p={p}
                  finished={done}
                  traffic={flows?.projects[p.id]?.percent}
                  onSet={(on) => set(p, on)}
                  onGo={p.area === 'pilot' ? () => go(p) : undefined}
                />
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
