// The tool registry of the UI shell (M6b Part 3): every feature with a panel registers a tool (an icon
// on the left rail and one drawer). Only one drawer is open at a time. A future feature (policies,
// construction, statistics) is a new `registerTool` call in tool-defs.tsx, nothing else.
import type { ComponentType } from 'preact';
import type { I18nKey } from '../i18n';
import type { AppHandle } from '../render/app';
import type { Catalog } from '../data/catalog';
import type { Content } from '../data/content';
import type { LensId } from '../render/lens';
import type { IconName } from './icons';
import type { PlaceKind } from './place-mode';

/** What a tool's panel can reach: the app, its data and the shell's own actions. */
export interface ShellCtx {
  app: AppHandle;
  catalog: Catalog;
  content: Content | null;
  lens: LensId;
  setLens(id: LensId): void;
  xray: boolean;
  setXray(on: boolean): void;
  /** Reads a message out through the live region (no toast on screen). */
  announce(msg: string): void;
  /** Enters the place mode for a disaster: a click on the map, or Enter for the view centre. */
  place(kind: PlaceKind): void;
  /** Closes the drawer. */
  close(): void;
}

export interface ToolDef {
  id: string;
  icon: IconName;
  label: I18nKey;
  /** A single key that opens and closes the drawer from anywhere outside a text field. */
  hotkey?: string;
  /** Position on the rail, low first. */
  order: number;
  panel: ComponentType<{ ctx: ShellCtx }>;
  /** A short count shown on the rail button and read with its label ("2", "3/61"). */
  badge?: (ctx: ShellCtx) => string | null;
  /** Shown on the rail only when this holds (e.g. the collection once content is loaded). */
  available?: (ctx: ShellCtx) => boolean;
}

const registry: ToolDef[] = [];

export function registerTool(def: ToolDef): void {
  const at = registry.findIndex((d) => d.id === def.id);
  if (at >= 0) registry[at] = def;
  else registry.push(def);
  registry.sort((a, b) => a.order - b.order);
}

export function tools(): readonly ToolDef[] {
  return registry;
}

/** The tool whose hotkey this key event is, outside text fields and without modifiers. */
export function toolForKey(e: KeyboardEvent): ToolDef | undefined {
  if (e.altKey || e.ctrlKey || e.metaKey) return undefined;
  if (isTyping(e.target)) return undefined;
  return registry.find((d) => d.hotkey === e.key);
}

const NO_TEXT = new Set(['radio', 'checkbox', 'range', 'button']);

export function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  const tag = el?.tagName;
  // a radio button, a tick box or a slider takes no letters or digits: the hotkeys go on working there
  if (tag === 'INPUT' && NO_TEXT.has((el as HTMLInputElement).type)) return false;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el?.isContentEditable === true;
}
