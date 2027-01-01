import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ProductionPlan, ProductionRateBasis } from '../../../api/contracts/production';
import { usePort } from '../../../ports/usePort';
import { useChapters } from '../../../studio/useChapters';
import { UNTITLED_CHAPTER } from '../../../chapterHeading';
import { isNarrationChapter } from '../../../chapterKinds';
import { hasVisibleText } from '../../../visibleText';
import { IconButton } from '../../primitives/IconButton';
import { Popover, POPOVER_POPUP_SELECTOR } from '../../primitives/Popover';
import { MIN_OWN_RATE_CHAPTERS, WPH } from '../../schedule/estimates';
import { announceRateBasis } from '../../schedule/useEffectiveWph';
import { chapterLengthsOf } from '../../../recordedThrough';
import { basisOf, ownRate, targetHours, type PaceChapter } from './pace.selectors';
import { TargetPopover } from './TargetPopover';

/** How long the pointer may be off both the icon and the popover before a hover-opened popover closes (the mock's 250 ms). */
const LEAVE_MS = 250;
const tagOf = (id: string, title: string): string => (/^\d+$/.test(id) ? `Ch ${id}` : hasVisibleText(title) ? title.trim() : UNTITLED_CHAPTER);

/**
 * The info icon beside the Recording KPI (the mock's `TargetInfoButton`). It sits on the KPI's corner out of the flow, so the KPI
 * must be `relative`. Hover and keyboard focus open the popover, a click keeps it open, and one opened by hover closes when the
 * pointer leaves both the icon and the popover. Choosing a basis writes the plan's rate basis: a setting, not an undo step.
 */
export function TargetInfoButton() {
  const production = usePort('production');
  const [plan, setPlan] = useState<ProductionPlan | null>(null);
  // The chapters (their set and word counts) are the shared list every page reads, not a copy from the overview.
  const shared = useChapters().chapters;
  const chapters = useMemo<PaceChapter[]>(
    () => (shared ?? []).filter(isNarrationChapter).map((c) => ({ id: c.id, tag: tagOf(c.id, c.title), words: c.wordCount })),
    [shared],
  );
  const [open, setOpen] = useState(false);
  // Opened by the pointer and not yet taken by the narrator: read by the leave timer at once (the ref) and by the popover's own drawing (the state).
  const byHover = useRef(false);
  const [hovered, setHovered] = useState(false);
  const setByHover = useCallback((hover: boolean): void => {
    byHover.current = hover;
    setHovered(hover);
  }, []);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const trigger = useRef<HTMLButtonElement>(null);
  // A close hands the keyboard back to the icon, later than the close by the popup's exit: that focus is not an arrival and must not open it again.
  const handBack = useRef(false);
  // A press on the icon is under way, so the toggle Base UI reports is the click and not an outside press or Escape.
  const pressed = useRef(false);

  useEffect(() => {
    let live = true;
    void production.productionPlan().then(
      (p) => live && setPlan(p),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [production]);
  useEffect(() => () => clearTimeout(timer.current), []);
  // The keyboard landing anywhere but the icon is the narrator (or the page) moving on: no hand-back is coming any more.
  useEffect(() => {
    const moved = (event: FocusEvent) => {
      if (event.target !== trigger.current && !(event.target as Element).closest(POPOVER_POPUP_SELECTOR)) handBack.current = false;
    };
    document.addEventListener('focusin', moved);
    return () => document.removeEventListener('focusin', moved);
  }, []);

  const lengths = chapterLengthsOf(shared);
  const own = ownRate(chapters, lengths, MIN_OWN_RATE_CHAPTERS);
  const basis = basisOf(plan?.rateBasis, own);

  const show = (hover: boolean): void => {
    clearTimeout(timer.current);
    handBack.current = false;
    if (!open) setByHover(hover);
    setOpen(true);
  };
  // The keyboard comes back to the icon after a close when it was in the popup, or on nothing after one that had taken it.
  const awaitHandBack = (): void => {
    const at = document.activeElement;
    handBack.current = Boolean(at?.closest(POPOVER_POPUP_SELECTOR)) || (!byHover.current && (!at || at === document.body));
  };
  const leave = (): void => {
    if (!byHover.current) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const overIcon = trigger.current?.matches(':hover') ?? false;
      if (byHover.current && !overIcon && !document.querySelector(`${POPOVER_POPUP_SELECTOR}:hover`)) {
        awaitHandBack();
        setOpen(false);
      }
    }, LEAVE_MS);
  };
  const keep = (): void => {
    clearTimeout(timer.current);
    setByHover(false);
  };
  const choose = useCallback(
    (next: ProductionRateBasis): void => {
      void production.setProductionRateBasis(next).then(
        (saved) => {
          setPlan(saved);
          announceRateBasis(saved.rateBasis);
        },
        () => undefined,
      );
    },
    [production],
  );

  return (
    <Popover
      label="Finished-hour target"
      tabLeaves
      fitToWindow
      leaveFocus={hovered}
      open={open}
      onOpenChange={(next) => {
        // A click on the icon while a hover opened the popover keeps it open instead of toggling it shut.
        if (!next && pressed.current && byHover.current) {
          setByHover(false);
          return;
        }
        if (next) setByHover(false);
        else awaitHandBack();
        setOpen(next);
      }}
      trigger={
        <IconButton
          ref={trigger}
          label="Finished-hour target"
          aria-haspopup="dialog"
          size="sm"
          className="absolute top-1 right-1 border-transparent bg-transparent"
          onPointerDown={() => {
            pressed.current = true;
            setTimeout(() => (pressed.current = false), 0);
          }}
          // A pointer dragged past with a button down is on its way somewhere else.
          onMouseEnter={(event) => event.buttons === 0 && show(true)}
          onMouseLeave={leave}
          onFocus={(event) => {
            if (handBack.current) {
              handBack.current = false;
              return;
            }
            if (event.currentTarget.matches(':focus-visible')) show(false);
          }}
        >
          {/* The app's one info mark (Tooltip's 15 px ring with a mono "i"), not a serif italic glyph of its own (alignment audit XPR2-43). */}
          <span
            aria-hidden="true"
            className="inline-flex size-[15px] items-center justify-center rounded-full border border-[var(--non-text)] font-['IBM_Plex_Mono',monospace] text-[0.68rem] leading-none text-[var(--text-muted)]"
          >
            i
          </span>
        </IconButton>
      }
    >
      {/* A press or the keyboard inside makes the popover the narrator's: the pointer leaving no longer closes it, and closing it gives the keyboard back to the icon. */}
      <div onMouseLeave={leave} onMouseEnter={() => clearTimeout(timer.current)} onPointerDown={keep} onFocus={keep}>
        <TargetPopover own={own} hours={targetHours(chapters, own, WPH)} basis={basis} onBasis={choose} />
      </div>
    </Popover>
  );
}
