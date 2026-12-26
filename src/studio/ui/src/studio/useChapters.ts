import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ManuscriptChapter } from '../types';
import { usePort } from '../ports/usePort';
import { useOptionalStoreHandle, useStoreGeneration } from './StudioProvider';

const noSubscribe = () => () => undefined;
const NOT_READ = 'The chapter list could not be read just now. Try again.';

/**
 * The chapter list every page reads, from the store's `chapters` slot (#3658): loaded once, shared by whoever mounts, and read again when what it holds
 * changes (a job ends, a chapter's status or kind, a track link, a layout, a DAW, a sync, a record end, or the window gaining focus). Mounting a page
 * does not read it again. `undefined` until the first read answers; a failed read keeps the last list and sets `error`. A read this hook asked for that
 * the store gave up on (no answer, or the project never named) is `error` too while nothing is held, so no reader is left waiting for ever.
 *
 * A caller that asks for the list again (a dialog's Check again) bumps `refreshKey`: the slot is read now, not served.
 *
 * Without a <StudioProvider> (a component rendered alone in a test) it reads the port itself, once per mount, as every reader did before the slot.
 */
export function useChapters(enabled = true, refreshKey = 0): { chapters: readonly ManuscriptChapter[] | undefined; error: Error | undefined } {
  const store = useOptionalStoreHandle();
  const manuscript = usePort('manuscript');
  const held = useSyncExternalStore(
    store ? store.subscribe : noSubscribe,
    () => store?.getState().slots.chapters,
    () => undefined,
  );
  const error = useSyncExternalStore(
    store ? store.subscribe : noSubscribe,
    () => store?.getState().errors.chapters,
    () => undefined,
  );
  const [own, setOwn] = useState<readonly ManuscriptChapter[]>();
  const [ownError, setOwnError] = useState<Error>();
  // Ask when the list is not held and no read of it has failed: first mount, a project switch that emptied the slot. A read the switch dropped is read
  // again by `ensure` itself. A failure is not asked again by this hook (an event or the caller's `refreshKey` does), so a host that is down is not read in a loop.
  // A reader that mounts on a list whose read failed asks once more.
  useEffect(() => {
    if (store && enabled && store.getState().errors.chapters !== undefined && store.getState().slots.chapters === undefined)
      void store.load('chapters').catch(() => undefined);
  }, [store, enabled]);
  // A reset while a read is out changes neither `held` nor `error`: the generation is what asks again for the new project after `ensure` gave up its three reads.
  const generation = useStoreGeneration(store);
  // The store records a failed read, not a reader it gave up on. That refusal is this hook's, until a reset (a project switch) asks again.
  const [refused, setRefused] = useState<{ generation: number; error: Error }>();
  useEffect(() => {
    if (!store || !enabled || held !== undefined || error !== undefined) return;
    // A superseded ask (the store was reset meanwhile) gives up late too, and must not replace the newer one's refusal.
    let live = true;
    // The store can also resolve with nothing held. Once is a read a newer one superseded (a write's), which the second ask joins; twice (three answers from
    // another project each time) is a give-up too, in `useReadChapters`' words.
    const read = () => store.ensure('chapters').then(() => store.getState().slots.chapters !== undefined);
    void read()
      .then((held) => held || read())
      .then((held) => {
        if (!held) throw new Error(NOT_READ);
      })
      .catch((e: Error) => live && setRefused({ generation, error: e }));
    return () => {
      live = false;
    };
  }, [store, enabled, held, error, generation]);
  const gaveUp = held === undefined && refused?.generation === generation ? refused.error : undefined;
  useEffect(() => {
    if (store && enabled && refreshKey > 0) void store.load('chapters').catch(() => undefined);
  }, [store, enabled, refreshKey]);
  useEffect(() => {
    if (store || !enabled) return;
    let live = true;
    manuscript
      .manuscriptChapters()
      .then((list) => live && (setOwn(list.chapters), setOwnError(undefined)))
      .catch((e: unknown) => live && setOwnError(e instanceof Error ? e : new Error(String(e))));
    return () => {
      live = false;
    };
  }, [store, manuscript, enabled, refreshKey]);
  return { chapters: store ? held : own, error: store ? (error ?? gaveUp) : ownError };
}

/**
 * One read of the chapter list for a page that works on what it read (the Editor, the Booth, Master, Proof, a dialog), from the same store slot as `useChapters`:
 * `read()` serves what the store holds, or waits for the read of it in flight, and `read(true)` (a Retry, a Check again, a refresh after an event) reads it now, joining a read in flight when nothing was announced since it began; `read('afterWrite')` is the read after a write this page made that no event announced (a chapter's kind, a take that ended): it never takes a read that began before the call.
 * A page that keys its own state by the project (the Editor's saved chapter) passes its project folder: the list it gets was read for that project, or the
 * read fails with "The project changed while its chapters were being read." A re-read of a held list that failed is a failure of the read, as before the store.
 * `settled` (the default) waits for a re-read in flight and fails when it failed; a page that only shows the list (Production's pipeline cells) passes false and keeps
 * the held list. Without a <StudioProvider> it reads the port, as every reader did before the slot.
 */
export function useReadChapters(project?: string, settled = true): (fresh?: boolean | 'afterWrite') => Promise<ManuscriptChapter[]> {
  const store = useOptionalStoreHandle();
  const manuscript = usePort('manuscript');
  return useCallback(
    async (fresh = false) => {
      if (!store) return (await manuscript.manuscriptChapters()).chapters;
      await (fresh ? store.load('chapters', { project, afterWrite: fresh === 'afterWrite' }) : store.ensure('chapters', { project, settled }));
      const held = store.getState().slots.chapters;
      if (!held) throw store.getState().errors.chapters ?? new Error(NOT_READ);
      return [...held];
    },
    [store, manuscript, project, settled],
  );
}

/**
 * Runs `onChange` each time the shared chapter list is replaced (a save in the DAW seen when the window gains the focus, a link made elsewhere, a
 * finished take), for a page that works on its own read of it (#4720, #3848). The store is watched, not drawn from: nothing renders until the
 * page's own state changes. Read what changed with `useReadChapters`' plain `read()`: a fresh read here would replace the list again, without end.
 */
export function useOnChapterListChange(onChange: () => void): void {
  const store = useOptionalStoreHandle();
  const latest = useRef(onChange);
  latest.current = onChange;
  useEffect(() => {
    if (!store) return;
    let last = store.getState().slots.chapters;
    return store.subscribe(() => {
      const now = store.getState().slots.chapters;
      if (!now || now === last) return;
      last = now;
      latest.current();
    });
  }, [store]);
}
