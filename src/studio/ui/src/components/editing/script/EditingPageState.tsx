import { createContext, useContext, useEffect, useMemo, useReducer, useRef, type Dispatch, type ReactNode } from 'react';
import type { ChapterDoc } from '../model';
import { initialPageState, isStale, pageReducer, selectedKeysOf, type PageAction, type PageState } from './scriptState';

interface EditingPage {
  doc: ChapterDoc;
  state: PageState;
  dispatch: Dispatch<PageAction>;
  /** The keys selected, or the cursor's word alone. */
  selected: string[];
}

const Ctx = createContext<EditingPage | null>(null);

/** The same document but for `reading`: its parts are the same objects (the flag is a copy of the document, not a new one), so nothing is serialised. */
const sameBesidesReading = (a: ChapterDoc, b: ChapterDoc): boolean =>
  a.items === b.items && a.paras === b.paras && a.index === b.index && a.aligned === b.aligned && a.counts === b.counts && a.engine === b.engine;

/** Holds the page state for one document, and lets all of it go when a key no longer belongs to the document. */
export function EditingPageProvider({
  doc,
  cursorAt,
  onCursor,
  children,
}: {
  doc: ChapterDoc;
  /** The word the cursor opens on, when the document still has it (where the narrator left this chapter). Asked once, as the chapter is drawn. */
  cursorAt?: () => string | null;
  onCursor?: (key: string) => void;
  children: ReactNode;
}) {
  const [state, dispatch] = useReducer(pageReducer, initialPageState, (initial) => {
    const kept = cursorAt?.();
    return kept && doc.index.has(kept) ? { ...initial, cursor: kept, restored: true } : initial;
  });
  const tell = useRef(onCursor);
  tell.current = onCursor;
  useEffect(() => {
    if (state.cursor) tell.current?.(state.cursor);
  }, [state.cursor]);
  const stale = isStale(doc, state);
  useEffect(() => {
    if (stale) dispatch({ type: 'reset' });
  }, [stale]);
  // A new document means the words may have moved: the range keeps its words, not its exact times. The same document that only stops saying its tracks are being read
  // (`reading`, which comes when the chapter's items arrive) has moved nothing, and a range the narrator drew stays as it is.
  const shown = useRef(doc);
  useEffect(() => {
    const before = shown.current;
    shown.current = doc;
    if (before !== doc && sameBesidesReading(before, doc)) return;
    dispatch({ type: 'dropSpan' });
  }, [doc]);
  const selected = useMemo(() => selectedKeysOf(doc, state), [doc, state]);
  const value = useMemo(() => ({ doc, state, dispatch, selected }), [doc, state, selected]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** The cursor, selection, flag and playhead, and the dispatch that changes them; the selection bar and the key rows read the page through this. */
export function useEditingPage(): EditingPage {
  const v = useContext(Ctx);
  if (!v) throw new Error('useEditingPage needs an <EditingPageProvider>.');
  return v;
}
