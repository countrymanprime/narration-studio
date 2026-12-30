import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { FindingsSummary } from '../../api/contracts/findings';
import type { ManuscriptChapter, MeasureFileResult, MeasureJob } from '../../types';
import { usePort } from '../../ports/usePort';
import { useOptionalStoreHandle, useStoreGeneration } from '../../studio/StudioProvider';
import { useReadChapters } from '../../studio/useChapters';
import { chapterIdOfPrepId } from '../credits/creditsEntries';
import { fileOf } from '../master/chapterFile';
import { fileVerdict } from '../master/fileVerdict';
import { useReadsMessage, useToldRead } from '../storybible/useToldRead';
import type { NextUpInputs } from './pipeline/nextUpRanking';
import { failingChapter } from './pipeline/nextUpSources';
import type { PipelineSources } from './pipeline/pipelineRows';

type Proof = NonNullable<PipelineSources['proof']>;
type Master = NonNullable<PipelineSources['master']>;
type Prep = NonNullable<PipelineSources['prep']>;

/** The notes of the latest run per chapter, all and cleared, as the host's summary counts them; a chapter with none has no entry. */
function proofByChapter(chapters: FindingsSummary['chapters']): Proof {
  return Object.fromEntries(chapters.filter((chapter) => chapter.total > 0).map(({ id, cleared, total }) => [id, { cleared, total }]));
}

/**
 * The delivery review per chapter, from the host's per-file judgement (the one rule Delivery and Master & QC pair a file with its chapter by).
 * The credits files are paired the same way: the chapter list holds the credits. A chapter with no measured file has no entry; a file with no verdict is not mastered and not checked. Several failing checks read as `FAIL`,
 * not one check's name (the mock's QC cell).
 */
export function masterByChapter(chapters: readonly Pick<ManuscriptChapter, 'id' | 'title' | 'index'>[], files: readonly MeasureFileResult[]): Master {
  const byChapter: Record<string, { mastered: boolean; qc: string | null }> = {};
  for (const chapter of chapters) {
    const file = fileOf(chapter, files, chapters);
    if (!file) continue;
    const verdict = fileVerdict(file);
    byChapter[chapter.id] = { mastered: verdict !== 'none', qc: verdict === 'pass' ? 'PASS' : verdict === 'fail' ? 'FAIL' : null };
  }
  return byChapter;
}

/**
 * The Proof and Master cells' sources for the pipeline, read through the ports the Proof and Master & QC pages use. A source that has no reading for a
 * chapter stays absent so its cell reads "Not measured yet"; one that could not be read is in `unread`, is said, and `again` reads it (and only it) again. It reads again when
 * `refreshKey` changes, and the chapter list is read with the measurement under that key (from the store's shared list, which is not read again while it is held), so Master and Next up
 * pair a list and a measurement read for the same book. Prep is the Script page's prep record. `failing` is Next up's first chapter that fails the delivery check, from the same measured files.
 */
const noSubscribe = () => () => undefined;

/** How long a project switch waits for the new project's refresh key before it reads for the same key. */
const SWITCH_WAIT_MS = 400;

