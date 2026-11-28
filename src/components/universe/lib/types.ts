/**
 * Data shapes for the bubble universe island (ARCHITECTURE.md Section 6).
 * The home page builds these at build time and passes them as serialized props.
 */
import type { Family, Layer, Rail, RelationType, Status } from '../../../lib/schemas';

export const LAYOUT_MODES = ['constellation', 'layers', 'rails', 'timeline'] as const;
export type LayoutMode = (typeof LAYOUT_MODES)[number];

export const LAYOUT_LABELS: Record<LayoutMode, string> = {
  constellation: 'Constellation',
  layers: 'Layers',
  rails: 'Rails map',
  timeline: 'Timeline',
};

/** The subset of ProtocolMeta the island needs (keeps the serialized props small). */
export interface UniverseProtocol {
  slug: string;
  order: number;
  name: string;
  bubbleLabel: string;
  monogram: string;
  tagline: string;
  intro: string;
  family: Family;
  layerPrimary: Layer;
  layersSecondary: Layer[];
  rails: Rail[];
  stewards: string[];
  status: Status;
  statusNote?: string;
  firstAnnounced: string;
  latestVersion: { label: string; date: string };
  composesWith: string[];
}

export interface UniverseRelation {
  from: string;
  to: string;
  type: RelationType;
  note: string;
}

import type { OrbitCategoryId } from '../../../lib/labels';
export { ORBIT_CATEGORIES, type OrbitCategoryId } from '../../../lib/labels';

export interface UniverseOrbit {
  slug: string;
  name: string;
  category: OrbitCategoryId;
  oneLiner: string;
  href: string;
  /** True when href leaves the site (no orbit mini page yet). */
  external: boolean;
}

export interface UniversePersona {
  id: string;
  name: string;
}

export type Relevance = 'high' | 'medium' | 'low';
/** personaId -> protocol slug -> relevance (missing means low). */
export type PersonaMap = Record<string, Record<string, Relevance>>;

export interface Point {
  x: number;
  y: number;
}

export interface PlacedNode extends Point {
  r: number;
}

export interface GuideLabel extends Point {
  text: string;
  anchor: 'start' | 'middle' | 'end';
  /**
   * The wide chart uses family, row, axis, tick, category and date. The portrait chart (phones) has its own kinds,
   * so the two layers never share a class: band (a family band's name), layer (a layer row), rail (the rails axis),
   * quarter (a timeline quarter) and group (an orbit category).
   */
  kind: 'family' | 'row' | 'axis' | 'tick' | 'category' | 'date' | 'band' | 'layer' | 'rail' | 'quarter' | 'group';
  /** Row labels: the same text on two lines, shown instead of one line when the chart is narrow. */
  lines?: [string, string];
  /** Band labels take their family's ink. */
  family?: Family;
}

export interface LayoutGuides {
  rings: { cx: number; cy: number; rx: number; ry: number }[];
  labels: GuideLabel[];
  hlines: { x1: number; x2: number; y: number }[];
  /** Vertical guides; a spine (the portrait Timeline's) is drawn solid. */
  vlines: { x: number; y1: number; y2: number; spine?: boolean }[];
  /** Layers mode: faint span from the primary row across the secondary rows; markW is the width of its marks. */
  spans: { slug: string; x: number; y1: number; y2: number; marks: number[]; markW?: number }[];
  /** Portrait Constellation: one tinted band per family, drawn under everything else. */
  bands?: { x: number; y: number; w: number; h: number; family: Family }[];
}

export interface LayoutResult {
  mode: LayoutMode;
  width: number;
  height: number;
  /** True when bubbles are compact (label and status only; the card carries the rest). */
  compact: boolean;
  nodes: Record<string, PlacedNode>;
  guides: LayoutGuides;
}
