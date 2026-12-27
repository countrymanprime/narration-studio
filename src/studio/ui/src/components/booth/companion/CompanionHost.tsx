import { useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { headingName } from '../../../chapterHeading';
import { useApi } from '../../../api/ApiContext';
import { CommandScope } from '../../../input/router';
import type { GuideEntity, GuideType, ManuscriptNote } from '../../../types';
import type { BoothSource } from '../page/useBoothData';
import { CompanionShell } from '../CompanionShell';
import { ResumePrompt } from '../ResumePrompt';
import { recordedStart } from './companionResume';
import { useRecordedThrough } from './useRecordedThrough';
import { CreditsWarning } from '../page/CreditsWarning';
import { creditsFixAnchor } from '../../../creditsFix';
import { flagMarks, flagSaves, visibleFlags, withMarks } from '../readerFlags';
import { CREDITS_LABEL, readerMarks, type ReaderMark } from '../readerModel';
import { loadFlagVisibility } from '../readerPreferences';
import { useFollowCursor } from '../useFollowCursor';
import { useListeningMic } from '../listening/useListeningMic';
import { useTeleprompterSession } from '../useTeleprompterSession';

const NO_ENTITIES: GuideEntity[] = [];
const NO_NOTES: ManuscriptNote[] = [];
const NO_TYPES: GuideType[] = [];
const NO_MARKS = new Map<string, ReaderMark[]>();
const NO_DISMISSED: ReadonlySet<number> = new Set();

type Props = {
  source: BoothSource;
  projectName?: string;
  /** The Story Bible entries; the ones this chapter mentions are marked in the text. Chapter mode only. */
  entities?: GuideEntity[];
  /** The Story Bible's types, which colour the entries' marks. */
  types?: GuideType[];
  /** This chapter's notes. Chapter mode only. */
  notes?: ManuscriptNote[];
  /** "Full app" and the double Escape: the Booth on the same chapter or credits. */
  onFullApp: () => void;
  /** The credits' unresolved-token warning's "Fill them in Settings". */
  onFixCredits?: (anchor: 'narrator' | 'credits') => void;
};

/**
 * The Companion's own host (SNO-10a): the session, header and recording `CompanionShell` needs, composed from the same
 * hooks the old Booth's companion mode used, so the Companion no longer lives inside the Booth. The shell is
 * frozen as built (DQ-13). There is no F11 here: the narrow panel never goes fullscreen.
 *
 * Flags the session raised are kept as findings when it ends and when the Companion is left, as in the Booth.
 */
export function CompanionHost({ source, projectName, entities = NO_ENTITIES, types = NO_TYPES, notes = NO_NOTES, onFullApp, onFixCredits }: Props) {
  const api = useApi();
  const chapter = source.kind === 'chapter' ? source.chapter : undefined;
  const session = useTeleprompterSession({
    chapterId: chapter?.id ?? '',
    chapter,
    credits: source.kind === 'credits' ? { kind: source.credits, text: source.preview.text } : undefined,
  });
  // The Companion records in the DAW, so it listens on the DAW's own input as the Booth does (useListeningMic).
  useListeningMic({
    dawRecords: true,
    chapterId: source.chapter.id,
    chosen: session.chosenDevice,
    source: session.inputSource,
    settingsLoaded: session.settingsLoaded,
    devices: session.devices,
    listenOn: session.listenOn,
  });
  const follow = useFollowCursor({ active: session.active, cursor: session.cursor });
  const chapterTitle = source.kind === 'chapter' ? headingName(source.chapter) : CREDITS_LABEL[source.credits];
  const { paragraphs, rows } = session;
  const { flags } = session.session;

  const storyMarks = useMemo(() => (paragraphs ? readerMarks(paragraphs, entities, notes, types) : NO_MARKS), [paragraphs, entities, notes, types]);
  const visibility = useMemo(loadFlagVisibility, []);
  const shownFlags = useMemo(() => visibleFlags(flags, visibility, NO_DISMISSED), [flags, visibility]);
  const marks = useMemo(() => withMarks(storyMarks, flagMarks(rows, shownFlags)), [storyMarks, rows, shownFlags]);

  // Credits have no paragraphs to keep a finding against; the shell still shows their chapter.
  const chapterId = source.chapter.id;
  const keepId = chapter?.id;
  const latest = useRef({ rows, flags });
  useEffect(() => {
    latest.current = { rows, flags };
  });
  const keep = useCallback(() => {
    if (!keepId) return;
    const { saves } = flagSaves(latest.current.rows, latest.current.flags, NO_DISMISSED);
    if (saves.length > 0) void api.teleprompterSaveFlags(keepId, saves).catch(() => {});
  }, [api, keepId]);
  const wasActive = useRef(session.active);
  useEffect(() => {
    if (wasActive.current && !session.active) keep();
    wasActive.current = session.active;
  }, [session.active, keep]);
  const keepOnLeave = useRef(keep);
  useEffect(() => {
    keepOnLeave.current = keep;
  });
  useEffect(() => () => keepOnLeave.current(), []);

  const { recorded: recordedThrough, chapter: thisChapter, reading: readingRecorded } = useRecordedThrough(source.chapter.id, session.active);
  const recorded = useMemo(
    () => (chapter ? recordedStart({ chapter, paragraphs, spans: session.session.script?.spans, recorded: recordedThrough }) : null),
    [chapter, paragraphs, session.session.script, recordedThrough],
  );
  const header: ReactNode =
    source.kind === 'chapter' ? (
      <ResumePrompt
        chapterId={source.chapter.id}
        model={session.model}
        active={session.active}
        recorded={recorded}
        // No place is looked for until the text is read: a Retry of the text then keeps the card at its one line.
        recordedPending={readingRecorded || paragraphs === undefined}
        textUnread={session.textError !== undefined}
        onStartWord={(word) => session.setStartWord(word)}
      />
    ) : source.preview.unresolved.length > 0 ? (
      <CreditsWarning tokens={source.preview.unresolved} onFix={() => onFixCredits?.(creditsFixAnchor(source.preview.unresolved))} />
    ) : undefined;

  return (
    // Booth scope: `reading.toggle` (Space) resolves here ahead of `global`.
    <CommandScope kind="booth">
      <CompanionShell
        session={session}
        follow={follow}
        chapterTitle={chapterTitle}
        chapterId={chapterId}
        thisChapter={thisChapter}
        marks={marks}
        header={header}
        projectName={projectName}
        onFullApp={onFullApp}
      />
    </CommandScope>
  );
}
