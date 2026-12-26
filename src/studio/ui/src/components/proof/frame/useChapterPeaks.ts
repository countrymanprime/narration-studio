import type { WorkspacePeaksResult } from '../../../api/contracts/workspace';
import { useRibbonPeaks } from '../../editing/ribbon/useRibbonPeaks';

/**
 * The chapter's peaks, from the one read Proof and Editing share (its cache, and its retry while the host still reads a recording), or undefined while
 * they load (or when the call fails: the waveform then draws flat lines).
 */
export function useChapterPeaks(chapterId: string | undefined): WorkspacePeaksResult | undefined {
  const state = useRibbonPeaks(chapterId);
  // For one draw after a step the state still holds the chapter just left.
  return state.status === 'ready' && state.result.chapterId === chapterId ? state.result : undefined;
}
