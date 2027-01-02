import { nameFor, tooltipWithKey } from '../../icons.catalog';
import { commandKey } from '../../input/commandKey';
import { useUserKeymap } from '../../input/useUserKeymap';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faUpRightAndDownLeftFromCenter } from '@fortawesome/free-solid-svg-icons';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useApi } from '../../api/ApiContext';
import { apiErrorMessage } from '../../api/errorMessage';
import type { DawTransport } from '../../api/contracts/daw';
import { useDawState } from '../../daw/useDawSession';
import { useCommand } from '../../input/useCommand';
import { TOAST_ERROR_MAX_CHARS, useErrorToast } from '../../hooks/useErrorToast';
import { shortened } from '../../visibleText';
import { UnreadLine } from '../layout/UnreadLine';
import { useReadAgain } from '../layout/useReadAgain';
import { Button } from '../primitives/Button';
import { useWholeWindow } from './companion/useWholeWindow';
import { CompactShell } from '../primitives/CompactShell';
import { IconButton } from '../primitives/IconButton';
import { Kbd } from '../primitives/Kbd';
import { InsetCard } from '../primitives/InsetCard';
import { StatusBadge, type StatusTone } from '../primitives/StatusBadge';
import { Toolbar, ToolbarButton } from '../primitives/Toolbar';
import { ReadAlongView } from './ReadAlongView';
import type { ReaderMark } from './readerModel';
import type { FollowCursor } from './useFollowCursor';
import type { TeleprompterSession } from './useTeleprompterSession';
import { CompanionThisChapter } from './CompanionThisChapter';
import type { ThisChapterRead } from './companion/useRecordedThrough';
import { PickupsCompanionSummary } from '../pickups/PickupsCompanionSummary';
import { clockTenths } from '../../clock';
import { askFocus, type AskedFocus } from '../../hooks/focusIsLost';
import { useOverlay } from '../../overlay/OverlayProvider';
import { bookLine } from './companion/bookLine';
import { useStopFailedSentence } from './listening/useStopFailedSentence';
import { listeningProblem } from './listening/listeningProblem';

type Props = {
  session: TeleprompterSession;
  follow: FollowCursor;
  chapterTitle?: string;
  /** The chapter being read, for "This chapter"; the credits chapters included. */
  chapterId?: string;
  /** The chapter as the shared list gave it (stage and recorded length): undefined while it is read, null when the list has no such chapter. */
  thisChapter?: ThisChapterRead | null;
  marks?: Map<string, ReaderMark[]>;
  onOpenMark?: (mark: ReaderMark) => void;
  header?: ReactNode;
  /** The open book's name, under the panel's title. */
  projectName?: string;
  /** "Full app" and the exit key pressed twice: back to the full-size app, the same session still running. */
  onFullApp: () => void;
};

// How long a first Escape waits for the second (Escape twice: once to ask, once to confirm).
const ESCAPE_CONFIRM_MS = 3000;

const SECTION_LABEL = "font-['Barlow_Condensed',sans-serif] text-[0.72rem] font-semibold tracking-[0.08em] text-[var(--text-muted)] uppercase";

/** REAPER's transport from `daw_transport_changed`. Pushed only: until the first push, stopped. */
function useDawTransport(): DawTransport {
  return useDawState((state) => state.transport);
}

/**
 * The header's one badge. REAPER's own state wins (recording, playing); with REAPER stopped, a session that reads aloud says so
 * ("Reading", "Paused" or "Stopping") instead of "Playhead stopped", which is true of REAPER but not of what the narrator is doing (#2649).
 */
function playheadBadge({ playing, recording, position }: DawTransport, reading: 'reading' | 'paused' | 'stopping' | null): { tone: StatusTone; label: string } {
  const at = position === undefined ? '' : clockTenths(position);
  if (recording) return { tone: 'danger', label: at ? `Recording · ${at}` : 'Recording' };
  if (playing) return { tone: 'info', label: at ? `Playhead ${at}` : 'Playhead moving' };
  if (reading) return { tone: 'info', label: { reading: 'Reading', paused: 'Paused', stopping: 'Stopping' }[reading] };
  return { tone: 'neutral', label: 'Playhead stopped' };
}

