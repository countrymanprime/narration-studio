import { isolatedIfRtl } from '../../../visibleText';
import { HeaderChip } from '../../primitives/HeaderChip';
import type { ReactNode } from 'react';
import type { Keymap } from '../../../input/keymap';
import { useLayoutClass } from '../../../hooks/useLayoutClass';
import { IconButton } from '../../primitives/IconButton';
import { TakeKeyHint } from './TakeKeyHint';
import { Popover } from '../../primitives/Popover';
import { Select } from '../../primitives/Select';
import { Slider } from '../../primitives/Slider';
import { Badge } from '../../primitives/StatusBadge';
import { READER_FONTS, READER_WIDTHS, widthName } from '../../script/page/tools/text/readerText';
import { TEXT_SIZE } from '../reading/BoothText';
import { GIVES_WAY_IN_A_SHORT_WINDOW } from './shortWindow';

/** At the reported width 1280 and below the side panel is a drawer, not a column (the layout class's `medium`). */
function useSidePanelDrawer(): boolean {
  return useLayoutClass().medium;
}

const FONT_OPTIONS = READER_FONTS.map(([name]) => ({ value: name, label: name }));

/** The text choices the popover shows and changes: the reader font and column width, and the Booth's own size. */
export type BoothTextChoice = {
  font: string;
  size: number;
  /** The Reader text column width, one of `READER_WIDTHS`' percentages. Absent: no width control. */
  width?: number;
  onFont: (font: string) => void;
  onSize: (size: number) => void;
  onWidth?: (width: number) => void;
  /** The narrator's keymap, for the take key the popover names (`TakeKeyHint`). */
  keymap?: Keymap;
};

// The mock's `TextPop`: the reader font (the choice the Script's text settings write too), the Booth size, 24 to 72 px in steps of 4, and
// the column width, Narrow to Full, the same choice as Settings › Reader text's Column width (#2251: the narrator sets how wide the text is).
function TextPopover({ font, size, width, onFont, onSize, onWidth, keymap }: BoothTextChoice) {
  return (
    <Popover trigger={<IconButton action="textSettings" label="Text settings" />} label="Text settings">
      <div className="flex min-w-[280px] flex-col gap-3">
        {/* The take key beats this popup (#4175): a Space on the Font list starts the take, and the line says so where the narrator is. */}
        <TakeKeyHint keymap={keymap} />
        <div className="flex flex-col gap-1">
          <span className="text-sm text-[var(--text-muted)]">Font</span>
          <Select label="Font" value={font} onChange={onFont} options={FONT_OPTIONS} fullWidth />
        </div>
        <Slider label="Size" valueText={`${size} px`} min={TEXT_SIZE.min} max={TEXT_SIZE.max} step={TEXT_SIZE.step} value={size} onValueChange={onSize} />
        {width !== undefined && onWidth ? (
          <Slider
            label="Column width"
            valueText={widthName(width)}
            min={0}
            max={READER_WIDTHS.length - 1}
            step={1}
            value={Math.max(
              0,
              READER_WIDTHS.findIndex(([, percent]) => percent === width),
            )}
            onValueChange={(index) => {
              const next = READER_WIDTHS[index]?.[1];
              if (next !== undefined) onWidth(next);
            }}
          />
        ) : null}
      </div>
    </Popover>
  );
}

// The REC tokens.
// A cold read is the info colour, as the main button is: never the red of a take.
const COLD_COLORS = { fill: 'var(--info-soft)', text: 'var(--info-text)', line: 'var(--info)' };
const REC_COLORS = { fill: 'var(--rec-fill)', text: 'var(--rec-text)', line: 'var(--rec-text)' };

/**
 * The Booth's top bar (the mock's `BoothTop`): the chapter bar and the progress line, the resume offer and the recording-setup
 * chip as slots (SN-O51, SN-O23), the REC pill only while the recorder records, the text popover and the side-panel toggle. There is no Ready chip and
 * no exit button: Esc Exit is a reminder in the footer. It wraps, so a narrow window puts the progress and the chips on a second row
 * instead of over the chapter picker; the status chips and the two tools are one right-aligned group that wraps as a whole. Its chips
 * are one family, the 22 px pill of `HeaderChip`.
 */
