// Editor panel parts for the building tools (render/editor/building-tools.ts): a building's look
// (era and style from a real building of that era, facade pieces, windows, ground floor, corner,
// ornament, colours), passage size, and the painting library with shape, frame and size.
import { useState } from 'preact/hooks';
import { t, type I18nKey } from '../i18n';
import type { AppHandle } from '../render/app';
import type { EditorController } from '../render/editor/controller';
import type { EditStore } from '../edits/store';
import { FRAMES, SHAPES } from '../edits/decor';
import { donorOf, FOFF, hex, recordOf, rgbPatch, setLook, styleOf } from '../render/editor/facade-tool';
import { genreOf, PAINTINGS } from '../render/art/painting-gen';

const KIT_BITS: [number, I18nKey][] = [
  [1, 'editor.kit.cornice'],
  [2, 'editor.kit.stringCourse'],
  [4, 'editor.kit.surround'],
  [8, 'editor.kit.sill'],
  [16, 'editor.kit.balcony'],
  [32, 'editor.kit.loggia'],
  [64, 'editor.kit.pediment'],
  [128, 'editor.kit.pilaster'],
];
const EXTRA_BITS: [number, I18nKey][] = [
  [16, 'editor.kit.chimney'],
  [32, 'editor.kit.canopy'],
];
const WINDOWS = 11;
const GROUNDS = 7;
const CORNERS = 5;
const ERAS = 15;

function Slider(p: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  on: (v: number) => void;
}) {
  return (
    <label>
      {p.label} {p.value.toFixed(1)} m
      <input
        type="range"
        min={p.min}
        max={p.max}
        step={p.step}
        value={p.value}
        onInput={(e) => p.on(Number((e.target as HTMLInputElement).value))}
      />
    </label>
  );
}

