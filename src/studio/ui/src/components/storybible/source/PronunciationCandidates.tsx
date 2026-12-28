import { useCallback, useEffect, useRef, useState } from 'react';
import { apiErrorMessage } from '../../../api/errorMessage';
import { USER_DICTIONARY_SOURCE, type PronunciationCandidateRow, type PronunciationCandidates as Answer } from '../../../api/contracts/pronunciationSources';
import { hearNameAction } from '../../../icons.catalog';
import { overlay } from '../../../overlay/overlayService';
import { usePort } from '../../../ports/usePort';
import { useErrorToast } from '../../../hooks/useErrorToast';
import { subscribeUserDictionaryChanged } from '../../../studio/commands/userDictionary';
import { Button } from '../../primitives/Button';
import { IconButton } from '../../primitives/IconButton';
import { StatusBadge } from '../../primitives/StatusBadge';
import { previewKey, usePreviewAudio } from '../usePreviewAudio';
import { useRowRemoval } from '../../../hooks/useRowRemoval';

/** Said when the preview voice is not installed: its install prompt lives on a Story Bible entry. */
const NEEDS_VOICE = 'The preview voice is not installed yet. Open a name in the Story Bible and press play to install it.';

/** The read's state and answer; `retry` asks every source again (the Check again of a failed read). */
export type CandidatesView = { status: 'idle' | 'loading' | 'ready' | 'error'; answer: Answer; retry: () => Promise<void> };

const NONE: Answer = { candidates: [], misses: [] };

/**
 * What every local dictionary and the narrator's own dictionary say for one word (#2595), read when `enabled` (each source is a sidecar
 * run, so a closed list asks nothing) and again after the narrator's dictionary changes. A failed read is an error toast with
 * Retry, and `retry` reads again.
 */
export function usePronunciationCandidates(word: string, enabled = true): CandidatesView {
  const port = usePort('pronunciationSources');
  const [view, setView] = useState<Omit<CandidatesView, 'retry'>>({ status: 'idle', answer: NONE });
  const [failure, setFailure] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  // A Check again of a failed read: the view stays failed until it answers, so what was pressed stays on the page with the keyboard.
  const waiting = useRef<() => void>(undefined);
  useEffect(() => subscribeUserDictionaryChanged(() => setNonce((n) => n + 1)), []);
  useEffect(() => {
    if (!enabled || !word.trim()) return;
    let live = true;
    setView((prior) => ({ status: waiting.current ? prior.status : 'loading', answer: prior.answer }));
    const answered = (failed: boolean) => {
      const done = waiting.current;
      waiting.current = undefined;
      if (!done) return;
      // A Retry that fails in the same words changes nothing, so it is said again.
      if (failed) sayAgain.current?.();
      done();
    };
    port.pronunciationCandidates(word).then(
      (answer) => {
        if (!live) return;
        setFailure(null);
        setView({ status: 'ready', answer });
        answered(false);
      },
      (error: unknown) => {
        if (!live) return;
        setFailure(apiErrorMessage(error));
        setView({ status: 'error', answer: NONE });
        answered(true);
      },
    );
    return () => {
      live = false;
    };
  }, [port, word, enabled, nonce]);
  const retry = useCallback(
    () =>
      new Promise<void>((resolve) => {
        waiting.current = resolve;
        setNonce((n) => n + 1);
      }),
    [],
  );
  // Reading changes nothing, so the failure's toast offers Retry (#2919); it goes once a read answers.
  const sayAgain = useRef<() => void>(undefined);
  sayAgain.current = useErrorToast(failure && `The dictionaries could not be read: ${failure}`, () => void retry());
  return { ...view, retry };
}

/** Said in place of the list when the read failed (the toast said why): Check again reads every source again. */
export function CandidatesCheckAgain({ view }: { view: CandidatesView }) {
  return (
    <Button variant="secondary" size="sm" onClick={() => void view.retry()}>
      Check again
    </Button>
  );
}

/**
 * The dictionaries' candidates for one word, each with the source it came from (#2595): Hear plays the candidate before it is chosen, and
 * Use (when given) makes it the name's pronunciation. The one in use says so. The Story Bible's names row and Script's Words card both
 * draw this list, so a word reads the same on both pages.
 */
export function PronunciationCandidateList({
  word,
  candidates,
  onUse,
  onRemove,
  inUse,
  disabled = false,
}: {
  word: string;
  candidates: readonly PronunciationCandidateRow[];
  onUse?: (candidate: PronunciationCandidateRow) => void;
  /** Removes one of the narrator's own records (My dictionary), so a value they saved can be corrected. */
  onRemove?: (candidate: PronunciationCandidateRow) => void;
  /** The value the name has now and its source, so that one row says In use instead of offering Use. */
  inUse?: { say: string; source: string };
  disabled?: boolean;
}) {
  // With no record left to remove, the first control left in the list (#4468).
  const removal = useRowRemoval<HTMLUListElement>(undefined, 'true', (list) => list.querySelector('button'));
  const port = usePort('pronunciationSources');
  const preview = usePreviewAudio({
    resetKey: word,
    requestPreview: (index) => port.pronunciationPreview(word, candidates[index ?? 0]?.say ?? ''),
    onAssetRequired: () => overlay.toast(NEEDS_VOICE),
    notify: (text, tone) => overlay.toast(text, tone ? { tone } : undefined),
  });
  // A word has a few candidates, so the list scrolls only for a word with many of the narrator's records: it takes room for the bar only
  // then (gutter auto, not the stable gutter of styles.css), and its Use buttons end where the names row's controls end (alignment A4).
  return (
    <ul
      ref={removal.ref}
      aria-label={`Dictionary candidates for ${word}`}
      className="m-0 max-h-64 [scrollbar-gutter:auto] list-none space-y-1.5 overflow-y-auto p-0"
    >
      {candidates.map((candidate, index) => {
        const key = previewKey(index);
        const playing = preview.playingPreview === key;
        const used = inUse !== undefined && candidate.say === inUse.say && candidate.sourceId === inUse.source;
        return (
          <li key={`${candidate.sourceId}:${candidate.say}`} data-source={candidate.sourceId}>
            {/* The source on its own line and the value beside its controls: in the Script rail and at 390 px a value keeps the width
                and wraps whole, and the controls stay on its line (walkthrough #2595). */}
            <div className="text-xs text-[var(--text-muted)]">{candidate.label}</div>
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 font-['IBM_Plex_Mono',ui-monospace,monospace] [overflow-wrap:anywhere]">{candidate.say}</span>
              <span className="flex flex-none items-center gap-2">
                <IconButton
                  action={hearNameAction(playing)}
                  label={`${playing ? 'Stop' : 'Hear'} ${candidate.label}: ${candidate.say}`}
                  aria-pressed={playing}
                  pending={preview.loadingPreview === key}
                  onClick={() => void preview.playPreview(index)}
                />
                {onRemove && candidate.sourceId === USER_DICTIONARY_SOURCE && (
                  <IconButton
                    action="remove"
                    label={`Remove ${candidate.say} from my dictionary`}
                    disabled={disabled}
                    data-row-remove
                    onClick={(event) => removal.remove(event, () => onRemove(candidate))}
                  />
                )}
                {used ? (
                  <StatusBadge tone="success" label="In use" />
                ) : (
                  onUse && (
                    <IconButton
                      action="usePronunciation"
                      label={`Use ${candidate.label}: ${candidate.say}`}
                      disabled={disabled}
                      onClick={() => onUse(candidate)}
                    />
                  )
                )}
              </span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
