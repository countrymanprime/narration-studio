import { useMemo } from 'react';
import type { ManuscriptChapter } from '../../../types';
import { useChapterOnScreen } from '../../recordingcheck/onScreenChapter';
import { openCheckRecordings } from '../../recordingcheck/openCheckRecordings';

/** What the shared Check recordings button needs on the Editing page: this chapter, and the page's read of it once the dialog goes. */
export type EditingRecordingCheck = { chapterIds: string[]; onClosed: () => void };

/**
 * The recording check the Editing page offers in its header, on every chapter that has audio: Check recordings with this chapter ticked, the same dialog every
 * page opens, on demand and never on its own. When the dialog goes the page reads the chapter again, so what the check found shows without a
 * reload. Undefined when the page has no chapter record to check. `open` is for the page's command, which the DAW's gate does not reach (`run`
 * is disabled with the same sentence by the command's own reason).
 */
export function useRecordingCheck({
  chapter,
  onClosed,
}: {
  chapter: ManuscriptChapter | undefined;
  onClosed: () => void;
}): (EditingRecordingCheck & { open: () => void }) | undefined {
  const id = chapter?.id;
  useChapterOnScreen(id);
  // A check can re-align a chapter; `useRibbonPeaks` hears it end and reads that waveform again.
  return useMemo(() => (id ? { chapterIds: [id], onClosed, open: () => openCheckRecordings([id], { onClosed }) } : undefined), [id, onClosed]);
}