/**
 * Narrows and pins the app's one window while this is mounted, and gives it back on unmount (src/studio/desktop/bindings_companion.go: the same window,
 * never a second one). Unmount covers every way out - Full app, the double Escape, the dialog closing - and the host's
 * exit is a no-op when nothing was entered, so there is no path that leaves the window narrow and pinned.
 */
function useCompanionWindow(): string | null {
  const api = useApi();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api.companionModeEnter().catch((reason) => live && setError(apiErrorMessage(reason)));
    return () => {
      live = false;
      void api.companionModeExit().catch(() => {});
    };
  }, [api]);
  return error;
}

// Mock 07: sections sit full-bleed on `--bg` (no card border, background or radius of their own - `CompactShell`'s
// `main` already gives the whole column its side padding), separated from the one before by a 1 px `--border` rule.
// The very first section sits right under the header's own rule, so it draws none of its own.
function Section({ title, badge, children, first = false }: { title: string; badge?: ReactNode; children?: ReactNode; first?: boolean }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className={`text-sm ${first ? '' : 'border-t border-[var(--border)] pt-3'}`}>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <h2 id={headingId} className={SECTION_LABEL}>
          {title}
        </h2>
        {badge}
      </div>
      {children}
    </section>
  );
}

/**
 * Companion mode's layout: `CompactShell` in the app's own window, narrowed
 * and pinned beside the DAW. It is the same teleprompter session the Booth
 * shows (`CompanionHost` renders this beside the DAW, apart from the Booth page), re-laid out for a 380 px column: REAPER's playhead in the
 * header, then the script, the Pickups page's list, the gestures that work here, this chapter, and last the note at the playhead (not built yet, so
 * an honest "Coming soon").
 *
 * Play/Pause and Stop repeat the Booth page's few lines on the same handlers rather than share a hook with it: each surface
 * is mounted alone (one `reading.toggle` registration at a time).
 */
