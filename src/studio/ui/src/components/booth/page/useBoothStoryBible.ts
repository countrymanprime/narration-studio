import { useCallback, useEffect, useState } from 'react';
import { usePort } from '../../../ports/usePort';
import type { GuideDialogueCue, GuideEntity, GuideType } from '../../../types';
import { attributeCue } from '../../../studio/commands/attributeCue';
import { answerOrder } from '../../../studio/answerOrder';
import { useJournalOrOwn } from '../../../studio/StudioProvider';
import { unchanged } from '../../../studio/unchanged';
import { reasonSentence } from '../../../api/errorMessage';
import { useErrorToast } from '../../../hooks/useErrorToast';
import { useBusyUntilAnswered } from '../../layout/useBusyUntilAnswered';

type Held = { entities?: GuideEntity[]; types?: GuideType[]; cues?: GuideDialogueCue[] };
type Part = keyof Held;
const PARTS: readonly Part[] = ['entities', 'types', 'cues'];

/** The host's own sentence is often the same one: it is not said twice. */
const failureSentence = (reason: string) =>
  /story bible.*could not be read|could not read.*story bible/i.test(reason) ? reason : `The Story Bible could not be read. ${reason}`;

/**
 * The Booth's one copy of the Story Bible: its entries, types and dialogue cues, each undefined until a read of it worked. A failed read is a toast, and
 * `again` stays until a read of each works; it reads all that failed. `readNames` reads the entries and types again (the voices do, with the tracks).
 * `correctCue` records the narrator's speaker for a quote and reads the cues again.
 */
export function useBoothStoryBible() {
  const storyBible = usePort('storyBible');
  const journal = useJournalOrOwn();
  const [held, setHeld] = useState<Held>({});
  const [failed, setFailed] = useState<Partial<Record<Part, string>>>({});
  // Every read of a part takes its place in one order: a late answer never puts an undone speaker back.
  const [order] = useState(() => ({ entities: answerOrder(), types: answerOrder(), cues: answerOrder() }));

  const read = useCallback(
    async (part: Part) => {
      const asked = order[part]();
      const calls = { entities: () => storyBible.guideEntities(), types: () => storyBible.guideTypes(), cues: () => storyBible.guideDialogueCues() };
      try {
        const next: unknown = await calls[part]();
        if (!asked.show()) return;
        setHeld((last) => ({ ...last, [part]: unchanged<unknown>(last[part], next) }));
        setFailed((last) => (last[part] === undefined ? last : { ...last, [part]: undefined }));
      } catch (reason) {
        if (!asked.late()) setFailed((last) => ({ ...last, [part]: reasonSentence(reason) }));
      }
    },
    [storyBible, order],
  );
  const readNames = useCallback(() => Promise.all([read('entities'), read('types')]), [read]);

  useEffect(() => void readNames(), [readNames]);
  // Read at first, and again when the journal changes: an Undo changes a line from outside this page's own change (#4765).
  useEffect(() => {
    void read('cues');
    return journal.subscribe(() => void read('cues'));
  }, [journal, read]);

  const { cues } = held;
  const correctCue = useCallback(
    async (cueId: string, entityId: string) => {
      const done = await attributeCue(journal, storyBible, cues?.find((cue) => cue.id === cueId) ?? { id: cueId }, entityId);
      if (!done.ok) throw new Error(done.refusal.reason);
      await read('cues');
    },
    [storyBible, journal, cues, read],
  );

  const unread = PARTS.filter((part) => failed[part] !== undefined);
  const { busy, run } = useBusyUntilAnswered(() => Promise.all(unread.map(read)));
  const say = useErrorToast(unread.length > 0 ? failureSentence(failed[unread[0]] ?? '') : '', run);
  return {
    ...held,
    readNames,
    correctCue,
    /** No entries, or no types to tell who speaks, because the read failed: a list of names is empty for that reason alone. */
    namesUnread: unread.some((part) => part !== 'cues' && held[part] === undefined),
    again: {
      shown: unread.length > 0 || busy,
      busy,
      run: () => {
        run();
        say();
      },
    },
  };
}