export function BoothTop({
  project,
  chapter,
  progress,
  resume,
  setup,
  recording,
  stopping = false,
  paused = false,
  startedIn,
  coldRead = false,
  readAgain,
  panelOpen,
  onTogglePanel,
  panelId,
  pickups,
  text,
  checkSlot,
  noticeSlot,
}: {
  /** The open book's name; absent or empty draws nothing. */
  project?: string;
  chapter?: ReactNode;
  /** The progress chips' texts, in order; none draws nothing. */
  progress: readonly string[];
  resume?: ReactNode;
  setup?: ReactNode;
  recording: boolean;
  /** A stop is out, or the DAW records a called-off take the Booth is stopping: the pill shows and says so. */
  stopping?: boolean;
  paused?: boolean;
  /** The take was started in the DAW (this name, as `recorderName` words it): the pill says so, since nothing else shows whose take it is until a key is pressed. */
  startedIn?: string;
  /** A cold read listens: the microphone is in use, as in a take, though nothing records (the REC tone, dashed). */
  coldRead?: boolean;
  /** The page's Retry while something the text shows could not be read. */
  readAgain?: ReactNode;
  panelOpen: boolean;
  onTogglePanel: () => void;
  /** The id of the side panel this button opens; absent while no panel is mounted, so the button names nothing it does not control. */
  panelId?: string;
  /** The pickup chip's words (`pickupsLabel`), in a pickup session; null or absent outside one. */
  pickups?: string | null;
  /** The text popover's choices; absent, the bar has no text button. */
  text?: BoothTextChoice;
  /** Where a recording check's chip goes, as in the app header (BackgroundChecks). */
  checkSlot?: (element: HTMLElement | null) => void;
  /** Where a setup notice's chip goes (`NoticeSlot`). */
  noticeSlot?: (element: HTMLElement | null) => void;
}) {
  const drawer = useSidePanelDrawer();
  return (
    <div className="flex min-h-14 flex-wrap items-center gap-x-2.5 gap-y-2 border-b border-[var(--border)] bg-[var(--surface)] px-[var(--page-gutter)] py-2.5">
      {chapter}
      {pickups != null ? (
        <Badge
          shape="pill"
          label={pickups}
          colors={{ fill: 'var(--surface-2, var(--surface))', text: 'var(--text)', line: 'var(--border)' }}
          look="outline"
          className="whitespace-nowrap"
        />
      ) : null}
      {/* Not drawn in a short window (still read by a screen reader): it wraps to two rows there, and those rows are what the side panel needs to be readable. */}
      <span id="bprog" className={`flex min-w-0 flex-wrap items-center gap-1.5 ${GIVES_WAY_IN_A_SHORT_WINDOW}`}>
        {progress.map((text, at) => (
          <HeaderChip key={at}>{text}</HeaderChip>
        ))}
      </span>
      {resume}
      {project ? (
        // After the chapter controls, so none of them moves when REC takes room. It takes what the row has left, up to its own width: whole where
        // there is room, so two books of a series read apart, and cut short rather than pushing the bar onto a second row. In a short window it gives way to the
        // side panel, as the progress line does.
        <span className={`max-w-max min-w-0 flex-[1_1_0] ${GIVES_WAY_IN_A_SHORT_WINDOW}`} title={project}>
          <span className="block truncate text-sm text-[var(--text-muted)]">
            <span className="sr-only">Project: </span>
            {isolatedIfRtl(project)}
          </span>
        </span>
      ) : null}
      {/* The bar's tools are one group kept at the right edge: when the bar wraps they move to the next row together, never under Previous. */}
      <div data-booth-tools="" className="ml-auto flex flex-none items-center gap-2.5 whitespace-nowrap">
        {/* First in the group, so a chip that comes or goes moves none of the tools after it. */}
        {noticeSlot ? <span ref={noticeSlot} className="contents" /> : null}
        {checkSlot ? <span ref={checkSlot} className="contents" /> : null}
        {recording || stopping ? (
          <Badge
            shape="pill"
            label={(stopping ? ['REC', 'stopping'] : ['REC', startedIn, paused ? 'reading paused' : null]).filter(Boolean).join(' · ')}
            colors={REC_COLORS}
          />
        ) : null}
        {coldRead && !recording && !stopping ? <Badge shape="pill" label="Mic on · cold read" colors={COLD_COLORS} look="outline" /> : null}
        {readAgain}
        {setup}
        {text ? <TextPopover {...text} /> : null}
        <IconButton
          action="sidePanel"
          id="brailbtn"
          aria-expanded={panelOpen}
          aria-controls={panelId}
          data-panel={drawer ? 'drawer' : 'column'}
          onClick={onTogglePanel}
        />
      </div>
    </div>
  );
}
