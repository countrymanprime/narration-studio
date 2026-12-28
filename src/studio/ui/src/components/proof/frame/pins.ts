import { clamp } from '../../../clamp';
import { plural } from '../../../plural';
/** A marker on the waveform: a point in time with a colour. `done` draws it hollow; `time` is the time as the notes list writes it. */
export type Pin = { id: string; sec: number; colour: string; done: boolean; label: string; time: string };

/** A stretch of the chapter with a name. `tone` picks the ink. */
export type Band = { id: string; start: number; end: number; label: string; tone?: 'ok' | 'neutral' };

export type Cluster = { pins: Pin[]; x0: number; x1: number };

/** A pin's target (px): pins closer than this would cover each other, so one group holds them, and no group reaches further than this. */
const PIN_TARGET_PX = 24;
/** Half a pin's target: a pin at either end of the waveform is drawn this far in, so that all of it can be pressed. */
const PIN_HALF_PX = PIN_TARGET_PX / 2;

/**
 * The pins in the window, where they are drawn (an end pin is drawn inwards). A group takes the pins drawn less than a pin's target from its first one,
 * never a chain of them, and is drawn at that first pin, so neighbours are always a target apart and the group still says where its notes are. The
 * selected pin joins a group like any other (#4799).
 */
export function clusterPins(pins: readonly Pin[], start: number, len: number, width: number): Cluster[] {
  if (len <= 0) return [];
  const x = (sec: number): number => clamp(((sec - start) / len) * width, PIN_HALF_PX, Math.max(PIN_HALF_PX, width - PIN_HALF_PX));
  const inView = pins.filter((pin) => pin.sec >= start && pin.sec <= start + len).sort((a, b) => a.sec - b.sec);
  const clusters: Cluster[] = [];
  for (const pin of inView) {
    const at = x(pin.sec);
    const last = clusters[clusters.length - 1];
    if (last && at - last.x0 < PIN_TARGET_PX) {
      last.pins.push(pin);
      last.x1 = at;
    } else clusters.push({ pins: [pin], x0: at, x1: at });
  }
  return clusters;
}

/** How many of a group's notes its name gives the time of: a chapter zoomed right out can group hundreds, and the hint must stay on screen. */
const TIMES_NAMED = 5;

/**
 * What a group of pins says of itself, on hover, on focus and to a screen reader: how many notes, at what times, and which is selected. A large group
 * names its first few and how many more there are, the selected one always among those named.
 */
export function clusterName(cluster: Cluster, selectedId: string | null): string {
  const { pins } = cluster;
  let named = pins.slice(0, TIMES_NAMED);
  const selected = pins.find((pin) => pin.id === selectedId);
  if (selected && !named.includes(selected)) named = [...named.slice(0, -1), selected];
  const times = named.map((pin) => (pin === selected ? `${pin.time} (selected)` : pin.time)).join(', ');
  const rest = pins.length - named.length;
  return `${plural(pins.length, 'note')}: ${times}${rest > 0 ? `, and ${rest} more` : ''}`;
}

/** The note a press on a group selects: the one after the selected note in it, so each press reaches the next, else the first. */
export const nextInCluster = (cluster: Cluster, selectedId: string | null): string =>
  cluster.pins[(cluster.pins.findIndex((pin) => pin.id === selectedId) + 1) % cluster.pins.length]!.id;

/** The earliest pin in the window, or null. */
export function earliestInView(pins: readonly Pin[], start: number, len: number): Pin | null {
  return pins.filter((pin) => pin.sec >= start && pin.sec <= start + len).sort((a, b) => a.sec - b.sec)[0] ?? null;
}
