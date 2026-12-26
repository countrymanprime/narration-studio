import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ProductionPlan, ProductionRateBasis } from '../../../api/contracts/production';
import { usePort } from '../../../ports/usePort';
import { useChapters } from '../../../studio/useChapters';
import { isNarrationChapter } from '../../../chapterKinds';
import { IconButton } from '../../primitives/IconButton';
import { Popover, POPOVER_POPUP_SELECTOR } from '../../primitives/Popover';
import { MIN_OWN_RATE_CHAPTERS, WPH } from '../../schedule/estimates';
import { announceRateBasis } from '../../schedule/useEffectiveWph';
import { chapterLengthsOf } from '../../../recordedThrough';
import { basisOf, ownRate, targetHours, type PaceChapter } from './pace.selectors';
import { TargetPopover } from './TargetPopover';

/** How long the pointer may be off both the icon and the popover before a hover-opened popover closes (the mock's 250 ms). */
const LEAVE_MS = 250;
/** How long after a close by the pointer leaving a focus on the icon is still taken for the popover's own hand-back of focus, if none has come. */
const HAND_BACK_LAPSES_MS = 1000;

const tagOf = (id: string, title: string): string => (/^\d+$/.test(id) ? `Ch ${id}` : title);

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
  const byHover = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const trigger = useRef<HTMLButtonElement>(null);
  // Closing returns focus to the icon, which must not read as a keyboard arrival and open it again.
  const closing = useRef(false);
  const handBack = useRef(false);
  const handBackTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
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
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      clearTimeout(handBackTimer.current);
    },
    [],
  );

  const lengths = chapterLengthsOf(shared);
  const own = ownRate(chapters, lengths, MIN_OWN_RATE_CHAPTERS);
  const basis = basisOf(plan?.rateBasis, own);

  const show = (hover: boolean): void => {
    clearTimeout(timer.current);
    handBack.current = false;
    if (!open) byHover.current = hover;
    setOpen(true);
  };
  const leave = (): void => {
    if (!byHover.current) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const overIcon = trigger.current?.matches(':hover') ?? false;
      if (byHover.current && !overIcon && !document.querySelector(`${POPOVER_POPUP_SELECTOR}:hover`)) {
        // Closing hands focus back to the icon, whose onFocus would open the popover again. A close the page asks for (this one) is handed back a frame or two
        // later than one Base UI asks for, so `closing` (onOpenChange's 0 ms) is too short: the next focus on the icon is that hand-back, whenever it comes,
        // and a narrator's own Tab after it opens the popover as ever. If no hand-back comes, the mark lapses after HAND_BACK_LAPSES_MS.
        // Not when the icon already has focus: then no hand-back comes, and the narrator's next Tab onto it must open the popover.
        if (document.activeElement !== trigger.current) {
          handBack.current = true;
          clearTimeout(handBackTimer.current);
          handBackTimer.current = setTimeout(() => (handBack.current = false), HAND_BACK_LAPSES_MS);
        }
        setOpen(false);
      }
    }, LEAVE_MS);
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
      open={open}
      onOpenChange={(next) => {
        // A click on the icon while a hover opened the popover keeps it open instead of toggling it shut.
        if (!next && pressed.current && byHover.current) {
          byHover.current = false;
          return;
        }
        if (next) byHover.current = false;
        else {
          closing.current = true;
          setTimeout(() => (closing.current = false), 0);
        }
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
          onMouseEnter={() => show(true)}
          onMouseLeave={leave}
          onFocus={(event) => {
            if (handBack.current) {
              handBack.current = false;
              clearTimeout(handBackTimer.current);
              return;
            }
            if (!closing.current && event.currentTarget.matches(':focus-visible')) show(false);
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
      <div onMouseLeave={leave} onMouseEnter={() => clearTimeout(timer.current)}>
        <TargetPopover own={own} hours={targetHours(chapters, own, WPH)} basis={basis} onBasis={choose} />
      </div>
    </Popover>
  );
}
