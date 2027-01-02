import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { TOAST_ERROR_MAX_CHARS } from '../../hooks/useErrorToast';
import { overlay } from '../../overlay/overlayService';
import { shortened } from '../../visibleText';
import { useBusyUntilAnswered } from './useBusyUntilAnswered';

/** The waits before the app reads a failed read again by itself: then once a minute for as long as the page is open. */
const READ_AGAIN_MS = [2000, 10_000, 60_000] as const;
/** A read is reported once it has failed this many more times by itself. */
export const SAID_AFTER = 2;

/** A report that must stand behind another message ("Take saved" and its Undo) is a plain one, shown this long. */
type Plain = { durationMs: number };

/** One toast for every read that is failing, however many there are. */
const TOPIC = 'unread-reads';
/** The failing reads the toast names, by the hook that reads each. */
const named = new Map<string, { name: string; why?: string; plain?: Plain }>();
const LIST = new Intl.ListFormat('en-GB', { type: 'conjunction' });

/** What is not read comes first, since a message shows two lines; the reason is said last, and only while one read is failing. */
const sentence = (names: string[], why: string | undefined): string => {
  const parts = names.length > 2 ? 'parts of this page' : LIST.format(names);
  const said = `${parts.charAt(0).toUpperCase()}${parts.slice(1)} could not be read. The app keeps trying.`;
  return why && names.length === 1 ? shortened(`${said} Reason: ${why}`, TOAST_ERROR_MAX_CHARS) : said;
};

/** While anything holds the message, none is raised; one that was kept back then is said when the last hold ends (#5247). */
let holds = 0;
let keptBack = false;

/**
 * Keeps the app's failed-read message from coming up until the returned function is called: the Booth's, while a take starts, runs or is being told. A
 * message already up stays. One kept back is then a plain one, shown `durationMs`, so it stands behind "Take saved".
 */
export function holdUnreadReports(durationMs: number): () => void {
  holds += 1;
  return () => {
    holds -= 1;
    if (holds > 0 || !keptBack) return;
    keptBack = false;
    say(true, { durationMs });
  };
}

/** A read that joins the failing ones is said; one that leaves only rewords a message that is still up. */
function say(joined: boolean, late?: Plain): void {
  const failing = [...named.values()];
  const names = [...new Set(failing.map((read) => read.name))];
  if (names.length === 0) return overlay.dismissTopic(TOPIC);
  const up = overlay.getSnapshot().toasts.some((toast) => toast.topic === TOPIC);
  if (!joined && !up) return;
  if (holds > 0 && !up) {
    keptBack = true;
    return;
  }
  // Plain only while every read it names is: one said as an error keeps the message an error.
  const plain = late ?? (failing.every((read) => read.plain) ? failing[0]?.plain : undefined);
  overlay.toast(sentence(names, failing[0]?.why), { ...(plain ?? { tone: 'error' as const }), topic: TOPIC });
}

/** Names a failing read in the one toast for as long as it is given a `name`: for a reader with retries of its own (the tracks' timer); `useReadAgain` uses it. A new `again` says it once more. */
export function useUnreadReport(name: string | false | undefined, why?: string, { plain, again = 0 }: { plain?: Plain; again?: number } = {}): void {
  const id = useId();
  const reported = name || undefined;
  useEffect(() => {
    if (!reported) return;
    named.set(id, { name: reported, why, plain });
    say(true);
    return () => {
      named.delete(id);
      say(false);
    };
    // The reason is the one it had when it was first said: a reason that changes does not raise the message again.
  }, [id, reported, again]); // eslint-disable-line react-hooks/exhaustive-deps
}

/**
 * A failed read is read again by the app itself, and at once when the window comes back to the front (#5046: never put a fix behind a toast). The page says
 * "Not read" where the data would be, with `busy` and `run` for its own Retry (as `useBusyUntilAnswered`). Once it has failed `saidAfter` more times `said`
 * is true, and with a `name` ("the pickups") it is reported in the one toast, which has no button. No name, no message: a whole-page error says it already.
 * `press` is the page's Retry where a press that fails again is to be said at once: `said` is then true, and `presses` counts those. It settles with the answer.
 */
export function useReadAgain(
  failed: boolean,
  read: () => Promise<unknown>,
  { name, why, waits = READ_AGAIN_MS, saidAfter = SAID_AFTER }: { name?: string | false; why?: string; waits?: readonly number[]; saidAfter?: number } = {},
): { busy: boolean; run: () => boolean; press: () => Promise<void>; said: boolean; presses: number } {
  const [tries, setTries] = useState(0);
  // A read of ours that is out: counted when it answers, not on a press of the page's Retry.
  const own = useRef(false);
  // A read the narrator pressed for.
  const pressed = useRef(false);
  const [presses, setPresses] = useState(0);
  // Presses of the page's Retry still waiting for an answer.
  const waiting = useRef<(() => void)[]>([]);
  const again = useBusyUntilAnswered(async () => {
    await Promise.resolve(read()).catch(() => undefined);
    if (pressed.current) {
      pressed.current = false;
      setTries((count) => Math.max(count, saidAfter));
      setPresses((count) => count + 1);
    } else if (own.current) setTries((count) => count + 1);
    own.current = false;
    waiting.current.splice(0).forEach((done) => done());
  });
  // A read that is out may have taken its failure back already, so the count starts over only once one has answered well.
  if (!failed && !again.busy && tries > 0) setTries(0);
  const wait = useRef(waits);
  wait.current = waits;
  const { run, busy } = again;
  useEffect(() => {
    if (!failed || busy) return;
    const timer = setTimeout(
      () => {
        own.current = run();
      },
      wait.current[Math.min(tries, wait.current.length - 1)],
    );
    return () => clearTimeout(timer);
  }, [failed, busy, tries, run]);
  useEffect(() => {
    if (!failed) return;
    window.addEventListener('focus', run);
    return () => window.removeEventListener('focus', run);
  }, [failed, run]);
  // A reader may take its failure back while it reads: what was said holds until our read has answered.
  const said = (failed || busy) && tries >= saidAfter;
  useUnreadReport(said && name, why, { again: presses });
  // A press while our own read is out joins it, and is answered by it.
  const press = useCallback(() => {
    run();
    pressed.current = true;
    return new Promise<void>((done) => waiting.current.push(done));
  }, [run]);
  return { busy, run, press, said, presses };
}
