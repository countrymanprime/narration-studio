import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { DictionaryEntry } from '../../../../../api/contracts/dictionary';
import { apiErrorMessage } from '../../../../../api/errorMessage';
import { useErrorToast } from '../../../../../hooks/useErrorToast';
import { UnreadLine } from '../../../../layout/UnreadLine';
import { Button } from '../../../../primitives/Button';
import { InsetCard } from '../../../../primitives/InsetCard';
import { useDictionary } from '../../data/useScriptData';
import { DEFINITION_SOURCES, ONLINE_SOURCE_ID, type DefinitionSource, type DictionaryGate, type WordsHost } from './wordsHost';

type Answer =
  | { kind: 'loading' }
  | { kind: 'gate'; gate: DictionaryGate }
  | { kind: 'entries'; entries: DictionaryEntry[]; attribution: string }
  | { kind: 'online'; label: string; notation: string; rows: { headword: string; spelling: string }[]; suggestions: string[] }
  | { kind: 'failed'; message: string };

const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Reads the one word's definition from the chosen source. The web page reads nothing; the online service is asked for this word alone. */
function useAnswer(word: string, source: DefinitionSource, host: Pick<WordsHost, 'onlineDefinition'>): { answer: Answer | null; again: () => Promise<void> } {
  const lookup = useDictionary();
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [round, setRound] = useState(0);
  const { onlineDefinition } = host;
  // Whoever asked again, told when that read has answered.
  const waiting = useRef<() => void>(undefined);
  useEffect(() => {
    if (source === 'web') {
      setAnswer(null);
      return;
    }
    let live = true;
    setAnswer({ kind: 'loading' });
    const put = (next: Answer) => {
      if (!live) return;
      setAnswer(next);
      waiting.current?.();
    };
    if (source === 'local') {
      void lookup(word).then((result) => {
        if (!result.ok) return put({ kind: 'failed', message: result.message });
        const found = result.value;
        put(found.status === 'ok' ? { kind: 'entries', entries: found.entries, attribution: found.dictionary.attribution } : { kind: 'gate', gate: found });
      });
    } else {
      onlineDefinition(word).then(
        (found) => put({ kind: 'online', label: found.label, notation: found.notation, rows: found.pronunciations, suggestions: found.suggestions }),
        (reason: unknown) => put({ kind: 'failed', message: apiErrorMessage(reason) }),
      );
    }
    return () => {
      live = false;
    };
  }, [word, source, lookup, onlineDefinition, round]);
  const again = useCallback(
    () =>
      new Promise<void>((resolve) => {
        waiting.current = resolve;
        setRound((n) => n + 1);
      }),
    [],
  );
  return { answer, again };
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <InsetCard fill className="text-sm" role="status">
      {children}
    </InsetCard>
  );
}

/**
 * Definitions open the web page by default (nothing inline). A local dictionary or the online service shows the definition here: the local
 * dictionary's senses as text, the online service's pronunciations each with "Use", which fills the input and saves with that service's source id.
 */
export function DefinitionBlock({
  word,
  source,
  host,
  onUse,
}: {
  word: string;
  source: DefinitionSource;
  host: Pick<WordsHost, 'onlineDefinition' | 'installPrompt'>;
  /** Absent where a word is looked up with nothing to save (the Story Bible's no-entry card): the rows then have no "Use". */
  onUse?: (say: string, sourceId: string) => void;
}) {
  const { answer, again } = useAnswer(word, source, host);
  const label = DEFINITION_SOURCES[source];
  // A report only: Retry is on the card. The app does not look a word up again by itself, since the narrator asks for each lookup.
  useErrorToast(source !== 'web' && answer?.kind === 'failed' ? `${label} cannot be reached. The web links below still work. ${answer.message}` : '');
  // One box in every state, so the Retry that brings the answer in can hand the keyboard to it.
  const box = useRef<HTMLDivElement>(null);
  if (source === 'web' || !answer) return null;
  const inBox = (child: ReactNode) => (
    <div ref={box} tabIndex={-1}>
      {child}
    </div>
  );
  // One line for looking up and for a failed look-up, so the failure moves nothing below it.
  if (answer.kind === 'loading' || answer.kind === 'failed')
    return inBox(
      <UnreadLine
        failed={answer.kind === 'failed'}
        reading={`${label}: looking up “${word}”…`}
        unread={`${label} cannot be reached.`}
        retry={again}
        otherwise={() => box.current}
      />,
    );
  if (answer.kind === 'gate') {
    return inBox(
      <Notice>
        <b>{label}</b> is not installed.
        {host.installPrompt?.(answer.gate, again)}
      </Notice>,
    );
  }
  if (answer.kind === 'entries') {
    if (answer.entries.length === 0)
      return inBox(
        <div className="text-sm text-[var(--text-muted)]">
          {label}: no entry for “{word}”.
        </div>,
      );
    return inBox(
      <InsetCard fill className="space-y-2 text-sm">
        <div className="text-[var(--text-muted)]">{label}</div>
        {answer.entries.map((entry) => (
          <div key={`${entry.headword}/${entry.partOfSpeech}`}>
            <i>{entry.partOfSpeech}</i> · {entry.senses[0]?.definition}
          </div>
        ))}
        <div className="text-xs text-[var(--text-muted)]">{answer.attribution}</div>
      </InsetCard>,
    );
  }
  if (answer.rows.length === 0) {
    const hint = answer.suggestions.length > 0 ? ` It suggests: ${answer.suggestions.join(', ')}.` : '';
    return inBox(<div className="text-sm text-[var(--text-muted)]">{`${label}: no entry for “${word}”.${hint}`}</div>);
  }
  return inBox(
    <InsetCard fill className="space-y-2 text-sm">
      <div className="text-[var(--text-muted)]">
        {label} · {answer.notation}
      </div>
      {answer.rows.map((row) => (
        <div key={`${row.headword}:${row.spelling}`} className="flex flex-wrap items-center gap-2">
          <span className="font-['IBM_Plex_Mono',ui-monospace,monospace]">{row.spelling}</span>
          <span className="text-[var(--text-muted)]">{capitalized(row.headword)}</span>
          {onUse && (
            <Button variant="secondary" size="sm" aria-label="Use" onClick={() => onUse(row.spelling, ONLINE_SOURCE_ID)}>
              Use
            </Button>
          )}
        </div>
      ))}
    </InsetCard>,
  );
}
