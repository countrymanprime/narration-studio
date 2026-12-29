import { gestureFromKeyboardEvent, serializeGesture, type Gesture } from '../../input/gestures';
import { gestureKeys } from '../../input/hints';
import { Menu as BaseMenu } from '@base-ui/react/menu';
import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { clickGivesThePageTheKeyboard } from '../../hooks/useGiveBackUnclickedPress';
import { askFocus, type AskedFocus } from '../../hooks/focusIsLost';
import { overlay } from '../../overlay/overlayService';
import { UNTITLED_CHAPTER } from '../../chapterHeading';
import { hasVisibleText } from '../../visibleText';
import { Button } from './Button';
import { Icon } from './Icon';
import { IconButton } from './IconButton';
import { TooltipTarget } from './Tooltip';
import { ignoreChordPress } from './chordKeys';
import { forgetPageTookFocus, menuFinalFocus } from './focusReturn';
import { useMenuContainer } from './menuContainer';
import { POPUP_MOTION_CLASSES } from './overlayMotion';
import { useLeaving } from './useLeaving';

// The value that stands for "All chapters" in `value` and in `onChange`, where the page allows it.
export const ALL_CHAPTERS = 'all';

/** How long the chapter must hold still before it is said, so quick presses say the last one only. */
export const CHAPTER_SAID_AFTER_MS = 500;

// The Booth draws a new stepper for each chapter, in the commit that removes the old one. The old one leaves here what it showed and which of its
// controls had the keyboard, and the new one takes both up (#4643, #4644). Nobody takes it where the stepper leaves the page: it is dropped a moment later.
let handedOn: { page: string; value: string; held: { control: string; ask: AskedFocus } | null } | null = null;
let saying: ReturnType<typeof setTimeout> | undefined;
// What the page adds to the chapter about to be said, and the chapter last said, for what is learned about it just after (`sayAfterChapter`).
let waiting: { label: string; after: string } | null = null;
let lastSaid: { label: string; at: number } | null = null;
/** How soon after a chapter was said something about it still names it, so the announcer's next sentence cannot cut the name off. */
const CHAPTER_STILL_SPEAKING_MS = 1500;

function cancelSaying(): void {
  clearTimeout(saying);
  waiting = null;
  lastSaid = null;
}

/**
 * Says something about the chapter on screen, after its name (#4326): a step announces the chapter a moment later, and the announcer holds one
 * sentence, so what is known by then is said with it as one, "Chapter 4: … . Not linked to a track.". Learned just after, it repeats the name; with no
 * step, it is said alone.
 */
export function sayAfterChapter(sentence: string): void {
  const rest = sentence.replace(/\.+$/, '');
  if (waiting) {
    waiting.after = rest;
    return;
  }
  const just = lastSaid && Date.now() - lastSaid.at < CHAPTER_STILL_SPEAKING_MS ? lastSaid.label : null;
  overlay.announce(just ? `${just}. ${rest}.` : sentence);
}
const keyName = (keys: readonly Gesture[] | undefined): string => (keys?.[0] ? gestureKeys(keys[0]).join('+') : '');

