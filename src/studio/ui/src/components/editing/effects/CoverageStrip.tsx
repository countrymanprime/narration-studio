import { useMemo, useState } from 'react';
import { useErrorToast } from '../../../hooks/useErrorToast';
import { TooltipTarget } from '../../primitives/Tooltip';
import type { WordFx } from '../../../api/contracts/wordFx';
import { focusWhatCameIn } from '../../layout/focusWhatCameIn';
import { drawerTab } from '../drawer/focusDrawerTab';
import { useBusyUntilAnswered } from '../../layout/useBusyUntilAnswered';
import { IconButton } from '../../primitives/IconButton';
import { NumberInput } from '../../primitives/NumberInput';
import { SectionLabel } from '../../primitives/SectionLabel';
import { StatusBadge, type StatusTone } from '../../primitives/StatusBadge';
import { clockRange } from '../../../clock';
import type { CutSpan } from '../model';
import { FX_CAP_LABEL, FX_CAP_MAX, FX_CAP_MIN, FX_CAP_PCT, capState, coverageOf, fmtPct, liveEffects, spanOf, type CapState } from './effectsMath';
import { plural } from '../../../plural';

const CAP_PILL: Record<CapState, [StatusTone, string]> = {
  within: ['success', 'Within the cap'],
  over: ['warning', 'Over the cap'],
  far: ['danger', 'Far over the cap'],
};

const SHADE: Record<number, string> = { 1: 'var(--accent-soft)', 2: 'var(--accent)' };
/** The rim on every shade, the bar's segments and the legend's swatches alike: on the dark surface `--accent-soft` alone was all but
 * invisible (alignment audit R3ED-17). */
const RIM: Record<number, string> = { 0: 'var(--border)', 1: 'var(--accent)', 2: 'var(--accent)' };
const swatch = 'mr-1 inline-block size-2.5 rounded-[2px] border align-middle';

/**
 * Where effects sit in the chapter, how much of it they cover, and the cap that figure is judged against, in a field beside it. A click on
 * the strip picks the effect there. Without `onCapChange` the field shows the cap and is off.
 */
export function CoverageStrip({
  effects,
  cuts,
  total,
  selectedId,
  onSelect,
  cap = FX_CAP_PCT,
  onCapChange,
  capError = '',
  onRetryCap,
}: {
  effects: readonly WordFx[];
  cuts: readonly CutSpan[];
  total: number;
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** The cap in percent of the chapter (Editing.fx_cap_pct); null while it has not been read, when nothing is judged against it. */
  cap?: number | null;
  onCapChange?: (pct: number) => void;
  /** Why the cap could not be read or saved, or '': said as an error toast. */
  capError?: string;
  /** Reads the cap again, when the read is what failed: the toast's Retry, and a button in the judgement's place while the cap is unread. */
  onRetryCap?: () => Promise<void>;
}) {
  const sayUnread = useErrorToast(capError, onRetryCap && (() => void onRetryCap()));
  const reread = useBusyUntilAnswered(() => (onRetryCap ? onRetryCap().then(sayUnread) : Promise.resolve()));
  const on = useMemo(() => liveEffects(effects).map((f) => ({ id: f.id, name: f.chainName, ...spanOf(f, cuts, total) })), [effects, cuts, total]);
  const cov = useMemo(() => coverageOf(on, total), [on, total]);
  const [retryRef] = useState(() => focusWhatCameIn({ otherwise: drawerTab }));
  const pill = cap === null ? null : CAP_PILL[capState(cov.pct, cap)];
  /** The effect a click on a stretch selects: the last one to start there. */
  const topAt = (mid: number) => [...on].filter((r) => r.start <= mid && mid < r.end).sort((a, b) => b.start - a.start)[0];
  const at = (x: number): string => `${(x / total) * 100}%`;
  return (
    <section aria-label="Coverage" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <SectionLabel>Coverage</SectionLabel>
        <b data-cover-figure>Effects cover {fmtPct(cov.pct)} of this chapter</b>
        {/* One slot of one size for the judgement, the Retry in its place and the wait before either, so a cap that cannot be read moves nothing. */}
        <span data-unread-line data-cap-slot className="inline-flex h-[22px] min-w-[7.5rem] items-center">
          {pill ? (
            <StatusBadge tone={pill[0]} label={pill[1]} />
          ) : onRetryCap ? (
            // The cap box takes the keyboard once the read lets it in.
            <span className="-my-1.5 inline-flex">
              <IconButton ref={retryRef} action="retry" size="sm" label="Read the cap again" pending={reread.busy} onClick={reread.run} />
            </span>
          ) : null}
        </span>
        <span className="flex-1" />
        <label className="flex items-center gap-2 text-[length:var(--font-size-sm)] text-[var(--text-muted)]">
          <SectionLabel>Cap</SectionLabel>
          <TooltipTarget text={!onCapChange && capError ? 'The cap could not be read.' : ''}>
            <NumberInput
              data-fxcap
              label={FX_CAP_LABEL}
              className="w-[76px]"
              allowEmpty
              value={cap}
              min={FX_CAP_MIN}
              max={FX_CAP_MAX}
              step={1}
              disabled={!onCapChange}
              onValueChange={(pct) => {
                if (pct !== null) onCapChange?.(pct);
              }}
            />
          </TooltipTarget>
          %
        </label>
      </div>
      <div
        role="group"
        aria-label={on.length ? 'Where effects sit in this chapter' : 'No effects on this chapter'}
        className="relative h-6 rounded-[var(--radius-button)] border border-[var(--border)] bg-[var(--surface-2)]"
      >
        {cov.segs.map((s) => {
          const top = topAt((s.start + s.end) / 2);
          const label = `${plural(s.n, 'effect')} from ${clockRange(s.start, s.end, { full: true })}`;
          return (
            // native-control-ok: a bar placed by time on the strip; Button's padded uppercase chrome cannot draw it.
            <button
              key={s.start}
              type="button"
              data-n={Math.min(2, s.n)}
              data-fx={top?.id}
              data-on={top?.id === selectedId || undefined}
              aria-label={top ? `${label}: ${top.name}` : label}
              aria-pressed={top ? top.id === selectedId : undefined}
              title={label}
              className="absolute top-0 h-full border-0 p-0 data-[on]:ring-2 data-[on]:ring-[var(--accent-strong)]"
              style={{
                left: at(s.start),
                width: at(s.end - s.start),
                background: SHADE[Math.min(2, s.n)],
                boxShadow: `inset 0 0 0 1px ${RIM[Math.min(2, s.n)]}`,
              }}
              onClick={() => top && onSelect(top.id)}
            />
          );
        })}
      </div>
      <div className="flex gap-3 text-[length:var(--font-size-sm)] text-[var(--text-muted)]">
        <span>
          <i aria-hidden="true" data-swatch="0" className={swatch} style={{ background: 'var(--surface-2)', borderColor: RIM[0] }} />
          None
        </span>
        <span>
          <i aria-hidden="true" data-swatch="1" className={swatch} style={{ background: SHADE[1], borderColor: RIM[1] }} />1 effect
        </span>
        <span>
          <i aria-hidden="true" data-swatch="2" className={swatch} style={{ background: SHADE[2], borderColor: RIM[2] }} />2 or more
        </span>
      </div>
    </section>
  );
}
