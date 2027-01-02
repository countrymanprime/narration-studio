import { useRef, type ReactNode } from 'react';
import { StatusBadge } from '../../primitives/StatusBadge';
import { IconButton } from '../../primitives/IconButton';
import { isLow, summarize } from '../model';
import { useEditingPage } from '../script/EditingPageState';
import { clock, clockRange, clockRangeShown } from '../../../clock';
import { useSelectionActions } from './selectionActions';
import type { ScriptPlayback } from './useScriptPlayback';
import { plural } from '../../../plural';
import { useCommandKey } from '../../../input/commandKey';
import { useToastClearance } from '../../../hooks/useToastClearance';
import { useDrawerCover } from '../drawer/useDrawerCover';
import { overlay } from '../../../overlay/overlayService';

/**
 * The bar at the foot of the script: transport, what is selected, and what the selection can do. The actions are whatever the other slices
 * registered (`registerSelectionAction`); with none registered the right-hand side is empty. `end` is the chapter's length in seconds; `output` is the
 * output controls (speed, mute, volume and device), drawn after the clock. `unavailable` is the reason Play is off, when it is.
 */
export function SelectionBar({
  playback,
  end,
  narrow = false,
  output,
  unavailable,
  keys: keysButton,
  drawerOpen = false,
}: {
  playback: ScriptPlayback;
  end: number;
  narrow?: boolean;
  output?: ReactNode;
  /** Why nothing can play (the chapter has no audio to play): Play is off and its hint says so. */
  unavailable?: string;
  /** The Keys button (#5144), before the selection's actions. */
  keys?: ReactNode;
  /** The drawer is up: where it lies over the bar, the bar wraps into the part it leaves free (#5001). */
  drawerOpen?: boolean;
}) {
  const { doc, state, selected } = useEditingPage();
  // The keys the transport answers, as the buttons say them to a screen reader and as their labels find them.
  const playKey = useCommandKey('workspace.play').aria;
  const backKey = useCommandKey('workspace.word.prev').aria;
  const nextKey = useCommandKey('workspace.word.next').aria;
  // Messages rise above the bar instead of covering Play and the selection's buttons (the Booth's footer does the same).
  const bar = useRef<HTMLDivElement>(null);
  useToastClearance(bar, true, true);
  const { cover } = useDrawerCover(bar, drawerOpen);
  const actions = useSelectionActions('bar');
  const keys = state.sel ? selected : [];
  const summary = summarize(doc, keys, [], (s) => s);
  const has = summary.items.length > 0;
  const allCut = has && summary.items.every((i) => i.cut);
  // The buttons act on what their keys do: the selection, or else the word under the cursor (#4563).
  const acted = state.sel ? summary : summarize(doc, selected, [], (s) => s);
  const actedAllCut = acted.items.length > 0 && acted.items.every((i) => i.cut);
  const cursorItem = state.cursor ? doc.items[doc.index.get(state.cursor) ?? -1] : undefined;
  const at = (state.held ? null : state.playT) ?? (has ? summary.start : (cursorItem?.t0 ?? 0));
  const low = summary.audible.filter(isLow).length;
  const count = summary.items.length;
  const playLabel = playback.playing ? 'Pause' : has ? 'Play the selection' : 'Play from here';

  return (
    <div
      ref={bar}
      role="toolbar"
      aria-label="Playback and selection"
      // Over the scrim, so its buttons take a press with the drawer up. The padding leaves the drawer's part of the row empty, and the container
      // queries below read the width that is left.
      className={`@container/bar flex flex-wrap items-center gap-x-3.5 gap-y-2 border-t border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 ${cover ? 'relative z-[var(--z-panel)]' : ''}`}
      style={cover ? { paddingRight: cover + 14 } : undefined}
    >
      <div className="flex max-w-full min-w-0 items-center gap-1.5">
        <IconButton action="previousWord" aria-keyshortcuts={backKey} repeats onClick={() => playback.skip(-1)} />
        <IconButton
          action={playback.playing ? 'pause' : 'play'}
          label={playLabel}
          variant="primary"
          aria-keyshortcuts={playKey}
          {...(unavailable && !playback.playing ? { disabledReason: unavailable, onGatedPress: () => overlay.toast(unavailable) } : {})}
          onClick={playback.toggle}
        />
        <IconButton action="nextWord" aria-keyshortcuts={nextKey} repeats onClick={() => playback.skip(1)} />
        {/* The position (12 characters in `full`) and the chapter's length: where the row is too narrow (a small window) the length drops under the position, never cut off. From 60 to 72 rem of bar it sits under the position in any case, so the summary beside the transport keeps the bar's height (#3696). */}
        <span className="ml-1.5 min-w-0 font-['IBM_Plex_Mono',ui-monospace,monospace] text-[15px] font-medium @min-[60rem]/bar:@max-[72rem]/bar:ml-0 @min-[60rem]/bar:@max-[72rem]/bar:leading-[1.125rem]">
          <span className="whitespace-nowrap">{clock(at, { full: true })}</span>{' '}
          <span className="text-[length:var(--font-size-label)] whitespace-nowrap text-[var(--text-muted)] @min-[60rem]/bar:@max-[72rem]/bar:block @min-[60rem]/bar:@max-[72rem]/bar:leading-3.5">
            / {clock(end, { full: true })}
          </span>
        </span>
      </div>
      {output}
      {/* The selection's summary never makes the bar taller by itself where it sits beside the transport (from 60 rem): the words and the badge are one line and the range, with its length, a smaller one under them (a position is 12 characters, two of them 25 with their length), both inside the bar's own height. Below 60 rem the summary takes a row of its own under the transport, so the actions stay on the transport row at the right instead of
          dropping under the transport buttons like a second toolbar (alignment audit R3ED-9, XED-26). */}
      {/* Not a live region: the selection is said once, whole, by the overlay's announcer when it settles (`useAnnounceCursor`, "4 words selected, 00:00:03.623 to
          00:00:05.171"); read as it changed it came in fragments ("00:00:01.687", "0.4") just before a cut's toast, and a second line said it again (screen-reader
          walkthrough and qa-breaker B26 on #4253). */}
      <div
        data-bar-summary
        className="flex min-w-0 flex-[1_1_200px] flex-wrap items-center gap-x-2.5 gap-y-0.5 @max-[60rem]/bar:order-last @max-[60rem]/bar:basis-full @min-[60rem]/bar:gap-y-0 @min-[60rem]/bar:leading-[1.375rem]"
      >
        {has ? (
          <>
            <b>{plural(count, 'word')}</b>
            {summary.audible.length > 0 ? (
              <span
                className="order-last min-w-0 font-['IBM_Plex_Mono',ui-monospace,monospace] text-[length:var(--font-size-label)] text-[var(--text-muted)] @min-[60rem]/bar:basis-full @min-[60rem]/bar:leading-3.5"
                title={`${clockRange(summary.start, summary.end, { full: true })} · ${summary.len.toFixed(1)} s`}
              >
                {clockRangeShown(summary.start, summary.end, { full: true })} <span className="whitespace-nowrap">· {summary.len.toFixed(1)} s</span>
              </span>
            ) : null}
            {allCut ? (
              <StatusBadge tone="neutral" label="Cut" />
            ) : summary.allExtra ? (
              // Words said again are a second read (issue #2251 item 30), not words outside the script.
              <StatusBadge tone="danger" label={summary.items.length > 0 && summary.items.every((i) => i.dup) ? 'Read twice' : 'Not in the script'} />
            ) : (
              <StatusBadge tone="info" label="In the script" />
            )}
            {low > 0 ? <StatusBadge tone="warning" label={`${low} low confidence`} /> : null}
          </>
        ) : null}
      </div>
      <div data-bar-actions className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-2 @min-[60rem]/bar:@max-[72rem]/bar:gap-1">
        {keysButton}
        {actions.map((a) => (
          <span key={a.id} className="contents">
            {a.render({ doc, keys: selected, summary: acted, allCut: actedAllCut, place: 'bar', narrow })}
          </span>
        ))}
      </div>
    </div>
  );
}
