import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Button } from '../../../primitives/Button';
import { Checkbox } from '../../../primitives/Checkbox';
import { RadioGroup } from '../../../primitives/RadioGroup';
import { SectionLabel } from '../../../primitives/SectionLabel';
import { Select } from '../../../primitives/Select';
import { clock } from '../../../../clock';
import { isLow, laterAudio, summarize, type ChapterDoc, type CutSpan, type DocItem, type SelSummary } from '../../model';
import type { RangeLocator, SnappedEnd } from '../common/locate';
import { snapText } from '../common/locate';
import { cutPlanText, type RangePlan } from '../common/rangePlan';
import { Strips } from '../common/Strips';
import { SubWordRow } from '../common/SubWordRow';
import { DialogActions } from '../../../primitives/Dialog';
import { FACTS, Fact, FACT_VALUE_MONO } from '../common/Facts';
import type { Span } from '../../ribbon/rangeMath';
import { DEFAULT_CUT, FADE_CHOICES, PAD_CHOICES, type CutOptions } from './cutCommand';
import { nameList, plural, pluralWord } from '../../../../plural';

type Acting = Exclude<RangePlan, { kind: 'refused' }>;

const sec = (n: number): string => `${n.toFixed(1)} s`;

/** The dialog's title: what will happen to how many words. */
export const cutTitle = (n: number, mute: boolean): string =>
  mute
    ? `Mute ${plural(n, 'word', 'words')} and keep ${n === 1 ? 'its' : 'their'} audio?`
    : `Delete ${plural(n, 'word', 'words')} and ${n === 1 ? 'its' : 'their'} audio?`;

/** One boxed remark of the question, in the colour of what it is. */
function Note({ tone, children, ...data }: { tone: 'info' | 'warn'; children: ReactNode } & Record<`data-${string}`, boolean>) {
  return (
    <p className={`m-0 rounded-lg px-3 py-2.5 text-sm ${tone === 'info' ? 'bg-[var(--info-soft)]' : 'bg-[var(--warn-soft)]'}`} {...data}>
      {children}
    </p>
  );
}

/** Where the later audio goes, in the dialog's words. */
function laterText(mode: CutOptions['mode'], len: number, later: { before: number; after: number } | null): string {
  if (mode === 'gap') return `does not move; room tone fills ${sec(len)}`;
  return later
    ? `moves ${sec(len)} earlier in this chapter (${clock(later.before, { full: true })} becomes ${clock(later.after, { full: true })})`
    : `moves ${sec(len)} earlier in this chapter`;
}

const KEEP: Record<Acting['kind'], string> = {
  daw: 'Keep the cut audio on a muted track (Cuts)',
  recorder: 'Keep the cut in the edit list so it can be undone later',
  'backup-then-daw': 'Back up the track around the cut (required)',
};

export interface CutDialogProps {
  doc: ChapterDoc;
  keys: readonly string[];
  /** Words at the edge of the selection with no known place in the audio, which the cut leaves alone. */
  stays?: readonly DocItem[];
  cuts: readonly CutSpan[];
  mute: boolean;
  plan: Acting;
  chapterName: string;
  locator: RangeLocator;
  /** The exact range drawn on the waveform, when the words came from it: an edge inside a word is shown as a preview, since the DAW cuts whole words. */
  span?: Span;
  /** Moves one end (seconds now) to a zero crossing through the alignment port. */
  snap: (at: number) => Promise<SnappedEnd>;
  onCancel: () => void;
  onConfirm: (summary: SelSummary, options: CutOptions) => void;
}

/**
 * The question asked before words are cut or muted (the mock's `CutDialog`). Nothing changes until the narrator says yes: it shows the words,
 * the audio before and after, the time range with its snapped ends, where the words sit, where the later audio goes, the choices and what the
 * DAW does and how it is undone. Cancel has the focus.
 */
