import { usePrefetchPeaks } from './ribbon/useRibbonPeaks';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { isCreditsChapter, isNarrationChapter } from '../../chapterKinds';
import { headingName } from '../../chapterHeading';
import { chapterRecordedDetail } from '../../recordedThrough';
import { CommandScope } from '../../input/router';
import { useCommand } from '../../input/useCommand';
import { useUserKeymap } from '../../input/useUserKeymap';
import { useOnChapterListChange, useReadChapters } from '../../studio/useChapters';
import { unchanged } from '../../studio/unchanged';
import { folderKey } from '../../projectFolder';
import { ProjectChangedError } from '../../studio/store/createStudioStore';
import type { ManuscriptChapter } from '../../types';
import { ChapterStepper } from '../primitives/ChapterStepper';
import { PANEL_FRAME_CLASS } from '../primitives/panelStyles';
import { Panel } from '../primitives/Panel';
import { LoadErrorPanel } from '../layout/LoadError';
import { NeedManuscript } from '../layout/NeedManuscript';
import type { DrawerTab } from './drawer/drawerTabs';
import { STRIP_MIN_WIDTH } from './drawer/drawerTabs';
import { useWindowWidth } from './drawer/useDrawer';
import { EditingPageProvider } from './script/EditingPageState';
import { loadEditingCursor, saveEditingCursor } from './script/editingPlace';
import { Skeleton } from '../primitives/Skeleton';
import { EditingBody, type DeepLink, type PanelsState } from './page/EditingBody';
import { EditingHeader } from './page/EditingHeader';
import { EditingBodySkeleton } from './page/EditingSkeleton';
import { useChapterSource } from './page/useChapterSource';
import { useDawStatus } from '../connection/useDawStatus';
import { useDawConnection } from '../connection/useDawConnection';
import { DAW_CONNECT_GRACE_MS } from '../connection/useDawConnecting';
import { useOwnStepAddress } from './ownStep';
import { useKeptBar } from './page/useKeptBar';
import { useEditingChapterCommands } from './page/useEditingPageCommands';
import type { DawRead } from '../../playback/providers';
import { apiErrorDetails, apiErrorMessage } from '../../api/errorMessage';
import { useDawGoesToChapter } from '../../hooks/useDawGoesToChapter';
import { loadSharedChapter, saveSharedChapter } from '../../sharedChapter';
import { useDawPullBack } from '../../hooks/useDawPullBack';

/** At or below this window width the legend is short and the drawer lies over the text (the mock's `layout.medium`). */
const COMPACT_MAX_WIDTH = 1280;

export interface EditingPageProps {
  /** False until a manuscript is imported: the page asks for one and draws nothing else. */
  hasManuscript: boolean;
  /** The chapter to open (the old `?chapter=`); the first narration chapter when absent. */
  chapterId?: string;
  /** A passage to open at, with its takes open under its line. */
  passageId?: string;
  /** A finding to open at (the old `?finding=`): the flagged word it names is selected. */
  findingId?: string;
  /** Seconds into the chapter to open at (the old `?t=`): the word heard then, with the playhead there. */
  t?: number;
  /** A drawer tab to open at (the editing check's "Clean up in Editing"); the drawer starts closed when absent. */
  drawer?: DrawerTab;
  /** Told when the narrator steps or picks a chapter, so the route can keep its address. */
  onChapter?: (id: string) => void;
  /** Opens the import flow, from the need-a-manuscript state. */
  onImport?: () => void;
  /** Opens a character's Story Bible entry (the voice-sample dots' "Open in Story Bible"). Absent: no link is drawn. */
  onOpenStoryBible?: (entityId: string) => void;
  /** How long after the app opens an unconnected DAW is waited for before its dialog opens by itself (tests pass 0). */
  dawConnectGraceMs?: number;
  /** The open project, whose last chapter the page opens on when none is asked for (kept in browser storage, so it survives a restart). */
  projectFolder?: string;
}

