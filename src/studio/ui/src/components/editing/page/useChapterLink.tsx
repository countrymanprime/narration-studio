import { useState, type ReactNode } from 'react';
import { useChapterTrackState } from '../../chapterTracks/ChapterTrackState';
import { ChapterLinkDialog } from '../../connection/ChapterLinkDialog';
import { linkStateLabel } from '../../chapterTracks/chapterLink';
import { destinationFor } from '../../engine/destination';
import { useVoiceLayout } from '../../engine/voiceLayout';
import { ConnectionIndicator } from '../../connection/ConnectionIndicator';
import { useOpenOnce } from '../../connection/useOpenOnce';
import { useLayerOpen } from '../../connection/useLayerOpen';
import { keyLayerPresent } from '../../../input/targets';
import type { ChapterAudio } from './chapterSource';
import { isLinkProblem } from './NoAudioBanner';
import { noAudioText } from './noAudioText';
import { dialogChapterName } from '../../chapterTracks/useChapterLinkActions';

/** Buttons, links, fields, menus and the widgets drawn as them (a role, a `summary`, a `tabindex` in a popover). */
const CONTROLS =
  'button, a[href], input, select, textarea, summary, [role="textbox"], [role="button"], [role="option"], [role="combobox"], [role^="menuitem"], [role="menu"], [contenteditable="true"], [tabindex]:not([tabindex^="-"])';

/** The narrator's own place: a control, a menu item or the script anywhere on the page (a menu may be drawn in `main` or outside it) holds the keyboard. Nothing focused, or the navigation rail they arrived by, holds none; a `nav` inside the page (a breadcrumb) is a control like any other. */
function narratorIsOnAControl(): boolean {
  const on = document.activeElement;
  if (!(on instanceof HTMLElement) || on === document.body || on.closest('aside, [data-nav-rail]') !== null) return false;
  const nav = on.closest('nav');
  if (nav !== null && nav.closest('main') === null) return false;
  return on.matches(CONTROLS);
}

/**
 * The chapter-not-linked mark and dialog for the Editing page. The indicator replaces the banner; the dialog opens by itself once for the chapter
 * (`useOpenOnce`, held while the DAW dialog is up so two never stack and while the links are only the last run's copy, not at all after a step or a choice of chapter (#4643), and not when the narrator is already on a control (in the page or in a menu over it) by the time the problem is known: the page
 * paints from the copy of the last run before the links are read (#4303), and a modal that came then would take the keyboard from them; the mark opens it) and links the chosen track in place, after which the page reads the chapter again.
 */
export function useChapterLink({
  audio,
  chapterId,
  chapterName,
  daw,
  hold,
  stepped = false,
  onReread,
}: {
  audio: ChapterAudio;
  chapterId: string;
  chapterName: string;
  daw: string | null;
  hold: boolean;
  /** The narrator got here by stepping or choosing a chapter: they are going through chapters, so only the mark opens the dialog (#4643). */
  stepped?: boolean;
  onReread: () => void;
}): { indicator: ReactNode; dialog: ReactNode } {
  const layout = useVoiceLayout();
  const problem = isLinkProblem(audio, daw);
  const key = problem ? `chapter-unlinked:${chapterId}:${audio.kind}` : null;
  // The links count only once a read has answered them: a page painted from the copy of the last run (#4303) can say "not linked" for a chapter the host has linked since,
  // and a dialog that came then would be gone with the answer, with its buttons live meanwhile. The mark still opens it.
  const { fromCopy, confirmedAt } = useChapterTrackState();
  const [decision, setDecision] = useState<{ key: string; yielded: boolean } | null>(null);
  // A popup the narrator has open holds the decision too (#4325), so where they are is judged once it has closed.
  const undecided = key !== null && decision?.key !== key;
  // Followed until the popup has gone and given the focus back; read as well, for one drawn in this same pass.
  const layered = useLayerOpen(undecided);
  const waiting = hold || (fromCopy && confirmedAt === null) || (undecided && (layered || keyLayerPresent()));
  // Decided once, the first render the dialog could open (nothing holds it): a narrator who is on a control then keeps it, and the dialog is left to the mark for this problem.
  // A hold that ends later (the DAW dialog closed, the read answered) is when it is decided, not before.
  if (key === null) {
    if (decision !== null) setDecision(null);
  } else if (!waiting && decision?.key !== key) {
    setDecision({ key, yielded: stepped || narratorIsOnAControl() });
  }
  const state = useOpenOnce(key, waiting || (key !== null && decision?.key === key && decision.yielded));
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