function Select(p: { label: string; value: number; options: [number, string][]; on: (v: number) => void }) {
  return (
    <label>
      {p.label}
      <select value={p.value} onChange={(e) => p.on(Number((e.target as HTMLSelectElement).value))}>
        {p.options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
}

// `rev` changes when a building is picked or the edits change: components with equal props are not
// re-rendered (@preact/signals), and the picked building lives outside Preact state.
function LookPanel({
  app,
  ed,
  store,
}: {
  app: AppHandle;
  ed: EditorController;
  store: EditStore;
  rev: number;
}) {
  const b = ed.buildings.picked;
  const [era, setEra] = useState(5);
  const [variant, setVariant] = useState(0);
  const [msg, setMsg] = useState('');
  if (!b) return <p class="editor-help">{t('editor.look.pick')}</p>;
  const rec = recordOf(app.tiles, b);
  const over = store.edits.buildings[String(b.id)]?.f ?? {};
  const val = (o: number) => over[o] ?? rec?.[o] ?? 0;
  const set = (patch: Record<string, number>) => setLook(store, b, patch);
  // style variants of the chosen era among the loaded buildings
  const variants = new Set<number>();
  for (const v of app.tiles.views())
    for (let i = 0; i < v.info.count; i++)
      if (v.info.facade[i * 32] === era) variants.add(v.info.facade[i * 32 + 1]!);
  const applyEra = () => {
    const donor = donorOf(app.tiles, b, era, variant, val(7) || 4);
    if (!donor) return setMsg(t('editor.look.noDonor'));
    set(styleOf(donor));
    setMsg('');
  };
  const curEra = val(FOFF.era);
  return (
    <div class="editor-look">
      <p class="editor-help">
        {t('editor.building')} {b.id}
        {curEra ? ` · ${t(`era.${curEra}` as I18nKey)}` : ''}
      </p>
      <Select
        label={t('editor.look.era')}
        value={era}
        options={Array.from({ length: ERAS }, (_, i) => [i + 1, t(`era.${i + 1}` as I18nKey)])}
        on={(v) => {
          setEra(v);
          setVariant(0);
        }}
      />
      <Select
        label={t('editor.look.variant')}
        value={variant}
        options={[
          [0, t('editor.look.variantAny')],
          ...[...variants]
            .sort()
            .map((v): [number, string] => [v, t('editor.look.variantN').replace('{n}', String(v))]),
        ]}
        on={setVariant}
      />
      <button type="button" onClick={applyEra}>
        {t('editor.look.applyEra')}
      </button>
      {msg && <p class="editor-help">{msg}</p>}
      <fieldset>
        <legend>{t('editor.look.panels')}</legend>
        {KIT_BITS.map(([bit, key]) => (
          <label key={key}>
            <input
              type="checkbox"
              checked={(val(FOFF.kit) & bit) !== 0}
              onChange={() => set({ [FOFF.kit]: val(FOFF.kit) ^ bit })}
            />
            {t(key)}
          </label>
        ))}
        {EXTRA_BITS.map(([bit, key]) => (
          <label key={key}>
            <input
              type="checkbox"
              checked={(val(FOFF.window) & bit) !== 0}
              onChange={() => set({ [FOFF.window]: val(FOFF.window) ^ bit })}
            />
            {t(key)}
          </label>
        ))}
      </fieldset>
      <Select
        label={t('editor.look.window')}
        value={val(FOFF.window) & 15}
        options={Array.from({ length: WINDOWS }, (_, i) => [i + 1, t(`editor.window.${i + 1}` as I18nKey)])}
        on={(v) => set({ [FOFF.window]: (val(FOFF.window) & 0xf0) | v })}
      />
      <Select
        label={t('editor.look.ground')}
        value={val(FOFF.ground)}
        options={Array.from({ length: GROUNDS }, (_, i) => [
          i + 1,
          t(`editor.groundFloor.${i + 1}` as I18nKey),
        ])}
        on={(v) => set({ [FOFF.ground]: v })}
      />
      <Select
        label={t('editor.look.corner')}
        value={val(FOFF.corner)}
        options={Array.from({ length: CORNERS }, (_, i) => [i + 1, t(`editor.corner.${i + 1}` as I18nKey)])}
        on={(v) => set({ [FOFF.corner]: v })}
      />
      <label>
        {t('editor.look.ornament')} {val(FOFF.ornament)}
        <input
          type="range"
          min={0}
          max={7}
          step={1}
          value={val(FOFF.ornament)}
          onInput={(e) => set({ [FOFF.ornament]: Number((e.target as HTMLInputElement).value) })}
        />
      </label>
      <div class="editor-colours">
        {(
          [
            [FOFF.wall, 'editor.look.wall'],
            [FOFF.trim, 'editor.look.trim'],
            [FOFF.roof, 'editor.look.roof'],
          ] as [number, I18nKey][]
        ).map(([o, key]) => (
          <label key={key}>
            {t(key)}
            <input
              type="color"
              value={hex(Uint8Array.from([val(o), val(o + 1), val(o + 2)]), 0)}
              onChange={(e) => set(rgbPatch(o, (e.target as HTMLInputElement).value))}
            />
          </label>
        ))}
      </div>
    </div>
  );
}

function PaintPanel({ app, ed }: { app: AppHandle; ed: EditorController }) {
  const bt = ed.buildings;
  const [, setRev] = useState(0);
  const upd = (f: () => void) => {
    f();
    setRev((r) => r + 1);
  };
  return (
    <div class="editor-paint">
      <p class="editor-help">{t('editor.paintHelp')}</p>
      <div class="editor-thumbs" role="radiogroup" aria-label={t('editor.paint.library')}>
        {Array.from({ length: PAINTINGS }, (_, i) => (
          <button
            key={i}
            type="button"
            role="radio"
            aria-checked={bt.paintImg === i}
            aria-label={`${t(`editor.genre.${genreOf(i)}` as I18nKey)} ${i + 1}`}
            class={bt.paintImg === i ? 'on' : ''}
            onClick={() => upd(() => (bt.paintImg = i))}
          >
            <img src={app.paintings.thumb(i)} alt="" width={40} height={40} />
          </button>
        ))}
      </div>
      <Select
        label={t('editor.paint.shape')}
        value={bt.paintShape}
        options={SHAPES.map((s, i): [number, string] => [i, t(`editor.shape.${s}` as I18nKey)])}
        on={(v) => upd(() => (bt.paintShape = v))}
      />
      <Select
        label={t('editor.paint.frame')}
        value={bt.paintFrame}
        options={FRAMES.map((s, i): [number, string] => [i, t(`editor.frame.${s}` as I18nKey)])}
        on={(v) => upd(() => (bt.paintFrame = v))}
      />
      <Slider
        label={t('editor.paint.width')}
        value={bt.paintW}
        min={0.5}
        max={12}
        step={0.1}
        on={(v) => upd(() => (bt.paintW = v))}
      />
      <Slider
        label={t('editor.paint.height')}
        value={bt.paintH}
        min={0.5}
        max={12}
        step={0.1}
        on={(v) => upd(() => (bt.paintH = v))}
      />
    </div>
  );
}

function PassagePanel({ ed }: { ed: EditorController }) {
  const bt = ed.buildings;
  const [, setRev] = useState(0);
  const upd = (f: () => void) => {
    f();
    setRev((r) => r + 1);
  };
  return (
    <div>
      <p class="editor-help">{t('editor.passageHelp')}</p>
      <Slider
        label={t('editor.passage.width')}
        value={bt.passageW}
        min={1.5}
        max={8}
        step={0.1}
        on={(v) => upd(() => (bt.passageW = v))}
      />
      <Slider
        label={t('editor.passage.height')}
        value={bt.passageH}
        min={2.2}
        max={8}
        step={0.1}
        on={(v) => upd(() => (bt.passageH = v))}
      />
    </div>
  );
}

export function BuildingEditor(p: {
  app: AppHandle;
  ed: EditorController;
  store: EditStore;
  tool: string;
  rev: number;
}) {
  if (p.tool === 'look') return <LookPanel app={p.app} ed={p.ed} store={p.store} rev={p.rev} />;
  if (p.tool === 'paint') return <PaintPanel app={p.app} ed={p.ed} />;
  if (p.tool === 'passage') return <PassagePanel ed={p.ed} />;
  if (p.tool === 'pasteLook' && !p.ed.buildings.clipboard)
    return <p class="editor-help">{t('editor.look.copyFirst')}</p>;
  return null;
}
