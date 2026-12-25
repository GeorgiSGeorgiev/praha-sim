// projects.json (pipeline content/projects.py, docs/schemas.md): the construction projects of M8.
import type { NewHouse } from '../edits/houses';

export interface Text {
  en: string;
  cs: string;
}

export type ProjectUse =
  'office' | 'residential' | 'culture' | 'transport' | 'retail' | 'mixed' | 'school' | 'hotel';
export type ProjectStatus = 'planned' | 'under_construction' | 'completed';
export type LineType = 'track' | 'road' | 'tunnel' | 'bridge' | 'metro' | 'street';

export interface ProjectHouse extends Omit<NewHouse, 'use'> {
  name: Text;
  use: ProjectUse;
  yards: number[][];
  /** Over railway tracks (h 0: an open deck, no house on it): the deck's top (m Bpv) and [x, ground y, z] of its columns. */
  deck: { y: number; columns: [number, number, number][] } | null;
  /** The set-back top floor, a house of its own on this one. */
  top: Omit<NewHouse, 'use'> | null;
  /** How much of the shell stands today, 0–1. */
  progress: number;
  /** Height or outline is an estimate. */
  est: boolean;
}

export interface ProjectLine {
  kind: LineType;
  name: Text | null;
  /** Scene x, z pairs. */
  path: number[];
  est: boolean;
  stops: [string, number, number][];
}

export interface Figure {
  what: Text;
  value: number;
  unit: string;
  source?: number;
  estimate?: boolean;
}

/** The building site (pipeline content/sites.py); scene x, z and heights in m Bpv. */
export interface ProjectSite {
  /** Fenced pieces of ground, x, z pairs. */
  lots: number[][];
  /** Fence runs: x, y, z of every post. */
  fence: number[][];
  /** x, y, z of the foot, height of the jib over it, reach. */
  cranes: [number, number, number, number, number][];
  /** Kind (0 container, 1 heap of soil, 2 stack of material), x, y, z, turn (rad). */
  stock: [number, number, number, number, number][];
}

export interface Project {
  id: string;
  name: Text;
  /** pilot: in the 3D area; overview: only on the map of all Prague. */
  area: 'pilot' | 'overview';
  kind: 'buildings' | 'tram' | 'station' | 'road' | 'metro' | 'bridge';
  status: ProjectStatus;
  summary: Text;
  before: Text;
  after: Text;
  owner: string;
  district: string | null;
  x: number;
  z: number;
  start: string | number | null;
  end: string | number | null;
  site: ProjectSite | null;
  progress: number;
  buildings: ProjectHouse[];
  /** [id, x, z] of the houses that go. */
  gone: [number, number, number][];
  lines: ProjectLine[];
  radius: number;
  delta: number;
  changes: Text[];
  figures: Figure[];
  sources: { url: string; title: string }[];
  verified: string;
  confidence: 'high' | 'medium' | 'low';
  note: string | null;
}

export interface ProjectFile {
  version: number;
  projects: Project[];
}
