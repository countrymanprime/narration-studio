import { timesLabel } from '../../timesLabel';
import { HelpButton } from '../primitives/HelpButton';
import { Panel } from '../primitives/Panel';
import { SpokenFigure } from '../primitives/SpokenFigure';
import { fmtDY, hm, hoursPerDay, num } from './dates';
import { PACE, PICKUP_HOURS, RATIO, WPH } from './estimates';
import type { Calc } from './progress';

/** "How this is worked out" (the mock's panel): the work left by stage at the fixed inputs, and when it is done at the daily pace. */
export function WorkedOut({ k, today, wph = WPH }: { k: Calc; today: Date; wph?: number }) {
  const rows: [string, string][] = [
    ['Recording left', hm(k.recLeft)],
    ['Editing left', hm(k.editLeft)],
    ['Proofing left', hm(k.proofLeft)],
    ['Pickups', hm(k.pickH)],
  ];
  return (
    <Panel
      title="How this is worked out"
      actions={
        <HelpButton label="About these figures">
          {`Finished audio is words ÷ ${num(Math.round(wph))}. Recording takes ${timesLabel(RATIO.rec)}, editing ${timesLabel(RATIO.edit)} and proofing ${timesLabel(RATIO.proof)} the finished hours. Your pace is an estimate, not measured from your sessions: it assumes ${hoursPerDay(PACE)}. Pickups counts ${Number((PICKUP_HOURS * 60).toFixed(1))} minutes for each open one, not its measured length. Every line is rounded down to the minute, so together they can come to a little less than Work left.`}
        </HelpButton>
      }
    >
      <dl className="flex flex-col gap-2 text-[0.88rem]">
        {rows.map(([name, value]) => (
          <div key={name} className="flex justify-between gap-3">
            <dt>{name}</dt>
            <dd className="font-mono">
              <SpokenFigure text={value} />
            </dd>
          </div>
        ))}
        <div className="flex justify-between gap-3 border-t border-[var(--border)] pt-2 font-semibold">
          <dt>Work left</dt>
          <dd className="font-mono">
            <SpokenFigure text={hm(k.remain)} />
          </dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt>Your pace (estimate)</dt>
          <dd className="font-mono">{hoursPerDay(PACE)}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt>Pace needed for the due date</dt>
          <dd className={Number.isFinite(k.reqPace) ? 'font-mono' : 'text-[var(--text-muted)]'}>{requiredPace(k)}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt>{k.finished ? 'At your pace, done' : 'At your pace, done (estimate)'}</dt>
          {/* The column's mono face, as every other figure in it (XSH-14). */}
          <dd className="font-mono font-semibold">{k.finished ? 'Done' : fmtDY(k.finish, today)}</dd>
        </div>
      </dl>
    </Panel>
  );
}

/** The pace the due date needs, or in words why there is none (R3SH-4: a bare dash read as a missing number). */
function requiredPace(k: Calc): string {
  if (k.remain <= 0) return 'None needed';
  if (Number.isFinite(k.reqPace)) return hoursPerDay(k.reqPace);
  if (k.daysLeft === null) return 'Set a due date';
  return k.daysLeft < 0 ? 'Past the due date' : 'Due today';
}
