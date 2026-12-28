import type { JobEnded } from '../../api/contracts/system';

/**
 * An import the narrator closed before the app answered (#4940). The host goes on writing, so what is known of it is kept here, outside
 * any page: the app says how it ended wherever the narrator is, and Import manuscript shows its progress instead of starting a second one.
 */
export type LeftImport = {
  jobId: string;
  /** Run once when the import went through: what the review asked for that waits for it (the delivery profile). */
  onImported: () => void;
  /** Whether its window closes by itself when it finishes, as the review's box said. */
  closeWhenDone: boolean;
};

let left: LeftImport | undefined;
// Every job ever left: its review never comes back, whatever a later answer or poll says.
const gone = new Set<string>();
// The last import the host said had ended: it may end before the narrator closes a review whose own answer is still out.
let ended: JobEnded | undefined;

export function leaveImport(next: LeftImport): void {
  left = next;
  gone.add(next.jobId);
}

/** The import left running and not yet ended, if it is `jobId` (or any, when none is named). */
export function leftImport(jobId?: string): LeftImport | undefined {
  return jobId === undefined || left?.jobId === jobId ? left : undefined;
}

/** As `leftImport`, and forgets that it is running: its end is said once. */
export function takeLeftImport(jobId?: string): LeftImport | undefined {
  const taken = leftImport(jobId);
  if (taken) left = undefined;
  return taken;
}

export function wasLeft(jobId: string): boolean {
  return gone.has(jobId);
}

/** The host said an import ended. Returns it when the narrator had left it, so the app says so. */
export function endImport(event: JobEnded): LeftImport | undefined {
  ended = event;
  return takeLeftImport(event.id);
}

export function endedImport(jobId: string): JobEnded | undefined {
  return ended?.id === jobId ? ended : undefined;
}

/** A new file is being read under `jobId`: nothing said of an earlier job of that id holds. */
export function forgetImport(jobId: string): void {
  gone.delete(jobId);
  takeLeftImport(jobId);
  if (ended?.id === jobId) ended = undefined;
}
