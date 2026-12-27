// The shell's tools (tools.ts): Lenses, Disasters, Collection. A new feature adds one registerTool
// call here (an icon in icons.tsx, label keys in en/cs.json and its panel component).
import { FeedPanel } from './feed/FeedPanel';
import { feed } from './feed/store';
import { Collection, collectionCount } from './Collection';
import { DisastersPanel } from './DisastersPanel';
import { activeCount, incidents } from './incidents/store';
import { FairsPanel } from './FairsPanel';
import { FilmsPanel } from './FilmsPanel';
import { isShoot } from './film-shoots';
import { FlyoverPanel } from './flyover';
import { SoundPanel } from './SoundPanel';
import { LensPanel } from './LensPanel';
import { ProjectsPanel } from './ProjectsPanel';
import { registerTool, type ShellCtx } from './tools';

function LensesTool({ ctx }: { ctx: ShellCtx }) {
  return (
    <LensPanel
      lens={ctx.lens}
      onChange={ctx.setLens}
      xray={ctx.xray}
      onXray={ctx.setXray}
      fieldHere={() => ctx.app.fieldHere()}
    />
  );
}

function CollectionTool({ ctx }: { ctx: ShellCtx }) {
  return ctx.content ? <Collection app={ctx.app} content={ctx.content} /> : null;
}

registerTool({
  id: 'lenses',
  icon: 'lenses',
  label: 'shell.lenses',
  hotkey: '1',
  order: 10,
  panel: LensesTool,
});
registerTool({
  id: 'disasters',
  icon: 'disasters',
  label: 'shell.disasters',
  hotkey: '2',
  order: 20,
  panel: DisastersPanel,
  badge: () => {
    const n = activeCount(incidents.value);
    return n > 0 ? String(n) : null;
  },
});
registerTool({
  id: 'fairs',
  icon: 'fairs',
  label: 'fairs.title',
  hotkey: '4',
  order: 25,
  panel: FairsPanel,
  available: (ctx) => ctx.app.fairs().length > 0,
});
registerTool({
  id: 'films',
  icon: 'film',
  label: 'films.title',
  hotkey: '9',
  order: 26,
  panel: FilmsPanel,
  available: (ctx) => ctx.app.streetEvents().some(isShoot),
});
registerTool({
  id: 'projects',
  icon: 'projects',
  label: 'projects.title',
  hotkey: '6',
  order: 27,
  panel: ProjectsPanel,
  available: (ctx) => !!ctx.catalog.index.globals.projects,
});
registerTool({
  id: 'collection',
  icon: 'collection',
  label: 'collection.title',
  hotkey: '3',
  order: 30,
  panel: CollectionTool,
  available: (ctx) => !!ctx.content && collectionCount(ctx.content) !== null,
  badge: (ctx) => (ctx.content ? collectionCount(ctx.content) : null),
});
registerTool({
  id: 'feed',
  icon: 'feed',
  label: 'feed.title',
  hotkey: '7',
  order: 35,
  panel: FeedPanel,
  badge: () => (feed.value.unread ? String(feed.value.unread) : null),
});
registerTool({
  id: 'sound',
  icon: 'sound',
  label: 'sound.title',
  hotkey: '5',
  order: 40,
  panel: SoundPanel,
});
registerTool({
  id: 'flyover',
  icon: 'flyover',
  label: 'flyover.title',
  hotkey: '8',
  order: 45,
  panel: FlyoverPanel,
});
