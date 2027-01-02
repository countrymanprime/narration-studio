import { useEffect, useRef, useState } from 'react';
import { useErrorToast } from '../../../hooks/useErrorToast';
import { ConnectionIndicator } from '../../connection/ConnectionIndicator';
import { useVoiceLayout } from '../../engine/voiceLayout';
import { Button } from '../../primitives/Button';
import { Dialog } from '../../primitives/Dialog';
import type { ChapterAudio } from './chapterSource';
import type { SaveInDaw } from './useSaveInDaw';
import { noAudioText } from './noAudioText';

/** Whether the chapter's missing audio is a link to make (the resolve dialog's to fix) rather than a recording to make. */
export const isLinkProblem = (audio: ChapterAudio, daw: string | null): boolean => daw !== null && (audio.kind === 'unlinked' || audio.kind === 'missing');

/** The chip's few words; the dialog has the sentence. */
function markLabel(audio: Exclude<ChapterAudio, { kind: 'ready' | 'reading' }>, daw: string | null): string {
  if (daw === null) return 'Not recorded';
  if (audio.kind === 'unreadable') return 'Audio not read';
  if (audio.kind === 'empty' && audio.unsaved === true) return 'Unsaved audio';
  return 'No audio';
}

/**
 * The header's mark for a chapter that has no audio to edit when the fix is a recording, not a link, and the dialog it opens: nothing is recorded
 * yet (the built-in recorder), the linked track is empty, or the tracks could not be read. A mark in the header, so nothing over the script comes and
 * goes. A chapter with no track to edit, or whose track is gone, is the chapter link dialog's (`useChapterLink`). `daw` is the DAW's own name, or
 * null for the built-in recorder. Nothing tells the page when the narrator records, so **Read again** asks. Tracks that could not be read are also
 * an error toast with no button, unless a toast already said so (`told`).
 */
export function NoAudioMark({
  audio,
  chapterName,
  daw,
  onReread,
  rereading = false,
  save,
  newer = false,
}: {
  audio: ChapterAudio;
  chapterName: string;
  daw: string | null;
  onReread: () => void;
  /** The read that **Read again** started has not come back yet: the button shows it. */
  rereading?: boolean;
  /** The **Save in <DAW> and read** button's state, for a DAW that can save from the app and a chapter whose track holds nothing yet; otherwise no button. A refusal and a save are toasts. */
  save?: SaveInDaw;
  /** The DAW holds audio for this chapter that the saved project does not (`useNewerTake`): the page shows the older take, and says so. */
  newer?: boolean;
}) {
  const layout = useVoiceLayout();
  const [open, setOpen] = useState(false);
  const failure = audio.kind === 'unreadable' && !audio.told ? audio.reason : '';
  // A report only: the app reads the tracks again by itself, and **Read again** is in the mark's dialog (#5046).
  const sayAgain = useErrorToast(failure);
  // A read that fails again in the same words changes nothing here, so it is said again.
  const wasRereading = useRef(rereading);
  useEffect(() => {
    if (wasRereading.current && !rereading) sayAgain();
    wasRereading.current = rereading;
  }, [rereading, sayAgain]);
  // A chapter whose tracks are still being read has said nothing about its audio: no mark until they have. A reason a toast already said is left to it.
  const shown = audio.kind === 'ready' || audio.kind === 'reading' || isLinkProblem(audio, daw) || (audio.kind === 'unreadable' && audio.told) ? null : audio;
  // What was open goes with its reason: a mark that comes back is closed.
  // The page shows the saved take while the DAW holds a later one (#3307): the same mark and dialog, said of audio that is there.
  const behind = newer && audio.kind === 'ready' && daw !== null;
  // What was open goes with its reason: a mark that comes back is closed.
  if (!shown && !behind && open) setOpen(false);
  if (!shown && !behind) return null;
  const text = shown ? noAudioText(shown, chapterName, daw, layout) : null;
  // For an unsaved recording the button is the next step, so the sentence telling the narrator to save steps aside for it. Any other empty
  // track keeps its how-to (record it, then save): a save may find nothing, and the narrator must still be told what to do.
  const offered = save !== undefined && (behind || shown?.kind === 'empty');
  const title = behind ? 'There is newer audio to save' : shown?.kind === 'unreadable' ? 'The audio could not be read' : 'No audio to edit';
  return (
    <>
      <ConnectionIndicator id="noaudio" label={shown ? markLabel(shown, daw) : 'Unsaved audio'} onOpen={() => setOpen(true)} />
      {open ? (
        <Dialog
          title={title}
          onClose={() => setOpen(false)}
          dismissOnOutsidePress
          // The mark goes once audio is read: the drawer's button is beside where it was.
          returnFocus={() => document.querySelector<HTMLElement>('#noaudio button') ?? document.getElementById('drawertoggle')}
          actionsAlign="end"
          actions={
            <>
              <Button variant="secondary" pending={rereading} onClick={onReread}>
                Read again
              </Button>
              {offered ? (
                <Button variant="primary" pending={save.saving} onClick={save.onSave}>
                  {`Save in ${daw} and read`}
                </Button>
              ) : null}
            </>
          }
        >
          <p className="mt-3 text-sm [overflow-wrap:anywhere]">
            {text ? (
              <>
                <b>{text.headline}</b>
                {offered && shown?.kind === 'empty' && shown.unsaved ? null : ` ${text.next}`}
              </>
            ) : (
              <>
                <b>{`${daw} has audio for this chapter that is not saved yet.`}</b> What you see and hear here is from the last save, so the newest take is not
                in it.
              </>
            )}
          </p>
        </Dialog>
      ) : null}
    </>
  );
}
