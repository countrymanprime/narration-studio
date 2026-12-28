import { Fragment, memo, useCallback, useEffect, useMemo, useRef, type CSSProperties, type ReactNode, type Ref } from 'react';
import { closableLayerOpen } from '../../../input/targets';
import { askFocus } from '../../../hooks/focusIsLost';
import {
  boothUnits,
  readingParagraphs,
  unitWords,
  type BoothUnit,
  type ParagraphNote,
  type ReadingParagraph,
  type UnitWords,
  type WordDecoration,
} from './boothUnits';
import type { EntityColour } from '../../../kinds/entityColour';
import { markToken } from '../../../kinds/narratorMark';
import { wordMarks, type WordMarks } from './wordMarks';
import { positionOf, unitAtPosition, type ReadingPosition } from './readingPosition';
import { ReaderColumn } from '../../primitives/ReaderColumn';
import { DEFAULT_TEXT_PREFS, readerColumn } from '../../script/page/tools/text/readerText';
import { SpeakerChip } from './SpeakerChip';
import type { SpeakerChoice } from './SpeakerPickList';
import { useBrowseView, type BrowseView } from './useBrowseView';
import { TooltipTarget } from '../../primitives/Tooltip';
import { tabGoesBack, tabIsMovingFocus } from '../../primitives/echoGuard';
import { outOfTabSight, tabStopPast } from '../../primitives/tabbables';
import { PressKeyContext, withPressKey, type PressKey } from '../../../input/pressKey';
import { clamp } from '../../../clamp';
import { plural } from '../../../plural';

/** The Booth text sizes: 24 to 72 px in steps of 4. */
export const TEXT_SIZE = { min: 24, max: 72, step: 4 } as const;
export const textSizePx = (size: number): number => clamp(Math.round(size / TEXT_SIZE.step) * TEXT_SIZE.step, TEXT_SIZE.min, TEXT_SIZE.max);

type PickupLine = { paragraphId: string; done: boolean };

type Props = {
  paragraphs: readonly ReadingParagraph[];
  /** Where the narrator is. Left out: the first word. */
  position?: ReadingPosition;
  /**
   * Where a cold read hears the narrator (#2251 item 13): drawn as a ghost, a dashed outline and a muted wash with a dashed tick for
   * a caret, never the real cursor's fill. While it is given the view follows it; when it goes the view eases back to `position`.
   */
  ghost?: ReadingPosition;
  /** The view has been moved off the reading position by the wheel or the page keys. */
  browse: boolean;
  onBrowse: (on: boolean) => void;
  /** A click on a word. The view also snaps back from browsing. */
  onSeek: (paragraphId: string, word: number) => void;
  /** A click on a note under a paragraph, by the note's id. */
  onNote?: (id: string) => void;
  /** A click on empty space: not on a sentence, a note or a speaker chip. */
  onBackground?: () => void;
  /** Who can speak a quoted phrase, narrator excluded; the picker offers these. */
  speakers: readonly string[];
  /** The speaker's own colour (`speakerColour`, D6: its entry's, no hash); none for a speaker with no entry. */
  speakerColour?: (speaker: string) => EntityColour | undefined;
  onSetSpeaker: (phraseKey: string, choice: SpeakerChoice) => void;
  /** Story Bible tints and marked-word underlines, and the notes drawn under a paragraph. */
  decorations?: readonly WordDecoration[];
  notes?: readonly ParagraphNote[];
  /** Paragraphs a suspected skip or restart points at. */
  pickupLines?: readonly PickupLine[];
  /** Px; the page slice owns the preference. Clamped to 24 to 72 in steps of 4. */
  size: number;
  /** A CSS font-family for the text. */
  font?: string;
  /** The column's CSS max-width (`useTextChoices`' column, the Reader text column width). Left out: Medium, the Reader text default. */
  width?: string;
  viewRef?: Ref<BrowseView>;
  /** Ids of the paragraphs that open a page after the first: each gets 2em above it and its marker sits 0.8 of the text size clear of the first line, so its page-break marker (`PageBreaks`) has room. */
  pageStarts?: ReadonlySet<string>;
  /** The key that presses a focused control, named in the hint on each label and flag. */
  pressKey?: PressKey;
  /** During a take no hint names it, so nothing covers what is being read; the key still works. */
  quiet?: boolean;
  /** Drawn inside the text column, which is `relative` and moves with the text: the bookmark ribbons (`BookmarkRibbons`). */
  margin?: ReactNode;
};

