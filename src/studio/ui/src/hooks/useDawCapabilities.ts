import { useSyncExternalStore } from 'react';
import type { DawCapabilities } from '../api/contracts/daw';
import type { DawClient } from '../ports/daw';
import { usePort } from '../ports/usePort';

/** `caps` is null until the DAW has been asked; `failed` is true when the last ask was refused, and clears when a later report arrives. */
export type DawCapabilitiesState = { caps: DawCapabilities | null; failed: boolean; error?: unknown; retry: () => void };
type Report = Omit<DawCapabilitiesState, 'retry'>;

/**
 * What the DAW can do now (audit cluster 18, docs/research/ui-function-audit.md): asked when a caller mounts, then again each time the DAW's report
 * changes (`daw_capabilities_changed`: it connects, goes quiet, or a setting is saved). Every gate reads it from here, so a control that waited on a DAW
 * that was not running when the page opened turns on when the DAW starts, with the header, instead of after a remount. A client with no live source (a
 * mock setup) has nothing to subscribe to and answers once.
 *
 * All callers of one client share one report, one subscription and one read at a time: a list draws one gate a row, and a read and a subscription for
 * each made 1,700 rows ask the host 1,700 times and hand every answer to every row, which froze Pickups for minutes (#4351).
 */
export function useDawCapabilities(): DawCapabilitiesState {
  const shared = sharedReport(usePort('daw'));
  const report = useSyncExternalStore(shared.subscribe, shared.get);
  return { ...report, retry: shared.read };
}

type SharedReport = { get: () => Report; subscribe: (listener: () => void) => () => void; read: () => void };

const UNASKED: Report = { caps: null, failed: false };
const reports = new WeakMap<DawClient, SharedReport>();

function sharedReport(daw: DawClient): SharedReport {
  let shared = reports.get(daw);
  if (!shared) reports.set(daw, (shared = createSharedReport(daw)));
  return shared;
}

function createSharedReport(daw: DawClient): SharedReport {
  let report = UNASKED;
  const listeners = new Set<() => void>();
  let stop: (() => void) | undefined;
  let reading = false;
  // Counts the times the last caller left, so an answer asked for before that is dropped.
  let generation = 0;
  const set = (next: Report) => {
    report = next;
    for (const listener of [...listeners]) listener();
  };
  // A report that says what the last one said keeps the last one's identity. Callers hold the capabilities in effect and memo dependencies, and
  // some of those effects ask the DAW again, which reports again: a new object each time would be a loop.
  const take = (caps: DawCapabilities) => {
    if (report.caps === null || report.failed || !sameReport(report.caps, caps)) set({ caps, failed: false });
  };
  const read = () => {
    if (reading) return;
    reading = true;
    const asked = generation;
    daw.capabilities().then(
      (caps) => {
        if (asked !== generation) return;
        reading = false;
        take(caps);
      },
      (error: unknown) => {
        if (asked !== generation) return;
        reading = false;
        set({ caps: null, failed: true, error });
      },
    );
  };
  return {
    get: () => report,
    read,
    subscribe(listener) {
      if (listeners.size === 0) stop = daw.subscribeCapabilities?.(take);
      listeners.add(listener);
      read();
      return () => {
        listeners.delete(listener);
        if (listeners.size > 0) return;
        stop?.();
        stop = undefined;
        generation += 1;
        reading = false;
        report = UNASKED;
      };
    },
  };
}

const sameReport = (a: DawCapabilities, b: DawCapabilities): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);
