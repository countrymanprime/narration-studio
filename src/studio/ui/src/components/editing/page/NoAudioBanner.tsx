import { Button } from '../../primitives/Button';
import { useVoiceLayout } from '../../engine/voiceLayout';
import type { ChapterAudio } from './chapterSource';
import type { SaveInDaw } from './useSaveInDaw';
import { noAudioText } from './noAudioText';

/** Whether the chapter's missing audio is a link to make (the resolve dialog's to fix) rather than a recording to make. */
export const isLinkProblem = (audio: ChapterAudio, daw: string | null): boolean => daw !== null && (audio.kind === 'unlinked' || audio.kind === 'missing');

/**
 * The banner over the script when the chapter has no audio to edit and the fix is a recording, not a link: nothing is recorded yet (the built-in
 * recorder), or the linked track is empty. A chapter with no track to edit, or whose track is gone, is the chapter link dialog's. The script
 * still reads, without what was heard. `daw` is the DAW's own name, or null for the built-in recorder. Nothing tells the page when the narrator
 * records, so **Read again** asks.
 */
export function NoAudioBanner({
  audio,
  chapterName,
  daw,
  onReread,
  rereading = false,
  save,
}: {
  audio: ChapterAudio;
  chapterName: string;
  daw: string | null;
  onReread: () => void;
  /** The read that **Read again** started has not come back yet: the button shows it. */
  rereading?: boolean;
  /** The **Save in <DAW> and read** button's state, for a DAW that can save from the app and a chapter whose track holds nothing yet; otherwise no button. A refusal and a save are toasts. */
  save?: SaveInDaw;
}) {
  const layout = useVoiceLayout();
  // A chapter whose tracks are still being read has said nothing about its audio: no note until they have.
  // A reason a toast already said is not said again above the script, which would push the title down.
  if (audio.kind === 'unreadable' && audio.told) return null;
  if (audio.kind === 'ready' || audio.kind === 'reading' || isLinkProblem(audio, daw)) return null;
  const text = noAudioText(audio, chapterName, daw, layout);
  // For an unsaved recording the button is the next step, so the note's sentence telling the narrator to save steps aside for it. Any other empty
  // track keeps its how-to (record it, then save): a save may find nothing, and the narrator must still be told what to do.
  const offered = save !== undefined && audio.kind === 'empty';
  return (
    <div
      id="noaudio"
      role="status"
      className="mx-4 mb-2 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[var(--radius-card)] border border-[var(--review)] bg-[var(--review-soft)] px-4 py-2.5 text-[0.875rem]"
    >
      <span className="min-w-0 flex-[1_1_18rem] [overflow-wrap:anywhere]">
        <b>{text.headline}</b>
        {offered && audio.kind === 'empty' && audio.unsaved ? null : ` ${text.next}`}
      </span>
      {offered ? (
        <Button variant="primary" size="sm" pending={save.saving} onClick={save.onSave}>
          {`Save in ${daw} and read`}
        </Button>
      ) : null}
      <Button variant="secondary" size="sm" pending={rereading} onClick={onReread}>
        Read again
      </Button>
    </div>
  );
}