type Mode = 'done' | 'cur' | 'next';

// The chapter heading opens the text at the column's edge like every line (#2251 item 7): the title semibold, the subtitle under it regular
// and a step smaller, both in source casing (design-system "Chapter names"), with a full line before the first paragraph. Its words are
// read text like any other, so the reading tones still apply; the subtitle is not dimmed, which would read as already read.
const HEADING_LOOK: Record<'title' | 'subtitle' | 'none', string> = { title: 'font-semibold', subtitle: 'text-[0.85em]', none: '' };

type UnitProps = {
  unit: BoothUnit;
  index: number;
  mode: Mode;
  wcur: number;
  /** The word of this sentence a cold read hears, or -1. */
  ghost: number;
  words: UnitWords;
  paragraph: ReadingParagraph;
  speakers: readonly string[];
  colour?: EntityColour;
  onSeek: (paragraphId: string, word: number) => void;
  onSetSpeaker: (phraseKey: string, choice: SpeakerChoice) => void;
  seekWord: (unit: BoothUnit, word: number) => number;
};

// Only what has been read is dimmed: the sentence being read keeps the full text colour from its current word on (the words before it are dimmed
// one by one, `said` in `UnitView`), and every sentence not yet read keeps it whole (the mock's --bup is --ink).
const MODE_TONE: Record<Mode, string> = { done: 'text-[var(--text-muted)]', cur: 'text-[var(--text)]', next: 'text-[var(--text)]' };

type Token = UnitWords['words'][number];

// The ghost (a cold read's word) in a second channel, shape and tone, so it never relies on colour: a dashed outline and a muted wash,
// and a dashed vertical tick where the real cursor has a filled caret.
const GHOST =
  'outline-dashed outline-[0.06em] outline-offset-[0.04em] outline-[var(--text-muted)] bg-[color-mix(in_srgb,var(--text-muted)_14%,transparent)] after:absolute after:top-[-0.34em] after:left-1/2 after:h-[0.22em] after:-translate-x-1/2 after:border-l-[0.07em] after:border-dashed after:border-[var(--text-muted)] after:content-[""]';

// What a word is drawn with beyond its position: the marks on it (`wordMarks`) and a search match. The word being read keeps its own fill
// and text colour, and a word already read is dimmed.
function wordLook(token: Token, marks: WordMarks, now: boolean, said: boolean): CSSProperties | undefined {
  // A search match: the accent tint, and the one chosen is ringed. It wins over a name's tint so the match is what the eye finds.
  const find: CSSProperties | undefined =
    token.find?.kind === 'find'
      ? { background: 'var(--accent-soft)', color: 'var(--text)', ...(token.find.current ? { boxShadow: '0 0 0 0.08em var(--accent)' } : {}) }
      : undefined;
  if (!marks.base && !find) return undefined;
  const look: CSSProperties = { ...marks.base, ...find };
  if (now) {
    delete look.background;
    delete look.color;
  } else if (said) look.color = 'var(--text-muted)';
  return look;
}

/**
 * The word nearest to a point inside `root` (a click in the space between words or sentences, past a line's end or below the last line): a click never
 * lands on a word the narrator did not point at. The line the click is nearest to decides first, then the nearest word along it, so a click right of a
 * short line does not jump to the end of a longer line above. A word that wraps at a hyphen has a box on each line, so each fragment is measured, not the
 * one box around both.
 */
function nearestWord(root: HTMLElement, x: number, y: number): HTMLElement | null {
  let best: { element: HTMLElement; dy: number; dx: number } | null = null;
  for (const element of root.querySelectorAll<HTMLElement>('[data-word]')) {
    const fragments = element.getClientRects();
    for (const box of fragments.length ? Array.from(fragments) : [element.getBoundingClientRect()]) {
      const dx = Math.max(box.left - x, 0, x - box.right);
      const dy = Math.max(box.top - y, 0, y - box.bottom);
      if (!best || dy < best.dy || (dy === best.dy && dx < best.dx)) best = { element, dy, dx };
    }
  }
  return best?.element ?? null;
}

/** The controls set in the text whose press is their own and never chooses a word. */
const TEXT_CONTROL = '[data-speaker-chip],[data-bm],[data-note]';

/**
 * Whether the press now being clicked closed a list or a panel. Noted when the button goes down, on the window ahead of the popup's own listeners, since
 * it has closed by the click. The second press of a double click keeps the first's answer: a double click to dismiss chose no word. A press on the
 * trigger of an open popup is that trigger's own.
 */
