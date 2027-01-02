import {
  Fragment,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { LoadErrorPanel } from '../../../layout/LoadError';
import type { ChapterFailure } from '../layout/useLoadedParagraphs';
import type { ManuscriptChapter, ManuscriptParagraph } from '../../../../api/contracts/manuscript';
import { chapterHeading, headingName } from '../../../../chapterHeading';
import { EDITABLE } from '../../../../input/targets';
import { overlay } from '../../../../overlay/overlayService';
import { measureLineTop } from '../../bookmarks/ui/ribbonTops';
import { useJustChanged } from '../../../primitives/changeHighlight';
import { POPOVER_POPUP_SELECTOR } from '../../../primitives/Popover';
import { tabIsMovingFocus } from '../../../primitives/echoGuard';
import { ReaderColumn } from '../../../primitives/ReaderColumn';
import { outOfTabSight, tabbables } from '../../../primitives/tabbables';
import { openSelectionMenu, selectionToolbarButton } from '../tools/select/wordSelect';
import { READER_COLUMN_VAR } from '../tools/text/readerText';
import { buildLayerIndex, paragraphLayers, type Layer, type LayerSources } from './layers';
import { Para, type FindRange } from './Para';
import { loadReaderPosition, saveReaderPosition } from './readerPosition';

/** A Find match in a paragraph, in the order Find lists them. `chapterId` lets the reader go to a match in a chapter not read yet. */
type FindMatch = { paragraphId: string; chapterId?: string; start: number; end: number };
/** A paragraph to scroll to. `chapterId` lets the reader read a chapter it has not read yet. */
type ParagraphSpot = { chapterId: string; paragraphId: string };
/** A place in a paragraph: a bookmark's line. */
type BookmarkSpot = ParagraphSpot & { offset: number };
/** Which request the reader just honoured, so its owner clears it. */
type HandledRequest = 'chapter' | 'paragraph' | 'bookmark';

export type ReaderProps = {
  chapters: readonly ManuscriptChapter[];
  /** A chapter's paragraphs, or undefined while they are not read yet. Keep the arrays the same until the text changes. */
  paragraphsOf: (chapterId: string) => readonly ManuscriptParagraph[] | undefined;
  /** Why a chapter's text is missing, when its read failed: the block drawn where the text would be, until it is there. */
  failureOf?: (chapterId: string) => ChapterFailure | undefined;
  /** Called when a chapter's paragraphs are wanted (its body is about to be drawn), so the owner can read them. */
  onNeedParagraphs?: (chapterId: string) => void;
  sources: LayerSources;
  /** The reader's text settings as custom properties (font, size, spacing, column width); the popover that sets them is not this component's. */
  vars?: CSSProperties;
  /** The chapter to open at when nothing was remembered. */
  initialChapterId?: string;
  /** The chapter at the top of the reader changed. */
  onChapterInView?: (chapterId: string) => void;
  /** Requests to scroll, each honoured once and then cleared through `onHandled`. */
  pendingJump?: string | null;
  pendingPid?: ParagraphSpot | null;
  pendingBm?: BookmarkSpot | null;
  onHandled?: (request: HandledRequest) => void;
  /** The line the header names changed. */
  onLineInView?: (line: { chapterId: string; paragraphId: string }) => void;
  /** The chapter list stands beside the text rather than in a drawer over it. */
  chapterListBeside?: boolean;
  /** The page zoom, so a measured line is in the paragraph's own pixels. */
  zoom?: number;
  /** The matches, the current one, and `request`, which changes each time the narrator chooses a match, so choosing the current one again scrolls back to it. */
  find?: { matches: readonly FindMatch[]; current: number; request?: number } | null;
  activeMarkId?: string | null;
  /** The bookmark ribbons of a paragraph (the ribbon comes in through this slot). Keep the function the same between renders. */
  renderGutter?: (paragraph: ManuscriptParagraph) => ReactNode;
  /**
   * The chapter's card (the previous chapter's end marker, title, facts, prep state, record). With it the reader draws no heading of its own, so
   * the title shows once; without it, a bare heading. `near` is false for a chapter away from the view, whose text is not drawn either: the
   * owner draws its heading alone in a block of the card's height, so a long book does not draw a card for every chapter.
   */
  renderChapterCard?: (chapter: ManuscriptChapter, near: boolean) => ReactNode;
  /** Drawn before the first chapter: the opening credits. */
  before?: ReactNode;
  /** Drawn after the last chapter's text: the closing credits. */
  after?: ReactNode;
  /** The header's name for a section in `before` or `after` that is a boundary of its own (`data-bound`), by its `data-ch`. */
  sectionNames?: ReadonlyMap<string, string>;
  /** The sticky header's buttons. */
  toolbar?: ReactNode;
  /** Drawn between the sticky header and the text. */
  underHeader?: ReactNode;
  onPickSpeaker?: (cueId: string, anchor: DOMRect) => void;
  onShowAnnotation?: (id: string) => void;
  onShowEntry?: (id: string) => void;
  /** A click in the text puts the bookmark keys back to going from where the narrator is. */
  onTextClick?: () => void;
  /** Left and Right on the focused reader: the prep helper of the chapter in view. */
  onStepPrep?: (chapterId: string, direction: 1 | -1) => void;
  /** The open project's folder: the remembered place is kept under it, so each project opens where it was left. No project, no place kept. */
  projectFolder?: string;
};

/** How many chapters either side of the one in view have their text drawn; the rest are a block of the estimated height. */
const REACH = 2;
const EST_PX_PER_WORD = 0.6;
const SAVE_DELAY_MS = 250;
const NO_PARAS: readonly ManuscriptParagraph[] = [];
/** The room left above a line arrived at, and the least a reader needs under that room to still show the line. */
const GAP_ABOVE_LINK = 100;
const GAP_ABOVE_BOOKMARK = 120;
const LINE_ROOM = 40;
/** A reader too low for the usual gap puts the line at its top edge (a height of 0 is one not measured). */
const gapAbove = (root: HTMLElement, usual: number): number => (root.clientHeight && root.clientHeight < usual + LINE_ROOM ? 0 : usual);

type Spy = { chapterId: string | null; para: string };
const NO_SPY: Spy = { chapterId: null, para: '' };

/** The spy's state lives outside React state, so a scroll that changes it redraws the header and no paragraph. */
function createSpyStore() {
  let value = NO_SPY;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next: Spy) {
      if (next.chapterId === value.chapterId && next.para === value.para) return;
      value = next;
      listeners.forEach((listener) => listener());
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
type SpyStore = ReturnType<typeof createSpyStore>;

function StickyHeader({
  spy,
  chapters,
  names,
  toolbar,
}: {
  spy: SpyStore;
  chapters: readonly ManuscriptChapter[];
  names?: ReadonlyMap<string, string>;
  toolbar?: ReactNode;
}) {
  const current = useSyncExternalStore(spy.subscribe, spy.get);
  const section = current.chapterId ? names?.get(current.chapterId) : undefined;
  const chapter = chapters.find((c) => c.id === current.chapterId) ?? chapters[0];
  return (
    // The text's own 24 px inset (`px-6` below), so the title and the card under it share a left edge (alignment audit XSC-28). Under
    // 640 px the title takes two lines before it is cut, as the tools leave it little width (XSC-9).
    <div className="flex items-center gap-3 border-b border-[var(--border)] bg-[var(--surface)] px-6 py-2">
      <div className="min-w-0">
        <b
          data-keys-keep
          className="block truncate font-['Barlow_Condensed',sans-serif] text-xl leading-7 font-semibold max-[639px]:line-clamp-2 max-[639px]:whitespace-normal"
          title={section ?? (chapter ? headingName(chapter) : '—')}
        >
          {section ?? (chapter ? headingName(chapter) : '—')}
        </b>
        <div aria-live="off" className="text-sm text-[var(--text-muted)]">
          {current.para}
        </div>
      </div>
      <span className="flex-1" />
      <div className="flex flex-nowrap items-center gap-1">{toolbar}</div>
    </div>
  );
}

type SectionProps = {
  chapter: ManuscriptChapter;
  paragraphs: readonly ManuscriptParagraph[] | undefined;
  failure?: ChapterFailure;
  drawn: boolean;
  layersFor: (paragraph: ManuscriptParagraph) => readonly Layer[];
  findBy: ReadonlyMap<string, readonly FindRange[]>;
  findCurrentPid: string | null;
  findCurrentLocal: number;
  activeMarkId: string | null;
  activeParagraphId: string | null;
  flashParagraphId: string | null;
  renderGutter?: ReaderProps['renderGutter'];
  renderChapterCard?: ReaderProps['renderChapterCard'];
  onPickSpeaker?: ReaderProps['onPickSpeaker'];
  /** A failed chapter is being read again. */
  onRetry: (chapterId: string) => void;
};

/**
 * One chapter: its card (the end of the chapter before, the title and facts), or a bare heading without one, then its paragraphs. Until
 * the chapter is near the reader, the card slot is asked for the held form (`near` false) and the text is a block of the estimated
 * height: a card is about 30 elements with a prep control and a button, and one for every chapter was most of the Script page's load
 * on a long book (#3766).
 */
const Section = memo(function Section(props: SectionProps) {
  const { chapter, paragraphs, drawn, failure } = props;
  const estimated = Math.max(120, Math.round(chapter.wordCount * EST_PX_PER_WORD));
  const rows = paragraphs ?? NO_PARAS;
  return (
    <Fragment>
      <div data-bound="" data-ch={chapter.id} id={`ch-${chapter.id}`} className="mt-12 mb-3 first:mt-3">
        {props.renderChapterCard ? (
          props.renderChapterCard(chapter, drawn)
        ) : (
          <>
            <h2
              tabIndex={-1}
              className="m-0 text-2xl font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus)]"
            >
              {chapter.title}
            </h2>
            <div className="text-sm text-[var(--text-muted)]">{chapter.wordCount.toLocaleString()} words</div>
          </>
        )}
      </div>
      {/* A chapter whose text is not read yet keeps the estimated height, so the chapters after it do not start inside the reader and get drawn and read for nothing. */}
      {drawn && paragraphs ? (
        rows.map((paragraph) => (
          <Para
            key={paragraph.id}
            paragraph={paragraph}
            layers={props.layersFor(paragraph)}
            find={props.findBy.get(paragraph.id)}
            findCurrent={props.findCurrentPid === paragraph.id ? props.findCurrentLocal : -1}
            activeMarkId={props.activeParagraphId === paragraph.id ? props.activeMarkId : null}
            flash={props.flashParagraphId === paragraph.id}
            renderGutter={props.renderGutter}
            onPickSpeaker={props.onPickSpeaker}
          />
        ))
      ) : drawn && failure ? (
        // The estimated height stays, so the chapters after it are not drawn and read for nothing.
        // In the app's own type, not the reader's: it is a message about the page, not a line of the book.
        <div className="font-['IBM_Plex_Sans',ui-sans-serif,sans-serif]" style={{ minHeight: estimated }}>
          <LoadErrorPanel
            title="This chapter could not be read"
            of={chapter.id}
            message={failure.message}
            retry={() => {
              // The panel goes with the read: the keyboard waits at this chapter's heading, where the text comes in; a failure takes it back to Retry.
              document.querySelector<HTMLElement>(`[data-bound][data-ch="${chapter.id}"] h2`)?.focus({ preventScroll: true });
              // Text of the chapters above can arrive with it, so this chapter is held at the top as a jump's is (#4963).
              props.onRetry(chapter.id);
              failure.retry();
            }}
          />
        </div>
      ) : (
        <div data-pending-chapter={chapter.id} aria-hidden="true" style={{ height: estimated }} />
      )}
      {drawn && paragraphs && !rows.length ? <div className="text-[var(--text-muted)]">Chapter text appears here.</div> : null}
    </Fragment>
  );
});

/** A line held where it is on screen while the text around it is laid out again: the words, and how far below the reader's top they were. */
type LineHold = { line: Range; top: number };

/** How far below the reader's top the words start, in screen pixels. */
const topIn = (root: HTMLElement, line: Range): number =>
  (line.getClientRects?.()[0]?.top ?? (line.startContainer as Element).getBoundingClientRect?.().top ?? 0) - root.getBoundingClientRect().top;

/** Scrolls so the held words are at the height they were. */
function keepAt(root: HTMLElement, hold: LineHold): void {
  if (!hold.line.startContainer.isConnected) return;
  // Screen pixels to the reader's own, for a zoomed app.
  const zoom = root.offsetHeight ? root.getBoundingClientRect().height / root.offsetHeight : 1;
  const move = (topIn(root, hold.line) - hold.top) / zoom;
  if (Math.abs(move) > 0.5) root.scrollTop += move;
}

/**
 * The words to hold through a change of text size: what is selected, else the line being read, which is the paragraph the header names or,
 * when that paragraph starts above the reader, the words at the reader's top.
 */
function lineToKeep(root: HTMLElement, paragraphId: string | undefined): Range | undefined {
  const view = root.getBoundingClientRect();
  const selection = window.getSelection();
  // Words selected and then scrolled away from are not the narrator's place.
  if (selection && !selection.isCollapsed && selection.rangeCount && root.contains(selection.anchorNode)) {
    const words = selection.getRangeAt(0);
    const at = words.getClientRects?.()[0];
    if (!at || !view.height || (at.bottom > view.top && at.top < view.bottom)) return words.cloneRange();
  }
  const row = Array.from(root.querySelectorAll<HTMLElement>('[data-para]')).find((item) => item.dataset.para === paragraphId);
  if (!row) return undefined;
  const text = row.querySelector<HTMLElement>('p[data-pid]') ?? row;
  if (row.getBoundingClientRect().top < view.top) {
    // The first whole line under the top edge: a caret there, widened to one letter so it has a box.
    const at = document.caretRangeFromPoint?.(text.getBoundingClientRect().left + 2, view.top + 8);
    if (at && text.contains(at.startContainer) && at.startContainer.nodeType === Node.TEXT_NODE) {
      at.setEnd(at.startContainer, Math.min(at.startOffset + 1, at.startContainer.textContent!.length));
      return at;
    }
  }
  const whole = document.createRange();
  whole.selectNode(text);
  return whole;
}

/**
 * The continuous reader: every chapter in one scroll under a sticky header that names the chapter in view and the paragraph
 * ("¶ n of m"). It keeps the spy, the scroll requests, the remembered position and Find's current match in view; each paragraph
 * draws its own layers (`Para`). The cards and text near the reader are drawn and the rest are blocks of the estimated height, so a
 * long book draws its first screen at once; a chapter once drawn stays drawn.
 */
export function Reader(props: ReaderProps) {
  const {
    chapters,
    paragraphsOf,
    failureOf,
    onNeedParagraphs,
    sources,
    vars,
    initialChapterId,
    onChapterInView,
    pendingJump = null,
    pendingPid = null,
    pendingBm = null,
    onHandled,
    onLineInView,
    chapterListBeside = true,
    zoom = 1,
    find = null,
    activeMarkId = null,
    renderGutter,
    renderChapterCard,
    before,
    after,
    sectionNames,
    toolbar,
    underHeader,
    onPickSpeaker,
    onShowAnnotation,
    onShowEntry,
    onTextClick,
    onStepPrep,
    projectFolder = '',
  } = props;
  const scroller = useRef<HTMLDivElement>(null);
  const spy = useMemo(createSpyStore, []);
  const saveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const restored = useRef(false);
  const indexOf = useMemo(() => new Map(chapters.map((chapter, i) => [chapter.id, i])), [chapters]);

  /* The remembered place is read once, on the first draw. */
  const [remembered] = useState(() => loadReaderPosition(projectFolder));
  const startChapter = (remembered && indexOf.has(remembered.chapterId) ? remembered.chapterId : initialChapterId) ?? chapters[0]?.id;
  const [drawn, setDrawn] = useState<ReadonlySet<number>>(() => {
    const at = startChapter === undefined ? 0 : (indexOf.get(startChapter) ?? 0);
    return new Set(Array.from({ length: 2 * REACH + 1 }, (_, i) => at - REACH + i).filter((i) => i >= 0));
  });
  /** Draws chapters `at` to `to` (the ones in view) and `REACH` either side; false while any of them was not drawn yet. */
  const reach = useCallback(
    (at: number, to = at): boolean => {
      const from = Math.max(0, at - REACH);
      const until = Math.min(chapters.length - 1, Math.max(at, to) + REACH);
      let missing = false;
      for (let i = from; i <= until; i++) if (!drawn.has(i)) missing = true;
      if (missing) {
        setDrawn((current) => {
          const next = new Set(current);
          for (let i = from; i <= until; i++) next.add(i);
          return next;
        });
      }
      return !missing;
    },
    [chapters.length, drawn],
  );

  useEffect(() => {
    chapters.forEach((chapter, i) => {
      if (drawn.has(i)) onNeedParagraphs?.(chapter.id);
    });
  }, [chapters, drawn, onNeedParagraphs]);

  /* Layers per paragraph, built once per change of what they draw from. */
  const layersFor = useMemo(() => {
    const index = buildLayerIndex(sources);
    const cache = new Map<string, readonly Layer[]>();
    return (paragraph: ManuscriptParagraph): readonly Layer[] => {
      const cached = cache.get(paragraph.id);
      if (cached) return cached;
      const layers = paragraphLayers(index, paragraph);
      cache.set(paragraph.id, layers);
      return layers;
    };
  }, [sources]);
  const findState = useMemo(() => {
    const by = new Map<string, FindRange[]>();
    let currentPid: string | null = null;
    let currentChapterId: string | null = null;
    let currentLocal = -1;
    (find?.matches ?? []).forEach((match, i) => {
      const list = by.get(match.paragraphId) ?? [];
      if (i === find?.current) {
        currentPid = match.paragraphId;
        currentChapterId = match.chapterId ?? null;
        currentLocal = list.length;
      }
      list.push({ start: match.start, end: match.end });
      by.set(match.paragraphId, list);
    });
    return { by, currentPid, currentChapterId: currentChapterId as string | null, currentLocal, request: find?.request ?? 0 };
  }, [find]);
  const activeParagraphId = useMemo(() => sources.marks.find((mark) => mark.id === activeMarkId)?.paragraphId ?? null, [sources.marks, activeMarkId]);

  const chapterOf = useCallback(
    (paragraphId: string): number => chapters.findIndex((chapter) => paragraphsOf(chapter.id)?.some((paragraph) => paragraph.id === paragraphId)),
    [chapters, paragraphsOf],
  );

  /* The spy: the last chapter heading at or above the top of the reader, and the paragraph at its top. */
  /* It answers with the last section that starts inside the reader: short chapters, or a tall window, put more than one in view. */
  /** The line last arrived at and where it was left: the header names it while it is still there, so until the narrator scrolls. */
  const landed = useRef<{ paragraphId: string; gap: number } | null>(null);
  const measure = useCallback((): { above?: string; lastInView?: string; line?: { chapterId: string; paragraphId: string } } => {
    const root = scroller.current;
    if (!root) return {};
    const bounds = Array.from(root.querySelectorAll<HTMLElement>('[data-bound]'));
    if (!bounds.length) return {};
    let at = 0;
    let last = 0;
    bounds.forEach((bound, i) => {
      if (bound.offsetTop - root.scrollTop <= 70) at = i;
      if (bound.offsetTop - root.scrollTop <= root.clientHeight) last = i;
    });
    // The last section (the closing credits) is short, so a jump to it stops at the bottom with its heading still below the top.
    if (root.scrollHeight > root.clientHeight && root.scrollTop + root.clientHeight >= root.scrollHeight - 2) {
      const last = bounds[bounds.length - 1]!;
      if (last.offsetTop - root.scrollTop < root.clientHeight) at = bounds.length - 1;
    }
    const all = Array.from(root.querySelectorAll<HTMLElement>('[data-para]'));
    const spot = landed.current;
    const arrivedRow = spot ? all.find((row) => row.dataset.para === spot.paragraphId) : undefined;
    const stayed = spot && arrivedRow && Math.abs(arrivedRow.offsetTop - root.scrollTop - spot.gap) < 2 ? arrivedRow : null;
    if (spot && !stayed) landed.current = null;
    if (stayed)
      at = Math.max(
        0,
        bounds.findIndex((bound) => bound.dataset.ch === stayed.dataset.ch),
      );
    const chapterId = bounds[at].dataset.ch as string;
    const rows = all.filter((row) => row.dataset.ch === chapterId);
    let n = stayed ? rows.indexOf(stayed) + 1 : 0;
    if (!stayed)
      rows.forEach((row, i) => {
        if (row.offsetTop - root.scrollTop <= 80) n = i + 1;
      });
    const named = rows[Math.max(1, n) - 1]?.dataset.para;
    spy.set({ chapterId, para: rows.length ? `¶ ${Math.max(1, n)} of ${rows.length}` : '' });
    // The section before the one at the top is in view, or a short scroll up from it, while that one starts less than a reader's height above the top.
    const above = bounds[at].offsetTop - root.scrollTop > -root.clientHeight ? bounds[at - 1]?.dataset.ch : undefined;
    return { above, lastInView: bounds[Math.max(at, last)].dataset.ch, line: named ? { chapterId, paragraphId: named } : undefined };
  }, [spy]);
  const lastReported = useRef<string | null>(null);
  const onSpy = useCallback(() => {
    const { above, lastInView, line } = measure();
    if (line) onLineInView?.(line);
    const id = spy.get().chapterId;
    if (id && id !== lastReported.current) {
      lastReported.current = id;
      onChapterInView?.(id);
    }
    // Under a section after a chapter (the closing credits), the chapter that ends above it is the one in view.
    const idx = (id ? indexOf.get(id) : undefined) ?? (above ? indexOf.get(above) : undefined);
    const to = lastInView ? indexOf.get(lastInView) : undefined;
    if (idx !== undefined) reach(idx, to ?? idx);
    // Under a section that is not a chapter (the opening credits), the chapters in view start at the first.
    else if (to !== undefined) reach(0, to);
  }, [measure, spy, onLineInView, onChapterInView, indexOf, reach]);

  /** Says where a jump landed ("Chapter 2, The Pool of Tears, ¶ 1 of 26"). The header's line is not a live region, and this replaces whatever the live region said last (a prep state). */
  const announcePosition = (): void => {
    const { chapterId, para } = spy.get();
    const chapter = chapters.find((c) => c.id === chapterId);
    const heading = chapter && chapterHeading(chapter);
    const name = (chapterId && sectionNames?.get(chapterId)) || (heading && [heading.label, heading.title].filter(Boolean).join(', '));
    const said = [name, para].filter(Boolean).join(', ');
    if (said) overlay.announce(said);
  };
  const scrollToChapter = (chapterId: string): void => {
    const root = scroller.current;
    const bound = root?.querySelector<HTMLElement>(`[data-bound][data-ch="${chapterId}"]`);
    if (root && bound) root.scrollTop = bound.offsetTop - 8;
  };
  /** Text above the chapter that arrives after the jump (the chapters drawn on the way) would push it out of view, so it is held at the top like the first draw. */
  const jumpTo = (chapterId: string): void => {
    scrollToChapter(chapterId);
    held.current = { chapterId, offset: -8 };
  };
  /** The chapter whose Retry was pressed, until its text comes in or the narrator moves (`release`). */
  const retried = useRef<string | null>(null);
  const holdRetried = useCallback((chapterId: string) => {
    retried.current = chapterId;
  }, []);
  /** Where the first draw, a jump, End or a change of text size put the reader, held until the narrator scrolls or a request scrolls it. */
  const held = useRef<{ chapterId: string; offset: number } | LineHold | 'end' | null>(null);
  /**
   * True from the first draw until the narrator's first input (`release`: wheel, pointer, touch, key, a jump or a request). Until then the reader moved itself, and so did the
   * browser (it clamps a place past the end, and again when the header wraps and the content shrinks), so no scroll event writes a place: only the narrator moving it does (#4091).
   */
  const restoring = useRef(false);
  /** True while the reader itself moves focus (to a jumped-to heading), so that focus does not let go of the held place. */
  const ownFocus = useRef(false);
  const hold = (): void => {
    const root = scroller.current;
    const place = held.current;
    if (!root || !place) return;
    if (typeof place === 'object' && 'line' in place) return keepAt(root, place);
    const bound = place === 'end' ? null : root.querySelector<HTMLElement>(`[data-bound][data-ch="${place.chapterId}"]`);
    if (place !== 'end' && !bound) return;
    const top = Math.max(0, place === 'end' ? root.scrollHeight - root.clientHeight : bound!.offsetTop + place.offset);
    if (root.scrollTop !== top) root.scrollTop = top;
  };
  const release = (): void => {
    held.current = null;
    retried.current = null;
    restoring.current = false;
  };
  /** Ends a line or bookmark request still waiting for its chapter's text: the narrator has since gone somewhere else (#4405). */
  const giveUp = (): void => {
    if (pendingPid) onHandled?.('paragraph');
    if (pendingBm) onHandled?.('bookmark');
  };
  /* One choice of a match moves the reader once: the key of the last one moved to. */
  const findShown = useRef<string | null>(null);
  const findAsked = useRef(find?.request);
  const [leftoverFind] = useState(() => find?.request);
  /** The choice the narrator has since left, by its request, so it also covers a search that has not answered yet. */
  const findDropped = useRef<number | null>(null);
  /** Ends a Find match still waiting for its search or its chapter's text, as `giveUp` does for a line. */
  const dropFind = (): void => {
    if (find) findDropped.current = findState.request;
  };
  /** The narrator's own input at the reader. */
  const takeOver = (): void => {
    release();
    giveUp();
    dropFind();
  };
  const asked = useRef<readonly unknown[]>([]);
  const rowOf = (paragraphId: string): HTMLElement | null =>
    Array.from(scroller.current?.querySelectorAll<HTMLElement>('[data-para]') ?? []).find((row) => row.dataset.para === paragraphId) ?? null;

  const { changed: justArrived, mark: pulse } = useJustChanged();
  /** Where the keyboard was when the line or match now wanted was asked for. */
  const askedFrom = useRef<Element | null>(null);
  const arrivedRow = useRef<HTMLElement | null>(null);
  /** A line can arrive long after it was asked for: a narrator who has since started typing, or opened a dialog, menu or popover, keeps the keyboard there. */
  const keyboardIsBusy = (): boolean => {
    const at = document.activeElement;
    const layer = at?.closest(`[role="dialog"], [role="alertdialog"], [role="menu"], ${POPOVER_POPUP_SELECTOR}`);
    if (!at || (!layer && !at.matches(EDITABLE))) return false;
    // The layer that asked (the jump menu) is closing: it leaves focus where the arrival puts it.
    return !layer || at !== askedFrom.current;
  };
  /** The narrator asked for this line and it is in view: it pulses, the header names it and the keyboard goes to it. */
  const arrive = (row: HTMLElement): void => {
    const root = scroller.current as HTMLDivElement;
    const paragraphId = row.dataset.para as string;
    // Chosen again while still lit: the class stays on, so the fade is started over by hand.
    if (row.classList.contains('flash')) {
      row.style.animation = 'none';
      void row.offsetWidth;
      row.style.animation = '';
    }
    pulse(paragraphId);
    landed.current = { paragraphId, gap: row.offsetTop - root.scrollTop };
    if (keyboardIsBusy()) return;
    // Focusable by script only, so no extra Tab stop. It stays so until the next arrival, so a dialog opened from the line can hand focus back to it.
    if (arrivedRow.current !== row) arrivedRow.current?.removeAttribute('tabindex');
    arrivedRow.current = row;
    row.tabIndex = -1;
    ownFocus.current = true;
    row.focus({ preventScroll: true });
    ownFocus.current = false;
  };

  /* First draw: go where the narrator was. */
  useLayoutEffect(() => {
    if (restored.current) return;
    restored.current = true;
    const root = scroller.current;
    if (!root || pendingJump || pendingPid || pendingBm || !startChapter) return;
    // The remembered place can be a section that is not a chapter (the credits, #3821): any boundary drawn in the reader counts.
    const known = remembered && Array.from(root.querySelectorAll<HTMLElement>('[data-bound]')).some((bound) => bound.dataset.ch === remembered.chapterId);
    held.current = known ? remembered : { chapterId: startChapter, offset: -8 };
    restoring.current = true;
    hold();
    // The first draw only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* A change of the text's size, font, spacing or width keeps the line that was being read where it was (#4676). The new choice is applied a
     step after it arrives, so the line's place is read while the text is still drawn the old way. */
  const [applied, setApplied] = useState(vars);
  const wanted = JSON.stringify(vars);
  useLayoutEffect(() => {
    if (wanted === JSON.stringify(applied)) return;
    const root = scroller.current;
    const place = held.current;
    // Several changes with nothing from the narrator between them (a slider being dragged) hold the one line.
    const holding = typeof place === 'object' && place !== null && 'line' in place && place.line.startContainer.isConnected;
    if (root && !holding) {
      const line = lineToKeep(root, measure().line?.paragraphId);
      if (line) {
        held.current = { line, top: topIn(root, line) };
        restoring.current = false;
      }
    }
    setApplied(vars);
  }, [wanted, applied, vars, measure]);

  /* What is drawn on the text (a mark, a name, a cue) redraws its words, and a held line would follow them: the hold ends there. */
  useLayoutEffect(() => {
    const place = held.current;
    if (place && typeof place === 'object' && 'line' in place) held.current = null;
  }, [sources.marks, sources.markTypes, sources.entries, sources.cues, sources.types]);

  /* A section drawn above that place after the first draw (the credits, read after the chapters) does not push it down: the reader
     stays there until the narrator moves it or a request scrolls it. */
  // Jumped to only once its text is in: a read that fails again leaves the view, and the Retry in it, where they are (#4963).
  useLayoutEffect(() => {
    const id = retried.current;
    if (!id || !paragraphsOf(id)) return;
    retried.current = null;
    jumpTo(id);
  });
  useLayoutEffect(hold);
  /* The same when a size changes with no draw of the reader: the header grows a line and the reader loses that height, or a card fills in. */
  useEffect(() => {
    const root = scroller.current;
    if (!root || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(hold);
    observer.observe(root);
    if (root.firstElementChild) observer.observe(root.firstElementChild);
    return () => observer.disconnect();
    // `hold` reads refs only, so the first one serves.
  }, []);

  /* Later: honour each request to scroll once. A target outside the drawn text is drawn first and the request waits for it. */
  useLayoutEffect(() => {
    const root = scroller.current;
    if (!root) return;
    if (pendingJump || pendingPid || pendingBm) release();
    // The newest request wins: one that arrives while an older one waits ends the older.
    const now = [pendingJump, pendingPid, pendingBm] as const;
    const fresh = now.map((request, i) => request !== null && request !== asked.current[i]);
    asked.current = now;
    if (fresh.includes(true)) askedFrom.current = document.activeElement;
    const stale = fresh.includes(true) ? fresh.map((isFresh, i) => !isFresh && now[i] !== null) : [];
    if (fresh.includes(true)) dropFind();
    if (stale[1]) onHandled?.('paragraph');
    if (stale[2]) onHandled?.('bookmark');
    let jumped = false;
    if (pendingJump) {
      const at = indexOf.get(pendingJump);
      // A section outside the chapters (the credits) is always drawn.
      if (at === undefined || reach(at)) {
        jumpTo(pendingJump);
        // The heading takes focus, so the next Tab and a screen reader start at the chapter the narrator chose (#2902), unless the
        // narrator chose it in the chapter list beside the text: focus stays there so Down steps to the next chapter. A list that is a drawer closes, so
        // the heading takes it from there too (#4625).
        if (!(chapterListBeside && document.activeElement?.closest('ul[aria-label="Chapters"]'))) {
          // The reader's own focus on the jumped-to heading is not the narrator moving focus in (`onFocus` below).
          ownFocus.current = true;
          root.querySelector<HTMLElement>(`[data-bound][data-ch="${pendingJump}"] h2`)?.focus({ preventScroll: true });
          ownFocus.current = false;
        }
        onHandled?.('chapter');
        jumped = true;
      }
    }
    /** Draws and reads the spot's chapter, then moves to its row; the request waits until both are there. A chapter or line that is gone ends it. */
    const honour = (spot: ParagraphSpot, request: HandledRequest, scroll: (row: HTMLElement) => void): void => {
      const at = indexOf.get(spot.chapterId);
      if (at !== undefined && (!reach(at) || !paragraphsOf(spot.chapterId))) return;
      const row = rowOf(spot.paragraphId);
      if (row) {
        scroll(row);
        // Held like a jump: text of the chapters above can arrive after the scroll and would push the line away.
        const bound = root.querySelector<HTMLElement>(`[data-bound][data-ch="${spot.chapterId}"]`);
        if (bound) held.current = { chapterId: spot.chapterId, offset: root.scrollTop - bound.offsetTop };
        arrive(row);
      }
      onHandled?.(request);
    };
    if (pendingPid && !stale[1]) honour(pendingPid, 'paragraph', (row) => (root.scrollTop = row.offsetTop - gapAbove(root, GAP_ABOVE_LINK)));
    if (pendingBm && !stale[2])
      honour(pendingBm, 'bookmark', (row) => {
        const text = row.querySelector<HTMLElement>('p[data-pid]');
        if (text) root.scrollTop = Math.max(0, row.offsetTop + measureLineTop(zoom)(text, pendingBm.offset) - gapAbove(root, GAP_ABOVE_BOOKMARK));
      });
    onSpy();
    if (jumped) announcePosition();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingJump, pendingPid, pendingBm, drawn, paragraphsOf]);

  /* Text that arrives after a draw moves nothing, so the spy measures again: the header names the paragraph without waiting for a scroll. */
  useLayoutEffect(() => {
    onSpy();
    // Only new text: the requests above measure for themselves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paragraphsOf]);

  /* Find: bring the current match into view. A match in a chapter not drawn or not read yet draws and reads it first, then scrolls once its
     text arrives; each choice of a match (and each step) moves the reader once. */
  useLayoutEffect(() => {
    const root = scroller.current;
    // A match the narrator has just chosen or stepped to is newer than a line still waiting. Closing Find chooses nothing.
    if (find && findAsked.current !== findState.request) {
      findAsked.current = findState.request;
      askedFrom.current = document.activeElement;
      giveUp();
    }
    if (!root || !findState.currentPid) {
      findShown.current = null;
      return;
    }
    const key = `${findState.currentPid}:${findState.currentLocal}:${findState.request}`;
    if (findShown.current === key || findDropped.current === findState.request) return;
    const at = findState.currentChapterId !== null ? (indexOf.get(findState.currentChapterId) ?? -1) : chapterOf(findState.currentPid);
    if (at < 0 || !reach(at)) return;
    const match = root.querySelector<HTMLElement>('.a-find-cur');
    if (!match) return;
    // A search still showing from an earlier visit stays lit, but the reader stays where the narrator left it: nobody asked to go there now.
    if (findState.request === leftoverFind) return;
    release();
    findShown.current = key;
    root.scrollTop += (match.getBoundingClientRect().top - root.getBoundingClientRect().top) / zoom - root.clientHeight / 3;
    const row = match.closest<HTMLElement>('[data-para]');
    if (row) {
      arrive(row);
      onSpy();
    }
    // A different current match, a match chosen again, a chapter drawn or text read; the key above keeps one choice from moving the reader twice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [findState.currentPid, findState.currentLocal, findState.request, drawn, paragraphsOf]);

  /** Saves where the reader is. A scroll asks for it after a pause; leaving the page before the pause is over saves at once. */
  const savePlace = (): void => {
    clearTimeout(saveTimer.current);
    saveTimer.current = undefined;
    const root = scroller.current;
    const id = spy.get().chapterId;
    const bound = id ? root?.querySelector<HTMLElement>(`[data-bound][data-ch="${id}"]`) : null;
    if (root && id && bound) saveReaderPosition({ chapterId: id, offset: root.scrollTop - bound.offsetTop }, projectFolder);
  };
  const savePlaceNow = useRef(savePlace);
  savePlaceNow.current = savePlace;
  /* A place not saved yet is saved when the reader goes away (another page) or the window does (a reload, the app closing): the narrator
     who leaves within the pause after a scroll came back to the place before it. A layout effect, so the reader is still in the page. */
  useLayoutEffect(() => {
    const flush = (): void => {
      if (saveTimer.current !== undefined) savePlaceNow.current();
    };
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, []);

  const onScroll = (): void => {
    lastTop.current = scroller.current?.scrollTop ?? 0;
    onSpy();
    if (restoring.current) return;
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(savePlace, SAVE_DELAY_MS);
  };

  /* Home and End go to the true ends at once. The browser's own scroll aims at the end as it was when the key went down, and the far
     chapters it passes are drawn at their real height on the way, so it stopped short of the closing credits (#3822). */
  const onHomeEnd = (event: KeyboardEvent<HTMLDivElement>): void => {
    const root = scroller.current;
    // A control inside the reader that uses the key itself (a text box, a menu) keeps it.
    if (!root || event.defaultPrevented || (event.target as Element).closest('input, textarea, select, [contenteditable="true"]')) return;
    event.preventDefault();
    if (event.key === 'Home') root.scrollTop = 0;
    else {
      held.current = 'end';
      hold();
    }
  };

  /* Tab never moves the reading place: it stops only on the text's controls that are on screen, and from the last of them goes on past the reader. A control
     further down is reached by scrolling to it with the reading keys first. */
  const onScreen = (): HTMLElement[] => tabbables(scroller.current as HTMLDivElement).filter((el) => !outOfTabSight(el));
  const tabTo = (event: KeyboardEvent, el: HTMLElement | undefined): void => {
    if (!el) return;
    event.preventDefault();
    el.focus({ preventScroll: true });
    el.scrollIntoView?.({ block: 'nearest' });
  };
  const onTab = (event: KeyboardEvent<HTMLDivElement>): void => {
    const root = event.currentTarget;
    const from = event.target as Element;
    const side = event.shiftKey ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
    // With words selected, Tab goes to their tools first.
    const tools = event.shiftKey ? null : selectionToolbarButton();
    if (tools) return tabTo(event, tools);
    // Shift+Tab on the reader itself already leaves backwards.
    if (event.shiftKey && from === root) return;
    const all = onScreen();
    if (event.shiftKey) all.reverse();
    // A control inside `from` follows it in the document but is not before it.
    const next = all.find((el) => el !== from && from.compareDocumentPosition(el) & side);
    if (next) return tabTo(event, next);
    if (event.shiftKey) return tabTo(event, root);
    // On past the reader, round to the page's first control when nothing drawn follows it (every drawer closed).
    const outside = tabbables(document.body).filter((el) => !root.contains(el));
    tabTo(event, outside.find((el) => root.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) ?? outside[0]);
  };
  /** Where the text was last seen to be: the browser scrolls to a control it is about to focus before it says so. */
  const lastTop = useRef(0);
  /* Tab or Shift+Tab into the reader from outside (the side panel, the page's edge) can land on a control far off, the book's last: the text stays where it was
     and the last control on screen takes focus. Focus the page sets itself (a find, a jump, a closing drawer) is not a Tab press and goes where it was sent. */
  const onTabbedIn = (event: FocusEvent<HTMLDivElement>): void => {
    const root = event.currentTarget;
    const { target, relatedTarget: from } = event;
    if (!tabIsMovingFocus(from === null) || (from instanceof Node && root.contains(from)) || target === root || target.hasAttribute('data-para')) return;
    const view = root.getBoundingClientRect();
    const box = target.getBoundingClientRect();
    // Where the control sits with the text where the narrator had it.
    const top = box.top + root.scrollTop - lastTop.current;
    if (top + box.height > view.top && top < view.bottom) return;
    root.scrollTop = lastTop.current;
    (onScreen().pop() ?? root).focus({ preventScroll: true });
  };

  const onClick = (event: MouseEvent<HTMLDivElement>): void => {
    const target = event.target as Element;
    if (!target.closest('[data-bm]')) onTextClick?.();
    if (target.closest('[data-chip]')) return;
    const mark = target.closest<HTMLElement>('[data-a]');
    const name = target.closest<HTMLElement>('[data-ent]');
    if ((!mark && !name) || !(window.getSelection()?.isCollapsed ?? true)) return;
    if (mark) onShowAnnotation?.(mark.dataset.a as string);
    else onShowEntry?.(name!.dataset.ent as string);
  };

  return (
    <section aria-label="Reader" className="flex h-full min-h-0 flex-col bg-[var(--surface)] text-[var(--text)]">
      <StickyHeader spy={spy} chapters={chapters} names={sectionNames} toolbar={toolbar} />
      {underHeader}
      <div
        ref={scroller}
        role="region"
        tabIndex={0}
        aria-label="Script reader. Up and down arrows scroll. Left and right arrows change the prep state of the chapter in view. Shift and the arrows select words; Enter or Tab then reaches the selection tools."
        data-keys-text=""
        className="relative min-h-0 flex-1 overflow-y-auto focus-visible:outline-2 focus-visible:outline-[var(--focus)]"
        data-tab-in-view=""
        onScroll={onScroll}
        onWheel={takeOver}
        onPointerDown={takeOver}
        onTouchStart={takeOver}
        onKeyDownCapture={takeOver}
        // Focus moving into the reader (Tab, a screen reader's browse mode) scrolls the focused control into view with no key, wheel or pointer at the reader:
        // the narrator is moving it, so the held place is let go and what follows is saved.
        onFocus={(event) => {
          // A bookmark's editor is drawn from inside the reader, though not in it: what happens there is its own (#4640).
          if (!event.currentTarget.contains(event.target)) return;
          if (!ownFocus.current) release();
          onTabbedIn(event);
        }}
        onKeyDown={(event) => {
          if (!event.currentTarget.contains(event.target as Node)) return;
          if (event.key === 'Tab') return onTab(event);
          if ((event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) && openSelectionMenu()) return event.preventDefault();
          if (event.key === 'Enter' && !(event.target as Element).closest('a, button, input, select, textarea')) {
            const tools = selectionToolbarButton();
            if (tools) return tabTo(event, tools);
          }
          // With Shift the key extends a selection of the text, and with Alt or the Meta key it is the browser's or the system's: those are left alone.
          if ((event.key === 'Home' || event.key === 'End') && !event.shiftKey && !event.altKey && !event.metaKey) return onHomeEnd(event);
          if (event.target !== event.currentTarget || (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft')) return;
          const id = spy.get().chapterId ?? chapters[0]?.id;
          if (!id) return;
          event.preventDefault();
          onStepPrep?.(id, event.key === 'ArrowRight' ? 1 : -1);
        }}
      >
        <ReaderColumn
          data-reader=""
          width={READER_COLUMN_VAR}
          // 24 px a side (the mock's 20 plus 4), so a bookmark ribbon's 24 px press area fits between the panel edge and the text (R3SC-12). A word
          // wider than the column (a long URL) breaks inside it, as the Booth's text does.
          className="px-6 pt-2 pb-20 [overflow-wrap:anywhere]"
          style={{
            fontFamily: 'var(--rf, Georgia, serif)',
            fontSize: 'calc(var(--rs, 18) * 1px)',
            lineHeight: 'var(--rl, 1.7)',
            ...applied,
          }}
          onClick={onClick}
        >
          {before}
          {chapters.map((chapter, i) => (
            <Section
              key={chapter.id}
              chapter={chapter}
              paragraphs={paragraphsOf(chapter.id)}
              failure={failureOf?.(chapter.id)}
              drawn={drawn.has(i)}
              layersFor={layersFor}
              findBy={findState.by}
              findCurrentPid={findState.currentPid}
              findCurrentLocal={findState.currentLocal}
              activeMarkId={activeMarkId}
              activeParagraphId={activeParagraphId}
              flashParagraphId={justArrived}
              renderGutter={renderGutter}
              renderChapterCard={renderChapterCard}
              onPickSpeaker={onPickSpeaker}
              onRetry={holdRetried}
            />
          ))}
          {after}
        </ReaderColumn>
      </div>
    </section>
  );
}
