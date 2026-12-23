/**
 * Build-time data for /timeline/ (the underscore keeps this module out of the routes). The page renders its first
 * screen from a small summary; every event, with its sources, is in one content-hashed JSON file that the island
 * fetches after it starts (lib/data-file.ts explains the hash). It is served under /data/ with the other hashed data
 * files (src/pages/data/[file].json.ts); the service worker keeps it with the page, so a timeline that was opened once
 * works offline, and a repeat visit does not ask for it again.
 */
import { getProtocols } from '../../lib/content';
import { BUILD_DATE } from '../../lib/constants';
import { hashedDataFile, type DataFile } from '../../lib/data-file';
import { loadTimeline, type TimelineData } from '../../components/hub/lib/build';
import {
  DEFAULT_ZOOM,
  ZOOM_PRESETS,
  computeView,
  packTimeline,
  resolveRange,
  summarizeView,
  toInitialView,
  yearBounds,
  type Confidence,
  type InitialView,
  type LaneInfo,
} from '../../components/hub/lib/timeline';

export interface TimelinePage {
  data: TimelineData;
  lanes: LaneInfo[];
  bounds: [number, number];
  initial: InitialView;
  file: DataFile;
}

let cached: Promise<TimelinePage> | null = null;

async function compute(): Promise<TimelinePage> {
  const data = await loadTimeline();
  const protocols = await getProtocols();
  // The short protocol names are the home chart's bubble labels ("Visa TAP", "Agent Pay").
  const short = new Map<string, string>(protocols.map((p) => [p.slug, p.bubbleLabel]));
  const lanes: LaneInfo[] = data.lanes.map((l) => ({ ...l, short: short.get(l.id) ?? l.label }));
  const bounds = yearBounds(data.events);
  const preset = ZOOM_PRESETS.find((z) => z.id === DEFAULT_ZOOM) ?? ZOOM_PRESETS[0]!;
  const filter = { lanes: new Set<string>(), kinds: new Set<string>(), confidences: new Set<Confidence>(), from: preset.from, to: preset.to, query: '' };
  const initial = toInitialView(summarizeView(computeView(data.events, filter, resolveRange(preset.from, preset.to, bounds), BUILD_DATE)));
  return { data, lanes, bounds, initial, file: hashedDataFile('timeline-events', packTimeline(data.events)) };
}

/** Computed once per build; under astro dev on every request, so edited timelines show without a restart. */
export function timelinePage(): Promise<TimelinePage> {
  if (!import.meta.env.PROD) return compute();
  cached ??= compute();
  return cached;
}
