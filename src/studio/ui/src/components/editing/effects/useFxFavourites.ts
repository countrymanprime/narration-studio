import { useCallback, useEffect, useRef, useState } from 'react';
import { usePort } from '../../../ports/usePort';
import { useQuietWindow } from '../../../quietWindow';
import { useReadAgain } from '../../layout/useReadAgain';
import { joinFavourites, parseFavourites, toggledFavourites } from './favourites';

const TOOL = 'DAW';
const KEY = 'fx_favourites';

export type FxFavourites = {
  /** The favourite names, in the order they were starred. */
  names: string[];
  /** Why a change to the list was not kept, or ''. A read that fails is the app's to try again and to say (#5046). */
  error: string;
  /** Reads the list again and settles once it has answered; present only while it has never been read, when a star would save over it. */
  retry?: () => Promise<void>;
  /** Stars `name`, or takes the star off. */
  toggle: (name: string) => void;
};

const why = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * The narrator's favourite effects (`DAW.fx_favourites`) through the settings port. Plug-ins and chains are named by what is installed on this
 * computer, so the list is read and saved at the global layer. A change is saved, then read back; a failed read or save keeps the last list.
 */
export function useFxFavourites(): FxFavourites & { ready: boolean } {
  const system = usePort('system');
  const [names, setNames] = useState<string[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [readError, setReadError] = useState('');
  const [version, setVersion] = useState(0);
  const [unread, setUnread] = useState(false);
  // Only the newest read's answer counts.
  const reads = useRef(0);
  const everRead = useRef(false);
  // A starred chain moves to the top, so the second press of a double click would land on another chain.
  const pressed = useQuietWindow();

  const read = useCallback(() => {
    const mine = ++reads.current;
    return system.settingsForScope('global').then(
      (fields) => {
        if (mine !== reads.current) return;
        const field = (fields[TOOL] ?? []).find((f) => f.key === KEY);
        setNames(parseFavourites(field?.effectiveValue ?? ''));
        setReady(true);
        setError('');
        setReadError('');
        everRead.current = true;
        setUnread(false);
      },
      (e) => {
        if (mine !== reads.current) return;
        setReadError(why(e));
        setReady(true);
        setUnread(!everRead.current);
      },
    );
  }, [system]);
  useEffect(() => {
    void read();
  }, [read, version]);

  const again = useReadAgain(Boolean(readError), read, { name: 'the favourite effects', why: readError });

  const toggle = useCallback(
    (name: string) => {
      if (pressed.quiet()) return;
      pressed.start();
      // A second refusal in the same words is said again.
      setError('');
      if (name.includes(',')) return setError(`“${name}” has a comma in its name, which the favourites list cannot keep.`);
      system.saveSettings(TOOL, 'global', { [KEY]: joinFavourites(toggledFavourites(names, name)) }).then(
        () => setVersion((v) => v + 1),
        (e) => setError(`The favourites were not changed: ${why(e)}`),
      );
    },
    [system, names, pressed],
  );

  return { names, error, toggle, ready, retry: unread ? again.press : undefined };
}
