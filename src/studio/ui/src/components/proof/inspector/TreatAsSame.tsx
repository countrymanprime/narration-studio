import { useLayoutEffect, useRef } from 'react';
import { useQuietWindow } from '../../../quietWindow';
import type { Finding } from '../../../types';
import { useJournalOrOwn } from '../../../studio/StudioProvider';
import { IconButton } from '../../primitives/IconButton';
import { groupKey, groupOf, removeSameWords, useSameWords, useSameWordsPending } from '../../sameWords/sameWords';
import { addFromNote, oneWordMisread, type EquivalenceApi } from './equivalence';

/**
 * "Treat these as the same in later checks" (#2736, an addition to the research mock): on a one-word Transcript Compare
 * misread, adds the script word and the heard word as one group to the project's equivalences, so the next comparison counts them as a
 * match. Nothing is drawn for any other note. While the host's list holds the two (#2808) the button is tinted and a press stops
 * treating them as the same.
 */
export function TreatAsSame({ finding, ...rest }: { finding: Finding; api: EquivalenceApi; inert?: boolean; onReadAgain: () => void }) {
  return oneWordMisread(finding) ? <Button finding={finding} {...rest} /> : null;
}

function Button({
  finding,
  api,
  inert = false,
  onReadAgain,
}: {
  finding: Finding;
  api: EquivalenceApi;
  /** The evidence changed: the button is off until the narrator takes the new evidence. */
  inert?: boolean;
  /** Reads the page's notes again after a refusal. */
  onReadAgain: () => void;
}) {
  const journal = useJournalOrOwn();
  const { pairs } = useSameWords(api);
  const group = groupOf(pairs, finding.manuscript?.expected ?? '', finding.manuscript?.recorded ?? '');
  const adding = useSameWordsPending(finding.id);
  const removing = useSameWordsPending(group ? groupKey(group) : '');
  // The answer swaps what a press does, in the same spot: the second press of a double press must not take the change back.
  const swapped = useQuietWindow();
  const on = Boolean(group);
  const read = pairs !== null;
  const shown = useRef({ id: finding.id, on, read });
  useLayoutEffect(() => {
    const before = shown.current;
    shown.current = { id: finding.id, on, read };
    // Not for the first read of the list, or another note: neither was a press.
    if (before.read && before.id === finding.id && before.on !== on) swapped.start();
  }, [finding.id, on, read, swapped]);
  return (
    <IconButton
      action="treatAsSame"
      label={group ? 'Stop treating these as the same' : undefined}
      tinted={Boolean(group)}
      disabled={inert}
      pending={adding || removing}
      onClick={() => {
        if (swapped.quiet()) return;
        void (group ? removeSameWords(journal, api, group) : addFromNote(journal, api, finding, onReadAgain));
      }}
    />
  );
}
