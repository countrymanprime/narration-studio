import { DEAD_AIR_LIMIT } from '../../cleanup/cleanupOps';
import { LEVEL_TARGET_DB, isTrim, type PrepStepId } from './prepSteps';
import { plural } from '../../../../plural';

/** What a prep step asks the narrator before it runs: what changes, where the audio goes and how it is taken back. */
export function PrepConfirmBody({
  step,
  dawName,
  cuts = 0,
  items = 0,
  leftOut,
  canUndo = false,
}: {
  step: PrepStepId;
  dawName: string;
  cuts?: number;
  items?: number;
  leftOut?: string;
  /** Whether the app can take the step back itself. */
  canUndo?: boolean;
}) {
  if (!isTrim(step)) {
    return (
      <div className="flex flex-col gap-2" data-prep-confirm>
        <p className="m-0">
          Bring {plural(items, 'item')} on this chapter&apos;s linked track to {LEVEL_TARGET_DB} dBFS RMS, so the takes can be compared. This sets each
          item&apos;s volume in {dawName}, replacing a volume you set on it by hand.
        </p>
        {leftOut && <p className="m-0">{leftOut}</p>}
        {canUndo ? (
          <p className="m-0 text-[var(--text-muted)]">It is one undo step. Undo takes it back; the figures are measured again afterwards.</p>
        ) : (
          <p className="m-0 text-[var(--text-muted)]">
            It is one undo step in {dawName}. Undo it in {dawName}; the figures are measured again afterwards.
          </p>
        )}
      </div>
    );
  }
  const what =
    step === 'trim-silence'
      ? `Shorten the ${plural(cuts, 'long pause')} in this passage to ${DEAD_AIR_LIMIT} s${cuts === 1 ? '' : ' each'}. What is cut moves to the muted Cuts track`
      : `Cut the ${plural(cuts, 'breath')} in this passage. ${cuts === 1 ? 'It moves' : 'They move'} to the muted Cuts track`;
  return (
    <div className="flex flex-col gap-2" data-prep-confirm>
      <p className="m-0">{what}; nothing is deleted.</p>
      {canUndo ? (
        <p className="m-0 text-[var(--text-muted)]">One Undo takes it all back. The figures are measured again afterwards.</p>
      ) : (
        <p className="m-0 text-[var(--text-muted)]">
          Undo it in {dawName}: {cuts === 1 ? 'one undo step' : `${cuts} undo steps, one per cut`}. The figures are measured again afterwards.
        </p>
      )}
    </div>
  );
}
