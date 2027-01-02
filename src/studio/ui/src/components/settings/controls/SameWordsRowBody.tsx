import { plural } from '../../../plural';
import { usePort } from '../../../ports/usePort';
import { IconButton } from '../../primitives/IconButton';
import { openSameWords } from '../../sameWords/openSameWords';
import { useSameWords } from '../../sameWords/sameWords';

/** Words treated as the same: how many pairs the project has, and Show the list, which opens the one dialog (#2808). */
export function SameWordsRowBody() {
  const { pairs, problem } = useSameWords(usePort('transcript'));
  const count = pairs?.length ? plural(pairs.length, 'pair') : 'No pairs';
  return (
    <span className="inline-flex flex-wrap items-center gap-3">
      <IconButton action="treatAsSame" label="Show the list" aria-haspopup="dialog" onClick={openSameWords} />
      <span className="text-sm text-[var(--text-muted)]">{pairs ? count : problem && 'Not read'}</span>
    </span>
  );
}
