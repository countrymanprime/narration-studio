import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePageAreaHeight } from '../../hooks/usePageAreaHeight';
import { SavedProjectChip } from '../chapterTracks/SavedProjectChip';
import type { PickupItem, PickupList } from '../../api/contracts/pickups';
import type { Measured } from '../../api/schemas/base';
import { headingName } from '../../chapterHeading';
import { isCreditsChapter, isNarrationChapter } from '../../chapterKinds';
import { CommandScope } from '../../input/router';
import { useCommand } from '../../input/useCommand';
import { useOverlay } from '../../overlay/OverlayProvider';
import { usePort } from '../../ports/usePort';
import { useJournal } from '../../studio/StudioProvider';
import { useDawKind } from '../../useDawKind';
import { DawConnectionChip } from '../connection/DawConnectionChip';
import { boothQuery } from '../booth/page/boothQuery';
import { useCheckRecordingsGate } from '../recordingcheck/CheckRecordingsButton';
import { openCheckRecordings } from '../recordingcheck/openCheckRecordings';
import { NeedManuscript } from '../layout/NeedManuscript';
import { reviewFinding } from '../../studio/commands/reviewFinding';
import { ALL_SCOPE, pickupTime, inScope, type ChapterRef } from './list/pickupRows';
import { reasonSentence } from '../../api/errorMessage';
import { PickupWhere } from './list/PickupWhere';
import { announcePickupListChanged } from './pickupListChanged';
import { answerOrder } from '../../studio/answerOrder';
import { pickupToReturnTo, rememberPickupLeft, rememberSessionLeft } from './pickupReturn';
import { ORIGINAL_TOPIC, usePlayOriginal } from './list/usePlayOriginal';
import { askToPlayAgain } from '../../playback/appAudio';
import { PickupsTable, type PickupsRead, type RemoveUndo } from './list/PickupsTable';
import { addMarkers as addMarkersFor, useMarkersGate } from '../engine/AddMarkers';
import { SessionPanel } from './list/SessionPanel';
import { PAGE_COLUMN_CLASS } from '../primitives/pageColumn';
import { usePickupsPageCommands } from './usePickupsPageCommands';
import { useDawGoesToChapter } from '../../hooks/useDawGoesToChapter';
import { useDawPullBack } from '../../hooks/useDawPullBack';
import { useReadChapters } from '../../studio/useChapters';
import { clamp } from '../../clamp';
import { loadSharedChapter, saveSharedChapter } from '../../sharedChapter';

const LOADING: Measured<number> = { ok: false, reason: 'Reading the recording times…' };
/** How often a list that could not be read is tried again. */
const RETRY_MS = 10_000;

/** The Booth's address for a pickup session: the first line's chapter, and the pickups in the order they were chosen. */
export function boothSessionPath(pickups: readonly PickupItem[]): string {
  const chapter = pickups[0]?.chapterId;
  return chapter
    ? `/booth${boothQuery(
        { chapter },
        pickups.map((pickup) => pickup.id),
      )}`
    : '/booth';
}

/**
 * Pickups (research mock `pages/Pickups.tsx`): the host's merged pickup list grouped by chapter, with the pickup session
 * beside it. The page points at the Booth and records nothing itself: there is no Punch and no Next pickup here (DQ-6). Reading the
 * list on open is what reconciles it with the DAW's markers; every change answers the whole list.
 */
