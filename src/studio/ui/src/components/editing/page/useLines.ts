import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PassageMark } from '../../../api/contracts/passageMap';
import type { PassageTake, WorkspaceAlignmentResult } from '../../../api/contracts/workspace';
import { mapPassages } from '../../../api/passageMapSpans';
import { apiErrorMessage } from '../../../api/errorMessage';
import { useReadAgain } from '../../layout/useReadAgain';
import { usePort } from '../../../ports/usePort';
import type { LinePassage, LineTake } from '../takes/types';

interface ParagraphRange {
  id: string;
  text: string;
  firstToken: number;
  lastToken: number;
  /** Whether the alignment heard any of its words. */
  heard: boolean;
}

/** The first and last alignment tokens of each paragraph, in the order of the chapter. */
function paragraphTokens(ws: WorkspaceAlignmentResult): ParagraphRange[] {
  const out: ParagraphRange[] = [];
  for (const p of ws.paragraphs) {
    const own = ws.tokens.filter((t) => t.p === p.id);
    if (own.length) {
      const indexes = own.map((t) => t.i);
      out.push({ id: p.id, text: p.text, firstToken: Math.min(...indexes), lastToken: Math.max(...indexes), heard: own.some((t) => t.item !== undefined) });
    }
  }
  return out;
}

/**
 * The paragraphs whose takes are asked for: those the alignment heard, and the passages the Booth's passage map recorded
 * (two or more of its takes read them, a roll back included), which need no alignment (TK-1 part 2). Any other paragraph
 * has no takes to set side by side, so it is not asked.
 */
function linesToAsk(ranges: readonly ParagraphRange[], marks: readonly PassageMark[]): ParagraphRange[] {
  const booth = mapPassages(marks, ranges);
  return ranges.filter((r) => r.heard || booth.has(r.id));
}

const takeOf = (c: PassageTake, items: WorkspaceAlignmentResult['items']): LineTake => ({
  id: c.id,
  label: c.label,
  active: c.active,
  usable: c.usable,
  ...(c.reason ? { reason: c.reason } : {}),
  ...(c.useReason ? { useReason: c.useReason } : {}),
  // The host names a retake "after:<the note's id>".
  ...(c.source === 'after_audio' ? { retake: c.id.slice('after:'.length) } : {}),
  sourceFile: c.sourceFile,
  sourceStart: c.sourceStart,
  sourceLength: c.sourceLength,
  // A retake after the last audio does not begin where its item does.
  ...(c.source === 'after_audio' ? (c.at === undefined ? {} : { start: c.at }) : startOf(c, items)),
});

/** Where the item the take sits on begins in the project, when the alignment names that item and its position. */
function startOf(c: PassageTake, items: WorkspaceAlignmentResult['items']): { start?: number } {
  const position = items.find((i) => i.itemGuid === c.itemGuid)?.position;
  return position === undefined ? {} : { start: position };
}

export interface Lines {
  /** The lines with takes, by paragraph id. A line's id is its paragraph's, so the script, the takes and the stack records name one line. */
  byId: ReadonlyMap<string, LinePassage>;
  /** The host's passage id for each line, so a link that names a passage finds its line. */
  passageIds: ReadonlyMap<string, string>;
  /** Whether a line's takes are known: still being read, not read (the read failed), or read (none is then none). */
  takesOf: (id: string | null) => 'reading' | 'unread' | 'read';
  /** Reads the takes again, after an edit moved one. */
  reread: () => void;
  /** Reads takes that were not read again now, and says at once if that fails. */
  sayUnread: () => void;
  /** Takes the failure's message down until the read that is out answers. */
  hushUnread: () => void;
  /** Asks for the evidence of a line's takes (when they are opened). One that is out, or that failed, is not asked for again by this: the app's own retry is. */
  measure: (id: string) => Promise<void>;
}

/**
 * The takes of every line of the chapter, from the workspace's `workspaceTakes` (it reads only and works with the DAW closed), and the evidence of
 * the lines whose takes were opened, from the takes port. A line the workspace offers no takes for has none here. The lines asked for are the
 * paragraphs the alignment heard and the passages the Booth's passage map recorded; the host places a take the map stamped exactly.
 */