export function CompanionShell({ session: t, follow, chapterTitle, chapterId, thisChapter, marks, onFullApp, onOpenMark, header, projectName }: Props) {
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const [escapeArmed, setEscapeArmed] = useState(false);
  const scriptBox = useRef<HTMLDivElement>(null);
  // A Retry of the text goes with its line once the text is read: the keyboard moves to the box that now holds the text.
  const textAsk = useRef<AskedFocus>(null);
  const askForScript = () => {
    textAsk.current?.cancel();
    textAsk.current = askFocus();
  };
  const escapeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const windowError = useCompanionWindow();
  const transport = useDawTransport();
  const playhead = playheadBadge(transport, !t.active ? null : t.host.phase === 'stopping' ? 'stopping' : t.paused ? 'paused' : 'reading');
  useWholeWindow(root);
  // The stop that failed is said as the Booth says it, in a toast above the script, not in the scrolling pane where the voice has moved the reader away from it.
  useStopFailedSentence(useOverlay(), t);

  useEffect(() => {
    root?.focus();
  }, [root]);
  useEffect(() => () => clearTimeout(escapeTimer.current), []);

  useErrorToast(windowError && `The window was not pinned beside your DAW: ${windowError}`);
  // A text that could not be read is said as itself, not as the listening's failure (the session keeps both in `error`).
  const textFailed = t.textError !== undefined;
  const textUnread = t.rows.length === 0 && (textFailed || (chapterId !== undefined && !chapterId.startsWith('credits') && t.paragraphs === undefined));
  // A failed text is read again by the app, and said with no button if it keeps failing (#5046); the line's Retry reads now.
  const textAgain = useReadAgain(textFailed, () => Promise.resolve(t.retryText()), { name: 'the chapter’s text', why: t.textError });
  const failed = textFailed ? '' : t.error || (t.host.phase === 'error' ? t.host.message.trim() || 'the listening session ended with an error.' : '');
  useEffect(() => {
    if (textUnread) return;
    textAsk.current?.give(() => scriptBox.current);
    textAsk.current?.cancel();
    textAsk.current = null;
  }, [textUnread]);
  useEffect(() => () => textAsk.current?.cancel(), []);
  const sayFailureAgain = useErrorToast(failed && `The text cannot follow your voice: ${failed}`);

  const listening = t.active && !t.paused;
  // Why Play is off, on the button itself: a press on it is the keyboard's way to the reason.
  const playOff = textFailed
    ? 'The chapter’s text was not read.'
    : t.host.phase === 'starting'
      ? 'Reading is starting.'
      : t.host.phase === 'stopping'
        ? 'Reading is stopping.'
        : !t.active && !t.canStart
          ? shortened(listeningProblem(t) ?? (t.startReason || 'Reading cannot start yet.'), TOAST_ERROR_MAX_CHARS)
          : undefined;
  const onPlayPause = () => {
    // A start that fails with the same words as the last one is said again.
    if (!t.active) void Promise.resolve(t.start()).then(sayFailureAgain);
    else t.pause(listening);
  };
  const onStop = () => {
    t.stop();
  };
  useCommand('reading.toggle', () => {
    if (!playOff) onPlayPause();
  });
  const playKey = commandKey(useUserKeymap(), 'reading.toggle');
  const playKeys = playKey.keys;

  // Exit the Booth's keys, whatever the narrator chose (Esc as shipped), pressed twice (#4995).
  const exitKeys = commandKey(useUserKeymap(), 'booth.exit').keys;
  useCommand('booth.exit', () => {
    clearTimeout(escapeTimer.current);
    if (escapeArmed) {
      setEscapeArmed(false);
      onFullApp();
      return;
    }
    setEscapeArmed(true);
    escapeTimer.current = setTimeout(() => setEscapeArmed(false), ESCAPE_CONFIRM_MS);
  });

  return createPortal(
    // The window itself: in the real app it is already 380 px wide; anywhere wider (the mock build, or the moment before
    // the host narrows it) the column keeps CompactShell's own width, centred.
    <div ref={setRoot} tabIndex={-1} data-companion="" className="fixed inset-0 z-[var(--z-takeover)] flex justify-center bg-[var(--bg)] focus:outline-none">
      <CompactShell
        title="Companion"
        subtitle={bookLine(projectName)}
        status={<StatusBadge tone={playhead.tone} label={playhead.label} />}
        action={
          // Mock 07 draws Full app at 26 px, slightly smaller than the companion's own 28 px controls; `sm` (28 px, `--button-height-sm`)
          // is the closest fixed size without adding one the primitive does not have.
          <Button variant="secondary" size="sm" onClick={onFullApp}>
            <FontAwesomeIcon icon={faUpRightAndDownLeftFromCenter} /> Full app
          </Button>
        }
      >
        <p role="status" className="text-xs empty:hidden" style={{ color: 'var(--text-muted)' }}>
          {escapeArmed ? `Press ${exitKeys.join(' ')} again to return to the full app.` : ''}
        </p>
        <Section title="Script" first>
          {/* While it reads, the read-along draws the chapter's own heading; the title here would say it a second time (alignment audit XBO-16). */}
          {chapterTitle && !t.active && <p className="mb-2 font-semibold">{chapterTitle}</p>}
          <Toolbar label="Companion commands">
            <ToolbarButton
              disabled={Boolean(playOff)}
              // An icon with a tooltip that names the action and its key (rule 1). The key is this window's own, Record or stop, not Editing's Play.
              render={
                <IconButton
                  action={listening ? 'pause' : 'play'}
                  hint={tooltipWithKey(nameFor(listening ? 'pause' : 'play'), playKey.label)}
                  aria-keyshortcuts={playKey.aria}
                  aria-pressed={listening}
                  onClick={onPlayPause}
                  disabledReason={playOff}
                  size="sm"
                />
              }
            />
            <ToolbarButton
              render={
                <IconButton
                  action="stop"
                  label="Stop reading"
                  variant="danger"
                  onClick={onStop}
                  disabled={!t.active || t.host.phase === 'stopping'}
                  size="sm"
                />
              }
            />
            {t.active && (
              <ToolbarButton
                render={
                  <Button aria-label="Follow" onClick={follow.resume} disabled={follow.following} size="sm">
                    Follow
                  </Button>
                }
              />
            )}
          </Toolbar>
          {/* Its own scroll box, so the sections below stay in reach however long the chapter is; the cursor follows inside it. Framed, with
              a fade at its foot, so text it cuts off reads as more to scroll, not as a cropped card (XBO-16). */}
          {/* The resume prompt (or the credits warning) sits above the text box, not inside it: its choices must be in view without
              scrolling the box, which is only a few lines tall (#2649). */}
          {header && <div className="mt-2">{header}</div>}
          <InsetCard id="companion-script" className="mt-2">
            {/* The focus ring is the wrapper's outline: a mask clips its own element's outline, so the scrolling (masked) box inside can not draw it. */}
            <div data-testid="companion-script-focus" className="has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--focus)]">
              <div
                ref={scriptBox}
                tabIndex={0}
                role="group"
                aria-label="Script text, scrollable"
                // The fade says there is more to scroll; the unread line is all there is, and the fade would cover it.
                className={`max-h-[12rem] overflow-y-auto focus:outline-none ${textUnread ? 'p-1' : '[mask-image:linear-gradient(to_bottom,black_calc(100%-1.25rem),transparent)]'}`}
              >
                {textUnread ? (
                  <UnreadLine
                    failed={textFailed}
                    reading="Reading the chapter’s text…"
                    unread="The text was not read."
                    busy={textAgain.busy}
                    retry={() => {
                      askForScript();
                      return textAgain.press();
                    }}
                  />
                ) : (
                  <ReadAlongView session={t} follow={follow} marks={marks} onOpenMark={onOpenMark} hideKey dense />
                )}
              </div>
            </div>
          </InsetCard>
        </Section>
        <Section title="Pickups">
          <PickupsCompanionSummary />
        </Section>
        <Section title="Hotkeys (while this window has focus)">
          {/* Mock 07's two columns of key cap and action, one key per row with the caps right-aligned (XBO-17). Only the keys this window
              really answers: the mock's F9-F12 work from inside REAPER, which needs a global hotkey the app does not have, so they are not listed. */}
          <dl className="grid grid-cols-[max-content_1fr] items-center gap-x-3 gap-y-1.5">
            {playKeys.length > 0 && (
              <>
                <dt className="flex justify-end">
                  <Kbd keys={playKeys} />
                </dt>
                <dd>Play or pause</dd>
              </>
            )}
            {exitKeys.length > 0 && (
              <>
                <dt className="flex justify-end gap-1">
                  <Kbd keys={exitKeys} />
                  <Kbd keys={exitKeys} />
                </dt>
                <dd>Full app</dd>
              </>
            )}
          </dl>
          <p className="mt-2 text-xs" style={{ color: 'var(--text-muted)' }}>
            Hotkeys that reach this panel from REAPER are not available yet.
          </p>
        </Section>
        <Section title="This chapter">
          <CompanionThisChapter chapterId={chapterId} chapter={thisChapter} sessionActive={t.active} />
        </Section>
        {/* Not built yet: last, so the working sections come first (XBO-32). */}
        <Section title="Note at playhead" badge={<StatusBadge tone="neutral" label="Coming soon" />} />
      </CompactShell>
    </div>,
    document.body,
  );
}