function useClosingPress(): { readonly current: boolean } {
  const closing = useRef(false);
  useEffect(() => {
    let open = false;
    const down = (event: PointerEvent) => {
      // The side panel as a drawer is a layer too: it closes on this press, and the clicks that follow it in a double or triple click land on the text.
      const drawer = event.target instanceof Element && event.target.closest('[data-booth-side-scrim]') !== null;
      open = drawer || (closableLayerOpen() && !(event.target instanceof Element && event.target.closest('[aria-expanded="true"]')));
    };
    const pressed = (event: MouseEvent) => {
      if (event.button === 0) closing.current = open || (event.detail >= 2 && closing.current);
    };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('mousedown', pressed, true);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('mousedown', pressed, true);
    };
  }, []);
  return closing;
}

/**
 * Whether a click is on something drawn inside the element that heard it. A list opened from a speaker chip is portaled out of the text, yet React still
 * sends its clicks up to the paragraph: a click in its search box must not move the reading position (#4259).
 */
const inOwnDom = (event: { currentTarget: Element; target: EventTarget }): boolean => event.currentTarget.contains(event.target as Node);

// One sentence. A click on a word seeks to it; a click between words seeks to the word nearest the click.
const UnitView = memo(function UnitView({ unit, index, mode, wcur, ghost, words, paragraph, speakers, colour, onSeek, onSetSpeaker, seekWord }: UnitProps) {
  return (
    <>
      {(unit.quoted || unit.toldAsNarration) && !unit.cont ? (
        <SpeakerChip
          phraseKey={unit.key}
          speaker={unit.speaker}
          narration={unit.toldAsNarration}
          confirmed={unit.confirmed}
          colour={colour}
          speakers={speakers}
          onSetSpeaker={onSetSpeaker}
        />
      ) : null}
      <span
        data-unit={index}
        data-state={mode}
        className={`cursor-pointer rounded-md motion-ok:transition-colors ${MODE_TONE[mode]}`}
        onClick={(event) => {
          // A click on a word chooses it; one in the space around the words goes to the paragraph's handler, which finds the nearest word.
          const word = (event.target as HTMLElement).closest<HTMLElement>('[data-word]');
          // The text moves under the pointer after the first click, so the second of a double click chooses nothing (#4610).
          if (word && event.detail !== 2) onSeek(paragraph.id, seekWord(unit, Number(word.dataset.word)));
        }}
      >
        {words.lead}
        {words.words.map((token) => {
          const now = mode === 'cur' && token.index === wcur;
          // Words already read are dimmed one by one, not by sentence: every word of a sentence read, and the words before the cursor in the one being read.
          const said = mode === 'cur' && token.index < wcur;
          const read = mode === 'done' || said;
          const heard = token.index === ghost;
          const marked = wordMarks(token.marks, token.entities, now, token.find);
          const look = wordLook(token, marked, now, said);
          return (
            <Fragment key={token.index}>
              <span
                data-word={token.index}
                data-current={now ? '' : undefined}
                data-read={read ? '' : undefined}
                data-ghost={heard ? '' : undefined}
                data-find={token.find ? (token.find.kind === 'find' && token.find.current ? 'current' : 'match') : undefined}
                aria-current={now ? 'true' : undefined}
                aria-description={[now ? 'Current word' : heard ? 'Cold read: heard here' : ''].filter(Boolean).join('. ') || undefined}
                title={token.marks.map((mark) => mark.title).join(', ') || undefined}
                style={look}
                className={`relative rounded-[0.12em] motion-ok:transition-colors ${
                  now
                    ? 'bg-[var(--accent)] text-[var(--accent-contrast)] shadow-[0_0_0_0.08em_var(--accent)] before:absolute before:top-[-0.3em] before:left-1/2 before:-translate-x-1/2 before:border-x-[0.18em] before:border-t-[0.2em] before:border-x-transparent before:border-t-[var(--accent)] before:content-[""]'
                    : ''
                } ${said ? 'text-[var(--text-muted)]' : ''} ${heard ? GHOST : ''}`}
              >
                {marked.lines.reduceRight<ReactNode>(
                  (inner, line) => (
                    <span data-mark-line="" style={line}>
                      {inner}
                    </span>
                  ),
                  token.text,
                )}
              </span>
              {token.gap}
            </Fragment>
          );
        })}
      </span>{' '}
    </>
  );
});