export function PickupsPage({
  hasManuscript,
  goTo,
  goToScript,
  projectFolder = '',
}: {
  hasManuscript: boolean;
  goTo: (path: string) => void;
  goToScript: (chapterId: string) => void;
  /** Keys the project's last chapter, which a chapter this page is scoped to becomes. */
  projectFolder?: string;
}) {
  const pickupsApi = usePort('pickups');
  const manuscriptApi = usePort('manuscript');
  const readChapters = useReadChapters();
  const findingsApi = usePort('findings');
  const journal = useJournal();
  const measurements = usePort('measurements');
  const daw = usePort('daw');
  const overlay = useOverlay();
  const [sessionColumn, setSessionColumn] = useState<HTMLDivElement | null>(null);
  const sessionHeight = usePageAreaHeight(sessionColumn);
  const original = usePlayOriginal(
    // Nothing played: asked in a dialog, never a Retry on a message (#5046).
    (sentence, retry) => (retry ? askToPlayAgain(ORIGINAL_TOPIC, sentence, retry) : void overlay.toast(sentence, { tone: 'error' })),
    (sentence) => overlay.toast(sentence, { topic: ORIGINAL_TOPIC }),
  );
  // The jump menu's Check recordings is off for the same reason the button is (#2833).
  const checkReason = useCheckRecordingsGate();
  const dawKind = useDawKind();
  /* One answer for the button, the jump menu and every other page's Add marker: the DAW's capability and, for REAPER, a linked project file (#2830, #1939). */
  const markers = useMarkersGate();
  const [chapters, setChapters] = useState<ChapterRef[]>([]);
  const [list, setList] = useState<PickupList>({ pickups: [], leftOut: [] });
  const [read, setRead] = useState<PickupsRead>({ kind: 'loading' });
  /* Back from the Booth: the page returns to what the narrator left, the chapter the stepper was on included. */
  const [back] = useState(() => pickupToReturnTo(projectFolder));
  const [scopeChoice, setScope] = useState(back?.scope ?? ALL_SCOPE);
  const [current, setCurrent] = useState(back && back.scope !== ALL_SCOPE ? back.scope : '');
  /* The jump menu's pick of a line: the table selects it. `n` makes a second pick of the same line count. */
  const [reveal, setReveal] = useState<{ id: string; n: number } | null>(null);
  /* Back from the Booth lands on the line that was opened (the table selects it once the list is there). */
  const returnTo = back?.kind === 'line' ? back.id : null;
  const [seconds, setSeconds] = useState<Measured<number>>(LOADING);
  /* Answers come back in any order and can be late: each request takes a number as it starts, and an answer older than one already shown is dropped. */
  const [order] = useState(answerOrder);
  const showing = useRef(false);
  const [checking, setChecking] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  /** Reads the chapters and the list. With a list already on screen a failure keeps it and says when it was read; with none, it is the page's state. */
  const load = useCallback(async () => {
    const mine = order();
    try {
      const [all, answer] = await Promise.all([readChapters(), pickupsApi.pickupsList()]);
      if (!alive.current || !mine.show()) return;
      showing.current = true;
      setChapters(
        all
          .filter(isNarrationChapter)
          .map((chapter) => ({ id: chapter.id, name: headingName(chapter), ...(isCreditsChapter(chapter) ? { credits: true as const } : {}) })),
      );
      setList(answer);
      setRead({ kind: 'ready', readAt: Date.now() });
      announcePickupListChanged();
    } catch (error) {
      if (!alive.current || mine.late()) return;
      const message = reasonSentence(error);
      setRead((before) => (showing.current && before.kind === 'ready' ? { ...before, trouble: message } : { kind: 'failed', message }));
    }
  }, [readChapters, pickupsApi, order]);

  useEffect(() => {
    if (!hasManuscript) return;
    void load();
  }, [hasManuscript, load]);

  /* An Undo of a change to the list (a take's toast, the keys, History) happens with this page on screen (#3545). */
  useEffect(() => (hasManuscript ? journal.subscribe(() => void load()) : undefined), [hasManuscript, journal, load]);

  /* The DAW's markers decide what is recorded, so the list is read again when the window is used again, and every few seconds while it could not be read. */
  const troubled = read.kind === 'failed' || (read.kind === 'ready' && Boolean(read.trouble));
  useEffect(() => {
    if (!hasManuscript) return;
    const again = () => {
      if (document.visibilityState !== 'hidden') void load();
    };
    window.addEventListener('focus', again);
    document.addEventListener('visibilitychange', again);
    const timer = troubled ? window.setInterval(again, RETRY_MS) : undefined;
    return () => {
      window.removeEventListener('focus', again);
      document.removeEventListener('visibilitychange', again);
      if (timer !== undefined) window.clearInterval(timer);
    };
  }, [hasManuscript, load, troubled]);

  /* A chapter that has gone from the manuscript is not a scope: the page shows every chapter instead of an empty one that cannot be left. */
  const scope = scopeChoice === ALL_SCOPE || chapters.some((chapter) => chapter.id === scopeChoice) ? scopeChoice : ALL_SCOPE;

  // Scoped to one chapter, the DAW goes to that chapter's tracks (Booth.follow_chapter_in_daw); "all" follows nothing.
  useDawGoesToChapter(scope === ALL_SCOPE ? undefined : scope);
  useDawPullBack(scope === ALL_SCOPE ? undefined : scope);

  const inView = useMemo(() => inScope(list.pickups, scope), [list.pickups, scope]);
  const sessionIds = useMemo(() => inView.filter((p) => !p.done && p.included).map((p) => p.id), [inView]);
  const sessionKey = sessionIds.join('\n');
  useEffect(() => {
    let live = true;
    measurements.pickupSessionSeconds(sessionKey ? sessionKey.split('\n') : []).then(
      (answer) => live && setSeconds(answer),
      (error: unknown) => live && setSeconds({ ok: false, reason: reasonSentence(error) }),
    );
    return () => {
      live = false;
    };
  }, [measurements, sessionKey]);

  const changing = useCallback(
    async (run: Promise<PickupList>) => {
      const mine = order();
      const answer = await run;
      if (!alive.current || !mine.show()) return;
      showing.current = true;
      setList(answer);
      setRead((before) => (before.kind === 'ready' ? { kind: 'ready', readAt: Date.now() } : before));
      announcePickupListChanged();
    },
    [order],
  );
  // The chapter the page starts on: the first with text to re-read, not the opening credits.
  const firstWithText = chapters.find((c) => !c.credits);
  const choose = (next: string) => {
    setScope(next);
    if (next !== ALL_SCOPE) {
      setCurrent(next);
      // The chapter the narrator works the pickups of is the project's last chapter (#4099). Only their own pick writes it: a scope put back by a return from the Booth is
      // what they left, and must not replace a chapter another page made the last since.
      saveSharedChapter(projectFolder, next);
    }
  };
  const chapterInSight = useRef<(() => string | undefined) | null>(null);
  const step = (direction: -1 | 1) => {
    if (scope === ALL_SCOPE) {
      // From All chapters a step goes from the chapter of the line the narrator is on to the one beside it (#4395), staying on it at either end.
      const seen = chapters.findIndex((c) => c.id === chapterInSight.current?.());
      if (seen >= 0) return choose(chapters[clamp(seen + direction, 0, chapters.length - 1)]!.id);
      // With no line listed, to the chapter this page last had, else the project's last chapter (as Proof's does), else the first with text.
      const kept = loadSharedChapter(projectFolder);
      const back = chapters.find((c) => c.id === current) ?? chapters.find((c) => c.id === kept) ?? firstWithText ?? chapters[0];
      if (back) choose(back.id);
      return;
    }
    const next = chapters[chapters.findIndex((c) => c.id === scope) + direction];
    if (next) choose(next.id);
  };

  useCommand('editing.chapter.next', () => step(1), hasManuscript);
  useCommand('editing.chapter.prev', () => step(-1), hasManuscript);

  // A line added by hand can be put back; the host keeps an automatic line off once removed, so it has no Undo.
  const remove = async (id: string): Promise<{ undo: RemoveUndo; entry: number } | undefined> => {
    const pickup = list.pickups.find((p) => p.id === id);
    const take = () => changing(pickupsApi.pickupsRemove(id));
    if (!pickup || pickup.source !== 'you' || pickup.time === null) {
      await take();
      return undefined;
    }
    const { chapterId, time, script } = pickup;
    const failed = (error: unknown) => ({ ok: false as const, refusal: { code: 'host_refused', reason: reasonSentence(error) } });
    // A line added by hand is a journal entry, so Ctrl+Z and History put it back as the toast's Undo does.
    const done = await journal.act<null>({
      label: `Removed ${pickupTime(time)} from pickups`,
      touches: ['pickups'],
      run: async () => {
        try {
          await take();
          return { ok: true, value: null };
        } catch (error) {
          return failed(error);
        }
      },
      undo: async () => {
        try {
          await changing(pickupsApi.pickupsAdd(chapterId, time, script));
          return { ok: true, value: null };
        } catch (error) {
          return failed(error);
        }
      },
    });
    if (!done.ok) throw new Error(done.refusal.reason);
    const entry = done.value.id;
    return {
      entry,
      undo: async () => {
        const undone = await journal.undo(entry);
        return undone.ok ? { ok: true } : { ok: false, refusal: { reason: undone.refusal.reason } };
      },
    };
  };

  /*
   * Fine, not a pickup (research note A4): the line's note is dismissed through FindingsReview (Fine as read on Proof), which takes a
   * note's own line off the list. A check's gap that a note was attached to stays listed by the check, so it is removed too. Undo puts
   * the note back as it was; a removed gap stays off, as Remove does. It is one entry in the app's journal, touching the note as Proof's
   * decisions do, so Ctrl+Z, History and the toast's Undo all take back this change and not an earlier one.
   */
  const fine = async (pickup: PickupItem): Promise<{ undo: RemoveUndo; entry: number } | undefined> => {
    const id = pickup.findingId;
    if (!id) return undefined;
    const before = await findingsApi.findingsGet(id);
    const done = await reviewFinding(
      journal,
      findingsApi,
      before,
      { id, evidenceVersion: before.evidence_version ?? '', status: 'dismissed', note: before.review.note ?? '' },
      {
        label: `Fine, not a pickup at ${pickupTime(pickup.time)}`,
        touches: ['pickups'],
        describe: reasonSentence,
        afterUndo: () => changing(pickupsApi.pickupsList()),
      },
    );
    if (!done.ok) throw new Error(done.refusal.reason);
    await changing(pickup.source === 'speech' ? pickupsApi.pickupsRemove(pickup.id) : pickupsApi.pickupsList());
    const entry = done.value.id;
    return {
      entry,
      undo: async () => {
        const undone = await journal.undo(entry);
        return undone.ok ? { ok: true } : { ok: false, refusal: { reason: undone.refusal.reason } };
      },
    };
  };

  /* The host keeps one pickup per chapter and line: a repeat comes back as the same list, which the narrator would see as nothing happening. */
  const add = async (chapterId: string, time: number, line: string) => {
    const before = new Set(list.pickups.map((pickup) => pickup.id));
    const answer = await pickupsApi.pickupsAdd(chapterId, time, line);
    if (answer.pickups.length <= before.size) {
      throw new Error('That line is already in this chapter’s list.');
    }
    await changing(Promise.resolve(answer));
    return answer.pickups.find((pickup) => !before.has(pickup.id))?.id;
  };

  const dawName = !dawKind ? 'the DAW' : dawKind === 'none' ? 'the built-in recorder' : dawKind;
  /* The jump menu's Add markers goes through the same one call and the same sentences as the session panel's button (#2830). */
  const addMarkers = async (picked: PickupItem[]) => {
    const result = await addMarkersFor(daw, { kind: 'pickups', pickups: picked }, dawName);
    if (result.failed) throw new Error(result.message);
    overlay.toast(result.message);
    await changing(pickupsApi.pickupsList());
  };
  const markersAdded = () => void changing(pickupsApi.pickupsList());

  /* One way into the Booth for the button, a row and the jump menu, so Back keeps the chapter and focus whichever was used. */
  const openInBooth = (picked: PickupItem[]) => {
    if (picked.length === 1) rememberPickupLeft(picked[0].id, scope, projectFolder);
    else rememberSessionLeft(scope, projectFolder);
    goTo(boothSessionPath(picked));
  };

  usePickupsPageCommands({
    pickups: hasManuscript ? list.pickups : [],
    chapters,
    scope,
    inView,
    chaptersToCheck: list.leftOut.map((chapter) => chapter.chapterId),
    checkReason,
    markers,
    dawName,
    onScope: choose,
    onReveal: (id) => setReveal((before) => ({ id, n: (before?.n ?? 0) + 1 })),
    onCheck: (ids) => openCheckRecordings(ids),
    onOpenInBooth: openInBooth,
    onAddMarkers: addMarkers,
    onError: (error) => overlay.toast(reasonSentence(error), { tone: 'error' }),
  });

  /* Back from a whole session: focus goes to the button that opened it, once the list is read. */
  const sessionFocused = useRef(false);
  useEffect(() => {
    if (back?.kind !== 'session' || sessionFocused.current || read.kind !== 'ready') return;
    const button = document.querySelector<HTMLElement>('[data-pickup-session-open]');
    if (!button) return;
    sessionFocused.current = true;
    button.focus();
  });

  if (!hasManuscript) return <NeedManuscript title="Pickups" onImport={() => goTo('/')} />;

  return (
    <CommandScope kind="page">
      {/* The session comes first in the page: below 1180 px it is one band above the list, so Open in Booth is on screen whatever the list holds
          (#4362). From 1180 px it docks at the right in 19 rem (Master & QC's narrow side width), and its card stays in view as the list scrolls,
          sharing the list's bottom edge while the list is short (XPK-6, R4TB-7). */}
      <div className={`${PAGE_COLUMN_CLASS} flex min-h-full flex-col`}>
        <div className="grid flex-1 content-start gap-4 min-[1180px]:grid-cols-[minmax(0,1fr)_19rem] min-[1180px]:grid-rows-[minmax(0,1fr)]">
          <div
            ref={setSessionColumn}
            className="min-w-0 min-[1180px]:col-start-2 min-[1180px]:row-start-1"
            style={{ '--page-area-height': sessionHeight === undefined ? undefined : `${sessionHeight}px` } as CSSProperties}
          >
            <SessionPanel
              pickups={inView}
              chapters={chapters}
              emptyChapter={inView.length === 0 && list.pickups.length > 0 ? chapters.find((chapter) => chapter.id === scope)?.name : undefined}
              unreadable={read.kind === 'failed'}
              loading={read.kind === 'loading'}
              seconds={seconds}
              dawName={dawName}
              markers={markers}
              onOpenInBooth={openInBooth}
              onMarkersAdded={markersAdded}
            />
          </div>
          <div className="min-w-0 min-[1180px]:col-start-1 min-[1180px]:row-start-1 min-[1180px]:grid">
            <PickupsTable
              pickups={list.pickups}
              returnTo={returnTo}
              reveal={reveal}
              read={read}
              checking={checking}
              onReload={() => {
                setChecking(true);
                void load().finally(() => alive.current && setChecking(false));
              }}
              chapters={chapters}
              scope={scope}
              currentChapterId={current || firstWithText?.id || chapters[0]?.id || ''}
              chaptersToCheck={list.leftOut.map((chapter) => chapter.chapterId)}
              onScope={choose}
              onStep={step}
              chapterInSight={chapterInSight}
              onAdd={add}
              onSetIncluded={(id, included) => changing(pickupsApi.pickupsSetIncluded(id, included))}
              onSetDone={(id, done) => changing(pickupsApi.pickupsSetDone(id, done))}
              onRemove={remove}
              original={{ ...original, play: (pickup) => void original.play(pickup) }}
              onOpenInBooth={openInBooth}
              onOpenInScript={goToScript}
              onGoToProof={(findingId) => goTo(findingId ? `/proof?finding=${encodeURIComponent(findingId)}` : '/proof')}
              onFine={fine}
              where={(pickup) => <PickupWhere pickup={pickup} manuscript={manuscriptApi} />}
              dawDialog={
                <>
                  <DawConnectionChip stillWorks={(name) => `You can read and edit the list. Markers and checks wait until ${name} is running.`} />
                  <SavedProjectChip />
                </>
              }
            />
          </div>
        </div>
      </div>
    </CommandScope>
  );
}
