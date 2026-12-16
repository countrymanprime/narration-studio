import { useRef } from 'react';
import { linkFailureSentence } from '../chapterTracks/linkFailure';
import { EnginePanelLink } from '../engine/EnginePanelContext';
import { chapterName } from '../../chapterName';
import type { ManuscriptChapter } from '../../api/contracts/manuscript';
import { usePendingAction } from '../../hooks/usePendingAction';
import { READING_TRACKS } from '../engine/destination';
import { useChapterTrackState, useChapterTrackProject } from '../chapterTracks/ChapterTrackState';
import { useChapterLinkActions } from '../chapterTracks/useChapterLinkActions';
import { useChapterNameOf } from '../chapterTracks/useChapterNameOf';
import { isSameProject } from '../../projectFolder';
import { ToolResult } from '../engine/ToolResult';
import { MappingConfirm } from './MappingConfirm';

/**
 * The chapter-track link, confirmed right where a check refused for want of one (the recording check's result and the Editing check): the same
 * prompt the audio engine panel lists, over the app's one chapter-track state. The tracks and the links it offers are that state's, so a link made
 * here shows in the Engine panel, the Booth and the Production board at once, and one made there shows here (#3413).
 * `notify` says who lost the track when the chosen one was held by another chapter.
 */
export function ChapterTrackLinkFix({
  chapter,
  notify,
  onLinked,
  onNavigate,
}: {
  chapter: ManuscriptChapter;
  /** Says something: the takeover sentence, or (`'error'`) that the link could not be made. */
  notify: (text: string, tone?: 'error') => void;
  onLinked: () => void | Promise<void>;
  onNavigate?: () => void;
}) {
  const actions = useChapterLinkActions();
  const nameOf = useChapterNameOf();
  // The picker lists names and nesting: the outline paints it, from the copy of an earlier run while REAPER's items are not read.
  const state = useChapterTrackState({ enabled: true, items: false });
  // The project this prompt opened for: if it is closed or another is opened under it, its chapter is not in what is read now.
  const projectNow = useChapterTrackProject();
  const openedFor = useRef(projectNow);
  const projectGone = projectNow === null || openedFor.current === null || !isSameProject(projectNow, openedFor.current);
  const confirming = usePendingAction();
  // The project was closed under this dialog: there is nothing left to read, so it says so rather than reading for good.
  if (projectGone) return <p role="status">This project is no longer open, so its tracks cannot be read. Close this and open the project again.</p>;
  const listError = state.outline ? '' : state.live.error;
  if (listError)
    return (
      <ToolResult tone="danger" message={`The REAPER tracks could not be listed: ${listError}`}>
        <EnginePanelLink onOpen={onNavigate} />
      </ToolResult>
    );
  // Both the tracks and the links have answered (a read of this run or the copy of an earlier one) before the prompt shows, so the "linked to" notes are there
  // from the first draw. A links read that failed (the state is stale) leaves the notes off rather than leaving the prompt reading for good. The links are what this
  // prompt needs, not their detail, which another screen may be waiting on (`linksPending` waits for it): the copy's links are enough.
  if (!state.outline || (state.linksReadAt === null && !state.stale)) return <p role="status">{READING_TRACKS}</p>;
  return (
    <MappingConfirm
      chapterTitle={chapterName(chapter, 'short')}
      tracks={state.outline.tracks}
      links={state.mappings}
      chapterId={chapter.id}
      nameOf={nameOf}
      busy={confirming.isBusy}
      onConfirm={(trackGuid) =>
        void confirming.run('confirm', async () => {
          let written = false;
          try {
            // The replacing binding: a track another chapter holds moves to this one, and the chapter that lost it is named (#3365).
            const { result, linkedNotice } = await actions.set(chapter.id, trackGuid, nameOf);
            written = true;
            notify(linkedNotice);
            state.applyMappings(result.mappings);
            await onLinked();
          } catch (reason) {
            // A toast, the picker stays: the narrator can choose again once the cause is gone.
            notify(linkFailureSentence(written ? 'unread' : 'set', reason), 'error');
          }
        })
      }
      onClear={() => {}}
    />
  );
}
