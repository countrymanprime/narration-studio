// #4060: an entry's sections read the host after the entry is drawn, each at its own time, and each one that filled in pushed what was below it
// down. They are drawn together instead, once all of them have answered, so the entry only grows at its end.
import { useCallback, useEffect, useState } from 'react';

/** A read the host never answers must not keep the sections (and the Relationships under them) off the entry. */
export const SECTIONS_WAIT_MS = 2_000;

export type ReadReport = (settled: boolean) => void;

/** For a section: says when its first read has answered, well or not, and takes it back when the section goes. */
export function useReportRead(report: ReadReport | undefined, settled: boolean): void {
  useEffect(() => {
    if (!settled || !report) return;
    report(true);
    return () => report(false);
  }, [report, settled]);
}

/** For the entry: `ready` once `expected` sections have answered, or the wait is over. `report` is what each section is given. */
export function useEntryReads(expected: number): { ready: boolean; report: ReadReport } {
  const [answered, setAnswered] = useState(0);
  const [waited, setWaited] = useState(false);
  const report = useCallback<ReadReport>((settled) => setAnswered((count) => count + (settled ? 1 : -1)), []);
  const waiting = expected > answered;
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setWaited(true), SECTIONS_WAIT_MS);
    return () => {
      clearTimeout(timer);
      setWaited(false);
    };
  }, [waiting]);
  return { ready: !waiting || waited, report };
}