/** The page in the address, under either router: another page's stepper takes nothing up. */
const pageNow = () => (window.location.hash.startsWith('#/') ? window.location.hash.slice(1) : window.location.pathname).split(/[/?#]/)[1] ?? '';

/** `detail` is a short note drawn after the name in the list (how far the chapter is recorded: "45%", "Complete"), never in the picker's own label. */
export type Chapter = { id: string; name: string; detail?: string };

// The chapter bar of the mocks (`ChapterBar`): previous, next, then a fixed-width picker listing every chapter. The arrows come first, so
// neither moves with the length of the chapter's name and repeated presses stay on it (#4598). Presentational: the page
// owns the chapter and decides what a step means (leaving "all" for the chapter view comes first, as the mock's `stepChapter` does).
export function ChapterStepper({
  chapters,
  value,
  allowAll = false,
  stepKeys,
  disabled,
  quiet = false,
  after,
  onChange,
  onStep,
}: {
  chapters: Chapter[];
  // A chapter id, or `ALL_CHAPTERS`.
  value: string;
  // Adds "All chapters" on top of the list.
  allowAll?: boolean;
  // Every key of the commands the page binds to previous and next, as the narrator has them now. The arrows' tips name the first of each. A page
  // that binds none (the Booth) leaves it out, and a command with no key has an empty list: a tip never promises a shortcut that does nothing.
  stepKeys?: readonly [readonly Gesture[], readonly Gesture[]];
  // Why the whole control is off right now (a take is running): the arrows and the picker are disabled and the tip says why instead of the key.
  disabled?: string;
  /** The page says this change itself (a table row that was chosen), so the chapter is not announced again. */
  quiet?: boolean;
  /** A control of the page's own about the chapter on screen, drawn inside the group after the arrows, so it never moves with the chapter's name. */
  after?: ReactNode;
  onChange: (id: string) => void;
  onStep: (direction: -1 | 1) => void;
}) {
  const popup = useRef<HTMLDivElement>(null);
  // Its items take no press while it leaves (`useLeaving`).
  const [leaving, track] = useLeaving();
  const isAll = value === ALL_CHAPTERS;
  const index = chapters.findIndex((chapter) => chapter.id === value);
  // A chapter with a blank title is still named, in the picker and in its row.
  const named = chapters.map((chapter) => (hasVisibleText(chapter.name) ? chapter : { ...chapter, name: UNTITLED_CHAPTER }));
  const label = isAll ? 'All chapters' : (named[index]?.name ?? '');
  const items: Chapter[] = [...(allowAll ? [{ id: ALL_CHAPTERS, name: 'All chapters' }] : []), ...named];

  const group = useRef<HTMLDivElement>(null);
  /* Home and End are this control's while it has the keyboard: the page does not scroll away from under it (#4386). Heard on the window, after the
     app's keys have had the press: a command bound to one of them, the number pad's with Num Lock off too, still runs, and only the scroll is left
     to stop. */
  useEffect(() => {
    const keep = (event: KeyboardEvent) => {
      if ((event.key !== 'Home' && event.key !== 'End') || event.altKey || event.ctrlKey || event.metaKey) return;
      if (group.current?.contains(event.target as Node)) event.preventDefault();
    };
    window.addEventListener('keydown', keep);
    return () => window.removeEventListener('keydown', keep);
  }, []);
  // The value as last drawn; undefined on a page that is only opening, which says nothing.
  const shown = useRef<string | undefined>(undefined);
  const latest = useRef(value);
  latest.current = value;
  useLayoutEffect(() => {
    const box = group.current;
    const before = handedOn;
    handedOn = null;
    const page = pageNow();
    if (before && before.page !== page) cancelSaying();
    else if (before) {
      shown.current = before.value;
      // Only if the narrator has not moved on (`askFocus`).
      const held = before.held;
      held?.ask.give(() => box?.querySelector<HTMLElement>(held.control));
    }
    before?.held?.ask.cancel();
    return () => {
      const on = document.activeElement;
      let control: string | null = null;
      if (on?.closest('[data-chapter-picker], [data-chapter-list]')) control = '[data-chapter-picker]';
      else if (on && box?.contains(on)) control = `[aria-label="${on.getAttribute('aria-label')}"]`;
      // A click where Space plays leaves the keyboard with the page, so the next stepper is not handed it back (#4932).
      if (clickGivesThePageTheKeyboard()) control = null;
      handedOn = { page, value: latest.current, held: control ? { control, ask: askFocus() } : null };
      queueMicrotask(() => {
        if (!handedOn) return;
        handedOn.held?.ask.cancel();
        handedOn = null;
        cancelSaying();
      });
    };
  }, []);
  // The new chapter is said once, politely, however it was reached: an arrow, the list, a key the page binds (#4644). Never while the control is off (a take) or the page says it (`quiet`).
  useEffect(() => {
    const before = shown.current;
    shown.current = value;
    if (disabled !== undefined || quiet) return cancelSaying();
    if (before === undefined || before === value || !label) return;
    cancelSaying();
    waiting = { label, after: '' };
    saying = setTimeout(() => {
      const after = waiting?.after;
      waiting = null;
      lastSaid = { label, at: Date.now() };
      overlay.announce(after ? `${label}. ${after}.` : label);
    }, CHAPTER_SAID_AFTER_MS);
  }, [value, label, disabled, quiet]);

  const arrow = (direction: -1 | 1, name: string, icon: 'previousChapter' | 'nextChapter', key: string | undefined, atEnd: boolean) => {
    // The tip says why the arrow is off, or the key that does the same; with neither it is just the name.
    const reason = disabled ?? (atEnd ? (direction === -1 ? 'This is the first chapter' : 'This is the last chapter') : undefined);
    return (
      <TooltipTarget text={reason ?? (key ? `${name} (${key})` : name)} className="flex-none">
        {/* Only the second click of a double click stays put (#4242): it moves one chapter, and each later quick click moves one more. */}
        <IconButton label={name} repeats disabledReason={reason} onClick={(event) => event.detail !== 2 && onStep(direction)}>
          <Icon name={icon} />
        </IconButton>
      </TooltipTarget>
    );
  };

  const { triggerRef, container, place } = useMenuContainer();

  // A natively disabled picker takes no hover and no focus: the hint's wrapper becomes the tab stop and carries the reason.
  const trigger = (
    <BaseMenu.Trigger
      ref={triggerRef}
      disabled={disabled !== undefined}
      render={
        <Button
          variant="secondary"
          aria-label={`Chapter: ${label}. Change chapter`}
          // What a question about leaving the chapter hands focus back to when the narrator stays (`stopRecordingSpec`).
          data-chapter-picker=""
          // A chord the page steps with (`stepKeys`) is its own and not a way into the list (#4703).
          onKeyDown={(event) => {
            const pressed = serializeGesture(gestureFromKeyboardEvent(event.nativeEvent));
            if (stepKeys?.flat().some((key) => serializeGesture(key) === pressed))
              (event as typeof event & { preventBaseUIHandler(): void }).preventBaseUIHandler();
          }}
          // The label ends in an ellipsis in a narrow picker; the title is how to read the rest (#3274).
          title={label}
          // The mock's fixed 340 px, whatever the chapters are called and while they load, so the arrows and the tools beside it never move (alignment
          // audit cause M). Where that does not fit, the bar wraps to a line of its own from the start and the name is cut, never the arrows (#4645).
          className="w-[21.25rem] max-w-full min-w-0 justify-between gap-2"
        />
      }
    >
      {/* The label takes the room and starts at the left; the caret keeps to the right edge (alignment audit XPK-7). */}
      {/* normal-case: a chapter's name keeps its source casing (design-system.md, Chapter names), where the Button's capitals drew
          "CHAPTER 1 — DOWN THE RABBIT-HOLE" (alignment audit R3PK-4). */}
      <span className="min-w-0 flex-1 truncate text-left normal-case" title={label}>
        {label}
      </span>
      {/* flex-none: the caret keeps its width in a narrow picker and the label truncates before it (alignment audit R3MS-19). */}
      <span aria-hidden="true" className="flex-none">
        ▾
      </span>
    </BaseMenu.Trigger>
  );

  return (
    <div ref={group} role="group" aria-label="Chapter" className="flex max-w-full min-w-0 items-center gap-1">
      {arrow(-1, 'Previous chapter', 'previousChapter', keyName(stepKeys?.[0]), !isAll && index <= 0)}
      {arrow(1, 'Next chapter', 'nextChapter', keyName(stepKeys?.[1]), !isAll && index >= chapters.length - 1)}
      {after}
      <BaseMenu.Root
        modal={false}
        disabled={disabled !== undefined}
        onOpenChange={(open) => {
          track(open);
          if (open) place();
          // A list opened again during its exit is the same popup element (Base UI keeps it): the mark of the exit before must not decide this one's.
          if (open) forgetPageTookFocus(popup.current);
        }}
      >
        {/* The hint's wrapper is the picker's flex item while a take runs: it must shrink too, or a long name runs off the bar (#3175). */}
        {disabled === undefined ? (
          trigger
        ) : (
          <TooltipTarget text={disabled} className="max-w-full min-w-0">
            {trigger}
          </TooltipTarget>
        )}
        <BaseMenu.Portal container={container}>
          <BaseMenu.Positioner side="bottom" align="start" sideOffset={6} collisionPadding={8} className="z-[var(--z-popover)]">
            <BaseMenu.Popup
              ref={popup}
              data-chapter-list=""
              // The list opens on the chapter the narrator is on, not the first row: an arrow moves from where they are.
              // MenuPopup takes `initialFocus` at run time (MenuPopup.js) but its typings leave it out, so it goes in as a spread.
              {...{ initialFocus: () => popup.current?.querySelector<HTMLElement>('[role="menuitemradio"][aria-checked="true"]') ?? true }}
              finalFocus={() => menuFinalFocus(popup.current)}
              className={`flex max-h-[min(20rem,var(--available-height))] max-w-[min(32rem,var(--available-width))] min-w-[min(var(--anchor-width),var(--available-width))] flex-col overflow-hidden rounded-[0.4rem] border border-[var(--line-strong)] bg-[var(--surface)] p-[0.35rem] shadow-[var(--shadow-lg)] outline-none ${POPUP_MOTION_CLASSES}`}
            >
              <div className="min-h-0 flex-1 overflow-y-auto">
                <BaseMenu.RadioGroup value={value} onValueChange={(next) => onChange(String(next))}>
                  {items.map((item) => (
                    <BaseMenu.RadioItem
                      key={item.id}
                      value={item.id}
                      disabled={leaving}
                      onKeyDown={ignoreChordPress}
                      closeOnClick
                      className="flex w-full cursor-pointer items-center gap-2 rounded-[0.3rem] px-[0.55rem] py-[0.45rem] text-left text-[0.82rem] outline-none data-[checked]:font-semibold data-[highlighted]:bg-[var(--surface-2)]"
                    >
                      {/* A long name ends in an ellipsis, so the popup stays in the window and the note stays on screen (#3838). */}
                      <span className="min-w-0 flex-1 truncate" title={item.name}>
                        {item.name}
                      </span>
                      {/* The note is muted and never wraps, so the names keep one left edge and the notes one right edge. */}
                      {item.detail ? (
                        <span data-chapter-detail="" className="flex-none font-mono text-[0.72rem] font-normal text-[var(--text-muted)]">
                          {item.detail}
                        </span>
                      ) : null}
                    </BaseMenu.RadioItem>
                  ))}
                </BaseMenu.RadioGroup>
              </div>
            </BaseMenu.Popup>
          </BaseMenu.Positioner>
        </BaseMenu.Portal>
      </BaseMenu.Root>
    </div>
  );
}
