import { useEffect, useState } from 'react';
import { apiErrorMessage } from '../../../api/errorMessage';
import { askFocus } from '../../../hooks/focusIsLost';
import { usePendingAction } from '../../../hooks/usePendingAction';
import type { Finding, FindingReviewStatus, FindingFix, NarrationApi } from '../../../types';
import { useUnsavedDrafts } from '../../../studio/drafts/unsavedDrafts';
import { addressPath } from '../../../navigation/address';
import { evidenceChange, type EvidenceChange } from './evidenceChange';

/** What the narrator is told when a decision or a step is refused because the evidence moved under them. */
export const STALE_DECISION_SENTENCE = 'The evidence for this note changed since you looked at it. Read what changed, then decide.';

/** The two host reads the inspector needs; the Proof port will give the same pair. */
export type InspectorApi = Pick<NarrationApi, 'findingsGet' | 'findingsReview'>;

/** Whether a decision or step went ahead; a refusal carries the sentence to show. */
export type InspectorOutcome = { ok: true } | { ok: false; message: string };

interface Tracked {
  /** The last finding the caller passed: a new one is a re-check or another note. Never set from a fetch. */
  prop: Finding;
  shown: Finding;
  latest: Finding;
  note: string;
}

const versionOf = (finding: Finding) => finding.evidence_version ?? '';
const fresh = (finding: Finding, typed: string | undefined): Tracked => ({
  prop: finding,
  shown: finding,
  latest: finding,
  note: typed ?? finding.review.note ?? '',
});
const noteKey = (id: string) => `proof-note:${id}`;
/** A note typed and not saved, with the saved note it was typed over: once that moves, the typed one is no longer the narrator's latest word. */
type TypedNote = { note: string; over: string };

/**
 * Puts the keyboard at the end of the finding's note box, once it is drawn (Keep editing on the leave question, #4810): the next words go into the note,
 * not to the page's keys, which would decide the finding. The box may be a page or a chapter away, and the closing question hands focus back to the
 * page, so it is given again for two seconds, until the narrator presses or types anything (`askFocus`).
 */
function focusNote(id: string): void {
  const ask = askFocus();
  const box = () =>
    [...document.querySelectorAll<HTMLElement>('[data-decision-note]')].find((one) => one.dataset.decisionNote === id)?.querySelector('textarea');
  const give = (tries: number) =>
    setTimeout(() => {
      const already = document.activeElement === box();
      if (!document.querySelector('[role="alertdialog"]')) {
        const given = ask.give(box, { also: () => true }) as HTMLTextAreaElement | null;
        if (given && !already) given.setSelectionRange(given.value.length, given.value.length);
        // The page is still being laid out for the first second (another chapter's notes are read), which can carry the box out of view again.
        if (given && tries > 20) given.scrollIntoView?.({ block: 'nearest' });
      }
      if (tries > 0) give(tries - 1);
      else ask.cancel();
    }, 50);
  give(40);
}

/**
 * The finding the narrator was shown, kept beside the latest one the host gave. A decision goes out with the shown evidence version
 * and is refused here, before the host is asked, while the latest evidence differs from the shown one. A re-check with the same
 * version replaces the finding silently; one that moves it raises `change` until `useNewEvidence`. The decision note lives here, so it
 * outlives a re-checked finding and goes out with the decision made on the new evidence; a note saved differently on the host replaces it.
 */
