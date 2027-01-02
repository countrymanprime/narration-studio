import type { ProductionRateBasis } from '../../../api/contracts/production';
import type { Measured } from '../../../api/schemas/base';
import { SpokenFigure } from '../../primitives/SpokenFigure';
import { hm } from '../../schedule/dates';
import { WPH } from '../../schedule/estimates';
import { ToggleGroup } from '../../primitives/ToggleGroup';
import type { OwnRate } from './pace.selectors';
import { clock } from '../../../clock';
import { formatCount, plural, pluralWord, shortNameList } from '../../../plural';
import { SectionLabel } from '../../primitives/SectionLabel';

const DASH = '—';

/** The most chapters the breakdown names; past it (or past one line of names) it says how many. */
const NAMES_SHOWN = 5;

function Cell({ name, rate, target, on }: { name: string; rate: string; target: string; on: boolean }) {
  return (
    <div
      data-basis={name.toLowerCase()}
      className={`flex flex-col gap-0.5 rounded-[var(--radius-button)] border p-2 ${on ? 'border-[var(--accent)] bg-[var(--bg)]' : 'border-[var(--line-strong)]'}`}
    >
      <SectionLabel>{name}</SectionLabel>
      <span className="font-mono">
        <b>{rate}</b> <small>w/h</small>
      </span>
      <span className="text-xs text-[var(--text-muted)]">
        Target{' '}
        <b className="font-mono text-[var(--text)]">
          <SpokenFigure text={target} />
        </b>
      </span>
    </div>
  );
}

/**
 * What the finished-hour target is made of (the mock's `TargetPopover`): the standard rate and the narrator's own measured rate, the
 * target both ways, how the own rate was worked out, and which one the schedule uses. "Your pace" is offered only once measured.
 */
export function TargetPopover({
  own,
  hours,
  basis,
  onBasis,
}: {
  own: Measured<OwnRate>;
  hours: { standard: number; own: number | null };
  basis: ProductionRateBasis;
  onBasis: (basis: ProductionRateBasis) => void;
}) {
  const options = [{ value: 'standard', label: 'Standard' }, ...(own.ok ? [{ value: 'own', label: 'Your pace' }] : [])];
  return (
    <div className="flex w-80 max-w-full flex-col gap-2.5">
      <SectionLabel as="div">Finished-hour target</SectionLabel>
      <div className="grid grid-cols-2 gap-2">
        <Cell name="Standard" rate={formatCount(WPH)} target={hm(hours.standard)} on={basis === 'standard'} />
        <Cell
          name="Yours"
          rate={own.ok ? formatCount(Math.round(own.value.wph)) : DASH}
          target={hours.own === null ? DASH : hm(hours.own)}
          on={basis === 'own'}
        />
      </div>
      <p className="text-xs [overflow-wrap:anywhere] text-[var(--text-muted)]">
        {own.ok ? (
          <>
            {shortNameList(
              own.value.chapters.map((c) => c.tag),
              'chapter',
              NAMES_SHOWN,
            ) ?? plural(own.value.chapters.length, 'chapter')}{' '}
            {pluralWord(own.value.chapters.length, 'has', 'have')} a measured length: {plural(own.value.words, 'word')} in{' '}
            <SpokenFigure className="whitespace-nowrap" text={clock(own.value.seconds, { marked: true })} />.
          </>
        ) : (
          `Your rate is not measured yet. ${own.reason}`
        )}
      </p>
      <div className="flex items-center justify-between gap-2">
        <SectionLabel>Schedule basis</SectionLabel>
        <ToggleGroup
          label="Schedule basis"
          look="segmented"
          value={basis}
          options={options}
          onChange={(value) => onBasis(value === 'own' ? 'own' : 'standard')}
        />
      </div>
    </div>
  );
}
