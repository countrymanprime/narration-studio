import { EDITABLE, takesTypedText } from './input/targets';
import { chapterNameLookup } from './components/chapterTracks/useChapterNameOf';
import { OWN_STEP } from './components/editing/ownStep';
import { logUi } from './api/uiLog';
import { appExtension } from './appExtension';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement, useContext } from 'react';
import { useGiveBackUnclickedPress } from './hooks/useGiveBackUnclickedPress';
import { useWindowClose } from './hooks/useWindowClose';
import { askFocus } from './hooks/focusIsLost';
import { focusPageMain } from './components/primitives/focusReturn';
import {
  BrowserRouter,
  HashRouter,
  Navigate,
  Route,
  Routes,
  UNSAFE_LocationContext,
  UNSAFE_NavigationContext,
  useLocation,
  useNavigate,
  useNavigationType,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import type { Bootstrap } from './types';
import { useApi } from './api/ApiContext';
import { AppShell, isActivePath, shellPages } from './components/layout/AppShell';
import { RunningMark, stopLeftTakeAndSave } from './components/layout/RunningMark';
import { openJumpMenu } from './components/layout/JumpMenu';
import { HISTORY_TITLE, openHistoryPanel } from './components/layout/HistoryPanel';
import { useGoToCommands } from './components/layout/useGoToCommands';
import { openSameWords } from './components/sameWords/openSameWords';
import { forgetTypedWords } from './components/sameWords/sameWords';
import { useShellCommands } from './components/layout/useShellCommands';
import { useJournalEntries } from './components/layout/useJournalEntries';
import { OverlayProvider, useOverlay } from './overlay/OverlayProvider';
import { dawShortName, StudioProvider, useJournal, useStoreHandle, useStudio } from './studio/StudioProvider';
import { UnsavedDraftsProvider, useUnsavedDrafts, withinSaveLimit, SaveTimeout, type AskOptions } from './studio/drafts/unsavedDrafts';
import { discardVerdict, draftQuestion, keptSentence, saveVerdict, SETTINGS_HELD } from './studio/drafts/draftSentence';
import { useUndoToastLifetime } from './studio/useUndoToastLifetime';
import type { Journal } from './studio/journal/createJournal';
import { MANUSCRIPT_CHANGED } from './studio/slots';
import type { ContextMenuItem } from './components/primitives/ContextMenu';
import type { ManuscriptChapter } from './api/contracts/manuscript';
import { useDawKind } from './useDawKind';
import { currentProjectEpoch, onEngineChanged } from './components/settings/data/engineSignal';
import { noteProjectLinked, useProjectDawChoice } from './components/settings/data/useProjectDaw';
import { useTheme } from './theme/ThemeContext';
import { useUserKeymap } from './input/useUserKeymap';
import { useNavCounts } from './components/layout/useNavCounts';
import { StartupScreen, type StartupState } from './components/layout/StartupScreen';
import { focusPreviousToast, focusToasts, setToastFocusKeys, type ToastTone } from './components/primitives/Toast';
import { gestureAriaShortcut, gestureKeys } from './input/hints';
import { commandKey, menuKey } from './input/commandKey';
import { KeymapProvider } from './input/KeymapProvider';
import { useProjectPicker } from './hooks/useProjectPicker';
import { useToasts } from './hooks/useToasts';
import { ProjectTrackProviders } from './components/chapterTracks/ChapterTrackState';
import { attachRefusalClaimed } from './components/connection/attachRefusal';
import { useChapterSync } from './hooks/useChapterSync';
import { BackgroundChecks } from './components/recordingcheck/background/BackgroundChecks';
import { useDawSession } from './daw/useDawSession';
import { useStopAppAudioOnRecording } from './playback/useStopAppAudioOnRecording';
import { useDawAwayTracker } from './components/connection/useDawAwayTracker';
import { usePendingAction } from './hooks/usePendingAction';
import { ChapterSyncConsentDialog } from './components/engine/ChapterSyncConsentDialog';
import type { ChapterSyncPreview } from './api/contracts/chapterSync';
import { useAppHistory } from './hooks/useAppHistory';
import { backToPickups } from './components/pickups/pickupReturn';
import { usePort } from './ports/usePort';
import { useSettingsOrigin } from './hooks/useSettingsOrigin';
import { useZoom } from './hooks/useZoom';
import { useRetryOwedSoloRestore } from './hooks/useDawSoloesChapter';
import { notificationForJobEnd, shouldNotifyForJobEnd, shouldQueueJobEndAnnouncement, toastForJobEnd, type JobEndFollow } from './jobEnded';
import { useBoothRecording } from './components/booth/useBoothRecording';
import { ConfirmDialog } from './components/primitives/ConfirmDialog';
import { ShortcutSheet } from './components/help/ShortcutSheet';
import { CreditsSetupReopened, CreditsSetupSavesProvider } from './components/credits/CreditsSetupSaves';
import { ScriptPage } from './components/script/page/ScriptPage';
import { creditsKindOfId } from './components/credits/creditsEntries';
import { NeedManuscript } from './components/layout/NeedManuscript';
import { NeedManuscriptImport } from './components/layout/NeedManuscriptImport';
import { endImport } from './components/production/leftImport';
import { registerCommandProvider } from './input/commandProviders';
import { ProjectPicker } from './components/project/ProjectPicker';
import { Guide } from './components/storybible/Guide';
import { SettingsPage } from './components/settings/page/SettingsPage';
import { NoProjectSettings } from './components/settings/page/NoProjectSettings';
import { SETTINGS_HASHES } from './components/settings/page/anchors';
import { BoothNextPage } from './components/booth/page/BoothNextPage';
import { type BoothTarget } from './components/booth/page/boothQuery';
import { addressPagePath, addressPath, type AddressPage } from './navigation/address';
import { scriptPath } from './navigation/scriptPath';
import { AddressGate } from './components/layout/AddressGate';
import { NotFoundPage } from './components/layout/NotFoundPage';
import { CompanionPage } from './components/booth/companion/CompanionPage';
import { EnginePanel } from './components/engine/EnginePanel';
import { EnginePanelProvider } from './components/engine/EnginePanelContext';
import { VoiceLayoutContext } from './components/engine/voiceLayout';
import { DawFileLinkedContext } from './components/connection/dawFileLinked';
import { LinkDawFileContext, linkOutcome, type LinkOutcome } from './components/connection/linkDawFile';
import { useAudacityLink } from './components/engine/useAudacityLink';
import { SharedAudacityLinkContext, useProjectTool } from './components/engine/useProjectTool';
import { RetiredTracksRoute } from './components/engine/RetiredTracksRoute';
import { ProofChapterPage } from './components/proof/ProofChapterPage';
import { ProofPage } from './components/proof/ProofPage';
import { EditingPage } from './components/editing/EditingPage';
import type { DrawerTab } from './components/editing/drawer/drawerTabs';
import { PickupsPage } from './components/pickups/PickupsPage';
import { RedirectKeepingLocation } from './components/layout/RedirectKeepingLocation';
import { leavesCompareRun } from './components/proof/leavesCompareRun';
import { MasterPage } from './components/masterqc/page/MasterPage';
import { DeliveryPage } from './components/delivery/page/DeliveryPage';
import { parseMasterHash } from './components/master/masterLink';
import { ProductionPage } from './components/production/ProductionPage';
import { SchedulePage } from './components/schedule/SchedulePage';
import { TooltipProvider } from './components/primitives/Tooltip';
import { ErrorBoundary } from './components/primitives/ErrorBoundary';
import { OPEN_LAYER_SELECTOR } from './overlay/overlayService';
import { addressWithoutProject, pageOfPath } from './navigation/address';
import { carryOutPathMove, type PathMove } from './navigation/openChapterIn';
import { isSameProject } from './projectFolder';
import { TO_CLOSE, TO_PROJECT_PICKER } from './studio/journal/leaveGuard';
import { recorderName } from './studio/dawNames';
import { askTakeBeforeClose, uncheckedTakeSpec } from './components/booth/leave/askTakeBeforeClose';
import { sayStillStopping } from './components/booth/leave/useBoothLeaveGuard';
import { closeLayerForBack, closeSoftLayers } from './input/takeKeys';
import { keyLayerOpen } from './input/targets';
import type { CommandClaims } from './input/router';
import { forgetSteps, layerStepped, tooSoon } from './input/stepGap';
import { appTakeClaimed, claimHostTake, dawIdle, leftTakeChapter, noteHostTake, useAppTakeClaimed } from './components/booth/record/useRecordControl';
import { historyAllowsCut, historyHoldsMove, isOtherProject, pageBoundaryKey, type HistoryEntryState, HISTORY_RESTORED } from './pageBoundaryKey';
import { trace, traceId } from './api/tracing';
import { DESKTOP_HOST_API_VERSION } from './hostApi';
import { isWireError } from './api/wire/WireError';
import { shortened } from './visibleText';
import { apiErrorMessage, describeApiError } from './api/errorMessage';
import { useCommand } from './input/useCommand';
import { useSaveShortcut } from './components/editing/page/useSaveInDaw';
import { useRecordingEngine } from './components/booth/useRecorder';
import { guideCanShow } from './tips/PageGuide';
import { guideOf } from './tips/tips.catalog';
import { useTips } from './tips/useFirstUseTip';

/** Why a command that needs an open project is off while the picker is all there is. */
const NO_PROJECT_REASON = 'Open a project first';
const NO_CHAPTERS: ManuscriptChapter[] = [];

/** The least time between two re-reads of the DAW's facts that a window focus may cause. */
const DAW_FACTS_FOCUS_MS = 2_000;

const LIVE_UPDATES_DEGRADED = 'Some live updates from the desktop host could not be read, so what you see may be out of date. Reopen the page to refresh it.';

// The page-wide keys' dialog check (zoom, Settings, the jump menu): only the shortcut sheet wraps its content in
// `<CommandScope kind="dialog">` (ShortcutSheet.tsx), so for every other dialog the `dialog` scope never goes active and
// the router's own scope resolution would let them fire over an open dialog. Kept as a direct check until
// dialogs claim the scope generically.
const isModalOpen = () => Boolean(document.querySelector('[role="dialog"], [role="alertdialog"]'));

// A build on a static host (the public site, src/web) cannot rewrite `/proof` to index.html and may open from any sub-path or a sandboxed frame:
// its extension (appExtension.ts) asks for routes by the address hash. The popGuard below reads the pathname, so it reads the hash route there.
const hashRouting = (): boolean => appExtension().hashRouting === true;
/**
 * What a pop leaves behind: the route, and on Settings the category in the hash too, because a link from another page and the jump menu move between
 * Settings categories by the hash alone and that swaps the panel that holds an edit (#3456).
 */
const routeKey = (): string => (hashRouting() || window.location.pathname !== '/settings' ? routePath() : `${routePath()}${window.location.hash}`);
const routePath = (): string => (hashRouting() ? window.location.hash.replace(/^#/, '').split(/[?#]/)[0] : window.location.pathname);

// A `popstate` the app did not start (the keyboard's or the system's Back, history.back()) that would leave a page holding something is stopped before
// the router sees it: once the route changed, the page would unmount and its edits be gone (dirty Settings), or its take left recording with no Stop
// (the Booth's leave guard, #3325), before any prompt. History is put back where it was and the same prompt the nav asks is shown. Two things hold a
// page: unsaved edits (dirty Settings, an editor's draft: "Unsaved changes") and a page's leave guard ("Stop recording?"). The listener is added when this module loads, ahead of the
// router's own, which React Router adds when it mounts: listeners of one event run in the order they were added.
const popGuard = {
  /** Whether the page shown holds unsaved edits now: dirty Settings, or a draft an editor registered (`useUnsavedDraft`). */
  dirty: () => false,
  /** The route the router is showing (`routePath()` as of its last move): a pop that lands on the same route leaves nothing behind. */
  route: '',
  /** The path alone, for a dialog that is not left by a Back that changes the page (a change of Settings category by the hash does not count). */
  routePath: '',
  /** The path the router showed at each history entry, by `idx`: whether a Back or Forward stays on the page (a Settings category by the hash) or leaves it. */
  paths: {} as Record<number, string>,
  idx: 0,
  /** Where the restore after a stopped pop has to land (the router's own `idx`), and how many corrections it was given. */
  want: 0,
  fixes: 0,
  swallow: false,
  isOwnPop: (): boolean => false,
  ask: null as ((direction: 1 | -1) => void) | null,
  /** `event.timeStamp` of the last Enter or Space pressed anywhere but on the way to stay: the press that may have asked the question. */
  lastAskKeyAt: -Infinity,
  /** True from the Enter that answered a question until that key is released: its repeats are not a decision in the box the focus went back to. */
  answerEnterHeld: false,
  /** True while a page's leave guard asks before leaving. */
  leaveHeld: (): boolean => false,
  /** Asks the leave guard's question for a move of `direction`, and goes on only on Yes; does nothing while another question is already open. */
  askLeave: null as ((direction: 1 | -1, settled?: boolean) => void) | null,
  /** Moves the app made while history was away (`swallow`), waiting for it to be back. */
  held: [] as (() => void)[],
};
/** Back and Forward take their key ahead of a popup that would keep it (#4771), never one a text field types. */
const claimOverLayer: CommandClaims = (event) => (keyLayerOpen() && !(event.types && !event.modified) ? 'take' : null);
/** A Back or Forward press while something is over the page closes the top layer (`closeLayerForBack`); false when nothing is, so the move goes on. */
const layerTakesStep = (): boolean => {
  if (!closeLayerForBack()) return false;
  layerStepped();
  return true;
};
/**
 * A field that saves when it loses focus (a Settings row, a due date, a limit) keeps what was typed as a draft until then, and a page that goes away under the
 * caret never sends the blur (#3400). An exit therefore takes the focus off a text field first, which commits it the way Tab would.
 */
const settleFocusedField = (forClose = false): boolean => {
  // What an earlier exit that asked nothing took the focus from is not this exit's.
  settledField = undefined;
  const field = document.activeElement;
  // A box inside a dialog (the jump menu the exit was typed in) holds no page text, and blurring it would lose the focus the dialog gives back. A window close
  // takes the page away whatever has the focus, so it settles every editable field, a panel's too (a dialog-role slide-over holds text boxes of its own).
  if (!(field instanceof HTMLElement) || !field.matches(forClose ? EDITABLE : 'input, textarea, select')) return false;
  if (!forClose && field.closest('[role="dialog"], [role="alertdialog"]')) return false;
  settledField = field;
  field.blur();
  return true;
};
/** The field the last exit took the focus from, so Cancel can give it back with the caret. */
let settledField: HTMLElement | undefined;
/** The text field last typed in, so Keep editing can put the narrator back in it, cursor and all (#3495). */
let typedField: HTMLElement | undefined;
/** Not a search or jump-menu box, and nothing in the question itself. */
const noteTyping = ({ target }: Event) => {
  if (target instanceof HTMLElement && takesTypedText(target) && !target.closest('[role="combobox"], [data-search-field], [role="alertdialog"]'))
    typedField = target;
};
/** How long a blur's commit takes to reach the shell's dirty flags (a state update, then the effects that report it) before the exit is decided. */
const SETTLE_MS = 40;
/** Long enough for the closed question to have handed focus back. */
const FOCUS_FAULT_MS = 100;
const typesText = (event: KeyboardEvent) => event.key.length === 1 && !event.metaKey && (!event.ctrlKey || event.getModifierState('AltGraph'));
/**
 * Moves the focus once the closed question has handed it back, unless the narrator has gone on: a press or a key. A character typed with the focus in no text box
 * makes the move at once, so that it lands in the box. A held key, a modifier, a second Escape and the second click of a double click are the answer to the
 * question still arriving, not a move on.
 */
const afterHandBack = (target: () => HTMLElement | null | undefined, then: (at: HTMLElement) => void, preventScroll = false) => {
  const move = (at: HTMLElement | null) => at && then(at);
  const ask = askFocus({
    press: 'mousedown',
    anyKeyEnds: true,
    echo: (event) => (event instanceof KeyboardEvent ? event.key === 'Escape' : (event as MouseEvent).detail > 1),
    onMovedOn: (event) => {
      clearTimeout(wait);
      // The narrator is already typing what they meant for the box: move during the keydown, and the browser puts the character there.
      if (!(event instanceof KeyboardEvent) || !typesText(event) || takesTypedText(document.activeElement)) return;
      const at = target();
      at?.focus({ preventScroll });
      move(at ?? null);
    },
  });
  const wait = setTimeout(() => {
    // Nothing from the narrator since the question closed: wherever it handed the keyboard back, the move is made.
    move(ask.give(target, { scroll: !preventScroll, also: () => true }));
    ask.cancel();
  }, FOCUS_FAULT_MS);
};
/** A key press on the way to stay inside this window of the question opening is the echo of the press that asked, not an answer. */
const ECHO_MS = 300;
/** The topic of the "saving is taking too long" message, taken away when the text it speaks of is discarded. */
const SAVE_SLOW_TOPIC = 'save-slow';
/** The topic of the leave question's own "did not save … What you typed is still here." message, taken away once nothing is held. */
const SAVE_FAILED_TOPIC = 'save-failed-leaving';
/** "Not saved: <why>." when the error says why in words, else "Not saved." (a rejection with nothing, an object or an empty message has no reason to show). */
const notSaved = (error: unknown): string => {
  const why = isWireError(error) || error instanceof Error ? apiErrorMessage(error).trim() : typeof error === 'string' ? error.trim() : '';
  // A long reason would push the toast over the question's buttons and cut off the sentence after it: it is cut here, and the sentence that follows is always kept.
  const short = shortened(why, MAX_REASON);
  // A message that already ends in punctuation is not given a full stop as well.
  return short ? `Not saved: ${short}${/[.!?…]$/.test(short) ? '' : '.'}` : 'Not saved.';
};
/** The longest reason a not-saved toast quotes. */
const MAX_REASON = 120;
/** The toast for a save that did not take: the message, and that the text is still here unless the message already says the narrator is (the verdicts end "so you are still here."). */
const keptNote = (message: string): string => (/so you are still here\.$/.test(message) ? message : `${message} What you typed is still here.`);
/** Whether the address is the route the router shows. */
const onPageRoute = (): boolean => routeKey() === popGuard.route;
const historyIdx = () => (window.history.state as { idx?: number } | null)?.idx ?? 0;
/** Notes where the page is: its entry's number and its route. Not while history is away: it would note the entry behind as the page's, and the next Back from
 * the page would then be taken for no move, with no "Stop recording?" asked (#4317). */
const notePageIdx = (): void => {
  if (!popGuard.swallow) popGuard.idx = historyIdx();
};
const notePageRoute = (): void => {
  if (popGuard.swallow) return;
  popGuard.route = routeKey();
  popGuard.routePath = routePath();
  popGuard.paths[historyIdx()] = popGuard.routePath;
};
if (typeof window !== 'undefined') {
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      const target = event.target instanceof Element ? event.target : null;
      // A question is answered by a press, never by the auto-repeat of a key: a key held since before it appeared (the Enter that raised it, still down) lands on its default button
      // as a repeat and would answer it unseen. Every repeat inside a question is dropped; a fresh press always answers (#3457 qa round 4, B2).
      if (event.repeat && target?.closest('[role="alertdialog"]')) {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      // The Enter that answered a question (Keep editing) hands the focus back to the box it came from. If the key is still held, its repeats arrive in that box, where Enter
      // adds the name or accepts the suggestion: those repeats are not the narrator's decision and are dropped until the key is released. A fresh press is always the field's
      // own, however soon it comes (a newline in a textarea included), and Space and every other key are never touched here (#3457 B10b, B13); the repeats of an Enter or Space that answered a question or dialog and land on a button are dropped in `dialogClosed.ts` (#3555). A textarea is covered too, so a held Enter does not type
      // a column of newlines into the box it returns to (#3457 qa round 5 B2).
      if (event.key === 'Enter' && target?.closest('[role="alertdialog"]') && !event.repeat) popGuard.answerEnterHeld = true;
      else if (event.key === 'Enter' && event.repeat && popGuard.answerEnterHeld && target?.matches('input, textarea')) {
        event.preventDefault();
        event.stopImmediatePropagation();
      } else if (event.key === 'Enter' && !event.repeat) {
        // A fresh Enter outside a question is a new press, not the answering one still held: a keyup that was lost (the window lost focus) must not leave the next hold dropped (#3457 qa round 6 A-1).
        popGuard.answerEnterHeld = false;
      }
      if (!target?.closest('[data-stay-button]')) popGuard.lastAskKeyAt = event.timeStamp;
    },
    true,
  );
  // The key may be let go while the window does not have the focus, and its keyup never arrives here.
  window.addEventListener('blur', () => {
    popGuard.answerEnterHeld = false;
  });
  window.addEventListener(
    'keyup',
    (event) => {
      if (event.key === 'Enter') popGuard.answerEnterHeld = false;
    },
    true,
  );
  window.addEventListener('popstate', (event) => {
    if (popGuard.swallow) {
      popGuard.swallow = false;
      event.stopImmediatePropagation();
      // A second Back sent before this restore ran was resolved by history against the position it had then, so the restore can land one entry short of the page (the
      // address left on the page before). Put it back until the address is the page's again (#3446).
      if (!onPageRoute() && popGuard.fixes < 3 && popGuard.want !== historyIdx()) {
        popGuard.fixes += 1;
        popGuard.swallow = true;
        window.history.go(popGuard.want - historyIdx());
        return;
      }
      // A render that committed while history was away left the guard's note of the page as it was: take it now.
      notePageIdx();
      notePageRoute();
      // What the app tried to write meanwhile (the Booth's chapter) is written now, on the page's own entry (#4317).
      for (const write of popGuard.held.splice(0)) write();
      // History is back where the page is, and the router never heard either pop: anything held while history was away looks again (#4059).
      window.dispatchEvent(new Event(HISTORY_RESTORED));
      return;
    }
    // A fragment typed or followed by hand pushes an entry the router never numbered (the router stamps every entry it makes with an `idx`), and `popstate` is how it arrives, whether or not the history grew (a typed hash in the middle of the history truncates what was ahead). Left alone it would count as entry 0 and
    // make a Back from it look like a Forward. It is one step forward of the entry it was typed on, so it is numbered as that, once (#3446).
    const state = window.history.state as { idx?: number } | null;
    if (state?.idx === undefined) {
      window.history.replaceState({ ...state, idx: popGuard.idx + 1 }, '');
    }
    const next = historyIdx();
    // With something over the page, a browser Back closes it as the app's own Back does, and the page stays; so does one right behind the press that closed it (#4771).
    // A fragment typed by hand is no Back: it is held only where it would leave the page itself.
    const leaves = state?.idx === undefined ? routePath() !== popGuard.routePath : routeKey() !== popGuard.route;
    const layerHolds = !popGuard.isOwnPop() && leaves && (keyLayerOpen() || tooSoon());
    const settled = !layerHolds && popGuard.askLeave !== null && settleFocusedField();
    const settingsHolds = !layerHolds && !settled && popGuard.dirty() && routeKey() !== popGuard.route;
    // A field just taken off the focus may be about to report an edit: the exit is decided again once it has (the same Back, asked of the shell).
    const leaveHolds = !settingsHolds && routeKey() !== popGuard.route && (settled || layerHolds || popGuard.leaveHeld());
    const ask = settingsHolds
      ? popGuard.ask
      : layerHolds
        ? () => void (tooSoon() || layerTakesStep())
        : settled
          ? (direction: 1 | -1) => void setTimeout(() => popGuard.askLeave?.(direction, true), SETTLE_MS)
          : popGuard.askLeave;
    if (!ask || popGuard.isOwnPop() || !(settingsHolds || leaveHolds)) {
      popGuard.idx = next;
      return;
    }
    event.stopImmediatePropagation();
    const delta = next - popGuard.idx;
    popGuard.want = popGuard.idx;
    popGuard.fixes = 0;
    popGuard.swallow = true;
    // The address already reads where this pop lands, which the router may never have shown (a typed hash, an entry from before a reload).
    popGuard.paths[next] = routePath();
    window.history.go(-delta);
    ask(delta < 0 ? -1 : 1);
  });
}

/** How many Backs lead to the page before Settings, when that page is at `address`; 0 when it is not, or is not known (a reload). */
const stepsBackTo = (address: string): number => {
  const path = address.split(/[?#]/)[0];
  for (let at = historyIdx() - 1; at >= 0; at -= 1) {
    const before = popGuard.paths[at];
    if (before !== '/settings') return before === path ? historyIdx() - at : 0;
  }
  return 0;
};

/** The project folder as the window already holds it when the host names the same folder in another spelling, so nothing keyed or compared by the folder sees a change (#4099). */
function keepFolderSpelling(current: Bootstrap | undefined, next: Bootstrap): Bootstrap {
  return current && current.projectFolder !== next.projectFolder && isSameProject(current.projectFolder, next.projectFolder)
    ? { ...next, projectFolder: current.projectFolder }
    : next;
}

export function App({ journal }: { journal?: Journal } = {}) {
  // Every build serves from the site root (base: '/', vite.config.ts), so this is a no-op basename; the Pages demo of src/web serves under
  // /<repository>/demo/, and without a matching basename react-router compares its routes ('/', '/proof', ...) against the full pathname and
  // matches nothing, so every page renders blank apart from the app shell. A hash-routed build has no basename.
  const Router = hashRouting() ? HashRouter : BrowserRouter;
  return (
    <Router {...(hashRouting() ? {} : { basename: import.meta.env.BASE_URL })}>
      {/* The journal and the overlay host are mounted once, here: a page asks the overlay for a confirm, a dialog or a toast by calling the service. */}
      <StudioProvider journal={journal}>
        {/* Positioned, so the host's visually hidden announcer lays out against the app and not the document. */}
        <div className="relative h-full">
          {/* The registry sits above the overlay host, which draws after its children: a dialog's own links (Check recordings) reach the guarded move too. */}
          <UnsavedDraftsProvider>
            <KeymapProvider>
              <OverlayProvider>
                <CreditsSetupSavesProvider>
                  <AppRoutes />
                </CreditsSetupSavesProvider>
              </OverlayProvider>
            </KeymapProvider>
          </UnsavedDraftsProvider>
        </div>
      </StudioProvider>
    </Router>
  );
}

// A pending guarded move, either a path (the nav, a "go to" link) or a Back/Forward delta; the two guards below
// (unsaved Settings, leaving a Proof chapter view with a run) apply to both the same way (`guardedNavigate` and
// `attemptDelta` in `App`).
/** How a path move is made. `write` has no default: true only for the narrator's own click (a link, a menu row), false for a return to where they came from; a caller says which. */
type MoveOptions = { write: boolean; state?: unknown; after?: () => void; settled?: boolean };

type PendingMove =
  // `write`: the narrator's click opened it (a link, a menu row), so the chapter it names becomes the project's last; a path the app recovers itself (a Back it did not start) or a return to where the narrator came from is not one.
  | ({ kind: 'path'; before?: string } & PathMove)
  | { kind: 'delta'; direction: 1 | -1 }
  | { kind: 'picker' }
  // A change inside the page that would drop a draft (another Settings category, another entry, Close on an editor): `run` is the change.
  | { kind: 'action'; run: () => void; before?: string; onCancel?: () => void; forClose?: boolean };

function AppRoutes() {
  const api = useApi();
  const dawSession = useDawSession();
  // The DAW's toast keeps its memory right while no page that says it is mounted (#4060).
  useDawAwayTracker();
  // A press dragged off any button gives the keyboard back (#4891).
  useGiveBackUnclickedPress();
  useStopAppAudioOnRecording();
  const navigate = useNavigate();
  const location = useLocation();
  useEffect(() => {
    logUi('ui.nav', location.pathname);
    // Only the first path segment (the page): a deeper one can carry a chapter or a name.
    trace('ui.nav', { page: traceId(pageOfPath(location.pathname).slice(1) || 'production') });
  }, [location.pathname]);
  const history = useAppHistory();
  const zoom = useZoom(api);
  // An owed restore of the chapter solo is sent again whenever the DAW can follow again, whichever page is open (hooks/useDawSoloesChapter.ts).
  useRetryOwedSoloRestore(location.pathname);
  const journal = useJournal();
  const overlay = useOverlay();
  const dawKind = useDawKind();
  // Audacity's link state (null-safe: `chosen` is false for a project that records elsewhere); the header chip reads it for an Audacity project.
  const audacityLink = useAudacityLink();
  // The tool the project records with, by the one projection the engine panel and the tools menu use too (`useProjectTool`): the project's choice, and
  // only until a read has succeeded (or with no project open) the link's own `chosen`, then the capability report's `daw`, which stays REAPER until
  // Audacity answers; a later failed read keeps the last answer (#3382 d).
  const projectTool = useProjectTool(audacityLink);
  const projectChoice = useProjectDawChoice();
  const chipDaw = projectTool === 'Audacity' || projectTool === 'REAPER' ? projectTool : dawKind;
  const theme = useTheme();
  const toggleTheme = () => theme.setPreference(theme.resolved === 'dark' ? 'light' : 'dark');
  const keymap = useUserKeymap();
  // The top toast shows the key that reaches the toasts, the narrator's own (keyboard walkthrough of #4253).
  const toastsGesture = keymap['toasts.focus']?.find((gesture) => gesture.source === 'keyboard');
  useEffect(() => setToastFocusKeys(toastsGesture ? gestureKeys(toastsGesture) : [], toastsGesture ? gestureAriaShortcut(toastsGesture) : ''), [toastsGesture]);
  const journalRows = useJournalEntries(journal);
  useUndoToastLifetime(journal, overlay, location.pathname);
  // The latest guarded back/forward, read by the one document-level listener below (mounted once) instead
  // of resubscribing it on every render.
  const guardedBackRef = useRef<() => void>(() => {});
  const attemptDeltaRef = useRef<(direction: 1 | -1, fromPop?: boolean, settled?: boolean) => void>(() => {});
  const guardedForwardRef = useRef<() => void>(() => {});
  const prevPathnameRef = useRef(location.pathname);
  // The page the last move left. `unexpectedPop` is set one render after the location changes, by which time
  // `prevPathnameRef` already holds the new page.
  const leftPathnameRef = useRef(location.pathname);
  // The compare run's phase, read by the pop-recovery effect below without resubscribing it on every transcript event.
  const transcriptPhaseRef = useRef<string>('idle');
  const [data, setData] = useState<Bootstrap>();
  const settingsOrigin = useSettingsOrigin(data?.projectFolder);
  // When the bootstrap was last read, for the engine panel's "Last checked" beside the DAW facts it carries.
  const [dataReadAt, setDataReadAt] = useState<number | null>(null);
  const hasManuscript = Boolean(data?.manuscript);
  // One queue for the whole app: messages stack instead of replacing each other, an identical one that is showing starts its time again, and
  // an error stays until it is dismissed. `notify` and `dismiss` keep their identity, so a page effect that lists them never re-runs.
  const { notify: setNotice } = useToasts(overlay);
  // Chapter sync's consent: read here, once, so "Sync chapters to
  // tracks?" shows from every link path (the engine panel, an import, an attach) wherever the narrator happens to be.
  const chapterSync = useChapterSync(api);
  const [syncPreview, setSyncPreview] = useState<ChapterSyncPreview>();
  const [syncBusy, setSyncBusy] = useState(false);
  useEffect(() => {
    if (!chapterSync?.ask) {
      setSyncPreview(undefined);
      return;
    }
    let active = true;
    void api
      .chapterSyncPreview()
      .then((preview) => {
        if (active) setSyncPreview(preview);
      })
      .catch((error) => setNotice(describeApiError(error), 'error'));
    return () => {
      active = false;
    };
  }, [api, chapterSync?.ask, setNotice]);
  const [startup, setStartup] = useState<StartupState>('connecting');
  const [startupError, setStartupError] = useState('');
  const [startupDetails, setStartupDetails] = useState<string>();
  const [diagnosticId, setDiagnosticId] = useState('');
  const [retryKey, setRetryKey] = useState(0);
  const [settingsDirty, setSettingsDirty] = useState(false);
  const drafts = useUnsavedDrafts();
  drafts.setProject(data?.projectFolder ?? '');
  // The answer being waited for: Cancel (or a new question) moves the token on, so a Save & continue that finishes after it does not leave.
  const moveToken = useRef(0);
  /** The question (`moveToken`) whose save outlasted the limit: if the text is saved later, that answer no longer takes the exit. */
  const timedOut = useRef<number | undefined>(undefined);
  const settingsSaving = useRef<Promise<boolean> | null>(null);
  const [resolving, setResolving] = useState(false);
  const [pendingMove, setPendingMove] = useState<PendingMove>();
  // A question that replaces another one (Back with a question open) cancels the first: what its move would have undone on Cancel (the Settings search box) is put back (#3456 D).
  const openMoveRef = useRef<PendingMove | undefined>(undefined);
  // The project the open question was asked under: a question outlives a project switch (the host attaches while it is up), and its move belongs to the project it was made in.
  const moveUnder = useRef<string | undefined>(undefined);
  const projectNow = useRef<string | undefined>(undefined);
  projectNow.current = data?.projectFolder;
  openMoveRef.current = pendingMove;
  const openMove = (next: PendingMove) => {
    // Every question, and every new answer to one, starts with no save it gave up on (#3479).
    timedOut.current = undefined;
    const replaced = openMoveRef.current;
    // Not by another in-page change (more letters typed into the search while it is open): that one carries the box's text on.
    if (replaced?.kind === 'action' && next.kind !== 'action') replaced.onCancel?.();
    // A save started for the question being replaced must not resolve it over the new one (a window close asked while Save & continue was saving, #3526).
    if (replaced) {
      moveToken.current += 1;
      setResolving(false);
    }
    openMoveRef.current = next;
    moveUnder.current = projectNow.current;
    setPendingMove(next);
  };
  // Text kept from a save that failed late (#4540) is in memory only, so a close, a reload and a project switch ask before losing it. Text on screen is asked
  // about first, by its own question; this one has no Save, since the save has just failed.
  const askingKept = useRef<{ forClose: boolean; end: AbortController; onCancel?: () => void }>(undefined);
  const askKept = (run: () => void, onCancel?: () => void, forClose = false) => {
    const held = drafts.keptAll();
    if (held.length === 0) return run();
    const open = askingKept.current;
    if (open) {
      // A window close takes the place of another move's question, as it does of the others (#4769 ruling 5). A second press of the same move does nothing.
      if (open.forClose) return;
      if (!forClose) return onCancel?.();
      open.end.abort();
      open.onCancel?.();
    }
    const end = new AbortController();
    askingKept.current = { forClose, end, onCancel };
    void overlay
      .confirm(
        {
          title: 'Unsaved changes',
          body: keptSentence(held),
          confirmLabel: 'Discard & continue',
          confirmVariant: 'danger',
          cancelLabel: 'Keep editing',
          safeDefault: true,
        },
        end.signal,
      )
      .then((discard) => {
        // Replaced: the newer question has the answer.
        if (end.signal.aborted) return;
        askingKept.current = undefined;
        if (discard) {
          drafts.dropKept(held);
          // Text kept while the question was open was not named in it, so it is asked about on its own.
          askKept(run, onCancel, forClose);
        } else {
          onCancel?.();
          held[0]!.open();
        }
      });
  };
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const { forget: forgetTip } = useTips();
  // The engine panel: one panel for the app, opened from the header's
  // engine chip and from every pointer to the retired Tracks page.
  // The engine chip's state: the project's recording engine, REAPER by default.
  const engine = useRecordingEngine();
  const [checkChip, setCheckChip] = useState<HTMLElement | null>(null);
  const [enginePanelOpen, setEnginePanelOpen] = useState(false);
  const openEnginePanel = useCallback(() => setEnginePanelOpen(true), []);
  // A link inside the panel ("Open workspace" in Chapter links) moves to another page: the panel closes behind it. The one move
  // that keeps it open is the retired /tracks route's own redirect to Proof, which opened it (RetiredTracksRoute).
  const enginePanelPathRef = useRef(location.pathname);
  useEffect(() => {
    const previous = enginePanelPathRef.current;
    enginePanelPathRef.current = location.pathname;
    if (previous !== location.pathname && previous !== '/tracks') setEnginePanelOpen(false);
  }, [location.pathname]);
  const settingsActions = useRef<{ save: () => Promise<boolean>; discard: () => Promise<void> } | undefined>(undefined);
  const hasBootstrap = data !== undefined;
  // Settings drawn without a project (issue 3024). Once it is open in its own frame it stays in that frame until the narrator leaves `/settings`,
  // even if a project attaches meanwhile (a REAPER launch): swapping to the shell would remount the page and drop an unsaved edit and the open
  // category without asking. Back then goes to the shell.
  const noProject = data !== undefined && !data.projectFolder;
  const settingsFrameKept = useRef(false);
  const settingsFrame = location.pathname === '/settings' && (noProject || settingsFrameKept.current);
  // Back to the picker puts focus on its Settings button, where the narrator came from; the picker's own effect runs first, then this clears it.
  const cameFromSettings = useRef(false);
  useEffect(() => {
    settingsFrameKept.current = settingsFrame;
    if (settingsFrame) cameFromSettings.current = true;
    else cameFromSettings.current = false;
  }, [settingsFrame]);

  // Importing changes data that is deliberately held at the application
  // boundary (the active manuscript affects several pages).  Refresh this
  // payload in place instead of reloading the browser, which could interrupt
  // the completion dialog before its activity log is visible.
  // The project picker over the shell: the header's project name and the jump menu's "Switch project…" open it. It closes when a project is
  // chosen (the project folder changes) or on its own Back button.
  const [projectPickerOpen, setProjectPickerOpen] = useProjectPicker(data?.projectFolder);
  // The chooser replaces the whole shell, so going back builds it again and the control that opened the chooser is gone: focus would fall to <body>, and the next Tab to
  // "Skip to content". It lands on the page instead (#3416).
  const pickerWasOpen = useRef(false);
  useEffect(() => {
    if (projectPickerOpen) {
      pickerWasOpen.current = true;
      return;
    }
    if (!pickerWasOpen.current) return;
    pickerWasOpen.current = false;
    const active = document.activeElement;
    if (!active || active === document.body) focusPageMain();
  }, [projectPickerOpen]);
  // The bootstrap is the one statement of which project the app is on, and the chapter store is told from it (#3998). An answer is applied only when it is the
  // newest asked for and the store was not reset since it was asked (a project attach came in between: the answer may name the project before, and the
  // bootstrap the attach asks for follows it). The store is told in the same turn as the check, so a reset cannot slip in between the check and the telling.
  const studio = useStoreHandle();
  const bootstrapSeq = useRef(0);
  const bootstrapNow = useRef<Bootstrap | undefined>(undefined);
  // Whether the three DAW facts in `data` belong to the tool the project records with now. A "Record with" change makes them the previous tool's until
  // the read after it answers (the host makes them Audacity's link's for an Audacity project and REAPER's for any other), so the chip draws its neutral
  // "Not running" meanwhile, and for good if that read fails (the failure is toasted), never one tool's name over the other's facts.
  const [dawFactsKnown, setDawFactsKnown] = useState(true);
  // While they are not known (the read after the change is slow, failed or never answers) a REAPER project's chip reads what the project's choice says
  // about REAPER, which is also what Settings' pill is made from, so the chip never keeps a placeholder that Settings contradicts.
  const reaperFromChoice = !dawFactsKnown && projectChoice?.hasProject === true && projectChoice.daw === 'REAPER' ? projectChoice : undefined;
  const chipFacts = reaperFromChoice
    ? { linked: reaperFromChoice.linkedFile !== null, reachable: reaperFromChoice.reachable, matches: reaperFromChoice.state === 'connected' }
    : { linked: data?.dawFileLinked ?? false, reachable: data?.dawReachable ?? false, matches: data?.dawProjectMatches ?? false };
  const refreshBootstrap = useCallback(async () => {
    const mine = ++bootstrapSeq.current;
    const generation = studio.generation();
    try {
      const next = await api.bootstrap();
      if (mine !== bootstrapSeq.current || studio.generation() !== generation) return;
      studio.setProject(next.projectFolder);
      setDiagnosticId(next.diagnosticId);
      setData((current) => keepFolderSpelling(current, next));
      setDataReadAt(Date.now());
      setDawFactsKnown(true);
    } catch (error) {
      if (mine !== bootstrapSeq.current) return;
      // Every caller runs this from an event or a `void`, so a failure has nowhere to go but the narrator.
      setNotice(describeApiError(error), 'error');
    }
  }, [api, setNotice, studio]);

  // The DAW's reachability and its open project are a live heartbeat, but bootstrap is a snapshot taken at startup: the navigation's pill,
  // Settings' DAW Integration and the engine panel read it, so it is read again whenever the DAW starts or stops answering and when the
  // window is focused again. One picture of the DAW for every panel, never one panel saying "reachable" while another says "not reachable".
  const bootstrapRef = useRef(data);
  bootstrapRef.current = data;
  useEffect(() => {
    let lastRead = 0;
    const again = () => {
      lastRead = Date.now();
      void refreshBootstrap();
    };
    // The app's DAW session is the one reader of the capability report; this follows its reports, each one once.
    let seen = dawSession.getState().caps;
    let checks = dawSession.getState().checkVersion;
    const unsubscribe = dawSession.subscribe(() => {
      // A Check again anywhere reads the host's facts too, whatever the report says.
      if (dawSession.getState().checkVersion !== checks) {
        checks = dawSession.getState().checkVersion;
        again();
      }
      const caps = dawSession.getState().caps;
      if (!caps || caps === seen) return;
      seen = caps;
      const held = bootstrapRef.current;
      if (held && caps.daw === 'REAPER' && caps.reachable !== held.dawReachable) again();
    });
    // An Audacity project's three facts are the Audacity link's (the host's Bootstrap), so they are read again when the link changes them.
    const unsubscribeAudacity = api.subscribeAudacityLink((link) => {
      const held = bootstrapRef.current;
      if (!held || !link.chosen) return;
      if (
        link.linked !== held.dawFileLinked ||
        (link.state === 'answering') !== held.dawReachable ||
        (link.openProject === 'linked') !== held.dawProjectMatches
      )
        again();
    });
    // "Record with" changed: the three facts above are the new tool's (the host's Bootstrap makes them the Audacity link's for an Audacity project and REAPER's for any other), so the chip never words one tool's state with the other's facts.
    const unsubscribeEngine = onEngineChanged(() => {
      // A read that started before the change would answer with the previous tool's facts: the read `again` starts makes it stale, and the facts are unknown until that one lands.
      setDawFactsKnown(false);
      again();
    });
    const onFocus = () => {
      if (bootstrapRef.current && Date.now() - lastRead > DAW_FACTS_FOCUS_MS) again();
    };
    window.addEventListener('focus', onFocus);
    return () => {
      unsubscribe();
      unsubscribeAudacity();
      unsubscribeEngine();
      window.removeEventListener('focus', onFocus);
    };
  }, [api, dawSession, refreshBootstrap]);

  // The one shared "link a REAPER project file" action behind the engine panel and Settings' DAW
  // category. Cancelling the dialog does nothing. Any .rpp links, in the project folder or elsewhere (the host's note says
  // where a file outside the folder is); only a file that is not an .rpp or is gone is refused, with its message. One
  // `usePendingAction` ref guards all three call sites at once, since the host's file dialog is native
  // and modal - a second press from any of them while it is open is refused, not just the button that shows it.
  const dawLink = usePendingAction();
  // The Booth's "Link the open project" asks through the same action (`LinkDawFileContext`), so it shares this guard and reads the same outcome.
  const linkDawFileOutcome = useCallback(
    async (): Promise<LinkOutcome> =>
      (await dawLink.run('link-daw', async () => {
        const began = currentProjectEpoch();
        const outcome = await linkOutcome(() => api.linkDawFile());
        if (outcome.kind === 'linked') {
          noteProjectLinked(api, began, outcome.path);
          await refreshBootstrap();
        }
        return outcome;
      })) ?? { kind: 'busy' },
    [api, dawLink, refreshBootstrap],
  );
  const linkDawFile = useCallback(async () => {
    const outcome = await linkDawFileOutcome();
    if (outcome.kind === 'refused') setNotice(outcome.message, 'error');
    else if (outcome.kind === 'failed') setNotice(describeApiError(outcome.error), 'error');
    else if (outcome.kind === 'linked') setNotice(outcome.note ? `REAPER project linked. ${outcome.note}` : 'REAPER project linked.');
  }, [linkDawFileOutcome, setNotice]);

  // Read through a ref: `navigate` changes with the address, and the startup read runs once.
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const daw = usePort('daw');
  const dawRef = useRef(daw);
  dawRef.current = daw;
  // Startup verifies the host and then loads its bootstrap payload.
  useEffect(() => {
    let active = true;
    let loaded = false;
    let failed = false;
    const load = async () => {
      try {
        const ready = await api.ready();
        if (ready.apiVersion !== DESKTOP_HOST_API_VERSION) throw new Error(`Desktop host API version ${ready.apiVersion} is incompatible with this UI.`);
        if (active) setDiagnosticId(ready.diagnosticId);
        const next = await api.bootstrap();
        if (active) {
          loaded = true;
          // A take of this app's still running when the page loads (the page was reloaded): it is taken back, and its chapter opened in the Booth (#4769).
          // Only while the DAW may still record it: the host can hold the chapter of a take whose end it never heard.
          const chapter = next.takeChapterId;
          if (chapter) noteHostTake();
          if (chapter)
            void dawIdle(dawRef.current).then((idle) => {
              if (idle || !active) return;
              claimHostTake(chapter, next.projectFolder, dawRef.current);
              if (routePath() !== '/companion') navigateRef.current(addressPath({ page: 'booth', target: { chapter } }), { replace: true });
            });
          setDiagnosticId(next.diagnosticId);
          setData((current) => keepFolderSpelling(current, next));
          setDataReadAt(Date.now());
        }
      } catch (error) {
        // A payload that did not match its schema says so in plain words and keeps the technical text for "Copy details"
        // the client has already written it to the host log, so it is not reported a second time.
        const wire = isWireError(error);
        const message = apiErrorMessage(error);
        if (!wire) void api.reportClientDiagnostic('bootstrap_failed', message).catch(() => {});
        failed = true;
        if (active) {
          setStartup('error');
          setStartupError(message);
          setStartupDetails(wire ? error.details() : undefined);
        }
      }
    };
    const clientError = (event: ErrorEvent) => void api.reportClientDiagnostic('window_error', event.message).catch(() => {});
    const rejection = (event: PromiseRejectionEvent) => void api.reportClientDiagnostic('unhandled_rejection', String(event.reason)).catch(() => {});
    window.addEventListener('error', clientError);
    window.addEventListener('unhandledrejection', rejection);
    void load();
    const timeout = window.setTimeout(() => {
      if (active && !loaded && !failed) {
        setStartup('timeout');
        setStartupError('The desktop host did not respond within 10 seconds.');
      }
    }, 10_000);
    return () => {
      active = false;
      window.clearTimeout(timeout);
      window.removeEventListener('error', clientError);
      window.removeEventListener('unhandledrejection', rejection);
    };
  }, [retryKey, api]);

  // Transcript state arrives through one native Wails event subscription.
  useEffect(() => {
    if (!hasBootstrap) return;
    return api.subscribeTranscript((transcript) => setData((current) => (current ? { ...current, transcript } : current)));
  }, [api, hasBootstrap]);

  // The host tells the narrator what it did on their behalf, such as keeping a file it could not read.
  useEffect(() => {
    if (!hasBootstrap) return;
    return api.subscribeNotices(setNotice);
  }, [api, hasBootstrap, setNotice]);

  // A host job that ends is announced from here, so leaving the page that started it loses nothing. The same
  // event decides whether it is also worth an OS notification (only while the window is unfocused): document.hasFocus() is read fresh for each job,
  // here, because it is the webview's to know, not the host's.
  // No sound or toast interrupts a take: a toast that would fire while the
  // booth is recording queues here instead - `queuedAnnouncements` - and is shown once `boothRecording` clears
  // (below). The OS notification above is untouched; it only ever fires while the window is unfocused anyway.
  const navCounts = useNavCounts(location.pathname, hasManuscript);
  const boothRecording = useBoothRecording(location.pathname === '/booth');
  const boothRecordingRef = useRef(boothRecording);
  boothRecordingRef.current = boothRecording;
  const pathnameRef = useRef(location.pathname);
  pathnameRef.current = location.pathname;
  const queuedAnnouncements = useRef<{ text: string; tone: ToastTone; follow?: JobEndFollow; durationMs?: number }[]>([]);
  // A job-end toast may carry one button that takes the narrator to what the job made (the scan's new suggestions).
  const announce = useCallback(
    ({ text, tone, follow, durationMs }: { text: string; tone: ToastTone; follow?: JobEndFollow; durationMs?: number }) =>
      setNotice(
        text,
        tone,
        follow && { label: follow.label, onAction: () => guardedNavigateRef.current(follow.to, { state: follow.state, write: true }) },
        undefined,
        durationMs,
      ),
    [setNotice],
  );
  useEffect(() => {
    if (!hasBootstrap) return;
    return api.subscribeJobEnded((event) => {
      // An import the narrator closed before it answered (#4940): its end is said here, once, and the pages read the new manuscript.
      const left = event.kind === 'manuscript_import' ? endImport(event) : undefined;
      if (left) {
        if (event.outcome === 'success') left.onImported();
        void refreshBootstrap();
      }
      const announcement = toastForJobEnd(event, pathnameRef.current, Boolean(left));
      if (announcement) {
        if (shouldQueueJobEndAnnouncement(announcement, boothRecordingRef.current)) queuedAnnouncements.current.push(announcement);
        else announce(announcement);
      }
      if (shouldNotifyForJobEnd(event, document.hasFocus())) {
        const { title, body } = notificationForJobEnd(event);
        void api.systemNotify(event.kind, title, body);
      }
    });
  }, [api, hasBootstrap, setNotice, announce, refreshBootstrap]);
  useEffect(() => {
    if (boothRecording || queuedAnnouncements.current.length === 0) return;
    const queued = queuedAnnouncements.current;
    queuedAnnouncements.current = [];
    for (const announcement of queued) announce(announcement);
  }, [boothRecording, announce]);

  // A check the app makes on its own found a release newer than this build: the narrator is told once, and Settings > About
  // and updates says the rest. Nothing is downloaded until they ask.
  useEffect(() => {
    if (!hasBootstrap) return;
    return api.subscribeUpdate((status) => {
      if (status.available) setNotice(`Version ${status.available.version} is available. See Settings, App & updates.`);
    });
  }, [api, hasBootstrap, setNotice]);

  // Live events that do not match their schema are dropped and counted; after a run of them the page on screen may be
  // out of date, and the narrator is told once instead of being left with a page that silently stopped updating.
  useEffect(() => {
    if (!hasBootstrap) return;
    return api.subscribeLiveUpdateHealth(() => setNotice(LIVE_UPDATES_DEGRADED));
  }, [api, hasBootstrap, setNotice]);

  // What a page opened for the project that was open (a question, a dialog, a slide-over) is closed when the project changes: confirming it would act on that project's chapter. It
  // closes when the host says it attached (below) and again when the new project's data arrives, so a layer opened between the two, while the page still shows the old project,
  // does not outlive it either. Text typed into a closed dialog is gone, so the narrator is told why it went.
  const closeProjectDialogs = useCallback(() => {
    // What is on screen now: layers the overlay service holds, and those a page draws from its own state (they go with the page's remount a moment later, so this is the last time they can be counted).
    const showing = document.querySelectorAll(OPEN_LAYER_SELECTOR).length;
    const focusWasInside = document.activeElement instanceof HTMLElement && document.activeElement.closest(OPEN_LAYER_SELECTOR) !== null;
    const closed = overlay.dismissDialogs();
    // The audio engine panel lists the old project's chapter links; it closes with the rest.
    setEnginePanelOpen(false);
    if (Math.max(showing, closed) > 0) overlay.toast('The project changed, so what was open was closed.', { topic: 'project-changed-closed' });
    // A layer a page draws from its own state goes with the page's remount and takes focus with it (to the document body, one Tab from "Skip to content"): focus goes to the page, as it does for the layers the service holds.
    if (focusWasInside) {
      requestAnimationFrame(() => {
        const active = document.activeElement;
        if (!active || active === document.body) document.getElementById('main-content')?.focus({ preventScroll: true });
      });
    }
  }, [overlay]);
  const shownProject = useRef(data?.projectFolder);
  useEffect(() => {
    const before = shownProject.current;
    if (before === data?.projectFolder || (before !== undefined && data?.projectFolder !== undefined && isSameProject(before, data.projectFolder))) return;
    shownProject.current = data?.projectFolder;
    // The first bootstrap names a project; it is not a change from one (a layer the narrator opened while the app was still loading, the jump menu, is still theirs).
    if (before !== undefined) {
      closeProjectDialogs();
      forgetTypedWords();
    }
  }, [data?.projectFolder, closeProjectDialogs]);

  // The address of a page names a chapter of the project it was written under (`?chapter=`, `/editing/:chapterId`, `#file=`). After a project change it is cut back to the page
  // before the new project's page mounts, so that page opens on its own remembered chapter and never writes the old project's as its own (#4059). The project is stamped into
  // the history entry's own state, which the router commits with the location: a reload or a Back onto an older entry brings it back as `location.state.project`. An entry with
  // no stamp (a typed fragment, the first entry before the bootstrap answered) is the open project's own. Judged in render: `shownProject` above is an effect, after the new
  // page has mounted.
  const project = data?.projectFolder;
  // The router's `location.state` does not follow a stamp written afterwards, so the entry on screen keeps the project it was first rendered under here.
  const shownUnder = useRef<{ key: string; project: string; idx: unknown } | undefined>(undefined);
  const navigationType = useNavigationType();
  // Read as the address changes, when history stands on its entry: a render while a stopped pop is being put back must not see another.
  const entryKey = useMemo(() => `${historyIdx()}:${location.key}`, [location]);
  const owner = shownUnder.current?.key === location.key ? shownUnder.current.project : (location.state as { project?: unknown } | null)?.project;
  const bareAddress = addressWithoutProject(location);
  const addressStale =
    typeof owner === 'string' &&
    isOtherProject(owner, project) &&
    (bareAddress.pathname !== location.pathname || bareAddress.search !== location.search || bareAddress.hash !== location.hash);
  // While the address is the other project's, the page is drawn at once on its own page with no chapter in the address (it opens on its own remembered one), whatever the router
  // still holds; the cut then makes the real address the same. Always the provider, so the page does not remount when the address is cut.
  // History ahead of the location on screen is a move waiting in a transition: a page drawn now would write over it (the Booth sets its chapter in the address), so it waits for
  // the move. A page's own replace is ahead too, but on the same entry (same index), and is no reason to wait.
  const historyMoved = historyHoldsMove(window.history.state as HistoryEntryState, location.key, shownUnder.current);
  const routedLocation = useMemo(
    () => ({
      location: addressStale ? { ...location, pathname: bareAddress.pathname, search: bareAddress.search, hash: bareAddress.hash } : location,
      navigationType,
    }),
    [addressStale, location, navigationType, bareAddress.pathname, bareAddress.search, bareAddress.hash],
  );
  useLayoutEffect(() => {
    if (project === undefined || addressStale) return;
    // Only the entry on screen is stamped: history can be ahead of it while a move waits in a transition.
    const state = window.history.state as { key?: string; idx?: unknown; usr?: { project?: unknown } } | null;
    const onScreen = !historyHoldsMove(state, location.key, shownUnder.current);
    if (shownUnder.current?.key !== location.key) shownUnder.current = { key: location.key, project, idx: onScreen ? state?.idx : undefined };
    if (onScreen && state?.usr?.project !== project) window.history.replaceState({ ...state, usr: { ...state?.usr, project } }, '');
  });
  // Every entry the router writes is stamped with the project open at that moment, by the call that writes it. A page of the project that was open can write its address (the Booth's
  // chapter) after the window has moved on to another one, and the router commits that entry late: stamped afterwards it would be taken for the new project's (a fast A, B, A switch).
  useLayoutEffect(() => {
    bootstrapNow.current = data;
  });
  useEffect(() => {
    const own = { push: window.history.pushState, replace: window.history.replaceState };
    const stamped = (write: typeof window.history.pushState) =>
      function (this: History, state: unknown, unused: string, url?: string | URL | null) {
        const router = state as { key?: unknown; usr?: { project?: unknown } } | null;
        const open = bootstrapNow.current?.projectFolder;
        const marked = router !== null && typeof router === 'object' && 'key' in router && open !== undefined && typeof router.usr?.project !== 'string';
        return write.call(this, marked ? { ...router, usr: { ...router.usr, project: open } } : state, unused, url);
      };
    window.history.pushState = stamped(own.push);
    window.history.replaceState = stamped(own.replace);
    return () => {
      window.history.pushState = own.push;
      window.history.replaceState = own.replace;
    };
  }, []);
  // A page can move (the Booth writing its chapter) between a held Back and its restore, while history is still on the entry behind: written then, it replaces that
  // entry and the page's own never gets it. The move waits for the restore (#4317).
  const { navigator } = useContext(UNSAFE_NavigationContext);
  const drawnKey = useRef(location.key);
  useLayoutEffect(() => {
    drawnKey.current = location.key;
  }, [location.key]);
  useEffect(() => {
    const own = { push: navigator.push, replace: navigator.replace };
    const whenBack =
      <Args extends unknown[]>(move: (...args: Args) => void) =>
      (...args: Args) => {
        if (popGuard.swallow) popGuard.held.push(() => move(...args));
        else move(...args);
      };
    // A push to the address history is already on adds nothing to go back to (#3799). While that entry is not drawn yet it is the second click of a double click, on a button
    // still on screen, and it is dropped: a replace would be all React sees of the two, and Forward would be offered with nothing ahead. Drawn, it replaces the entry.
    const push: typeof own.push = (to, state, options) => {
      if (new URL(navigator.createHref(to), window.location.href).href !== window.location.href) return own.push(to, state, options);
      const key = (window.history.state as { key?: string } | null)?.key;
      if (key !== undefined && key !== drawnKey.current) return;
      own.replace(to, state, options);
    };
    navigator.push = whenBack(push);
    navigator.replace = whenBack(own.replace);
    return () => {
      navigator.push = own.push;
      navigator.replace = own.replace;
    };
  }, [navigator]);
  // History put back by the popstate guard commits nothing in the router, so a cut skipped while it was away asks to run again.
  const [historyRestores, setHistoryRestores] = useState(0);
  useEffect(() => {
    const again = () => setHistoryRestores((count) => count + 1);
    window.addEventListener(HISTORY_RESTORED, again);
    return () => window.removeEventListener(HISTORY_RESTORED, again);
  }, []);
  useEffect(() => {
    // History ahead of the location on screen is a move waiting in a transition: a replace now would write over it. The page stays held, and the effect runs again with the
    // location that commits (a new object even when history returns to the same entry).
    const state = window.history.state as { key?: string } | null;
    if (addressStale && historyAllowsCut(state, location.key, shownUnder.current))
      navigate({ pathname: bareAddress.pathname, hash: bareAddress.hash }, { replace: true, state: { project } });
  }, [addressStale, historyRestores, navigate, location, bareAddress.pathname, bareAddress.hash, project]);

  // Wails forwards a second REAPER launch to the existing native window. The
  // host replaces project-scoped services only after proving it is idle, then
  // this one subscription refreshes the shared application bootstrap.
  useEffect(() => {
    if (!hasBootstrap) return;
    return api.subscribeProjectAttach((state) => {
      // Entries from the project that was open before this switch stay behind the new floor: they
      // would open this project's pages with the previous project's data, so Back stops here.
      if (state.attached) {
        // What an Undo toast offered was about the project that was open; its journal entries are cleared, and the ones without an entry go here.
        overlay.dismissUndo();
        // A question or dialog a page opened for the project that was open (the Editor's cut question, a milestone form) is about its chapters: confirming it would act on them in the new project.
        closeProjectDialogs();
        history.resetFloor();
        // After this turn: the store's own listener resets it on the same event, in whichever order the two were subscribed, and the answer is judged against the reset.
        queueMicrotask(() => void refreshBootstrap());
      } else if (state.reason && !attachRefusalClaimed()) {
        // A dialog that writes the reason in its own alert (the Booth's connect dialog) claims it, so it is not toasted over the page as well.
        setNotice(state.reason, 'error');
      }
    });
  }, [api, hasBootstrap, history, overlay, refreshBootstrap, setNotice, closeProjectDialogs]);

  useEffect(() => {
    if (!hasBootstrap) return;
    const cssName: Record<string, string> = {
      color_character: '--character',
      color_location: '--place',
      color_organization: '--org',
      color_lore: '--lore',
      color_item: '--item',
      color_event: '--event',
      color_needs_review: '--review',
      color_note: '--note',
    };
    void api
      .settingsForScope('project')
      .then((settings) =>
        [...(settings.ManuscriptGuide || []), ...(settings.Manuscript || [])].forEach((field) => {
          const variable = cssName[field.key];
          if (variable && field.effectiveValue) document.documentElement.style.setProperty(variable, `#${field.effectiveValue.replace('#', '')}`);
        }),
      )
      .catch(() => {});
  }, [api, hasBootstrap]);

  // The mouse's back and forward buttons: `mousedown` also calls `preventDefault` to stop WebView2 acting on the press
  // itself (unverified on Windows), `mouseup` is where the app actually moves, like a browser's own button-4/5
  // handling. With something over the page they close it instead (#4771).
  useEffect(() => {
    const onMouseButton = (event: MouseEvent) => {
      if (event.button !== 3 && event.button !== 4) return;
      event.preventDefault();
      // The press is Back's alone: a popup must not also take it for a press outside and close before the release is heard.
      event.stopPropagation();
      if (event.type !== 'mouseup' || tooSoon() || layerTakesStep()) return;
      if (event.button === 3) guardedBackRef.current();
      else guardedForwardRef.current();
    };
    const onPointer = (event: PointerEvent) => {
      if (event.button === 3 || event.button === 4) event.stopPropagation();
    };
    window.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('mousedown', onMouseButton, true);
    window.addEventListener('mouseup', onMouseButton, true);
    return () => {
      window.removeEventListener('pointerdown', onPointer, true);
      window.removeEventListener('mousedown', onMouseButton, true);
      window.removeEventListener('mouseup', onMouseButton, true);
    };
  }, []);

  // Alt+Left/Right, the keyboard's Browser Back/Forward keys and Cmd+[ / Cmd+] on macOS are `nav.back` and
  // `nav.forward`, `global` commands in the registry. They run from a popup too (`throughLayers`), and close it.
  useCommand(
    'nav.back',
    () => {
      if (!tooSoon() && !layerTakesStep()) guardedBackRef.current();
    },
    true,
    claimOverLayer,
  );
  useCommand(
    'nav.forward',
    () => {
      if (!tooSoon() && !layerTakesStep()) guardedForwardRef.current();
    },
    true,
    claimOverLayer,
  );
  // Zoom: Ctrl+=/-/0 (and the numpad equivalents) run the same steps as the jump menu's zoom commands, and do nothing while a modal is open, like Back/Forward.
  useCommand('zoom.in', () => {
    if (!isModalOpen()) void zoom.zoomIn();
  });
  useCommand('zoom.out', () => {
    if (!isModalOpen()) void zoom.zoomOut();
  });
  useCommand('zoom.reset', () => {
    if (!isModalOpen()) void zoom.reset();
  });
  // The "?" shortcut sheet: a `global` command mounted here, alongside
  // Back/Forward, since both are always-available app-level commands rather than a feature's own.
  useCommand('help.shortcuts', () => setShortcutsOpen(true));
  const saveProject = useSaveShortcut();

  // The jump menu, the history panel and "Go to <page>" / "Go to <chapter>". The chapters are the store's `chapters` slot:
  // loaded when a manuscript arrives or the project changes, stale on `job:ended`, and a failed read keeps the last list ("a failure never
  // replaces a cached value"), where the local state emptied it.
  const projectFolder = data?.projectFolder;
  // `refreshBootstrap` tells the store which project each answer names; the first bootstrap, read outside it, is told here.
  const startupConfirmed = useRef(false);
  useEffect(() => {
    // The startup bootstrap names the project the app is on, and confirms it even where a reader already named it (a project attached before the first answer). Once: a later `data`
    // (a transcript event, an attach in progress) is not the host's answer to anything, and must not confirm the project that is being left.
    if (!data || startupConfirmed.current) return;
    startupConfirmed.current = true;
    if (studio.project() === undefined || studio.unheard()) studio.setProject(data.projectFolder);
  }, [studio, data]);
  useEffect(() => {
    if (hasManuscript) void studio.ensure('chapters').catch(() => {});
  }, [studio, hasManuscript, projectFolder]);
  const slotChapters = useStudio((state) => state.slots.chapters);
  const chapters = hasManuscript && !noProject ? (slotChapters ?? NO_CHAPTERS) : NO_CHAPTERS;
  const guardedNavigateRef = useRef<(next: string, options: MoveOptions) => void>(() => {});
  // Opening the project picker draws it in place of the shell, which takes the page down: it is an exit like any other, so a page's leave guard asks
  // first (the Booth while a take records or a start is out). Set below, where the guard's answer is read.
  const guardedPickerRef = useRef<(settled?: boolean) => void>(() => {});
  const openProjectPicker = () => guardedPickerRef.current();
  // A jump-menu move closes the project picker drawn over the project. When the address changes, the path effect below closes it once the move
  // has landed (closing first mounts the old page again, and the Booth rewrites its own address, undoing the move). When it stays the same (a
  // chapter is only a `#` change, and "Go to" the page under the picker changes nothing), nothing else would close it, so it closes here.
  const jumpTo = (path: string) => {
    if (path.split(/[?#]/)[0] === location.pathname) setProjectPickerOpen(false);
    guardedNavigateRef.current(path, { write: true });
  };
  // Ctrl+, opens Settings from any page; the page then offers Back to the page the narrator left.
  /**
   * The page asked for is the one on screen: asking for it only closes what was asked from, so what it shows and the history stay (#4642). The address itself is
   * compared: a chapter's Proof is a page of its own, and an address that is not found is none. Only Editing carries its chapter in the address.
   */
  const alreadyOpen = (page: string): boolean => {
    const here = location.pathname;
    if (here !== page && !(page === '/editing' && /^\/editing\/[^/]+$/.test(here))) return false;
    setProjectPickerOpen(false);
    return true;
  };
  const openSettings = () => {
    if (alreadyOpen('/settings')) return;
    settingsOrigin.markLink();
    jumpTo(addressPagePath('settings'));
  };
  useCommand('nav.settings', () => {
    if (isModalOpen()) return;
    openSettings();
  });
  const goToScriptRef = useRef<(chapter: string) => void>(() => {});
  useGoToCommands({
    // With no project only Settings works: every other page, every chapter and "Switch project…" would lead nowhere the picker is not already.
    pages: shellPages({ hasManuscript, dawFileLinked: data?.dawFileLinked ?? false }).filter((page) => !noProject || page.id === '/settings'),
    chapters,
    go: (target) => {
      if (target.kind === 'page') {
        if (!alreadyOpen(target.id)) jumpTo(target.id);
      } else {
        if (location.pathname === '/script') setProjectPickerOpen(false);
        goToScriptRef.current(target.id);
      }
    },
  });
  // "Switch project…" has no key, so it is a provided command, not a catalogue row: it opens the same picker as the header's project name.
  useEffect(
    () =>
      registerCommandProvider(() =>
        noProject || projectPickerOpen
          ? []
          : [{ id: 'project.switch', group: 'Go to', label: 'Switch project…', hint: 'Open the project picker', run: () => guardedPickerRef.current() }],
      ),
    [noProject, projectPickerOpen],
  );
  // A move to another page (a "Go to" row, Ctrl+,) while the picker covers the project would land out of sight, so it closes the picker.
  useEffect(() => setProjectPickerOpen(false), [location.pathname, setProjectPickerOpen]);
  const dawName = () => (dawKind ? dawShortName(dawKind) : 'the DAW');
  const openHistory = () => {
    const press = location.pathname === '/booth' ? keymap['booth.focused.press']?.[0] : undefined;
    openHistoryPanel(overlay, journal, dawName, press && gestureKeys(press));
  };
  const undoLast = async () => {
    // Named at the press: a change made while the DAW answers must not become the one undone (#3752).
    const newest = journal.newest();
    const result = newest ? await journal.undo(newest.id) : await journal.undoLast();
    // Said, as every undo is (`sayUndone`, #4246: one wording for the toast's Undo, the keys and History); a refusal says why in a toast.
    if (result.ok) overlay.sayUndone(newest?.label ?? 'the last change', newest?.id);
    else overlay.sayUndoRefused(result.refusal.reason);
  };
  // What the jump menu's catalogue rows run: the same actions as the keys and the header's buttons. A page's own command stays its own.
  const shellCommands = useRef<Record<string, () => void>>({});
  shellCommands.current = {
    // The jump menu closes itself first, so there is no layer to close here.
    'nav.back': () => void (tooSoon() || guardedBackRef.current()),
    'nav.forward': () => void (tooSoon() || guardedForwardRef.current()),
    'nav.settings': openSettings,
    'zoom.in': () => void zoom.zoomIn(),
    'zoom.out': () => void zoom.zoomOut(),
    'zoom.reset': () => void zoom.reset(),
    'help.shortcuts': () => setShortcutsOpen(true),
    'project.save': saveProject,
    'history.open': openHistory,
    'undo.last': () => void undoLast(),
    'companion.open': () => jumpTo('/companion'),
  };
  // The catalogue commands the shell runs that can be off now, with the sentence the jump menu shows beside them (the header's buttons used to carry these).
  const shellDisabledReasons = (): Record<string, string> => {
    const off: Record<string, string> = {};
    if (noProject) off['companion.open'] = NO_PROJECT_REASON;
    if (!history.canGoBack) off['nav.back'] = 'No earlier page in this project';
    if (!history.canGoForward) off['nav.forward'] = 'No later page yet';
    if (!journalRows || journalRows.length === 0) off['undo.last'] = 'Nothing to undo';
    if (!zoom.canZoomIn) off['zoom.in'] = 'Already at the largest size';
    if (!zoom.canZoomOut) off['zoom.out'] = 'Already at the smallest size';
    if (zoom.percent === 100) off['zoom.reset'] = 'Already 100%';
    return off;
  };
  const openJump = (initialTerm?: string, initialGroup?: string, scope?: 'page') =>
    void openJumpMenu({
      keymap,
      runCommand: (id) => shellCommands.current[id]?.(),
      initialTerm,
      initialGroup,
      scope,
      disabledReasons: shellDisabledReasons,
      service: overlay,
    });
  useCommand('jump.open', () => {
    if (!isModalOpen()) openJump();
  });
  // Ctrl+F: the same menu searching only what the page offers (its items and its text); a page that offers nothing opens the whole menu.
  useCommand('jump.page', () => {
    if (!isModalOpen()) openJump(undefined, undefined, 'page');
  });
  useCommand('history.open', () => {
    if (!isModalOpen()) openHistory();
  });
  // F6: to the newest toast's first button, over a dialog too (Tab already routes between a dialog and the toasts).
  useCommand('toasts.focus', () => void focusToasts());
  useCommand('toasts.leave', () => void focusPreviousToast());
  useCommand('companion.open', () => {
    if (!isModalOpen()) guardedNavigateRef.current('/companion', { write: true });
  });
  // The History panel says Ctrl Z "undoes the newest change", so it is the one layer Ctrl+Z reaches through; any other dialog keeps it out.
  const onlyHistoryOpen = () => {
    const { dialogs } = overlay.getSnapshot();
    return dialogs.length > 0 && dialogs.every((entry) => entry.kind === 'slideOver' && entry.spec.kind === 'slideOver' && entry.spec.title === HISTORY_TITLE);
  };
  useCommand('undo.last', () => {
    // A popover is no question: the bookmark's editor, say, leaves the key working from a box nothing was typed in (#4695).
    const held = document.querySelector('[role="dialog"]:not([data-popover-popup]), [role="alertdialog"]');
    if (!held || onlyHistoryOpen()) void undoLast();
  });
  // The jump menu's own commands: Settings categories, Import and Replace manuscript, the theme, fixed zoom steps and a labelled Undo.
  useShellCommands({
    hasManuscript,
    // No `isModalOpen()` guard: these run from a jump-menu row, and the menu is still in the document while its row runs (#2792).
    hasProject: !noProject,
    openSettings: (categoryId) => {
      settingsOrigin.markLink();
      jumpTo(categoryId ? `${addressPagePath('settings')}#category-${categoryId}` : addressPagePath('settings'));
    },
    importManuscript: () => jumpTo('/'),
    darkTheme: theme.resolved === 'dark',
    toggleTheme,
    openSameWords,
    zoomPercent: zoom.percent,
    setZoom: (factor) => void zoom.setLevel(factor),
    undoLabel: journalRows?.[0]?.label,
    undoKey: commandKey(keymap, 'undo.last').keys.join(' '),
    undo: () => void undoLast(),
  });
  // The menu on empty space in <main> (the mock's page menu, `app/context.ts`): Go to with the current page checked, the jump menu, Search this page, and View.
  const contextTail = [
    { key: 'jump', label: 'Jump menu…', ...menuKey(keymap, 'jump.open'), onSelect: () => openJump() },
    { key: 'search', label: 'Search this page', ...menuKey(keymap, 'jump.page'), onSelect: () => openJump(undefined, undefined, 'page') },
  ] satisfies ContextMenuItem[];
  const contextMenu = {
    fallback: (): ContextMenuItem[] => [
      {
        key: 'go-to',
        label: 'Go to',
        onSelect: () => undefined,
        submenu: shellPages({ hasManuscript, dawFileLinked: data?.dawFileLinked ?? false }).map((page) => ({
          key: `go-${page.id}`,
          label: page.label,
          checked: isActivePath(location.pathname, page.id),
          unavailable: page.disabledReason,
          onSelect: () => guardedNavigateRef.current(page.id, { write: true }),
        })),
      },
      ...contextTail,
      {
        key: 'view',
        label: 'View',
        onSelect: () => undefined,
        submenu: [
          {
            key: 'zoom-in',
            label: 'Zoom in',
            ...menuKey(keymap, 'zoom.in'),
            unavailable: zoom.canZoomIn ? undefined : 'Already at the largest size',
            onSelect: () => void zoom.zoomIn(),
          },
          {
            key: 'zoom-out',
            label: 'Zoom out',
            ...menuKey(keymap, 'zoom.out'),
            unavailable: zoom.canZoomOut ? undefined : 'Already at the smallest size',
            onSelect: () => void zoom.zoomOut(),
          },
          {
            key: 'zoom-reset',
            label: 'Reset zoom',
            ...menuKey(keymap, 'zoom.reset'),
            unavailable: zoom.percent === 100 ? 'Already 100%' : undefined,
            onSelect: () => void zoom.reset(),
          },
          { key: 'theme', label: theme.resolved === 'dark' ? 'Use the light theme' : 'Use the dark theme', onSelect: toggleTheme },
        ],
      },
    ],
    tail: contextTail,
  };

  // What the page shown holds that leaving would drop: Settings' edited fields (only on Settings, whose flag outlives the page), or any editor's draft.
  const settingsHeld = location.pathname === '/settings' && settingsDirty;
  // Read when asked, not from the last render: a box that saves on blur reports its edit a moment after the focus left it, and a click that follows at once
  // must still find it (#3404).
  const pageHolds = () => settingsHeld || drafts.heldNow().length > 0;
  popGuard.dirty = pageHolds;
  const journalRef = useRef(journal);
  journalRef.current = journal;
  // A window close or a reload leaves the page, not just the route, so no in-app question can ask: the engine's own prompt is the only one, and it asks only while the
  // page holds what the in-app question would ask about (Settings' edited fields or an editor's draft), read when the event comes (#3455).
  useEffect(() => {
    const ask = (event: BeforeUnloadEvent) => {
      // A take of this app's running or starting is asked about too (#4769).
      if (
        !popGuard.dirty() &&
        drafts.keptAll().length === 0 &&
        !appTakeClaimed() &&
        leftTakeChapter() === undefined &&
        journalRef.current.peekLeave(TO_CLOSE) === 'allow'
      )
        return;
      event.preventDefault();
      // Older engines show the prompt only when a string is assigned; the text is the engine's own, never this one.
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `keptAll` reads a ref and never changes.
  }, []);
  popGuard.isOwnPop = history.isOwnPop;
  useEffect(() => {
    document.addEventListener('input', noteTyping, true);
    return () => document.removeEventListener('input', noteTyping, true);
  }, []);
  useEffect(() => {
    popGuard.ask = (direction) => openMove({ kind: 'delta', direction });
    popGuard.leaveHeld = () => journal.checkLeave('') !== 'allow';
    popGuard.askLeave = (direction, settled) => attemptDeltaRef.current(direction, true, settled);
    notePageIdx();
    return () => {
      popGuard.ask = null;
      popGuard.askLeave = null;
      popGuard.leaveHeld = () => false;
      popGuard.dirty = () => false;
      forgetSteps();
    };
  }, [journal]);
  // The registry's two hooks into the shell: a change inside a page that would drop a draft asks first, and a link that leaves the page takes the guarded move.
  const askRef = useRef<(run: () => void, options?: AskOptions) => void>(() => {});
  askRef.current = (run, options) => {
    // A change made from the box being typed in (the Settings search) leaves the focus where it is: blurring it would stop the typing.
    // Once: a field that takes the focus back on blur must not keep the question from ever opening (and, on a close, the window from ever answering).
    if (options?.settle !== false && !options?.settled && settleFocusedField(options?.forClose)) {
      setTimeout(() => askRef.current(run, { ...options, settled: true }), SETTLE_MS);
      return;
    }
    // A change inside the page is not leaving it (council, #4529): the question says "before you continue?", or names the change. A window close is leaving.
    const before = options?.before ?? (options?.forClose ? undefined : 'you continue');
    const go = options?.forClose ? () => askKept(run, options.onCancel, true) : run;
    if (pageHolds()) openMove({ kind: 'action', run: go, before, onCancel: options?.onCancel, forClose: options?.forClose });
    else go();
  };
  // Closing the window while a draft is held (#3526) or a take runs (#4769): the host cancels the close and asks the page to put the question; see
  // useWindowClose. Open popovers, menus and lists close first, as their Escape would, so none lies over a question. The take is asked about first, then
  // the unsaved text, never both at once; a second close meanwhile asks nothing new.
  const takeClaimed = useAppTakeClaimed();
  const askingTake = useRef(false);
  useWindowClose(api, pageHolds() || drafts.keptAll().length > 0 || takeClaimed, (run, options) => {
    if (askingTake.current) return sayStillStopping();
    // The close's own question about the text is already up: this press does nothing more. Any other question goes as Keep editing does,
    // so the take's is never over it (#4769 ruling 5).
    const open = openMoveRef.current;
    if (open?.kind === 'action' && open.forClose) return;
    if (open) cancelPendingMove();
    askingTake.current = true;
    void closeSoftLayers()
      .then(() => askTakeBeforeClose({ journal, overlay, daw, dawKind, taking: options.taking, starting: options.starting, stop: stopLeftTakeAndSave }))
      .catch((error: unknown) => {
        // Not knowing about a take, the narrator is asked; a window must never be impossible to close.
        logUi('ui.close', `The window close could not be asked about: ${error instanceof Error ? error.name : 'unknown'}.`);
        return overlay.confirm(uncheckedTakeSpec(recorderName(dawKind)));
      })
      // That question could not be shown either: the window closes.
      .catch(() => true)
      .then((go) => (go ? askRef.current(run, options) : options.onCancel()))
      .finally(() => (askingTake.current = false));
  });
  // A navigation drawer that was open closes a moment later and hands the focus back to its opener, outside the question, so the focus is put back inside it a
  // few times over the first moments, on the way to stay (#3404, and #3446 B2 for every variant).
  const questionOpen = pendingMove !== undefined;
  // An editor drawn above dialogs gets out of the question's way, keeping what it holds, and may come back once it has closed (#3464).
  useEffect(() => {
    if (questionOpen) drafts.asked();
    else drafts.stayed();
  }, [questionOpen, drafts]);
  // What was held went away while the question was open (an editor closed itself): there is nothing left to ask about or to lose, so the move goes on.
  const nothingLeftToAsk = pendingMove !== undefined && !resolving && !settingsHeld && drafts.heldNow().length === 0;
  // Nothing is held any more (a later save worked, or the text was discarded), so "did not save … still here" is no longer true (#5046).
  useEffect(() => {
    if (!settingsHeld && drafts.heldNow().length === 0) overlay.dismissTopic(SAVE_FAILED_TOPIC);
  }, [drafts, settingsHeld, overlay]);
  // A question asked under one project is dropped when the project changes: its move (a link to a chapter of that project, a page of it) is not the narrator's move in the other.
  useEffect(() => {
    if (!pendingMove || moveUnder.current === data?.projectFolder) return;
    cancelPendingMove(); // as Cancel does: an in-page change gives back what it took (the Settings search text), and the focus goes back
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read when the project changes.
  }, [data?.projectFolder]);
  useEffect(() => {
    if (!nothingLeftToAsk || !pendingMove || moveUnder.current !== data?.projectFolder) return;
    // A save that landed after the question stopped waiting for it is no fresh decision to go: the text is saved and the narrator stays (#3479).
    if (timedOut.current === moveToken.current) cancelPendingMove();
    else {
      resolvePendingMove(pendingMove);
      setPendingMove(undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the move is read when the question has just emptied.
  }, [nothingLeftToAsk]);
  useEffect(() => {
    if (!questionOpen) return;
    const focusKeep = () => {
      const question = document.querySelector<HTMLElement>('[role="alertdialog"]');
      if (!question || question.contains(document.activeElement)) return;
      // The way to stay is disabled while a save is in flight: then the first control that is still enabled, or the question itself, takes the focus (#3446 B-2).
      const target =
        question.querySelector<HTMLElement>('[data-stay-button]:not([disabled])') ?? question.querySelector<HTMLElement>('button:not([disabled])') ?? question;
      if (target === question && !question.hasAttribute('tabindex')) question.setAttribute('tabindex', '-1');
      target.focus();
    };
    const timers = [0, 60, 250, 600].map((ms) => setTimeout(focusKeep, ms));
    // Fixed timers are not enough on a slow machine: whenever the focus lands outside the question while it is open (the drawer's close handing it back to its
    // opener, a late focus move), it is put back at once, so Enter or Space cannot reopen the drawer over the question (#3446 D3).
    const rescue = (event: FocusEvent) => {
      const question = document.querySelector('[role="alertdialog"]');
      const target = event.target;
      if (
        !question ||
        !(target instanceof Node) ||
        question.contains(target) ||
        (target instanceof Element && target.closest('[role="dialog"], [role="alertdialog"]'))
      )
        return;
      focusKeep();
    };
    document.addEventListener('focusin', rescue);
    // A click on the backdrop drops the focus to <body>, which fires no focusin: after any pointer press, put it back inside the question (#3459 L1).
    // A touch tap is followed by the browser's compatibility mouse events, and the focus drops to <body> again with the last of them: look again after each (#3446 B-1).
    const afterPointer = () => {
      for (const ms of [0, 60, 250]) setTimeout(focusKeep, ms);
    };
    const pointerEvents = ['pointerup', 'mouseup', 'click'] as const;
    for (const type of pointerEvents) document.addEventListener(type, afterPointer, true);
    // The way to stay has the focus when the question opens, so a second Enter or Space from the press that asked would answer it at once and the narrator would
    // never see it. A key press on that button in the first 300 ms is an echo, not an answer (#3446 E7). A click is not touched: a mouse click is a decision.
    const openedAt = Date.now();
    const echo = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      // A key held down repeats long after the window: a repeat is never an answer, only a fresh press is. The window is measured on the events' own times, not on when
      // this runs: on a slow machine the handler of the press that asked can run long after it, and a second press 100 ms behind it is still an echo (#3446 E7).
      const echoOfAsk = event.timeStamp - popGuard.lastAskKeyAt < ECHO_MS;
      if (!event.repeat && !echoOfAsk && Date.now() - openedAt >= ECHO_MS) return;
      if (event.target instanceof Element && event.target.closest('[data-stay-button]')) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    for (const type of ['keydown', 'keyup'] as const) document.addEventListener(type, echo, true);
    return () => {
      timers.forEach(clearTimeout);
      document.removeEventListener('focusin', rescue);
      for (const type of pointerEvents) document.removeEventListener(type, afterPointer, true);
      for (const type of ['keydown', 'keyup'] as const) document.removeEventListener(type, echo, true);
    };
  }, [questionOpen]);
  const { setShell } = drafts;
  useEffect(() => {
    setShell({
      ask: (run, options) => askRef.current(run, options),
      go: (to, state, after) => guardedNavigateRef.current(to, { state, after, write: true }),
      lateFailure: (outcome) => {
        const message = 'error' in outcome ? notSaved(outcome.error) : saveVerdict({ saved: false, failed: outcome.failed, kept: [] }).message;
        overlay.toast(keptNote(message ?? 'Not saved.'), { tone: 'error', topic: SAVE_FAILED_TOPIC });
      },
      // The text is saved after all: "Saving is taking too long. What you typed is still here." would now be false (#3491 PB-2b).
      lateSuccess: () => overlay.dismissTopic(SAVE_SLOW_TOPIC),
    });
    return () => setShell(null);
  }, [setShell, overlay]);
  useEffect(notePageIdx, [location.key]);
  // The entries a fragment typed by hand makes all share the router's key `default`, so the route the pop guard compares against follows the hash too.
  useEffect(notePageRoute, [location.key, location.hash]);

  // Recovery for a `popstate` the app did not start (a mouse-button gesture WebView2 acts on
  // despite `preventDefault`, if that happens). The move already took effect; if it left
  // Settings dirty, push Settings back and ask, so the change is not lost silently. Leaving a Proof chapter view with
  // a run still resets the run either way.
  useEffect(() => {
    if (history.unexpectedPop) {
      const leftPathname = leftPathnameRef.current;
      history.clearUnexpectedPop();
      if (leftPathname === '/settings' && settingsDirty) {
        const landedAt = location.pathname + location.hash;
        navigate('/settings');
        openMove({ kind: 'path', path: landedAt, write: false });
      } else if (leavesCompareRun(leftPathname, location.pathname, transcriptPhaseRef.current)) {
        void api.transcriptReset().catch(() => {});
      }
    }
    if (prevPathnameRef.current !== location.pathname) leftPathnameRef.current = prevPathnameRef.current;
    prevPathnameRef.current = location.pathname;
  }, [location.pathname, location.hash, history, settingsDirty, api, navigate]);

  if (!data)
    return (
      <StartupScreen
        state={startup}
        error={startupError}
        details={startupDetails}
        diagnosticId={diagnosticId}
        retry={() => {
          setStartup('connecting');
          setStartupError('');
          setStartupDetails(undefined);
          setRetryKey((value) => value + 1);
        }}
      />
    );

  transcriptPhaseRef.current = data.transcript.phase;

  // Deep links are expressed as a URL anchor on the fixed page path, not as
  // path params - "#p123" points at paragraph 123 (its globally unique
  // index, assigned when the manuscript is imported), "#c<chapter-id>" at a
  // chapter with no specific line, and "#<entityId>" at a Story Bible entry.
  // See components/script/page/ScriptPage.tsx and Guide.tsx for where these are consumed. The pages that call it still name the prop
  // `goToManuscript` (it opens the manuscript's text on the Script page).
  const goToScript = (chapter: string, paragraph?: number) => guardedNavigate(scriptPath(chapter, paragraph));
  const goToStoryBible = (entityId: string) => guardedNavigate(addressPath({ page: 'story-bible', entity: entityId }));
  // The Editing page at a chapter: from Proof's takes at a spot, the Production board's recording check and Proof's chapter view. findingId is the
  // deep link's ?finding=, so the page opens with the flagged word that finding names selected (Navigation and deep links); passageId is
  // ?passage=, which opens that passage's takes under its line.
  const goToEditing = (chapterId: string, findingId?: string, passageId?: string) =>
    guardedNavigate(addressPath({ page: 'editing', chapter: chapterId, finding: findingId, passage: passageId }));
  // A Manuscript card's "Record in Booth": the Booth on that chapter or credits.
  const goToBooth = (target: BoothTarget) => guardedNavigate(addressPath({ page: 'booth', target }));
  // A hand-off address that cannot be acted on says so with a way out (`AddressGate`). The chapter list it checks a named chapter
  // against is the store's slot, re-read once before an address is called stale; with no manuscript, or before the first read, the page decides.
  const gateChapters = hasManuscript ? (slotChapters ?? null) : null;
  const reloadChapters = () => studio.load('chapters');
  const gated = (page: AddressPage, element: ReactElement, chapterParam?: string) => (
    <AddressGate
      page={page}
      chapterParam={chapterParam}
      chapters={gateChapters}
      reloadChapters={reloadChapters}
      held={page === 'booth' && journal.peekLeave('/booth') !== 'allow'}
    >
      {element}
    </AddressGate>
  );

  // A page may stop a move and ask first (the Booth does while a take is recording): the journal's leave guard answers, the overlay asks,
  // and only Yes goes on to the move's own guards below. A guard that answers 'allow', or none, leaves navigation as it was.
  // The page's own question when it has one (the Booth's stops the take and keeps the narrator in the Booth when the DAW refuses), else the plain confirm.
  const answerLeave = (verdict: Exclude<ReturnType<typeof journal.checkLeave>, 'allow'>) => (verdict.decide ? verdict.decide() : overlay.confirm(verdict.ask));
  // `after` is the caller's side effect of the move (closing the panel the link was in): it runs only when the move goes ahead, never when the question is cancelled.
  const guardedMove = (next: string, { state, after, write, settled = false }: MoveOptions) => {
    // A box that saves on blur reports its edit a moment after it loses the focus: the exit is decided then, with the flags it set. Once: a field that
    // takes the focus back on blur would otherwise be settled for ever and the question never open (#3541).
    if (!settled && settleFocusedField()) {
      setTimeout(() => guardedNavigateRef.current(next, { state, after, write, settled: true }), SETTLE_MS);
      return;
    }
    const nextPath = next.split(/[?#]/)[0] || '/';
    const verdict = nextPath === location.pathname ? 'allow' : journal.checkLeave(nextPath);
    if (verdict === 'allow') {
      moveTo(next, { state, after, write });
      return;
    }
    void answerLeave(verdict).then((confirmed) => {
      if (confirmed) moveTo(next, { state, after, write });
    });
  };
  // The one-argument form is what pages receive as a prop, so a caller that passes it on as a callback never hands it a second argument as state.
  const guardedNavigate = (next: string) => guardedMove(next, { write: true });
  // Settings > Recording & DAW, from the engine panel's gear and the Built-in chips: the panel closes behind it.
  const openRecordingSettings = () => {
    setEnginePanelOpen(false);
    guardedNavigate(addressPath({ page: 'settings', anchor: 'recording' }));
  };
  guardedNavigateRef.current = guardedMove;
  guardedPickerRef.current = (settled = false) => {
    if (!settled && settleFocusedField()) {
      setTimeout(() => guardedPickerRef.current(true), SETTLE_MS);
      return;
    }
    const verdict = journal.checkLeave(TO_PROJECT_PICKER);
    if (verdict === 'allow') {
      openPickerPastSettings();
      return;
    }
    void answerLeave(verdict).then((confirmed) => {
      if (confirmed) openPickerPastSettings();
    });
  };
  // The picker takes Settings down like a move to another page, so unsaved edits are asked about first (the same "Unsaved changes" question).
  const openPickerPastSettings = () => {
    if (pageHolds()) openMove({ kind: 'picker' });
    else askKept(() => setProjectPickerOpen(true));
  };
  goToScriptRef.current = (chapter) => goToScript(chapter);

  const moveTo = (next: string, { state, after, write }: Omit<MoveOptions, 'settled'>) => {
    const nextPath = next.split(/[?#]/)[0] || '/';
    // A link to another Settings category is a change of the hash alone, and it replaces the panel that holds the edit.
    const switchesSettingsCategory =
      nextPath === location.pathname && nextPath === '/settings' && next.includes('#') && `#${next.split('#')[1]}` !== location.hash;
    if ((nextPath !== location.pathname || switchesSettingsCategory) && pageHolds()) {
      openMove({ kind: 'path', path: next, state, after, write, before: switchesSettingsCategory ? 'you continue' : undefined });
      return;
    }
    if (leavesCompareRun(location.pathname, nextPath.split('?')[0], data.transcript.phase)) void api.transcriptReset().catch(() => {});
    carryOutPathMove(
      { path: next, state, after, write },
      { projectFolder: data.projectFolder, chapterIds: slotChapters?.map((chapter) => chapter.id), from: location.pathname, navigate },
    );
  };

  // Back and Forward run the same two guards as the nav: dirty Settings asks first, leaving
  // a Proof chapter view with a run resets the run. Each moves exactly one page, and does nothing where `useAppHistory` already
  // says there is nowhere to go (the buttons are disabled there too; this covers the shortcuts and mouse
  // buttons, which have no disabled state to rely on).
  const attemptDelta = (direction: 1 | -1, fromPop = false, settled = false) => {
    if (!settled && settleFocusedField()) {
      setTimeout(() => attemptDeltaRef.current(direction, fromPop, true), SETTLE_MS);
      return;
    }
    // The page's leave guard is asked first, as for the nav (the Booth while a take records). Its guard does not read the destination.
    const verdict = journal.checkLeave('');
    if (verdict !== 'allow') {
      // A browser Back pressed while a question or any dialog is open (the shortcut sheet, Record options) neither stacks another nor moves, as for Alt+Left.
      if (fromPop && isModalOpen()) return;
      void answerLeave(verdict).then((confirmed) => {
        if (confirmed) moveByDelta(direction);
      });
      return;
    }
    moveByDelta(direction);
  };
  const moveByDelta = (direction: 1 | -1) => {
    if (pageHolds()) {
      openMove({ kind: 'delta', direction });
      return;
    }
    if (leavesCompareRun(location.pathname, undefined, data.transcript.phase)) void api.transcriptReset().catch(() => {});
    if (direction === -1) history.back();
    else history.forward();
  };
  const guardedBack = () => {
    if (history.canGoBack) attemptDelta(-1);
  };
  const guardedForward = () => {
    if (history.canGoForward) attemptDelta(1);
  };
  attemptDeltaRef.current = attemptDelta;
  guardedBackRef.current = guardedBack;
  guardedForwardRef.current = guardedForward;

  // A standalone launch (Start Menu shortcut, taskbar pin) has no
  // REAPER-supplied project, so Bootstrap() returns a populated payload with
  // an empty projectFolder rather than null. subscribeProjectAttach (above)
  // already refreshes `data` once ProjectPicker's switch/create succeeds, so
  // no callback needs to be threaded through here.
  // A project made from the picker opens on Script, as the mock's New project does; the Script page offers the import when it has no manuscript.
  // Settings is reachable before a project is open (issue 3024): the picker's Settings button, Ctrl+, and the jump menu's Settings rows all go to
  // /settings, and with no project that route draws the Settings page in the picker's frame instead of the shell. Its Back returns to the picker.
  const settingsWithoutProject = settingsFrame;
  const settingsPageProps = {
    data,
    notify: setNotice,
    onDirtyChange: setSettingsDirty,
    registerActions: (actions: { save: () => Promise<boolean>; discard: () => Promise<void> }) => {
      settingsActions.current = actions;
    },
    onProjectDataCleared: async (stay?: boolean) => {
      await refreshBootstrap();
      if (!stay) guardedNavigate('/');
    },
    onLinkDawFile: () => void linkDawFile(),
    go: guardedNavigate,
    // "Back to <page>" returns to where the narrator came from: it is not a choice of that page's chapter, so it writes none.
    goBack: (next: string) => {
      // The entry Settings was opened from is gone back to, so its page is as the browser's Back leaves it (#4273). A held edit asks first, by the move below.
      const steps = pageHolds() ? 0 : stepsBackTo(next);
      if (steps > 0) window.history.go(-steps);
      else guardedMove(next, { write: false });
    },
    refreshBootstrap,
    initialCategory: SETTINGS_HASHES[routedLocation.location.hash],
  };
  // Leaving with an edit not yet saved asks first, wherever it is held: Settings (drawn in the shell, or in the frame for no project) or an editor's draft.
  // Settings' own fields are a form and may be many, so with edits in them the question keeps Settings' older sentence (the fallback in `body` below). A draft
  // held instead (a credits template, a pasted key) is named, on Settings as anywhere else, so the narrator can tell what they are about to lose (#3400 D4).
  // With a draft that cannot be saved held, Save & continue would save nothing (all or nothing), so the question is Discard-only and names Settings' fields too.
  const looseHeld = drafts.heldNow().some((draft) => !draft.saveable);
  // A Back or Forward is judged by where it lands: an entry of the same page is a change inside it, one not seen yet counts as leaving.
  const before =
    pendingMove?.kind === 'delta'
      ? popGuard.paths[popGuard.idx + pendingMove.direction] === popGuard.routePath
        ? 'you continue'
        : undefined
      : pendingMove && 'before' in pendingMove
        ? pendingMove.before
        : undefined;
  const question =
    pendingMove && (!settingsHeld || looseHeld) ? draftQuestion([...(settingsHeld ? [SETTINGS_HELD] : []), ...drafts.heldNow()], before) : undefined;
  // Save is offered unless something held cannot be saved; Settings' fields alone always save.
  const canSave = question?.canSave ?? true;
  // Settings' own save has no shared request of its own: a second Save & continue after the limit would send it again while the first never answered.
  const saveSettingsOnce = (): Promise<boolean> => {
    if (!settingsSaving.current) {
      settingsSaving.current = (settingsActions.current?.save() ?? Promise.resolve(true)).finally(() => {
        settingsSaving.current = null;
      });
    }
    return settingsSaving.current;
  };
  const discardMove = (move: PendingMove) => {
    timedOut.current = undefined;
    const token = moveToken.current;
    setResolving(true);
    void (async () => {
      try {
        if (settingsHeld) await withinSaveLimit(settingsActions.current?.discard() ?? Promise.resolve());
        const { failed } = drafts.discard();
        if (token !== moveToken.current) return;
        // "What you typed is still here" is no longer true once it is dropped (#3446 PB-2).
        overlay.dismissTopic(SAVE_SLOW_TOPIC);
        // A draft that could not be dropped keeps the narrator where they are, and the message says what went and what is still here.
        const verdict = discardVerdict({ failed });
        if (!verdict.proceed) {
          setSettingsDirty(false);
          overlay.toast(verdict.message!, { tone: 'error' });
          return cancelPendingMove();
        }
        setSettingsDirty(false);
        resolvePendingMove(move);
        setPendingMove(undefined);
      } catch {
        if (token === moveToken.current) overlay.toast('Not discarded. What you typed is still here.', { tone: 'error' });
      } finally {
        if (token === moveToken.current) setResolving(false);
      }
    })();
  };
  const unsavedSettings = pendingMove && (
    <ConfirmDialog
      title="Unsaved changes"
      body={question?.body ?? `Save or discard changes before ${before ?? (pendingMove.kind === 'action' ? 'leaving' : 'leaving Settings')}?`}
      confirmLabel={canSave ? 'Save & continue' : 'Discard & continue'}
      confirmVariant={canSave ? 'primary' : 'danger'}
      // The way to stay is always Keep editing (council, #4529).
      cancelLabel="Keep editing"
      // The way to stay always takes the focus first: Enter never discards or saves by default.
      focusCancel
      pending={resolving}
      // Each wait here has its own limit (`withinSaveLimit`), after which the question can be answered again.
      endsItself
      {...(canSave ? { danger: () => discardMove(pendingMove), dangerLabel: 'Discard & continue' } : { danger: undefined, dangerLabel: undefined })}
      confirm={() => {
        // Nothing here can be saved: the only way on is to discard.
        if (!canSave) return discardMove(pendingMove);
        const token = moveToken.current;
        timedOut.current = undefined;
        setResolving(true);
        void (async () => {
          try {
            // Settings' fields first, then the drafts; the first that does not save keeps the narrator where they are (each says why in its own words).
            // The question offers no Save while a draft that cannot be saved is held (all or nothing), so Settings' fields are only saved here when nothing blocks.
            const saving = settingsHeld ? saveSettingsOnce() : undefined;
            const settingsSaved =
              !saving ||
              (await withinSaveLimit(saving).catch((error: unknown) => {
                // Saved after all, and nothing else is held: "What you typed is still here" would now be false (#3491).
                if (error instanceof SaveTimeout)
                  void saving.then(
                    (saved) => saved && drafts.heldNow().length === 0 && overlay.dismissTopic(SAVE_SLOW_TOPIC),
                    () => {},
                  );
                throw error;
              }));
            const outcome = settingsSaved ? await drafts.save() : undefined;
            // Cancel, or another question, came while this was saving: the move is no longer the one that was asked for.
            if (token !== moveToken.current) return;
            // Save & continue never drops text (#3400): `saveVerdict` says whether to go on, and otherwise which draft could not be saved.
            const verdict = saveVerdict(outcome);
            if (!verdict.proceed) {
              if (verdict.message) overlay.toast(keptNote(verdict.message), { tone: 'error', topic: SAVE_FAILED_TOPIC });
              cancelPendingMove();
              // The field at fault is brought into view, marked as its own Save marked it (#4634).
              // It takes the focus too; with no field at fault, the entry's own Save does. After the closing question has handed focus back.
              afterHandBack(
                () => document.querySelector<HTMLElement>('[aria-invalid="true"]') ?? document.querySelector<HTMLElement>('[data-entry-save]'),
                (at) => at.scrollIntoView?.({ block: 'center' }),
                true,
              );
              return;
            }
            setSettingsDirty(false);
            resolvePendingMove(pendingMove);
            setPendingMove(undefined);
          } catch (error) {
            // A save that threw, or never answered within its limit: the text is where it was typed, and the question can be answered again.
            // The text is where it was typed either way. A save that is only slow may still land, so that is not called a failure.
            if (error instanceof SaveTimeout) timedOut.current = token;
            if (token === moveToken.current)
              overlay.toast(error instanceof SaveTimeout ? 'Saving is taking too long. What you typed is still here.' : keptNote(notSaved(error)), {
                tone: 'error',
                topic: error instanceof SaveTimeout ? SAVE_SLOW_TOPIC : SAVE_FAILED_TOPIC,
              });
          } finally {
            if (token === moveToken.current) setResolving(false);
          }
        })();
      }}
      cancel={cancelPendingMove}
    />
  );

  // Drawn on every screen the app can be on, the picker and the no-project Settings included: "Show keyboard shortcuts" is a jump-menu row there too.
  const pageGuide = guideOf(pageOfPath(location.pathname));
  const shortcutSheet = shortcutsOpen && (
    <ShortcutSheet
      onPage={pageOfPath(location.pathname)}
      onClose={() => setShortcutsOpen(false)}
      onShowGuide={
        // Offered only where it would show now: in a take or a small window it would do nothing.
        pageGuide && guideCanShow(pageGuide)
          ? () => {
              setShortcutsOpen(false);
              void forgetTip(pageGuide).then((problem) => {
                if (problem) overlay.toast(`The guide could not be shown again: ${problem}`, { tone: 'error' });
              });
            }
          : undefined
      }
      onShowAll={() => {
        setShortcutsOpen(false);
        guardedNavigate('/settings#shortcuts');
      }}
    />
  );
  if (settingsWithoutProject)
    return (
      <div className="relative h-full">
        <NoProjectSettings>
          {/* The Back always has somewhere to go: the picker, which is what `/` draws with no project. */}
          <SettingsPage {...settingsPageProps} cameFrom={settingsOrigin.origin ?? '/'} />
        </NoProjectSettings>
        {unsavedSettings}
        {shortcutSheet}
      </div>
    );
  if (!data.projectFolder || projectPickerOpen)
    return (
      <>
        {/* The failure notice can be answered from the picker too (#4497). */}
        <CreditsSetupReopened folder={data.projectFolder} name={data.projectName} notify={setNotice} go={guardedNavigate} />
        <ProjectPicker
          notify={setNotice}
          onCreated={() => navigate('/script')}
          onBack={data.projectFolder ? () => setProjectPickerOpen(false) : undefined}
          onSwitched={(path) => data.projectFolder && isSameProject(path, data.projectFolder) && setProjectPickerOpen(false)}
          currentName={data.projectFolder ? data.projectName : undefined}
          openFolder={data.projectFolder || undefined}
          onOpenSettings={data.projectFolder ? undefined : openSettings}
          focusSettings={cameFromSettings.current}
        />
        {shortcutSheet}
      </>
    );

  return (
    <div className="relative h-full overflow-hidden" style={{ background: 'var(--bg)' }}>
      <CreditsSetupReopened folder={data.projectFolder} name={data.projectName} notify={setNotice} go={guardedNavigate} />
      <DawFileLinkedContext.Provider value={data.dawFileLinked}>
        <SharedAudacityLinkContext.Provider value={audacityLink}>
          <LinkDawFileContext.Provider value={linkDawFileOutcome}>
            <EnginePanelProvider value={openEnginePanel} openRecordingSettings={openRecordingSettings}>
              <ProjectTrackProviders
                projectFolder={data.projectFolder}
                enabled={dawKind !== 'Audacity' && data.dawFileLinked}
                notify={setNotice}
                documentId={data.manuscript?.id}
              >
                {/* Audacity has no folder tracks: a Voice folders project there is flat for every sentence and picker, as in the Engine panel (#3271). */}
                <VoiceLayoutContext.Provider value={dawKind === 'Audacity' ? 'flat' : null}>
                  <TooltipProvider>
                    <AppShell
                      historyEntry={{ key: entryKey, popped: navigationType === 'POP' }}
                      pathname={location.pathname}
                      navigate={guardedNavigate}
                      projectName={data.projectName}
                      hasManuscript={Boolean(data.manuscript)}
                      dawFileLinked={chipFacts.linked}
                      dawReachable={chipFacts.reachable}
                      dawProjectMatches={chipFacts.matches}
                      dawFactsKnown={dawFactsKnown || reaperFromChoice !== undefined}
                      linkingDawFile={dawLink.isBusy}
                      engine={engine}
                      daw={chipDaw}
                      audacity={audacityLink.link}
                      navCounts={navCounts}
                      onOpenJump={() => openJump()}
                      onOpenZoomMenu={() => openJump(undefined, 'Zoom')}
                      onSwitchProject={openProjectPicker}
                      runningMark={
                        <>
                          {/* Where a recording check's chip goes (BackgroundChecks, mounted once below, so moving page keeps what it knows). */}
                          <span ref={setCheckChip} className="contents" />
                          <RunningMark
                            pathname={location.pathname}
                            daw={chipDaw}
                            projectFolder={data.projectFolder}
                            chapterTitle={(id) => chapterNameLookup(chapters)(id ?? '') ?? 'the chapter'}
                            onOpenBooth={() => guardedNavigate('/booth')}
                          />
                        </>
                      }
                      theme={{ dark: theme.resolved === 'dark', toggle: toggleTheme }}
                      contextMenu={contextMenu}
                      zoom={{ percent: zoom.percent, announcement: zoom.announcement }}
                    >
                      {/* Keyed by project as well as page: a project change remounts the page, so a dialog or draft a page holds in its own state for the old project (a confirm that would apply to its chapter) goes with it (#4057). */}
                      <UNSAFE_LocationContext.Provider value={routedLocation}>
                        {addressStale && historyMoved ? null : (
                          <ErrorBoundary key={pageBoundaryKey(data.projectFolder, location.pathname)} onError={() => trace('ui.error', { source: 'boundary' })}>
                            <Routes>
                              <Route
                                path="/"
                                element={
                                  <ProductionPage
                                    data={data}
                                    go={guardedNavigate}
                                    notify={setNotice}
                                    goToScript={goToScript}
                                    goToBooth={(chapterId) => {
                                      const credits = chapterId ? creditsKindOfId(chapterId) : undefined;
                                      if (credits) goToBooth({ credits });
                                      else if (chapterId) goToBooth({ chapter: chapterId });
                                      else guardedNavigate('/booth');
                                    }}
                                    refreshBootstrap={refreshBootstrap}
                                    onManuscriptChanged={() => studio.publish(MANUSCRIPT_CHANGED)}
                                  />
                                }
                              />
                              {/* The Schedule (the research mock's Schedule page): with no manuscript it says to import one first. */}
                              <Route
                                path="/schedule"
                                element={<SchedulePage journal={journal} hasManuscript={hasManuscript} onImport={() => guardedNavigate('/')} />}
                              />
                              <Route
                                path="/script"
                                element={
                                  data.manuscript ? (
                                    gated(
                                      'script',
                                      <ScriptPage
                                        notify={setNotice}
                                        focusStoryBibleEntity={goToStoryBible}
                                        goToEditing={goToEditing}
                                        goToBooth={goToBooth}
                                        projectFolder={data.projectFolder}
                                        refreshProject={() => void refreshBootstrap()}
                                      />,
                                    )
                                  ) : (
                                    <NeedManuscriptImport
                                      title="Script"
                                      data={data}
                                      go={guardedNavigate}
                                      notify={setNotice}
                                      refreshBootstrap={refreshBootstrap}
                                    />
                                  )
                                }
                              />
                              <Route path="/manuscript" element={<RedirectKeepingLocation to="/script" />} />
                              <Route
                                path="/story-bible"
                                element={gated(
                                  'story-bible',
                                  <Guide
                                    notify={setNotice}
                                    goToManuscript={goToScript}
                                    hasManuscript={Boolean(data.manuscript)}
                                    needManuscript={
                                      <NeedManuscriptImport
                                        title="Story Bible"
                                        data={data}
                                        go={guardedNavigate}
                                        notify={setNotice}
                                        refreshBootstrap={refreshBootstrap}
                                      />
                                    }
                                  />,
                                )}
                              />
                              {/* Retired by the engine panel: lands on Proof, where a chapter
                  is heard, with the panel open over it, since the Tracks page's REAPER tools live there. */}
                              <Route path="/tracks" element={<RetiredTracksRoute />} />
                              <Route
                                path="/proof/:chapterId"
                                element={
                                  data.manuscript ? (
                                    <ProofChapterPage
                                      notify={setNotice}
                                      transcript={data.transcript}
                                      dawFileLinked={data.dawFileLinked}
                                      goToManuscript={goToScript}
                                      goToEditing={goToEditing}
                                      refreshKey={`${data.manuscript.id}:${data.manuscript.importedAt}`}
                                    />
                                  ) : (
                                    <NeedManuscript title="Proof" onImport={() => guardedNavigate('/')} />
                                  )
                                }
                              />
                              {/* Editing (the research mock's Editing page): the chapter's script is the editor. `/editing` opens the chapter you were last on, or the first chapter with text when none is remembered;
                  with no manuscript the page asks for one. */}
                              {/* One route for both addresses: two would draw the page anew at the first step from `/editing`, and drop the narrator's focus (#4643). */}
                              <Route
                                path="/editing/:chapterId?"
                                element={
                                  <EditingGate gated={gated}>
                                    <EditingRoute
                                      hasManuscript={Boolean(data.manuscript)}
                                      projectFolder={data.projectFolder}
                                      onImport={() => guardedNavigate('/')}
                                    />
                                  </EditingGate>
                                }
                              />
                              <Route
                                path="/booth"
                                element={gated(
                                  'booth',
                                  <BoothNextPage
                                    hasManuscript={Boolean(data.manuscript)}
                                    // The Booth asks its own leave question (`useBoothLeaveGuard`) before it calls this, so it does not ask again after "Leave anyway".
                                    // Opened from Pickups, it is left for Pickups by the app's own Back, which the leave guard lets through (#4386).
                                    navigate={(next) => {
                                      if (next === '/pickups' && history.canGoBack && backToPickups(history.back, data.projectFolder)) return;
                                      moveTo(next, { write: true });
                                    }}
                                    onImport={() => guardedNavigate('/')}
                                    projectFolder={data.projectFolder}
                                    projectName={data.projectName}
                                    checkSlot={setCheckChip}
                                  />,
                                )}
                              />
                              <Route
                                path="/companion"
                                element={
                                  data.manuscript ? (
                                    <CompanionPage
                                      projectFolder={data.projectFolder}
                                      projectName={data.projectName}
                                      onFixCredits={(anchor) => guardedNavigate(addressPath({ page: 'settings', anchor }))}
                                    />
                                  ) : (
                                    <Navigate to="/" replace />
                                  )
                                }
                              />
                              <Route path="/teleprompter" element={<RedirectKeepingLocation to="/booth" />} />
                              <Route
                                path="/proof"
                                element={gated(
                                  'proof',
                                  <ProofPage
                                    hasManuscript={Boolean(data.manuscript)}
                                    projectFolder={data.projectFolder}
                                    goTo={guardedNavigate}
                                    goToScript={(chapterId) => goToScript(chapterId)}
                                    goToBooth={(chapterId) => goToBooth({ chapter: chapterId })}
                                    goToEditing={goToEditing}
                                    transcript={data.transcript}
                                    notify={setNotice}
                                    dawFileLinked={data.dawFileLinked}
                                  />,
                                )}
                              />
                              {/* Pickups replaces the Tracks page's Pickups dialog, which had no route. */}
                              <Route
                                path="/pickups"
                                element={
                                  <PickupsPage
                                    hasManuscript={Boolean(data.manuscript)}
                                    goTo={guardedNavigate}
                                    goToScript={(chapterId) => goToScript(chapterId)}
                                    projectFolder={data.projectFolder}
                                  />
                                }
                              />
                              {/* Retired by Proof: old links land, query and hash kept. */}
                              <Route path="/review" element={<RedirectKeepingLocation to="/proof" />} />
                              <Route path="/proofing" element={<RedirectKeepingLocation to="/proof" />} />
                              {/* A chapter's old Tracks address lands on Editing at that chapter, ?t= and ?finding= kept. */}
                              <Route
                                path="/tracks/chapter/:chapterId"
                                element={<RedirectKeepingLocation to={({ chapterId = '' }) => `/editing/${encodeURIComponent(chapterId)}`} />}
                              />
                              {/* The Production page moved to `/`. */}
                              <Route path="/production" element={<RedirectKeepingLocation to="/" />} />
                              {/* Master & QC and Delivery are two pages; without a manuscript Delivery asks for one itself. */}
                              <Route
                                path="/master"
                                element={gated(
                                  'master',
                                  <MasterPage
                                    hasManuscript={Boolean(data.manuscript)}
                                    projectFolder={data.projectFolder}
                                    onImport={() => guardedNavigate('/')}
                                    onOpenDelivery={() => guardedNavigate('/delivery')}
                                    openSettings={() => guardedNavigate(addressPath({ page: 'settings', anchor: 'cleanup' }))}
                                    focusFile={parseMasterHash(routedLocation.location.hash)?.file}
                                  />,
                                )}
                              />
                              {/* An older finding link (`/delivery#file=…`, masterLink.ts) still lands on Master & QC, anchor kept. */}
                              <Route
                                path="/delivery"
                                element={
                                  parseMasterHash(routedLocation.location.hash) ? (
                                    <RedirectKeepingLocation to="/master" />
                                  ) : (
                                    <DeliveryPage
                                      hasManuscript={Boolean(data.manuscript)}
                                      onOpenInMaster={(chapterId) => guardedNavigate(addressPath({ page: 'master', file: chapterId }))}
                                      onOpenMaster={() => guardedNavigate(addressPagePath('master'))}
                                      onImport={() => guardedNavigate('/')}
                                    />
                                  )
                                }
                              />
                              <Route path="/settings" element={<SettingsPage {...settingsPageProps} cameFrom={settingsOrigin.origin} />} />
                              <Route path="*" element={<NotFoundPage />} />
                            </Routes>
                          </ErrorBoundary>
                        )}
                      </UNSAFE_LocationContext.Provider>
                      <EnginePanel
                        open={enginePanelOpen}
                        onClose={() => setEnginePanelOpen(false)}
                        notify={setNotice}
                        onOpenRecordingSettings={openRecordingSettings}
                        link={{
                          dawFileLinked: data.dawFileLinked,
                          dawReachable: data.dawReachable,
                          dawProjectMatches: data.dawProjectMatches,
                          checkedAt: dataReadAt,
                          onCheckAgain: () => void dawSession.checkConnection(),
                          onLinkDawFile: () => void linkDawFile(),
                          linkingDawFile: dawLink.isBusy,
                        }}
                      />
                      <BackgroundChecks chapterSync={chapterSync} chipInto={checkChip} />
                      {chapterSync?.ask && (
                        <ChapterSyncConsentDialog
                          projectFile={chapterSync.projectFile}
                          daw={chipDaw === 'Audacity' ? { daw: 'Audacity', linkedFile: audacityLink.link?.linkedFile ?? null } : { daw: 'REAPER' }}
                          preview={syncPreview}
                          busy={syncBusy}
                          onSync={() => {
                            setSyncBusy(true);
                            void api
                              .chapterSyncSetEnabled(true)
                              .catch((error) => setNotice(describeApiError(error), 'error'))
                              .finally(() => setSyncBusy(false));
                          }}
                          onNotNow={() => void api.chapterSyncSetEnabled(false).catch((error) => setNotice(describeApiError(error), 'error'))}
                        />
                      )}
                    </AppShell>
                  </TooltipProvider>
                </VoiceLayoutContext.Provider>
              </ProjectTrackProviders>
            </EnginePanelProvider>
          </LinkDawFileContext.Provider>
        </SharedAudacityLinkContext.Provider>
      </DawFileLinkedContext.Provider>
      {unsavedSettings}
      {shortcutSheet}
    </div>
  );

  function cancelPendingMove() {
    if (pendingMove?.kind === 'action') pendingMove.onCancel?.();
    moveToken.current += 1;
    setResolving(false);
    setPendingMove(undefined);
    // The caret goes back to the box the exit took it from, or the one last typed in: its text is still there.
    const field = settledField ?? typedField;
    // A box the exit did not take the focus from waits for the closed question to hand focus to what was pressed first.
    const taken = settledField !== undefined;
    settledField = undefined;
    if (!field?.isConnected) return;
    if (taken) {
      const ask = askFocus();
      setTimeout(() => {
        ask.give(() => field, { scroll: true, also: () => true });
        ask.cancel();
      }, 0);
    } else
      afterHandBack(
        () => (document.activeElement !== field && takesTypedText(document.activeElement) ? null : field),
        // A jump to another part of the page may have scrolled it away while it kept, or got back, the focus.
        (at) => at.scrollIntoView?.({ block: 'nearest' }),
      );
  }

  function resolvePendingMove(move: PendingMove) {
    settledField = undefined;
    if (move.kind === 'picker') askKept(() => setProjectPickerOpen(true));
    else if (move.kind === 'action') move.run();
    else if (move.kind === 'path') {
      carryOutPathMove(move, {
        projectFolder: data?.projectFolder ?? '',
        chapterIds: slotChapters?.map((chapter) => chapter.id),
        from: location.pathname,
        navigate,
      });
    } else if (move.direction === -1) history.back();
    else history.forward();
  }
}

/**
 * The Editing page's route: the chapter from the address, and `?finding=`, `?t=`, `?passage=` and `?drawer=` from its query (the deep links
 * other pages open it with). Stepping to another chapter replaces the address, so Back leaves Editing rather than walking its chapters.
 */
const DRAWER_TABS: readonly string[] = ['cleanup', 'effects', 'backups', 'timeline'] satisfies DrawerTab[];

/** The Editing route's chapter, read from the address for the gate that checks it. */
function EditingGate({
  gated,
  children,
}: {
  gated: (page: AddressPage, element: ReactElement, chapterParam?: string) => ReactElement;
  children: ReactElement;
}) {
  const { chapterId } = useParams<{ chapterId: string }>();
  return gated('editing', children, chapterId);
}

function EditingRoute({ hasManuscript, projectFolder, onImport }: { hasManuscript: boolean; projectFolder: string; onImport: () => void }) {
  const { chapterId } = useParams<{ chapterId: string }>();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const t = params.get('t');
  const seconds = t === null ? undefined : Number(t);
  const drawer = params.get('drawer');
  return (
    <EditingPage
      hasManuscript={hasManuscript}
      projectFolder={projectFolder}
      chapterId={chapterId}
      findingId={params.get('finding') ?? undefined}
      passageId={params.get('passage') ?? undefined}
      drawer={DRAWER_TABS.includes(drawer as DrawerTab) ? (drawer as DrawerTab) : undefined}
      t={seconds !== undefined && Number.isFinite(seconds) && seconds >= 0 ? seconds : undefined}
      onChapter={(id) => navigate(`/editing/${encodeURIComponent(id)}`, { replace: true, state: OWN_STEP })}
      onImport={onImport}
      onOpenStoryBible={(entityId) => navigate(addressPath({ page: 'story-bible', entity: entityId }))}
    />
  );
}