export function CutDialog({ doc, keys, stays = [], cuts, mute, plan, chapterName, locator, span, snap, onCancel, onConfirm }: CutDialogProps) {
  const [mode, setMode] = useState<CutOptions['mode']>(mute ? 'gap' : DEFAULT_CUT.mode);
  const [fade, setFade] = useState<number>(DEFAULT_CUT.fadeMs);
  const [pad, setPad] = useState<number>(0);
  const [snappedFor, setSnapped] = useState<{ asked: SelSummary; ends: Map<number, SnappedEnd> } | null>(null);
  const asked = useMemo(() => summarize(doc, [...keys], cuts, (t) => t, pad), [doc, keys, cuts, pad]);
  // Ends snapped for an earlier pad do not count: Delete waits for the new ones.
  const snapped = snappedFor?.asked === asked ? snappedFor.ends : null;
  useEffect(() => {
    let live = true;
    const ends = [...new Set(asked.ranges.flatMap((r) => [r.start, r.end]))];
    void Promise.all(ends.map(async (t) => [t, await snap(t)] as const)).then((pairs) => live && setSnapped({ asked, ends: new Map(pairs) }));
    return () => {
      live = false;
    };
  }, [asked, snap]);
  const sum = useMemo(() => (snapped ? summarize(doc, [...keys], cuts, (t) => snapped.get(t)?.time ?? t, pad) : asked), [doc, keys, cuts, snapped, asked, pad]);
  const r = sum.ranges[0];
  const first = asked.ranges[0];
  const ends = snapped && first ? snapText(snapped.get(first.start) ?? { time: 0, moved: 0 }, snapped.get(first.end) ?? { time: 0, moved: 0 }) : '';
  const n = sum.audible.length;
  const later = r && mode === 'close' ? laterAudio(doc, sum.ranges[sum.ranges.length - 1]) : null;
  // The check kept only where each run of added words starts and ends, so a place inside a run is an estimate.
  const partOfRun = sum.audible.some(
    (i) => i.kind === 'x' && doc.items.some((o) => o.kind === 'x' && o.pid === i.pid && o.run === i.run && !keys.includes(o.key)),
  );
  const lowN = sum.audible.filter(isLow).length;
  const lowWords = sum.audible.filter(isLow).map((i) => `“${i.text}”`);
  const option = (ms: number) => ({ value: String(ms), label: ms ? `${ms} ms` : 'None' });
  return (
    <div className="@container flex flex-col gap-3" data-cut-dialog>
      <dl className={FACTS}>
        <Fact label={sum.allExtra ? 'Not in the script' : 'Words'}>
          <span className="inline-block max-w-full rounded bg-[var(--info-soft)] px-2 py-0.5 font-serif text-lg" data-cut-words>
            {sum.words}
          </span>
        </Fact>
      </dl>
      {r ? <Strips items={doc.items.filter((i) => i.pid === r.pid)} start={r.start} end={r.end} keys={r.keys} closeGap={mode === 'close'} /> : null}
      <dl className={FACTS}>
        <Fact label="Cut range" className={FACT_VALUE_MONO} data-cut-range>
          {r ? `${clock(sum.start, { full: true })} to ${clock(sum.end, { full: true })} · ${sec(sum.len)}` : '—'}
        </Fact>
        <SubWordRow span={span} items={sum.audible} attr="data-cut-subword" />
        {ends ? (
          <Fact label="Ends" data-cut-snap>
            {ends}
          </Fact>
        ) : null}
        <Fact label="In" data-cut-in>
          {chapterName}
          {r ? ` · ${r.takeId ? `take ${r.takeId} · ` : ''}${locator.place(r)}` : ''}
          {sum.ranges.length > 1 ? ` · spans ${plural(sum.ranges.length, 'item')}` : ''}
        </Fact>
        <Fact label="Later audio" data-cut-later>
          {laterText(mode, sum.len, later)}
        </Fact>
      </dl>
      {stays.length ? (
        <Note tone="info" data-cut-stays>
          {nameList(
            stays.map((i) => `“${i.text}”`),
            'word',
          )}{' '}
          cannot be cut (no known place in the audio, or part of the chapter title), so {pluralWord(stays.length, 'its', 'their')} audio is kept.
        </Note>
      ) : null}
      {partOfRun ? (
        <Note tone="warn" data-cut-estimate>
          You selected only some of these words that are not in the script, so where the cut starts or ends is an estimate. Listen to the join afterwards, or
          select all of them.
        </Note>
      ) : null}
      {lowN ? (
        <Note tone="warn" data-cut-low>
          Includes {plural(lowN, 'low-confidence word', 'low-confidence words')}: {lowWords.join(', ')}.
        </Note>
      ) : null}
      <div className="flex flex-col gap-2 border-t border-[var(--border)] pt-3">
        {mute ? null : (
          <RadioGroup
            label="What happens to the gap"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'close', label: 'Close the gap (later audio on this track moves up)' },
              { value: 'gap', label: `Leave ${sec(sum.len)} of room tone (timing does not move)` },
            ]}
          />
        )}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <SectionLabel>Crossfade</SectionLabel>
          <Select label="Crossfade at the join" className="w-28" value={String(fade)} onChange={(v) => setFade(Number(v))} options={FADE_CHOICES.map(option)} />
          <SectionLabel>Keep audio at each edge</SectionLabel>
          <Select
            label="Keep audio at each edge of the cut"
            className="w-28"
            value={String(pad)}
            onChange={(v) => setPad(Number(v))}
            options={PAD_CHOICES.map(option)}
          />
        </div>
        <Checkbox checked disabled onChange={() => {}}>
          {KEEP[plan.kind]}
        </Checkbox>
      </div>
      <Note tone="info" data-cut-plan>
        {cutPlanText(plan, mute)}
      </Note>
      <DialogActions>
        <Button type="button" variant="secondary" autoFocus onClick={onCancel}>
          Cancel
        </Button>
        <Button
          type="button"
          variant="primary"
          disabled={!snapped || !r}
          onClick={() => onConfirm(sum, { mode: mute ? 'gap' : mode, fadeMs: fade, padMs: pad })}
        >
          {mute ? `Mute ${plural(n, 'word', 'words')}` : `Delete ${plural(n, 'word', 'words')} and audio`}
        </Button>
      </DialogActions>
    </div>
  );
}
