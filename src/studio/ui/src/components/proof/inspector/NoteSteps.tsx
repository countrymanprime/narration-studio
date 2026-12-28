import { IconButton } from '../../primitives/IconButton';

/**
 * Previous and next note (the rebuilt Inspector's `#prevn` and `#nextn`). At its end each is off with its reason and keeps the keyboard, so one
 * more press never goes the other way (#4867). The move itself goes through the caller's handler; while the evidence is changed both are disabled.
 */
export function NoteSteps({
  canPrev,
  canNext,
  disabled = false,
  onStep,
}: {
  canPrev: boolean;
  canNext: boolean;
  disabled?: boolean;
  onStep: (delta: -1 | 1) => void;
}) {
  return (
    <div role="group" aria-label="Notes" className="ml-auto inline-flex gap-1">
      <IconButton
        action="previous"
        label="Previous note"
        repeats
        disabled={disabled}
        disabledReason={canPrev ? '' : 'This is the first note.'}
        onClick={() => onStep(-1)}
      />
      <IconButton
        action="next"
        label="Next note"
        repeats
        disabled={disabled}
        disabledReason={canNext ? '' : 'This is the last note.'}
        onClick={() => onStep(1)}
      />
    </div>
  );
}
