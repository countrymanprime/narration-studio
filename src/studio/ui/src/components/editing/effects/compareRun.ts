import { onPlayStart } from '../../../playback/onePlay';

// The one Compare the DAW is playing for the app. It lives outside the inspector, which the drawer takes down when another tab is shown, so a stop
// on its way is still waited for by whatever starts to play next (playback/onePlay.ts, #4139).

export type ComparePhase = 'idle' | 'with' | 'without';

export interface CompareRun {
  /** Asks the DAW; answers each pass's seconds, or null when it refused (and has said so). */
  send: () => Promise<number | null>;
  /** Asks the DAW to stop and put the effect back, saying so itself when that fails. */
  stop: () => Promise<void>;
}

let phase: ComparePhase = 'idle';
let current: { run: CompareRun; sent: Promise<number | null>; timers: ReturnType<typeof setTimeout>[] } | null = null;
let stopping: Promise<void> | null = null;
const listeners = new Set<() => void>();
const enders = new Set<() => void>();

/** Told each time a Compare is over (stopped and landed, or played out), so whatever shows the effect reads it again, the one that started it or not. */
export const onCompareEnded = (listener: () => void): (() => void) => {
  enders.add(listener);
  return () => void enders.delete(listener);
};
const ended = (): void => {
  for (const listener of [...enders]) listener();
};

function show(next: ComparePhase): void {
  phase = next;
  for (const listener of listeners) listener();
}

export const comparePhase = (): ComparePhase => phase;
export const subscribeCompare = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

function drop(): void {
  current?.timers.forEach(clearTimeout);
  current = null;
  show('idle');
}

export async function startCompare(run: CompareRun): Promise<void> {
  drop();
  const before = stopping;
  const mine: NonNullable<typeof current> = { run, sent: Promise.resolve(null), timers: [] };
  current = mine;
  // A stop still on its way lands first, or it would stop this Compare.
  mine.sent = (async () => {
    await before;
    return current === mine ? run.send() : null;
  })();
  show('with');
  const pass = await mine.sent;
  if (current !== mine) return;
  if (pass === null) return drop();
  mine.timers = [
    setTimeout(() => show('without'), pass * 1000),
    setTimeout(
      () => {
        drop();
        ended();
      },
      2 * pass * 1000,
    ),
  ];
}

/** Stops the Compare. Answers the stop until it has landed, however often it is asked, so every play that starts meanwhile waits for it. */
export function stopCompare(): Promise<void> | undefined {
  if (!current) return stopping ?? undefined;
  const { run, sent } = current;
  drop();
  const landed: Promise<void> = sent
    // The stop goes after the Compare it stops, however that one ends.
    .then(
      () => run.stop(),
      () => run.stop(),
    )
    .finally(() => {
      if (stopping === landed) stopping = null;
      ended();
    });
  stopping = landed;
  return landed;
}

onPlayStart(stopCompare);

/** For a test's start: forgets the Compare and any stop on its way, asking the DAW nothing. */
export function forgetCompare(): void {
  drop();
  stopping = null;
}
