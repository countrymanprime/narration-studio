import { useEffect, useId, useMemo, useState } from 'react';
import type { FxChoice, FxList } from '../../../../ports/daw';
import { Button } from '../../../primitives/Button';
import { Icon } from '../../../primitives/Icon';
import { Select } from '../../../primitives/Select';
import { clock } from '../../../../clock';
import { summarize, type ChapterDoc, type CutSpan, type SelSummary } from '../../model';
import { snapText, type RangeLocator, type SnappedEnd } from '../common/locate';
import type { RangePlan } from '../common/rangePlan';
import { SubWordRow } from '../common/SubWordRow';
import { DialogActions } from '../../../primitives/Dialog';
import { FACTS, Fact, FACT_VALUE_MONO } from '../common/Facts';
import type { Span } from '../../ribbon/rangeMath';
import { FxPieces } from './FxPieces';
import { FX_JOINS, fxButton, fxPlanText } from './fxText';
import type { FxOver } from './fxCommand';

type Acting = Exclude<RangePlan, { kind: 'refused' }>;

const sec = (n: number): string => `${n.toFixed(1)} s`;

export interface FxDialogProps {
  doc: ChapterDoc;
  keys: readonly string[];
  cuts: readonly CutSpan[];
  plan: Acting;
  list: FxList;
  /** The chain the narrator picked in the menu; the first of the list when none. */
  chainId?: string;
  chapterName: string;
  locator: RangeLocator;
  /** The exact range drawn on the waveform, when the words came from it: an edge inside a word is shown as a preview, since the DAW splits at whole words. */
  span?: Span;
  /** Moves one end (seconds now) to a zero crossing through the alignment port. */
  snap: (at: number) => Promise<SnappedEnd>;
  /** What the snapped range comes to for "Add anyway": an overlap or the Effects tab's cap, or null. */
  overOf: (summary: SelSummary) => FxOver | null;
  /** Why A/B is off for this chain on these words, or '' when the DAW can play them with and without it. */
  compareReason: (summary: SelSummary, chain: FxChoice) => string;
  /** Plays the words in the DAW with the chain, then without (`DawFxRangeCompare`); it says what happened itself. */
  onCompare: (summary: SelSummary, chain: FxChoice) => void;
  onCancel: () => void;
  onConfirm: (summary: SelSummary, chain: FxChoice, over: FxOver | null) => void;
}

/**
 * The question asked before an effect goes on words (the mock's `FxDialog`). Choosing a chain opens this and applies nothing: it shows the
 * words, the split ends (snapped to zero crossings), the pieces either side, the chain (which can be changed here) and what the DAW does and how
 * it is undone, and an A/B button that hears the words without and with the chain. Cancel has the focus and changes nothing.
 */
export function FxDialog({
  doc,
  keys,
  cuts,
  plan,
  list,
  chainId,
  chapterName,
  locator,
  span,
  snap,
  overOf,
  compareReason,
  onCompare,
  onCancel,
  onConfirm,
}: FxDialogProps) {
  const [chain, setChain] = useState(chainId ?? list.choices[0]?.id ?? '');
  const choice = list.choices.find((c) => c.id === chain);
  const [snapped, setSnapped] = useState<Map<number, SnappedEnd> | null>(null);
  const asked = useMemo(() => summarize(doc, [...keys], cuts, (t) => t), [doc, keys, cuts]);
  useEffect(() => {
    let live = true;
    const ends = [...new Set(asked.ranges.flatMap((r) => [r.start, r.end]))];
    void Promise.all(ends.map(async (t) => [t, await snap(t)] as const)).then((pairs) => live && setSnapped(new Map(pairs)));
    return () => {
      live = false;
    };
  }, [asked, snap]);
  const sum = useMemo(() => (snapped ? summarize(doc, [...keys], cuts, (t) => snapped.get(t)?.time ?? t) : asked), [doc, keys, cuts, snapped, asked]);
  const r = sum.ranges[0];
  const first = asked.ranges[0];
  const ends = snapped && first ? snapText(snapped.get(first.start) ?? { time: 0, moved: 0 }, snapped.get(first.end) ?? { time: 0, moved: 0 }) : '';
  // From the words as asked until the ends are snapped, so the reason is there as the question opens.
  const over = useMemo(() => overOf(sum), [overOf, sum]);
  const overId = useId();
  const n = sum.audible.length;
  const abWhy = choice ? compareReason(sum, choice) : '';
  return (
    <div className="@container flex flex-col gap-3" data-fx-dialog>
      {/* First, so the reason for "Add anyway" is never below the dialog's edge; Cancel, which has the focus, is described by it. */}
      {over ? (
        <p id={overId} className="m-0 rounded-lg bg-[var(--warn-soft)] px-3 py-2.5 text-sm" role="alert" data-fx-over>
          {over.text}
        </p>
      ) : null}
      <dl className={FACTS}>
        <Fact label="Words">
          <span className="inline-block max-w-full rounded bg-[var(--info-soft)] px-2 py-0.5 font-serif text-lg" data-fx-words>
            {sum.words}
          </span>
        </Fact>
        <Fact label="Effect" align="center">
          <Select label="Effect" className="max-w-full" value={chain} onChange={setChain} options={list.choices.map((c) => ({ value: c.id, label: c.name }))} />
        </Fact>
      </dl>
      {r && choice ? <FxPieces items={doc.items.filter((i) => i.pid === r.pid)} keys={r.keys} start={r.start} end={r.end} chain={choice.name} /> : null}
      <dl className={FACTS}>
        <Fact label="Splits at" className={FACT_VALUE_MONO} data-fx-split-at>
          {r ? `${clock(r.start, { full: true })} and ${clock(r.end, { full: true })} · ${sec(r.end - r.start)} in the middle` : '—'}
        </Fact>
        <SubWordRow span={span} items={sum.audible} attr="data-fx-subword" />
        {ends ? (
          <Fact label="Ends" data-fx-snap>
            {ends}
          </Fact>
        ) : null}
        <Fact label="In" data-fx-in>
          {chapterName}
          {r ? ` · ${r.takeId ? `take ${r.takeId} · ` : ''}${locator.place(r)}` : ''}
        </Fact>
        <Fact label={plan.kind === 'backup-then-daw' ? 'Applies' : 'Adds'} data-fx-chain>
          {choice ? `${choice.name} · from “${list.source}”` : '—'}
        </Fact>
        <Fact label="Joins">{FX_JOINS}</Fact>
      </dl>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={!snapped || !r || !choice || abWhy !== ''}
          aria-describedby={abWhy ? 'fx-ab-why' : undefined}
          onClick={() => choice && onCompare(sum, choice)}
        >
          <Icon name="play" /> A/B
        </Button>
        <span className="text-[length:var(--font-size-sm)] text-[var(--text-muted)]">
          {abWhy ? <span id="fx-ab-why">{abWhy}</span> : 'Hear the words without, then with, the effect.'}
        </span>
      </div>
      <p className="m-0 rounded-lg bg-[var(--info-soft)] px-3 py-2.5 text-sm" data-fx-plan>
        {fxPlanText(plan)}
      </p>
      <DialogActions>
        <Button type="button" variant="secondary" autoFocus aria-describedby={over ? overId : undefined} onClick={onCancel}>
          Cancel
        </Button>
        <Button type="button" variant="primary" disabled={!snapped || !r || !choice || n === 0} onClick={() => choice && onConfirm(sum, choice, over)}>
          {fxButton(over !== null, plan)}
        </Button>
      </DialogActions>
    </div>
  );
}