export function useShownEvidence({
  api,
  finding,
  order,
  onSelect,
  onChanged,
}: {
  api: InspectorApi;
  finding: Finding;
  /** Ids of the notes in the order the narrator steps through them. */
  order: readonly string[];
  onSelect: (id: string) => void;
  /** The finding as the host now holds it; `decided` is true when a decision was saved. */
  onChanged: (finding: Finding, decided: boolean) => void;
}) {
  // A note typed and not saved is kept with the app's other kept text (#4810): it outlives the page, and a close, a reload or a project switch asks first.
  const drafts = useUnsavedDrafts();
  const keptFor = (id: string) => drafts.kept(drafts.keyFor(noteKey(id)))?.text as TypedNote | undefined;
  const typedFor = ({ id, review }: Finding) => {
    const kept = keptFor(id);
    return kept && kept.over === (review.note ?? '') ? kept.note : undefined;
  };
  const [state, setState] = useState<Tracked>(() => fresh(finding, typedFor(finding)));
  const action = usePendingAction();

  // The finding prop moved: another note is a fresh start, a re-check of this one keeps what was shown and the typed note.
  let current = state;
  if (state.prop !== finding) {
    current =
      state.prop.id !== finding.id
        ? fresh(finding, typedFor(finding))
        : {
            ...state,
            prop: finding,
            latest: finding,
            shown: versionOf(state.shown) === versionOf(finding) ? finding : state.shown,
            // A re-check keeps what the narrator typed; a saved note that moved (an undo put the earlier one back) is what the box shows.
            note: (finding.review.note ?? '') === (state.prop.review.note ?? '') ? state.note : (typedFor(finding) ?? finding.review.note ?? ''),
          };
    setState(current);
  }

  // A saved note that moved (an undo, here or while this note was not shown) has taken the box, so what was typed over the earlier one is dropped.
  const { id: shownId } = current.latest;
  const savedNote = current.latest.review.note ?? '';
  const over = keptFor(shownId)?.over;
  useEffect(() => {
    if (over !== undefined && over !== savedNote) drafts.forget(drafts.keyFor(noteKey(shownId)));
  }, [shownId, savedNote, over, drafts]);

  const change: EvidenceChange | null = evidenceChange(current.shown, current.latest);
  const at = order.indexOf(current.latest.id);
  const refused: InspectorOutcome = { ok: false, message: STALE_DECISION_SENTENCE };

  const decide = async (status: FindingReviewStatus, fix?: FindingFix): Promise<InspectorOutcome> => {
    if (change) return refused;
    const outcome = await action.run(status, async (): Promise<InspectorOutcome> => {
      const shownVersion = versionOf(current.shown);
      try {
        const decided = await api.findingsReview({
          id: current.latest.id,
          evidenceVersion: shownVersion,
          status,
          note: current.note.trim(),
          ...(fix ? { fix } : {}),
        });
        // Text typed while this was being saved did not go with it: it stays kept, over the note just saved, so it shows again and a close asks.
        const key = drafts.keyFor(noteKey(decided.id));
        const entry = drafts.kept(key);
        const typed = entry?.text as TypedNote | undefined;
        const over = decided.review.note ?? '';
        if (entry && typed && typed.note.trim() !== current.note.trim())
          drafts.keep(key, { ...entry, text: { note: typed.note, over } satisfies TypedNote }, drafts.savedCount(key));
        else drafts.saved(key);
        setState((s) => ({ ...s, shown: decided, latest: decided }));
        onChanged(decided, true);
        return { ok: true };
      } catch (error) {
        // Whether the evidence moved is checked against the finding itself, so the page never depends on the host's wording.
        const latest = await api.findingsGet(current.latest.id).catch(() => undefined);
        if (latest && versionOf(latest) !== shownVersion) {
          setState((s) => ({ ...s, latest }));
          onChanged(latest, false);
          return refused;
        }
        return { ok: false, message: `Not saved: ${apiErrorMessage(error)}` };
      }
    });
    return outcome ?? { ok: false, message: 'Another action is still running.' };
  };

  const step = (delta: -1 | 1): InspectorOutcome => {
    if (change) return refused;
    const target = order[at + delta];
    if (target !== undefined) onSelect(target);
    return { ok: true };
  };

  return {
    /** The finding the narrator was shown. */
    shown: current.shown,
    change,
    note: current.note,
    setNote: (note: string) => {
      const { id, manuscript, review } = current.latest;
      const key = drafts.keyFor(noteKey(id));
      // Text equal to what is saved, or an empty box over nothing saved, is nothing to keep.
      if (note.trim() === (review.note ?? '').trim()) drafts.forget(key);
      else {
        const open = () => {
          drafts.go(addressPath({ page: 'proof', chapter: manuscript?.chapter_id, finding: id }));
          focusNote(id);
        };
        drafts.keep(key, { kind: 'note', name: '', open, text: { note, over: review.note ?? '' } satisfies TypedNote }, drafts.savedCount(key));
      }
      setState((s) => ({ ...s, note }));
    },
    decide,
    step,
    /** The narrator read what changed and takes the latest evidence as the one to decide on. */
    useNewEvidence: () => setState((s) => ({ ...s, shown: s.latest })),
    canPrev: at > 0,
    canNext: at >= 0 && at < order.length - 1,
    isPending: action.isPending,
    isBusy: action.isBusy,
  };
}
