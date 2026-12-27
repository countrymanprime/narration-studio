import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { HIT_AREA_PLACED } from '../../primitives/hitArea';
import { Button } from '../../primitives/Button';
import { Icon } from '../../primitives/Icon';
import { IconButton } from '../../primitives/IconButton';
import { TooltipTarget } from '../../primitives/Tooltip';
import { PeaksCanvas } from './PeaksCanvas';
import type { PeaksSegment } from './peaksJoin';
import { clusterPins, earliestInView, type Band, type Pin, clusterName, nextInCluster } from './pins';
import { centreWindow, edgeStep, followSecond, MIN_WINDOW, nudgeWindow, resizeWindow, stepLength, zoomWindow, type TimeWindow } from './windowMath';
import { clock, clockRange, clockRangeShown } from '../../../clock';
import { sliderStep } from '../../../input/sliderStep';
import { noteTime } from '../findingFormat';
import { plural } from '../../../plural';

/** The ruler's clock: minutes always two digits, as the mock draws it. */
const at = (seconds: number): string => clock(seconds, { full: true });

const WAVE_HEIGHT = 84;
const OVERVIEW_HEIGHT = 34;
/** Width assumed where nothing can be measured (jsdom), so pins cluster the same everywhere. */
const FALLBACK_WIDTH = 860;

/** A pin's press target: 24 px (the hit-area floor), centred on its time and on one line along the top, whatever the dot's size (R3PF-6). */
const PIN_TARGET = 'flex size-6 items-center justify-center rounded-full';
/** Where a pin stands, by the middle of its target. */
const PIN_PLACE = 'absolute top-0 -translate-x-1/2';
const PIN_HALF = '0.75rem';
/** The dot drawn in the target: a pin's 12 px (16 px selected), or a cluster's numbered 20 px. */
const PIN_DOT = 'flex items-center justify-center rounded-full border-2';

/** `percent` along the track, kept `half` in from either end, so a mark centred on the chapter's start or end stays inside the card's text
 * edges instead of hanging half out (alignment audit XPF-15). */
const inTrack = (percent: number, half: string): string => `clamp(${half}, ${percent}%, calc(100% - ${half}))`;

function useWidth(): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(FALLBACK_WIDTH);
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const measure = (): void => setWidth(Math.max(1, Math.round(element.clientWidth)) || FALLBACK_WIDTH);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

export type WaveformWindowProps = {
  /** The chapter's length in seconds. */
  total: number;
  window: TimeWindow;
  onWindowChange: (window: TimeWindow) => void;
  segments: readonly PeaksSegment[];
  pins: readonly Pin[];
  bands?: readonly Band[];
  /** The playhead, in seconds, or null. */
  playhead?: number | null;
  selectedId: string | null;
  /** A press on a pin: the narrator's own choice of a note. */
  onPin: (id: string) => void;
  /** A note the waveform chooses itself, once the window has been moved off the selected one. Left out: as a press on its pin. */
  onFollow?: (id: string) => void;
  /** The notes in this chapter, for the waveform's name. */
  noteCount: number;
  /** What is drawn along the bottom of the zoomed waveform, under the pins, and how high it stands; a band's name stands above it. */
  lanes?: ReactNode;
  lanesHeight?: number;
  /** The chosen note as the list writes it (`time` null for a note with none), named where the Note panel lies under the list (#4799). */
  chosen?: { time: string | null; words: string };
};

/**
 * The windowed waveform: an overview of the whole chapter with a draggable window (its edges are handles that resize it), and below it the
 * zoomed waveform with the note pins, bands and playhead. Pins, bands and the window are props, so nothing here knows about findings or takes.
 * The window follows the selected pin; moving the whole window off the selection selects the earliest pin in view. A zoom, by the buttons or by an edge,
 * never changes the selection (#4683).
 */
