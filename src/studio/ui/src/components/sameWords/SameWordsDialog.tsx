import { useId, useRef, useState } from 'react';
import { overlay } from '../../overlay/overlayService';
import { askFocus } from '../../hooks/focusIsLost';
import { useRowRemoval } from '../../hooks/useRowRemoval';
import { usePort } from '../../ports/usePort';
import { useJournalOrOwn } from '../../studio/StudioProvider';
import { Button } from '../primitives/Button';
import { DialogActions } from '../primitives/Dialog';
import { IconButton } from '../primitives/IconButton';
import { SearchField } from '../primitives/SearchField';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../primitives/Table';
import { TextField } from '../primitives/TextField';
import { SAME_WORDS_TOPIC, addSameWords, groupKey, removeSameWords, typedDraft, useSameWords, useSameWordsPending } from './sameWords';

const ADD_KEY = 'typed';

/** The body of the "Words treated as the same" dialog (#2808): add a pair, find a word, and remove a group, each with its Undo. */
export function SameWordsList({ close }: { close: () => void }) {
  const api = usePort('transcript');
  const journal = useJournalOrOwn();
  const { pairs, problem, busy, retry } = useSameWords(api);
  // What was typed and not added comes back when the dialog is opened again.
  const [written, setWritten] = useState(typedDraft.written);
  const [heard, setHeard] = useState(typedDraft.heard);
  typedDraft.written = written;
  typedDraft.heard = heard;
  const [query, setQuery] = useState('');
  const writtenRef = useRef<HTMLInputElement>(null);
  const removal = useRowRemoval();
  const adding = useSameWordsPending(ADD_KEY);
  const writtenId = useId();
  const heardId = useId();

  const add = async () => {
    const words = { written: written.trim(), heard: heard.trim() };
    if (!words.written || !words.heard) {
      overlay.toast('Type the script’s word and what was heard for it.', { tone: 'error', topic: SAME_WORDS_TOPIC });
      return;
    }
    // Back to Script once the host answers, unless the narrator has gone on since this press.
    const ask = askFocus();
    // What was typed stays when the host refuses it, to be put right.
    if (!(await addSameWords(journal, api, ADD_KEY, words, () => api.transcriptAddEquivalenceWords(words.written, words.heard)))) return ask.cancel();
    typedDraft.written = '';
    typedDraft.heard = '';
    setWritten('');
    setHeard('');
    ask.give(() => writtenRef.current);
    ask.cancel();
  };

  const wanted = query.trim().toLowerCase();
  const shown = (pairs ?? []).filter((pair) => !wanted || [pair.written, ...pair.heard].some((word) => word.toLowerCase().includes(wanted)));

  return (
    <>
      <p className="m-0 mb-3 text-sm text-[var(--text-muted)]">
        Checks of this project do not flag these. A pair you remove is flagged again the next time a chapter is checked.
      </p>
      <div ref={removal.ref}>
        <div data-row-add className="mb-3 flex items-end gap-2">
          <label htmlFor={writtenId} className="min-w-0 flex-1 text-sm">
            Script
            <TextField id={writtenId} ref={writtenRef} label="Script" value={written} onChange={setWritten} onEnter={() => void add()} dir="auto" />
          </label>
          <label htmlFor={heardId} className="min-w-0 flex-1 text-sm">
            Heard as
            <TextField id={heardId} label="Heard as" value={heard} onChange={setHeard} onEnter={() => void add()} dir="auto" />
          </label>
          <IconButton action="add" label="Add pair" pending={adding} onClick={() => void add()} />
        </div>
        {pairs !== null && pairs.length > 0 && (
          <div className="mb-3">
            <SearchField label="Find a word" placeholder="Find a word" value={query} onChange={setQuery} />
          </div>
        )}
        {pairs === null ? (
          problem ? (
            <div className="flex items-center gap-3 text-sm">
              <p className="m-0">Not read</p>
              <Button variant="secondary" pending={busy} onClick={retry}>
                Retry
              </Button>
            </div>
          ) : null
        ) : shown.length > 0 ? (
          <Table label="Words treated as the same" columns={['40%', 'auto', '5.5rem']}>
            <TableHead>
              <TableRow>
                <TableHeader>Script</TableHeader>
                <TableHeader>Heard as</TableHeader>
                <TableHeader>Remove</TableHeader>
              </TableRow>
            </TableHead>
            <TableBody>
              {shown.map((pair) => (
                <TableRow key={groupKey(pair)}>
                  <TableCell className="[overflow-wrap:anywhere]">
                    <bdi>{pair.written}</bdi>
                  </TableCell>
                  <TableCell className="[overflow-wrap:anywhere]">
                    <bdi>{pair.heard.join(', ')}</bdi>
                  </TableCell>
                  <TableCell>
                    <IconButton
                      action="remove"
                      variant="danger"
                      size="sm"
                      data-row-remove
                      label={`Remove ${pair.written} = ${pair.heard.join(', ')}`}
                      onClick={(event) => removal.remove(event, () => void removeSameWords(journal, api, pair))}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <p className="m-0 text-sm" role="status">
            {pairs.length > 0 ? `No word matches “${query.trim()}”.` : 'No words yet. On Proof, the equals button on a misread adds them.'}
          </p>
        )}
      </div>
      <DialogActions>
        <Button variant="secondary" onClick={close}>
          Close
        </Button>
      </DialogActions>
    </>
  );
}
