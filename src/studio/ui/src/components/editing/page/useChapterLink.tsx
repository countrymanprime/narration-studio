import { useState, type ReactNode } from 'react';
import { ChapterLinkDialog } from '../../connection/ChapterLinkDialog';
import { linkStateLabel } from '../../chapterTracks/chapterLink';
import { destinationFor } from '../../engine/destination';
import { useVoiceLayout } from '../../engine/voiceLayout';
import { ConnectionIndicator } from '../../connection/ConnectionIndicator';
import { useOpenOnce } from '../../connection/useOpenOnce';
import type { ChapterAudio } from './chapterSource';
import { isLinkProblem } from './NoAudioBanner';
import { noAudioText } from './noAudioText';
import { dialogChapterName } from '../../chapterTracks/useChapterLinkActions';

/** The narrator's own place: a control, a menu item or the script anywhere on the page (a menu is drawn outside `main`) holds the keyboard. Nothing focused, or the navigation they arrived by, holds none. */
function narratorIsOnAControl(): boolean {
  const on = document.activeElement;
  return (
    on instanceof HTMLElement &&
    on !== document.body &&
    on.closest('nav, aside, [data-nav-rail]') === null &&
    on.matches('button, a[href], input, select, textarea, [role="textbox"], [role^="menuitem"], [role="menu"], [contenteditable="true"]')
  );
}

/**
 * The chapter-not-linked mark and dialog for the Editing page. The indicator replaces the banner; the dialog opens by itself once for the chapter
 * (`useOpenOnce`, held while the DAW dialog is up so two never stack, and not at all when the narrator is already on a control (in the page or in a menu over it) by the time the problem is known: the page
 * paints from the copy of the last run before the links are read (#4303), and a modal that came then would take the keyboard from them; the mark opens it) and links the chosen track in place, after which the page reads the chapter again.
 */
export function useChapterLink({
  audio,
  chapterId,
  chapterName,
  daw,
  hold,
  onReread,
}: {
  audio: ChapterAudio;
  chapterId: string;
  chapterName: string;
  daw: string | null;
  hold: boolean;
  onReread: () => void;
}): { indicator: ReactNode; dialog: ReactNode } {
  const layout = useVoiceLayout();
  const problem = isLinkProblem(audio, daw);
  const key = problem ? `chapter-unlinked:${chapterId}:${audio.kind}` : null;
  // Decided once, the render the problem first stands: a narrator who is on a control then keeps it, and the dialog is left to the mark for this problem.
  const [seen, setSeen] = useState<string | null>(null);
  const [yielded, setYielded] = useState<string | null>(null);
  if (key !== seen) {
    setSeen(key);
    if (key !== null && narratorIsOnAControl()) setYielded(key);
  }
  const state = useOpenOnce(key, hold || (key !== null && yielded === key));
  if (!problem || daw === null || audio.kind === 'ready' || audio.kind === 'empty') return { indicator: null, dialog: null };
  const text = noAudioText(audio, dialogChapterName(chapterName), daw, layout);
  return {
    indicator: (
      <ConnectionIndicator
        id="noaudio"
        label={audio.kind === 'missing' ? linkStateLabel('missing', destinationFor(layout).folders) : destinationFor(layout).notLinkedChip}
        onOpen={state.reopen}
      />
    ),
    dialog: state.open ? (
      <ChapterLinkDialog
        chapterId={chapterId}
        chapterName={chapterName}
        // The title says which problem it is; the description says what it costs, not the same sentence again.
        sentence={
          audio.kind === 'missing'
            ? `Linking a ${destinationFor(layout).noun} replaces the old link. There is no audio to edit meanwhile. ${text.next}`
            : `There is no audio to edit yet. ${text.next}`
        }
        dawName={daw}
        missing={audio.kind === 'missing'}
        onLinked={onReread}
        onCheckedAgain={onReread}
        returnFocus={() => document.querySelector<HTMLElement>('#noaudio button')}
        onClose={state.close}
      />
    ) : null,
  };
}