/** The strip and the drawer: page state that a chapter change keeps. */
function usePanels(initial?: DrawerTab): PanelsState {
  const [strip, setStrip] = useState(false);
  const [open, setOpen] = useState(initial !== undefined);
  const [want, setWant] = useState<DrawerTab>(initial ?? 'cleanup');
  const toggleStrip = useCallback(() => setStrip((s) => !s), []);
  const openTab = useCallback((tab: DrawerTab) => {
    setWant(tab);
    setOpen(true);
  }, []);
  const toggle = useCallback(() => setOpen((o) => !o), []);
  const close = useCallback(() => setOpen(false), []);
  // A link followed while the page is up opens its tab too: the page is not drawn anew for it.
  useEffect(() => {
    if (initial) openTab(initial);
  }, [initial, openTab]);
  return useMemo(
    () => ({ strip: { open: strip, toggle: toggleStrip }, drawer: { open, want, setWant, openTab, toggle, close } }),
    [strip, toggleStrip, open, want, openTab, toggle, close],
  );
}

// The page's card, in every state: the panel's own frame at the height of the page.
function EditorCard({ children }: { children: ReactNode }) {
  return <div className={`flex h-full min-h-0 flex-col ${PANEL_FRAME_CLASS}`}>{children}</div>;
}

/**
 * The Editing page (the research mock's `pages/Editing.tsx`): the chapter's script is the editor. The header with the chapter step, the
 * legend and the strip and drawer buttons; the DAW-off mark, which opens the connect dialog; the script with takes, cards and the ribbon under its lines; the strip, the
 * bar, the key hints and the drawer. Routed at `/editing/:chapterId` (App.tsx), where it replaced Proof's chapter workspace (SN-E9).
 */
export function EditingPage(props: EditingPageProps) {
  if (!props.hasManuscript) return <NeedManuscript title="Editing" onImport={props.onImport} />;
  return <EditingLoaded {...props} />;
}

