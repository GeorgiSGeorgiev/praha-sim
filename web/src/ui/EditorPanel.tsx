// The world editor's panel (shown with ?edit): tools, brush size, vehicle spawning, graph overlays,
// undo, and export / import of the edits document (render/editor/controller.ts, edits/store.ts).
import { Fragment } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { t, type I18nKey } from '../i18n';
import type { AppHandle } from '../render/app';
import type { EditorController, InspectInfo, Tool } from '../render/editor/controller';
import type { EditStore } from '../edits/store';
import { PUBLISHED_PATH } from '../edits/store';
import { BuildingEditor } from './BuildingEditor';

/** Tools in groups (the group heading, then its tools). */
const GROUPS: [I18nKey | null, Tool[]][] = [
  [null, ['inspect']],
  ['editor.group.ground', ['raise', 'lower', 'smooth', 'level']],
  ['editor.group.buildings', ['delete', 'restore', 'wider', 'narrower', 'taller', 'shorter']],
  ['editor.group.look', ['look', 'copyLook', 'pasteLook', 'passage', 'unpassage', 'paint', 'unpaint']],
  ['editor.group.roads', ['road', 'tram', 'rail', 'vertex', 'cut']],
  ['editor.group.traffic', ['spawn']],
];

const ROADS: [number, I18nKey][] = [
  [3, 'editor.road.3'],
  [4, 'editor.road.4'],
  [5, 'editor.road.5'],
  [7, 'editor.road.7'],
  [9, 'editor.road.9'],
  [10, 'editor.road.10'],
  [11, 'editor.road.11'],
];

const VEHICLES: [number, I18nKey][] = [
  [1, 'editor.vehicle.car'],
  [2, 'editor.vehicle.van'],
  [3, 'editor.vehicle.taxi'],
  [4, 'editor.vehicle.truck'],
  [10, 'editor.vehicle.bus'],
];

