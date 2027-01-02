import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PassageMark } from '../../../api/contracts/passageMap';
import type { PassageTake, WorkspaceAlignmentResult } from '../../../api/contracts/workspace';
import { mapPassages } from '../../../api/passageMapSpans';
import { apiErrorMessage } from '../../../api/errorMessage';
import { useErrorToast } from '../../../hooks/useErrorToast';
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
  /** Says again why the takes were not read, with its Retry. */
  sayUnread: () => void;
  /** Takes the failure's toast down until the read that is out answers. */
  hushUnread: () => void;
  /** Asks for the evidence of a line's takes (when they are opened). */
  measure: (id: string) => void;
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
  const answered = useRef<() => void>(() => {});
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
        answered.current();
      });
    return () => {
      live = false;
    };
  }, [workspace, passageMap, chapterId, ranges, ws, version]);
  const sayUnread = useErrorToast(takesError && `The takes could not be read: ${takesError}`, () => setVersion((v) => v + 1), { held: hushed });
  // A hushed failure that is still one comes back once, in the same words or new ones.
  answered.current = () => {
    if (!hushed) return;
    setHushed(false);
    sayUnread();
  };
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

  const measure = useCallback(
    (id: string) => {
      const line = lines.byId.get(id);
      if (!line || evidence[id]) return;
      setMeasureError(null);
      void takesPort.evidence(chapterId, line.firstToken, line.lastToken).then(
        (answer) => setEvidence((e) => ({ ...e, [id]: Object.fromEntries(answer.takes.map((t) => [t.id, t])) })),
        (e: unknown) => setMeasureError({ id, why: apiErrorMessage(e) }),
      );
    },
    [lines, evidence, takesPort, chapterId],
  );

  useErrorToast(measureError && `The takes could not be measured: ${measureError.why}`, () => measureError && measure(measureError.id));

  const byId = useMemo(() => {
    const out = new Map<string, LinePassage>();
    for (const [id, line] of lines.byId) {
      const ev = evidence[id];
      out.set(id, ev ? { ...line, takes: line.takes.map((t) => (ev[t.id] ? { ...t, evidence: ev[t.id] } : t)) } : line);
    }
    return out;
  }, [lines, evidence]);

  const reread = useCallback(() => setVersion((v) => v + 1), []);

  return { byId, passageIds: lines.passageIds, takesOf, reread, sayUnread, hushUnread, measure };
}
