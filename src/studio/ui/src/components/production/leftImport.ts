/**
 * An import the narrator closed before the app answered (#4940). The host goes on writing, so the job is kept here, outside any page:
 * the app says how it ended wherever the narrator is, and Import manuscript shows its progress instead of starting a second one.
 */
export type LeftImport = {
  jobId: string;
  /** Run once when the import went through: what the review asked for that waits for it (the delivery profile). */
  onImported: () => void;
};

let left: LeftImport | undefined;

export function leaveImport(next: LeftImport): void {
  left = next;
}

/** The import left running, if it is `jobId` (or any, when none is named). */
export function leftImport(jobId?: string): LeftImport | undefined {
  return jobId === undefined || left?.jobId === jobId ? left : undefined;
}

/** As `leftImport`, and forgets it: its end is said once. */
export function takeLeftImport(jobId?: string): LeftImport | undefined {
  const taken = leftImport(jobId);
  if (taken) left = undefined;
  return taken;
}