// The Booth's teleprompter text (the research mock's Teleprompter): the sentence being read and the ones not yet read are lit, only the ones read are dimmed, the
// word being read is marked (an accent tint with a caret), and the line stays 40% down the box. The wheel and Page keys
// move the view by pixels and leave the reading position alone (DQ-17). Everything it shows arrives as props; it stores nothing.
/** About how tall a paragraph is in ems: lines of about 45 characters at a line height of 1.5, and a line at least. */
function estimatedEm(text: string): number {
  return Math.max(1, Math.ceil(text.length / 45)) * 1.5;
}

/** The height of the fade over the text's top and bottom edges, the `h-[90px]` of the box's `before` and `after`. */
const FADE_PX = 90;

/**
 * Calls `done` once what pressing `control` opened has closed again (#4665): its list or editor, or for a note the side panel drawn over the text. Returns
 * the way to stop waiting.
 */
function onceClosed(control: HTMLElement, done: () => void): () => void {
  const isOpen = (): boolean =>
    control.hasAttribute('data-note')
      ? document.querySelector('[data-tab-cover]:not([hidden])') !== null
      : control.isConnected && control.getAttribute('aria-expanded') === 'true';
  let opened = false;
  const observer = new MutationObserver(() => {
    if (isOpen()) opened = true;
    else if (opened) {
      observer.disconnect();
      done();
    }
  });
  observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-expanded', 'hidden'] });
  return () => observer.disconnect();
}