function EditingLoaded({
  chapterId: asked,
  passageId,
  findingId,
  t,
  drawer,
  onChapter,
  onOpenStoryBible,
  dawConnectGraceMs = DAW_CONNECT_GRACE_MS,
  projectFolder = '',
}: EditingPageProps) {
  const readChapters = useReadChapters(projectFolder);
  const keymap = useUserKeymap();
  const daw = useDawStatus();
  // The DAW dialog is `useDawConnection`'s, with the toast that says the state; the page is told when it is up, so the chapter-link dialog waits for it.
  const [dawDialogOpen, setDawDialogOpen] = useState(false);
  const panels = usePanels(drawer);
  const width = useWindowWidth();
  const [read, setChapters] = useState<ManuscriptChapter[] | null>(null);
  // The project the chapters in `read` were read for; the page draws them only under that folder, so a project switch shows the skeleton, never the old project's chapter.
  const [chaptersOf, setChaptersOf] = useState('');
  const folderId = folderKey(projectFolder);
  const chapters = chaptersOf === folderId ? read : null;
  const [error, setError] = useState<string | null>(null);
  const [errorDetails, setErrorDetails] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [chosen, setChosen] = useState<string | undefined>(asked);
  // The chapter the narrator's last step or choice opened, where the chapter dialog is left to its mark (#4643). Kept apart from `moved`, which a step
  // from a link clears as it drops the link's parameters.
  const [steppedTo, setSteppedTo] = useState<string>();
  const ownStep = useOwnStepAddress();
  // Any other address starts from the address again. The page's own step coming back does not: it may be older than the last key press (#4704).
  useEffect(() => {
    if (ownStep) return;
    setChosen(asked);
    setSteppedTo((id) => (id === asked ? id : undefined));
    // Only a new address counts: `ownStep` is read as it is when one arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked]);
  // A chapter chosen in one project is not the choice in another, however the address got there.
  useEffect(() => {
    setChosen(asked);
    setSteppedTo(undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folderId]);
  // Once the narrator moves to another chapter the link has been used: coming back does not open it again. A new link applies afresh.
  const [moved, setMoved] = useState(false);
  useEffect(() => setMoved(false), [passageId, findingId, t]);

  useEffect(() => {
    let live = true;
    // The first read of the page serves the store's list; a Retry reads it now. The list is for this folder or the read fails (the store knows the project).
    readChapters(attempt > 0).then(
      (all) => {
        if (!live) return;
        setChapters(all.filter(isNarrationChapter));
        setChaptersOf(folderId);
        setError(null);
        setErrorDetails(undefined);
      },
      (e: unknown) => {
        // A read that heard the project was another one: the page is about to be drawn for it (its folder prop follows the bootstrap), so it says nothing.
        if (!live || e instanceof ProjectChangedError) return;
        setError(apiErrorMessage(e));
        setErrorDetails(apiErrorDetails(e));
      },
    );
    return () => {
      live = false;
    };
  }, [readChapters, attempt, folderId]);
  // The chapter menu's notes follow the shared list: how far a chapter is recorded changes while the page sits open (#3848).
  useOnChapterListChange(() => {
    if (chaptersOf !== folderId) return;
    // Only the recorded figures: which chapters there are stays as this page read them, so the one on screen is never swapped under the narrator.
    void readChapters().then(
      (all) =>
        setChapters((held) => {
          if (!held) return held;
          const now = new Map(all.map((c) => [c.id, c]));
          return unchanged(
            held,
            held.map((c) => {
              const read = now.get(c.id);
              return read ? { ...c, recordedSeconds: read.recordedSeconds, recordedThrough: read.recordedThrough } : c;
            }),
          );
        }),
      () => undefined,
    );
  });
  // Retry: forgets the error first, so the skeleton shows with no stale sentence under it, then reads the chapters again.
  const retry = useCallback(() => {
    setError(null);
    setErrorDetails(undefined);
    setAttempt((n) => n + 1);
  }, []);

  // Each chapter's note is how far it is recorded, the value the Booth resumes at (`chapterRecordedDetail`).
  const list = useMemo(
    () =>
      (chapters ?? []).map((c) => {
        const detail = chapterRecordedDetail(c);
        return { id: c.id, name: headingName(c), ...(detail ? { detail } : {}) };
      }),
    [chapters],
  );
  // The first chapter with text, where the page opens when none is asked for and none is remembered; the credits (first in the list) are one step away.
  const first = list.find((c) => !chapters?.find((item) => item.id === c.id && isCreditsChapter(item))) ?? list[0];
  // With no chapter in the address, the chapter the narrator was last on in this project comes first, so the DAW is taken back to it after a restart
  // (#3428, A12); a chapter the book no longer has opens the first one. An address always wins, and a bad one opens the first chapter.
  // Read again when the address changes: the page stays drawn from `/editing/:chapterId` to `/editing`, where the last chapter is the one it was just on.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const remembered = useMemo(() => loadSharedChapter(projectFolder), [projectFolder, asked]);
  const landing = (asked === undefined ? list.find((c) => c.id === remembered) : undefined) ?? first;
  const chapter = list.find((c) => c.id === chosen) ?? landing;
  // The other chapters' waveforms are read in the background, the nearest first, so a step or a jump is drawn at once.
  usePrefetchPeaks(
    list.map((c) => c.id),
    chapter?.id,
  );
  const choose = useCallback(
    (id: string) => {
      // The narrator's own pick or step: the one place Editing makes a chapter the project's last (opening on the kept chapter, a link's address and a fallback are not written here;
      // a link's click writes where the app carries it out). Picking the chapter already shown is a choice too.
      if (projectFolder && id) saveSharedChapter(projectFolder, id);
      setChosen(id);
      setMoved(true);
      setSteppedTo(id);
      onChapter?.(id);
    },
    [onChapter, projectFolder],
  );
  const step = useCallback(
    (d: 1 | -1) => {
      const at = list.findIndex((c) => c.id === chapter?.id);
      const next = list[at + d];
      if (next) choose(next.id);
    },
    [list, chapter, choose],
  );

  useEditingChapterCommands(list, chapter?.id, choose);
  // Bound here for as long as the stepper is drawn, not by the script: a chapter still being read, or that could not be read, has arrows too (#4704).
  useCommand('editing.chapter.next', () => step(1), chapter !== undefined && !error);
  useCommand('editing.chapter.prev', () => step(-1), chapter !== undefined && !error);
  const { kept, slot: stepper } = useKeptBar(
    chapter && !error ? (
      <ChapterStepper
        chapters={list}
        value={chapter.id}
        stepKeys={[keymap['editing.chapter.prev'] ?? [], keymap['editing.chapter.next'] ?? []]}
        onChange={choose}
        onStep={step}
      />
    ) : null,
  );
  const connection = useDawConnection({
    graceMs: dawConnectGraceMs,
    onDialogOpen: setDawDialogOpen,
    stillWorks: (name) => `You can look at takes, findings and effects. Changes wait until ${name} is running.`,
  });
  // A deep link applies to the chapter it was given for, until the narrator moves on.
  const link: DeepLink = !moved && chapter && chapter.id === (asked ?? landing?.id) ? { passageId, findingId, t } : {};

  return (
    <CommandScope kind="page">
      {connection.dialog}
      {kept}
      <section aria-label="Script editor" className="flex h-full min-h-0 flex-col">
        <div className="flex h-full min-h-0 flex-col">
          {error ? (
            // The same card and header as every other state, so the title does not move when the read fails (XED-30, R3ED-11).
            <div className="min-h-0 flex-1 pb-3">
              <EditorCard>
                <EditingHeader
                  stepper={null}
                  legend={null}
                  strip={panels.strip}
                  stripFits={width >= STRIP_MIN_WIDTH}
                  drawerOpen={panels.drawer.open}
                  onDrawer={panels.drawer.toggle}
                />
                <div className="px-4">
                  <LoadErrorPanel message={error} details={errorDetails} retry={retry} />
                </div>
              </EditorCard>
            </div>
          ) : chapter ? (
            <EditingChapter
              key={chapter.id}
              projectFolder={projectFolder}
              chapterId={chapter.id}
              chapterName={chapter.name}
              link={link}
              stepped={steppedTo === chapter.id}
              stepper={stepper}
              dawDialogOpen={dawDialogOpen}
              panels={panels}
              caps={daw.caps}
              dawRead={{ failed: daw.readFailed, retry: daw.retry }}
              keymap={keymap}
              width={width}
              step={step}
              checkChapter={chapters?.find((c) => c.id === chapter.id)}
              onOpenStoryBible={onOpenStoryBible}
            />
          ) : chapters ? (
            <Panel title="This manuscript has no chapters to edit">
              <p className="text-sm text-[var(--text-muted)]">Import a manuscript with at least one narration chapter first.</p>
            </Panel>
          ) : (
            // Still reading the chapters: the page's own header stays, the script is blocks.
            <div className="min-h-0 flex-1 pb-3">
              <EditorCard>
                <EditingHeader
                  stepper={<Skeleton className="h-8 w-56 max-w-full" />}
                  legend={null}
                  strip={panels.strip}
                  stripFits={width >= STRIP_MIN_WIDTH}
                  drawerOpen={panels.drawer.open}
                  onDrawer={panels.drawer.toggle}
                />
                <EditingBodySkeleton label="Loading the editor" status="Reading the chapters…" />
              </EditorCard>
            </div>
          )}
        </div>
      </section>
    </CommandScope>
  );
}

type ChapterProps = {
  projectFolder: string;
  chapterId: string;
  chapterName: string;
  link: DeepLink;
  /** The narrator stepped or chose a chapter on this page, so the chapter dialog does not open by itself (#4643). */
  stepped: boolean;
  stepper: ReactNode;
  /** The DAW dialog is up: the chapter dialog waits for it. */
  dawDialogOpen: boolean;
  panels: PanelsState;
  caps: ReturnType<typeof useDawStatus>['caps'];
  /** Whether the page's last read of the DAW failed, and the read again. */
  dawRead?: DawRead;
  keymap: ReturnType<typeof useUserKeymap>;
  width: number;
  step: (d: 1 | -1) => void;
  checkChapter?: ManuscriptChapter;
  onOpenStoryBible?: (entityId: string) => void;
};

/** One chapter on the page. Keyed by it, so a chapter change starts with no cursor, selection, card or playhead. */
function EditingChapter({
  projectFolder,
  chapterId,
  chapterName: name,
  link,
  stepped,
  stepper,
  dawDialogOpen,
  panels,
  caps,
  dawRead,
  keymap,
  width,
  step,
  checkChapter,
  onOpenStoryBible,
}: ChapterProps) {
  // The DAW goes to this chapter's tracks too (Booth.follow_chapter_in_daw), once per chapter: the component is keyed by it.
  useDawGoesToChapter(chapterId);
  useDawPullBack(chapterId);
  const { source, setCuts, setEffects, reloadAccepted, reread, retry } = useChapterSource(chapterId, name);
  const stripFits = width >= STRIP_MIN_WIDTH;
  // A link that asks for a place of its own wins over where the narrator left this chapter.
  const [linked] = useState(() => link.passageId !== undefined || link.findingId !== undefined || link.t !== undefined);
  // A page that opens where a link asked (a passage, a finding, a time) opens on the words and the playhead as they will stay, which the chapter's audio and its items decide:
  // it waits for them as before. A page opened on its own paints the text at once and learns the audio after.
  const opensAt = link.passageId !== undefined || link.findingId !== undefined || link.t !== undefined;
  const holding = opensAt && source.status === 'ready' && (source.read.audio.kind === 'reading' || source.read.itemsRead.kind === 'reading');
  if (source.status !== 'ready' || holding) {
    return (
      <div className="min-h-0 flex-1 pb-3">
        <EditorCard>
          <EditingHeader
            stepper={stepper}
            legend={null}
            strip={panels.strip}
            stripFits={stripFits}
            drawerOpen={panels.drawer.open}
            onDrawer={panels.drawer.toggle}
          />
          {source.status === 'error' ? (
            <div className="px-4">
              <LoadErrorPanel message={source.message} details={source.details} retry={retry} />
            </div>
          ) : (
            <EditingBodySkeleton label="Loading the chapter" status="Reading the chapter…" />
          )}
        </EditorCard>
      </div>
    );
  }
  return (
    <EditingPageProvider
      doc={source.doc}
      cursorAt={linked ? undefined : () => loadEditingCursor(projectFolder, chapterId)}
      onCursor={(key) => saveEditingCursor(projectFolder, chapterId, key)}
    >
      <EditingBody
        chapterId={chapterId}
        chapterName={name}
        read={source.read}
        reason={source.reason}
        locator={source.locator}
        playlist={source.playlist}
        total={source.total}
        onCuts={setCuts}
        onEffects={setEffects}
        onAccepted={reloadAccepted}
        onReread={reread}
        checkChapter={checkChapter}
        onOpenStoryBible={onOpenStoryBible}
        caps={caps}
        dawRead={dawRead}
        keymap={keymap}
        stripFits={stripFits}
        compact={width > 0 && width <= COMPACT_MAX_WIDTH}
        panels={panels}
        chapterStep={step}
        link={link}
        stepped={stepped}
        stepper={stepper}
        dawDialogOpen={dawDialogOpen}
      />
    </EditingPageProvider>
  );
}