export function useLines(chapterId: string, ws: WorkspaceAlignmentResult | null): Lines {
  const workspace = usePort('workspace');
  const takesPort = usePort('takes');
  const passageMap = usePort('passageMap');
  const [read, setLines] = useState<{
    chapterId: string;
    byId: Map<string, LinePassage>;
    passageIds: Map<string, string>;
    /** The lines whose takes the last read did not get, and the read it was; undefined before the first answers. */
    failed: ReadonlySet<string>;
    version?: number;
  }>({ chapterId, byId: new Map(), passageIds: new Map(), failed: new Set() });
  // A read of the same chapter again keeps the lines it has until the new ones are here, so open takes and a running comparison stay (#4110).
  const lines = useMemo(
    () =>
      read.chapterId === chapterId
        ? read
        : { byId: new Map<string, LinePassage>(), passageIds: new Map<string, string>(), failed: new Set<string>(), version: undefined },
    [read, chapterId],
  );
  const [evidence, setEvidence] = useState<Record<string, Record<string, LineTake['evidence']>>>({});
  // Why the takes, or their measurements, were not read: neither is the same as there being none.
  const [takesError, setTakesError] = useState('');
  const [measureError, setMeasureError] = useState<{ id: string; why: string } | null>(null);
  const [version, setVersion] = useState(0);
  const [hushed, setHushed] = useState(false);
  // Reads waiting for an answer: the app's own, and a press.
  const waiting = useRef<(() => void)[]>([]);
  const ranges = useMemo(() => (ws ? paragraphTokens(ws) : []), [ws]);

  useEffect(() => {
    let live = true;
    void passageMap
      .passageMapList(chapterId)
      .then(
        (marks) => marks,
        (): PassageMark[] => [],
      )
      .then((marks) =>
        Promise.all(
          linesToAsk(ranges, marks).map((r) =>
            workspace.workspaceTakes(chapterId, r.firstToken, r.lastToken).then(
              (answer) => ({ r, answer }),
              (e: unknown) => ({ r, failed: apiErrorMessage(e) }),
            ),
          ),
        ),
      )
      .then((all) => {
        if (!live) return;
        const byId = new Map<string, LinePassage>();
        const passageIds = new Map<string, string>();
        for (const one of all) {
          if ('failed' in one || one.answer.candidates.length === 0) continue;
          const { r, answer } = one;
          byId.set(r.id, {
            id: r.id,
            chapterId,
            firstToken: r.firstToken,
            lastToken: r.lastToken,
            script: r.text,
            takes: answer.candidates.map((c) => takeOf(c, ws?.items ?? [])),
          });
          if (answer.passageId) passageIds.set(answer.passageId, r.id);
        }
        setLines({ chapterId, byId, passageIds, failed: new Set(all.flatMap((one) => ('failed' in one ? [one.r.id] : []))), version });
        setEvidence({});
        setTakesError(all.map((one) => ('failed' in one ? one.failed : '')).find(Boolean) ?? '');
        setHushed(false);
        waiting.current.splice(0).forEach((done) => done());
      });
    return () => {
      live = false;
    };
  }, [workspace, passageMap, chapterId, ranges, ws, version]);
  const reread = useCallback(() => setVersion((v) => v + 1), []);
  // A failed read is read again by the app, and said with no button if it keeps failing (#5046).
  const again = useReadAgain(
    Boolean(takesError),
    () =>
      new Promise<void>((done) => {
        waiting.current.push(done);
        reread();
      }),
    { name: !hushed && 'the takes', why: takesError },
  );
  const { press } = again;
  const sayUnread = useCallback(() => void press(), [press]);
  const hushUnread = useCallback(() => setHushed(true), []);
  // A line with takes is read. One without is not known before the first answer, nor while a failed one is asked again.
  const takesOf = useCallback(
    (id: string | null) => {
      if (id !== null && lines.byId.has(id)) return 'read';
      // With no line under the cursor yet, any line not read leaves it unknown.
      const failed = id === null ? lines.failed.size > 0 : lines.failed.has(id);
      if (lines.version === undefined || (failed && lines.version !== version)) return 'reading';
      return failed ? 'unread' : 'read';
    },
    [lines, version],
  );

  // The page asks on every render with the takes open, so a line is asked for once: a failed one would otherwise be asked for without end.
  const measuring = useRef(new Set<string>());
  const readMeasures = useCallback(
    (id: string) => {
      const line = lines.byId.get(id);
      if (!line || evidence[id] || measuring.current.has(id)) return Promise.resolve();
      measuring.current.add(id);
      setMeasureError(null);
      return takesPort
        .evidence(chapterId, line.firstToken, line.lastToken)
        .then(
          (answer) => setEvidence((e) => ({ ...e, [id]: Object.fromEntries(answer.takes.map((t) => [t.id, t])) })),
          (e: unknown) => setMeasureError({ id, why: apiErrorMessage(e) }),
        )
        .finally(() => measuring.current.delete(id));
    },
    [lines, evidence, takesPort, chapterId],
  );
  const measure = useCallback((id: string) => (measureError?.id === id ? Promise.resolve() : readMeasures(id)), [measureError, readMeasures]);

  // A line that has gone, or that has its measurements, has nothing left to fail: the failure would otherwise be said for good.
  if (measureError && (!lines.byId.has(measureError.id) || evidence[measureError.id])) setMeasureError(null);
  // Which line's measurement failed is kept while the app's own read of it is out, which clears the failure.
  const failedLine = useRef('');
  if (measureError) failedLine.current = measureError.id;
  useReadAgain(Boolean(measureError), () => readMeasures(failedLine.current), { name: 'the measurements of the takes', why: measureError?.why });

  const byId = useMemo(() => {
    const out = new Map<string, LinePassage>();
    for (const [id, line] of lines.byId) {
      const ev = evidence[id];
      out.set(id, ev ? { ...line, takes: line.takes.map((t) => (ev[t.id] ? { ...t, evidence: ev[t.id] } : t)) } : line);
    }
    return out;
  }, [lines, evidence]);

  return { byId, passageIds: lines.passageIds, takesOf, reread, sayUnread, hushUnread, measure };
}
