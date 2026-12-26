import { clamp } from '../../../clamp';
import { plural } from '../../../plural';
/** A marker on the waveform: a point in time with a colour. `done` draws it hollow; `time` is the time as the notes list writes it. */
export type Pin = { id: string; sec: number; colour: string; done: boolean; label: string; time: string };

/** A stretch of the chapter with a name. `tone` picks the ink. */
export type Band = { id: string; start: number; end: number; label: string; tone?: 'ok' | 'neutral' };

export type Cluster = { pins: Pin[]; x0: number; x1: number };

/** Two pins drawn closer than this (px) would touch and merge into a count. */
const PIN_MERGE_PX = 16;
/** Half a pin's target: a pin at either end of the waveform is drawn this far in, so that all of it can be pressed. */
export const PIN_HALF_PX = 12;

/**
 * The pins in the window, merged where they would touch where they are drawn (an end pin is drawn inwards), so none lies over another. The selected pin
 * joins a group like any other (#4799).
 */
export function clusterPins(pins: readonly Pin[], start: number, len: number, width: number): Cluster[] {
  if (len <= 0) return [];
  const x = (sec: number): number => clamp(((sec - start) / len) * width, PIN_HALF_PX, Math.max(PIN_HALF_PX, width - PIN_HALF_PX));
  const inView = pins.filter((pin) => pin.sec >= start && pin.sec <= start + len).sort((a, b) => a.sec - b.sec);
  const clusters: Cluster[] = [];
  for (const pin of inView) {
    const at = x(pin.sec);
    const last = clusters[clusters.length - 1];
    if (last && at - last.x1 < PIN_MERGE_PX) {
      last.pins.push(pin);
      last.x1 = at;
    } else clusters.push({ pins: [pin], x0: at, x1: at });
  }
  return clusters;
}

/** What a group of pins says of itself, on hover, on focus and to a screen reader: how many notes, at what times, and which is selected. */
export const clusterName = (cluster: Cluster, selectedId: string | null): string =>
  `${plural(cluster.pins.length, 'note')}: ${cluster.pins.map((pin) => (pin.id === selectedId ? `${pin.time} (selected)` : pin.time)).join(', ')}`;

/** The note a press on a group selects: the one after the selected note in it, so each press reaches the next, else the first. */
export const nextInCluster = (cluster: Cluster, selectedId: string | null): string =>
  cluster.pins[(cluster.pins.findIndex((pin) => pin.id === selectedId) + 1) % cluster.pins.length]!.id;

/** The earliest pin in the window, or null. */
export function earliestInView(pins: readonly Pin[], start: number, len: number): Pin | null {
  return pins.filter((pin) => pin.sec >= start && pin.sec <= start + len).sort((a, b) => a.sec - b.sec)[0] ?? null;
}