export function WaveformWindow({
  total,
  window: win,
  onWindowChange,
  segments,
  pins,
  bands = [],
  playhead = null,
  selectedId,
  onPin,
  onFollow = onPin,
  noteCount,
  lanes,
  lanesHeight = 0,
  chosen,
}: WaveformWindowProps) {
  const [waveRef, width] = useWidth();
  const overviewRef = useRef<HTMLDivElement>(null);
  const windowRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const grab = useRef(0);
  const edge = useRef<'start' | 'end' | null>(null);
  const [grabbing, setGrabbing] = useState(false);
  const [latest, setLatest] = useState(win);

  // The window follows the selected note: one outside the window centres it, one inside leaves it.
  const selected = pins.find((pin) => pin.id === selectedId);
  useLayoutEffect(() => {
    if (!selected) return;
    const next = followSecond(win, selected.sec, total);
    if (next !== win) onWindowChange(next);
    // Only a change of selection follows; the window moving by hand must not pull itself back.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  useEffect(() => setLatest(win), [win]);

  /** After a window move settles, a selection left out of view gives way to the earliest note in view. */
  const settle = (next: TimeWindow): void => {
    if (selected && (selected.sec < next.start || selected.sec > next.start + next.len)) {
      const first = earliestInView(pins, next.start, next.len);
      if (first) onFollow(first.id);
    }
  };
  const change = (next: TimeWindow, settled: boolean): void => {
    setLatest(next);
    onWindowChange(next);
    if (settled) settle(next);
  };

  const secAt = (event: PointerEvent): number => {
    const rect = overviewRef.current?.getBoundingClientRect();
    return rect && rect.width ? ((event.clientX - rect.left) / rect.width) * total : 0;
  };
  const onDown = (event: PointerEvent): void => {
    if (event.button !== 0 || edge.current) return;
    // A press or drag anywhere on the strip is the window's, as a press on a slider's track is: the arrows then move it, not the chapter (#4833).
    // The press's own default would put the keyboard back on the page.
    event.preventDefault();
    windowRef.current?.focus({ preventScroll: true, focusVisible: false } as FocusOptions);
    dragging.current = true;
    const at = secAt(event);
    grab.current = at >= win.start && at <= win.start + win.len ? at - (win.start + win.len / 2) : 0;
    setGrabbing(true);
    change(centreWindow(win, at - grab.current, total), false);
    try {
      overviewRef.current?.setPointerCapture(event.pointerId);
    } catch {
      // Not every environment can capture the pointer.
    }
  };
  const onMove = (event: PointerEvent): void => {
    if (dragging.current) change(centreWindow(win, secAt(event) - grab.current, total), false);
    else if (edge.current) change(resizeWindow(win, edge.current, secAt(event), total), false);
  };
  const onUp = (): void => {
    if (!dragging.current && !edge.current) return;
    // Only a move of the whole window chooses again; an edge is a closer or wider look.
    const moved = dragging.current;
    dragging.current = false;
    edge.current = null;
    setGrabbing(false);
    if (moved) settle(latest);
  };

  const keyStep = (event: KeyboardEvent) => {
    const step = sliderStep(event);
    if (!step) return null;
    // The page must not scroll, and its chapter-step arrows must not also fire.
    event.preventDefault();
    event.stopPropagation();
    return step;
  };
  const onWindowKey = (event: KeyboardEvent): void => {
    const step = keyStep(event);
    if (!step) return;
    change(step.toEnd ? centreWindow(win, step.dir > 0 ? total : 0, total) : nudgeWindow(win, step.dir, total, step.big), true);
  };
  const onEdgeKey = (which: 'start' | 'end') => (event: KeyboardEvent) => {
    const step = keyStep(event);
    if (!step) return;
    const here = which === 'start' ? win.start : win.start + win.len;
    // Past the chapter's end either way: `resizeWindow` keeps the edge inside its own lowest and highest.
    change(resizeWindow(win, which, here + step.dir * (step.toEnd ? total : edgeStep(step.big)), total), false);
  };

  const min = Math.min(MIN_WINDOW, total);
  const end = win.start + win.len;
  const handle = (which: 'start' | 'end') => {
    const here = which === 'start' ? win.start : end;
    const low = which === 'start' ? 0 : win.start + min;
    const high = which === 'start' ? end - min : total;
    return (
      <span
        key={which}
        role="slider"
        tabIndex={0}
        aria-label={which === 'start' ? 'Window start' : 'Window end'}
        aria-orientation="horizontal"
        aria-valuemin={Math.round(low)}
        aria-valuemax={Math.round(high)}
        aria-valuenow={Math.round(here)}
        aria-valuetext={at(here)}
        data-edge={which}
        data-key-strip="window-edge"
        // Drawn 12 px wide; HIT_AREA_PLACED takes presses in a 24 px band around it, so a pointer need not land on the bar (WCAG 2.2 target size).
        className={`absolute top-0 h-full w-3 -translate-x-1/2 cursor-ew-resize touch-none rounded bg-[var(--accent)] opacity-60 hover:opacity-100 focus-visible:opacity-100 ${HIT_AREA_PLACED}`}
        // Kept inside the track: at the chapter's start or end a centred handle hung half outside the card's text edge (XPF-15).
        style={{ left: inTrack((here / total) * 100, '0.375rem') }}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.stopPropagation();
          edge.current = which;
          try {
            event.currentTarget.setPointerCapture(event.pointerId);
          } catch {
            // Not every environment can capture the pointer.
          }
        }}
        onPointerMove={(event) => edge.current === which && onMove(event)}
        onPointerUp={(event) => {
          event.stopPropagation();
          onUp();
        }}
        onKeyDown={onEdgeKey(which)}
      />
    );
  };

  const zoomOutTo = stepLength(win.len, 1, total);
  const zoomInTo = stepLength(win.len, -1, total);
  // A zoom is a closer or wider look, never a choice of another note: a selected note in view stays in view, the window centred on it where zooming
  // about the middle would lose it; one already out of view, or none, leaves the zoom about the middle.
  const zoom = (dir: 1 | -1): void => {
    const next = zoomWindow(win, dir, total);
    if (!next) return;
    const inView = selected && selected.sec >= win.start && selected.sec <= win.start + win.len;
    change(inView ? followSecond(next, selected.sec, total) : next, false);
  };
  // Where the selected note lies when the window has been moved off it: the way back to it (#4763).
  const away = selected ? (selected.sec < win.start ? 'earlier' : selected.sec > end ? 'later' : null) : null;
  const backName = selected && away ? `Show the selected note, ${away}, ${noteTime(selected.sec)}` : '';
  // The button goes once the note is in view, and the focus goes to the note's pin.
  const toPin = useRef(false);
  const wave = waveRef;
  useLayoutEffect(() => {
    if (!toPin.current || away) return;
    toPin.current = false;
    const pins = wave.current?.querySelectorAll<HTMLElement>('[data-pin], [data-cluster]') ?? [];
    Array.from(pins)
      .find((pin) => pin.dataset.pin === selectedId || pin.dataset.cluster?.split(',').includes(selectedId ?? ''))
      ?.focus({ preventScroll: true });
  });
  const showSelected = (): void => {
    if (!selected) return;
    toPin.current = true;
    change(followSecond(win, selected.sec, total), false);
  };
  const clusters = clusterPins(pins, win.start, win.len, width);
  const x = (sec: number): number => ((sec - win.start) / win.len) * 100;
  const label = `Chapter waveform, ${clockRange(win.start, end, { full: true })}, ${plural(noteCount, 'note')} in this chapter`;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2 text-sm">
        <span className="text-[var(--text-muted)]">Showing</span>
        {/* Where the chosen note is named after the times, the line stays one line and the words give way; with the panel beside, the button wraps
            under the times where the line is too narrow. The zoom buttons stay where they are. */}
        <span className={`flex min-w-0 flex-1 items-center gap-2 ${chosen ? 'min-[1180px]:flex-wrap' : 'flex-wrap'}`}>
          <span className={`font-mono text-[var(--text)] ${chosen ? 'whitespace-nowrap' : ''}`} data-window-label>
            {clockRangeShown(win.start, end, { full: true })}
          </span>
          {selected && away ? (
            <TooltipTarget text={backName} className="flex-none">
              <Button variant="secondary" size="sm" aria-label={backName} onClick={showSelected}>
                <Icon name={away === 'earlier' ? 'noteEarlier' : 'noteLater'} /> <span className="font-mono">{noteTime(selected.sec)}</span>
              </Button>
            </TooltipTarget>
          ) : null}
          {chosen ? (
            // The button says the time of a note outside the window, in the time's place.
            <span className="w-0 min-w-0 flex-1 truncate text-[var(--text-muted)] min-[1180px]:hidden" title={chosen.words} data-chosen-note>
              {chosen.time !== null && !away ? (
                <>
                  Note <span className="font-mono">{chosen.time}</span> ·{' '}
                </>
              ) : null}
              {chosen.words}
            </span>
          ) : null}
        </span>
        <TooltipTarget text="Zoom out">
          <IconButton action="zoomOut" repeats disabledReason={zoomOutTo == null ? 'Zoom out' : undefined} onClick={() => zoom(1)} />
        </TooltipTarget>
        <TooltipTarget text="Zoom in">
          <IconButton action="zoomIn" repeats disabledReason={zoomInTo == null ? 'Zoom in' : undefined} onClick={() => zoom(-1)} />
        </TooltipTarget>
      </div>

      <div
        ref={overviewRef}
        data-overview
        data-grabbing={grabbing || undefined}
        className="relative touch-none select-none"
        style={{ height: OVERVIEW_HEIGHT }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
      >
        <div className="absolute inset-0">
          <PeaksCanvas segments={segments} from={0} to={total} height={OVERVIEW_HEIGHT} playhead={playhead} />
        </div>
        <div
          ref={windowRef}
          role="slider"
          tabIndex={0}
          data-key-strip="window"
          aria-label="Window"
          aria-orientation="horizontal"
          aria-valuemin={0}
          aria-valuemax={Math.round(Math.max(0, total - win.len))}
          aria-valuenow={Math.round(win.start)}
          aria-valuetext={`Showing ${clockRange(win.start, end, { full: true })}`}
          className="absolute top-0 h-full cursor-grab rounded border-2 border-[var(--accent)] bg-[var(--accent-soft)] opacity-50 focus-visible:opacity-90"
          style={{ left: `${(win.start / total) * 100}%`, width: `${Math.max(0.8, (win.len / total) * 100)}%` }}
          onKeyDown={onWindowKey}
        />
        {handle('start')}
        {handle('end')}
      </div>

      <div ref={waveRef} role="group" aria-label={label} className="relative" style={{ height: WAVE_HEIGHT }}>
        <PeaksCanvas segments={segments} from={win.start} to={end} height={WAVE_HEIGHT} playhead={playhead} />
        {bands.map((band) => {
          const x0 = Math.max(0, x(band.start));
          const x1 = Math.min(100, x(band.end));
          if (x1 <= x0) return null;
          return (
            <div
              key={band.id}
              data-band={band.id}
              // See-through, so the trace under the playing take still shows, its label at the bottom, clear of the pins along the top (R3PF-1).
              className={`pointer-events-none absolute top-1 flex items-end overflow-hidden rounded border text-xs ${band.tone === 'ok' ? 'border-[var(--ok)] bg-[color-mix(in_srgb,var(--ok-soft)_45%,transparent)] text-[var(--ok-text)]' : 'border-[var(--line-strong)] text-[var(--text-muted)]'}`}
              // The band ends where the lanes begin, so its edge crosses none of them and its name stands above them; with none it stops 4 px short.
              style={{ left: `${x0}%`, width: `${x1 - x0}%`, bottom: Math.max(4, lanesHeight) }}
            >
              <span className="px-1">{band.label}</span>
            </div>
          );
        })}
        {lanes}
        {clusters.map((cluster) => {
          if (cluster.pins.length > 1) {
            const name = clusterName(cluster, selectedId);
            const held = cluster.pins.some((pin) => pin.id === selectedId);
            return (
              <TooltipTarget key={cluster.pins[0].id} text={name} className={PIN_PLACE} style={{ left: inTrack((cluster.x0 / width) * 100, PIN_HALF) }}>
                {/* native-control-ok: a pin is placed on the waveform by time and must be a plain focusable mark; no primitive positions itself. */}
                <button
                  type="button"
                  aria-label={name}
                  aria-pressed={held}
                  data-cluster={cluster.pins.map((p) => p.id).join(',')}
                  onClick={() => onPin(nextInCluster(cluster, selectedId))}
                  className={`${PIN_TARGET} [&>span]:border-[var(--text)] [&>span]:bg-[var(--surface)] [&>span]:text-xs [&>span]:font-bold [&>span]:text-[var(--text)] ${held ? '[&>span]:size-6 [&>span]:border-[3px]' : '[&>span]:size-5'}`}
                >
                  <span className={PIN_DOT}>{cluster.pins.length}</span>
                </button>
              </TooltipTarget>
            );
          }
          const pin = cluster.pins[0];
          const isSelected = pin.id === selectedId;
          return (
            // native-control-ok: a pin is placed on the waveform by time and must be a plain focusable mark; no primitive positions itself.
            <button
              key={pin.id}
              type="button"
              aria-label={pin.label}
              aria-pressed={isSelected}
              data-pin={pin.id}
              data-hollow={pin.done || undefined}
              onClick={() => onPin(pin.id)}
              className={`${PIN_TARGET} ${PIN_PLACE}`}
              style={{ left: inTrack((cluster.x0 / width) * 100, PIN_HALF) }}
            >
              <span
                className={`${PIN_DOT} ${isSelected ? 'size-4' : 'size-3'}`}
                style={{ borderColor: pin.colour, background: pin.done ? 'var(--surface)' : pin.colour }}
              />
            </button>
          );
        })}
        {playhead != null && playhead >= win.start && playhead <= end ? (
          <div aria-hidden="true" data-playhead className="absolute top-0 h-full w-0.5 bg-[var(--text)]" style={{ left: `${x(playhead)}%` }} />
        ) : null}
      </div>
    </div>
  );
}