export function EditorPanel({ app }: { app: AppHandle }) {
  const [ed, setEd] = useState<EditorController | null>(null);
  const [store, setStore] = useState<EditStore | null>(null);
  const [tool, setTool] = useState<Tool>('inspect');
  const [radius, setRadius] = useState(25);
  const [amount, setAmount] = useState(0.5);
  const [kind, setKind] = useState(1);
  const [roadCls, setRoadCls] = useState(7);
  const [graph, setGraph] = useState({ on: false, vehicles: true, people: true });
  const [info, setInfo] = useState('');
  const [rev, setRev] = useState(0);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void app.editor.then((e) => {
      if (!e) return;
      setEd(e);
      e.onInfo = (i: InspectInfo, event) => {
        if (event === 'building') setInfo(`${t('editor.buildingChanged')} ${i.building}`);
        else if (event === 'spawn') setInfo(t('editor.spawnRequested'));
        else if (event === 'line') setInfo(t('editor.lineChanged'));
        else
          setInfo(
            `x ${i.x.toFixed(1)} · z ${i.z.toFixed(1)} · ${t('editor.ground')} ${i.ground.toFixed(2)} m` +
              (i.building !== null ? ` · ${t('editor.building')} ${i.building}` : ''),
          );
      };
      e.onBuilding = (ev) => {
        setInfo(t(`editor.event.${ev}` as I18nKey));
        setRev((r) => r + 1);
      };
    });
    void app.edits.then((s) => {
      setStore(s);
      s.onChange(() => setRev((r) => r + 1));
    });
  }, [app]);

  if (!ed || !store) return null;
  const pick = (x: Tool) => {
    ed.setTool(x);
    setTool(x);
  };
  const exportFile = () => {
    const blob = new Blob([store.toJson()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'world-edits.json';
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const importFile = async (f: File | undefined) => {
    if (!f) return;
    setInfo(store.load(await f.text()) ? t('editor.imported') : t('editor.importFailed'));
  };
  const setGraphState = (next: typeof graph) => {
    setGraph(next);
    ed.graph.showVehicles = next.vehicles;
    ed.graph.showPeople = next.people;
    ed.graph.setVisible(next.on);
    ed.graph.refresh();
  };
  const brush = tool === 'raise' || tool === 'lower' || tool === 'smooth' || tool === 'level';

  return (
    <section class="panel editor" aria-label={t('editor.title')}>
      <h2>{t('editor.title')}</h2>
      <div class="editor-tools" role="radiogroup" aria-label={t('editor.tools')}>
        {GROUPS.map(([group, ids]) => (
          <Fragment key={group ?? 'top'}>
            {group && <h3 class="editor-group">{t(group)}</h3>}
            {ids.map((id) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={tool === id}
                class={tool === id ? 'on' : ''}
                onClick={() => pick(id)}
              >
                {t(`editor.tool.${id}` as I18nKey)}
              </button>
            ))}
          </Fragment>
        ))}
      </div>
      <BuildingEditor app={app} ed={ed} store={store} tool={tool} rev={rev} />
      {brush && (
        <>
          <label>
            {t('editor.radius')} {radius} m
            <input
              type="range"
              min={5}
              max={150}
              step={5}
              value={radius}
              onInput={(e) => {
                const v = Number((e.target as HTMLInputElement).value);
                setRadius(v);
                ed.radius = v;
              }}
            />
          </label>
          <label>
            {tool === 'raise' || tool === 'lower' ? t('editor.amount') : t('editor.strength')}{' '}
            {amount.toFixed(2)}
            <input
              type="range"
              min={0.05}
              max={2}
              step={0.05}
              value={amount}
              onInput={(e) => {
                const v = Number((e.target as HTMLInputElement).value);
                setAmount(v);
                ed.amount = v;
              }}
            />
          </label>
        </>
      )}
      {tool === 'spawn' && (
        <label>
          {t('editor.vehicle')}
          <select
            value={kind}
            onChange={(e) => {
              const v = Number((e.target as HTMLSelectElement).value);
              setKind(v);
              ed.spawnKind = v;
            }}
          >
            {VEHICLES.map(([k, key]) => (
              <option key={k} value={k}>
                {t(key)}
              </option>
            ))}
          </select>
        </label>
      )}
      {tool === 'road' && (
        <label>
          {t('editor.roadClass')}
          <select
            value={roadCls}
            onChange={(e) => {
              const v = Number((e.target as HTMLSelectElement).value);
              setRoadCls(v);
              ed.lines.roadCls = v;
            }}
          >
            {ROADS.map(([k, key]) => (
              <option key={k} value={k}>
                {t(key)}
              </option>
            ))}
          </select>
        </label>
      )}
      {(tool === 'road' || tool === 'tram' || tool === 'rail') && (
        <p class="editor-help">{t('editor.drawHelp')}</p>
      )}
      {tool === 'vertex' && <p class="editor-help">{t('editor.vertexHelp')}</p>}
      {tool === 'cut' && <p class="editor-help">{t('editor.cutHelp')}</p>}
      <fieldset>
        <legend>{t('editor.graph')}</legend>
        <label>
          <input
            type="checkbox"
            checked={graph.on}
            onChange={() => setGraphState({ ...graph, on: !graph.on })}
          />
          {t('editor.graph.show')}
        </label>
        <label>
          <input
            type="checkbox"
            checked={graph.vehicles}
            onChange={() => setGraphState({ ...graph, vehicles: !graph.vehicles })}
          />
          {t('editor.graph.vehicles')}
        </label>
        <label>
          <input
            type="checkbox"
            checked={graph.people}
            onChange={() => setGraphState({ ...graph, people: !graph.people })}
          />
          {t('editor.graph.people')}
        </label>
      </fieldset>
      <div class="editor-actions">
        <button type="button" disabled={!store.canUndo} onClick={() => store.undo()}>
          {t('editor.undo')}
        </button>
        <button type="button" onClick={exportFile}>
          {t('editor.export')}
        </button>
        <button type="button" onClick={() => file.current?.click()}>
          {t('editor.import')}
        </button>
        <button type="button" disabled={!store.dirty} onClick={() => store.revert()}>
          {t('editor.revert')}
        </button>
        <input
          ref={file}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(e) => void importFile((e.target as HTMLInputElement).files?.[0])}
        />
      </div>
      <p class="editor-count">
        {t('editor.count')
          .replace('{strokes}', String(store.edits.terrain.length))
          .replace('{buildings}', String(Object.keys(store.edits.buildings).length))
          .replace('{lines}', String(store.edits.lines.length))
          .replace('{passages}', String(store.edits.passages.length))
          .replace('{art}', String(store.edits.art.length))}
        {store.dirty ? ` · ${t('editor.unpublished')}` : ''}
      </p>
      <p class="editor-info" role="status" aria-live="polite">
        {info}
      </p>
      <details>
        <summary>{t('editor.publish')}</summary>
        <p>{t('editor.publishHelp').replace('{path}', `web/public/${PUBLISHED_PATH}`)}</p>
      </details>
    </section>
  );
}