export function BoothText({
  paragraphs: given,
  position,
  ghost,
  browse,
  onBrowse,
  onSeek,
  onNote,
  onBackground,
  speakers,
  speakerColour,
  onSetSpeaker,
  decorations,
  notes = [],
  pickupLines = [],
  size,
  font,
  width = readerColumn(DEFAULT_TEXT_PREFS.width),
  viewRef,
  pageStarts,
  margin,
  pressKey,
  quiet = false,
}: Props) {
  const paragraphs = useMemo(() => readingParagraphs(given), [given]);
  const units = useMemo(() => boothUnits(paragraphs), [paragraphs]);
  const words = useMemo(() => units.map((unit) => unitWords(paragraphs[unit.paragraphIndex], unit, decorations)), [units, paragraphs, decorations]);
  const at = (position && unitAtPosition(paragraphs, units, position)) ?? { cur: 0, wcur: 0 };
  const ghostAt = ghost ? unitAtPosition(paragraphs, units, ghost) : null;
  // The view follows the ghost while a cold read runs, and the real cursor otherwise.
  const followed = ghostAt ?? at;
  // The sentences of each paragraph, grouped once: a paragraph looking for its own among all of them each render is paragraphs × sentences.
  const unitsOf = useMemo(() => {
    const byParagraph: BoothUnit[][] = paragraphs.map(() => []);
    for (const unit of units) byParagraph[unit.paragraphIndex]?.push(unit);
    return byParagraph;
  }, [paragraphs, units]);
  // Per paragraph, how many marks some word of it has no room to draw: the row under the paragraph says so (#4377).
  const moreMarks = useMemo(() => {
    // A mark is counted by itself (two alike are two), a name once however many of its names match the words.
    const hidden = paragraphs.map(() => new Set<WordDecoration | string>());
    units.forEach((unit, i) => {
      for (const token of words[i]!.words) {
        // One mark in its own look and two lines: only a word with more than three can have one left over.
        if (token.marks.length + token.entities.length <= 3) continue;
        for (const mark of wordMarks(token.marks, token.entities, false).hidden)
          hidden[unit.paragraphIndex]?.add(mark.kind === 'entity' ? `name:${mark.title}` : mark);
      }
    });
    return hidden.map((set) => set.size);
  }, [paragraphs, units, words]);
  const readingParagraph = units[at.cur]?.paragraphIndex ?? -1;
  const ghostParagraph = ghostAt ? (units[ghostAt.cur]?.paragraphIndex ?? -1) : -1;

  const box = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLDivElement>(null);
  const closing = useClosingPress();
  const { onWheel, show } = useBrowseView({
    box,
    text,
    cur: followed.cur,
    wcur: followed.wcur,
    paragraphIndex: units[followed.cur]?.paragraphIndex,
    browse,
    onBrowse,
    viewRef,
  });

  const stopWaiting = useRef<() => void>(() => {});
  useEffect(() => () => stopWaiting.current(), []);

  // Every sentence is a memoised view: a step moves the reading position and must re-render the two sentences it touches, not every word of the
  // chapter. So what each sentence is given stays the same between renders: the callbacks read the latest props through a ref, and the list of
  // speakers is the same array until a name in it changes.
  const latest = useRef({ paragraphs, units, onBrowse, onSeek, onSetSpeaker });
  latest.current = { paragraphs, units, onBrowse, onSeek, onSetSpeaker };
  const seekWord = useCallback(
    (unit: BoothUnit, word: number): number =>
      positionOf(latest.current.paragraphs, latest.current.units, { cur: latest.current.units.indexOf(unit), wcur: word })?.word ?? 0,
    [],
  );
  const seek = useCallback((paragraphId: string, word: number) => {
    latest.current.onBrowse(false);
    latest.current.onSeek(paragraphId, word);
  }, []);
  const setSpeaker = useCallback((phraseKey: string, choice: SpeakerChoice) => latest.current.onSetSpeaker(phraseKey, choice), []);
  const speakersKey = speakers.join('\u0000');
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the names are the key: a new array with the same names is the same list
  const speakerList = useMemo(() => speakers, [speakersKey]);

  let index = -1;
  return (
    <div
      ref={box}
      onWheel={onWheel}
      // Tab never moves the reading: it stops only on the labels and flags that can be read where the text stands, as in the Script (#4665). The browser
      // moves focus by document order, so one that lands out of sight goes on to the next in sight.
      data-tab-in-view={FADE_PX}
      onFocus={(event) => {
        const { currentTarget: root, target, relatedTarget } = event;
        if (!inOwnDom(event) || !tabIsMovingFocus(relatedTarget === null)) return;
        // The browser scrolls even a hidden-overflow box to what it focuses; the text moves only by its own transform.
        root.scrollTop = 0;
        if (!outOfTabSight(target)) return;
        // Moved on once this focus has been heard: inside it, the next control's events arrive out of order and its hint never closes.
        const next = tabStopPast(target, tabGoesBack());
        const ask = askFocus();
        queueMicrotask(() => {
          ask.give(() => next);
          ask.cancel();
        });
      }}
      // The reading can move on from under a focused label or flag. Pressing it then (the narrator's key, as the hint names it) shows it first, so what it opens is beside it.
      onKeyDownCapture={(event) => {
        const control = event.target as HTMLElement;
        if (!pressKey?.matches(event.nativeEvent) || !inOwnDom(event) || !outOfTabSight(control)) return;
        // A note with the side panel beside the text opens where it is already in sight: the text stays.
        if (control.hasAttribute('data-note') && !document.querySelector('[data-tab-cover]')) return;
        const back = show(control);
        stopWaiting.current();
        if (back) stopWaiting.current = onceClosed(control, back);
      }}
      // A press that closed a list or a panel does only that (#4664): its click reaches no word, so the place a take starts at does not move.
      onClickCapture={(event) => {
        // Never a word chosen; a control in the text (a speaker label, a flag, a note) still does its own job, as one outside the text does.
        if (event.detail === 0 || !closing.current || !inOwnDom(event) || (event.target as Element).closest(TEXT_CONTROL)) return;
        event.preventDefault();
        event.stopPropagation();
      }}
      onClick={(event) => {
        if (inOwnDom(event) && !(event.target as Element).closest('[data-unit],[data-note],button')) onBackground?.();
      }}
      data-booth-text
      // Focused only by the app, when the control that had the keyboard is gone (a plain line set to narration).
      tabIndex={-1}
      className="relative h-full overflow-hidden px-[calc(var(--page-gutter)+1.75rem)] outline-none before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:z-[2] before:h-[90px] before:bg-gradient-to-b before:from-[var(--bg)] before:to-transparent before:content-[''] after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:z-[2] after:h-[90px] after:bg-gradient-to-t after:from-[var(--bg)] after:to-transparent after:content-['']"
    >
      <PressKeyContext.Provider value={quiet ? null : pressKey}>
        <ReaderColumn
          ref={text}
          width={width}
          style={
            {
              fontSize: `${textSizePx(size)}px`,
              fontFamily: font,
              '--tsize': `${textSizePx(size)}px`,
            } as CSSProperties
          }
          // The Script's reading column, centred in the text area. Its lines are start-aligned (for a right-to-left paragraph too), never
          // justified, balanced or hyphenated: the lines break where they did.
          className="relative py-[30vh] text-start leading-[1.5] [overflow-wrap:anywhere] motion-ok:transition-transform motion-ok:duration-(--motion-slow)"
        >
          {paragraphs.map((paragraph, paragraphIndex) => {
            const pickup = pickupLines.find((line) => line.paragraphId === paragraph.id);
            // A paragraph starts at the column's edge with no first-line indent, half an em below the one before (#2251 item 8 asked for
            // less than the old 0.9em; the indent #2256 added in its place was never asked for).
            return (
              <p
                key={paragraph.id}
                dir="auto"
                data-paragraph={paragraph.id}
                // The browser skips painting and hit-testing a paragraph that is far from the view until it comes near (`content-visibility`), holding its place at
                // an estimated height: a 100,000-word chapter is 300,000 nodes, and a step used to repaint them all. The paragraph being read is drawn in
                // full, since its caret and glow reach past the paragraph's box, which a skipped paragraph would clip.
                style={{ '--est': `${estimatedEm(paragraph.text)}em` } as CSSProperties}
                data-pickup={pickup ? (pickup.done ? 'done' : 'open') : undefined}
                data-heading={paragraph.heading}
                // A click in the space between two sentences, past a line's end or below the last line goes to the word nearest to it.
                onClick={(event) => {
                  if (event.detail === 2 || !inOwnDom(event) || (event.target as Element).closest('[data-word],[data-note],button')) return;
                  const word = nearestWord(event.currentTarget, event.clientX, event.clientY);
                  const unit = word && latest.current.units[Number(word.closest<HTMLElement>('[data-unit]')?.dataset.unit)];
                  if (word && unit) seek(paragraph.id, seekWord(unit, Number(word.dataset.word)));
                }}
                className={`${pageStarts?.has(paragraph.id) ? 'mt-[2em]' : ''} ${paragraph.heading && !paragraphs[paragraphIndex + 1]?.heading ? 'mb-[1em]' : 'mb-[0.5em]'} text-start ${HEADING_LOOK[paragraph.heading ?? 'none']} [contain-intrinsic-size:auto_var(--est)] ${paragraphIndex === readingParagraph || paragraphIndex === ghostParagraph ? '[content-visibility:visible]' : '[content-visibility:auto]'} ${pickup ? `border-l-4 pl-3 ${pickup.done ? 'border-[var(--ok)]' : 'border-[var(--accent)]'}` : ''}`}
              >
                {unitsOf[paragraphIndex].map((unit) => {
                  index++;
                  const own = index;
                  return (
                    <UnitView
                      key={unit.key}
                      unit={unit}
                      index={own}
                      mode={own === at.cur ? 'cur' : own < at.cur ? 'done' : 'next'}
                      wcur={own === at.cur ? at.wcur : -1}
                      ghost={ghostAt && own === ghostAt.cur ? ghostAt.wcur : -1}
                      words={words[own]}
                      paragraph={paragraph}
                      speakers={speakerList}
                      colour={speakerColour?.(unit.speaker)}
                      onSeek={seek}
                      onSetSpeaker={setSpeaker}
                      seekWord={seekWord}
                    />
                  );
                })}
                {moreMarks[paragraphIndex] ? (
                  <span data-more-marks="" className="mt-2 block w-fit px-[0.8em] text-[0.42em] font-medium text-[var(--text-muted)]">
                    +{plural(moreMarks[paragraphIndex], 'mark')}
                  </span>
                ) : null}
                {notes
                  .filter((note) => note.paragraphId === paragraph.id)
                  .map((note) => (
                    // The note starts its own line under the paragraph; the hint's wrapper is an inline box, so a block holds it.
                    <span key={note.id} className="block w-fit">
                      <TooltipTarget text={withPressKey('Open note', quiet ? undefined : pressKey)} keyboardOnly>
                        {/* native-control-ok: a note set in the running text at its size, which Button's padded chrome would break */}
                        <button
                          type="button"
                          aria-keyshortcuts={quiet ? undefined : pressKey?.aria}
                          data-note={note.id}
                          onClick={() => onNote?.(note.id)}
                          // The end marker follows the mark's colour (D8).
                          style={note.colour ? { boxShadow: `inset 0.25em 0 0 var(${markToken(note.colour)})`, paddingLeft: '1.1em' } : undefined}
                          className="mt-2 block w-fit cursor-pointer rounded-md bg-[var(--accent-soft)] px-[0.8em] py-[0.4em] text-left text-[0.42em] font-medium text-[var(--accent-strong)]"
                        >
                          {note.name}: {note.text}
                        </button>
                      </TooltipTarget>
                    </span>
                  ))}
              </p>
            );
          })}
          {margin}
        </ReaderColumn>
      </PressKeyContext.Provider>
    </div>
  );
}
