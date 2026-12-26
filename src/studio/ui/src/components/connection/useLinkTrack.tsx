import { useState, type ReactNode } from 'react';
import { useDawCapabilities } from '../../hooks/useDawCapabilities';
import { destinationFor } from '../engine/destination';
import { useVoiceLayout } from '../engine/voiceLayout';
import { Button } from '../primitives/Button';
import { ChapterLinkDialog } from './ChapterLinkDialog';

/** Why the chapter cannot be measured, as its link goes: none, several tracks, or a track the project no longer has. */
export type LinkProblemState = 'unlinked' | 'several' | 'missing';

/**
 * "Link track" where a page says a chapter is not linked, without leaving it (#2828): the button and the app's one link dialog (`ChapterLinkDialog`).
 * The dialog is drawn apart from the button, so it outlives the sentence that offered it once the link is made. It never opens by itself.
 */
export function useLinkTrack(chapterId: string, chapterName: string, state: LinkProblemState): { button: ReactNode; dialog: ReactNode } {
  const [open, setOpen] = useState(false);
  const dest = destinationFor(useVoiceLayout());
  const { caps } = useDawCapabilities();
  const create = caps?.capabilities.track_create;
  const sentence =
    state === 'missing'
      ? `Linking a ${dest.noun} replaces the old link.`
      : state === 'several'
        ? `Linking one ${dest.noun} replaces the others.`
        : `Its recording can be found once it has a ${dest.noun}.`;
  return {
    button: (
      <Button variant="link" className="font-semibold" onClick={() => setOpen(true)}>
        {dest.linkButton}
      </Button>
    ),
    dialog: open ? (
      <ChapterLinkDialog
        chapterId={chapterId}
        chapterName={chapterName}
        sentence={sentence}
        dawName="REAPER"
        missing={state === 'missing'}
        several={state === 'several'}
        create={create ? { available: create.available, message: create.message } : undefined}
        onLinked={() => setOpen(false)}
        // The button goes once the link is made: the page takes the keyboard then.
        returnFocus={() => document.querySelector<HTMLElement>('main')}
        onClose={() => setOpen(false)}
      />
    ) : null,
  };
}
