import { Menu as BaseMenu } from '@base-ui/react/menu';
import { useId, useRef } from 'react';
import { Button } from './Button';
import { Icon } from './Icon';
import { IconButton } from './IconButton';
import { KeyHint } from './KeyHint';
import { TooltipTarget } from './Tooltip';
import { ignoreChordPress } from './chordKeys';
import { forgetPageTookFocus, menuFinalFocus } from './focusReturn';
import { useMenuContainer } from './menuContainer';
import { POPUP_MOTION_CLASSES } from './overlayMotion';
import { useLeaving } from './useLeaving';

// The value that stands for "All chapters" in `value` and in `onChange`, where the page allows it.
export const ALL_CHAPTERS = 'all';

/** `detail` is a short note drawn after the name in the list (how far the chapter is recorded: "45%", "Complete"), never in the picker's own label. */
export type Chapter = { id: string; name: string; detail?: string };

// The chapter bar of the mocks (`ChapterBar`): previous, a fixed-width picker listing every chapter, next. Presentational: the page
// owns the chapter and decides what a step means (leaving "all" for the chapter view comes first, as the mock's `stepChapter` does).
export function ChapterStepper({
  chapters,
  value,
  allowAll = false,
  stepKeys,
  disabled,
  pickKeys,
  onChange,
  onStep,
}: {
  chapters: Chapter[];
  // A chapter id, or `ALL_CHAPTERS`.
  value: string;
  // Adds "All chapters" on top of the list.
  allowAll?: boolean;
  // The keys the page binds to previous and next, named in the arrows' tips: `['←', '→']` on Proof, `['Alt+↑', 'Alt+↓']` elsewhere. A page
  // that binds none (the Booth) leaves it out, and the tips name no key: a tip never promises a shortcut that does nothing.
  stepKeys?: readonly [string, string];
  // Why the whole control is off right now (a take is running): the arrows and the picker are disabled and the tip says why instead of the key.
  disabled?: string;
  /** The keys that choose the highlighted chapter, where Enter is taken (the Booth's take key): drawn at the foot of the list and named as the menu's description. */
  pickKeys?: string[];
  onChange: (id: string) => void;
  onStep: (direction: -1 | 1) => void;
}) {
  const popup = useRef<HTMLDivElement>(null);
  const pickHintId = `${useId()}-pick-hint`;
  // Its items take no press while it leaves (`useLeaving`).
  const [leaving, track] = useLeaving();
  const isAll = value === ALL_CHAPTERS;
  const index = chapters.findIndex((chapter) => chapter.id === value);
  const label = isAll ? 'All chapters' : (chapters[index]?.name ?? '');
  const items: Chapter[] = [...(allowAll ? [{ id: ALL_CHAPTERS, name: 'All chapters' }] : []), ...chapters];

  const arrow = (direction: -1 | 1, name: string, icon: 'previousChapter' | 'nextChapter', key: string | undefined, atEnd: boolean) => {
    // The tip says why the arrow is off, or the key that does the same; with neither it is just the name.
    const reason = disabled ?? (atEnd ? (direction === -1 ? 'This is the first chapter' : 'This is the last chapter') : undefined);
    return (
      <TooltipTarget text={reason ?? (key ? `${name} (${key})` : name)} className="flex-none">
        <IconButton label={name} repeats disabledReason={reason} onClick={() => onStep(direction)}>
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
          // The label ends in an ellipsis in a narrow picker; the title is how to read the rest (#3274).
          title={label}
          // The mock's fixed 340 px once there is room for it, whatever the chapters are called and while they load, so the arrows
          // and the tools beside it never move (alignment audit cause M); below 860 px the picker takes what is left.
          className="max-w-full min-w-0 justify-between gap-2 min-[860px]:w-[21.25rem]"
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
    <div role="group" aria-label="Chapter" className="flex max-w-full min-w-0 items-center gap-1">
      {arrow(-1, 'Previous chapter', 'previousChapter', stepKeys?.[0], !isAll && index <= 0)}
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
        {/* The hint's wrapper is the picker's flex item while a take runs: it must shrink too, or a long name pushes Next off the bar (#3175). */}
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
              // The list opens on the chapter the narrator is on, not the first row: an arrow moves from where they are, and the pick key hint names that row.
              // MenuPopup takes `initialFocus` at run time (MenuPopup.js) but its typings leave it out, so it goes in as a spread.
              {...{ initialFocus: () => popup.current?.querySelector<HTMLElement>('[role="menuitemradio"][aria-checked="true"]') ?? true }}
              aria-describedby={pickKeys ? pickHintId : undefined}
              finalFocus={() => menuFinalFocus(popup.current)}
              className={`flex max-h-[min(20rem,var(--available-height))] min-w-[var(--anchor-width)] flex-col overflow-hidden rounded-[0.4rem] border border-[var(--line-strong)] bg-[var(--surface)] p-[0.35rem] shadow-[var(--shadow-lg)] outline-none ${POPUP_MOTION_CLASSES}`}
            >
              {pickKeys ? (
                // Above the scrolling list, not in it: on screen however far the list is scrolled and however short the window is, and no row can be scrolled under it.
                <div className="mb-1 flex-none overflow-hidden border-b border-[var(--border)] px-[0.55rem] pb-1.5 whitespace-nowrap">
                  <KeyHint
                    id={pickHintId}
                    keys={pickKeys}
                    action={pickKeys.includes('Shift') ? 'Chooses the highlighted chapter; Enter starts a take' : 'Chooses the highlighted chapter'}
                    className="flex-nowrap!"
                  />
                </div>
              ) : null}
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
                      {item.detail ? (
                        <>
                          <span className="min-w-0 flex-1 truncate" title={item.name}>
                            {item.name}
                          </span>
                          {/* The note is muted and never wraps, so the names keep one left edge and the notes one right edge. */}
                          <span data-chapter-detail="" className="flex-none font-mono text-[0.72rem] font-normal text-[var(--text-muted)]">
                            {item.detail}
                          </span>
                        </>
                      ) : (
                        item.name
                      )}
                    </BaseMenu.RadioItem>
                  ))}
                </BaseMenu.RadioGroup>
              </div>
            </BaseMenu.Popup>
          </BaseMenu.Positioner>
        </BaseMenu.Portal>
      </BaseMenu.Root>
      {arrow(1, 'Next chapter', 'nextChapter', stepKeys?.[1], !isAll && index >= chapters.length - 1)}
    </div>
  );
}