export function usePipelineSources(
  active: boolean,
  refreshKey: string,
): Pick<PipelineSources, 'proof' | 'master' | 'prep'> & {
  failing: NextUpInputs['failing'];
  unread: NonNullable<PipelineSources['unread']>;
  /** The sources asked for and not answered yet: their cells say "Reading…", not "Not measured yet". */
  reading: Readonly<Record<'proof' | 'prep' | 'master', boolean>>;
  /** The Retry of what is unread, undefined while nothing is: busy while every one of those reads is out. */
  again?: { busy: boolean; run: () => void };
} {
  const findings = usePort('findings');
  const measure = usePort('measure');
  const scriptPrep = usePort('scriptPrep');
  // The cells only show the list: a held one stays when its re-read fails (not `settled`).
  const readChapters = useReadChapters(undefined, false);
  const store = useOptionalStoreHandle();
  // Each reset of the store is a project switch: what was read before it is the old project's, whatever the refresh key says.
  const generation = useStoreGeneration(store);
  const held = useSyncExternalStore(
    store ? store.subscribe : noSubscribe,
    () => store?.getState().slots.chapters,
    () => undefined,
  );
  const [proofRead, setProofRead] = useState<{ value: Proof | undefined; generation: number }>();
  const [prepRead, setPrepRead] = useState<{ value: Prep | undefined; generation: number }>();
  // The list and the measurement answer together under one tag, and only that pair is shown. The list then follows the store's slot, as Master & QC's does.
  const [pair, setPair] = useState<{ tag: string; chapters: readonly ManuscriptChapter[] | undefined; job: MeasureJob }>();
  const asked = useRef<{ generation: number; key: string }>(undefined);
  const tag = `${generation}:${refreshKey}`;
  // The list's read for this tag. A Retry of the measurement pairs with it and does not read it again: a list that cannot be read is the page's own error.
  const list = useRef<Promise<readonly ManuscriptChapter[] | undefined>>(undefined);
  const { read: readProof, again: proofAgain } = useToldRead({
    what: 'The proof notes',
    of: tag,
    ask: () => findings.findingsSummary(),
    show: (summary) => setProofRead({ value: proofByChapter(summary.chapters), generation }),
  });
  const { read: readPrep, again: prepAgain } = useToldRead({
    what: 'The chapters’ prep',
    of: tag,
    ask: () => scriptPrep.scriptPrepList(),
    show: (record) =>
      setPrepRead({ value: Object.fromEntries(record.chapters.map((chapter) => [chapterIdOfPrepId(chapter.chapterId), chapter.state])), generation }),
  });
  const { read: readMeasured, again: measuredAgain } = useToldRead({
    what: 'The delivery check',
    of: tag,
    ask: () => Promise.all([list.current, measure.measureState()]),
    show: ([chapters, job]) => setPair({ tag, chapters, job }),
  });

  useEffect(() => {
    if (!active) return;
    const read = () => {
      void readProof();
      void readPrep();
      // A held list is served on a first ask and in a new project (the store was emptied: it reads); a new refresh key in the same project reads it now: nothing announces what
      // the key stands for. The chapter tools beside it (`useChapterTools`) serve the list and wait for this read, so a key is one read of the list.
      const previous = asked.current;
      asked.current = { generation, key: refreshKey };
      const fresh = previous !== undefined && previous.generation === generation && previous.key !== refreshKey;
      list.current = readChapters(fresh).catch(() => undefined);
      void readMeasured();
    };
    // A project switch resets the store, and the new project's key follows from the bootstrap a moment later, which reads everything for that key. Reading
    // at the reset too would read it all twice: it waits for the key, and reads on its own only when none comes (a copy of the project has the same key).
    const switched = asked.current !== undefined && asked.current.generation !== generation && asked.current.key === refreshKey;
    const timer = setTimeout(read, switched ? SWITCH_WAIT_MS : 0);
    return () => clearTimeout(timer);
  }, [active, refreshKey, generation, readProof, readPrep, readMeasured, readChapters]);

  const reads = [prepAgain, proofAgain, measuredAgain];
  const readAgain = useReadsMessage(reads, 'the chapter pipeline');
  // An earlier reading goes for good with the read that failed after it: it must not come back while a later key is being read.
  useEffect(() => {
    if (proofAgain.unread) setProofRead(undefined);
  }, [proofAgain.unread]);
  useEffect(() => {
    if (prepAgain.unread) setPrepRead(undefined);
  }, [prepAgain.unread]);
  const missing = reads.filter((read) => read.unread);
  const proof = proofRead?.generation === generation ? proofRead.value : undefined;
  const prep = prepRead?.generation === generation ? prepRead.value : undefined;
  const current = pair?.tag === tag ? pair : undefined;
  // Once the pair is the current one the list follows the store's slot: a refresh of it (a rename, a recovery after a failed read) re-pairs the cells.
  const chapters = store ? (current ? held : undefined) : current?.chapters;
  const job = current?.job;
  const master = useMemo<Master | undefined>(() => (chapters && job?.files.length ? masterByChapter(chapters, job.files) : undefined), [chapters, job]);
  const failing = useMemo<NextUpInputs['failing']>(() => (chapters && job ? failingChapter(chapters, job.files, job.profile ?? null) : null), [chapters, job]);

  return {
    proof,
    master,
    prep,
    failing,
    unread: { proof: proofAgain.unread, master: measuredAgain.unread, prep: prepAgain.unread },
    reading: {
      proof: proof === undefined && !proofAgain.unread,
      prep: prep === undefined && !prepAgain.unread,
      master: !(job && (chapters || !store)) && !measuredAgain.unread,
    },
    again: missing.length > 0 ? { busy: missing.every((read) => read.busy), run: () => void readAgain() } : undefined,
  };
}
