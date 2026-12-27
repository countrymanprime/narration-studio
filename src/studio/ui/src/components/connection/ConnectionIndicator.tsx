import { HeaderChip } from '../primitives/HeaderChip';
import { TooltipTarget } from '../primitives/Tooltip';

/**
 * The quiet mark that stands where the red banner stood: a neutral chip with the condition in a few words, which reopens the dialog that
 * explains it and offers the fix. It never draws more than one line and is not a live region: the dialog is what says it. It has no reserved width: a slot wide enough for the
 * longest label (the connecting one) squeezed the Editing legend at 1024 px, so the controls beside it move a few pixels when the label changes (#3668).
 */
export function ConnectionIndicator({
  label,
  onOpen,
  id,
  muted = false,
  compact = false,
}: {
  label: string;
  onOpen: () => void;
  id?: string;
  muted?: boolean;
  /** Only the dot below 1280 px, the words kept as its name: for a bar with no room to grow (the Booth's, where the setup chip says them too). */
  compact?: boolean;
}) {
  const chip = (
    <HeaderChip
      short={compact}
      dot={muted ? 'var(--text-muted)' : 'var(--warn)'}
      onClick={onOpen}
      // A chip that can be a bare dot says its words on hover and focus instead.
      title={compact ? undefined : 'Show what is wrong and how to fix it'}
      aria-label={`${label}. Show details`}
    >
      {compact ? <span className="max-xl:sr-only">{label}</span> : label}
    </HeaderChip>
  );
  return (
    <span id={id} className="inline-flex flex-none">
      {compact ? <TooltipTarget text={label}>{chip}</TooltipTarget> : chip}
    </span>
  );
}
