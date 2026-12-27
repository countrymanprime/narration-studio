import { useCommandKey } from '../../../input/commandKey';
import { tooltipWithKey } from '../../../icons.catalog';
import type { KeyboardEventHandler, ReactNode } from 'react';
import { Heading } from '../../primitives/Heading';
import { IconButton } from '../../primitives/IconButton';
import { TooltipTarget } from '../../primitives/Tooltip';
import { DawToolsButton } from '../../engine/DawToolsButton';
import { CheckRecordingsButton } from '../../recordingcheck/CheckRecordingsButton';
import { StripToggle } from '../strip/TimelineStrip';
import type { EditingRecordingCheck } from './useRecordingCheck';

export interface EditingHeaderProps {
  /** The chapter step control. */
  stepper: ReactNode;
  /** What is marked (the legend), or the "Not transcribed yet" pill; nothing while the chapter loads. */
  legend: ReactNode;
  /** The quiet mark that reopens the chapter-not-linked dialog; nothing when all is well (the DAW's state is a toast, not a mark here). */
  status?: ReactNode;
  strip: { open: boolean; toggle: () => void };
  /** The strip fits beside the text: its button is offered (the button also hides itself below a 1360 px window). */
  stripFits: boolean;
  drawerOpen: boolean;
  onDrawer: () => void;
  /** Escape on the drawer's toggle while the drawer is open: closes it, focus stays on the toggle. */
  onDrawerKeyDown?: KeyboardEventHandler<HTMLButtonElement>;
  /** Draws the DAW tools menu. Only the loaded page does: the loading and error headers are other trees, so a menu opened in one would close when the page arrived. */
  dawTools?: boolean;
  /** The shared Check recordings button for this chapter, on every state of the page (#4042): a chapter heard once can be checked again for pickups. Undefined while the chapter list loads. */
  checkRecording?: EditingRecordingCheck;
  /** Why the check is off: the chapter has no audio to check yet (the DAW's own reason comes first). */
  checkReason?: string;
}

/**
 * The page's header (the research mock's `.ph.sx-ph`): the title, the chapter step, the legend, and the two header buttons, the timeline
 * strip (S) where it fits and the clean-up and effects drawer (Ctrl+Shift+C), then the DAW tools menu; Check recordings comes before them.
 */
export function EditingHeader({
  stepper,
  legend,
  status,
  strip,
  stripFits,
  drawerOpen,
  onDrawer,
  onDrawerKeyDown,
  dawTools = false,
  checkRecording,
  checkReason,
}: EditingHeaderProps) {
  const drawerKey = useCommandKey('editing.drawer');
  return (
    <header className="@container/hd flex flex-wrap items-center gap-x-3 gap-y-2 px-4 pt-3 pb-2">
      <Heading title="Editing" />
      <div className="contents @max-[36rem]/hd:order-2 @max-[36rem]/hd:flex @max-[36rem]/hd:max-w-full @max-[36rem]/hd:min-w-0">{stepper}</div>
      {/* A mark that arrives in `status` (Saved project, Not linked to a track) is part of the legend's cell, after the legend: that cell is the header's flexible space, so what the
          row wraps on is the cell's own minimum width, which is 14 rem: room for both marks (13.5 rem together) with the legend given way, so a mark never spills out of the cell onto a button
          and the row wraps at the same width whether or not a mark arrives (tests/visual/saved-project-chip.spec.ts measures both). The cell never wraps: the legend gives the mark its room (it already wraps whole entries onto a hidden line where it is
          crowded). Nothing is held while the mark is not there. */}
      <div className="flex min-w-56 flex-1 items-center gap-x-3 @max-[36rem]/hd:order-3 @max-[36rem]/hd:basis-full">
        <div className="min-w-0 flex-1">{legend}</div>
        <div className="flex flex-none items-center gap-2 empty:hidden">{status}</div>
      </div>
      <div className="flex items-center gap-2 @max-[36rem]/hd:order-1 @max-[36rem]/hd:ml-auto">
        {checkRecording ? (
          <CheckRecordingsButton
            variant="icon"
            chapterIds={checkRecording.chapterIds}
            onClosed={checkRecording.onClosed}

            reason={checkReason}
          />
        ) : null}
        {stripFits ? <StripToggle open={strip.open} onToggle={strip.toggle} /> : null}
        <TooltipTarget text={tooltipWithKey('Clean up and effects', drawerKey.label)}>
          <IconButton
            action="cleanUpAndEffects"
            label="Clean up and effects"
            id="drawertoggle"
            aria-pressed={drawerOpen}
            aria-keyshortcuts={drawerKey.aria}
            onClick={onDrawer}
            onKeyDown={onDrawerKeyDown}
          />
        </TooltipTarget>
        {/* #2820: the DAW's structure tools (chapter regions, render prep) where a chapter is finished; the same menu as the Engine panel's tools. */}
        {dawTools && <DawToolsButton groups={['structure']} />}
      </div>
    </header>
  );
}
